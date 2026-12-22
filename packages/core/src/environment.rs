//! What one tick of weather does to a scene. Hosts supply a rain rate and a wind,
//! then pass the results on. They never convert units, time a gust or decide
//! which water reaches the lake surface.
use crate::arrivals::{arrivals, rain_spectrum, still_rain};
use crate::storage::hillside;

/// Rain rate (mm/h), wind speed (m/s), heading x and z of any length, gust speed
/// (m/s), gust duration, time left and start flag (s, s, 0 or 1), drop diameter
/// (mm), seconds. Output: wind speed during the tick, its x and z components, rain
/// depth (mm), rain water (kg/m²), gust time left and drop fall speed (m/s).
/// Cloth, waves, smoke and rain must all read this one vector. In a steady wind a
/// drop drifts sideways with the air.
pub fn forcing(input: [f64; 10]) -> Option<[f64; 7]> {
    let [rate, wind, x, z, gust, lasts, left, starts, diameter, dt] = input;
    let reach = x.hypot(z);
    if input.iter().any(|v| !v.is_finite())
        || [rate, wind, gust, lasts, left].iter().any(|&v| v < 0.)
        || !reach.is_normal()
        || !(starts == 0. || starts == 1.)
        || dt <= 0.
    {
        return None;
    }
    let left = if starts == 1. { lasts } else { left };
    let speed = if left > 0. { gust } else { wind };
    let rest = left - dt;
    let mm = rate * dt / 3600.;
    Some([
        speed,
        speed * (x / reach),
        speed * (z / reach),
        mm,
        mm, // 1 mm over 1 m² at 1000 kg/m³
        // Repeated subtraction leaves a residue. Less than half a tick is over.
        if rest < 0.5 * dt { 0. } else { rest },
        still_rain(&[diameter, 1000., 0.])?[0],
    ])
}

/// One tick of rain over a slope and its lake, ready to draw. Header: tick, seed,
/// receiver, sample budget, lake corner x and z, width and length (m), lake volume
/// at rest (m³), liquid density (kg/m³), drop class count, then (diameter mm,
/// relative count) per class. A [`hillside`] row follows. Zero width and length
/// means the lake has no place in the scene, so no arrivals.
/// Output: the [`hillside`] result, outlet flow (m³/s), lake rise (m), then speed,
/// drop count, momentum and energy of the rain that fell on the lake, then the
/// [`arrivals`] rows. Runoff is already in storage and lands nowhere twice.
pub fn landscape(input: &[f64]) -> Option<Vec<f64>> {
    let (
        &[
            tick,
            seed,
            receiver,
            budget,
            x,
            z,
            width,
            length,
            rest,
            density,
            classes,
        ],
        tail,
    ) = input.split_first_chunk::<11>()?;
    if input.iter().any(|v| !v.is_finite())
        || classes.fract() != 0.
        || !(0.0..=64.).contains(&classes)
        || rest < 0.
    {
        return None;
    }
    let (bins, slope) = tail.split_at_checked(2 * classes as usize)?;
    let mut out = hillside(slope)?;
    let (area, dt) = (slope[1], slope[16]);
    let placed = width != 0. || length != 0.;
    // The footprint that is drawn must be the lake that is balanced.
    if placed && (width <= 0. || length <= 0. || width * length != area) {
        return None;
    }
    let (surface, outlet, direct) = (out[1], out[4], out[10]);
    let drops = match *bins {
        [] => vec![0.; 4],
        [diameter, count] if count > 0. => still_rain(&[diameter, density, direct])?,
        _ => rain_spectrum(&[&[density, direct], bins].concat())?,
    };
    out.extend([
        if dt > 0. { outlet / dt } else { 0. },
        (out[0] - rest) / area,
    ]);
    out.extend(drops);
    out.extend(if placed && dt > 0. {
        arrivals(&[
            seed, receiver, tick, dt, x, z, width, length, surface, direct, budget,
        ])?
    } else {
        vec![0.; 2]
    });
    out.iter().all(|v| v.is_finite()).then_some(out)
}

#[test]
fn gust_ends_on_its_tick() {
    for hz in [30., 60., 120., 144.] {
        let mut left = 0.;
        let mut windy = 0;
        for tick in 0..400 {
            let start = f64::from(tick == 3);
            let out = forcing([90., 1., 3., 4., 4., 1.5, left, start, 2., 1. / hz]).unwrap();
            left = out[5];
            windy += u32::from(out[0] == 4.);
            // A gust changes the speed and never the heading.
            assert!((out[1] / out[0] - 0.6).abs() < 1e-15);
            assert!((out[2] / out[0] - 0.8).abs() < 1e-15);
        }
        assert_eq!(f64::from(windy), 1.5 * hz);
    }
    let still = [90., 1., 0., -2., 4., 1.5, 0., 0., 2., 60.];
    let out = forcing(still).unwrap();
    assert_eq!(out[..6], [1., 0., -1., 1.5, 1.5, 0.]);
    assert!((out[6] - 6.49).abs() < 0.13);
    for (at, bad) in [(0, -1.), (1, -1.), (3, 0.), (7, 0.5), (8, 9.), (9, 0.)] {
        let mut row = still;
        row[at] = bad;
        assert!(forcing(row).is_none(), "{at}");
    }
}

/// Wave crests must travel with the wind that fills the cloth, for any heading.
#[test]
fn waves_follow_the_heading() {
    for (x, z) in [(1., 0.), (0., 1.), (0.6, 0.8), (-0.8, 0.6), (-0.6, -0.8)] {
        let modes = crate::waves::breeze(&[613., 30., x, z]).unwrap();
        let mut row = vec![1., 2., 3. * x, 3. * z, 1.2, 6., 0.];
        row.extend(modes);
        let out = crate::waves::wind_waves(&row).unwrap();
        let (mut along, mut across) = (0., 0.);
        for &[kx, kz, _, _, amp] in out.as_chunks::<5>().0 {
            along += amp * (kx * x + kz * z);
            across += amp * (kx * -z + kz * x);
        }
        assert!(
            along > 0. && across.abs() < 0.2 * along,
            "{x} {z}: {along} {across}"
        );
    }
}

#[test]
fn environment_v1() {
    for line in include_str!("../../../benchmarks/fixtures/environment-v1.txt").lines() {
        let (call, expected) = line.split_once('=').unwrap();
        let mut words = call.split_whitespace();
        let kernel = words.next().unwrap();
        let row: Vec<f64> = words.map(|v| v.parse().unwrap()).collect();
        let actual = match kernel {
            "forcing" => row
                .as_slice()
                .try_into()
                .ok()
                .and_then(forcing)
                .map(Vec::from),
            "landscape" => landscape(&row),
            "wind_waves" => crate::waves::wind_waves(&row),
            "breeze" => crate::waves::breeze(&row),
            "flame" => crate::plume::flame(&row),
            "steam" => crate::plume::steam(&row),
            "hearth" => crate::plume::hearth(&row).map(Vec::from),
            "patter" => crate::splash::patter(&row),
            "haze" => crate::look::haze(&row),
            "gloss" => crate::look::gloss(&row),
            "incandescence" => crate::look::incandescence(&row),
            "pour" => crate::storage::pour(&row).map(Vec::from),
            _ => panic!("{line}"),
        }
        .unwrap_or_default();
        let expected: Vec<f64> = expected
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        assert_eq!(actual.len(), expected.len(), "{line}");
        for (a, b) in actual.iter().zip(expected) {
            assert!((a - b).abs() <= 1e-12 * b.abs().max(1.), "{line}: {a} {b}");
        }
    }
}
