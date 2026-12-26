//! The C-ABI exports of the browser module (wasm32, and the native tests), documented in `WASM_ABI.md`.
//!
//! Plain functions over float32, float64 and u32 buffers in linear memory, so the page needs no generated glue and
//! the module has no imports: allocate with `atlas_alloc_f32`/`atlas_alloc_f64`/`atlas_alloc_u32`, fill the buffers
//! from JavaScript, call a kernel, read the output, free. Kernels return 0 on success or the positive code of
//! [`crate::Error`]; `atlas_top_k` returns the number of neighbours found, and `atlas_cp_detect_batch` the number of
//! changes, or minus the code. ABI 3 added `atlas_rss_batch`, ABI 4 `atlas_force_layout`.
//!
//! The alloc/free exports are adapted from ptmcurve (https://github.com/bibymaths/ptmcurve), commit
//! fbd3979c074ffd6564ba7d063a6e5496ba0c0e5e, ptmcurve-wasm/src/lib.rs. BSD-3-Clause, Copyright (c) 2025, Abhinav
//! Mishra: atlas/LICENSES/ptmcurve.txt.

use crate::changepoint::{detect_batch_isa, Penalty};
use crate::{Curve, CurveSet, Error, ForceLink, ForceParams, ForceState, Isa, Params, Role};
use std::sync::atomic::{AtomicU32, Ordering};

/// Version of this ABI.
const ABI: u32 = 4;
/// A pointer that is null or not aligned for its element type, for a non-empty buffer.
const BAD_POINTER: i32 = 9;
/// A `pen` that is neither 0 (MBIC) nor 1 (BIC).
const BAD_PENALTY: i32 = 10;
/// A `floor` that is not a finite number of at least 0.
const BAD_FLOOR: i32 = 11;
/// A role code that is not 0 (node), 1 (mover) or 2 (hub). (12 is [`Error::Index`].)
const BAD_ROLE: i32 = 13;
/// No ISA chosen yet: [`Isa::detect_best`].
const UNSET: u32 = u32::MAX;

static ISA: AtomicU32 = AtomicU32::new(UNSET);

fn current() -> Isa {
    Isa::from_code(ISA.load(Ordering::Relaxed)).unwrap_or_else(Isa::detect_best)
}

fn alloc<T: Copy + Default>(n: usize) -> *mut T {
    let mut v = vec![T::default(); n];
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

/// # Safety
/// `p` and `n` must come from one earlier allocation of `n` elements of `T`.
unsafe fn free<T>(p: *mut T, n: usize) {
    if !p.is_null() {
        // SAFETY: by the caller, `p` is the pointer of a forgotten `Vec` of length and capacity `n`.
        drop(unsafe { Vec::from_raw_parts(p, n, n) });
    }
}

/// `n` elements at `p`; an empty slice for `n == 0` (any pointer).
///
/// # Safety
/// For `n > 0`, `p` must point to `n` initialised elements that stay valid and unaliased by writes for `'a`.
unsafe fn slice<'a, T>(p: *const T, n: usize) -> Result<&'a [T], i32> {
    if n == 0 {
        return Ok(&[]);
    }
    if p.is_null() || (p as usize) % std::mem::align_of::<T>() != 0 {
        return Err(BAD_POINTER);
    }
    // SAFETY: by the caller.
    Ok(unsafe { std::slice::from_raw_parts(p, n) })
}

/// # Safety
/// As [`slice`], and no other live reference to the buffer.
unsafe fn slice_mut<'a, T>(p: *mut T, n: usize) -> Result<&'a mut [T], i32> {
    if n == 0 {
        return Ok(&mut []);
    }
    if p.is_null() || (p as usize) % std::mem::align_of::<T>() != 0 {
        return Err(BAD_POINTER);
    }
    // SAFETY: by the caller.
    Ok(unsafe { std::slice::from_raw_parts_mut(p, n) })
}

fn code(r: Result<(), Error>) -> i32 {
    match r {
        Ok(()) => 0,
        Err(e) => e.code(),
    }
}

/// Version of this ABI (4).
#[unsafe(no_mangle)]
pub extern "C" fn atlas_abi_version() -> u32 {
    ABI
}

/// `n` zeroed float32; free with [`atlas_free_f32`] and the same `n`.
#[unsafe(no_mangle)]
pub extern "C" fn atlas_alloc_f32(n: usize) -> *mut f32 {
    alloc::<f32>(n)
}

/// Frees a buffer of [`atlas_alloc_f32`].
///
/// # Safety
/// `p` and `n` must come from one earlier `atlas_alloc_f32(n)`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn atlas_free_f32(p: *mut f32, n: usize) {
    // SAFETY: by the caller.
    unsafe { free(p, n) }
}

/// `n` zeroed u32 (also used for i32 outputs); free with [`atlas_free_u32`] and the same `n`.
#[unsafe(no_mangle)]
pub extern "C" fn atlas_alloc_u32(n: usize) -> *mut u32 {
    alloc::<u32>(n)
}

/// Frees a buffer of [`atlas_alloc_u32`].
///
/// # Safety
/// `p` and `n` must come from one earlier `atlas_alloc_u32(n)`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn atlas_free_u32(p: *mut u32, n: usize) {
    // SAFETY: by the caller.
    unsafe { free(p, n) }
}

/// `n` zeroed float64; free with [`atlas_free_f64`] and the same `n`.
#[unsafe(no_mangle)]
pub extern "C" fn atlas_alloc_f64(n: usize) -> *mut f64 {
    alloc::<f64>(n)
}

/// Frees a buffer of [`atlas_alloc_f64`].
///
/// # Safety
/// `p` and `n` must come from one earlier `atlas_alloc_f64(n)`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn atlas_free_f64(p: *mut f64, n: usize) {
    // SAFETY: by the caller.
    unsafe { free(p, n) }
}

/// Code of the instruction set the kernels run on: 0 scalar, 3 simd128, 4 relaxed.
#[unsafe(no_mangle)]
pub extern "C" fn atlas_isa() -> u32 {
    current().code()
}

/// Runs the kernels on instruction set `code` from now on (0 forces scalar in a SIMD module). Returns 0, or 7 if
/// the code is unknown or not available in this module.
#[unsafe(no_mangle)]
pub extern "C" fn atlas_set_isa(code: u32) -> i32 {
    match Isa::from_code(code) {
        Some(isa) if isa.is_available() => {
            ISA.store(code, Ordering::Relaxed);
            0
        }
        _ => 7,
    }
}

/// Resamples one curve of `n` knots onto `r` points: `out` receives `r` float32.
///
/// # Safety
/// `times` and `values` point to `n` float32, `out` to `r` float32, all from `atlas_alloc_f32`.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn atlas_resample(
    n: usize,
    times: *const f32,
    values: *const f32,
    r: usize,
    out: *mut f32,
) -> i32 {
    // SAFETY: by the caller.
    let run = || -> Result<i32, i32> {
        let (t, v, o) = unsafe { (slice(times, n)?, slice(values, n)?, slice_mut(out, r)?) };
        Ok(code(crate::resample(t, v, r, current(), o)))
    };
    run().unwrap_or_else(|e| e)
}

/// The query and the candidate set of a comparison.
///
/// # Safety
/// As [`atlas_distances`].
#[allow(clippy::too_many_arguments)]
unsafe fn set<'a>(
    r: usize,
    q_row: *const f32,
    q_t0: f32,
    q_t1: f32,
    q_noise: f32,
    n: usize,
    rows: *const f32,
    t0: *const f32,
    t1: *const f32,
    noise: *const f32,
) -> Result<(Curve<'a>, CurveSet<'a>), i32> {
    let cells = n.checked_mul(r).ok_or(Error::TooMany(n).code())?;
    // SAFETY: by the caller.
    unsafe {
        Ok((
            Curve {
                row: slice(q_row, r)?,
                t0: q_t0,
                t1: q_t1,
                noise: q_noise,
            },
            CurveSet {
                r,
                rows: slice(rows, cells)?,
                t0: slice(t0, n)?,
                t1: slice(t1, n)?,
                noise: slice(noise, n)?,
            },
        ))
    }
}

/// Distances of a query row to `n` candidate rows (`FORMAT.md`, "Distance"): `out` receives `n` float32, NaN
/// for pairs that are not comparable. The query is `q_row` (`r` values) over `q_t0..q_t1` with noise `q_noise`
/// (NaN unknown); the candidates are `rows` (`n × r`, row-major), `t0`, `t1`, `noise` (`n` each). `s` is the grid,
/// `scaled` 1 for a scaled pool (divide by the noises), 0 otherwise. `q_row` may point into `rows`.
///
/// # Safety
/// Every pointer points to a buffer of the stated length from `atlas_alloc_f32`; `out` overlaps no input.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn atlas_distances(
    r: usize,
    q_row: *const f32,
    q_t0: f32,
    q_t1: f32,
    q_noise: f32,
    n: usize,
    rows: *const f32,
    t0: *const f32,
    t1: *const f32,
    noise: *const f32,
    s: usize,
    min_overlap: f32,
    scaled: u32,
    out: *mut f32,
) -> i32 {
    let run = || -> Result<i32, i32> {
        // SAFETY: by the caller.
        let (q, c) = unsafe { set(r, q_row, q_t0, q_t1, q_noise, n, rows, t0, t1, noise)? };
        let o = unsafe { slice_mut(out, n)? };
        let p = Params {
            s,
            min_overlap,
            scaled: scaled == 1,
        };
        Ok(code(crate::distances(q, &c, &p, current(), o)))
    };
    run().unwrap_or_else(|e| e)
}

/// Fréchet distances with time (`FORMAT.md`, "Fréchet with time"): the arguments of [`atlas_distances`] and
/// `time_scale` (minutes, > 0) before `out`.
///
/// # Safety
/// As [`atlas_distances`].
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn atlas_frechet(
    r: usize,
    q_row: *const f32,
    q_t0: f32,
    q_t1: f32,
    q_noise: f32,
    n: usize,
    rows: *const f32,
    t0: *const f32,
    t1: *const f32,
    noise: *const f32,
    s: usize,
    min_overlap: f32,
    scaled: u32,
    time_scale: f32,
    out: *mut f32,
) -> i32 {
    let run = || -> Result<i32, i32> {
        // SAFETY: by the caller.
        let (q, c) = unsafe { set(r, q_row, q_t0, q_t1, q_noise, n, rows, t0, t1, noise)? };
        let o = unsafe { slice_mut(out, n)? };
        let p = Params {
            s,
            min_overlap,
            scaled: scaled == 1,
        };
        Ok(code(crate::frechet_time(
            q,
            &c,
            &p,
            time_scale,
            current(),
            o,
        )))
    };
    run().unwrap_or_else(|e| e)
}

/// The `k` smallest of `n` distances, ties broken by the lower row, NaN and the `n_excluded` rows of `excluded`
/// (u32, any order) left out. `out_rows` (i32) and `out_dist` (float32) receive `k` values each, ascending, padded
/// with -1 and NaN. Returns the number found (0..=k), or minus the error code.
///
/// # Safety
/// `distances` points to `n` float32, `excluded` to `n_excluded` u32, `out_rows` to `k` 4-byte values (from
/// `atlas_alloc_u32`) and `out_dist` to `k` float32.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn atlas_top_k(
    n: usize,
    distances: *const f32,
    k: usize,
    excluded: *const u32,
    n_excluded: usize,
    out_rows: *mut i32,
    out_dist: *mut f32,
) -> i32 {
    let run = || -> Result<i32, i32> {
        // SAFETY: by the caller.
        let (d, ex) = unsafe { (slice(distances, n)?, slice(excluded, n_excluded)?) };
        let (or, od) = unsafe { (slice_mut(out_rows, k)?, slice_mut(out_dist, k)?) };
        let best = crate::top_k_excluding(d, k, ex, current()).map_err(|e| e.code())?;
        or.fill(-1);
        od.fill(f32::NAN);
        for (i, &(row, x)) in best.iter().enumerate() {
            or[i] = row as i32;
            od[i] = x;
        }
        Ok(best.len() as i32)
    };
    run().unwrap_or_else(|e| -e)
}

/// Change points (`changepoint::detect_batch`) of `n_series` series of `n` values each (`ys`, row-major). `pen` is
/// 0 for MBIC, 1 for BIC; `floor` the noise floor as a fraction of the range. `counts` receives the number of
/// changes of each series, `out` the changes as `(at, from, to)` triples in series order; the return value is their
/// total, or minus an error code, and then nothing is written. With `n_series` = 0 or `n` = 0 there is no series.
///
/// # Safety
/// `ys` points to `n_series × n` float64 from `atlas_alloc_f64`, `out` to `3 × n_series × n` u32 and `counts` to
/// `n_series` u32 from `atlas_alloc_u32`; `out` and `counts` overlap nothing.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn atlas_cp_detect_batch(
    ys: *const f64,
    n_series: usize,
    n: usize,
    pen: u32,
    floor: f64,
    out: *mut u32,
    counts: *mut u32,
) -> i32 {
    let run = || -> Result<i32, i32> {
        let pen = match pen {
            0 => Penalty::Mbic,
            1 => Penalty::Bic,
            _ => return Err(BAD_PENALTY),
        };
        if !(floor.is_finite() && floor >= 0.0) {
            return Err(BAD_FLOOR);
        }
        let too_many = Error::TooMany(n).code();
        // `out` takes 12 bytes per value: no buffer may be larger than isize::MAX bytes
        let cells = n_series
            .checked_mul(n)
            .filter(|&c| c <= isize::MAX as usize / 12)
            .ok_or(too_many)?;
        let n_counts = if n == 0 { 0 } else { n_series };
        // SAFETY: by the caller.
        let (ys, out, counts) = unsafe {
            (
                slice(ys, cells)?,
                slice_mut(out, 3 * cells)?,
                slice_mut(counts, n_counts)?,
            )
        };
        let (mut changes, mut found) = (Vec::new(), Vec::new());
        detect_batch_isa(ys, n, pen, floor, current(), &mut changes, &mut found)
            .map_err(|e| e.code())?;
        let total = i32::try_from(changes.len()).map_err(|_| too_many)?;
        for (o, c) in out.chunks_exact_mut(3).zip(&changes) {
            o.copy_from_slice(&[c.at as u32, c.from as u32, c.to as u32]);
        }
        counts.copy_from_slice(&found);
        Ok(total)
    };
    run().unwrap_or_else(|e| -e)
}

/// The residual sum of squares of `n_series` series of `n_points` points each (`crate::rss_batch`): `measured` and
/// `simulated` are `n_series × n_points` float64, row-major, a series shorter than `n_points` padded with NaN. A NaN
/// on either side is missing: left out and not counted. `out_rss` (`n_series` float64) receives the sums in the
/// canonical order (four accumulators by point index mod 4, combined as `(a0 + a1) + (a2 + a3)`, then the tail in
/// index order), a NaN sum as `0x7ff8000000000000`; `out_n` (`n_series` u32) the points counted. Returns 0 or an
/// error code, and then nothing is written.
///
/// # Safety
/// `measured` and `simulated` point to `n_series × n_points` float64 from `atlas_alloc_f64`, `out_rss` to
/// `n_series` float64 and `out_n` to `n_series` u32 (`atlas_alloc_u32`); the outputs overlap nothing.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn atlas_rss_batch(
    measured: *const f64,
    simulated: *const f64,
    n_series: usize,
    n_points: usize,
    out_rss: *mut f64,
    out_n: *mut u32,
) -> i32 {
    let run = || -> Result<i32, i32> {
        let too_many = Error::TooMany(n_series).code();
        // no buffer may be larger than isize::MAX bytes: neither the inputs (n_series × n_points float64) nor the
        // outputs (n_series float64, even with no points)
        let cells = n_series
            .checked_mul(n_points)
            .filter(|&c| c <= isize::MAX as usize / 8 && n_series <= isize::MAX as usize / 8)
            .ok_or(too_many)?;
        // SAFETY: by the caller.
        let (m, s, rss, n) = unsafe {
            (
                slice(measured, cells)?,
                slice(simulated, cells)?,
                slice_mut(out_rss, n_series)?,
                slice_mut(out_n, n_series)?,
            )
        };
        Ok(code(crate::rss_batch(
            m,
            s,
            n_series,
            n_points,
            current(),
            rss,
            n,
        )))
    };
    run().unwrap_or_else(|e| e)
}

/// The force layout of Zen mode (`crate::force_layout`): `iters` iterations of livegraph's `relayout` on `n` nodes.
/// `x`, `y`, `z`, `vx`, `vy`, `vz` (`n` float64 each) hold the start, the seeded positions and velocities, and receive
/// the result, every NaN as `0x7ff8000000000000`. `r` (`n` float64) is each node's radius, `role` (`n` u32) its role
/// (0 node, 1 mover, 2 hub), `group` (`n` u32) its group: an index into `anchors` (`n_groups × 3` float64, each
/// group's x, y, z). `links` (`n_links × 2` u32) are the springs, source and target node of each. `spread` and `alpha`
/// (where alpha starts: 1, or 0.6 for a warm layout) are livegraph's. Returns 0 or an error code: 8 for buffers that
/// would not fit in the address space, 9 for a null or misaligned pointer, 12 for a group without an anchor or a link
/// to a node that is not there, 13 for an unknown role; and then nothing is written.
///
/// # Safety
/// Every pointer points to a buffer of the stated length from `atlas_alloc_f64` (`x` to `vz`, `r`, `anchors`) or
/// `atlas_alloc_u32` (`role`, `group`, `links`); the six state buffers overlap nothing.
#[unsafe(no_mangle)]
#[allow(clippy::too_many_arguments)]
pub unsafe extern "C" fn atlas_force_layout(
    n: usize,
    x: *mut f64,
    y: *mut f64,
    z: *mut f64,
    vx: *mut f64,
    vy: *mut f64,
    vz: *mut f64,
    r: *const f64,
    role: *const u32,
    group: *const u32,
    n_groups: usize,
    anchors: *const f64,
    n_links: usize,
    links: *const u32,
    spread: f64,
    alpha: f64,
    iters: u32,
) -> i32 {
    let run = || -> Result<i32, i32> {
        // no buffer may be larger than isize::MAX bytes: the state (n float64 each), the anchors (24 bytes a group)
        // and the links (8 bytes each)
        let most = isize::MAX as usize;
        if n > most / 8 || n_groups > most / 24 || n_links > most / 8 {
            return Err(Error::TooMany(n).code());
        }
        // SAFETY: by the caller; `[f64; 3]` and `ForceLink` (two u32, `repr(C)`) have the layout of the buffers.
        let (r, role, group, anchors, links) = unsafe {
            (
                slice(r, n)?,
                slice(role, n)?,
                slice(group, n)?,
                slice(anchors as *const [f64; 3], n_groups)?,
                slice(links as *const ForceLink, n_links)?,
            )
        };
        // SAFETY: by the caller, six buffers that overlap nothing.
        let (x, y, z, vx, vy, vz) = unsafe {
            (
                slice_mut(x, n)?,
                slice_mut(y, n)?,
                slice_mut(z, n)?,
                slice_mut(vx, n)?,
                slice_mut(vy, n)?,
                slice_mut(vz, n)?,
            )
        };
        let role: Vec<Role> = role
            .iter()
            .map(|&c| Role::from_code(c).ok_or(BAD_ROLE))
            .collect::<Result<_, i32>>()?;
        let params = ForceParams {
            r,
            role: &role,
            group,
            anchors,
            spread,
            alpha,
        };
        let mut state = ForceState {
            x,
            y,
            z,
            vx,
            vy,
            vz,
        };
        Ok(code(crate::force_layout(
            &mut state,
            links,
            &params,
            iters,
            current(),
        )))
    };
    run().unwrap_or_else(|e| e)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::changepoint::detect_batch;
    use crate::{ForceLink, ForceParams, ForceState, Role};
    #[cfg(target_arch = "wasm32")]
    use wasm_bindgen_test::wasm_bindgen_test as test;

    const UNTOUCHED: u32 = 0xdead_beef;

    /// Two INVENTED series of 12 values each, a step in both.
    fn two_steps() -> Vec<f64> {
        (0..24)
            .map(|i| if i % 12 < 6 { 0.0 } else { 1.0 })
            .collect()
    }

    /// Calls the export on buffers of the right size filled with [`UNTOUCHED`].
    fn call(
        ys: &[f64],
        n_series: usize,
        n: usize,
        pen: u32,
        floor: f64,
    ) -> (i32, Vec<u32>, Vec<u32>) {
        let mut out = vec![UNTOUCHED; 3 * ys.len()];
        let mut counts = vec![UNTOUCHED; 2];
        // SAFETY: the buffers have the lengths the arguments state, or the call refuses them before reading.
        let rc = unsafe {
            atlas_cp_detect_batch(
                ys.as_ptr(),
                n_series,
                n,
                pen,
                floor,
                out.as_mut_ptr(),
                counts.as_mut_ptr(),
            )
        };
        (rc, out, counts)
    }

    #[test]
    fn abi_version_is_4() {
        assert_eq!(atlas_abi_version(), 4);
    }

    #[test]
    fn changepoint_abi_writes_the_detector_s_triples() {
        let ys = two_steps();
        for (code, pen) in [(0, Penalty::Mbic), (1, Penalty::Bic)] {
            let (mut changes, mut found) = (Vec::new(), Vec::new());
            detect_batch(&ys, 12, pen, 0.1, &mut changes, &mut found);
            let (rc, out, counts) = call(&ys, 2, 12, code, 0.1);
            assert_eq!(rc, 2);
            assert_eq!(counts, found);
            let want: Vec<u32> = changes
                .iter()
                .flat_map(|c| [c.at as u32, c.from as u32, c.to as u32])
                .collect();
            assert_eq!(&out[..want.len()], &want[..]);
            assert!(out[want.len()..].iter().all(|&v| v == UNTOUCHED));
        }
    }

    #[test]
    fn changepoint_abi_errors_write_nothing() {
        let ys = two_steps();
        let cases = [
            (2, 12, 2, 0.1, -10),
            (2, 12, u32::MAX, 0.1, -10),
            (2, 12, 0, f64::NAN, -11),
            (2, 12, 0, f64::INFINITY, -11),
            (2, 12, 0, -0.1, -11),
            (usize::MAX, 2, 0, 0.1, -8),
            (0, i32::MAX as usize + 1, 0, 0.1, -8),
        ];
        for (n_series, n, pen, floor, want) in cases {
            let (rc, out, counts) = call(&ys, n_series, n, pen, floor);
            assert_eq!(rc, want, "{n_series} x {n}, pen {pen}, floor {floor}");
            assert!(out.iter().chain(&counts).all(|&v| v == UNTOUCHED));
        }
    }

    #[test]
    fn changepoint_abi_refuses_null_and_misaligned_pointers() {
        let ys = two_steps();
        let mut out = vec![UNTOUCHED; 3 * ys.len()];
        let mut counts = vec![UNTOUCHED; 2];
        let (y, o, c) = (ys.as_ptr(), out.as_mut_ptr(), counts.as_mut_ptr());
        let odd = y.wrapping_byte_add(4);
        for (y, o, c) in [
            (std::ptr::null(), o, c),
            (odd, o, c),
            (y, std::ptr::null_mut(), c),
            (y, o, std::ptr::null_mut()),
        ] {
            // SAFETY: a refused pointer is not read; the others have the stated lengths.
            assert_eq!(unsafe { atlas_cp_detect_batch(y, 2, 12, 0, 0.1, o, c) }, -9);
        }
        assert!(out.iter().chain(&counts).all(|&v| v == UNTOUCHED));
    }

    #[test]
    fn changepoint_abi_takes_an_empty_batch() {
        for (n_series, n) in [(0, 12), (2, 0), (0, 0)] {
            // SAFETY: no buffer of length 0 is read or written.
            let rc = unsafe {
                atlas_cp_detect_batch(
                    std::ptr::null(),
                    n_series,
                    n,
                    0,
                    0.1,
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            assert_eq!(rc, 0, "{n_series} x {n}");
        }
    }

    /// Two INVENTED series of 6 points, with NaN on either side, and the kernel's output for them.
    fn two_series() -> (Vec<f64>, Vec<f64>) {
        let nan = f64::NAN;
        (
            vec![1.0, nan, 3.0, 4.0, 5.0, 2.5, 0.0, 1.0, 2.0, 3.0, nan, nan],
            vec![0.0, 2.0, nan, 4.0, 1.0, 2.0, 0.5, 1.0, 2.0, 2.0, 7.0, nan],
        )
    }

    /// Calls the rss export on buffers of the right size filled with [`UNTOUCHED`] (bits, for the sums).
    fn call_rss(
        m: &[f64],
        s: &[f64],
        n_series: usize,
        n_points: usize,
    ) -> (i32, Vec<u64>, Vec<u32>) {
        let mut rss = vec![f64::from_bits(UNTOUCHED as u64); 2];
        let mut n = vec![UNTOUCHED; 2];
        // SAFETY: the buffers have the lengths the arguments state, or the call refuses them before reading.
        let rc = unsafe {
            atlas_rss_batch(
                m.as_ptr(),
                s.as_ptr(),
                n_series,
                n_points,
                rss.as_mut_ptr(),
                n.as_mut_ptr(),
            )
        };
        (rc, rss.iter().map(|x| x.to_bits()).collect(), n)
    }

    #[test]
    fn rss_abi_writes_the_kernel_s_sums_and_counts() {
        let (m, s) = two_series();
        let (mut want, mut want_n) = ([0.0; 2], [0u32; 2]);
        crate::rss_batch(&m, &s, 2, 6, Isa::Scalar, &mut want, &mut want_n).unwrap();
        assert_eq!((want, want_n), ([17.25, 1.25], [4, 4]));
        let (rc, rss, n) = call_rss(&m, &s, 2, 6);
        assert_eq!(rc, 0);
        assert_eq!(rss, want.map(f64::to_bits));
        assert_eq!(n, want_n);
    }

    #[test]
    fn rss_abi_errors_write_nothing() {
        let (m, s) = two_series();
        // more values than a usize counts; more bytes than one buffer may hold (the inputs, or with no points
        // the outputs alone)
        for (n_series, n_points) in [
            (usize::MAX / 2, 3),
            (isize::MAX as usize / 8 + 1, 1),
            (isize::MAX as usize / 8 + 1, 0),
        ] {
            let (rc, rss, n) = call_rss(&m, &s, n_series, n_points);
            assert_eq!(rc, 8, "{n_series} x {n_points}");
            assert!(
                rss.iter().all(|&b| b == UNTOUCHED as u64) && n.iter().all(|&v| v == UNTOUCHED)
            );
        }
    }

    #[test]
    fn rss_abi_refuses_null_and_misaligned_pointers() {
        let (m, s) = two_series();
        let mut rss = vec![0.0f64; 2];
        let mut n = vec![UNTOUCHED; 2];
        let (pm, ps, pr, pn) = (m.as_ptr(), s.as_ptr(), rss.as_mut_ptr(), n.as_mut_ptr());
        let odd = pm.wrapping_byte_add(4);
        for (pm, ps, pr, pn) in [
            (std::ptr::null(), ps, pr, pn),
            (odd, ps, pr, pn),
            (pm, std::ptr::null(), pr, pn),
            (pm, ps, std::ptr::null_mut(), pn),
            (pm, ps, pr, std::ptr::null_mut()),
        ] {
            // SAFETY: a refused pointer is not read; the others have the stated lengths.
            assert_eq!(unsafe { atlas_rss_batch(pm, ps, 2, 6, pr, pn) }, 9);
        }
        assert!(rss.iter().all(|&x| x == 0.0) && n.iter().all(|&v| v == UNTOUCHED));
    }

    #[test]
    fn rss_abi_takes_an_empty_batch() {
        // SAFETY: no buffer of length 0 is read or written.
        let none = |n_series, n_points| unsafe {
            atlas_rss_batch(
                std::ptr::null(),
                std::ptr::null(),
                n_series,
                n_points,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        assert_eq!(none(0, 12), 0);
        assert_eq!(none(0, 0), 0);
        // series of no points still get their sum and count
        let mut rss = [-1.0f64; 2];
        let mut n = [UNTOUCHED; 2];
        // SAFETY: the inputs are empty; the outputs have room for 2 series.
        let rc = unsafe {
            atlas_rss_batch(
                std::ptr::null(),
                std::ptr::null(),
                2,
                0,
                rss.as_mut_ptr(),
                n.as_mut_ptr(),
            )
        };
        assert_eq!((rc, rss, n), (0, [0.0; 2], [0; 2]));
    }

    /// An INVENTED graph of 6 nodes in 2 groups as the ABI takes it: positions and velocities, radii, role codes,
    /// groups, 2 anchors (x, y, z each), 4 links (source, target each).
    struct AbiGraph {
        state: [Vec<f64>; 6],
        r: Vec<f64>,
        role: Vec<u32>,
        group: Vec<u32>,
        anchors: Vec<f64>,
        links: Vec<u32>,
    }

    fn six() -> AbiGraph {
        AbiGraph {
            state: [
                vec![0.0, 10.0, 20.0, 200.0, 210.0, 220.0],
                vec![0.0, 5.0, -5.0, 0.0, 5.0, -5.0],
                vec![1.0, 0.0, 0.0, 1.0, 0.0, 0.0],
                vec![0.0, 0.5, 0.0, 0.0, 0.0, 0.0],
                vec![0.0; 6],
                vec![0.0; 6],
            ],
            r: vec![7.0, 4.0, 2.0, 7.0, 4.0, 2.0],
            role: vec![2, 0, 1, 2, 0, 1],
            group: vec![0, 0, 0, 1, 1, 1],
            anchors: vec![0.0, 0.0, 0.0, 250.0, 0.0, 0.0],
            links: vec![0, 1, 0, 2, 3, 4, 1, 4],
        }
    }

    /// Calls the force export on `g` with the stated sizes.
    fn call_force(g: &mut AbiGraph, n: usize, n_groups: usize, n_links: usize) -> i32 {
        let [x, y, z, vx, vy, vz] = &mut g.state;
        // SAFETY: the buffers have the lengths the arguments state, or the call refuses them before reading.
        unsafe {
            atlas_force_layout(
                n,
                x.as_mut_ptr(),
                y.as_mut_ptr(),
                z.as_mut_ptr(),
                vx.as_mut_ptr(),
                vy.as_mut_ptr(),
                vz.as_mut_ptr(),
                g.r.as_ptr(),
                g.role.as_ptr(),
                g.group.as_ptr(),
                n_groups,
                g.anchors.as_ptr(),
                n_links,
                g.links.as_ptr(),
                1.5,
                1.0,
                12,
            )
        }
    }

    fn state_bits(g: &AbiGraph) -> Vec<u64> {
        g.state.iter().flatten().map(|v| v.to_bits()).collect()
    }

    #[test]
    fn force_abi_writes_the_kernel_s_layout() {
        let mut g = six();
        let mut want = g.state.clone();
        let role = [Role::Hub, Role::Node, Role::Mover].repeat(2);
        let anchors = [[0.0, 0.0, 0.0], [250.0, 0.0, 0.0]];
        let links: Vec<ForceLink> = g
            .links
            .chunks_exact(2)
            .map(|l| ForceLink { a: l[0], b: l[1] })
            .collect();
        let p = ForceParams {
            r: &g.r,
            role: &role,
            group: &g.group,
            anchors: &anchors,
            spread: 1.5,
            alpha: 1.0,
        };
        let [x, y, z, vx, vy, vz] = &mut want;
        let mut st = ForceState {
            x,
            y,
            z,
            vx,
            vy,
            vz,
        };
        crate::force_layout(&mut st, &links, &p, 12, Isa::Scalar).unwrap();
        assert_ne!(want, g.state, "the layout moved nothing");
        assert_eq!(call_force(&mut g, 6, 2, 4), 0);
        assert_eq!(
            state_bits(&g),
            want.iter()
                .flatten()
                .map(|v| v.to_bits())
                .collect::<Vec<_>>()
        );
    }

    #[test]
    fn force_abi_errors_write_nothing() {
        let before = state_bits(&six());
        // an unknown role; a group without an anchor; a link to a node that is not there
        let mut g = six();
        g.role[4] = 3;
        assert_eq!(call_force(&mut g, 6, 2, 4), 13);
        let mut g = six();
        g.group[2] = 2;
        assert_eq!(call_force(&mut g, 6, 2, 4), 12);
        assert_eq!(call_force(&mut g, 6, 1, 4), 12);
        let mut g = six();
        g.links[7] = 6;
        assert_eq!(call_force(&mut g, 6, 2, 4), 12);
        assert_eq!(state_bits(&g), before);
        // more bytes than one buffer may hold: positions, anchors or links
        let mut g = six();
        for (n, n_groups, n_links) in [
            (isize::MAX as usize / 8 + 1, 2, 4),
            (6, isize::MAX as usize / 24 + 1, 4),
            (6, 2, isize::MAX as usize / 8 + 1),
        ] {
            assert_eq!(
                call_force(&mut g, n, n_groups, n_links),
                8,
                "{n} {n_groups} {n_links}"
            );
        }
        assert_eq!(state_bits(&g), before);
    }

    #[test]
    fn force_abi_refuses_null_and_misaligned_pointers() {
        let mut g = six();
        let before = state_bits(&g);
        for k in 0..11 {
            for bad in [true, false] {
                let [x, y, z, vx, vy, vz] = &mut g.state;
                let mut m = [
                    x.as_mut_ptr(),
                    y.as_mut_ptr(),
                    z.as_mut_ptr(),
                    vx.as_mut_ptr(),
                    vy.as_mut_ptr(),
                    vz.as_mut_ptr(),
                ];
                let (mut r, mut role, mut group) =
                    (g.r.as_ptr(), g.role.as_ptr(), g.group.as_ptr());
                let (mut anchors, mut links) = (g.anchors.as_ptr(), g.links.as_ptr());
                match k {
                    0..=5 => {
                        m[k] = if bad {
                            std::ptr::null_mut()
                        } else {
                            m[k].wrapping_byte_add(4)
                        }
                    }
                    6 => {
                        r = if bad {
                            std::ptr::null()
                        } else {
                            r.wrapping_byte_add(4)
                        }
                    }
                    7 => {
                        role = if bad {
                            std::ptr::null()
                        } else {
                            role.wrapping_byte_add(2)
                        }
                    }
                    8 => {
                        group = if bad {
                            std::ptr::null()
                        } else {
                            group.wrapping_byte_add(2)
                        }
                    }
                    9 => {
                        anchors = if bad {
                            std::ptr::null()
                        } else {
                            anchors.wrapping_byte_add(4)
                        }
                    }
                    _ => {
                        links = if bad {
                            std::ptr::null()
                        } else {
                            links.wrapping_byte_add(2)
                        }
                    }
                }
                // SAFETY: a refused pointer is not read; the others have the stated lengths.
                let rc = unsafe {
                    atlas_force_layout(
                        6, m[0], m[1], m[2], m[3], m[4], m[5], r, role, group, 2, anchors, 4,
                        links, 1.5, 1.0, 12,
                    )
                };
                assert_eq!(rc, 9, "pointer {k}, null {bad}");
            }
        }
        assert_eq!(state_bits(&g), before);
    }

    #[test]
    fn force_abi_takes_an_empty_graph() {
        let null = std::ptr::null_mut::<f64>();
        // SAFETY: no buffer of length 0 is read or written.
        let rc = unsafe {
            atlas_force_layout(
                0,
                null,
                null,
                null,
                null,
                null,
                null,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                0,
                std::ptr::null(),
                0,
                std::ptr::null(),
                1.0,
                1.0,
                220,
            )
        };
        assert_eq!(rc, 0);
    }
}
