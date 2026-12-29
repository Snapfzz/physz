//! Sun, air, leaves and warm ground of a forest. The air takes its turn every two seconds,
//! the ground once a minute row by row, and the light is looked at anew each minute.
//! What one side gives for the minute to come waits here until the other has taken it.
#[cfg(feature = "instruments")]
use super::TURN;
use super::TURN_S;
use physz_core::air::{Above, Air, Room};
use physz_core::ground::{Column, Soil};
use physz_core::light::{
    self, AIR, Balance, CP, Crown, LATENT, ZERO_C, exp, glow, open_sky, over_ground,
};
use physz_core::surface::cbrt;
use physz_core::trees::Tree;

/// Seconds that the air takes in one go, and that in ticks.
const BREATH_S: f64 = 2.;
pub const BREATH: u64 = 20;
/// Light that leaves, ground and water throw back.
const PALE: [f64; 3] = [0.12, 0.15, 0.06];
/// Conductivity of the ground, W/(m K), its warmth per m³ and K, and the depth of
/// ground below that the day still warms, m.
const CONDUCTS: f64 = 0.8;
const HOLDS: f64 = 2.4e6;
const DEEP_M: f64 = 0.5;
/// Warmth of leaves with their twigs, J/K per m² of one side.
const LEAF_J: f64 = 2000.;
/// Air at a leaf in a wind of 1 m/s takes heat from both sides this fast, m/s.
const LEAF_MPS: f64 = 0.045;
/// Leaves see up and down through others with this share of their area.
const SEES: f64 = 0.7;
/// Sun lower than this comes as light of the sky, as its shadows leave the forest.
const LOW: f64 = 0.1;
/// Water deeper than this is the river and keeps its own warmth, m.
const RIVER_M: f64 = 0.05;
/// Seconds in which clouds follow.
const CLOUDS_S: f64 = 180.;
/// Share of warm radiation that a kg/m² of mist lets pass is exp(-SOAKS), and how much
/// of it stands against sunlight.
const SOAKS: f64 = 130.;
const VEILS: f64 = 20.;
/// Numbers that are not in a row.
pub const SINGLES: usize = 4;

/// What the description says of the sky and of what lives under it.
pub struct Setting {
    pub latitude: f64,
    pub day: f64,
    pub hour: f64,
    pub cell_m: f64,
    pub top_m: f64,
    /// Second, warmth in C and share of the vapour that air can hold at the lid, wind
    /// along x and z, cloud.
    pub sky: Vec<[f64; 6]>,
    pub river_c: f64,
    pub ground_c: f64,
    /// Leaf area over the ground under a crown.
    pub leaves: f64,
    /// Resistance of the litter to vapour, s/m, and most that a leaf lets through, m/s.
    pub litter: f64,
    pub stomata: f64,
    /// Water in a m³ of topsoil that roots cannot take.
    pub wilting: f64,
    /// The air and the warmth to begin with, as `morning` wrote them. Without it the air
    /// begins like that above the lid.
    pub morning: Option<Vec<u16>>,
}

pub struct Climate {
    set: Setting,
    pub air: Air,
    /// Cells of ground along the side of a cell of air.
    pub per: usize,
    pub w: usize,
    pub rows: usize,
    pub layers: usize,
    /// Columns of ground, and the side of their cells.
    wide: usize,
    dx: f64,
    gravity: f64,
    /// Height of the ground at the beginning, by column of air, without the fall of the
    /// valley. So that fall drives no wind.
    land: Vec<f64>,
    leaves: Vec<f64>,
    /// State: warmth of leaves and of the ground and what lies below it, K.
    leaf: Vec<f64>,
    pub warm: Vec<f64>,
    deep: Vec<f64>,
    /// State per strip, the part of a row of ground under one column of air. Warm
    /// radiation and mist that came down and water that roots owe since its last turn,
    /// J/m², kg/m² and kg. Heat, vapour and glow it gives until the next, per m² and s.
    strips: [Vec<f64>; 6],
    /// Share of its leaves' thirst that the soil of a column can meet.
    moist: Vec<f64>,
    cloud: f64,
    /// Wind that somebody set: whether, and along x and z.
    blown: [f64; 3],
    /// From the trees, the hour and the land alone.
    pub sun: [f64; 3],
    /// Minute at which the light was looked at.
    pub minute: u64,
    /// Share of the beam and of the light of the sky at each cell of the ground.
    pub beam: Vec<f64>,
    pub open: Vec<f64>,
    /// Light that each cell of leaves takes per W/m² of beam and sky on flat ground, m².
    takes: [Vec<f64>; 2],
    /// Ground under crowns in each column, m².
    pub covered: Vec<f64>,
    crowns: Vec<Crown>,
    feet: Vec<usize>,
    /// J that came in over the edge, and m³ of water that left through the lid.
    #[cfg(feature = "instruments")]
    pub came: f64,
    #[cfg(feature = "instruments")]
    pub rose: f64,
    /// J/m² of light and warm radiation that ground under crowns kept and that the whole
    /// forest kept, and m³ of water that left the ground and the river as vapour. Not part
    /// of a save.
    #[cfg(feature = "instruments")]
    pub kept: [f64; 3],
    #[cfg(feature = "instruments")]
    roofed: Vec<bool>,
}

/// The ground as the climate finds it.
pub struct Land<'a> {
    pub wide: usize,
    pub dx: f64,
    pub height: &'a [f64],
    pub gravity: f64,
    pub fall: f64,
}

impl Climate {
    pub fn begin(set: Setting, land: &Land) -> Self {
        let per = (set.cell_m / land.dx) as usize;
        let (w, rows) = (land.wide / per, land.height.len() / land.wide / per);
        let layers = (set.top_m / set.cell_m) as usize;
        let n = w * rows;
        let mut mean = vec![0.; n];
        for (i, h) in land.height.iter().enumerate() {
            mean[i / land.wide / per * w + i % land.wide / per] +=
                (h + land.fall * (i / land.wide) as f64 * land.dx) / (per * per) as f64;
        }
        let ground = set.ground_c + ZERO_C;
        let mut new = Self {
            air: Air::new(w, rows, layers),
            per,
            w,
            rows,
            layers,
            wide: land.wide,
            dx: land.dx,
            gravity: land.gravity,
            land: mean,
            leaves: vec![0.; n * layers],
            leaf: vec![0.; n * layers],
            warm: vec![ground; land.height.len()],
            deep: vec![ground; land.height.len()],
            strips: std::array::from_fn(|_| vec![0.; n * per]),
            moist: vec![1.; n],
            cloud: set.sky[0][5],
            blown: [0.; 3],
            sun: [0., -1., 0.],
            minute: 0,
            beam: vec![0.; land.height.len()],
            open: vec![1.; land.height.len()],
            takes: [vec![0.; n * layers], vec![0.; n * layers]],
            covered: vec![0.; n],
            crowns: Vec::new(),
            feet: Vec::new(),
            #[cfg(feature = "instruments")]
            came: 0.,
            #[cfg(feature = "instruments")]
            rose: 0.,
            #[cfg(feature = "instruments")]
            kept: [0.; 3],
            #[cfg(feature = "instruments")]
            roofed: Vec::new(),
            set,
        };
        let above = new.above(0.);
        for i in 0..n * layers {
            new.leaf[i] = above.heat - new.room().lapse() * new.room().height(i);
        }
        let [u, v, _, heat, damp, _] = &mut new.air.parts;
        // The forest slows the wind that it begins with.
        u.fill(0.3 * above.wind[0]);
        v.fill(0.3 * above.wind[1]);
        heat.fill(above.heat);
        damp.fill(above.damp);
        if let Some(words) = new.set.morning.take() {
            let mut left = &words[..];
            let mut next = |[low, high]: [f64; 2], to: &mut [f64]| {
                let (here, rest) = left.split_at(to.len());
                for (to, &word) in to.iter_mut().zip(here) {
                    *to = low + (high - low) * f64::from(word) / 65535.;
                }
                left = rest;
            };
            let air = new.air.parts.iter_mut().chain([&mut new.leaf]);
            air.zip(SPANS).for_each(|(to, span)| next(span, to));
            let mut column = vec![0.; n];
            for ground in [&mut new.warm, &mut new.deep] {
                next(SPANS[6], &mut column);
                for (i, k) in ground.iter_mut().enumerate() {
                    *k = column[i / land.wide / per * w + i % land.wide / per];
                }
            }
        }
        new
    }
    /// Words in a morning for this many cells of air in a layer.
    pub fn words(cells: usize, layers: usize) -> usize {
        cells * (7 * layers + 2)
    }
    /// Air and warmth of this moment for a description, the ground as a mean per column.
    pub fn morning(&self) -> String {
        let n = self.w * self.rows;
        let mean = |ground: &[f64]| {
            let mut column = vec![0.; n];
            for (i, k) in ground.iter().enumerate() {
                column[i / self.wide / self.per * self.w + i % self.wide / self.per] +=
                    k / (self.per * self.per) as f64;
            }
            column
        };
        let (warm, deep) = (mean(&self.warm), mean(&self.deep));
        let rows = self.air.parts.iter().chain([&self.leaf, &warm, &deep]);
        let spans = SPANS.into_iter().chain([SPANS[6]; 2]);
        let bytes: Vec<u8> = rows
            .zip(spans)
            .flat_map(|(row, [low, high])| {
                row.iter().flat_map(move |v| {
                    let part = ((v - low) / (high - low)).clamp(0., 1.);
                    ((part * 65535.).round() as u16).to_le_bytes()
                })
            })
            .collect();
        let digit = |v: u32| char::from(DIGITS[(v & 63) as usize]);
        bytes
            .chunks(3)
            .flat_map(|c| {
                let v = c.iter().fold(0, |v, b| v << 8 | u32::from(*b)) << (8 * (3 - c.len()));
                let all = [18, 12, 6, 0].map(|s| digit(v >> s));
                all.into_iter().take(c.len() + 1)
            })
            .collect()
    }

    pub fn room(&self) -> Room<'_> {
        Room {
            columns: self.w,
            rows: self.rows,
            cell_m: self.set.cell_m,
            gravity: self.gravity,
            land_m: &self.land,
            leaves: &self.leaves,
        }
    }
    /// The air over the lid at a second.
    fn above(&self, second: f64) -> Above {
        let sky = &self.set.sky;
        let next = sky.partition_point(|r| r[0] <= second);
        let (a, b) = (sky[next - 1], sky[next.min(sky.len() - 1)]);
        let t = if b[0] > a[0] {
            (second - a[0]) / (b[0] - a[0])
        } else {
            0.
        };
        let at = |k: usize| a[k] + (b[k] - a[k]) * t;
        let k = at(1) + ZERO_C;
        let mean = self.land.iter().sum::<f64>() / self.land.len() as f64;
        Above {
            wind: if self.blown[0] != 0. {
                [self.blown[1], self.blown[2]]
            } else {
                [at(3), at(4)]
            },
            heat: k + self.gravity / CP * (mean + self.set.top_m),
            damp: at(2) * light::full(k)[0],
        }
    }
    fn cloud_at(&self, second: f64) -> f64 {
        let sky = &self.set.sky;
        sky[sky.partition_point(|r| r[0] <= second) - 1][5]
    }
    pub fn blow(&mut self, x: f64, z: f64) {
        self.blown = [1., x, z];
    }

    /// Take stock of the trees that stand. The light follows from them.
    pub fn grow(&mut self, trees: &[Tree], cover: &[f64]) {
        let n = self.w * self.rows;
        #[cfg(feature = "instruments")]
        let before = self.in_leaves();
        self.leaves.fill(0.);
        (self.crowns, self.feet) = trees
            .iter()
            .filter(|t| t.holds)
            .map(|t| {
                let crown = Crown {
                    at: t.at,
                    middle: 0.65 * t.height,
                    half: 0.35 * t.height,
                    radius: t.crown,
                    leaves: self.set.leaves * std::f64::consts::PI * t.crown * t.crown,
                };
                let cell = |v: f64, most: usize| ((v / self.set.cell_m) as usize).min(most - 1);
                (
                    crown,
                    cell(t.at[1], self.rows) * self.w + cell(t.at[0], self.w),
                )
            })
            .unzip();
        let cell = self.set.cell_m;
        for (crown, foot) in self.crowns.iter().zip(&self.feet) {
            for k in 0..self.layers {
                let part = crown.below((k + 1) as f64 * cell) - crown.below(k as f64 * cell);
                self.leaves[k * n + foot] += part * crown.leaves / (cell * cell * cell);
            }
        }
        #[cfg(feature = "instruments")]
        {
            self.roofed = cover.iter().map(|c| *c > 0.5).collect();
        }
        self.covered.fill(0.);
        for (i, c) in cover.iter().enumerate() {
            self.covered[i / self.wide / self.per * self.w + i % self.wide / self.per] +=
                c * self.dx * self.dx;
        }
        self.open = open_sky(&self.crowns, self.wide, self.dx, self.open.len());
        let taken = self.open.iter().map(|o| 1. - o).sum::<f64>() * self.dx * self.dx;
        self.takes[1] = self.share([0., 1. / SEES, 0.], taken);
        self.look(self.minute);
        #[cfg(feature = "instruments")]
        {
            self.came += self.in_leaves() - before;
        }
    }

    /// Spread `taken` m² of light over the leaves in the order in which rays along `way`
    /// meet them. `way` has height 1 over its shifts, times the length of its path.
    fn share(&self, [e, long, s]: [f64; 3], taken: f64) -> Vec<f64> {
        let n = self.w * self.rows;
        let mut takes = vec![0.; self.leaves.len()];
        let mut sum = 0.;
        for i in 0..n {
            let mut left = 1.;
            for k in (0..self.layers).rev() {
                let shift = |v: f64, at: usize, most: usize| {
                    let by = (v * (k as f64 + 0.5) + 0.5).floor() as i64;
                    (at as i64 + by).rem_euclid(most as i64) as usize
                };
                let j =
                    k * n + shift(s, i / self.w, self.rows) * self.w + shift(e, i % self.w, self.w);
                if self.leaves[j] > 0. {
                    let through = exp(-0.5 * self.leaves[j] * self.set.cell_m * long);
                    takes[j] += left * (1. - through);
                    sum += left * (1. - through);
                    left *= through;
                }
            }
        }
        if sum > 0. {
            takes.iter_mut().for_each(|t| *t *= taken / sum);
        }
        takes
    }

    /// Find the sun of the minute, and what the crowns and the hills leave of it.
    pub fn look(&mut self, minute: u64) {
        self.minute = minute;
        let hour = self.set.hour + minute as f64 * TURN_S / 3600.;
        self.sun = light::sun(self.set.latitude, self.set.day + (hour / 24.).floor(), hour);
        let [e, up, s] = self.sun;
        self.beam.fill(0.);
        if up < LOW {
            return;
        }
        for crown in &self.crowns {
            crown.shade(self.sun, self.wide, self.dx, &mut self.beam);
        }
        // Hills throw shadows as columns as wide as a cell of air.
        let cell = self.set.cell_m;
        let flat = (e * e + s * s).sqrt().max(1e-9);
        let lit: Vec<bool> = (0..self.land.len())
            .map(|i| {
                (1..self.w.max(self.rows)).all(|k| {
                    let out = k as f64 / flat;
                    let at = |v: f64, from: usize| (from as f64 + v * out + 0.5).floor() as i64;
                    let (x, z) = (at(e, i % self.w), at(s, i / self.w));
                    let (w, rows) = (self.w as i64, self.rows as i64);
                    let there = self.land[(z.rem_euclid(rows) * w + x.rem_euclid(w)) as usize];
                    there - self.land[i] < out * cell * up
                })
            })
            .collect();
        let mut taken = 0.;
        for (i, b) in self.beam.iter_mut().enumerate() {
            let column = i / self.wide / self.per * self.w + i % self.wide / self.per;
            if lit[column] {
                *b = exp(-*b);
                taken += (1. - *b) * self.dx * self.dx;
            } else {
                *b = 0.;
            }
        }
        self.takes[0] = self.share([e / up, 1. / up, s / up], taken);
    }

    /// Beam and light of the sky on open flat ground, W/m².
    pub fn light(&self) -> [f64; 2] {
        let up = self.sun[1];
        let [beam, sky] = light::daylight(up, self.cloud);
        if up < LOW {
            [0., sky + beam * up.max(0.)]
        } else {
            [beam * up, sky]
        }
    }
    /// Share of sunlight that the mist over a column lets through.
    fn veil(&self, column: usize) -> f64 {
        let mist = (column..self.leaves.len())
            .step_by(self.land.len())
            .map(|i| self.air.parts[5][i])
            .sum::<f64>();
        self.passes(mist)
    }
    /// Share of sunlight that the mist of a column lets through. `mist` is
    /// the sum of its cells, kg per kg of air.
    pub fn passes(&self, mist: f64) -> f64 {
        1. / (1. + VEILS * mist * AIR * self.set.cell_m)
    }
    fn holds() -> f64 {
        (CONDUCTS * HOLDS * 86400. / (2. * std::f64::consts::TAU)).sqrt()
    }

    /// A row of ground takes its minute. `soil` holds its columns of water, `slope` how
    /// each cell leans along x and z.
    pub fn ground(
        &mut self,
        r: usize,
        soil: &Soil,
        water: &mut [Column],
        slope: impl Fn(usize) -> [f64; 2],
    ) {
        let (holds, cell) = (Self::holds(), self.set.cell_m);
        let binds = std::f64::consts::TAU / 86400. * holds;
        let [beam, sky] = self.light();
        let [e, up, s] = self.sun;
        let wilts = self.set.wilting * soil.top_m;
        #[cfg(feature = "instruments")]
        let [roofs, all] = [
            self.roofed.iter().filter(|r| **r).count() as f64,
            self.warm.len() as f64,
        ];
        for c in 0..self.w {
            let strip = r * self.w + c;
            let column = r / self.per * self.w + c;
            let [warmth, mist, owed, ..] = &mut self.strips;
            let warmth = std::mem::take(&mut warmth[strip]) / TURN_S;
            let mist = std::mem::take(&mut mist[strip]) / 1000.;
            let owed = &mut owed[strip];
            // Roots take the most where most is left.
            let cells = c * self.per..(c + 1) * self.per;
            let area = self.dx * self.dx;
            let left: f64 = water[cells.clone()]
                .iter()
                .map(|w| (w[1] - wilts).max(0.))
                .sum();
            let drunk = if left > 0. {
                (*owed / 1000. / area).min(left)
            } else {
                0.
            };
            *owed -= drunk * area * 1000.;
            let veil = self.veil(column);
            let [u, v, _] = self.air.speed(&self.room(), column);
            let room = self.room();
            let base = room.lapse() * room.height(column) - room.lapse() * 0.5 * cell;
            let air = light::Air {
                k: self.air.parts[3][column] - base,
                damp: self.air.parts[4][column],
                speed: (u * u + v * v).sqrt(),
            };
            let mut gives = [0.; 3];
            for x in cells {
                let (i, water) = (r * self.wide + x, &mut water[x]);
                if left > 0. {
                    water[1] -= drunk * (water[1] - wilts).max(0.) / left;
                }
                water[0] += mist;
                let river = water[0] > RIVER_M;
                let lean = if beam > 0. {
                    let [a, b] = slope(x);
                    (1. - (a * e + b * s) / up).max(0.)
                } else {
                    0.
                };
                let sun = veil * (beam * self.beam[i] * lean + sky * self.open[i]);
                let sun = sun * (1. - PALE[if river { 2 } else { 1 }]);
                let k = if river {
                    self.set.river_c + ZERO_C
                } else {
                    self.warm[i]
                };
                // The air of a cell must not turn over within the minute.
                let wind = over_ground(air, k, self.gravity, 0.5 * cell).min(0.25 * cell / TURN_S);
                let free = (water[1] - wilts).max(0.);
                let dry = water[0] < 1e-5 && light::full(k)[0] > air.damp;
                let wets = if dry {
                    let share = free / (soil.field * soil.top_m - wilts);
                    1. / (1. / wind + self.set.litter / share.clamp(0.02, 1.))
                } else {
                    wind
                };
                let glows = glow(k);
                let gets = sun + warmth - glows;
                let store = Balance {
                    k,
                    holds: if river { 1e15 } else { holds },
                    gets,
                    wind,
                    wets,
                    binds: if river { 0. } else { binds },
                    tie: self.deep[i],
                };
                let mut out = store.solve(air, TURN_S);
                out.vapour = out.vapour.min((water[0] + free) * 1000. / TURN_S);
                let gone = out.vapour * TURN_S / 1000.;
                let film = gone.min(water[0]);
                water[0] -= film;
                water[1] -= gone - film;
                let net = gets - out.heat - LATENT * out.vapour;
                if !river {
                    let down = binds * (out.k - self.deep[i]);
                    self.warm[i] += (net - down) * TURN_S / holds;
                    self.deep[i] += down * TURN_S / (HOLDS * DEEP_M);
                }
                #[cfg(feature = "instruments")]
                {
                    self.came += (sun - if river { net } else { 0. }) * area * TURN_S;
                    if self.roofed[i] {
                        self.kept[0] += gets * TURN_S / roofs;
                    }
                    self.kept[1] += sun * TURN_S / all;
                    self.kept[2] += gone * area;
                }
                gives[0] += out.heat;
                gives[1] += out.vapour;
                gives[2] += glows;
            }
            for (to, give) in self.strips[3..].iter_mut().zip(gives) {
                to[strip] = give / self.per as f64;
            }
        }
    }

    /// See how much water the roots of each column find.
    pub fn thirst(&mut self, soil: &Soil, top: &[f64]) {
        self.moist.fill(0.);
        let wilts = self.set.wilting * soil.top_m;
        let whole = (soil.field * soil.top_m - wilts) * (self.per * self.per) as f64;
        for (i, t) in top.iter().enumerate() {
            self.moist[i / self.wide / self.per * self.w + i % self.wide / self.per] +=
                (t - wilts).max(0.) / whole;
        }
        self.moist.iter_mut().for_each(|m| *m = m.min(1.));
    }

    /// The air takes its two seconds. `wet` is the water on the crowns of each column, m, of
    /// `most` that they hold.
    /// `whole` lets it flow at once. Otherwise [`Climate::drift`] does that tick by tick.
    pub fn breathe(&mut self, tick: u64, rain: bool, wet: &mut [f64], most: f64, whole: bool) {
        let second = tick as f64 * super::TICK_S;
        let cloud = if rain { 1. } else { self.cloud_at(second) };
        self.cloud += (cloud - self.cloud) * BREATH_S / CLOUDS_S;
        let above = self.above(second);
        let n = self.w * self.rows;
        let cell = self.set.cell_m;
        let lapse = self.room().lapse();
        let lid = above.heat - lapse * self.room().height(n * self.layers - 1);
        let sky = light::sky_warmth(lid, above.damp, self.cloud);
        let light = self.light();
        let volume = cell * cell * cell;
        let mut passes = vec![[0.; 4]; self.layers];
        for (c, wet) in wet.iter_mut().enumerate() {
            let veil = self.veil(c);
            // Warm radiation goes down through leaves and mist, and up again.
            let mut down = sky;
            for k in (0..self.layers).rev() {
                let i = k * n + c;
                let through = |a: f64| if a > 0. { exp(-a) } else { 1. };
                let leaves = 1. - through(SEES * self.leaves[i] * cell);
                let mist =
                    (1. - leaves) * (1. - through(SOAKS * self.air.parts[5][i] * AIR * cell));
                let own = if leaves > 0. {
                    leaves * glow(self.leaf[i])
                } else {
                    0.
                };
                let misty = if mist > 0. {
                    let k = self.air.parts[3][i] - lapse * self.room().height(i);
                    mist * glow(k)
                } else {
                    0.
                };
                passes[k] = [leaves, own, mist, misty];
                self.leaf_gets(k, c, leaves * down - 2. * own, mist * down - 2. * misty);
                down = down * (1. - leaves - mist) + own + misty;
            }
            let mut up = 0.;
            let (mut heat, mut damp) = (0., 0.);
            for r in 0..self.per {
                let strip = ((c / self.w) * self.per + r) * self.w + c % self.w;
                self.strips[0][strip] += down * BREATH_S;
                heat += self.strips[3][strip] / self.per as f64;
                damp += self.strips[4][strip] / self.per as f64;
                up += self.strips[5][strip] / self.per as f64;
            }
            self.air.parts[3][c] += heat * BREATH_S / (AIR * CP * cell);
            self.air.parts[4][c] += damp * BREATH_S / (AIR * cell);
            for (k, &[leaves, own, mist, misty]) in passes.iter().enumerate() {
                self.leaf_gets(k, c, leaves * up, mist * up);
                up = up * (1. - leaves - mist) + own + misty;
            }
            #[cfg(feature = "instruments")]
            {
                self.came += (sky - up) * cell * cell * BREATH_S;
                self.kept[1] += (sky - up) * BREATH_S / n as f64;
            }
            // Each layer of leaves balances light, heat and water.
            for k in 0..self.layers {
                let i = k * n + c;
                let area = self.leaves[i] * volume;
                if area == 0. {
                    continue;
                }
                let sun = veil
                    * (1. - PALE[0])
                    * (light[0] * self.takes[0][i] + light[1] * self.takes[1][i]);
                #[cfg(feature = "instruments")]
                {
                    self.came += sun * BREATH_S;
                    self.kept[1] += sun * BREATH_S / (cell * cell * n as f64);
                }
                let [a, b, d] = self.air.speed(&self.room(), i);
                let air = light::Air {
                    k: self.air.parts[3][i] - lapse * self.room().height(i),
                    damp: self.air.parts[4][i],
                    speed: (a * a + b * b + d * d).sqrt(),
                };
                let own = self.leaf[i];
                let wind = LEAF_MPS * (air.speed + 0.05).sqrt();
                let q = light::full(own)[0];
                let (film, pores) = if q > air.damp {
                    let film = if *wet > 0. {
                        let part = cbrt((*wet / most).clamp(1e-9, 1.));
                        part * part * wind
                    } else {
                        0.
                    };
                    // Leaves open to light and close in dry air and dry soil.
                    let bright = sun / area;
                    let dry = (q - air.damp) * 160.;
                    let lets =
                        self.set.stomata * bright / (bright + 30.) / (1. + dry) * self.moist[c];
                    let pores = (1. - film / wind) * lets * wind / (lets + wind);
                    (film, pores)
                } else {
                    (wind, 0.)
                };
                let gives = Balance {
                    k: own,
                    holds: LEAF_J,
                    gets: sun / area,
                    wind,
                    wets: film + pores,
                    binds: 0.,
                    tie: 0.,
                }
                .solve(air, BREATH_S);
                self.leaf[i] = gives.k;
                let share = BREATH_S * area / (AIR * volume);
                self.air.parts[3][i] += gives.heat * share / CP;
                self.air.parts[4][i] += gives.vapour * share;
                // Water on the leaves goes first. The roots owe the rest.
                let kg = gives.vapour * area * BREATH_S;
                let from = if film > 0. && self.covered[c] > 0. {
                    let on = 1000. * self.covered[c];
                    let part = (kg * film / (film + pores)).min(*wet * on);
                    // Rounding may leave less than nothing, which no save takes back.
                    *wet = (*wet - part / on).max(0.);
                    part
                } else {
                    0.
                };
                for r in 0..self.per {
                    let strip = ((c / self.w) * self.per + r) * self.w + c % self.w;
                    self.strips[2][strip] += (kg - from) / self.per as f64;
                }
            }
        }
        if whole {
            self.flow(|air, room| air.flow(room, above, BREATH_S));
            self.rain_out();
        }
    }
    /// Lend the air to `run` and book what that says went up through the lid.
    fn flow(&mut self, run: impl FnOnce(&mut Air, &Room) -> [f64; 3]) {
        let mut air = std::mem::replace(&mut self.air, Air::new(1, 1, 1));
        let up = run(&mut air, &self.room());
        self.air = air;
        #[cfg(feature = "instruments")]
        {
            let side = self.set.cell_m * self.set.cell_m * AIR;
            self.came -= (CP * up[0] + LATENT * up[1]) * side;
            self.rose += (up[1] + up[2]) * side / 1000.;
        }
        #[cfg(not(feature = "instruments"))]
        let _ = up;
    }
    /// Vapour that air cannot hold turns to mist, and mist sinks.
    fn rain_out(&mut self) {
        let mut lands = vec![0.; self.w * self.rows];
        self.flow(|air, room| {
            air.condense(room);
            air.settle(room, BREATH_S, |c, kg| lands[c] += kg);
            [0.; 3]
        });
        for (c, kg) in lands.into_iter().enumerate() {
            for r in 0..self.per {
                self.strips[1][((c / self.w) * self.per + r) * self.w + c % self.w] += kg;
            }
        }
    }
    /// Passes that the two seconds from now on need, after a wind that somebody set came in
    /// from the side over a wood of the height `tall`.
    pub fn gather(&mut self, tick: u64, tall: f64) -> f64 {
        let above = self.above(tick as f64 * super::TICK_S);
        let comes = self.blown[0] != 0.;
        let mut steps = 1.;
        self.flow(|air, room| {
            if comes {
                air.arrive(room, above.wind, tall, BREATH_S);
            }
            steps = air.steps(room, BREATH_S);
            [0.; 3]
        });
        steps
    }
    /// Do the share of the `steps` passes that falls on this tick, so that no tick has to
    /// do them all. Says whether the two seconds are over.
    pub fn drift(&mut self, tick: u64, steps: f64) -> bool {
        let part = tick % BREATH;
        let above = self.above((tick - part) as f64 * super::TICK_S);
        let done = |ticks: u64| ticks * steps as u64 / BREATH;
        for _ in done(part)..done(part + 1) {
            self.flow(|air, room| air.pass(room, above, BREATH_S / steps));
        }
        let over = part + 1 == BREATH;
        if over {
            self.rain_out();
        }
        over
    }
    /// W/m² of ground that leaves and mist of a cell take from warm radiation.
    fn leaf_gets(&mut self, k: usize, c: usize, leaves: f64, mist: f64) {
        let (i, cell) = (k * self.w * self.rows + c, self.set.cell_m);
        if self.leaves[i] > 0. {
            self.leaf[i] += leaves * BREATH_S / (LEAF_J * self.leaves[i] * cell);
        }
        self.air.parts[3][i] += mist * BREATH_S / (AIR * CP * cell);
    }

    /// Warmth of the air in a cell, C.
    pub fn celsius(&self, i: usize) -> f64 {
        let room = self.room();
        self.air.parts[3][i] - room.lapse() * room.height(i) - ZERO_C
    }
    /// Share of the vapour that the air of a cell could hold.
    pub fn humidity(&self, i: usize) -> f64 {
        self.air.parts[4][i] / light::full(self.celsius(i) + ZERO_C)[0]
    }
    pub fn mist_kg(&self) -> f64 {
        self.air.parts[5].iter().sum::<f64>()
            * AIR
            * self.set.cell_m
            * self.set.cell_m
            * self.set.cell_m
    }
    pub fn cloud(&self) -> f64 {
        self.cloud
    }
    pub fn start(&self) -> f64 {
        self.set.hour
    }

    /// Every row of the state, in the order of a save, with the least and most of each.
    pub fn state(&self) -> Vec<(&Vec<f64>, [f64; 2])> {
        let kelvin = [150., 400.];
        let mut rows: Vec<_> = self
            .air
            .parts
            .iter()
            .zip(
                [[-200., 200.]; 3]
                    .into_iter()
                    .chain([kelvin, [0., 1.], [0., 1.]]),
            )
            .collect();
        rows.extend([&self.leaf, &self.warm, &self.deep].map(|r| (r, kelvin)));
        rows.extend(self.strips.iter().map(|r| (r, [-1e9, 1e9])));
        rows.push((&self.moist, [0., 1.]));
        rows
    }
    pub fn singles(&self) -> [f64; SINGLES] {
        [self.cloud, self.blown[0], self.blown[1], self.blown[2]]
    }
    /// Take the state from the numbers of a save. The light and the leaves come after.
    pub fn load(&mut self, numbers: &[f64]) -> Option<()> {
        let (rows, singles) = numbers.split_at_checked(numbers.len().checked_sub(SINGLES)?)?;
        let mut left = rows;
        for (row, [low, high]) in self.state() {
            let (here, rest) = left.split_at_checked(row.len())?;
            if here.iter().any(|v| !(low..=high).contains(v)) {
                return None;
            }
            left = rest;
        }
        if !left.is_empty()
            || !(0. ..=1.).contains(&singles[0])
            || singles[2..].iter().any(|v| v.abs() > STORM)
        {
            return None;
        }
        let mut left = rows;
        let [a, b, c, d, e, f] = &mut self.air.parts;
        let [g, h, i, j, k, l] = &mut self.strips;
        for to in [
            a,
            b,
            c,
            d,
            e,
            f,
            &mut self.leaf,
            &mut self.warm,
            &mut self.deep,
            g,
            h,
            i,
            j,
            k,
            l,
            &mut self.moist,
        ] {
            let (here, rest) = left.split_at(to.len());
            to.copy_from_slice(here);
            left = rest;
        }
        self.cloud = singles[0];
        self.blown.copy_from_slice(&singles[1..]);
        Some(())
    }

    #[cfg(feature = "instruments")]
    fn in_leaves(&self) -> f64 {
        let cell = self.set.cell_m;
        LEAF_J
            * cell
            * cell
            * cell
            * self
                .leaves
                .iter()
                .zip(&self.leaf)
                .map(|(a, k)| a * k)
                .sum::<f64>()
    }
    /// Seconds that a strip still has to give at `tick`.
    #[cfg(feature = "instruments")]
    fn due(&self, strip: usize, tick: u64) -> f64 {
        let rows = (self.rows * self.per) as u64;
        let turn = (strip / self.w) as u64 * TURN / rows;
        if tick <= turn {
            return 0.;
        }
        let last = tick - 1 - (tick - 1 - turn) % TURN;
        TURN_S - (tick.div_ceil(BREATH) - last.div_ceil(BREATH)) as f64 * BREATH_S
    }
    /// All water of the climate, m³, and all its warmth, J.
    #[cfg(feature = "instruments")]
    pub fn stock(&self, tick: u64) -> [f64; 2] {
        let cell = self.set.cell_m;
        let volume = cell * cell * cell;
        let sum = |row: &[f64]| row.iter().sum::<f64>();
        let [_, _, _, heat, damp, mist] = &self.air.parts;
        let mut water = AIR * volume * (sum(damp) + sum(mist));
        let mut warmth = AIR * volume * (CP * sum(heat) + LATENT * sum(damp)) + self.in_leaves();
        let area = cell * self.dx;
        let [came, fell, owed, h, v, g] = &self.strips;
        for s in 0..came.len() {
            let due = self.due(s, tick);
            water += area * (fell[s] + v[s] * due) - owed[s];
            warmth += area * (came[s] + (h[s] + LATENT * v[s] + g[s]) * due);
        }
        warmth += self.dx
            * self.dx
            * (Self::holds() * sum(&self.warm) + HOLDS * DEEP_M * sum(&self.deep));
        [water / 1000., warmth]
    }
}
/// Fastest wind that the lid may bring, m/s, and that somebody may set over trees that
/// bend in it.
pub const MOST_WIND: f64 = 12.;
pub const STORM: f64 = 35.;

/// Read the rows of the sky from a description.
pub fn rows(v: &serde_json::Value) -> Option<Vec<[f64; 6]>> {
    let list: Vec<[f64; 6]> = v
        .as_array()?
        .iter()
        .map(|row| {
            let a = row.as_array().filter(|a| a.len() == 6)?;
            let mut out = [0.; 6];
            for (to, v) in out.iter_mut().zip(a) {
                *to = v.as_f64()?;
            }
            let [s, c, share, x, z, cloud] = out;
            (s >= 0.
                && (-30. ..=50.).contains(&c)
                && (0. ..=1.).contains(&share)
                && x.abs() <= MOST_WIND
                && z.abs() <= MOST_WIND
                && (0. ..=1.).contains(&cloud))
            .then_some(out)
        })
        .collect::<Option<_>>()?;
    let rises = list.windows(2).all(|w| w[1][0] > w[0][0]);
    (list.first()?[0] == 0. && rises).then_some(list)
}

/// Least and most of speeds, warmth, vapour, mist and the warmth of leaves in a morning.
const SPANS: [[f64; 2]; 7] = [
    [-20., 20.],
    [-20., 20.],
    [-20., 20.],
    [230., 330.],
    [0., 0.05],
    [0., 0.005],
    [230., 330.],
];
const DIGITS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/// Words of a morning from Base64 without padding.
pub fn words(text: &str) -> Option<Vec<u16>> {
    let mut bytes = Vec::with_capacity(text.len() * 3 / 4);
    let (mut held, mut bits) = (0_u32, 0);
    for c in text.bytes() {
        let digit = DIGITS.iter().position(|d| *d == c)? as u32;
        (held, bits) = (held << 6 | digit, bits + 6);
        if bits >= 8 {
            bits -= 8;
            bytes.push((held >> bits) as u8);
            held &= (1 << bits) - 1;
        }
    }
    let (words, rest) = bytes.as_chunks::<2>();
    rest.is_empty()
        .then(|| words.iter().map(|w| u16::from_le_bytes(*w)).collect())
}
