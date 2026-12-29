//! Fire that spreads between separate burning things, and water on it. Each cell
//! is one piece of fuel with a flame above it. Sources, checks and limits are in
//! RESEARCH.md under "Fire spread and hose streams".
use crate::plume::{BOIL, QUENCH, SOAK, gas, tips};
use std::f64::consts::PI;

/// Hot gas on a surface: W/(m² K), Tran and White (1992), table 3.
const FILM_HEAT: f64 = 31.;
/// Janssens: ignition time to the power -0.547 grows linearly with irradiance.
const THICK: f64 = 1. / 0.547;
/// Water that a wall or a trunk keeps, kg/m². An assumption.
const CLINGS: f64 = 0.2;

pub const HEADER: usize = 12;
pub const CELL: usize = 13;
const OUT: usize = 10;
const LIMIT: usize = 64;

struct Flame {
    at: [f64; 3],
    kw: f64,
    carried: f64,
    radiated: f64,
    bed: f64,
    tip: f64,
    /// Drift of the gas at the flame tip, m.
    lean: [f64; 2],
}

/// Flux (W/m²) that a flame puts on a surface that faces its axis. A piece of
/// fuel with the radius `half` catches at its nearest edge.
fn flux(fire: &Flame, air: f64, wind: [f64; 2], to: [f64; 3], half: f64) -> f64 {
    let d = [to[0] - fire.at[0], to[1] - fire.at[1], to[2] - fire.at[2]];
    // The leaning flame radiates evenly along its axis. The sum over that line has
    // a closed form. At the side of the flame it gives the heat per area of it.
    let line = [fire.lean[0], fire.tip, fire.lean[1]];
    let long = line.iter().map(|v| v * v).sum::<f64>().sqrt();
    let along = (0..3).map(|k| d[k] * line[k]).sum::<f64>() / long;
    let square = d.iter().map(|v| v * v).sum::<f64>() - along * along;
    let away = (square.max(0.).sqrt() - half).max(fire.bed);
    let sines = (long - along) / away.hypot(long - along) + along / away.hypot(along);
    let mut total = fire.radiated / (4. * PI * long * away) * sines;
    if d[1] > 0. {
        let [_, age, rise, radius, _] = gas(fire.kw, fire.carried, fire.bed, air, d[1]);
        let off = ((d[0] - wind[0] * age).hypot(d[2] - wind[1] * age) - half).max(0.);
        total += FILM_HEAT * rise * (-(off / radius).powi(2)).exp();
    }
    total
}

/// Header: seconds (at most 1), air (°C), wind along x and z (m/s), radiated share
/// of the heat, share of the water that acts on the fuel, water that lands in this
/// step (kg), where it lands (x, y, z, m), radius of its footprint (m), cell count.
///
/// Per cell: x, y, z (m), area (m²), peak release (W), growth (W/s², release grows
/// with the square of time), heat left (J), seconds in which the last heat burns
/// off, least flux that ignites it (W/m²), ignition slope (s^-0.547 per kW/m²),
/// then its state: heated (0 to 1, 1 burns), release without water (W), wetness
/// (0 to 1). The film of a cell that does not burn is kept in its wetness.
/// After the cells: x, y, z of points where only the flux is wanted.
///
/// Output per cell: heat left (J), heated, release without water (W), wetness,
/// release (W), flux from the others (W/m²), water boiled off (kg), flame height
/// (m), lean of its tip along x and z (m). Then the flux at each point (W/m²).
///
/// Light a cell with heated 1. A cell goes out at wetness 1 or without heat left.
/// It can catch again once it has dried.
pub fn blaze(input: &[f64]) -> Option<Vec<f64>> {
    let (
        &[
            dt,
            air,
            wx,
            wz,
            radiant,
            acts,
            water,
            hx,
            hy,
            hz,
            spread,
            count,
        ],
        rest,
    ) = input.split_first_chunk::<HEADER>()?;
    let n = count as usize;
    if input.iter().any(|v| !v.is_finite())
        || !(dt > 0. && dt <= 1.)
        || air <= -273.15
        || !(0. ..1.).contains(&radiant)
        || !(0. ..=1.).contains(&acts)
        || water < 0.
        || spread <= 0.
        || count != n as f64
        || !(1..=LIMIT).contains(&n)
        || rest.len() < n * CELL
    {
        return None;
    }
    let (cells, points) = rest.split_at(n * CELL);
    let (cells, _) = cells.as_chunks::<CELL>();
    let (points, []) = points.as_chunks::<3>() else {
        return None;
    };
    if cells.iter().any(|c| {
        c[3] <= 0.
            || c[4] <= 0.
            || c[5] <= 0.
            || c[6] < 0.
            || c[7] <= 0.
            || c[8] < 0.
            || c[9] <= 0.
            || !(0. ..=1.).contains(&c[10])
            || c[11] < 0.
            || !(0. ..=1.).contains(&c[12])
    }) {
        return None;
    }
    let wind = [wx, wz];
    let flames: Vec<Option<Flame>> = cells
        .iter()
        .map(|c| {
            let release = if c[10] == 1. {
                c[11] * (1. - c[12])
            } else {
                0.
            };
            (release > 0.).then(|| {
                let kw = release / 1000.;
                let tip = tips(kw).1;
                let bed = (c[3] / PI).sqrt();
                let carried = release * (1. - radiant);
                let age = gas(kw, carried, bed, air, tip)[1];
                Flame {
                    at: [c[0], c[1], c[2]],
                    kw,
                    carried,
                    radiated: release * radiant,
                    bed,
                    tip,
                    lean: [wx * age, wz * age],
                }
            })
        })
        .collect();
    let reach = |to: [f64; 3], half: f64, skip: usize| -> f64 {
        flames
            .iter()
            .enumerate()
            .filter(|(i, _)| *i != skip)
            .filter_map(|(_, f)| f.as_ref())
            .map(|f| flux(f, air, wind, to, half))
            .fold(0., |a, b| a + b)
    };
    // The stream wets what lies in its footprint. The rest runs off.
    let mut parts: Vec<f64> = cells
        .iter()
        .map(|c| {
            let away = (c[0] - hx).powi(2) + (c[1] - hy).powi(2) + (c[2] - hz).powi(2);
            // A wide cell is hit before the stream meets its middle.
            let edge = (away.sqrt() - (c[3] / PI).sqrt()).max(0.);
            (-(edge / spread).powi(2)).exp()
        })
        .collect();
    let sum: f64 = parts.iter().sum();
    parts.iter_mut().for_each(|p| *p /= sum.max(1.));

    let mut out = Vec::with_capacity(n * OUT + points.len());
    for (i, c) in cells.iter().enumerate() {
        let &[x, y, z, area, peak, growth, fuel, burnout, least, slope, ..] = c;
        let [mut heated, mut dry, mut wet] = [c[10], c[11], c[12]];
        let caught = water * acts * parts[i];
        let received = reach([x, y, z], (area / PI).sqrt(), i);
        let (mut release, mut left) = (0., fuel);
        let steam;
        if heated == 1. && fuel > 0. {
            // Release grows with the square of time, up to what the surface and the
            // last of the fuel can give.
            dry = (dry.sqrt() + growth.sqrt() * dt)
                .powi(2)
                .min(peak)
                .min(fuel / burnout);
            // Same law as the wood fire in the rain.
            let needs = dry / QUENCH;
            let load = caught / dt / needs;
            let next = (load + (wet - load) * (-dt / SOAK).exp()).min(1.);
            steam = (caught - needs * SOAK * (next - wet)).max(0.);
            wet = next;
            release = dry * (1. - wet);
            left = (fuel - release * dt).max(0.);
            if wet == 1. {
                (heated, dry) = (0., 0.);
            }
        } else {
            dry = 0.;
            if fuel == 0. {
                heated = 0.;
            }
            // Heat dries the surface before it warms it.
            let film = CLINGS * area;
            let held = (wet * film + caught).min(film);
            let load = received * area * dt;
            steam = held.min(load / BOIL);
            wet = (held - steam) / film;
            let spare = if load > 0. {
                dt * (1. - steam * BOIL / load).max(0.)
            } else {
                0.
            };
            if caught > 0. && wet > 0. {
                heated = 0.;
            } else if fuel > 0. && received > least {
                let rate = (slope * (received - least) / 1000.).powf(THICK);
                heated = (heated + rate * spare).min(1.);
                if heated == 1. {
                    wet = 0.;
                }
            } else {
                // Below that flux the surface cools as slowly as it soaks.
                heated *= (-spare / SOAK).exp();
            }
        }
        let (tip, lean) = flames[i]
            .as_ref()
            .map_or((0., [0.; 2]), |f| (f.tip, f.lean));
        out.extend([
            left, heated, dry, wet, release, received, steam, tip, lean[0], lean[1],
        ]);
    }
    out.extend(points.iter().map(|&p| reach(p, 0., LIMIT)));
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Fire in a building, as authored for First Due: radiated share of its heat, radius of
/// the footprint of a hose stream (m), smoke per joule (kg/J) and its extinction (m²/kg).
pub const HOUSE: [f64; 4] = [0.3, 0.8, 7e-9, 8700.];
/// Authored fires: peak release (W), growth (W/s²), heat to burn (J) and seconds in
/// which the last of it burns off. A room behind a window burns as more than its
/// opening. Not measured: each stands for a call of the game First Due.
const FIRES: [(&[u8], [f64; 4]); 10] = [
    (b"window", [2.8e6, 420., 5e8, 60.]),
    (b"door", [2.4e6, 420., 4e8, 60.]),
    (b"balcony", [2.4e6, 420., 4e8, 60.]),
    (b"roof", [1.6e6, 300., 3e8, 60.]),
    (b"beam", [8e5, 300., 1.2e8, 60.]),
    (b"wood", [1.8e6, 500., 4e8, 60.]),
    (b"cabin", [3e6, 420., 6e8, 60.]),
    (b"shrub", [1.2e6, 900., 5e7, 60.]),
    (b"grass", [9e5, 900., 4e7, 60.]),
    (b"tree", [4e6, 1200., 4e8, 60.]),
];
/// One of them, with `fury` times as much to burn.
pub fn authored(kind: &[u8], fury: f64) -> Option<[f64; 4]> {
    let [peak, growth, heat, last] = FIRES.iter().find(|(name, _)| *name == kind)?.1;
    (fury > 0. && fury.is_finite()).then_some([peak * fury, growth * fury, heat * fury, last])
}

/// Wetness over which fire inside a building does not come out of an opening.
const SHUT: f64 = 0.3;
/// Fire that finds its way through rooms nobody modelled. Input: seconds, seconds since
/// it last broke out, seconds that it needs, then per opening x, y, z (m), heated and
/// wetness as in [`blaze`]. Output: seconds since it broke out, and the opening it
/// comes out of now, or -1. That is the dry one nearest to any that burns.
pub fn breaks_out(input: &[f64]) -> Option<Vec<f64>> {
    let (&[dt, since, needs], cells) = input.split_first_chunk::<3>()?;
    let (cells, []) = cells.as_chunks::<5>() else {
        return None;
    };
    if input.iter().any(|v| !v.is_finite()) || dt <= 0. || since < 0. || needs <= 0. {
        return None;
    }
    let burning = || cells.iter().filter(|c| c[3] == 1.);
    if burning().next().is_none() {
        return Some(vec![since, -1.]);
    }
    if since + dt < needs {
        return Some(vec![since + dt, -1.]);
    }
    let gap = |a: &[f64; 5], b: &[f64; 5]| (a[0] - b[0]).hypot(a[1] - b[1]).hypot(a[2] - b[2]);
    let next = burning()
        .flat_map(|a| {
            let dry = cells.iter().enumerate();
            dry.filter(|(_, b)| b[3] != 1. && b[4] <= SHUT)
                .map(move |(i, b)| (gap(a, b), i))
        })
        .min_by(|a, b| a.0.total_cmp(&b.0));
    Some(vec![0., next.map_or(-1., |(_, i)| i as f64)])
}

/// Embers that carry the steam of a fire that is out, W.
const EMBERS: f64 = 2e4;
/// What a picture shows of one burning cell. No solver reads it back, and its rates are
/// by eye. Input: seconds, then of the cell heated, wetness, release (W), peak (W),
/// heat left and at first (J), the wettest it ever was, water boiled off in this step
/// (kg), area (m²), radiated heat (W), then the five values shown before: flames, char,
/// water, steam (0 to 1) and radiated heat (W). Output: those five now, whether any gas
/// stands over the cell, the release that carries it (W) and the radius of its bed (m).
pub fn shows(input: &[f64]) -> Option<Vec<f64>> {
    let &[
        dt,
        heated,
        wet,
        release,
        peak,
        left,
        full,
        soaked,
        boiled,
        area,
        radiated,
        flames,
        char,
        water,
        steam,
        glow,
    ] = input
    else {
        return None;
    };
    if input.iter().any(|v| !v.is_finite() || *v < 0.) || peak == 0. || full == 0. || area == 0. {
        return None;
    }
    let toward = |from: f64, to: f64, share: f64| from + (to - from) * share;
    let soon = -(-3.2 * dt).exp_m1();
    // Flames sink as the fuel gets wet, but a fire that burns can always be seen.
    let burns = if heated == 1. {
        ((0.12 + 1.5 * release / peak).min(1.) * (1. - 0.7 * wet)).max(0.2)
    } else {
        0.
    };
    let flames = toward(flames, burns, soon);
    // The skin is black long before the wood is gone.
    let char = toward(char, (9. * (1. - left / full)).clamp(0., 1.), 0.6 * soon);
    let water = toward(water, wet.max(soaked), soon);
    // What was put out keeps steaming for a while.
    let mut steam = steam * (-0.45 * dt).exp();
    if boiled > 1e-4 {
        steam = (steam + 3.5 * dt).min(1.);
    }
    let alive = flames > 0.04;
    Some(vec![
        flames,
        char,
        water,
        steam,
        toward(glow, radiated, soon),
        f64::from(alive || steam > 0.04),
        if alive { release.max(EMBERS) } else { EMBERS },
        area.sqrt() / 2.,
    ])
}

#[test]
fn fire_comes_out_of_the_nearest_dry_opening() {
    let cells = [
        0., 0., 0., 1., 0., 1., 0., 0., 0., 0.5, 2., 0., 0., 0.2, 0., 9., 0., 0., 0., 0.,
    ];
    let run = |head: [f64; 3], cells: &[f64]| breaks_out(&[&head[..], cells].concat());
    assert_eq!(run([1., 3., 5.], &cells).unwrap(), [4., -1.]);
    // The first one is wet, so the next.
    assert_eq!(run([1., 4., 5.], &cells).unwrap(), [0., 2.]);
    // Nothing burns, nothing spreads.
    assert_eq!(run([1., 4., 5.], &cells[5..]).unwrap(), [4., -1.]);
    assert_eq!(run([1., 4., 5.], &cells[..5]).unwrap(), [0., -1.]);
    assert!(run([0., 4., 5.], &cells).is_none() && run([1., 4., 5.], &cells[1..]).is_none());
}
#[test]
fn a_picture_follows_its_fire() {
    let step = |cell: [f64; 10], was: &[f64]| shows(&[&[0.1], &cell[..], was].concat()).unwrap();
    let mut now = vec![0.; 5];
    for _ in 0..200 {
        now = step([1., 0., 2e6, 2e6, 3e8, 4e8, 0., 0., 2., 6e5], &now[..5]);
    }
    assert!(now[..2].iter().all(|v| (v - 1.).abs() < 1e-6) && now[3] == 0. && now[5] == 1.);
    assert!((now[4] / 6e5 - 1.).abs() < 1e-6 && now[6] == 2e6);
    // Put out: the flames go first, then the steam.
    now = step([0., 1., 0., 2e6, 3e8, 4e8, 1., 0.1, 2., 0.], &now[..5]);
    assert!(now[3] > 0.3);
    for _ in 0..20 {
        now = step([0., 1., 0., 2e6, 3e8, 4e8, 1., 0., 2., 0.], &now[..5]);
    }
    assert!(now[0] < 0.01 && now[3] > 0.1 && now[5] == 1. && now[6] == EMBERS);
    assert!(shows(&[0.1; 15]).is_none());
}

#[cfg(test)]
mod tests {
    use super::*;

    const PINE: (f64, f64) = (10_680., 0.00735);

    fn cell(at: [f64; 3], heated: f64, dry: f64) -> [f64; CELL] {
        let [x, y, z] = at;
        [
            x, y, z, 2., 1e6, 187.6, 4e8, 60., PINE.0, PINE.1, heated, dry, 0.,
        ]
    }
    fn row(
        water: f64,
        hit: [f64; 3],
        wind: f64,
        cells: &[[f64; CELL]],
        points: &[f64],
    ) -> Vec<f64> {
        let mut row = vec![0.1, 20., wind, 0., 0.3, 1., water];
        row.extend(hit);
        row.extend([0.6, cells.len() as f64]);
        row.extend(cells.iter().flatten());
        row.extend(points);
        row
    }
    fn step(water: f64, hit: [f64; 3], wind: f64, cells: &mut [[f64; CELL]]) -> Vec<f64> {
        let out = blaze(&row(water, hit, wind, cells, &[])).unwrap();
        for (cell, next) in cells.iter_mut().zip(out.as_chunks::<OUT>().0) {
            cell[6] = next[0];
            cell[10..13].copy_from_slice(&next[1..4]);
        }
        out
    }

    /// Tran and White (1992), table 2: southern pine, kW/m² and seconds. Their fit
    /// left out 51 kW/m². A steady flux through the same sum as in `blaze`.
    #[test]
    fn pine_ignites_as_measured() {
        for (kw, low, high) in [
            (15., 570., 909.),
            (22., 84., 85.),
            (34., 26., 35.),
            (51., 5., 5.),
        ] {
            let time = 1. / (PINE.1 * (kw - PINE.0 / 1000.)).powf(THICK);
            println!("{kw} kW/m2: {time:.0} s, measured {low} to {high}");
            assert!(time > 0.6 * low && time < 2.5 * high, "{kw} {time}");
        }
    }

    #[test]
    fn a_lone_fire_grows_with_the_square_of_time() {
        let mut cells = [cell([0.; 3], 1., 0.)];
        for _ in 0..500 {
            step(0., [0.; 3], 0., &mut cells);
        }
        let expected = 187.6 * 50_f64.powi(2);
        assert!((cells[0][11] / expected - 1.).abs() < 1e-9);
        // It burnt what it released: a third of the last power times the time.
        let burnt = 4e8 - cells[0][6];
        assert!((burnt / (expected * 50. / 3.) - 1.).abs() < 0.01);
        for _ in 0..20_000 {
            step(0., [0.; 3], 0., &mut cells);
        }
        assert!(cells[0][11] < 2e3 && cells[0][6] < 2e-4 * 4e8);
    }

    #[test]
    fn far_flux_is_a_point_source_and_near_flux_is_the_flame_surface() {
        let fire = Flame {
            at: [0.; 3],
            kw: 1000.,
            carried: 0.,
            radiated: 3e5,
            bed: 0.8,
            tip: 3.,
            lean: [0., 0.],
        };
        let at = |x: f64, y: f64| flux(&fire, 20., [0.; 2], [x, y, 0.], 0.);
        let far = 3e5 / (4. * PI * 1e6);
        assert!((at(1000., 1.5) / far - 1.).abs() < 1e-5);
        // All the radiation passes a long cylinder around the flame.
        let ring = 0.001;
        let through: f64 = (-500_000..500_000)
            .map(|i| at(2., 1.5 + f64::from(i) * ring) * 2. * PI * 2. * ring)
            .sum();
        assert!((through / 3e5 - 1.).abs() < 0.01, "{through}");
        // Inside the flame it stays at the value of its side.
        assert_eq!(at(0.1, 1.5), at(0.8, 1.5));
        assert!(at(0.8, 1.5) < 3e5 / (2. * PI * 0.8 * 3.));
        // A wide piece feels its nearest edge.
        assert_eq!(flux(&fire, 20., [0.; 2], [2.5, 1., 0.], 0.5), at(2., 1.));
    }

    /// Seconds until a cell burns, or None within ten minutes.
    fn catches(at: [f64; 3], wind: f64) -> Option<f64> {
        let mut cells = [cell([0.; 3], 1., 5e6), cell(at, 0., 0.)];
        cells[0][4] = 5e6;
        (1..6000).find_map(|i| {
            step(0., [0.; 3], wind, &mut cells);
            cells[0][6] = 4e8;
            (cells[1][10] == 1.).then_some(f64::from(i) * 0.1)
        })
    }

    #[test]
    fn fire_climbs_faster_than_it_crosses_and_follows_the_wind() {
        let up = catches([0., 2., 0.], 0.).unwrap();
        let side = catches([1.6, 0., 0.], 0.).unwrap();
        println!("above {up} s, beside {side} s");
        assert!(up < 0.2 * side && up > 1.);
        assert_eq!(catches([7., 0., 0.], 0.), None);
        let near = [2.5, 1., 0.];
        assert!(catches(near, 4.).unwrap() < catches(near, 0.).unwrap());
    }

    #[test]
    fn water_puts_it_out_and_keeps_the_next_one_safe() {
        let mut cells = [cell([0.; 3], 1., 1e6), cell([0., 2., 0.], 0., 0.)];
        // The same crib law: 6 against 2.5 parts of water take a minute.
        let mut crib = [cell([0.; 3], 1., 1e6)];
        let time = (1..2000).find(|_| {
            step(2.4 * 1e6 / QUENCH * 0.1, [0.; 3], 0., &mut crib);
            crib[0][10] == 0.
        });
        assert!((f64::from(time.unwrap()) * 0.1 - 60.).abs() < 1.);
        // A hose of 6 kg/s takes about two seconds.
        let time = (1..200).find(|_| {
            step(0.6, [0.; 3], 0., &mut cells);
            cells[0][10] == 0.
        });
        let time = f64::from(time.unwrap()) * 0.1;
        assert!(time > 0.8 && time < 4., "{time}");
        assert_eq!(cells[0][11], 0.);

        let wait = |wet: f64| {
            let mut cells = [cell([0.; 3], 1., 1e6), cell([0., 2., 0.], 0., 0.)];
            cells[1][12] = wet;
            (1..6000)
                .find(|_| {
                    step(0., [0.; 3], 0., &mut cells);
                    cells[1][10] == 1.
                })
                .unwrap()
        };
        assert!(wait(1.) > wait(0.) + 50);
    }

    /// The footprint never gives out more water than arrived.
    #[test]
    fn water_is_shared() {
        let cold: Vec<_> = (0..6)
            .map(|i| cell([0.3 * f64::from(i), 0., 0.], 0., 0.))
            .collect();
        let out = blaze(&row(0.3, [0.6, 0., 0.], 0., &cold, &[])).unwrap();
        let held: f64 = out.chunks(OUT).map(|c| c[3] * CLINGS * 2.).sum();
        assert!((held - 0.3).abs() < 1e-12, "{held}");
        let far = blaze(&row(0.3, [50., 0., 0.], 0., &cold, &[])).unwrap();
        assert!(far.chunks(OUT).all(|c| c[3] == 0.));
    }

    /// Every state that comes out can go back in, with water that comes and goes.
    #[test]
    fn a_long_fire_keeps_a_valid_state() {
        let mut cells: Vec<_> = (0..8)
            .map(|i| cell([1.7 * f64::from(i % 4), 2.5 * f64::from(i / 4), 0.], 0., 0.))
            .collect();
        cells.iter_mut().for_each(|c| c[4] = 5e6);
        cells[1][10] = 1.;
        for i in 0..9000 {
            let water = if i % 4000 > 3700 { 0.5 } else { 0. };
            step(water, [f64::from(i % 5), 1., 0.], 2., &mut cells);
        }
        assert!(cells.iter().filter(|c| c[6] < 4e8).count() > 3);
    }

    #[test]
    fn rejects_bad_rows() {
        let good = row(0.1, [0.; 3], 1., &[cell([0.; 3], 1., 1e5)], &[1., 2., 3.]);
        assert!(blaze(&good).is_some());
        assert!(blaze(&good[..good.len() - 1]).is_none());
        for (at, bad) in [
            (0, 0.),
            (0, 1.1),
            (4, 1.),
            (5, 1.1),
            (6, -1.),
            (10, 0.),
            (11, 0.),
            (11, 1.5),
            (HEADER + 3, 0.),
            (HEADER + 6, -1.),
            (HEADER + 10, 1.1),
            (HEADER + 12, f64::NAN),
        ] {
            let mut row = good.clone();
            row[at] = bad;
            assert!(blaze(&row).is_none(), "{at}");
        }
    }
}
