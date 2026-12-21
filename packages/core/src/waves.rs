//! Periodic linear gravity-capillary modes on freshwater at constant depth.
use std::f64::consts::TAU;

fn restoring(k: f64) -> f64 {
    9.81 * k + 0.072 * k * k * k / 1000.
}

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
        let omega = (restoring(k) * (k * depth).tanh()).sqrt();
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

/// Pressure-only, weakly viscous deep-water limit of Perrard et al. (3.20–22).
/// Header: step (s), kinematic viscosity (m²/s). For each real Fourier
/// coefficient: k (rad/m), imposed pressure (Pa), elevation (m), velocity
/// (m/s). Returns pairs of elevation and velocity. No mean-volume mode.
pub fn pressure(input: &[f64]) -> Option<Vec<f64>> {
    let (&[dt, nu], data) = input.split_first_chunk::<2>()?;
    let (modes, tail) = data.as_chunks::<4>();
    if dt < 0.
        || nu < 0.
        || modes.is_empty()
        || !tail.is_empty()
        || !input.iter().all(|x| x.is_finite())
    {
        return None;
    }
    let mut out = Vec::with_capacity(2 * modes.len());
    for &[k, p, h, v] in modes {
        let w2 = restoring(k);
        let decay = 2. * nu * k * k;
        if k <= 0. || w2 <= decay * decay {
            return None;
        }
        let frequency = (w2 - decay * decay).sqrt();
        let angle = frequency * dt;
        let attenuation = (-decay * dt).exp();
        let sinc = if angle == 0. {
            dt
        } else {
            angle.sin() / frequency
        };
        // Exact constant-pressure step. Avoid subtracting nearly equal heights
        // when a short pressure pulse starts on a flat surface.
        let acceleration = -k * p / 1000. - w2 * h;
        let offset = -(-decay * dt).exp_m1()
            + attenuation * (2. * (angle * 0.5).sin().powi(2) - decay * sinc);
        let next = h + acceleration / w2 * offset + attenuation * v * sinc;
        let speed = attenuation * (v * angle.cos() + (acceleration - decay * v) * sinc);
        if !next.is_finite() || !speed.is_finite() {
            return None;
        }
        out.extend([next, speed]);
    }
    Some(out)
}

#[test]
fn pressure_control() {
    let v: Vec<f64> = include_str!("../../../benchmarks/fixtures/pressure-v1.txt")
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    let out = pressure(&v[..10]).unwrap();
    for (a, b) in out.iter().zip(&v[10..]) {
        assert!((a - b).abs() < 1e-13);
    }
    assert!(pressure(&v[..9]).is_none());
    assert!(pressure(&[1., 0., 0., 1., 0., 0.]).is_none());
    let mut state = [0.001, 1e-6, 370., 1., 0., 0.];
    for _ in 0..100 {
        let step = pressure(&state).unwrap();
        state[4..].copy_from_slice(&step);
    }
    let exact = pressure(&[0.1, 1e-6, 370., 1., 0., 0.]).unwrap();
    for (a, b) in state[4..].iter().zip(exact) {
        assert!((a - b).abs() < 1e-13);
    }
}
