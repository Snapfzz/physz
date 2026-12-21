//! Passive quadrature of a uniform surface rain receipt, never a second water input.
use crate::field::{mix, uniform};

/// Seed, receiver, end tick, interval seconds, min x/z, width/depth, surface y
/// (metres), direct rain volume (m³), sample budget. The budget is part of the
/// simulation configuration. Rendering may omit rows after sampling.
/// Output: unrepresented volume, count, then receiver/tick/index, time since
/// interval start (s), x/y/z (m), represented volume (m³) per sample.
pub fn arrivals(input: &[f64]) -> Option<Vec<f64>> {
    let &[seed, id, tick, dt, x, z, w, d, y, volume, budget] = input else {
        return None;
    };
    if !input.iter().all(|v| v.is_finite())
        || [seed, id, tick, budget]
            .iter()
            .any(|v| v.fract() != 0. || !(0.0..=u32::MAX as f64).contains(v))
        || tick == 0.
        || dt <= 0.
        || w <= 0.
        || d <= 0.
        || volume < 0.
        || budget > 4096.
        || !(x + w).is_finite()
        || !(z + d).is_finite()
        || x + w <= x
        || z + d <= z
    {
        return None;
    }
    if budget == 0. || volume == 0. {
        return Some(vec![volume, 0.]);
    }
    let n = budget as u32;
    let stream = mix(((seed as u64) << 32) | id as u64);
    let mut output = Vec::with_capacity(2 + 8 * n as usize);
    output.extend([0., budget]);
    let mut previous = 0.;
    for i in 0..n {
        let key = stream ^ (((tick as u64) << 32) | u64::from(i));
        let at = dt * ((f64::from(i) + 0.5) / budget);
        let px = x + w * uniform(key ^ 0x6a09e667f3bcc909);
        let pz = z + d * uniform(key ^ 0xbb67ae8584caa73b);
        if at <= previous
            || at >= dt
            || px >= x + w
            || pz >= z + d
            || !(volume / budget).is_normal()
        {
            return None;
        }
        output.extend([id, tick, f64::from(i), at, px, y, pz, volume / budget]);
        previous = at;
    }
    Some(output)
}

#[test]
fn surface_receipt() {
    let row: Vec<f64> = include_str!("../../../benchmarks/fixtures/arrivals-v1.txt")
        .split_whitespace()
        .map(|s| s.parse().unwrap())
        .collect();
    let mut input = row[..11].to_vec();
    let out = arrivals(&input).unwrap();
    assert_eq!(out.len(), row.len() - 11);
    for (a, b) in out.iter().zip(&row[11..]) {
        assert!((a - b).abs() < 1e-14);
    }
    for (i, v) in [
        (0, 0.5),
        (1, -1.),
        (2, 0.),
        (3, 0.),
        (4, f64::MAX),
        (8, f64::NAN),
        (9, -1.),
        (9, f64::from_bits(3)),
        (10, 4097.),
    ] {
        let mut bad = input.clone();
        bad[i] = v;
        assert!(arrivals(&bad).is_none());
    }
    assert_eq!(arrivals(&input).unwrap(), out);
    for n in [0, 1, 3, 17, 4096] {
        input[10] = f64::from(n);
        let samples = arrivals(&input).unwrap();
        let total = samples[0] + samples[2..].chunks_exact(8).map(|r| r[7]).sum::<f64>();
        assert!((total - input[9]).abs() < 1e-16);
    }
    input[9] = 0.;
    assert_eq!(arrivals(&input).unwrap(), [0., 0.]);
}
