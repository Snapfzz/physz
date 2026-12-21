//! Diagnostic only. Manual centreline picks from Craeye et al. Fig. 3(a,c).
//! Pixel coordinates and assumptions are recorded in RESEARCH.md.
const EARLY: &[(f64, f64)] = &[
    (69., 181.),
    (95., 181.),
    (109., 183.),
    (122., 182.),
    (134., 181.),
    (149., 175.),
    (159., 172.),
    (166., 172.),
    (173., 175.),
    (181., 183.),
    (194., 203.),
    (198., 206.),
    (201., 205.),
    (209., 195.),
    (221., 178.),
    (235., 163.),
    (241., 160.),
    (246., 161.),
    (251., 167.),
    (257., 179.),
    (263., 193.),
    (267., 196.),
    (271., 195.),
    (279., 184.),
    (283., 183.),
    (290., 183.),
    (302., 175.),
    (306., 175.),
    (310., 178.),
    (317., 189.),
    (321., 190.),
    (332., 181.),
    (342., 179.),
    (349., 180.),
    (358., 186.),
    (362., 186.),
    (373., 181.),
    (380., 181.),
    (391., 183.),
    (401., 182.),
    (455., 182.),
    (505., 182.),
];
const LATE: &[(f64, f64)] = &[
    (69., 427.),
    (98., 426.),
    (120., 427.),
    (150., 426.),
    (162., 427.),
    (190., 432.),
    (201., 433.),
    (209., 432.),
    (230., 419.),
    (239., 414.),
    (247., 413.),
    (254., 415.),
    (260., 422.),
    (268., 434.),
    (275., 448.),
    (279., 451.),
    (283., 449.),
    (294., 433.),
    (308., 420.),
    (314., 416.),
    (320., 416.),
    (327., 419.),
    (341., 434.),
    (345., 435.),
    (356., 427.),
    (369., 426.),
    (383., 424.),
    (388., 426.),
    (397., 435.),
    (401., 434.),
    (412., 424.),
    (417., 424.),
    (430., 430.),
    (437., 431.),
    (454., 427.),
    (470., 430.),
    (484., 428.),
    (504., 428.),
];

fn trace(points: &[(f64, f64)], r: f64) -> f64 {
    let t = (r - 0.06) / 0.14;
    let x = 69. + t * (points.last().unwrap().0 - 69.);
    let i = points
        .partition_point(|p| p.0 < x)
        .clamp(1, points.len() - 1);
    let (a, b) = points[i - 1];
    let (c, d) = points[i];
    let y = b + (d - b) * (x - a) / (c - a);
    let zero = points[0].1 + t * (points.last().unwrap().1 - points[0].1);
    (zero - y) / 780.
}

fn profile(dt: f64, dk: f64, divisions: i32, cutoff: f64, sigma: f64) -> Vec<f64> {
    let dr = 0.14 / f64::from(divisions);
    let radius = |j: i32| 0.06 + dr * (f64::from(j) + 0.5);
    let mut out = vec![0.; 141];
    for m in 0..(cutoff / dk) as usize {
        let k = (m as f64 + 0.5) * dk;
        let phase = (9.81 * k + sigma * k.powi(3) / 1000.).sqrt() * dt;
        let damping = (-2e-6 * k * k * dt).exp();
        let (mut re, mut im) = (0., 0.);
        for j in 0..divisions {
            let r = radius(j);
            let w = trace(EARLY, r) * r.sqrt() * dr;
            let (s, c) = (k * r).sin_cos();
            re += w * c;
            im -= w * s;
        }
        for (i, value) in out.iter_mut().enumerate() {
            let r = 0.06 + i as f64 * 0.001;
            let (s, c) = (k * r - phase).sin_cos();
            *value += (re * c - im * s) * dk * damping / (std::f64::consts::PI * r.sqrt());
        }
    }
    out
}

fn main() {
    let observed: Vec<_> = (60..=200)
        .map(|i| trace(LATE, f64::from(i) / 1000.))
        .collect();
    let stationary: Vec<_> = (60..=200)
        .map(|i| trace(EARLY, f64::from(i) / 1000.))
        .collect();
    let trough = |a: &[f64]| {
        60 + a
            .iter()
            .enumerate()
            .min_by(|a, b| a.1.total_cmp(b.1))
            .unwrap()
            .0
    };
    let rmse = |a: &[f64]| {
        (a.iter()
            .zip(&observed)
            .map(|(x, y)| (x - y).powi(2))
            .sum::<f64>()
            / 141.)
            .sqrt()
    };
    println!(
        "observed {} mm, stationary {} mm RMSE {:.7}",
        trough(&observed),
        trough(&stationary),
        rmse(&stationary)
    );
    for (dt, dk, n, k) in [
        (0.12, 4., 280, 1200.),
        (0.12, 2., 560, 1200.),
        (0.12, 2., 560, 800.),
        (0.08, 2., 560, 1200.),
        (0.16, 2., 560, 1200.),
    ] {
        let p = profile(dt, dk, n, k, 0.072);
        assert!(p.iter().all(|v| v.is_finite()));
        println!(
            "dt={dt} dk={dk} n={n} cutoff={k} trough={} mm RMSE {:.7}",
            trough(&p),
            rmse(&p)
        );
    }
    // Craeye et al. measured 70 dyn/cm for the fresh water in Fig. 3.
    for (dk, n) in [(4., 280), (2., 560)] {
        let p = profile(0.12, dk, n, 1200., 0.070);
        println!(
            "sigma=0.070 dk={dk} trough={} mm RMSE {:.7}",
            trough(&p),
            rmse(&p)
        );
    }
    // Sensitivity only. The scored interval stays fixed at 120 ms.
    for ms in 80..=160 {
        let p = profile(f64::from(ms) / 1000., 2., 560, 1200., 0.072);
        println!("ms={ms} trough_mm={} RMSE {:.7}", trough(&p), rmse(&p));
    }
}

#[test]
fn transfer_regression() {
    let fine = profile(0.12, 2., 560, 1200., 0.072);
    let coarse = profile(0.12, 4., 280, 1200., 0.072);
    let mut stationary = 0.;
    let mut propagated = 0.;
    for (i, (&a, &b)) in fine.iter().zip(&coarse).enumerate() {
        let r = (60 + i) as f64 / 1000.;
        let observed = trace(LATE, r);
        stationary += (trace(EARLY, r) - observed).powi(2);
        propagated += (a - observed).powi(2);
        assert!((a - b).abs() < 1e-4);
    }
    assert!(propagated < stationary);
    for (dk, n, reference) in [(4., 280, 0.0062264), (2., 560, 0.0062279)] {
        let measured = profile(0.12, dk, n, 1200., 0.070);
        let error = measured
            .iter()
            .enumerate()
            .map(|(i, x)| (x - trace(LATE, (60 + i) as f64 / 1000.)).powi(2))
            .sum::<f64>();
        assert!(((error / 141.).sqrt() - reference).abs() < 1e-7);
        assert!(measured.iter().all(|&s| s >= measured[131 - 60]));
    }
    for ms in [91, 92, 126, 127] {
        let error = profile(f64::from(ms) / 1000., 2., 560, 1200., 0.072)
            .iter()
            .enumerate()
            .map(|(i, x)| (x - trace(LATE, (60 + i) as f64 / 1000.)).powi(2))
            .sum::<f64>();
        assert!(error.is_finite());
        assert_eq!(error < stationary, matches!(ms, 92 | 126));
    }
    // Numerical fingerprint only. There is no certified measurement interval.
    assert!(fine.iter().all(|&s| s >= fine[131 - 60]));
}
