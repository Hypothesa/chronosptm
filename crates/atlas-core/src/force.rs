//! The force layout of Zen mode: the iterations of livegraph's `relayout` (livegraph 1.0.0, MIT, Copyright (c) 2026
//! Aditya Mishra; `atlas/web/src/vendor/livegraph/viewer.js`, the function `relayout`), as a kernel. The viewer keeps
//! the seeding (each group's anchor on a golden-angle sphere, each node near its group's anchor), the camera and the
//! drawing; it hands the seeded positions here (`opts.layoutKernel`, its `CHANGES.md`) and draws what comes back.
//!
//! Positions and velocities are float64 structure-of-arrays ([`ForceState`]: x, y, z, vx, vy, vz). One iteration, with
//! `alpha = (1 − it / iters) · alpha0` falling over the iterations (`alpha0` is 1 for a full layout, 0.6 for a warm
//! one), is livegraph's three steps on the positions at the start of the iteration:
//!
//! 1. **Repulsion.** Every two nodes i ≠ j with `d² = dx² + dy² + dz² + 0.01` not above 90000 (livegraph's cut-off,
//!    `if (d2 > 90000) continue`) push each other apart: node i's velocity gains
//!    `alpha · Σ_j (x_i − x_j) · k_ij (r_i + r_j) / (d² · d)`, with `k_ij` 30 when both are movers and `90 · spread`
//!    otherwise. (livegraph's `s = k (r_a + r_b) / d² · alpha` along the unit vector `dx / d`, with alpha taken out
//!    of the sum.)
//! 2. **Springs**, in link order: with `d = |x_b − x_a|` (1 when 0), the rest length `want` is 200 between groups, else
//!    `26 + max(r_a, r_b) · 2.4` between a hub and a node that is not one, else `34 · spread`; the stiffness `k` is
//!    `0.008 / max(1, x_a, x_b)` between groups (`x_n` the number of links between groups that touch node n), else
//!    `0.06 / max(1, spread)`; `f = (d − want) / d · k · alpha`, and `v_a += dx · f · w_a`, `v_b −= dx · f · w_b`, with
//!    `w` 1 for a mover and 0.4 for any other node.
//! 3. **Pull, damping, positions**, in node order: `v += (anchor − x) · pull · alpha` toward the node's group's anchor,
//!    `pull` 0.03 for a hub and 0.018 for any other node; `v *= 0.6`; `x += v`.
//!
//! # The canonical order
//!
//! The scalar kernel is the definition. IEEE float64 add, sub, mul, div and sqrt, no fused multiply-add (no kernel is
//! compiled with `fma`, and Rust never contracts `a * b + c`), each expression evaluated left to right as written
//! above and in [`repel_scalar`], [`Prepared::springs`] and [`Prepared::pull_and_move`]:
//!
//! - for each node i, the terms of the repulsion go over j in index order into four accumulators by `j mod 4` per axis,
//!   each starting at +0.0, and the four are combined as `(a0 + a1) + (a2 + a3)`; a pair beyond the cut-off, and
//!   j = i, add nothing; the term of j for i is `(x_i − x_j) · w` with `w = k (r_i + r_j) / (d² · √d²)`;
//! - then the velocities gain the repulsion times alpha in node order; then the springs in link order; then the pulls,
//!   the damping and the positions in node order (positions are updated at the end of the iteration);
//! - `max(a, b)` is `if a > b { a } else { b }`; `sqrt` is IEEE's, so a length is `sqrt((dx² + dy²) + dz²)` where
//!   livegraph calls `Math.hypot`;
//! - every NaN the outputs hold is written as `f64::NAN` (`0x7ff8_0000_0000_0000`): instruction sets differ in the NaN
//!   they produce, and wasm leaves it unspecified.
//!
//! This need not equal livegraph's own JavaScript loop bit for bit (that loop adds each pair's push straight to both
//! velocities as it goes, divides dx by d, multiplies by alpha inside the sum and calls `Math.hypot`); it equals itself
//! on every instruction set.
//!
//! Every kernel computes each pair once, as livegraph does, in the row of its lower node i: the term of i for j is the
//! negation of the term of j for i to the bit (`x_j − x_i` is `−(x_i − x_j)` in IEEE arithmetic, and `d²` and `w`
//! are the same), and it goes into j's accumulator `i mod 4` at once. Those terms reach j's accumulators in increasing
//! i, all before j's own row adds the nodes after j in increasing order: the order above.
//!
//! The SIMD kernels ([`simd::repel`]) hold the four accumulators of an axis in 4 float64 lanes
//! ([`crate::lanes::Lanes4d`]: one `__m256d` on AVX2, two `float64x2_t` on NEON, two `v128` on simd128 and relaxed
//! SIMD), lane q for the nodes j ≡ q (mod 4), so each lane runs its accumulator's sums in the scalar order, and
//! subtract a block's terms from the 4 nodes' held accumulators in one step. A pair beyond the cut-off, the nodes up
//! to i in the first block and the padding after the last node add +0.0 through a lane mask where the scalar kernel
//! adds nothing: the same bits, because an accumulator is never -0.0 (it starts at +0.0, and a sum of two numbers is
//! -0.0 only when both are), and `x + 0.0` and `x − 0.0` are `x` for every other x (NaN stays NaN). A block of 4 whose
//! every pair is beyond the cut-off is skipped, which adds nothing too. The cut-off is the ordered `d² > 90000`, false
//! on NaN on every instruction set. Only the repulsion (n² / 2 pairs per iteration) is in lanes; the springs, the
//! pulls and the combination of the accumulators are scalar code that every instruction set shares. The relaxed-SIMD
//! build differs from simd128 only in `select` (`i64x2.relaxed_laneselect`, on masks whose lanes are all ones or all
//! zeros, where it equals `v128.bitselect`); no relaxed arithmetic is used.
//!
//! Constants and rules carried over from `relayout` (lines of viewer.js as the zip has it; the atlas's patch moves
//! them down by 1 to 3): the iterations `round((warm ? 70 : 220) ·
//! min(1, 1500 / n))`, at least 1 (203, [`iterations`]); `spread = clamp(√(400 / n), 1, 2.4)` (204, [`spread`]);
//! alpha (206); the softening 0.01 and the cut-off 90000 (211–212); the repulsion strengths 30 and `90 · spread`
//! (213); the springs' rest lengths, stiffnesses and weights (220–222); the pulls 0.03 and 0.018 (225–226); the
//! damping 0.6 (227); the links between groups counted per node (196–197). The anchors on the golden-angle sphere
//! (190–195, [`anchors`]) and the seeding (198–202) stay in the viewer.

use crate::{check_isa, check_len, Error, Isa, Result};

/// A pair of nodes with `d² + 0.01` above this does not repel (viewer.js:212).
const CUTOFF2: f64 = 90000.0;
/// Added to every squared distance in the repulsion (viewer.js:211).
const SOFTENING: f64 = 0.01;
/// The repulsion strength of two movers (viewer.js:213).
const MOVER_REPULSION: f64 = 30.0;
/// The repulsion strength of any other pair, per unit of `spread` (viewer.js:213).
const REPULSION: f64 = 90.0;
/// The velocity a node keeps from one iteration to the next (viewer.js:227).
const DAMPING: f64 = 0.6;

/// What a node is to the layout: the role of its kind in livegraph (`kinds[kind].role`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u32)]
pub enum Role {
    /// Any other node (livegraph's `node`, and every role it gives no rule).
    Node = 0,
    /// A small satellite: two movers repel each other less, and a mover follows its springs fully.
    Mover = 1,
    /// A bright anchor: pulled harder toward its group's anchor; its springs to nodes that are not hubs are longer.
    Hub = 2,
}

impl Role {
    /// The role of a wasm ABI code: 0 node, 1 mover, 2 hub.
    pub fn from_code(code: u32) -> Option<Role> {
        match code {
            0 => Some(Role::Node),
            1 => Some(Role::Mover),
            2 => Some(Role::Hub),
            _ => None,
        }
    }
}

/// The positions and velocities of n nodes, structure of arrays, n each: read as the start, written with the result.
#[derive(Debug)]
pub struct ForceState<'a> {
    /// Positions.
    pub x: &'a mut [f64],
    pub y: &'a mut [f64],
    pub z: &'a mut [f64],
    /// Velocities (the viewer starts every layout from 0).
    pub vx: &'a mut [f64],
    pub vy: &'a mut [f64],
    pub vz: &'a mut [f64],
}

/// A link: a spring between nodes `a` and `b` (indices into the state). Laid out as two u32, as the wasm ABI passes
/// them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(C)]
pub struct ForceLink {
    /// The source node.
    pub a: u32,
    /// The target node.
    pub b: u32,
}

/// What the layout keeps fixed: each node's radius, role and group (n each), each group's anchor, and two numbers.
#[derive(Debug, Clone, Copy)]
pub struct ForceParams<'a> {
    /// Each node's radius (livegraph's `r`).
    pub r: &'a [f64],
    /// Each node's role.
    pub role: &'a [Role],
    /// Each node's group: an index into `anchors`.
    pub group: &'a [u32],
    /// Each group's anchor, the point its nodes are pulled toward: x, y, z.
    pub anchors: &'a [[f64; 3]],
    /// livegraph's `spread` ([`spread`]).
    pub spread: f64,
    /// alpha at the first iteration: 1 for a full layout, 0.6 for a warm one (nodes added while live).
    pub alpha: f64,
}

/// livegraph's `spread` for n nodes: `clamp(√(400 / n), 1, 2.4)`, n = 0 counted as 1 (viewer.js:204).
pub fn spread(n: usize) -> f64 {
    (400.0 / n.max(1) as f64).sqrt().clamp(1.0, 2.4)
}

/// livegraph's number of iterations for n nodes: `round((warm ? 70 : 220) · min(1, 1500 / n))`, at least 1, n = 0
/// counted as 1 (viewer.js:203).
pub fn iterations(n: usize, warm: bool) -> u32 {
    let base = if warm { 70.0 } else { 220.0 };
    ((base * (1500.0 / n.max(1) as f64).min(1.0)).round() as u32).max(1)
}

/// livegraph's anchors of `groups` groups (in their order) for a graph of n nodes, on a golden-angle sphere of radius
/// `130 + 18 · groups + 9 √n` (0 for one group), squashed to 0.82 in y (viewer.js:190–195). The viewer computes its
/// own; this is for tests and benchmarks. `cos` and `sin` are the platform's.
pub fn anchors(groups: usize, n: usize) -> Vec<[f64; 3]> {
    let nc = groups.max(1) as f64;
    let big = if groups <= 1 {
        0.0
    } else {
        130.0 + nc * 18.0 + (n as f64).sqrt() * 9.0
    };
    (0..groups)
        .map(|i| {
            let y = 1.0 - (2.0 * (i as f64 + 0.5)) / nc;
            let r = (1.0 - y * y).sqrt();
            let t = i as f64 * 2.39996 + 0.6;
            [t.cos() * r * big, y * big * 0.82, t.sin() * r * big]
        })
        .collect()
}

/// Lays out n nodes: `iters` iterations of livegraph's `relayout` (this module's documentation) from the positions
/// and velocities in `state`, which receives the result, every NaN as `f64::NAN`. The same bits on every instruction
/// set. `iters` = 0 changes nothing (but NaN payloads). n is `state.x.len()`; every other array of `state` and the
/// `r`, `role` and `group` of `params` must be as long; every group must have an anchor and every link's nodes must
/// exist. On an error nothing is written.
pub fn force_layout(
    state: &mut ForceState,
    links: &[ForceLink],
    params: &ForceParams,
    iters: u32,
    isa: Isa,
) -> Result<()> {
    let n = state.x.len();
    check_len("y", n, state.y.len())?;
    check_len("z", n, state.z.len())?;
    check_len("vx", n, state.vx.len())?;
    check_len("vy", n, state.vy.len())?;
    check_len("vz", n, state.vz.len())?;
    check_len("r", n, params.r.len())?;
    check_len("role", n, params.role.len())?;
    check_len("group", n, params.group.len())?;
    // nodes are indexed with u32 links and numbered in i32 lanes
    if n > i32::MAX as usize {
        return Err(Error::TooMany(n));
    }
    let groups = params.anchors.len();
    if let Some(&g) = params.group.iter().find(|&&g| g as usize >= groups) {
        return Err(Error::Index {
            what: "group",
            index: g as usize,
            len: groups,
        });
    }
    for l in links {
        for end in [l.a, l.b] {
            if end as usize >= n {
                return Err(Error::Index {
                    what: "link",
                    index: end as usize,
                    len: n,
                });
            }
        }
    }
    check_isa(isa)?;
    let mut p = Prepared::new(state, links, params);
    let (vx, vy, vz) = (&mut *state.vx, &mut *state.vy, &mut *state.vz);
    for it in 0..iters {
        let alpha = (1.0 - it as f64 / iters as f64) * params.alpha;
        {
            let rp = p.repel();
            match isa {
                Isa::Scalar => repel_scalar(&rp, alpha, vx, vy, vz),
                _ => crate::lanes::force_repel(isa, &rp, alpha, vx, vy, vz),
            }
        }
        p.springs(alpha, vx, vy, vz);
        p.pull_and_move(alpha, vx, vy, vz);
    }
    let canon = |v: f64| if v.is_nan() { f64::NAN } else { v };
    for (out, pos) in [
        (&mut *state.x, &p.x),
        (&mut *state.y, &p.y),
        (&mut *state.z, &p.z),
    ] {
        for (o, &v) in out.iter_mut().zip(pos) {
            *o = canon(v);
        }
    }
    for v in [vx, vy, vz] {
        for x in v.iter_mut() {
            *x = canon(*x);
        }
    }
    Ok(())
}

/// One spring, its rules applied: the nodes, rest length, stiffness and the two weights.
struct Spring {
    a: usize,
    b: usize,
    want: f64,
    k: f64,
    wa: f64,
    wb: f64,
}

/// What every iteration reads: the positions (padded with +0.0 to a multiple of 4), the radii and repulsion strengths
/// per node (padded with +0.0), the springs, and each node's pull and anchor.
struct Prepared {
    n: usize,
    x: Vec<f64>,
    y: Vec<f64>,
    z: Vec<f64>,
    r: Vec<f64>,
    /// The strength of node j's repulsion of a mover: 30 when j is a mover, `90 · spread` when not.
    k_mover: Vec<f64>,
    /// The strength of node j's repulsion of any other node: `90 · spread`.
    k_other: Vec<f64>,
    mover: Vec<bool>,
    springs: Vec<Spring>,
    pull: Vec<f64>,
    anchor: Vec<[f64; 3]>,
}

/// `if a > b { a } else { b }`.
#[inline(always)]
fn max(a: f64, b: f64) -> f64 {
    if a > b {
        a
    } else {
        b
    }
}

impl Prepared {
    fn new(state: &ForceState, links: &[ForceLink], params: &ForceParams) -> Prepared {
        let n = state.x.len();
        let padded = n.div_ceil(4) * 4;
        let pad = |v: &[f64]| {
            let mut p = v.to_vec();
            p.resize(padded, 0.0);
            p
        };
        let mover: Vec<bool> = params.role.iter().map(|&r| r == Role::Mover).collect();
        let hub = |i: usize| params.role[i] == Role::Hub;
        let other = REPULSION * params.spread;
        let mut k_mover: Vec<f64> = mover
            .iter()
            .map(|&m| if m { MOVER_REPULSION } else { other })
            .collect();
        k_mover.resize(padded, 0.0);
        let mut k_other = vec![other; n];
        k_other.resize(padded, 0.0);
        let cross = |l: &ForceLink| params.group[l.a as usize] != params.group[l.b as usize];
        // the links between groups that touch each node (viewer.js:196–197)
        let mut xdeg = vec![0u32; n];
        for l in links.iter().filter(|l| cross(l)) {
            xdeg[l.a as usize] += 1;
            xdeg[l.b as usize] += 1;
        }
        let springs = links
            .iter()
            .map(|l| {
                let (a, b) = (l.a as usize, l.b as usize);
                let (want, k) = if cross(l) {
                    (200.0, 0.008 / xdeg[a].max(xdeg[b]).max(1) as f64)
                } else if hub(a) != hub(b) {
                    (
                        26.0 + max(params.r[a], params.r[b]) * 2.4,
                        0.06 / max(1.0, params.spread),
                    )
                } else {
                    (34.0 * params.spread, 0.06 / max(1.0, params.spread))
                };
                let weight = |i: usize| if mover[i] { 1.0 } else { 0.4 };
                Spring {
                    a,
                    b,
                    want,
                    k,
                    wa: weight(a),
                    wb: weight(b),
                }
            })
            .collect();
        Prepared {
            n,
            x: pad(state.x),
            y: pad(state.y),
            z: pad(state.z),
            r: pad(params.r),
            k_mover,
            k_other,
            pull: (0..n).map(|i| if hub(i) { 0.03 } else { 0.018 }).collect(),
            anchor: params
                .group
                .iter()
                .map(|&g| params.anchors[g as usize])
                .collect(),
            mover,
            springs,
        }
    }

    fn repel(&self) -> Repel<'_> {
        Repel {
            n: self.n,
            x: &self.x,
            y: &self.y,
            z: &self.z,
            r: &self.r,
            k_mover: &self.k_mover,
            k_other: &self.k_other,
            mover: &self.mover,
        }
    }

    /// The springs, in link order.
    fn springs(&self, alpha: f64, vx: &mut [f64], vy: &mut [f64], vz: &mut [f64]) {
        let (x, y, z) = (&self.x, &self.y, &self.z);
        for s in &self.springs {
            let (a, b) = (s.a, s.b);
            let dx = x[b] - x[a];
            let dy = y[b] - y[a];
            let dz = z[b] - z[a];
            let d = (dx * dx + dy * dy + dz * dz).sqrt();
            let d = if d > 0.0 { d } else { 1.0 };
            let f = (d - s.want) / d * s.k * alpha;
            vx[a] += dx * f * s.wa;
            vy[a] += dy * f * s.wa;
            vz[a] += dz * f * s.wa;
            vx[b] -= dx * f * s.wb;
            vy[b] -= dy * f * s.wb;
            vz[b] -= dz * f * s.wb;
        }
    }

    /// The pull toward each node's anchor, the damping and the positions, in node order.
    fn pull_and_move(&mut self, alpha: f64, vx: &mut [f64], vy: &mut [f64], vz: &mut [f64]) {
        for i in 0..self.n {
            let (pull, [ax, ay, az]) = (self.pull[i], self.anchor[i]);
            vx[i] += (ax - self.x[i]) * pull * alpha;
            vy[i] += (ay - self.y[i]) * pull * alpha;
            vz[i] += (az - self.z[i]) * pull * alpha;
            vx[i] *= DAMPING;
            vy[i] *= DAMPING;
            vz[i] *= DAMPING;
            self.x[i] += vx[i];
            self.y[i] += vy[i];
            self.z[i] += vz[i];
        }
    }
}

/// What the repulsion reads: n nodes; positions, radii and strengths padded with +0.0 to a multiple of 4.
pub(crate) struct Repel<'a> {
    pub(crate) n: usize,
    pub(crate) x: &'a [f64],
    pub(crate) y: &'a [f64],
    pub(crate) z: &'a [f64],
    pub(crate) r: &'a [f64],
    pub(crate) k_mover: &'a [f64],
    pub(crate) k_other: &'a [f64],
    pub(crate) mover: &'a [bool],
}

impl Repel<'_> {
    /// The strengths of node i's repulsion by every node j.
    #[inline(always)]
    pub(crate) fn k(&self, i: usize) -> &[f64] {
        if self.mover[i] {
            self.k_mover
        } else {
            self.k_other
        }
    }
}

/// `(a0 + a1) + (a2 + a3)`; shared by every instruction set.
#[inline(always)]
pub(crate) fn combine(a: [f64; 4]) -> f64 {
    (a[0] + a[1]) + (a[2] + a[3])
}

/// `v_i += rep_i · alpha` for one node and its three combined repulsions; shared by every instruction set.
#[inline(always)]
pub(crate) fn add_repulsion(
    i: usize,
    acc: [[f64; 4]; 3],
    alpha: f64,
    vx: &mut [f64],
    vy: &mut [f64],
    vz: &mut [f64],
) {
    vx[i] += combine(acc[0]) * alpha;
    vy[i] += combine(acc[1]) * alpha;
    vz[i] += combine(acc[2]) * alpha;
}

/// Where each node's repulsion accumulators start, held over from the rows before it: per axis and per residue q of
/// the earlier row, one value for each node (padded), `held[(3 · q + axis) · padded + j]`.
pub(crate) fn held(p: &Repel) -> Vec<f64> {
    vec![0.0; 12 * p.x.len()]
}

/// The scalar repulsion, the definition: for each node i, the terms over j in index order into accumulator `j % 4`.
///
/// Each pair is computed once, in the row of its lower node i: the term of j in i's row is `t`, and the term of i in
/// j's row is `−t` to the bit (`x_j − x_i` is `−(x_i − x_j)` in IEEE arithmetic, and `d²` and the weight are the same),
/// so it is subtracted from j's accumulator `i % 4` at once. Those reach j's accumulators in increasing i, all before
/// j's own row adds the terms of the nodes after it in increasing order: the order of the definition.
fn repel_scalar(p: &Repel, alpha: f64, vx: &mut [f64], vy: &mut [f64], vz: &mut [f64]) {
    let (x, y, z, r) = (p.x, p.y, p.z, p.r);
    let padded = x.len();
    let mut held = held(p);
    for i in 0..p.n {
        let (xi, yi, zi, ri) = (x[i], y[i], z[i], r[i]);
        let k = p.k(i);
        let mut acc: [[f64; 4]; 3] =
            std::array::from_fn(|axis| std::array::from_fn(|q| held[(3 * q + axis) * padded + i]));
        let qi = i % 4;
        for j in i + 1..p.n {
            let dx = xi - x[j];
            let dy = yi - y[j];
            let dz = zi - z[j];
            let d2 = dx * dx + dy * dy + dz * dz + SOFTENING;
            if d2 > CUTOFF2 {
                continue;
            }
            let w = k[j] * (ri + r[j]) / (d2 * d2.sqrt());
            let q = j % 4;
            for (axis, d) in [dx, dy, dz].into_iter().enumerate() {
                let t = d * w;
                acc[axis][q] += t;
                held[(3 * qi + axis) * padded + j] -= t;
            }
        }
        add_repulsion(i, acc, alpha, vx, vy, vz);
    }
}

/// The repulsion over [`Lanes4d`](crate::lanes::Lanes4d), called by the entry points of `crate::lanes` with an
/// instruction set's token: lane q holds the accumulators of the nodes j ≡ q (mod 4).
#[cfg(any(
    target_arch = "x86_64",
    target_arch = "aarch64",
    all(target_arch = "wasm32", target_feature = "simd128")
))]
pub(crate) mod simd {
    use super::{add_repulsion, held, Repel, CUTOFF2, SOFTENING};
    use crate::lanes::Lanes4d;

    #[inline(always)]
    fn four(x: &[f64], j: usize) -> &[f64; 4] {
        x[j..j + 4].try_into().expect("4 lanes")
    }

    /// The lanes of the block from j that hold a node after i: all ones where they do, +0.0 where not.
    #[inline(always)]
    fn after(j: usize, i: usize, n: usize) -> [f64; 4] {
        let on = f64::from_bits(u64::MAX);
        std::array::from_fn(|q| if j + q > i && j + q < n { on } else { 0.0 })
    }

    /// Adds each node's repulsion, times alpha, to its velocity: the scalar kernel's order, the row of node i over the
    /// blocks of 4 nodes from the one holding i + 1, the lanes up to i and past the last node adding +0.0.
    #[inline(always)]
    pub(crate) fn repel<L: Lanes4d>(
        l: L,
        p: &Repel,
        alpha: f64,
        vx: &mut [f64],
        vy: &mut [f64],
        vz: &mut [f64],
    ) {
        let n = p.n;
        let padded = p.x.len();
        let mut held = held(p);
        let (zero, cut, soft) = (l.splat(0.0), l.splat(CUTOFF2), l.splat(SOFTENING));
        let blocks = n.div_ceil(4);
        for i in 0..n {
            let (xi, yi, zi, ri) = (
                l.splat(p.x[i]),
                l.splat(p.y[i]),
                l.splat(p.z[i]),
                l.splat(p.r[i]),
            );
            let k = p.k(i);
            let start = |axis: usize| {
                let a: [f64; 4] = std::array::from_fn(|q| held[(3 * q + axis) * padded + i]);
                l.load(&a)
            };
            let (mut ax, mut ay, mut az) = (start(0), start(1), start(2));
            let row = 3 * (i % 4) * padded;
            for b in (i + 1) / 4..blocks {
                let j = 4 * b;
                let dx = l.sub(xi, l.load(four(p.x, j)));
                let dy = l.sub(yi, l.load(four(p.y, j)));
                let dz = l.sub(zi, l.load(four(p.z, j)));
                let d2 = l.add(
                    l.add(l.add(l.mul(dx, dx), l.mul(dy, dy)), l.mul(dz, dz)),
                    soft,
                );
                let far = l.gt(d2, cut);
                if l.bitmask(far) == 0b1111 {
                    continue;
                }
                let d = l.sqrt(d2);
                let w = l.div(
                    l.mul(l.load(four(k, j)), l.add(ri, l.load(four(p.r, j)))),
                    l.mul(d2, d),
                );
                let mut c = [
                    l.select(far, zero, l.mul(dx, w)),
                    l.select(far, zero, l.mul(dy, w)),
                    l.select(far, zero, l.mul(dz, w)),
                ];
                if j <= i || j + 4 > n {
                    let on = l.load(&after(j, i, n));
                    for c in &mut c {
                        *c = l.select(on, *c, zero);
                    }
                }
                ax = l.add(ax, c[0]);
                ay = l.add(ay, c[1]);
                az = l.add(az, c[2]);
                for (axis, c) in c.into_iter().enumerate() {
                    let at = row + axis * padded + j;
                    let h: &mut [f64; 4] = (&mut held[at..at + 4]).try_into().expect("4 lanes");
                    let v = l.sub(l.load(h), c);
                    l.store(v, h);
                }
            }
            let mut acc = [[0.0f64; 4]; 3];
            l.store(ax, &mut acc[0]);
            l.store(ay, &mut acc[1]);
            l.store(az, &mut acc[2]);
            add_repulsion(i, acc, alpha, vx, vy, vz);
        }
    }
}
