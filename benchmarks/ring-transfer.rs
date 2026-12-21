//! Diagnostic only. Manual centreline picks from Craeye et al. Figs. 3 and 4 (a,c).
//! Pixel coordinates and assumptions are recorded in RESEARCH.md.
type Trace = (&'static [(f64, f64)], f64);
const EARLY_POINTS: &[(f64, f64)] = &[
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
const LATE_POINTS: &[(f64, f64)] = &[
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

const EARLY: Trace = (EARLY_POINTS, 780.);
const LATE: Trace = (LATE_POINTS, 780.);
#[rustfmt::skip]
const SALT_EARLY: Trace = (&[
    (68., 59.), (76., 51.), (86., 47.), (95., 48.), (103., 54.),
    (117., 72.), (124., 75.), (136., 69.), (146., 67.), (162., 54.),
    (176., 39.), (183., 37.), (190., 41.), (201., 57.), (206., 68.),
    (214., 97.), (217., 99.), (226., 85.), (234., 76.), (245., 41.),
    (251., 33.), (259., 33.), (267., 38.), (273., 46.), (281., 67.),
    (286., 71.), (296., 61.), (308., 59.), (319., 55.), (332., 65.),
    (347., 59.), (357., 57.), (371., 62.), (385., 58.), (398., 60.),
    (408., 59.), (481., 59.),
], 720.);
#[rustfmt::skip]
const SALT_LATE: Trace = (&[
    (68., 290.), (82., 288.), (94., 286.), (107., 290.), (115., 291.),
    (126., 297.), (139., 300.), (145., 298.), (163., 282.), (171., 280.),
    (181., 283.), (198., 296.), (210., 300.), (223., 305.), (231., 302.),
    (240., 293.), (254., 272.), (261., 267.), (271., 267.), (279., 273.),
    (286., 289.), (295., 316.), (300., 321.), (310., 315.), (315., 307.),
    (323., 286.), (329., 280.), (343., 280.), (350., 285.), (361., 296.),
    (367., 294.), (376., 288.), (396., 287.), (411., 294.), (424., 288.),
    (447., 293.), (458., 290.), (481., 291.),
], 720.);

fn trace((points, scale): Trace, r: f64) -> f64 {
    let t = (r - 0.06) / 0.14;
    let x = points[0].0 + t * (points.last().unwrap().0 - points[0].0);
    let i = points
        .partition_point(|p| p.0 < x)
        .clamp(1, points.len() - 1);
    let (a, b) = points[i - 1];
    let (c, d) = points[i];
    let y = b + (d - b) * (x - a) / (c - a);
    let zero = points[0].1 + t * (points.last().unwrap().1 - points[0].1);
    (zero - y) / scale
}

fn profile(dt: f64, dk: f64, divisions: i32, cutoff: f64, sigma: f64) -> Vec<f64> {
    propagate(EARLY, dt, dk, divisions, cutoff, sigma)
}

fn propagate(points: Trace, dt: f64, dk: f64, divisions: i32, cutoff: f64, sigma: f64) -> Vec<f64> {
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
            let w = trace(points, r) * r.sqrt() * dr;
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
    for (dk, n) in [(4., 280), (2., 560)] {
        let p = propagate(SALT_EARLY, 0.12, dk, n, 1200., 0.060);
        println!(
            "salt dk={dk} trough={} mm errors={:?}",
            trough(&p),
            salt_errors(&p)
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

fn salt_errors(p: &[f64]) -> [f64; 2] {
    let mut errors = [0.; 2];
    for (i, &v) in p.iter().enumerate() {
        let r = (60 + i) as f64 / 1000.;
        let y = trace(SALT_LATE, r);
        errors[0] += (trace(SALT_EARLY, r) - y).powi(2);
        errors[1] += (v - y).powi(2);
    }
    errors.map(|e| (e / 141.).sqrt())
}

#[test]
fn salt_transfer_regression() {
    let observed: Vec<_> = (60..=200)
        .map(|i| trace(SALT_LATE, f64::from(i) / 1000.))
        .collect();
    assert!(observed.iter().all(|&v| v >= observed[139 - 60]));
    for (dk, n, reference) in [(4., 280, 0.00401835), (2., 560, 0.00402212)] {
        let p = propagate(SALT_EARLY, 0.12, dk, n, 1200., 0.060);
        let [stationary, error] = salt_errors(&p);
        assert!(error < stationary && (error - reference).abs() < 1e-7);
        assert!(p.iter().all(|&v| v >= p[139 - 60]));
    }
}
