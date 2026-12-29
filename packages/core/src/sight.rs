//! What an eye sees of a forest: light through mist, air and water, rings of drops and
//! water thrown up. Closures for display that no solver reads back. A host draws with
//! these numbers and holds none of its own. Sources are in RESEARCH.md under "Light
//! and small water for the picture".
use crate::air::drop_m;
use crate::froth::whitens;
use crate::light::{exp, wheel};
use crate::trees::trails;

const DENSITY: f64 = 1000.;
const TENSION: f64 = 0.0728;

/// Light that a metre of mist takes out of a beam, 1/m. Drops are much wider than a
/// wave of light, so each takes twice what it covers.
pub fn mist_takes(kg_m3: f64) -> f64 {
    if kg_m3 <= 0. {
        return 0.;
    }
    1.5 * kg_m3 / (DENSITY * drop_m(kg_m3))
}
/// Red, green and blue of the sun against its colour at 53 degrees, by the sine of its
/// height. Air takes the blue first. The two rates are by eye.
pub fn sun_colour(up: f64) -> [f64; 3] {
    let longer = (1. / up.max(0.06) - 1.25).max(0.);
    [0., 0.045, 0.12].map(|takes| exp(-takes * longer))
}

/// Refractive index of water.
const WATER: f64 = 1.333;
/// Light in a clear mountain lake: taken out per metre as red, green and blue, the
/// colour that deep water sends back, the share of that under a closed deck, the way
/// down against the depth, what a flat surface mirrors straight down, how far a slope
/// bends a ray against its depth, and how fast the bright lines under waves fade (1/m).
/// Colour, share and the last are by eye.
pub fn lake() -> [f64; 11] {
    let mirrors = ((WATER - 1.) / (WATER + 1.)).powi(2);
    let bends = 1. - 1. / WATER;
    [
        0.95, 0.34, 0.3, 0.016, 0.066, 0.074, 0.32, 1.25, mirrors, bends, 0.8,
    ]
}
/// Sheets of glowing soot as a ray crosses them. For flames of a building, per width of
/// the flame: light added and taken. For a campfire, per metre: light added and taken.
/// By eye.
pub const SOOT: [f64; 4] = [16., 9., 21., 4.];
/// Steam over wet embers: how fast it thins with height, near and further up (1/m), how
/// much more there is near, its extinction (1/m), and how fast firelight on smoke fades
/// with height (1/m). By eye.
pub const STEAM: [f64; 5] = [2.2, 0.5, 1.6, 2.6, 0.55];
/// Glow of coals against that of a full fire at a release in watts, then how air stirs
/// it: share that wavers and turns per second times 2 pi for logs and for embers. By eye.
pub fn coals(watts: f64) -> [f64; 4] {
    [(watts / 3200.).min(1.1), 0.2, 5., 3.]
}
/// How far tips of a short lawn sway in still air (m) and more per m/s of lean, then
/// turns per second times 2 pi along and across. By eye.
pub const LAWN: [f64; 4] = [0.012, 0.02, 2.3, 1.9];
/// Firelight that walls across a lane throw back: share at the fire, and how it falls off
/// with the square of the distance (1/m2). By eye.
pub const ECHO: [f64; 2] = [0.004, 0.05];
/// Life of white water, s: the rim that a stone throws up opens, its lumps and its foam
/// fade, the swell of the cavity fades, the crest of its jet fades, the raft of foam
/// fades. Then foam where a hose beat a lake and waves where it beat a puddle. By eye.
pub const FOAM: [f64; 8] = [0.16, 0.22, 0.3, 0.8, 1.1, 2.4, 0.4, 1. / 3.];

/// Length of the waves that a rain drop sends out, m, after Craeye et al. (1999).
const RING_M: f64 = std::f64::consts::PI / 100.;
/// The ring of waves around a drop that landed: waves in a metre times 2 pi, turns in a
/// second times 2 pi, speed of the train, m/s, its width at first, m, how fast it
/// widens, m/s, and seconds in which it fades. The first three follow from gravity and
/// surface tension on deep water, the last three are by eye.
pub fn ring(gravity: f64) -> [f64; 6] {
    let k = std::f64::consts::TAU / RING_M;
    let pull = TENSION / DENSITY * k * k;
    let turns = ((gravity + pull) * k).sqrt();
    let train = (gravity + 3. * pull) / (2. * turns);
    [k, turns, train, 0.012, 0.045, 0.3]
}

/// Slowest stream in which waves can stand still, m/s: (4 g T / rho)^(1/4).
fn least(gravity: f64) -> f64 {
    (4. * gravity * TENSION / DENSITY).sqrt().sqrt()
}
/// What a stream does at a twig or stem that breaks its surface, at even steps of speed
/// from 0 to `most`, m/s: how far limbs trail, as a share of their length, how high the
/// water piles up before it, m (Bernoulli), length over 2 pi of the waves that stand still
/// there, m (deep water), and the foam behind it. The share of eddies in that foam is by eye.
pub fn parts(count: usize, most: f64, gravity: f64) -> Vec<[f64; 4]> {
    let slow = least(gravity);
    (0..count)
        .map(|i| most * i as f64 / (count.max(2) - 1) as f64)
        .map(|v| {
            let waves = if v > slow { v * v / gravity } else { 0. };
            let rise = v * v / (2. * gravity);
            [trails(v), rise, waves, whitens(v, 0.5)]
        })
        .collect()
}

/// Height of a thrown thing against its highest, at even times of its flight.
pub fn arc(count: usize) -> Vec<f64> {
    let last = (count.max(2) - 1) as f64;
    (0..count.max(2))
        .map(|i| i as f64 / last)
        .map(|t| 4. * t * (1. - t))
        .collect()
}
/// Drops of breaking water against the fastest one straight up: how high they get, how
/// far they fly over its height, how long, and how coarse they are from 0 to 1. Coarse
/// is -1 for one in ten that is a puff of water too fine to see drop by drop. A drop
/// with a share of the speed flies the same arc, smaller by the square. The spread of
/// speeds, of angles up to 43 degrees and of sizes is by eye.
pub fn throws(count: usize) -> Vec<[f64; 4]> {
    (0..count)
        .map(|i| {
            let part = |step: f64| (0.5 + i as f64 * step).fract();
            let (quick, leans, coarse) = (part(0.754_877_7), part(0.569_840_3), part(0.438_579));
            let puff = i % 10 == 9;
            let speed = (0.2 + 0.8 * quick * quick) * if puff { 0.55 } else { 1. };
            let [aside, up] = wheel(0.75 * leans / std::f64::consts::TAU);
            [
                speed * speed * up * up,
                4. * speed * speed * aside * up,
                speed * up,
                if puff { -1. } else { coarse.powi(5) },
            ]
        })
        .collect()
}

#[test]
fn light_through_mist_and_low_air() {
    // 0.2 g/m3 in 1e8 drops: 7.8 µm wide halves, seen through for about 100 m.
    let takes = mist_takes(2e-4);
    assert!((3.912 / takes - 101.7).abs() < 1., "{}", 3.912 / takes);
    assert_eq!(mist_takes(0.), 0.);
    // Twice the water in as many drops takes 2^(2/3) as much.
    assert!((mist_takes(4e-4) / takes - 2_f64.powf(2. / 3.)).abs() < 1e-12);
    assert_eq!(sun_colour(1.), [1.; 3]);
    let [r, g, b] = sun_colour(0.1);
    assert!(r == 1. && b < g && g < 1.);
}
#[test]
fn rings_run_as_waves_on_deep_water() {
    let [k, turns, train, ..] = ring(9.81);
    assert!((k - 200.).abs() < 1e-9 && (turns - 50.4).abs() < 0.1);
    assert!((train - 0.184).abs() < 1e-3);
    // The train runs at the slope of turns over k.
    let at = |k: f64| (9.81 * k + TENSION / DENSITY * k * k * k).sqrt();
    assert!((train - (at(k + 1e-3) - at(k - 1e-3)) / 2e-3).abs() < 1e-8);
}
#[test]
fn thrown_drops_fly_as_bodies_that_fall() {
    // A drop at 5 m/s, checked against its own launch and gravity.
    let [high, air] = crate::splash::leap(5., 9.81);
    let arc = arc(17);
    for [rise, far, time, coarse] in throws(128) {
        let (up, seconds) = ((2. * 9.81 * high * rise).sqrt(), air * time);
        assert!((up - 0.5 * 9.81 * seconds).abs() < 1e-9);
        let aside = high * far / seconds;
        assert!((up * up + aside * aside).sqrt() <= 5. + 1e-9);
        let t = seconds * 4. / 16.;
        assert!((high * rise * arc[4] - (up * t - 0.5 * 9.81 * t * t)).abs() < 1e-9);
        assert!((-1. ..=1.).contains(&coarse));
    }
}
#[test]
fn water_parts_with_the_waves_that_can_stand_in_it() {
    let rows = parts(17, 4., 9.81);
    assert_eq!(rows[0], [0.; 4]);
    // 1 m/s stops in 51 mm of head, and waves of 0.64 m stand in it.
    let [bend, rise, waves, _] = rows[4];
    assert!((rise - 0.051).abs() < 1e-3 && (std::f64::consts::TAU * waves - 0.64).abs() < 0.01);
    assert!((0.2..0.5).contains(&bend));
    assert!((least(9.81) - 0.231).abs() < 1e-3);
    assert!(
        rows.windows(2)
            .all(|r| r[1][0] > r[0][0] && r[1][3] >= r[0][3])
    );
}
