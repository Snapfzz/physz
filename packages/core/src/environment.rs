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

/// Cells across the shadow of a sheet.
const SHADE: usize = 128;

/// Rain that a sheet catches in one tick. Input: rain on level ground (kg/m²),
/// fall speed (m/s), wind along x and z (m/s), vertex count, XYZ (m) per vertex,
/// then vertex triples. Output: rain caught (kg) and the level area it would have
/// covered (m²).
///
/// That area is the shadow of the sheet along the path of the drops, so a layer
/// behind another one stays dry. Counting cell centres finds it. Drops keep the
/// speed of the open wind: the air that turns around the sheet is left out, and so
/// is anything that shelters it.
pub fn drench(input: &[f64]) -> Option<[f64; 2]> {
    let (&[rain, fall, x, z, count], rest) = input.split_first_chunk::<5>()?;
    if input.iter().any(|v| !v.is_finite()) || rain < 0. || fall <= 0. || count < 3. {
        return None;
    }
    let size = count as usize;
    if size as f64 != count || rest.len() / 3 < size {
        return None;
    }
    let (points, faces) = rest.split_at(3 * size);
    let (faces, tail) = faces.as_chunks::<3>();
    if faces.is_empty() || !tail.is_empty() {
        return None;
    }
    if faces
        .iter()
        .flatten()
        .any(|&i| i < 0. || i >= count || i.fract() != 0.)
    {
        return None;
    }
    // Where the drop through each vertex would cross height zero.
    let feet: Vec<[f64; 2]> = points
        .as_chunks::<3>()
        .0
        .iter()
        .map(|p| [p[0] + p[1] * x / fall, p[2] + p[1] * z / fall])
        .collect();
    let (mut low, mut high) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
    for foot in &feet {
        for k in 0..2 {
            low[k] = low[k].min(foot[k]);
            high[k] = high[k].max(foot[k]);
        }
    }
    let cell = [0, 1].map(|k| (high[k] - low[k]) / SHADE as f64);
    if cell.iter().any(|c| !c.is_finite()) {
        return None;
    }
    if cell.contains(&0.) {
        return Some([0., 0.]);
    }
    let mut covered = vec![false; SHADE * SHADE];
    for face in faces {
        let corner = face.map(|i| {
            let foot = feet[i as usize];
            [0, 1].map(|k| (foot[k] - low[k]) / cell[k])
        });
        // Cells whose centre the corners span.
        let span = [0, 1].map(|k| {
            let of = corner.map(|c| c[k] - 0.5);
            let first = of.iter().copied().fold(f64::INFINITY, f64::min).ceil();
            let last = of.iter().copied().fold(f64::NEG_INFINITY, f64::max).floor();
            (first.max(0.) as usize, (last.max(-1.) + 1.) as usize)
        });
        let side = |a: [f64; 2], b: [f64; 2], p: [f64; 2]| {
            (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
        };
        let [a, b, c] = corner;
        for j in span[1].0..span[1].1.min(SHADE) {
            for i in span[0].0..span[0].1.min(SHADE) {
                let p = [i as f64 + 0.5, j as f64 + 0.5];
                let turns = [side(a, b, p), side(b, c, p), side(c, a, p)];
                if turns.iter().all(|&t| t >= 0.) || turns.iter().all(|&t| t <= 0.) {
                    covered[j * SHADE + i] = true;
                }
            }
        }
    }
    let shadow = covered.iter().filter(|&&hit| hit).count() as f64 * cell[0] * cell[1];
    let caught = rain * shadow;
    caught.is_finite().then_some([caught, shadow])
}

#[test]
fn a_sheet_catches_the_rain_on_its_shadow() {
    let square = |a: [f64; 3], b: [f64; 3]| {
        let mut out = vec![0.; 3];
        out.extend(a);
        out.extend(b);
        out.extend([0, 1, 2].map(|i| a[i] + b[i]));
        out
    };
    let run = |wind: [f64; 2], count: f64, points: &[f64], faces: &[f64]| {
        let mut row = vec![0.5, 6., wind[0], wind[1], count];
        row.extend(points);
        row.extend(faces);
        drench(&row)
    };
    let pair = [0., 1., 2., 1., 3., 2.];
    let near = |a: Option<[f64; 2]>, area: f64| {
        let [caught, shadow] = a.unwrap();
        assert!((shadow - area).abs() < 1e-12, "{shadow} {area}");
        assert_eq!(caught, 0.5 * shadow);
    };
    let flat = square([2., 0., 0.], [0., 0., 1.]);
    near(run([0., 0.], 4., &flat, &pair), 2.);
    // Wind moves the shadow of a level sheet and keeps its size.
    near(run([3., 2.], 4., &flat, &pair), 2.);
    // A hanging sheet catches nothing in still air, then wind over fall speed.
    let hung = square([2., 0., 0.], [0., 1., 0.]);
    near(run([0., 0.], 4., &hung, &pair), 0.);
    near(run([0., 1.2], 4., &hung, &pair), 2. * 0.2);
    near(run([0., -1.2], 4., &hung, &pair), 2. * 0.2);
    // Rain that blows along the sheet misses it.
    near(run([1.2, 0.], 4., &hung, &pair), 0.);
    // A second layer above the first one takes its rain.
    let mut both = flat.clone();
    both.extend(
        flat.as_chunks::<3>()
            .0
            .iter()
            .flat_map(|p| [p[0], 1., p[2]]),
    );
    let mut faces = pair.to_vec();
    faces.extend(pair.map(|i| i + 4.));
    near(run([0., 0.], 8., &both, &faces), 2.);
    // A disc of many small faces stays within three parts in a thousand.
    let mut disc = vec![0.; 3];
    let mut fan = vec![];
    for i in 0..360 {
        let turn = f64::from(i).to_radians();
        disc.extend([turn.cos(), 0., turn.sin()]);
        fan.extend([0., f64::from(i + 1), f64::from((i + 1) % 360 + 1)]);
    }
    let [_, area] = run([0., 0.], 361., &disc, &fan).unwrap();
    assert!((area / std::f64::consts::PI - 1.).abs() < 3e-3, "{area}");
    for (count, bad) in [
        (4., &[0., 1., 4.][..]),
        (4., &[0., 1.]),
        (4., &[]),
        (2.5, &pair),
    ] {
        assert!(run([0., 0.], count, &flat, bad).is_none());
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
            "blaze" => crate::blaze::blaze(&row),
            "jet" => crate::jet::jet(&row),
            "rinse" => crate::jet::rinse(&row),
            "patter" => crate::splash::patter(&row),
            "haze" => crate::look::haze(&row),
            "gloss" => crate::look::gloss(&row),
            "incandescence" => crate::look::incandescence(&row),
            "pour" => crate::storage::pour(&row).map(Vec::from),
            "drench" => drench(&row).map(Vec::from),
            "wrinkles" => crate::fabric::wrinkles(&row),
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
