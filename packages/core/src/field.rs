//! One stationary Fourier component with Ornstein–Uhlenbeck coefficients.
//! Reuse the same prior pair on every tile. Commit once after sampling.

use std::f64::consts::TAU;

// SplitMix64 finalizer for simulation sample addressing.
pub(crate) fn mix(mut x: u64) -> u64 {
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    x ^ (x >> 31)
}
pub(crate) fn uniform(key: u64) -> f64 {
    ((mix(key) >> 12) as f64 + 0.5) / 4503599627370496.
}

/// [seed, stream, tick, substep] as u32, then dt and tau in seconds,
/// kx and kz in rad/m, mean and standard deviation in field units,
/// prior normalized cosine and sine coefficients, then (x,z) points in m.
/// Tick zero, substep zero initializes a stationary pair. Output starts
/// with the new pair followed by one scalar per point.
pub fn field(input: &[f64]) -> Option<Vec<f64>> {
    let (&[seed, stream, tick, sub, dt, tau, kx, kz, mean, sd, a, b], points) =
        input.split_first_chunk::<12>()?;
    let (points, extra) = points.as_chunks::<2>();
    if !extra.is_empty()
        || !input.iter().all(|x| x.is_finite())
        || [seed, stream, tick, sub]
            .iter()
            .any(|x| x.fract() != 0. || !(0.0..=u32::MAX as f64).contains(x))
        || dt <= 0.
        || tau <= 0.
        || sd < 0.
        || (tick == 0. && sub == 0. && (a != 0. || b != 0.))
    {
        return None;
    }
    let stream_key = mix(((seed as u64) << 32) | stream as u64);
    let key = mix(stream_key ^ (((tick as u64) << 32) | sub as u64) ^ 0x243f6a8885a308d3);
    let decay = if tick == 0. && sub == 0. {
        f64::NEG_INFINITY
    } else {
        -dt / tau
    };
    let radius = (-2. * uniform(key).ln() * (-(2. * decay).exp_m1())).sqrt();
    let (s, c) = (TAU * uniform(key.wrapping_add(0x9e3779b97f4a7c15))).sin_cos();
    let a = decay.exp() * a + radius * c;
    let b = decay.exp() * b + radius * s;
    let mut out = Vec::with_capacity(points.len() + 2);
    out.extend([a, b]);
    evaluate([kx, kz, mean, sd, a, b], points, out)
}

/// Sample committed coefficients without advancing time or consuming randomness.
/// kx, kz, mean, sd, a, b then one or more x,z pairs in metres.
pub fn sample(input: &[f64]) -> Option<Vec<f64>> {
    let (&params, coords) = input.split_first_chunk::<6>()?;
    let (points, tail) = coords.as_chunks::<2>();
    if points.is_empty()
        || !tail.is_empty()
        || params[3] < 0.
        || !input.iter().all(|v| v.is_finite())
    {
        return None;
    }
    evaluate(params, points, Vec::with_capacity(points.len()))
}
fn harmonic(kx: f64, kz: f64, sd: f64, a: f64, b: f64, x: f64, z: f64) -> f64 {
    let (s, c) = (kx * x + kz * z).sin_cos();
    sd * (a * c + b * s)
}

fn evaluate(
    [kx, kz, mean, sd, a, b]: [f64; 6],
    points: &[[f64; 2]],
    mut out: Vec<f64>,
) -> Option<Vec<f64>> {
    for &[x, z] in points {
        out.push(mean + harmonic(kx, kz, sd, a, b, x, z));
    }
    out.iter().all(|x| x.is_finite()).then_some(out)
}

#[test]
fn stationary_field() {
    let mut p = [
        0.,
        1.,
        0.,
        0.,
        0.25,
        1.,
        TAU / 4.,
        0.,
        0.,
        1.,
        0.,
        0.,
        0.,
        0.,
        1.,
        0.,
        2.,
        0.,
    ];
    let mut moments = [0.; 5];
    for seed in 0..16384 {
        p[0] = seed as f64;
        p[2] = 0.;
        p[10..12].fill(0.);
        let f = field(&p).unwrap();
        assert_eq!(f, field(&p).unwrap());
        p[2] = 1.;
        p[10..12].copy_from_slice(&f[..2]);
        let next = field(&p).unwrap();
        let x = f[2];
        let mut other = p;
        other[1] = 2.;
        other[2] = 0.;
        other[10..12].fill(0.);
        for (sum, value) in moments.iter_mut().zip([
            x,
            x * x,
            x * f[3],
            x * next[2],
            x * field(&other).unwrap()[2],
        ]) {
            *sum += value / 16384.;
        }
        assert!((f[4] + x).abs() < 1e-12);
    }
    for (actual, expected) in moments.into_iter().zip([0., 1., 0., (-0.25_f64).exp(), 0.]) {
        assert!((actual - expected).abs() < 0.05, "{actual} vs {expected}");
    }
}

#[test]
fn field_v1() {
    let v: Vec<f64> = include_str!("../../../benchmarks/fixtures/field-v1.txt")
        .split_whitespace()
        .map(|x| x.parse().unwrap())
        .collect();
    let out = field(&v[..16]).unwrap();
    assert_eq!(out.len(), 4);
    for (a, b) in out.iter().zip(&v[16..]) {
        assert!((a - b).abs() < 1e-12);
    }
    assert!(field(&v[..15]).is_none());
    let input = [&v[6..10], &out[..2], &v[12..16]].concat();
    assert_eq!(sample(&input).unwrap(), out[2..]);
    assert!(sample(&input[..9]).is_none());
}

/// seed, tick, substep, dt, mean, band count, then ordered bands
/// [stream, tau, kx, kz, sd, prior a, prior b], then x,z pairs.
/// Returns one updated a,b pair per band followed by summed samples.
pub fn spectrum(input: &[f64]) -> Option<Vec<f64>> {
    let (&[seed, tick, sub, dt, mean, n], data) = input.split_first_chunk::<6>()?;
    if !mean.is_finite() || n < 1. || n.fract() != 0. || n > (data.len() / 7) as f64 {
        return None;
    }
    let (bands, coords) = data.split_at(n as usize * 7);
    let (points, tail) = coords.as_chunks::<2>();
    if !tail.is_empty() {
        return None;
    }
    let mut prior = -1.;
    let mut out = vec![mean; 2 * n as usize + points.len()];
    let (coeffs, values) = out.split_at_mut(2 * n as usize);
    for (pair, &[stream, tau, kx, kz, sd, a, b]) in coeffs
        .as_chunks_mut::<2>()
        .0
        .iter_mut()
        .zip(bands.as_chunks::<7>().0)
    {
        if stream <= prior {
            return None;
        }
        prior = stream;
        let next = field(&[seed, stream, tick, sub, dt, tau, kx, kz, 0., sd, a, b])?;
        pair.copy_from_slice(&next);
        for (value, &[x, z]) in values.iter_mut().zip(points) {
            *value += harmonic(kx, kz, sd, pair[0], pair[1], x, z);
        }
    }
    out.iter().all(|x| x.is_finite()).then_some(out)
}

#[test]
fn spectrum_covariance() {
    let k = TAU / 4.;
    let mut p = [
        0., 0., 0., 0.25, 2., 2., 1., 1., k, 0., 0.6, 0., 0., 2., 0.5, 0., k, 0.8, 0., 0., 0., 0.,
        1., 0.,
    ];
    let mut sums = [0.; 4];
    for seed in 0..16384 {
        p[0] = seed as f64;
        let first = spectrum(&p).unwrap();
        let mut next = p;
        next[1] = 1.;
        next[11..13].copy_from_slice(&first[..2]);
        next[18..20].copy_from_slice(&first[2..4]);
        let x = first[4] - 2.;
        sums[0] += x;
        sums[1] += x * x;
        sums[2] += x * (first[5] - 2.);
        sums[3] += x * (spectrum(&next).unwrap()[4] - 2.);
    }
    let lag = 0.36 * (-0.25_f64).exp() + 0.64 * (-0.5_f64).exp();
    for (sum, expected) in sums.into_iter().zip([0., 1., 0.64, lag]) {
        assert!((sum / 16384. - expected).abs() < 0.05);
    }
    p[13] = p[6];
    assert!(spectrum(&p).is_none());
}
