//! `atlas-build bench`: time the distance kernel (and optionally Fréchet) per instruction set on a snapshot, and
//! (`bench changepoints`) the change-point detector on invented series.
//!
//! One thread. `queries` rows, evenly spaced over all rows, are each compared with every row of their pool; the
//! whole set is repeated until it took at least half a second. Every instruction set must give the bits of the
//! first one measured (scalar when all are measured).

use crate::input;
use crate::{BuildError, Result};
use atlas_core::changepoint::{self, Penalty};
use atlas_core::{Isa, Params};
use serde::Serialize;
use std::path::Path;
use std::time::Instant;

/// Options of a benchmark.
#[derive(Debug, Clone)]
pub struct BenchOptions {
    pub resolution: usize,
    pub grid: usize,
    pub min_overlap: f32,
    pub queries: usize,
    /// One instruction set, or every available one.
    pub isa: Option<Isa>,
    /// Also time Fréchet with this time scale (minutes).
    pub frechet: Option<f32>,
}

/// One line of output.
#[derive(Debug, Clone, Serialize)]
pub struct BenchLine {
    pub kernel: &'static str,
    pub isa: &'static str,
    pub rows: usize,
    pub queries: usize,
    pub pairs: usize,
    pub repeats: usize,
    pub seconds: f64,
    pub pairs_per_s: f64,
    pub same_bits: bool,
    pub resolution: usize,
    pub grid: usize,
    pub threads: usize,
    pub machine: String,
    pub cpu: Option<String>,
}

/// `uname -m`, or the compile-time architecture.
pub fn machine() -> String {
    std::process::Command::new("uname")
        .arg("-m")
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| std::env::consts::ARCH.to_string())
}

/// The CPU model from `/proc/cpuinfo` (`model name`, else `Model`/`Hardware`), or `sysctl` on macOS.
pub fn cpu_model() -> Option<String> {
    if let Ok(text) = std::fs::read_to_string("/proc/cpuinfo") {
        for key in ["model name", "Model", "Hardware"] {
            for line in text.lines() {
                if let Some((k, v)) = line.split_once(':') {
                    if k.trim() == key && !v.trim().is_empty() {
                        return Some(v.trim().to_string());
                    }
                }
            }
        }
    }
    std::process::Command::new("sysctl")
        .args(["-n", "machdep.cpu.brand_string"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

/// Runs the benchmark; one line per kernel and instruction set.
pub fn bench(snapshot: &Path, o: &BenchOptions) -> Result<Vec<BenchLine>> {
    atlas_core::check_resolution(o.resolution)?;
    atlas_core::check_grid(o.grid)?;
    if o.queries == 0 {
        return Err(BuildError::Options("--queries must be at least 1".into()));
    }
    let isas = match o.isa {
        Some(i) if !i.is_available() => {
            return Err(BuildError::Kernel(atlas_core::Error::Unavailable(i)))
        }
        Some(i) => vec![i],
        None => Isa::available(),
    };
    let curves = input::read(snapshot)?;
    let p = input::prepare(&curves, o.resolution, Isa::Scalar)?;
    let n = p.curves.len();
    if n == 0 {
        return Err(BuildError::Input("no curve is in a pool".into()));
    }
    let q = o.queries.min(n);
    let queries: Vec<usize> = (0..q).map(|j| j * n / q).collect();
    let pairs: usize = queries
        .iter()
        .map(|&i| p.pools[p.curves[i].pool as usize].rows)
        .sum();
    let (machine, cpu) = (machine(), cpu_model());
    let mut kernels: Vec<(&'static str, Option<f32>)> = vec![("distances", None)];
    if let Some(ts) = o.frechet {
        kernels.push(("frechet", Some(ts)));
    }
    let mut lines = Vec::new();
    for (kernel, ts) in kernels {
        let mut reference: Option<Vec<u32>> = None;
        for &isa in &isas {
            let run = |out: &mut Vec<u32>| -> Result<()> {
                let mut buf = Vec::new();
                for &i in &queries {
                    let pool = &p.pools[p.curves[i].pool as usize];
                    buf.resize(pool.rows, 0.0);
                    let params = Params {
                        s: o.grid,
                        min_overlap: o.min_overlap,
                        scaled: pool.scaled,
                    };
                    match ts {
                        None => {
                            atlas_core::distances(p.curve(i), &p.set(pool), &params, isa, &mut buf)?
                        }
                        Some(ts) => atlas_core::frechet_time(
                            p.curve(i),
                            &p.set(pool),
                            &params,
                            ts,
                            isa,
                            &mut buf,
                        )?,
                    }
                    out.extend(buf.iter().map(|x| x.to_bits()));
                }
                Ok(())
            };
            let mut bits = Vec::with_capacity(pairs);
            run(&mut bits)?;
            let same = match &reference {
                None => {
                    reference = Some(bits.clone());
                    true
                }
                Some(r) => *r == bits,
            };
            let mut repeats = 0;
            let t = Instant::now();
            while repeats == 0 || t.elapsed().as_secs_f64() < 0.5 {
                bits.clear();
                run(&mut bits)?;
                repeats += 1;
            }
            let seconds = t.elapsed().as_secs_f64();
            lines.push(BenchLine {
                kernel,
                isa: isa.name(),
                rows: n,
                queries: q,
                pairs,
                repeats,
                seconds,
                pairs_per_s: (pairs * repeats) as f64 / seconds,
                same_bits: same,
                resolution: o.resolution,
                grid: o.grid,
                threads: 1,
                machine: machine.clone(),
                cpu: cpu.clone(),
            });
        }
    }
    Ok(lines)
}

// ---------------------------------------------------------------- change points

/// Options of `atlas-build bench changepoints`.
#[derive(Debug, Clone)]
pub struct ChangepointOptions {
    /// The series lengths, one set of series each.
    pub lengths: Vec<usize>,
    /// Series per length.
    pub series: usize,
    pub penalty: Penalty,
    /// One instruction set, or every available one.
    pub isa: Option<Isa>,
}

impl Default for ChangepointOptions {
    fn default() -> Self {
        ChangepointOptions {
            lengths: vec![241, 1000, 10000],
            series: 64,
            penalty: Penalty::Mbic,
            isa: None,
        }
    }
}

/// One line of `atlas-build bench changepoints`.
#[derive(Debug, Clone, Serialize)]
pub struct ChangepointLine {
    /// `detect_batch` (DUST, the detector), or the solvers `op` and `pelt` (lengths up to 1000 only).
    pub kernel: &'static str,
    pub isa: &'static str,
    pub n: usize,
    pub series: usize,
    pub penalty: &'static str,
    pub repeats: usize,
    pub seconds: f64,
    pub us_per_series: f64,
    /// Scalar time over this time, when scalar was measured too.
    pub speedup: Option<f64>,
    /// Same changes (or optimal costs, change points and pruning counts) as the first instruction set measured.
    pub same_bits: bool,
    pub threads: usize,
    pub machine: String,
    pub cpu: Option<String>,
}

/// PhosKinTime's LCG, uniform in `[0, 1)`: `lcg` and `normal` are from the test module of `rust/cpdust/src/lib.rs`
/// (v0.8.0, 64c8f866…; BSD-3-Clause, © 2025 Abhinav Mishra; see THIRD_PARTY.md).
fn lcg(seed: &mut u64) -> f64 {
    *seed = seed
        .wrapping_mul(6364136223846793005)
        .wrapping_add(1442695040888963407);
    ((*seed >> 11) as f64) / ((1u64 << 53) as f64)
}

/// Box–Muller on [`lcg`].
fn normal(seed: &mut u64) -> f64 {
    let (u, v) = (lcg(seed).max(1e-300), lcg(seed));
    (-2.0 * u.ln()).sqrt() * (2.0 * std::f64::consts::PI * v).cos()
}

/// `series` invented series of `n` points, row-major, in turn: 0 to 3 steps with noise, a logistic rise with 1%
/// noise, and a rise and decay with 1% noise (the shapes of simulated trajectories).
pub fn changepoint_series(n: usize, series: usize) -> Vec<f64> {
    let mut seed = 0x5eed ^ n as u64;
    let mut ys = Vec::with_capacity(n * series);
    for i in 0..series {
        let x = |j: usize| j as f64 / n.max(2) as f64;
        match i % 3 {
            0 => {
                let steps = (i / 3) % 4;
                let mut level = 0.0;
                for j in 0..n {
                    if j > 0 && j % (n / (steps + 1)).max(1) == 0 {
                        level += 4.0 * normal(&mut seed);
                    }
                    ys.push(level + 0.3 * normal(&mut seed));
                }
            }
            1 => {
                let (centre, width) = (0.2 + 0.6 * lcg(&mut seed), 0.01 + 0.05 * lcg(&mut seed));
                for j in 0..n {
                    let v = 1.0 / (1.0 + (-(x(j) - centre) / width).exp());
                    ys.push(v + 0.01 * normal(&mut seed));
                }
            }
            _ => {
                let (rise, decay) = (0.01 + 0.05 * lcg(&mut seed), 0.1 + 0.3 * lcg(&mut seed));
                for j in 0..n {
                    let v = (1.0 - (-x(j) / rise).exp()) * (-x(j) / decay).exp();
                    ys.push(v + 0.01 * normal(&mut seed));
                }
            }
        }
    }
    ys
}

/// Times the change-point detector (and, for lengths up to 1000, the solvers `op` and `pelt`) on one thread per
/// instruction set (scalar first when all are measured), each repeated until it took at least half a second.
pub fn bench_changepoints(o: &ChangepointOptions) -> Result<Vec<ChangepointLine>> {
    if o.series == 0 || o.lengths.is_empty() {
        return Err(BuildError::Options(
            "--series and --lengths must not be empty".into(),
        ));
    }
    let isas = match o.isa {
        Some(i) if !i.is_available() => {
            return Err(BuildError::Kernel(atlas_core::Error::Unavailable(i)))
        }
        Some(i) => vec![i],
        None => Isa::available(),
    };
    let penalty = match o.penalty {
        Penalty::Mbic => "mbic",
        Penalty::Bic => "bic",
    };
    let (machine, cpu) = (machine(), cpu_model());
    let mut lines = Vec::new();
    for &n in &o.lengths {
        let ys = changepoint_series(n, o.series);
        let mut kernels = vec!["detect_batch"];
        if n <= 1000 {
            kernels.extend(["op", "pelt"]);
        }
        for kernel in kernels {
            // the output, as bits: changes and counts, or cost bits, change points and pruning counts
            let run = |isa: Isa| -> Result<Vec<u64>> {
                let mut bits = Vec::new();
                if kernel == "detect_batch" {
                    let (mut out, mut counts) = (Vec::new(), Vec::new());
                    changepoint::detect_batch_isa(
                        &ys,
                        n,
                        o.penalty,
                        changepoint::FLOOR,
                        isa,
                        &mut out,
                        &mut counts,
                    )?;
                    bits.extend(counts.iter().map(|&c| c as u64));
                    bits.extend(
                        out.iter()
                            .flat_map(|c| [c.at, c.from, c.to].map(|x| x as u64)),
                    );
                } else {
                    for y in ys.chunks(n) {
                        let r = if kernel == "op" {
                            changepoint::op_isa(y, o.penalty, 1, isa)?
                        } else {
                            changepoint::pelt_isa(y, o.penalty, 1, isa)?
                        };
                        bits.extend([r.cost.to_bits(), r.kept, r.changepoints.len() as u64]);
                        bits.extend(r.changepoints.iter().map(|&c| c as u64));
                    }
                }
                Ok(bits)
            };
            let mut reference: Option<(Vec<u64>, Option<f64>)> = None;
            for &isa in &isas {
                let bits = run(isa)?;
                let mut repeats = 0;
                let t = Instant::now();
                while repeats == 0 || t.elapsed().as_secs_f64() < 0.5 {
                    std::hint::black_box(run(isa)?);
                    repeats += 1;
                }
                let seconds = t.elapsed().as_secs_f64();
                let per = seconds / (repeats * o.series) as f64;
                let (same, speedup) = match &reference {
                    None => {
                        let scalar = (isa == Isa::Scalar).then_some(per);
                        reference = Some((bits, scalar));
                        (true, scalar.map(|_| 1.0))
                    }
                    Some((r, scalar)) => (*r == bits, scalar.map(|s| s / per)),
                };
                lines.push(ChangepointLine {
                    kernel,
                    isa: isa.name(),
                    n,
                    series: o.series,
                    penalty,
                    repeats,
                    seconds,
                    us_per_series: per * 1e6,
                    speedup,
                    same_bits: same,
                    threads: 1,
                    machine: machine.clone(),
                    cpu: cpu.clone(),
                });
            }
        }
    }
    Ok(lines)
}
