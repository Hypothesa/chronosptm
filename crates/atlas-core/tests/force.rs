//! The force layout of Zen mode (`atlas_core::force_layout`): livegraph's `relayout` iterations, in the canonical
//! order of `src/force.rs`: for each node, the repulsion of every other node in index order, in four accumulators by
//! index mod 4 combined as `(a0 + a1) + (a2 + a3)`, the cut-off as a mask; then the springs in link order; then the
//! pull toward the group's anchor, the damping and the positions in node order; no fused multiply-add.
//!
//! `canonical` below writes that order and livegraph's rules out a second time, from the documentation and
//! separately from the crate: the scalar kernel must give its bits, and every instruction set the scalar kernel's.
//! Every graph is seeded and INVENTED.
//!
//! The module gives every test `force` in its path, so `cargo test -p atlas-core force` selects them. On wasm32 the
//! tests run under wasm-bindgen-test in Node, once per build (`scripts/test-atlas-wasm.sh`): scalar, `+simd128` and
//! `+simd128,+relaxed-simd`.

// The reference is written as the documentation reads, not as clippy prefers.
#![allow(clippy::assign_op_pattern, clippy::needless_range_loop)]

mod force {
    use atlas_core::force::{anchors, iterations, spread};
    use atlas_core::{force_layout, Error, ForceLink, ForceParams, ForceState, Isa, Role};
    #[cfg(target_arch = "wasm32")]
    use wasm_bindgen_test::wasm_bindgen_test as test;

    /// xorshift64*.
    struct Rng(u64);

    impl Rng {
        fn next(&mut self) -> u64 {
            let mut x = self.0;
            x ^= x >> 12;
            x ^= x << 25;
            x ^= x >> 27;
            self.0 = x;
            x.wrapping_mul(0x2545_F491_4F6C_DD1D)
        }
        fn below(&mut self, n: usize) -> usize {
            (self.next() % n as u64) as usize
        }
        /// Uniform in `[0, 1)`.
        fn unit(&mut self) -> f64 {
            (self.next() >> 11) as f64 / (1u64 << 53) as f64
        }
        fn pick<T: Copy>(&mut self, xs: &[T]) -> T {
            xs[self.below(xs.len())]
        }
    }

    /// An INVENTED graph as the viewer hands it over: seeded positions (x, y, z) and velocities (vx, vy, vz), the
    /// nodes' radii, roles and groups, the groups' anchors, the links, and the scalars.
    #[derive(Clone)]
    struct Graph {
        state: [Vec<f64>; 6],
        r: Vec<f64>,
        role: Vec<Role>,
        group: Vec<u32>,
        anchors: Vec<[f64; 3]>,
        links: Vec<ForceLink>,
        spread: f64,
        alpha: f64,
    }

    impl Graph {
        fn n(&self) -> usize {
            self.r.len()
        }

        fn params(&self) -> ForceParams<'_> {
            ForceParams {
                r: &self.r,
                role: &self.role,
                group: &self.group,
                anchors: &self.anchors,
                spread: self.spread,
                alpha: self.alpha,
            }
        }

        /// The kernel's result: the six arrays after `iters` iterations.
        fn layout(&self, isa: Isa, iters: u32) -> [Vec<f64>; 6] {
            let mut s = self.state.clone();
            let [x, y, z, vx, vy, vz] = &mut s;
            let mut st = ForceState {
                x,
                y,
                z,
                vx,
                vy,
                vz,
            };
            force_layout(&mut st, &self.links, &self.params(), iters, isa).unwrap();
            s
        }

        fn run(&self, isa: Isa, iters: u32) -> Vec<u64> {
            bits(&self.layout(isa, iters))
        }
    }

    fn bits(s: &[Vec<f64>; 6]) -> Vec<u64> {
        s.iter().flatten().map(|v| v.to_bits()).collect()
    }

    /// What a comparison exercised: pairs inside the cut-off and beyond it, pairs of movers inside it.
    #[derive(Default)]
    struct Seen {
        near: usize,
        far: usize,
        movers: usize,
    }

    /// `max(a, b) = if a > b { a } else { b }`, the crate's definition.
    fn max(a: f64, b: f64) -> f64 {
        if a > b {
            a
        } else {
            b
        }
    }

    /// The canonical order and livegraph's rules, read from the documentation of `src/force.rs`.
    fn canonical(g: &Graph, iters: u32, seen: &mut Seen) -> Vec<u64> {
        let n = g.n();
        let [mut x, mut y, mut z, mut vx, mut vy, mut vz] = g.state.clone();
        let mover = |i: usize| g.role[i] == Role::Mover;
        let hub = |i: usize| g.role[i] == Role::Hub;
        let cross = |l: &ForceLink| g.group[l.a as usize] != g.group[l.b as usize];
        // the links between groups that touch each node
        let mut xdeg = vec![0u32; n];
        for l in &g.links {
            if cross(l) {
                xdeg[l.a as usize] += 1;
                xdeg[l.b as usize] += 1;
            }
        }
        for it in 0..iters {
            let alpha = (1.0 - it as f64 / iters as f64) * g.alpha;
            // repulsion, on the positions at the start of the iteration
            let mut rep = vec![[0.0f64; 3]; n];
            for i in 0..n {
                let mut acc = [[0.0f64; 4]; 3];
                for j in 0..n {
                    if j == i {
                        continue;
                    }
                    let dx = x[i] - x[j];
                    let dy = y[i] - y[j];
                    let dz = z[i] - z[j];
                    let d2 = dx * dx + dy * dy + dz * dz + 0.01;
                    if d2 > 90000.0 {
                        seen.far += 1;
                        continue;
                    }
                    seen.near += 1;
                    let k = if mover(i) && mover(j) {
                        seen.movers += 1;
                        30.0
                    } else {
                        90.0 * g.spread
                    };
                    let w = k * (g.r[i] + g.r[j]) / (d2 * d2.sqrt());
                    acc[0][j % 4] = acc[0][j % 4] + dx * w;
                    acc[1][j % 4] = acc[1][j % 4] + dy * w;
                    acc[2][j % 4] = acc[2][j % 4] + dz * w;
                }
                for k in 0..3 {
                    rep[i][k] = (acc[k][0] + acc[k][1]) + (acc[k][2] + acc[k][3]);
                }
            }
            for i in 0..n {
                vx[i] = vx[i] + rep[i][0] * alpha;
                vy[i] = vy[i] + rep[i][1] * alpha;
                vz[i] = vz[i] + rep[i][2] * alpha;
            }
            // springs, in link order
            for l in &g.links {
                let (a, b) = (l.a as usize, l.b as usize);
                let want = if cross(l) {
                    200.0
                } else if hub(a) != hub(b) {
                    26.0 + max(g.r[a], g.r[b]) * 2.4
                } else {
                    34.0 * g.spread
                };
                let k = if cross(l) {
                    0.008 / xdeg[a].max(xdeg[b]).max(1) as f64
                } else {
                    0.06 / max(1.0, g.spread)
                };
                let wa = if mover(a) { 1.0 } else { 0.4 };
                let wb = if mover(b) { 1.0 } else { 0.4 };
                let dx = x[b] - x[a];
                let dy = y[b] - y[a];
                let dz = z[b] - z[a];
                let d = (dx * dx + dy * dy + dz * dz).sqrt();
                let d = if d > 0.0 { d } else { 1.0 };
                let f = (d - want) / d * k * alpha;
                vx[a] = vx[a] + dx * f * wa;
                vy[a] = vy[a] + dy * f * wa;
                vz[a] = vz[a] + dz * f * wa;
                vx[b] = vx[b] - dx * f * wb;
                vy[b] = vy[b] - dy * f * wb;
                vz[b] = vz[b] - dz * f * wb;
            }
            // the pull toward the group's anchor, the damping, the positions, in node order
            for i in 0..n {
                let pull = if hub(i) { 0.03 } else { 0.018 };
                let [ax, ay, az] = g.anchors[g.group[i] as usize];
                vx[i] = vx[i] + (ax - x[i]) * pull * alpha;
                vy[i] = vy[i] + (ay - y[i]) * pull * alpha;
                vz[i] = vz[i] + (az - z[i]) * pull * alpha;
                vx[i] = vx[i] * 0.6;
                vy[i] = vy[i] * 0.6;
                vz[i] = vz[i] * 0.6;
                x[i] = x[i] + vx[i];
                y[i] = y[i] + vy[i];
                z[i] = z[i] + vz[i];
            }
        }
        let canon = |v: Vec<f64>| -> Vec<f64> {
            v.into_iter()
                .map(|x| if x.is_nan() { f64::NAN } else { x })
                .collect()
        };
        bits(&[x, y, z, vx, vy, vz].map(canon))
    }

    /// An INVENTED graph of `n` nodes in up to 8 groups (in runs or mixed), hubs, plain nodes and, with `movers`,
    /// movers; seeded as the viewer seeds (the group's anchor ± 90), some velocities not zero, two nodes sometimes at
    /// one place, about 1.5 links per node (within and between groups).
    fn graph(rng: &mut Rng, n: usize, movers: bool) -> Graph {
        let groups = 1 + rng.below(n.clamp(1, 8));
        let anchors = anchors(groups, n);
        let runs = rng.below(2) == 0;
        let group: Vec<u32> = (0..n)
            .map(|i| {
                if runs {
                    (i * groups / n) as u32
                } else {
                    rng.below(groups) as u32
                }
            })
            .collect();
        let role: Vec<Role> = (0..n)
            .map(|_| match rng.below(10) {
                0 => Role::Hub,
                1..=4 if movers => Role::Mover,
                _ => Role::Node,
            })
            .collect();
        let r: Vec<f64> = role
            .iter()
            .map(|ro| match ro {
                Role::Hub => 7.0,
                Role::Mover => 2.0,
                Role::Node if rng.below(4) == 0 => 1.0 + 9.0 * rng.unit(),
                Role::Node => 4.0,
            })
            .collect();
        let mut state: [Vec<f64>; 6] = Default::default();
        for &g in &group {
            let a = anchors[g as usize];
            for k in 0..3 {
                state[k].push(a[k] + (rng.unit() - 0.5) * 180.0);
            }
            for k in 3..6 {
                let v = if rng.below(3) == 0 {
                    (rng.unit() - 0.5) * 4.0
                } else {
                    0.0
                };
                state[k].push(v);
            }
        }
        if n > 2 && rng.below(3) == 0 {
            for k in 0..3 {
                state[k][1] = state[k][0];
            }
        }
        let links = (0..n * 3 / 2)
            .filter_map(|_| {
                let (a, b) = (rng.below(n), rng.below(n));
                (a != b).then_some(ForceLink {
                    a: a as u32,
                    b: b as u32,
                })
            })
            .collect();
        Graph {
            state,
            r,
            role,
            group,
            anchors,
            links,
            spread: spread(n),
            alpha: rng.pick(&[1.0, 0.6]),
        }
    }

    /// The instruction sets this test must run besides scalar: it fails rather than pass with scalar alone.
    fn simd_isas() -> Vec<Isa> {
        let isas: Vec<Isa> = Isa::available()
            .into_iter()
            .filter(|&i| i != Isa::Scalar)
            .collect();
        #[cfg(target_arch = "x86_64")]
        assert!(
            isas.contains(&Isa::Avx2),
            "x86_64 without AVX2: the AVX2 lanes are not exercised"
        );
        #[cfg(target_arch = "aarch64")]
        assert!(
            isas.contains(&Isa::Neon),
            "aarch64 without NEON: the NEON lanes are not exercised"
        );
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        assert!(
            isas.contains(&Isa::Simd128),
            "the simd128 lanes are not exercised"
        );
        #[cfg(all(target_arch = "wasm32", target_feature = "relaxed-simd"))]
        assert!(
            isas.contains(&Isa::Relaxed),
            "the relaxed-SIMD lanes are not exercised"
        );
        isas
    }

    /// Graph sizes and iterations: every size up to 40 (every partial block, the diagonal in each lane), then a
    /// spread up to 1500.
    fn sizes() -> Vec<(usize, u32)> {
        let mut s: Vec<(usize, u32)> = (1..=40).map(|n| (n, 1 + (n % 7) as u32)).collect();
        s.extend([63, 64, 65, 127, 128, 129, 257, 500].map(|n| (n, 3)));
        s.push((1500, 2));
        s
    }

    #[test]
    fn every_isa_equals_scalar_bit_for_bit() {
        let isas = simd_isas();
        let mut rng = Rng(0x00f0_4ce1_a7e5);
        let mut seen = Seen::default();
        for (n, iters) in sizes() {
            for movers in [false, true] {
                let g = graph(&mut rng, n, movers);
                let want = g.run(Isa::Scalar, iters);
                assert_eq!(
                    want,
                    canonical(&g, iters, &mut seen),
                    "scalar is not the canonical order: {n} nodes, movers {movers}"
                );
                for &isa in &isas {
                    assert_eq!(g.run(isa, iters), want, "{isa}: {n} nodes, movers {movers}");
                }
            }
        }
        assert!(
            seen.near > 1_000_000 && seen.far > 1_000_000 && seen.movers > 100_000,
            "{} pairs near, {} far, {} of movers: the comparison would be weak",
            seen.near,
            seen.far,
            seen.movers
        );
    }

    #[test]
    fn every_isa_equals_scalar_on_invalid_values() {
        let isas = simd_isas();
        let mut rng = Rng(0x0bad_f0ce);
        let specials = [
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::MAX,
            -f64::MAX,
            1e300,
            f64::MIN_POSITIVE / 8.0, // subnormal
            -0.0,
            0.0,
            f64::NAN,
            -f64::NAN,
            f64::from_bits(0x7ff0_0000_0000_0001), // a signalling NaN
        ];
        let mut nan_out = 0;
        let mut seen = Seen::default();
        for case in 0..300 {
            let (n, movers) = (1 + rng.below(70), rng.below(2) == 0);
            let mut g = graph(&mut rng, n, movers);
            for i in 0..n {
                for k in 0..6 {
                    if rng.below(25) == 0 {
                        g.state[k][i] = rng.pick(&specials);
                    }
                }
                if rng.below(30) == 0 {
                    g.r[i] = rng.pick(&specials);
                }
            }
            if rng.below(8) == 0 {
                g.anchors[0][rng.below(3)] = rng.pick(&specials);
            }
            if rng.below(10) == 0 {
                g.spread = rng.pick(&specials);
            }
            if rng.below(10) == 0 {
                g.alpha = rng.pick(&specials);
            }
            let iters = 1 + rng.below(4) as u32;
            let want = g.run(Isa::Scalar, iters);
            assert_eq!(want, canonical(&g, iters, &mut seen), "case {case}");
            nan_out += want.iter().filter(|&&b| b == f64::NAN.to_bits()).count();
            for &isa in &isas {
                assert_eq!(g.run(isa, iters), want, "{isa}: case {case}");
            }
        }
        assert!(
            nan_out > 1000,
            "only {nan_out} NaN outputs: the canonical NaN is barely tested"
        );
    }

    #[test]
    fn groups_end_near_their_anchors() {
        // 300 nodes in 6 groups, each seeded around the anchor of the next group, laid out as the viewer would
        let mut rng = Rng(0x0a2c_4085);
        let (n, groups) = (300, 6);
        let mut g = graph(&mut rng, n, true);
        g.anchors = anchors(groups, n);
        g.group = (0..n).map(|i| (i % groups) as u32).collect();
        g.alpha = 1.0;
        for i in 0..n {
            let a = g.anchors[(g.group[i] as usize + 1) % groups];
            for k in 0..3 {
                g.state[k][i] = a[k] + (rng.unit() - 0.5) * 180.0;
                g.state[k + 3][i] = 0.0;
            }
        }
        let dist = |p: [f64; 3], a: [f64; 3]| {
            ((p[0] - a[0]).powi(2) + (p[1] - a[1]).powi(2) + (p[2] - a[2]).powi(2)).sqrt()
        };
        let mut isas = vec![Isa::Scalar];
        isas.extend(simd_isas());
        for isa in isas {
            let s = g.layout(isa, iterations(n, false));
            let (mut own, mut others) = (0.0, 0.0);
            for i in 0..n {
                let p = [s[0][i], s[1][i], s[2][i]];
                for (k, &a) in g.anchors.iter().enumerate() {
                    if k == g.group[i] as usize {
                        own += dist(p, a) / n as f64;
                    } else {
                        others += dist(p, a) / (n * (groups - 1)) as f64;
                    }
                }
            }
            assert!(
                own < 0.5 * others,
                "{isa}: mean distance {own} to the own anchor, {others} to the others"
            );
        }
    }

    /// Two nodes, `d` apart along x, each in its own group with its anchor where it starts (no pull at first).
    fn pair(d: f64, role: Role, linked: bool, same_group: bool) -> Graph {
        let a = [[0.0, 0.0, 0.0], [d, 0.0, 0.0]];
        Graph {
            state: [
                vec![0.0, d],
                vec![0.0; 2],
                vec![0.0; 2],
                vec![0.0; 2],
                vec![0.0; 2],
                vec![0.0; 2],
            ],
            r: vec![4.0; 2],
            role: vec![role; 2],
            group: if same_group { vec![0, 0] } else { vec![0, 1] },
            anchors: if same_group { vec![a[0]] } else { a.to_vec() },
            links: if linked {
                vec![ForceLink { a: 0, b: 1 }]
            } else {
                vec![]
            },
            spread: 1.0,
            alpha: 1.0,
        }
    }

    #[test]
    fn force_semantics_of_livegraph() {
        let gap = |g: &Graph| {
            let s = g.layout(Isa::Scalar, 1);
            s[0][1] - s[0][0]
        };
        // two nodes repel inside the cut-off (d² + 0.01 > 90000 is beyond it), not beyond
        assert!(gap(&pair(100.0, Role::Node, false, false)) > 100.0);
        assert!(gap(&pair(299.9, Role::Node, false, false)) > 299.9);
        assert_eq!(gap(&pair(300.0, Role::Node, false, false)), 300.0);
        // two movers repel 30 / (90 · spread) as hard as two other nodes
        let push = |role| gap(&pair(50.0, role, false, false)) - 50.0;
        let ratio = push(Role::Mover) / push(Role::Node);
        assert!((ratio - 30.0 / 90.0).abs() < 1e-12, "{ratio}");
        // a link in one group pulls toward 34 · spread, one between groups toward 200: from either side
        let link = |d, linked, same| gap(&pair(d, Role::Node, linked, same));
        assert!(link(100.0, true, true) < link(100.0, false, true));
        assert!(link(20.0, true, true) > link(20.0, false, true));
        assert!(link(100.0, true, false) > link(100.0, false, false));
        assert!(link(250.0, true, false) < link(250.0, false, false));
        // the pull: a node away from its anchor moves toward it
        let mut g = pair(400.0, Role::Node, false, false);
        g.anchors[1] = [0.0, 0.0, 0.0];
        assert!(gap(&g) < 400.0);
        // alpha falls as (1 − it / iters) · alpha0: 4 iterations are 4 single ones from alpha0 = 1, 0.75, 0.5 and
        // 0.25, velocities carried over, to the bit
        let mut g = graph(&mut Rng(0x000a_1fa5), 30, true);
        g.alpha = 1.0;
        let mut chained = g.clone();
        for alpha in [1.0, 0.75, 0.5, 0.25] {
            chained.alpha = alpha;
            chained.state = chained.layout(Isa::Scalar, 1);
        }
        assert_eq!(bits(&chained.state), g.run(Isa::Scalar, 4));
        assert_ne!(bits(&chained.state), bits(&g.state));
        // no iteration changes nothing
        assert_eq!(g.run(Isa::Scalar, 0), bits(&g.state));
    }

    #[test]
    fn force_refuses_bad_inputs_and_writes_nothing() {
        let mut rng = Rng(7);
        let g = graph(&mut rng, 9, true);
        let fill = -1.25;
        let mut s: [Vec<f64>; 6] = std::array::from_fn(|_| vec![fill; 9]);
        let call = |s: &mut [Vec<f64>; 6], p: &ForceParams, links: &[ForceLink], isa: Isa| {
            let [x, y, z, vx, vy, vz] = s;
            let mut st = ForceState {
                x,
                y,
                z,
                vx,
                vy,
                vz,
            };
            force_layout(&mut st, links, p, 3, isa)
        };
        // each state array one short
        for k in 1..6 {
            let mut t = s.clone();
            t[k].pop();
            let what = ["x", "y", "z", "vx", "vy", "vz"][k];
            let got = call(&mut t, &g.params(), &g.links, Isa::Scalar);
            assert!(
                matches!(got, Err(Error::Length { what: w, expected: 9, got: 8 }) if w == what),
                "{what}: {got:?}"
            );
            assert!(t.iter().flatten().all(|&v| v == fill), "{what}: written");
        }
        let short_r = &g.r[..8];
        let short_role = &g.role[..8];
        let short_group = &g.group[..8];
        let mut bad_group = g.group.clone();
        bad_group[4] = g.anchors.len() as u32;
        let p = g.params();
        let cases: [(ForceParams, &str); 3] = [
            (ForceParams { r: short_r, ..p }, "r"),
            (
                ForceParams {
                    role: short_role,
                    ..p
                },
                "role",
            ),
            (
                ForceParams {
                    group: short_group,
                    ..p
                },
                "group",
            ),
        ];
        for (p, what) in cases {
            let got = call(&mut s, &p, &g.links, Isa::Scalar);
            assert!(
                matches!(got, Err(Error::Length { what: w, .. }) if w == what),
                "{what}: {got:?}"
            );
        }
        let got = call(
            &mut s,
            &ForceParams {
                group: &bad_group,
                ..p
            },
            &g.links,
            Isa::Scalar,
        );
        assert_eq!(
            got,
            Err(Error::Index {
                what: "group",
                index: g.anchors.len(),
                len: g.anchors.len()
            })
        );
        for l in [ForceLink { a: 9, b: 0 }, ForceLink { a: 2, b: 12 }] {
            let mut links = g.links.clone();
            links.push(l);
            let got = call(&mut s, &p, &links, Isa::Scalar);
            assert_eq!(
                got,
                Err(Error::Index {
                    what: "link",
                    index: l.a.max(l.b) as usize,
                    len: 9
                })
            );
        }
        for isa in Isa::ALL.into_iter().filter(|i| !i.is_available()) {
            assert_eq!(
                call(&mut s, &p, &g.links, isa),
                Err(Error::Unavailable(isa))
            );
        }
        assert!(
            s.iter().flatten().all(|&v| v == fill),
            "a refused call wrote"
        );
    }
}
