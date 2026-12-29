//! Leaves of the plants near an eye, and the drops that strike them. They read the rain,
//! the wind and the crowns of a forest and change nothing in it, so they are not in a save.
//! The law of one leaf is in the core. A drop strikes the first leaf in its way, so upper
//! leaves shelter those under them, and what drips from their tips falls on these.
use super::Forest;
use super::sight::{Falls, crown};
use physz_core::arrivals::{landings, lands, thins};
use physz_core::field::uniform;
use physz_core::leaf::{Blade, Leaf, keeps};
use std::collections::HashMap;
use std::f64::consts::PI;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

/// Leaves that move at once, each by its own drops, and how far their plants may be, m.
/// Those beyond all move as one plant of their kind.
const MOST: usize = 1700;
const FAR_M: f64 = 9.;
/// Every drop is shown on plants this near, m, and farther off fewer, as each covers less.
const SHOWN_M: f64 = 2.5;
/// One step, s.
const STEP_S: f64 = 1. / 60.;
/// Most time that one call passes, s. A page that slept does not catch up.
const LONGEST_S: f64 = 0.25;
/// Drops are known this long before they land, and stay as long after for a picture, s.
const AHEAD_S: f64 = 0.1;
const AFTER_S: f64 = 0.17;
/// Side of the cells that find the first leaf in the way of a drop, m.
const CELL_M: f64 = 0.015;
/// The cells are found anew when the wind has turned the rain by so much, as a slope.
const TURNS: f64 = 0.1;
/// Speed of a drop of middle width, 2 mm, that gives the rain its slope, m/s.
const MIDDLE_MPS: f64 = 6.5;
/// A blade longer than this, m, is a frond, and leaflets fill this share of its outline.
/// Choices.
const FROND: [f64; 2] = [0.25, 0.5];
/// Numbers of a blade: its kind of plant, then foot, tip and side, m.
const BLADE: usize = 10;
/// Numbers of a plant: its kind, three columns that turn and scale it, and its place, m.
const PLANT: usize = 13;
/// Numbers of a drop: its plant, where it lands from there, m, the time until then, s,
/// its width, mm, its speed then, m/s, the size of its splash, and how fast it still
/// speeds up, m/s², which rain does not.
const DROP: usize = 9;

type Way = [f64; 3];
struct Plant {
    kind: usize,
    turn: [Way; 3],
    at: Way,
}
impl Plant {
    fn out(&self, v: Way) -> Way {
        let t = &self.turn;
        [0, 1, 2].map(|k| t[0][k] * v[0] + t[1][k] * v[1] + t[2][k] * v[2])
    }
}
/// Mass of a drop of water, kg.
fn kg(mm: f64) -> f64 {
    PI / 6. * mm * mm * mm * 1e-6
}
struct Fall {
    /// Which leaf and where on it, or where on the ground.
    to: Result<(usize, [f64; 2]), Way>,
    left: f64,
    mm: f64,
    speed: Way,
    pull: f64,
}
/// A plant that moves.
struct Stand {
    /// Which, or none that anyone sees.
    plant: usize,
    feet: Vec<Way>,
    blades: Vec<Blade>,
    leaves: Vec<Leaf>,
    /// Of each cell that rain meets: the leaf and where on it.
    open: Vec<(usize, [f64; 2])>,
    /// Under the tip of each leaf: the next leaf and where on it.
    under: Vec<Option<(usize, [f64; 2])>>,
    /// Slope of the rain that these cells are for.
    slope: [f64; 2],
    /// Drops until the next one, in drops.
    due: f64,
    /// Share of its drops that a picture gets.
    shown: f64,
    falls: Vec<Fall>,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Leaves {
    /// Foot, tip and side of every blade of each kind of plant, m.
    kinds: Vec<Vec<[Way; 3]>>,
    plants: Vec<Plant>,
    /// First one stand of each kind for all that are far, then those near the eye.
    stands: Vec<Stand>,
    /// Draws of chance so far.
    drawn: u64,
    owed: f64,
    /// Tick of the forest that the rain is from.
    heard: Option<(u64, Falls)>,
}

impl Leaves {
    fn chance(&mut self) -> u64 {
        self.drawn = self.drawn.wrapping_add(0x9e37_79b9_7f4a_7c15);
        self.drawn
    }
    /// A plant as it grew, with the water that leaves of its kind hold now.
    fn stand(&mut self, plant: usize, g: f64) -> Stand {
        let p = &self.plants[plant];
        let (mut feet, mut blades) = (Vec::new(), Vec::new());
        for &[foot, tip, side] in &self.kinds[p.kind] {
            let [foot, tip, side] = [foot, tip, side].map(|v| p.out(v));
            let size = |v: Way| (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
            // `new` measured every plant, so a blade that fails here cannot come up.
            let full = if size(tip) > FROND[0] { FROND[1] } else { 1. };
            let area = 0.5 * PI * size(tip) * size(side) * full;
            if let Some(b) = Blade::new(tip, side, area) {
                feet.push(foot);
                blades.push(b.over(foot[1]));
            }
        }
        let wet = self.stands.get(p.kind);
        let leaves = (blades.iter().enumerate())
            .map(|(i, b)| b.rest(wet.map_or(0., |s| s.leaves[i].film), g))
            .collect();
        let due = -uniform(self.chance()).ln();
        Stand {
            plant,
            feet,
            blades,
            leaves,
            open: Vec::new(),
            under: Vec::new(),
            slope: [f64::MAX; 2],
            due,
            shown: 0.,
            falls: Vec::new(),
        }
    }
    fn step(&mut self, forest: &Forest) {
        let Some((tick, falls)) = self.heard.take() else {
            return;
        };
        let g = forest.plan.gravity;
        let rain = landings(falls.mm_h, 1.).unwrap_or(0.);
        let (kept, slope) = (keeps(falls.mm_h), thins(falls.mm_h));
        let (drip, drip_mm) = (kg(falls.drips[1]), falls.drips[1]);
        let mut drawn = self.drawn;
        let mut chance = || {
            drawn = drawn.wrapping_add(0x9e37_79b9_7f4a_7c15);
            drawn
        };
        for s in &mut self.stands {
            let p = &self.plants[s.plant];
            let [share, drips] = forest.reaches(&falls, [p.at[0], p.at[2]]);
            let (rain, drips) = (rain * share, falls.drips[0] * drips);
            let whole = (rain + drips) * CELL_M * CELL_M * s.open.len() as f64;
            s.due -= whole * STEP_S;
            while s.due <= 0. {
                s.due -= uniform(chance()).ln();
                let [mm, speed] = if uniform(chance()) * (rain + drips) < rain {
                    lands(slope, chance())
                } else {
                    [falls.drips[1], falls.drips[2]]
                };
                let cell = (uniform(chance()) * s.open.len() as f64) as usize;
                let (leaf, at) = s.open[cell.min(s.open.len() - 1)];
                let speed = [falls.wind[0], -speed, falls.wind[1]];
                // One that nobody sees may as well land now.
                if uniform(chance()) >= s.shown {
                    s.blades[leaf].strike(&mut s.leaves[leaf], kg(mm), speed, at);
                    continue;
                }
                s.falls.push(Fall {
                    to: Ok((leaf, at)),
                    left: AHEAD_S,
                    mm,
                    speed,
                    pull: 0.,
                });
            }
            for f in &mut s.falls {
                let flies = f.left > 0.;
                f.left -= STEP_S;
                if let (true, true, Ok((leaf, at))) = (flies, f.left <= 0., f.to) {
                    s.blades[leaf].strike(&mut s.leaves[leaf], kg(f.mm), f.speed, at);
                }
            }
            s.falls.retain(|f| f.left > -AFTER_S);
            for i in 0..s.blades.len() {
                let drips = s.blades[i].swing(&mut s.leaves[i], kept, drip, g, STEP_S);
                for _ in 0..drips {
                    let from = s.on(i, [s.blades[i].size[0], 0.]);
                    let to = s.under.get(i).copied().flatten();
                    let low = to.map_or(0., |(leaf, at)| s.on(leaf, at)[1]);
                    // Air hardly slows so short a fall.
                    let left = (2. * (from[1] - low).max(0.) / g).sqrt();
                    let speed = [0., -g * left, 0.];
                    if uniform(chance()) < s.shown {
                        s.falls.push(Fall {
                            to: to.ok_or([from[0], 0., from[2]]),
                            left,
                            mm: drip_mm,
                            speed,
                            pull: g,
                        });
                    } else if let Some((leaf, at)) = to {
                        s.blades[leaf].strike(&mut s.leaves[leaf], drip, speed, at);
                    }
                }
            }
        }
        self.drawn = drawn;
        self.heard = Some((tick, falls));
    }
}
impl Stand {
    /// A place on a leaf as it is bent now, m from the foot of the plant.
    fn on(&self, leaf: usize, at: [f64; 2]) -> Way {
        let p = self.blades[leaf].point(&self.leaves[leaf], at[0], at[1]);
        [0, 1, 2].map(|k| p[k] + self.feet[leaf][k])
    }
    /// Find the first leaf over each cell of the ground, seen along the rain, and the next
    /// one under each tip.
    fn find(&mut self, slope: [f64; 2]) {
        self.slope = slope;
        let square = |v: f64| (v / CELL_M).floor() as i32;
        let mut tips: HashMap<[i32; 2], Vec<(usize, f64)>> = HashMap::new();
        for (i, b) in self.blades.iter().enumerate() {
            let [x, y, z] = self.on(i, [b.size[0], 0.]);
            (tips.entry([square(x), square(z)]).or_default()).push((i, y - CELL_M));
        }
        let mut next = vec![f64::MIN; self.blades.len()];
        self.under = vec![None; self.blades.len()];
        let mut points = Vec::new();
        let (mut low, mut high) = ([f64::MAX; 2], [f64::MIN; 2]);
        for (i, (b, l)) in self.blades.iter().zip(&self.leaves).enumerate() {
            let [long, wide] = b.size;
            // Points closer than the cells, so none under a leaf stays empty.
            let [n, m] = [long, wide].map(|v| (v / (0.6 * CELL_M)) as usize + 1);
            for (r, c) in (0..n * m).map(|k| (k / m, k % m)) {
                let u = 2. * (r as f64 + 0.5) / n as f64 - 1.;
                let v = 2. * (c as f64 + 0.5) / m as f64 - 1.;
                if u * u + v * v > 1. {
                    continue;
                }
                let at = [0.5 * long * (1. + u), 0.5 * wide * v];
                let p = b.point(l, at[0], at[1]);
                let [x, y, z] = [0, 1, 2].map(|k| p[k] + self.feet[i][k]);
                for &(tip, over) in tips.get(&[square(x), square(z)]).into_iter().flatten() {
                    if tip != i && y < over && y > next[tip] {
                        (next[tip], self.under[tip]) = (y, Some((i, at)));
                    }
                }
                let foot = [x + slope[0] * y, z + slope[1] * y];
                for k in 0..2 {
                    low[k] = low[k].min(foot[k]);
                    high[k] = high[k].max(foot[k]);
                }
                points.push((foot, y, (i, at)));
            }
        }
        self.open.clear();
        if points.is_empty() {
            return;
        }
        let cell = |v: f64, k: usize| ((v - low[k]) / CELL_M) as usize;
        let [w, h] = [0, 1].map(|k| cell(high[k], k) + 1);
        let mut top = vec![(f64::MIN, usize::MAX); w * h];
        for (j, (foot, y, _)) in points.iter().enumerate() {
            let to = &mut top[cell(foot[1], 1) * w + cell(foot[0], 0)];
            if *y > to.0 {
                *to = (*y, j);
            }
        }
        let hit = top.iter().filter(|t| t.1 != usize::MAX);
        self.open.extend(hit.map(|t| points[t.1].2));
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Leaves {
    /// `blades` holds the leaves of each kind of plant, sorted by kind, `plants` where each
    /// plant stands. See `BLADE` and `PLANT` for their numbers.
    pub fn grow(blades: &[f64], plants: &[f64], seed: u32) -> Result<Leaves, String> {
        let wrong = |what: &str| format!("InvalidValue at {what}");
        let way = |v: &[f64]| [v[0], v[1], v[2]];
        let (rows, rest) = blades.as_chunks::<BLADE>();
        let mut kinds: Vec<Vec<[Way; 3]>> = Vec::new();
        for r in rows {
            if r[0] == kinds.len() as f64 {
                kinds.push(Vec::new());
            }
            if r[0] + 1. != kinds.len() as f64 {
                return Err(wrong("blades"));
            }
            let last = kinds.len() - 1;
            kinds[last].push([way(&r[1..]), way(&r[4..]), way(&r[7..])]);
        }
        let (stand, more) = plants.as_chunks::<PLANT>();
        let plants: Vec<Plant> = (stand.iter())
            .map(|r| Plant {
                kind: if r[0] >= 0. && r[0].fract() == 0. {
                    r[0] as usize
                } else {
                    usize::MAX
                },
                turn: [way(&r[1..]), way(&r[4..]), way(&r[7..])],
                at: way(&r[10..]),
            })
            .collect();
        let fits = |p: &Plant| {
            p.at.iter().all(|v| v.is_finite())
                && kinds.get(p.kind).is_some_and(|k| {
                    k.iter()
                        .all(|&[_, tip, side]| Blade::new(p.out(tip), p.out(side), 1.).is_some())
                })
        };
        if !rest.is_empty() || rows.iter().flatten().any(|v| !v.is_finite()) {
            return Err(wrong("blades"));
        }
        if !more.is_empty() || plants.len() > 100_000 || !plants.iter().all(fits) {
            return Err(wrong("plants"));
        }
        let mut made = Leaves {
            kinds,
            plants,
            stands: Vec::new(),
            drawn: u64::from(seed) << 32,
            owed: 0.,
            heard: None,
        };
        for kind in 0..made.kinds.len() {
            let first = (made.plants.iter().position(|p| p.kind == kind)).ok_or(wrong("plants"))?;
            let stand = made.stand(first, 0.);
            made.stands.push(stand);
        }
        Ok(made)
    }
    /// Move the plants near this place, m. Returns whether others move than before.
    pub fn near(&mut self, forest: &Forest, x: f64, y: f64, z: f64) -> bool {
        let far = |p: &Plant| {
            let [a, b, c] = [p.at[0] - x, p.at[1] - y, p.at[2] - z];
            a * a + b * b + c * c
        };
        let mut order: Vec<(f64, usize)> = (self.plants.iter().enumerate())
            .map(|(i, p)| (far(p), i))
            .filter(|(d, _)| *d < FAR_M * FAR_M)
            .collect();
        order.sort_by(|a, b| a.0.total_cmp(&b.0));
        let mut leaves = 0;
        order.retain(|(_, i)| {
            leaves += self.kinds[self.plants[*i].kind].len();
            leaves <= MOST
        });
        let first = self.kinds.len();
        let before = self.stands.len();
        let mut at = 0;
        self.stands.retain(|s| {
            at += 1;
            at <= first || order.iter().any(|(_, i)| *i == s.plant)
        });
        let mut new = self.stands.len() != before;
        for (d, i) in order {
            if self.stands[first..].iter().all(|s| s.plant != i) {
                let stand = self.stand(i, forest.plan.gravity);
                self.stands.push(stand);
                new = true;
            }
            for s in &mut self.stands[first..] {
                if s.plant == i {
                    s.shown = (SHOWN_M * SHOWN_M / d.max(1e-6)).min(1.);
                }
            }
        }
        new
    }
    /// Let the rain of the forest strike them for `seconds`.
    pub fn pass(&mut self, forest: &Forest, seconds: f64) {
        if self.heard.as_ref().is_none_or(|h| h.0 != forest.tick) {
            self.heard = forest.falls().map(|f| (forest.tick, f));
            if let Some((_, f)) = &self.heard {
                // The slope of a drop of middle width.
                let slope = f.wind.map(|v| v / MIDDLE_MPS);
                let turned = |s: &&mut Stand| (0..2).any(|k| (s.slope[k] - slope[k]).abs() > TURNS);
                // New ones at once, the others one in a tick.
                let mut one = false;
                for s in self.stands.iter_mut().filter(turned) {
                    let new = s.slope[0] == f64::MAX;
                    if new || !one {
                        s.find(slope);
                    }
                    one |= !new;
                }
            }
        }
        self.owed += if seconds > 0. {
            seconds.min(LONGEST_S)
        } else {
            0.
        };
        while self.owed >= STEP_S {
            self.owed -= STEP_S;
            self.step(forest);
        }
    }
    /// The plants of `bends`, in their order. The first ones, one for each kind, are for
    /// all plants of that kind that come no more.
    pub fn rows(&self) -> Vec<u32> {
        self.stands.iter().map(|s| s.plant as u32).collect()
    }
    /// Leaves in `bends` at most.
    pub fn most(&self) -> u32 {
        (self.kinds.iter().map(Vec::len).sum::<usize>() + MOST) as u32
    }
    /// Bend and twist of each leaf now, rad, plant after plant.
    pub fn bends(&self) -> Vec<f32> {
        let all = self.stands.iter().flat_map(|s| &s.leaves);
        all.flat_map(|l| [l.bend + self.owed * l.bends, l.twist + self.owed * l.twists])
            .map(|v| v as f32)
            .collect()
    }
    /// Drops that are about to land on a leaf or just did. See `DROP`.
    pub fn drops(&self) -> Vec<f32> {
        let mut out = Vec::new();
        for s in &self.stands[self.kinds.len()..] {
            out.reserve(DROP * s.falls.len());
            for f in &s.falls {
                let [x, y, z] = f.to.map_or_else(|v| v, |(leaf, at)| s.on(leaf, at));
                let row = [
                    s.plant as f64,
                    x,
                    y,
                    z,
                    f.left - self.owed,
                    f.mm,
                    -f.speed[1],
                    crown(f.mm),
                    f.pull,
                ];
                out.extend(row.map(|v| v as f32));
            }
        }
        out
    }
}
