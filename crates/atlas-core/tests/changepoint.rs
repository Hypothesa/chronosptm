//! The change-point detector (`atlas_core::changepoint`).
//!
//! `lcg`, `normal`, `ramps_merge_plateaus_do_not` and `solvers_agree` are PhosKinTime's own, from the test module of
//! `rust/cpdust/src/lib.rs` (v0.8.0, 64c8f8664c6968a1486483a719035a92fdac0126; BSD-3-Clause, © 2025 Abhinav Mishra;
//! see THIRD_PARTY.md).
//!
//! The module gives every test `changepoint` in its name, so `cargo test -p atlas-core changepoint` selects them.

mod changepoint {
    use atlas_core::changepoint::{detect, detect_batch, dust, op, pelt, Change, Penalty, FLOOR};

    fn lcg(seed: &mut u64) -> f64 {
        *seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        ((*seed >> 11) as f64) / ((1u64 << 53) as f64)
    }
    fn normal(seed: &mut u64) -> f64 {
        let (u, v) = (lcg(seed).max(1e-300), lcg(seed));
        (-2.0 * u.ln()).sqrt() * (2.0 * std::f64::consts::PI * v).cos()
    }

    #[test]
    fn ramps_merge_plateaus_do_not() {
        // a logistic rise sampled densely: one change at its half-way point
        let y: Vec<f64> = (0..400)
            .map(|i| 2.0 / (1.0 + (-((i as f64) - 200.0) / 12.0).exp()))
            .collect();
        let c = detect(&y, Penalty::Mbic, 0.1);
        assert_eq!(c.len(), 1, "{c:?}");
        assert!(
            (c[0].at as i64 - 200).abs() <= 2 && c[0].from < 200 && c[0].to > 200,
            "{c:?}"
        );
        // two sharp steps up with a long plateau between: two changes
        let y: Vec<f64> = (0..300)
            .map(|i| {
                if i < 100 {
                    0.0
                } else if i < 200 {
                    1.0
                } else {
                    2.0
                }
            })
            .collect();
        let c = detect(&y, Penalty::Mbic, 0.1);
        assert_eq!(
            c.iter().map(|x| x.at).collect::<Vec<_>>(),
            vec![100, 200],
            "{c:?}"
        );
        // up then down: two changes
        let y: Vec<f64> = (0..300)
            .map(|i| if (100..200).contains(&i) { 1.0 } else { 0.0 })
            .collect();
        assert_eq!(detect(&y, Penalty::Mbic, 0.1).len(), 2);
    }

    #[test]
    fn solvers_agree() {
        let mut seed = 7u64;
        for case in 0..2000 {
            let n = 3 + (case % 80) * 5;
            let k = case % 7;
            let mut y = Vec::with_capacity(n);
            let mut level = 0.0;
            for i in 0..n {
                if k > 0 && i % (n / (k + 1)).max(1) == 0 {
                    level = (1 + case % 4) as f64 * normal(&mut seed);
                }
                y.push(level + normal(&mut seed));
            }
            if case % 5 == 0 {
                for v in y.iter_mut() {
                    *v = (*v * 2.0).round(); // ties
                }
            }
            for pen in [Penalty::Mbic, Penalty::Bic] {
                let a = op(&y, pen, 1);
                let b = pelt(&y, pen, 1);
                let c = dust(&y, pen);
                assert!(
                    (a.cost - b.cost).abs() < 1e-7 * (1.0 + a.cost.abs()),
                    "pelt cost {case} {pen:?}"
                );
                assert!(
                    (a.cost - c.cost).abs() < 1e-7 * (1.0 + a.cost.abs()),
                    "dust cost {case} {pen:?}"
                );
                assert_eq!(a.changepoints, b.changepoints, "pelt cps {case} {pen:?}");
                assert_eq!(a.changepoints, c.changepoints, "dust cps {case} {pen:?}");
            }
        }
    }

    #[test]
    fn detect_batch_equals_detect() {
        let (n_series, n) = (50, 241);
        let mut seed = 11u64;
        let mut ys = Vec::with_capacity(n_series * n);
        for s in 0..n_series {
            // 0 to 3 steps, noise on top
            let steps = s % 4;
            let mut level = 0.0;
            for i in 0..n {
                if i > 0 && i % (n / (steps + 1)) == 0 {
                    level += 4.0 * normal(&mut seed);
                }
                ys.push(level + 0.3 * normal(&mut seed));
            }
        }
        for pen in [Penalty::Mbic, Penalty::Bic] {
            // whatever the vectors held before is replaced
            let mut out = vec![Change {
                at: 9,
                from: 9,
                to: 9,
            }];
            let mut counts = vec![9u32];
            detect_batch(&ys, n, pen, FLOOR, &mut out, &mut counts);
            assert_eq!(counts.len(), n_series);
            assert!(
                !out.is_empty(),
                "no series had a change: the comparison would be empty"
            );
            let mut at = 0;
            for (i, y) in ys.chunks(n).enumerate() {
                let want = detect(y, pen, FLOOR);
                let k = counts[i] as usize;
                assert_eq!(&out[at..at + k], &want[..], "series {i} {pen:?}");
                at += k;
            }
            assert_eq!(at, out.len());
        }
    }

    #[test]
    fn short_or_constant_series_have_no_changes() {
        let mut with_nan: Vec<f64> = (0..100).map(|i| if i < 50 { 0.0 } else { 1.0 }).collect();
        assert_eq!(
            detect(&with_nan, Penalty::Mbic, FLOOR).len(),
            1,
            "a step, before the NaN goes in"
        );
        with_nan[10] = f64::NAN;
        let cases: [&[f64]; 5] = [&[], &[1.0], &[0.0, 1.0], &[2.5; 100], &with_nan];
        for y in cases {
            for pen in [Penalty::Mbic, Penalty::Bic] {
                assert!(detect(y, pen, FLOOR).is_empty(), "{y:?} {pen:?}");
                let (mut out, mut counts) = (Vec::new(), Vec::new());
                detect_batch(y, y.len(), pen, FLOOR, &mut out, &mut counts);
                assert!(out.is_empty(), "{y:?} {pen:?}");
                // a series of no points is no series
                assert_eq!(counts, vec![0; usize::from(!y.is_empty())], "{y:?} {pen:?}");
            }
        }
    }
}
