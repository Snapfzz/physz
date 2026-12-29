//! What a picture of the forest needs beyond its state: light, mist, rain and water as an
//! eye meets them. All of it is read from the state and acts on nothing. A host draws it
//! and computes no law again.
use super::{Forest, SIZES};
use physz_core::arrivals::shower;
use physz_core::{froth, light, sight, trees};
use serde_json::{Value, json};

/// Rain of this rate counts as a downpour that wets and stirs all it can, mm/h.
const DOWNPOUR_MM_H: f64 = 80.;
/// Share of the light on the ground that comes back up and then down again.
const GROUND: f64 = 0.1;
/// Loss of sight in a metre of clear air, and what a closed sky adds, 1/m. By eye.
const HAZE: [f64; 2] = [0.0016, 0.006];
/// Air over the crowns, m above the ground.
const OVER_M: f64 = 48.;
/// Share of the drops that a full crown stops. What drips from it is counted apart.
const STOPS: f64 = 0.6;
/// Gusts thin the rain and crowd it, against its mean.
const SHEETS: [f64; 2] = [0.35, 1.8];
/// Shares of its water at which topsoil begins to look wet and looks soaked.
const LOOKS_WET: [f64; 2] = [0.62, 0.97];
/// Refractive index of water.
const WATER: f64 = 1.333;

fn between([from, to]: [f64; 2], v: f64) -> f64 {
    let t = ((v - from) / (to - from)).clamp(0., 1.);
    t * t * (3. - 2. * t)
}

/// Size of the splash of a drop against that of one of 2 mm.
pub(super) fn crown(mm: f64) -> f64 {
    (mm / 2.).clamp(0.6, 1.8)
}
/// Rain and what the wind makes of it, for leaves near the ground.
pub(super) struct Falls {
    pub mm_h: f64,
    /// Mean wind that carries the drops, m/s along x and z.
    pub wind: [f64; 2],
    sheets: Vec<f32>,
    /// Drips on a square metre under a full crown each second, their width, mm, and speed, m/s.
    pub drips: [f64; 3],
}

impl Forest {
    pub(super) fn falls(&self) -> Option<Falls> {
        let blows = self.wind.as_ref()?.between(self.climate.as_ref()?);
        let mean = |axis: usize| {
            let all = blows.iter().skip(axis).step_by(2);
            2. * all.map(|v| f64::from(*v)).sum::<f64>() / blows.len() as f64
        };
        let [many, mm, speed] = self.drips()?;
        Some(Falls {
            mm_h: self.rain_mm_h,
            wind: [mean(0), mean(1)],
            sheets: self.sight("sheets")?,
            drips: [many * speed, mm, speed],
        })
    }
    /// Shares of the rain and of the drips that reach plants at a place.
    pub(super) fn reaches(&self, falls: &Falls, [x, z]: [f64; 2]) -> [f64; 2] {
        let part = |v: f64, cell: f64, most: usize| ((v / cell).max(0.) as usize).min(most - 1);
        let (w, dx) = (self.plan.columns, self.plan.cell_m);
        let cover = self.cover[part(z, dx, self.plan.rows) * w + part(x, dx, w)];
        let dense = self.climate.as_ref().map_or(1., |c| {
            let cell = c.room().cell_m;
            f64::from(falls.sheets[part(z, cell, c.rows) * c.w + part(x, cell, c.w)])
        });
        [dense * (1. - STOPS * cover), cover]
    }

    pub(super) fn seen(&self, name: &str) -> Option<f64> {
        let c = self.climate.as_ref()?;
        let layer = |k: usize, of: &dyn Fn(usize) -> f64| {
            let n = c.w * c.rows;
            (k * n..(k + 1) * n).map(of).sum::<f64>() / n as f64
        };
        let over = ((OVER_M / c.room().cell_m + 0.5) as usize).min(c.layers - 1);
        Some(match name {
            "warmthUnder" => layer(0, &|i| c.celsius(i)),
            "warmthOver" => layer(over, &|i| c.celsius(i)),
            "breezeEast" => layer(0, &|i| c.air.speed(&c.room(), i)[0]),
            "breezeSouth" => layer(0, &|i| c.air.speed(&c.room(), i)[1]),
            "haze" => HAZE[0] + HAZE[1] * c.cloud(),
            "pelt" => (self.rain_mm_h / DOWNPOUR_MM_H).min(1.),
            _ => return None,
        })
    }

    pub(super) fn sight(&self, name: &str) -> Option<Vec<f32>> {
        let c = self.climate.as_ref()?;
        let (n, cell) = (c.w * c.rows, c.room().cell_m);
        let takes = |i: usize| sight::mist_takes(c.air.parts[5][i] * light::AIR);
        let low = c.sun[1].max(0.1);
        let small = |all: Vec<f64>| all.into_iter().map(|v| v as f32).collect();
        Some(match name {
            "light" => {
                let [flat, sky] = c.light();
                let deep = (0..n * c.layers).map(takes).sum::<f64>() * cell / n as f64;
                let straight = light::exp(-deep / low);
                // Mist turns the beam into light from everywhere and sends some back up.
                let passes = c.passes(c.air.parts[5].iter().sum::<f64>() / n as f64);
                let beam = flat / low;
                let spread = GROUND + (passes - straight).max(0.);
                let light = [
                    beam,
                    beam * straight,
                    sky + GROUND * flat,
                    sky * passes + flat * spread,
                ];
                small([&light[..], &sight::sun_colour(c.sun[1])].concat())
            }
            "veil" => {
                let mut out = vec![0.; 2 * n * c.layers];
                for column in 0..n {
                    let mut over = 0.;
                    for i in (0..c.layers).rev().map(|k| k * n + column) {
                        let takes = takes(i);
                        out[2 * i] = takes;
                        out[2 * i + 1] = over + 0.5 * takes * cell / low;
                        over += takes * cell / low;
                    }
                }
                small(out)
            }
            "damp" => {
                let holds = self.plan.soil.porosity * self.plan.soil.top_m;
                small(
                    self.top
                        .iter()
                        .map(|v| between(LOOKS_WET, v / holds))
                        .collect(),
                )
            }
            "broken" => {
                self.wind.as_ref()?;
                let stream = self.stream();
                small(
                    (0..self.bed.len())
                        .map(|i| self.froth.breaks(&stream, i))
                        .collect(),
                )
            }
            "through" => {
                self.wind.as_ref()?;
                small(self.cover.iter().map(|v| 1. - STOPS * v).collect())
            }
            "sheets" => {
                let blows = self.wind.as_ref()?.between(c);
                let speeds = blows.as_chunks::<2>().0.iter();
                let speeds: Vec<f64> = speeds.map(|[x, z]| f64::from(x.hypot(*z))).collect();
                let mean = (speeds.iter().sum::<f64>() / n as f64).max(0.2);
                small(
                    speeds
                        .iter()
                        .map(|v| (v / mean).clamp(SHEETS[0], SHEETS[1]))
                        .collect(),
                )
            }
            "slants" => {
                let blows = self.wind.as_ref()?.between(c);
                let mean = |axis: usize| {
                    let all = blows.iter().skip(axis).step_by(2);
                    all.map(|v| f64::from(*v)).sum::<f64>() / n as f64
                };
                let drops = shower(self.rain_mm_h, SIZES)?;
                let sizes = drops[2..].as_chunks::<2>().0;
                let middle = sizes[SIZES / 2][1];
                let dripping = self.drips()?;
                let mut out = vec![mean(0) / middle, mean(1) / middle];
                for [mm, falls] in std::iter::once(&[dripping[1], dripping[2]]).chain(sizes) {
                    // Wide drops throw more up where they land.
                    out.extend([middle / falls, crown(*mm)]);
                }
                small(out)
            }
            _ => return None,
        })
    }

    /// Numbers that stay the same for the whole life of the forest.
    pub(super) fn optics(&self) -> Value {
        let [waves, turns, train, wide, widens, fades] = sight::ring(self.plan.gravity);
        json!({
            "mistForward": 0.78,
            "water": {
                "takesPerM": [0.52, 0.78, 1.15], "colour": [0.022, 0.016, 0.008],
                "soilTakesM2Kg": [20., 27., 37.], "soilColour": [0.2, 0.165, 0.115],
                "soilHalfKgM3": 0.04, "sunPath": 1.2,
                "mirrors": ((WATER - 1.) / (WATER + 1.)).powi(2), "bends": 1. - 1. / WATER,
                "wetKeeps": 0.42, "ripplesMps": [0.1, 1.5],
            },
            "ring": {
                "wavesPerM": waves, "turnsPerS": turns, "trainMps": train,
                "wideM": wide, "widensMps": widens, "fadesS": fades,
            },
            "arc": sight::arc(17),
            "throws": sight::throws(128),
            "thrownM": { "fine": 0.0014, "coarse": [0.003, 0.004], "puff": [0.05, 0.16] },
            // How a stream parts at what breaks its surface, by its speed.
            "parting": {
                "rows": sight::parts(17, 4., self.plan.gravity), "mostMps": 4.,
                "bubblesS": froth::BURST_S,
            },
            "flutter": {
                "tugged": [0.2, 5.3 * trees::slows(), 0.15, 8.9 * trees::slows()],
                "grass": [0.4, 4.7, 0.2, 9.1], "limbs": [0.35, 5.3, 0.25, 8.9],
                "crowns": [0.4, 4.1, 0.25, 7.3], "twigs": [0.5, 11., 9.3, 10.],
            },
        })
    }
}
