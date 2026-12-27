//! Sun, sky and the leaves between them. Beams and warm radiation, and the balance of
//! a leaf and of a piece of ground. Only + - * / and square roots, so every host gets
//! the same bits. Axes are x east, y up, z south.
use crate::surface::cbrt;

pub const SIGMA: f64 = 5.670_374e-8;
/// Air at the ground: kg/m³, J/(kg K), and heat to turn water into vapour, J/kg.
pub const AIR: f64 = 1.2;
pub const CP: f64 = 1005.;
pub const LATENT: f64 = 2.48e6;
/// Freezing point of water, K, and pressure of the air, Pa.
pub const ZERO_C: f64 = 273.15;
const PRESSURE: f64 = 100_000.;
/// Sunlight above the atmosphere, W/m².
const SOLAR: f64 = 1361.;
/// Leaves point every way, so a beam meets half of their area.
const FACING: f64 = 0.5;
/// Directions that stand for the whole sky: height above the horizon as a sine. The
/// first is a cone around the zenith, the second four beams around it. Each of the
/// five carries the same share of the light on flat ground.
const SKY: [f64; 2] = [0.948_683_298_050_513_8, 0.632_455_532_033_675_9];

/// 1 / n! for the series of `exp`.
const PARTS: [f64; 13] = {
    let mut parts = [1.; 13];
    let mut i = 1;
    while i < 13 {
        parts[i] = parts[i - 1] / i as f64;
        i += 1;
    }
    parts
};
/// e^x from arithmetic alone. Hosts differ in their own.
pub fn exp(x: f64) -> f64 {
    let x = x.clamp(-700., 700.);
    let k = (x * std::f64::consts::LOG2_E + 0.5).floor();
    let r = (x - k * 0.693_147_180_369_123_8) - k * 1.908_214_929_270_587_7e-10;
    let sum = PARTS.iter().rev().fold(0., |s, p| s * r + p);
    sum * f64::from_bits(((k as i64 + 1023) as u64) << 52)
}
/// Sine and cosine of an angle in turns.
pub fn wheel(turns: f64) -> [f64; 2] {
    let x = (turns - (turns + 0.5).floor()) * std::f64::consts::TAU;
    let series = |from: i32| {
        (0..14).rev().fold(1., |s, i| {
            let k = f64::from(2 * i + from);
            1. - s * x * x / ((k + 1.) * (k + 2.))
        })
    };
    [x * series(1), series(0)]
}

/// Unit vector to the sun at a solar hour. The tilt of the axis after Cooper (1969).
pub fn sun(latitude_deg: f64, day: f64, hour: f64) -> [f64; 3] {
    let [sin_lat, cos_lat] = wheel(latitude_deg / 360.);
    let [sin_tilt, cos_tilt] = wheel(23.45 / 360. * wheel((284. + day) / 365.)[0]);
    let [sin_hour, cos_hour] = wheel((hour - 12.) / 24.);
    [
        -cos_tilt * sin_hour,
        sin_lat * sin_tilt + cos_lat * cos_tilt * cos_hour,
        sin_lat * cos_tilt * cos_hour - cos_lat * sin_tilt,
    ]
}

/// Light of the sun across its beam and light of the sky on flat ground, W/m².
/// Beam: one optical depth of clean air. Sky: Liu and Jordan (1960). Clouds: Kasten
/// and Czeplak (1980), with 3.5 for their power of 3.4.
pub fn daylight(up: f64, cloud: f64) -> [f64; 2] {
    if up <= 0. {
        return [0.; 2];
    }
    // Path through the air after Rozenberg (1966).
    let clear = exp(-0.3 / (up + 0.025 * exp(-11. * up)));
    let sky = SOLAR * up * (0.271 - 0.294 * clear);
    let whole = (SOLAR * up * clear + sky) * (1. - 0.75 * cloud * cloud * cloud * cloud.sqrt());
    let beam = SOLAR * clear * (1. - cloud);
    [beam, whole - beam * up]
}
/// Warm radiation of the sky, W/m², from air at `k` that holds `damp` kg/kg of
/// vapour. Brunt (1932), clouds after Unsworth and Monteith (1975).
pub fn sky_warmth(k: f64, damp: f64, cloud: f64) -> f64 {
    let kpa = damp * PRESSURE / 622.;
    let clear = 0.52 + 0.205 * kpa.sqrt();
    (clear + 0.84 * cloud * (1. - clear)) * glow(k)
}
pub fn glow(k: f64) -> f64 {
    SIGMA * k * k * k * k
}

/// Vapour that air at `k` can hold, kg/kg, and its rise per K. Magnus formula with
/// the values of the WMO guide.
pub fn full(k: f64) -> [f64; 2] {
    let c = k - ZERO_C;
    let e = 611.2 * exp(17.62 * c / (243.12 + c));
    let q = 0.622 * e / (PRESSURE - 0.378 * e);
    [q, q * 17.62 * 243.12 / ((243.12 + c) * (243.12 + c))]
}

/// Leaves of a tree, spread evenly in an upright spheroid.
#[derive(Clone, Copy)]
pub struct Crown {
    pub at: [f64; 2],
    /// Height of its middle above the foot, half its height and its radius, m.
    pub middle: f64,
    pub half: f64,
    pub radius: f64,
    /// Area of the leaves, one side, m².
    pub leaves: f64,
}
impl Crown {
    /// Share of the leaves below a height above the foot.
    pub fn below(&self, height: f64) -> f64 {
        let u = ((height - self.middle) / self.half).clamp(-1., 1.);
        0.5 + 0.75 * (u - u * u * u / 3.)
    }
    /// Add its optical depth towards `sun` to each square cell of flat ground that it
    /// shades. The ground goes on past its edges as it began at the other side.
    pub fn shade(&self, sun: [f64; 3], w: usize, dx: f64, depth: &mut [f64]) {
        let rows = (depth.len() / w) as i64;
        let [e, u, s] = sun;
        let (r, c) = (self.radius, self.half);
        // A ray from the ground at (x, z) crosses the crown over 2 sqrt(d) / a.
        let a = (e * e + s * s) / (r * r) + u * u / (c * c);
        let dense = self.leaves / (4. / 3. * std::f64::consts::PI * r * r * c);
        let per = 2. * FACING * dense / a;
        let throws = self.middle / u;
        let [x, z] = [self.at[0] - throws * e, self.at[1] - throws * s];
        let long = c / u;
        let deep = (r * r + long * long * s * s).sqrt();
        let cells = |mid: f64, half: f64| {
            ((mid - half) / dx - 0.5).ceil() as i64..=((mid + half) / dx - 0.5).floor() as i64
        };
        for row in cells(z, deep) {
            let q = ((row as f64 + 0.5) * dx - z) / r;
            // Along the row the shade is where a quadratic in x is above zero.
            let (es, ss) = (e / r, s / r);
            // d(p) = (p·s)² - a (p² - 1), with p the way from the middle of the shade.
            let (k2, k1, k0) = (
                es * es - a,
                2. * es * q * ss,
                q * q * ss * ss - a * (q * q - 1.),
            );
            let d = k1 * k1 - 4. * k2 * k0;
            if d <= 0. {
                continue;
            }
            let root = d.sqrt();
            let (low, high) = ((-k1 + root) / (2. * k2), (-k1 - root) / (2. * k2));
            let at = row.rem_euclid(rows) as usize * w;
            for col in cells(x + 0.5 * (low + high) * r, 0.5 * (high - low) * r) {
                let p = ((col as f64 + 0.5) * dx - x) / r;
                let d = (k2 * p + k1) * p + k0;
                depth[at + col.rem_euclid(w as i64) as usize] += per * d.max(0.).sqrt();
            }
        }
    }
}

/// Share of the sky's light that reaches each cell of the ground.
pub fn open_sky(crowns: &[Crown], w: usize, dx: f64, cells: usize) -> Vec<f64> {
    let mut open = vec![0.; cells];
    let flat = (1. - SKY[1] * SKY[1]).sqrt();
    let tip = (1. - SKY[0] * SKY[0]).sqrt();
    for way in [
        [tip, SKY[0], 0.],
        [flat, SKY[1], 0.],
        [-flat, SKY[1], 0.],
        [0., SKY[1], flat],
        [0., SKY[1], -flat],
    ] {
        let mut depth = vec![0.; cells];
        crowns.iter().for_each(|c| c.shade(way, w, dx, &mut depth));
        for (open, d) in open.iter_mut().zip(depth) {
            *open += 0.2 * exp(-d);
        }
    }
    open
}

/// How far the air over a surface mixes with it, against still layers. `ri` is the
/// Richardson number: heavy air below holds mixing back, light air drives it.
pub fn mixes(ri: f64) -> f64 {
    if ri < 0. {
        (1. - 16. * ri).sqrt()
    } else {
        1. / (1. + 10. * ri)
    }
}

/// Air that touches a surface.
#[derive(Clone, Copy)]
pub struct Air {
    pub k: f64,
    pub damp: f64,
    pub speed: f64,
}
/// Watts, or kg/s of vapour, per m² that a surface gives to the air, and its warmth.
#[derive(Clone, Copy, Debug)]
pub struct Gives {
    pub heat: f64,
    pub vapour: f64,
    pub k: f64,
}

/// One balance: a store at `k` with `holds` J/(m² K) takes `gets` W/m² for `seconds`.
/// `wind` is how fast it hands heat to the air and `wets` how fast it hands vapour,
/// m/s. `binds` W/(m² K) ties it to something at `tie` K. Solved at the end of the
/// step, straight around the present warmth. What it gives adds up exactly.
pub struct Balance {
    pub k: f64,
    pub holds: f64,
    pub gets: f64,
    pub wind: f64,
    pub wets: f64,
    pub binds: f64,
    pub tie: f64,
}
impl Balance {
    pub fn solve(&self, air: Air, seconds: f64) -> Gives {
        let [q, rise] = full(self.k);
        let heat = AIR * CP * self.wind;
        let wet = AIR * self.wets;
        let now = heat * (self.k - air.k) + LATENT * wet * (q - air.damp);
        let tied = self.binds * (self.k - self.tie);
        let k = self.k
            + (self.gets - now - tied)
                / (self.holds / seconds + heat + LATENT * wet * rise + self.binds);
        Gives {
            heat: heat * (k - air.k),
            vapour: wet * (q + rise * (k - self.k) - air.damp),
            k,
        }
    }
}

/// How fast flat rough ground hands heat to air 4 m above it, m/s: the logarithmic
/// profile over 0.1 m of roughness, and what rises by itself from warm ground.
pub fn over_ground(air: Air, k: f64, gravity: f64, height: f64) -> f64 {
    let speed = air.speed.max(0.1);
    let ri = gravity / air.k * (air.k - k) * height / (speed * speed);
    let rises = (k - air.k).max(0.);
    GROUND * speed * mixes(ri.max(-1.))
        + if rises > 1e-6 {
            0.00126 * cbrt(rises)
        } else {
            0.
        }
}
/// (0.4 / ln(4 / 0.1))².
pub const GROUND: f64 = 0.0118;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn own_functions_match_the_library() {
        for i in -400..400 {
            let x = f64::from(i) * 0.173;
            assert!((exp(x) / x.exp() - 1.).abs() < 1e-13, "{x}");
            let [s, c] = wheel(x);
            let (a, b) = (x * std::f64::consts::TAU).sin_cos();
            assert!((s - a).abs() < 1e-11 && (c - b).abs() < 1e-11, "{x}");
        }
    }

    #[test]
    fn the_sun_stands_where_the_almanac_puts_it() {
        // 2026-04-30 at 47 N, 0 E. The almanac runs on clock time, 2.8 minutes off.
        for hour in [6, 9, 12, 15, 18] {
            let start = 1_777_507_200 + hour * 3600 - 168 - 30;
            let there = crate::solar::Coverage {
                source: 1,
                revision: 1,
                latitude_deg: 47.,
                longitude_deg: 0.,
                start_unix_s: start,
                end_unix_s: start + 60,
            };
            let [e, n, u] = there.sun_enu().unwrap();
            let [x, y, z] = sun(47., 120., hour as f64);
            let off = (x * e + y * u - z * n).clamp(-1., 1.).acos().to_degrees();
            println!("{hour} h: {off:.2} degrees apart");
            assert!(off < 0.6);
        }
    }

    #[test]
    fn a_crown_shades_as_many_leaves_as_it_has() {
        // Added over all of the ground, the depth is half the leaf area over the
        // height of the sun, at any height of the sun and at three cell sizes.
        let crown = Crown {
            at: [20., 30.],
            middle: 16.,
            half: 8.,
            radius: 2.6,
            leaves: 127.,
        };
        for up in [0.95, 0.5, 0.15] {
            let flat = f64::sqrt(1. - up * up);
            for dx in [1., 0.5, 0.25] {
                let w = (64. / dx) as usize;
                let mut depth = vec![0.; w * w];
                crown.shade([0.6 * flat, up, -0.8 * flat], w, dx, &mut depth);
                let sum = depth.iter().sum::<f64>() * dx * dx;
                let exact = 0.5 * crown.leaves / up;
                println!("sun {up}, cells {dx} m: {:.4}", sum / exact);
                assert!((sum / exact - 1.).abs() < 0.03 * dx + 0.002);
            }
        }
        assert!((crown.below(16.) - 0.5).abs() < 1e-12 && crown.below(24.) == 1.);
    }

    #[test]
    fn ground_swings_through_the_day_like_deep_soil() {
        // A flux A cos(wt) into a half space moves its surface by A / sqrt(l C w),
        // an eighth of a day late.
        let (l, c, w) = (1., 2.4e6, std::f64::consts::TAU / 86400.);
        let holds = f64::sqrt(l * c / (2. * w));
        for step in [600., 60.] {
            let (mut k, mut most, mut late) = (280., 0., 0.);
            let mut t = 0.;
            while t < 10. * 86400. {
                t += step;
                let gives = Balance {
                    k,
                    holds,
                    gets: 100. * (w * t).cos(),
                    wind: 0.,
                    wets: 0.,
                    binds: w * holds,
                    tie: 280.,
                }
                .solve(
                    Air {
                        k,
                        damp: 0.,
                        speed: 0.,
                    },
                    step,
                );
                k = gives.k;
                if t > 9. * 86400. && k - 280. > most {
                    (most, late) = (k - 280., t - 9. * 86400.);
                }
            }
            let exact = 100. / f64::sqrt(l * c * w);
            println!(
                "step {step} s: {most:.3} K of {exact:.3}, {:.2} h late",
                late / 3600.
            );
            assert!((most / exact - 1.).abs() < 0.03 && (late / 10800. - 1.).abs() < 0.06);
        }
    }

    #[test]
    fn light_and_vapour_have_plain_values() {
        let [beam, sky] = daylight(0.8, 0.);
        assert!(
            (850. ..1000.).contains(&beam) && (40. ..130.).contains(&sky),
            "{beam} {sky}"
        );
        assert!(daylight(0.8, 1.)[0] == 0. && daylight(-0.1, 0.) == [0.; 2]);
        // 20 degrees: 2339 Pa in the tables of the WMO and ASHRAE.
        let [q, rise] = full(293.15);
        assert!((q / 0.01468 - 1.).abs() < 0.005, "{q}");
        let slope = (full(293.25)[0] - full(293.05)[0]) / 0.2;
        assert!((rise / slope - 1.).abs() < 0.03);
        assert!((230. ..300.).contains(&sky_warmth(283.15, 0.006, 0.)));
    }
}
