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
        let total = samples[0]
            + samples[2..]
                .as_chunks::<8>()
                .0
                .iter()
                .map(|r| r[7])
                .sum::<f64>();
        assert!((total - input[9]).abs() < 1e-16);
    }
    input[9] = 0.;
    assert_eq!(arrivals(&input).unwrap(), [0., 0.]);
}

/// Atlas et al. (1973), reference air density and no air motion.
/// Input: equivalent diameter (mm), liquid density (kg/m³), direct volume (m³).
/// Return speed (m/s), equivalent count, downward momentum (kg m/s), energy (J).
/// Incoming quantities only. The surface response determines actual transfer.
pub fn still_rain(input: &[f64]) -> Option<Vec<f64>> {
    let &[diameter, density, volume] = input else {
        return None;
    };
    if !(1.0..=3.0).contains(&diameter) || !density.is_normal() || density <= 0. || volume < 0. {
        return None;
    }
    let (speed, drop) = terminal_drop(diameter);
    let count = volume / drop;
    let momentum = volume * density * speed;
    let energy = 0.5 * momentum * speed;
    if volume != 0. && ![count, momentum, energy].iter().all(|v| v.is_normal()) {
        return None;
    }
    Some(vec![speed, count, momentum, energy])
}

/// Drops wider than `least_mm` that land on a square metre each second, in rain of
/// `mm_per_h` through still air. Marshall and Palmer (1948) give their number in the
/// air, Atlas et al. (1973) their speed. Below 1 mm both laws fail.
pub fn landings(mm_per_h: f64, least_mm: f64) -> Option<f64> {
    if !(0. ..=500.).contains(&mm_per_h) || !(1. ..=6.).contains(&least_mm) {
        return None;
    }
    if mm_per_h == 0. {
        return Some(0.);
    }
    let slope = 4.1 * mm_per_h.powf(-0.21);
    let part = |speed: f64, slope: f64| speed * (-slope * least_mm).exp() / slope;
    Some(8000. * (part(9.65, slope) - part(10.3, slope + 0.6)))
}

#[test]
fn heavy_rain_lands_in_thousands() {
    // The same law summed drop by drop, and the water that it carries.
    for rate in [5., 25., 96.] {
        let slope = 4.1 * f64::powf(rate, -0.21);
        let (mut count, mut water) = (0., 0.);
        for i in 0..80_000 {
            let mm = (f64::from(i) + 0.5) * 1e-4;
            let (speed, drop) = terminal_drop(mm);
            let land = 8000. * (-slope * mm).exp() * speed.max(0.) * 1e-4;
            water += land * drop * 3.6e6;
            count += if mm > 2. { land } else { 0. };
        }
        let whole = landings(rate, 2.).unwrap();
        assert!((whole / count - 1.).abs() < 0.01, "{whole} {count}");
        assert!((water / rate - 1.).abs() < 0.25, "{water} mm/h for {rate}");
    }
    assert!((1500. ..1800.).contains(&landings(96., 2.).unwrap()));
    assert_eq!(landings(0., 2.), Some(0.));
    assert!(landings(-1., 2.).is_none() && landings(10., 0.5).is_none());
}

fn terminal_drop(diameter: f64) -> (f64, f64) {
    let speed = 9.65 - 10.3 * (-0.6 * diameter).exp();
    let drop = std::f64::consts::PI / 6. * (diameter * 0.001).powi(3);
    (speed, drop)
}

/// Density, direct volume, then increasing (diameter mm, relative arrival count)
/// pairs. Counts are measured at the surface, not airborne concentrations.
/// As in still_rain, but speed is the mass-weighted mean across classes.
pub fn rain_spectrum(input: &[f64]) -> Option<Vec<f64>> {
    let &[density, volume, ref bins @ ..] = input else {
        return None;
    };
    let (classes, tail) = bins.as_chunks::<2>();
    if !density.is_normal()
        || density <= 0.
        || volume < 0.
        || !tail.is_empty()
        || classes.is_empty()
    {
        return None;
    }
    let mut previous = 0.;
    let mut drops = 0.;
    let mut water = 0.;
    let mut first = 0.;
    let mut second = 0.;
    for &[diameter, weight] in classes {
        if !(1.0..=3.0).contains(&diameter)
            || diameter <= previous
            || !weight.is_normal()
            || weight <= 0.
        {
            return None;
        }
        previous = diameter;
        let (speed, drop) = terminal_drop(diameter);
        let share = weight * drop;
        if !share.is_normal() {
            return None;
        }
        drops += weight;
        water += share;
        first += share * speed;
        second += share * speed * speed;
    }
    if ![water, drops, first, second].iter().all(|v| v.is_finite()) {
        return None;
    }
    let speed = first / water;
    let count = volume / (water / drops);
    let momentum = volume * density * speed;
    let energy = 0.5 * volume * density * (second / water);
    if volume != 0. && ![count, momentum, energy].iter().all(|v| v.is_normal()) {
        return None;
    }
    Some(vec![speed, count, momentum, energy])
}

#[test]
fn reference_air_speeds() {
    // Gunn and Kinzer (1949), 1.0 through 3.0 mm in 0.2 mm increments.
    let observed = [
        4.03, 4.64, 5.17, 5.65, 6.09, 6.49, 6.90, 7.27, 7.57, 7.82, 8.06,
    ];
    for (i, reference) in observed.into_iter().enumerate() {
        let diameter = 1. + i as f64 / 5.;
        let result = still_rain(&[diameter, 1000., 0.001]).unwrap();
        assert!((result[0] / reference - 1.).abs() < 0.02);
        assert_eq!(result[2], result[0]);
        assert_eq!(result[3], result[0] * result[0] / 2.);
    }
    for bad in [
        [0.9, 1000., 0.],
        [3.1, 1000., 0.],
        [2., 0., 0.],
        [2., 1000., -1.],
        [2., 1000., f64::NAN],
        [2., 1000., f64::MAX],
    ] {
        assert!(still_rain(&bad).is_none());
    }
}

#[test]
fn surface_count_spectrum() {
    let a = still_rain(&[1., 1000., 0.001]).unwrap();
    let b = still_rain(&[2., 1000., 0.008]).unwrap();
    for weight in [0.5, 1., 256.] {
        let r = rain_spectrum(&[1000., 0.009, 1., weight, 2., weight]).unwrap();
        for i in 1..4 {
            assert!((r[i] / (a[i] + b[i]) - 1.).abs() < 1e-12);
        }
        assert!((r[0] - r[2] / 9.).abs() < 1e-12);
        assert!(r[3] > 4.5 * r[0].powi(2));
    }
    for bad in [
        &[1000., 0.][..],
        &[1000., 0., 1., 1., 2.],
        &[1000., 0., 1., 0.],
        &[1000., 0., 1., f64::NAN],
        &[1000., 0., 2., 1., 2., 1.],
        &[1000., 0., 2., 1., 1., 1.],
    ] {
        assert!(rain_spectrum(bad).is_none());
    }
}
