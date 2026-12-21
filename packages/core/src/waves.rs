//! Periodic linear gravity-capillary modes on freshwater at constant depth.
use std::f64::consts::TAU;

/// Header: dt (s), depth (m), wind along x (m/s), relaxation time (s),
/// tile side (m), sample count per axis (0 for state only).
/// Modes: signed cycles x,z, prescribed gain (s), phase (rad), amplitude (m).
/// Return updated modes then row-major [elevation, slope x, slope z] at (0,0) onward.
pub fn waves(input: &[f64]) -> Option<Vec<f64>> {
    let (&[dt, depth, wind, tau, span, n], modes) = input.split_first_chunk::<6>()?;
    if modes.is_empty()
        || !modes.len().is_multiple_of(5)
        || modes.len() > 320
        || !input.iter().all(|v| v.is_finite())
        || dt < 0.
        || depth <= 0.
        || tau <= 0.
        || span <= 0.
        || n.fract() != 0.
        || !(0.0..=256.).contains(&n)
    {
        return None;
    }
    let size = n as usize;
    let mut out = modes.to_vec();
    out.resize(modes.len() + 3 * size * size, 0.);
    let (next, grid) = out.split_at_mut(modes.len());
    for m in next.as_chunks_mut::<5>().0 {
        let [x, z, gain, phase, amp] = *m;
        if x.fract() != 0.
            || z.fract() != 0.
            || x == 0. && z == 0.
            || gain < 0.
            || amp < 0.
            || size > 0 && x.abs().max(z.abs()) * 2. >= n
        {
            return None;
        }
        let kx = TAU * x / span;
        let kz = TAU * z / span;
        let k = kx.hypot(kz);
        let omega = ((9.81 * k + 0.072 * k * k * k / 1000.) * (k * depth).tanh()).sqrt();
        // shortcut: prescribed directional response, replace after freshwater fetch calibration.
        let target = gain * (wind * kx / k).max(0.);
        m[3] = (phase - omega * dt).rem_euclid(TAU);
        m[4] = amp + (target - amp) * (-(-dt / tau).exp_m1());
        if size == 0 || m[4] == 0. {
            continue;
        }
        let (ds, dc) = (TAU * x / n).sin_cos();
        for (j, row) in grid.chunks_exact_mut(size * 3).enumerate() {
            let (mut s, mut c) = (m[3] + TAU * z * j as f64 / n).sin_cos();
            for p in row.as_chunks_mut::<3>().0 {
                p[0] += m[4] * c;
                p[1] -= m[4] * kx * s;
                p[2] -= m[4] * kz * s;
                (s, c) = (s * dc + c * ds, c * dc - s * ds);
            }
        }
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}
#[test]
fn dispersion() {
    let mut a = [0., 0.15, 0., 1., 1., 4., 1., 0., 0., 0., 0.];
    assert!(waves(&a).unwrap()[5..].iter().all(|&v| v == 0.));
    a[10] = 0.01;
    let k = TAU;
    let period = TAU / ((9.81 + 0.000072 * k * k) * k * (0.15 * k).tanh()).sqrt();
    a[0] = period / 100.;
    let mut crossings = 0;
    for _ in 0..1000 {
        let b = waves(&a).unwrap();
        if b[3] > a[9] {
            crossings += 1;
        }
        a[9..].copy_from_slice(&b[3..5]);
    }
    assert_eq!(crossings, 10);
    assert!((a[10] - 0.01 * (-10. * period).exp()).abs() < 1e-14);
    for d in [-1., 1.] {
        a[2] = d;
        a[6] = d;
        a[8] = 0.01;
        a[10] = 0.;
        let b = waves(&a).unwrap();
        assert!(b[4] > 0.);
        a[2] = -d;
        assert_eq!(waves(&a).unwrap()[4], 0.);
    }
}

#[test]
fn sample_grid() {
    let v: Vec<f64> = include_str!("../../../benchmarks/fixtures/waves-v1.txt")
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    let out = waves(&v[..11]).unwrap();
    for (a, b) in out[5..11].iter().zip(&v[11..]) {
        assert!((a - b).abs() < 1e-12);
    }
    assert!(waves(&v[..10]).is_none());
}
