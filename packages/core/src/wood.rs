//! Wood that lies, rolls, floats and drifts: logs, fallen branches and trees that came
//! down, each a stiff straight rod. Weight, buoyancy, drag and contact act on parts of
//! it, and it turns by the sum of their moments. It does not spin about its own axis.
//! Only + - * / and square roots.
use crate::trees::{CROWN, FRESH_KG_M3, TAPER, Tree};
use std::f64::consts::PI;

/// Dead wood on a damp floor, kg/m³.
const DEAD_KG_M3: f64 = 600.;
const WATER_KG_M3: f64 = 1000.;
/// Drag of a cylinder across its axis, and the share of it along the axis.
const ACROSS: f64 = 1.;
const ALONG: f64 = 0.05;
/// Drag area of the limbs of a crown per kg of them in a stream of 1 m/s, m²/kg: twigs
/// 5 mm thick. The area falls with the root of the speed as limbs fold: Fathi-Moghadam
/// and Kouwen saw the power 0.46 for pines, spruce and cedar in water.
const TWIGS: f64 = 0.2;
const FOLDS_FROM_MPS: f64 = 0.1;
/// Strips side by side into which a round of the crown is cut to meet the water.
const STRIPS: usize = 4;
/// Bobbing wood makes waves that carry its energy off: damping as a share of critical.
const WAVES: f64 = 0.15;
/// Friction on ground: a bare log rolls aside, one with limbs or along its axis slides.
const ROLLS: f64 = 0.15;
const SLIDES: f64 = 0.6;
/// Substeps of a tick and rounds of contacts in each.
const PARTS: usize = 10;
const ROUNDS: usize = 8;
/// Speed below which wood counts as still, m/s, and ticks until it rests.
pub const SLOW: f64 = 0.04;
const REST: f64 = 8.;
/// Fastest that wood gets, m/s. No state may hold more.
const MOST_MPS: f64 = 60.;
/// Numbers of a log in a save.
pub const NUMBERS: usize = 13;

type V = [f64; 3];
fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn plus(a: V, b: V, k: f64) -> V {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}
/// Speed at which two that touch must part: a fifth of the depth per step beyond a few
/// millimetres. Below zero, what they may still close before they touch.
fn parts(deep: f64, dt: f64) -> f64 {
    if deep < 0. {
        deep / dt
    } else {
        (0.2 * (deep - 0.005).max(0.) / dt).min(1.)
    }
}
fn long(a: V) -> f64 {
    dot(a, a).sqrt()
}

/// A part of a log: place along it from its centre of mass, m, radius there, mass and
/// volume, reach of the limbs that hold it off the ground, their mass, and the radius of
/// the crown there.
#[derive(Clone, Copy, Debug)]
struct Part {
    s: f64,
    radius: f64,
    kg: f64,
    m3: f64,
    clear: f64,
    limbs: f64,
    crown: f64,
}
/// Drag area of limbs in a stream against that at 1 m/s.
pub fn folds(speed: f64) -> f64 {
    1. / speed.max(FOLDS_FROM_MPS).sqrt()
}
/// Limbs of a crown that share one upright strip: the middle of the strip, half its
/// height, m, and their drag area at 1 m/s, m².
#[derive(Clone, Copy, Debug)]
pub struct Limbs {
    pub at: V,
    pub half: f64,
    pub area: f64,
}

#[derive(Clone, Debug)]
pub struct Log {
    pub length: f64,
    /// Width at the thick end, m.
    pub width: f64,
    parts: Vec<Part>,
    /// From the thick end to the centre of mass, m.
    foot: f64,
    pub kg: f64,
    turns: f64,
    /// Centre of mass, m, and velocity, m/s. y is up.
    pub at: V,
    pub speed: V,
    /// Unit vector to the thin end, and spin, 1/s, always across it.
    pub along: V,
    pub spin: V,
    /// Ticks for which it was slow. -1 while it rests, -2 once it has left the forest.
    pub slow: f64,
}

/// What surrounds wood. `ground` gives height and slopes at a place, `water` the level
/// of its surface, its depth and its speed along x and z.
pub struct World<G, W> {
    pub ground: G,
    pub water: W,
    pub size: [f64; 2],
    pub gravity: f64,
}

/// Something round and firm that wood meets: a stone, or a stem from its foot up.
#[derive(Clone, Copy)]
pub enum Firm {
    Ball { at: V, radius: f64 },
    Post { at: V, radius: f64, height: f64 },
}

/// What wood does to its surroundings within a step.
pub enum Blow {
    /// A part enters water at a place, at this speed, and drives this mass of it aside.
    Enters([f64; 2], f64, f64),
    /// The stream drags a part along and takes the same impulse back, N s along x and z.
    /// The last is the speed of that part: water never gets past it by this.
    Drags([f64; 2], [f64; 2], [f64; 2]),
    /// The impulse on the stone or stem with this number.
    Hits(usize, V),
}

impl Log {
    fn new(length: f64, width: f64, mut parts: Vec<Part>) -> Self {
        let kg = parts.iter().map(|p| p.kg).sum::<f64>();
        let foot = parts.iter().map(|p| p.kg * p.s).sum::<f64>() / kg;
        let each = length / parts.len() as f64;
        let mut turns = 0.;
        for p in &mut parts {
            p.s -= foot;
            turns += p.kg * (p.s * p.s + each * each / 12.);
        }
        Self {
            length,
            width,
            parts,
            foot,
            kg,
            turns,
            at: [0.; 3],
            speed: [0.; 3],
            along: [1., 0., 0.],
            spin: [0.; 3],
            slow: 0.,
        }
    }
    fn count(length: f64) -> usize {
        (length as usize + 2).min(32)
    }
    /// A dead log or branch without limbs that rests with its middle at `at`.
    pub fn dead(length: f64, width: f64, at: V, along: V) -> Self {
        let n = Self::count(length);
        let m3 = 0.25 * PI * width * width * length / n as f64;
        let parts = (0..n).map(|k| Part {
            s: (k as f64 + 0.5) * length / n as f64,
            radius: 0.5 * width,
            kg: m3 * DEAD_KG_M3,
            m3,
            clear: 0.,
            limbs: 0.,
            crown: 0.,
        });
        let size = long(along);
        Self {
            at,
            along: along.map(|v| v / size),
            slow: -1.,
            ..Self::new(length, width, parts.collect())
        }
    }
    /// A tree that left its stump, in the pose and at the pace of its fall.
    pub fn felled(tree: &Tree) -> Self {
        let n = Self::count(tree.height);
        let share = tree.stem_kg() / n as f64;
        let parts = (0..n).map(|k| {
            let t = (k as f64 + 0.5) / n as f64;
            // Stem and limbs both thin out towards the top.
            let thin = 2. * (1. - t);
            let full = if t > 0.4 { (1. - t) / 0.6 } else { 0. };
            let limbs = (CROWN - 1.) * share * full * 2. / 0.6;
            let kg = share * thin;
            Part {
                s: t * tree.height,
                radius: 0.5 * tree.width * (TAPER * thin).sqrt(),
                kg: kg + limbs,
                m3: (kg + limbs) / FRESH_KG_M3,
                clear: 0.4 * tree.crown * full,
                limbs,
                crown: tree.crown * full,
            }
        });
        let mut log = Self::new(tree.height, tree.width, parts.collect());
        let ([s, c], [e, z]) = (tree.lean, tree.way);
        log.along = [s * e, c, s * z];
        log.at = plus([tree.at[0], tree.foot, tree.at[1]], log.along, log.foot);
        // Turns about its foot, towards `way`.
        log.spin = [z, 0., -e].map(|v| v * tree.rate);
        log.speed = cross(log.spin, log.along).map(|v| v * log.foot);
        log
    }
    /// Give a tree the pose of the log that it became.
    pub fn pose(&self, tree: &mut Tree) {
        let foot = plus(self.at, self.along, -self.foot);
        (tree.at, tree.foot) = ([foot[0], foot[2]], foot[1]);
        let [x, y, z] = self.along;
        let flat = (x * x + z * z).sqrt();
        tree.lean = [flat, y];
        if flat > 1e-9 {
            tree.way = [x / flat, z / flat];
        }
        tree.rate = if self.rests() { 0. } else { 1. };
    }
    pub fn rests(&self) -> bool {
        self.slow < 0.
    }
    /// Let it rest where it is.
    pub fn still(&mut self) {
        (self.speed, self.spin, self.slow) =
            ([0.; 3], [0.; 3], if self.left() { -2. } else { -1. });
    }
    /// Height of its axis at the place that is nearest to `x` and `z` seen from above.
    pub fn above(&self, x: f64, z: f64) -> f64 {
        let [a, _, b] = self.along;
        let s = ((x - self.at[0]) * a + (z - self.at[2]) * b) / (a * a + b * b).max(1e-6);
        self.at[1] + self.along[1] * s.clamp(-self.foot, self.length - self.foot)
    }
    pub fn left(&self) -> bool {
        self.slow == -2.
    }
    pub fn numbers(&self) -> [f64; NUMBERS] {
        let ([a, b, c], [d, e, f]) = (self.at, self.speed);
        let ([g, h, i], [j, k, l]) = (self.along, self.spin);
        [a, b, c, d, e, f, g, h, i, j, k, l, self.slow]
    }
    /// None when no wood can be in this state.
    pub fn load(&mut self, row: &[f64]) -> Option<()> {
        let &[a, b, c, d, e, f, g, h, i, j, k, l, slow] = row else {
            return None;
        };
        let (speed, along, spin) = ([d, e, f], [g, h, i], [j, k, l]);
        let fits = row.iter().all(|v| v.is_finite())
            && (dot(along, along) - 1.).abs() < 1e-6
            && long(speed) <= MOST_MPS * 1.001
            && dot(spin, along).abs() < 1e-6 * (1. + long(spin))
            && [a, b, c].iter().all(|v| v.abs() < 1e5)
            && (slow >= -1. || slow == -2.);
        if !fits {
            return None;
        }
        (self.at, self.speed, self.along) = ([a, b, c], speed, along);
        (self.spin, self.slow) = (spin, slow);
        Some(())
    }
    /// Place and radius of its parts, for what stands in the water.
    pub fn parts(&self) -> impl Iterator<Item = (V, f64, f64)> + '_ {
        let each = self.length / self.parts.len() as f64;
        self.parts
            .iter()
            .map(move |p| (plus(self.at, self.along, p.s), p.radius, each))
    }
    /// The limbs of a part, strip by strip.
    fn strips(&self, p: &Part) -> impl Iterator<Item = Limbs> + use<> {
        let [x, _, z] = self.along;
        let flat = (x * x + z * z).sqrt().max(1e-9);
        let aside = [-z / flat, 0., x / flat];
        let (middle, crown, all) = (plus(self.at, self.along, p.s), p.crown, TWIGS * p.limbs);
        let off = |k: usize| (2. * k as f64 + 1.) / STRIPS as f64 - 1.;
        let high = move |k: usize| (1. - off(k) * off(k)).sqrt();
        let sum: f64 = (0..STRIPS).map(high).sum();
        let count = if p.limbs > 0. { STRIPS } else { 0 };
        (0..count).map(move |k| Limbs {
            at: plus(middle, aside, off(k) * crown),
            half: high(k) * crown,
            area: all * high(k) / sum,
        })
    }
    /// All limbs, for what stands in the water.
    pub fn limbs(&self) -> impl Iterator<Item = Limbs> + '_ {
        self.parts.iter().flat_map(|p| self.strips(p))
    }
    fn pace(&self, s: f64) -> V {
        plus(self.speed, cross(self.spin, self.along), s)
    }
    /// Speed of its fastest end, m/s.
    pub fn quick(&self) -> f64 {
        let half = self.foot.max(self.length - self.foot);
        long(self.speed) + long(self.spin) * half
    }
    /// Speed that a unit of impulse along `n` gives the place `s`.
    fn gives(&self, s: f64, n: V, heavy: f64) -> f64 {
        let arm = cross(self.along, n);
        (1. / self.kg + dot(arm, arm) * s * s / self.turns) / heavy
    }
    /// An impulse of `size` along `n` at `s`. `heavy` is how much heavier water makes it.
    fn hit(&mut self, s: f64, n: V, size: f64, heavy: f64) {
        self.speed = plus(self.speed, n, size / (self.kg * heavy));
        let arm = cross(self.along, n);
        self.spin = plus(self.spin, arm, size * s / (self.turns * heavy));
    }
    /// The place on it that is nearest to `to`, from its centre of mass.
    pub fn nearest(&self, to: V) -> f64 {
        dot(plus(to, self.at, -1.), self.along).clamp(-self.foot, self.length - self.foot)
    }
    /// Distance of its bark from a place, m.
    pub fn far(&self, to: V) -> f64 {
        long(plus(to, plus(self.at, self.along, self.nearest(to)), -1.)) - 0.5 * self.width
    }
    /// Someone pushes it at the place nearest to `to`, N s along x and z.
    pub fn push(&mut self, to: V, impulse: [f64; 2]) {
        let s = self.nearest(to);
        let size = (impulse[0] * impulse[0] + impulse[1] * impulse[1]).sqrt();
        if size > 0. {
            self.slow = 0.;
            self.hit(s, [impulse[0] / size, 0., impulse[1] / size], size, 1.);
            self.keep();
        }
    }
    /// Hold speeds to what a state may hold.
    fn keep(&mut self) {
        let fast = long(self.speed);
        if fast > MOST_MPS {
            self.speed = self.speed.map(|v| v * MOST_MPS / fast);
        }
    }

    /// Stop where it touches: `n` points out of what it touches, `deep` is how far it is
    /// in. Returns the impulse, N s.
    fn stop(&mut self, s: f64, n: V, deep: f64, grip: [f64; 2], dt: f64, heavy: f64) -> f64 {
        let into = -dot(self.pace(s), n);
        let size = (into + parts(deep, dt)) / self.gives(s, n, heavy);
        if size <= 0. {
            return 0.;
        }
        self.hit(s, n, size, heavy);
        // Friction along the axis and across it.
        let axis = plus(self.along, n, -dot(self.along, n));
        let axis = axis.map(|v| v / long(axis).max(1e-9));
        for (way, grip) in [(axis, grip[0]), (cross(n, axis), grip[1])] {
            let slides = dot(self.pace(s), way);
            let needs = slides / self.gives(s, way, heavy).max(1e-12);
            let most = grip * size;
            self.hit(s, way, -needs.clamp(-most, most), heavy);
        }
        size
    }

    /// One part of a tick.
    fn part<G: Fn(f64, f64) -> [f64; 3], W: Fn(f64, f64) -> Option<[f64; 4]>>(
        &mut self,
        world: &World<G, W>,
        firm: &[Firm],
        dt: f64,
        tells: &mut impl FnMut(Blow),
    ) {
        let place = |log: &Self, s: f64| plus(log.at, log.along, s);
        let mut drives = Vec::with_capacity(self.parts.len());
        let mut held = 0.;
        for p in &self.parts {
            let at = place(self, p.s);
            let stream = (world.water)(at[0], at[2]).and_then(|[level, _, u, v]| {
                let t = ((level - at[1]) / (2. * p.radius) + 0.5).clamp(0., 1.);
                (t > 0.).then_some((t * t * (3. - 2. * t), [u, 0., v], level))
            });
            if let Some((under, _, level)) = stream {
                held += under * p.m3 * WATER_KG_M3;
                let down = self.pace(p.s)[1];
                if at[1] - p.radius - down * dt >= level && down < -0.5 {
                    let water = p.m3 * WATER_KG_M3;
                    let speed = -down * p.kg / (p.kg + water);
                    tells(Blow::Enters([at[0], at[2]], speed, water));
                }
            }
            drives.push(stream);
        }
        // Water that a body speeds up along with it weighs as much as it displaces.
        let heavy = 1. + held / self.kg;
        let each = self.length / self.parts.len() as f64;
        for (k, drive) in drives.into_iter().enumerate() {
            let p = self.parts[k];
            let mut up = -p.kg * world.gravity;
            if let Some((under, stream, _)) = drive {
                up += under * p.m3 * WATER_KG_M3 * world.gravity;
                if under < 1. {
                    let bobs = 2. * WAVES * (world.gravity / p.radius).sqrt() * p.kg * dt;
                    up -= bobs / (1. + bobs / p.kg) * self.pace(p.s)[1] / dt;
                }
                let past = plus(stream, self.pace(p.s), -1.);
                let on = dot(past, self.along);
                let off = plus(past, self.along, -on);
                let face = WATER_KG_M3 * p.radius * each * under * ACROSS;
                let mut takes = [0.; 2];
                for (way, share) in [(off, 1.), (self.along.map(|v| v * on), ALONG)] {
                    let fast = long(way);
                    if fast > 1e-9 {
                        let n = way.map(|v| v / fast);
                        let drag = face * share * fast * dt;
                        let size = drag * fast / (1. + drag * self.gives(p.s, n, heavy));
                        self.hit(p.s, n, size, heavy);
                        takes = [takes[0] - size * n[0], takes[1] - size * n[2]];
                    }
                }
                let ([x, _, z], [u, _, v]) = (place(self, p.s), self.pace(p.s));
                tells(Blow::Drags([x, z], takes, [u, v]));
            }
            self.hit(p.s, [0., 1., 0.], up * dt, heavy);
            // Water runs through the limbs that hang in it, also where the stem is dry.
            for l in self.strips(&p) {
                let [x, y, z] = l.at;
                let Some([level, _, u, v]) = (world.water)(x, z) else {
                    continue;
                };
                let under = ((level - y) / (2. * l.half) + 0.5).clamp(0., 1.);
                let past = plus([u, 0., v], self.pace(p.s), -1.);
                let fast = long(past);
                if under > 0. && fast > 1e-9 {
                    let n = past.map(|v| v / fast);
                    let drag = 0.5 * WATER_KG_M3 * l.area * under * folds(fast) * fast * dt;
                    let size = drag * fast / (1. + drag * self.gives(p.s, n, heavy));
                    self.hit(p.s, n, size, heavy);
                    let [u, _, v] = self.pace(p.s);
                    tells(Blow::Drags([x, z], [-size * n[0], -size * n[2]], [u, v]));
                }
            }
        }
        // A tree with limbs neither rolls nor slides easily.
        let limbs = self.parts.iter().any(|p| p.limbs > 0.);
        let grip = [SLIDES, if limbs { SLIDES } else { ROLLS }];
        let mut touches: Vec<(f64, V, f64, Option<usize>)> = Vec::new();
        for p in &self.parts {
            // The ends count, not the middles of the end parts.
            let s = p.s + 0.5 * each * if p.s < 0. { -1. } else { 1. };
            let at = place(self, s);
            let [high, x, z] = (world.ground)(at[0], at[2]);
            let steep = (1. + x * x + z * z).sqrt();
            let deep = (high - at[1]) / steep + p.radius + p.clear;
            if deep > -0.02 {
                touches.push((s, [-x / steep, 1. / steep, -z / steep], deep, None));
            }
        }
        for (k, f) in firm.iter().enumerate() {
            let (s, off, near) = match *f {
                Firm::Ball { at, radius } => {
                    let s = self.nearest(at);
                    (s, plus(place(self, s), at, -1.), radius)
                }
                Firm::Post { at, radius, height } => {
                    // Nearest seen from above.
                    let [x, _, z] = self.along;
                    let flat = x * x + z * z;
                    if flat < 1e-6 {
                        continue;
                    }
                    let gap = plus(at, self.at, -1.);
                    let s = ((gap[0] * x + gap[2] * z) / flat)
                        .clamp(-self.foot, self.length - self.foot);
                    let on = place(self, s);
                    if on[1] < at[1] || on[1] > at[1] + height {
                        continue;
                    }
                    (s, [on[0] - at[0], 0., on[2] - at[2]], radius)
                }
            };
            let far = long(off);
            let each = self.length / self.parts.len() as f64;
            let part = (((s + self.foot) / each) as usize).min(self.parts.len() - 1);
            let deep = near + self.parts[part].radius - far;
            if deep > -0.02 && far > 1e-9 {
                touches.push((s, off.map(|v| v / far), deep, Some(k)));
            }
        }
        for _ in 0..ROUNDS {
            for &(s, n, deep, which) in &touches {
                let size = self.stop(s, n, deep, grip, dt, heavy);
                if let Some(k) = which
                    && size > 0.
                {
                    tells(Blow::Hits(k, n.map(|v| -v * size)));
                }
            }
        }
        // It turns only across its axis.
        self.spin = plus(self.spin, self.along, -dot(self.spin, self.along));
        self.keep();
        self.at = plus(self.at, self.speed, dt);
        let turned = plus(self.along, cross(self.spin, self.along), dt);
        let size = long(turned);
        self.along = turned.map(|v| v / size);
        self.spin = plus(self.spin, self.along, -dot(self.spin, self.along));
    }
}

/// Let `seconds` pass. Wood that rests looks around once in ten ticks: it moves when a
/// tick on its own would move it. `firm` gives what may be met within a distance of a
/// log, with a number for each. `tells` gets every blow. Returns whether any came to lie or left its place.
pub fn step<G: Fn(f64, f64) -> [f64; 3], W: Fn(f64, f64) -> Option<[f64; 4]>>(
    logs: &mut [Log],
    world: &World<G, W>,
    firm: impl Fn(&Log, f64) -> Vec<(usize, Firm)>,
    tick: u64,
    seconds: f64,
    mut tells: impl FnMut(Blow),
) -> bool {
    let dt = seconds / PARTS as f64;
    let mut changed = false;
    let mut moving = Vec::new();
    for (i, log) in logs.iter_mut().enumerate() {
        if log.left() {
            continue;
        }
        let looks = (tick + i as u64).is_multiple_of(10);
        if log.rests() && !looks {
            continue;
        }
        let stays = |round: &[Firm]| {
            let mut next = log.clone();
            for k in 0..PARTS {
                next.part(world, round, dt, &mut |_| {});
                // What the ground holds is still from the first step on.
                if k == 1 && next.quick() < 0.1 * SLOW {
                    return true;
                }
            }
            next.quick() < 2. * SLOW
        };
        // Most wood lies on the ground alone and needs no look at what is beside it.
        if log.rests() && stays(&[]) {
            continue;
        }
        let near = firm(log, log.quick() * seconds + 0.5);
        let round: Vec<Firm> = near.iter().map(|f| f.1).collect();
        if log.rests() {
            if stays(&round) {
                continue;
            }
            log.slow = 0.;
            changed = true;
        }
        moving.push((i, near, round));
    }
    // Wood that one can meet in this tick, as far as both can get.
    let fastest = moving.iter().map(|m| logs[m.0].quick()).fold(1., f64::max);
    let beside: Vec<Vec<usize>> = (moving.iter())
        .map(|&(i, ..)| {
            let a = &logs[i];
            let meets = |&j: &usize| {
                let b = &logs[j];
                let gap = plus(a.at, b.at, -1.);
                let reach = a.length + b.length + a.width + b.width + 4. * fastest * seconds;
                j != i && !b.left() && dot(gap, gap) < reach * reach
            };
            (0..logs.len()).filter(meets).collect()
        })
        .collect();
    for _ in 0..PARTS {
        for (i, near, round) in &moving {
            logs[*i].part(world, round, dt, &mut |blow| {
                tells(match blow {
                    Blow::Hits(k, size) => Blow::Hits(near[k].0, size),
                    other => other,
                });
            });
        }
        for ((i, ..), beside) in moving.iter().zip(&beside) {
            meet(logs, *i, beside, dt);
        }
    }
    for (i, ..) in moving {
        let log = &mut logs[i];
        let out = |k: usize, a: usize| {
            log.parts().all(|(at, ..)| {
                if k == 0 {
                    at[a] < 0.
                } else {
                    at[a] > world.size[a / 2]
                }
            })
        };
        if [0, 2].into_iter().any(|a| out(0, a) || out(1, a)) {
            (log.speed, log.spin, log.slow) = ([0.; 3], [0.; 3], -2.);
            changed = true;
            continue;
        }
        log.slow = if log.quick() < SLOW {
            log.slow + 1.
        } else {
            0.
        };
        if log.slow >= REST {
            (log.speed, log.spin, log.slow) = ([0.; 3], [0.; 3], -1.);
            changed = true;
        }
    }
    changed
}

/// Log `i` meets those `beside` it. Both share the blow, and one that rests is moved by it.
fn meet(logs: &mut [Log], i: usize, beside: &[usize], dt: f64) {
    for &j in beside {
        let (a, b) = (&logs[i], &logs[j]);
        let gap = plus(a.at, b.at, -1.);
        let reach = a.length + b.length + a.width + b.width;
        if dot(gap, gap) > reach * reach {
            continue;
        }
        // Nearest places of two segments: from one to the other until they settle.
        let mut s = a.nearest(b.at);
        let mut t = 0.;
        for _ in 0..4 {
            t = b.nearest(plus(a.at, a.along, s));
            s = a.nearest(plus(b.at, b.along, t));
        }
        let off = plus(plus(a.at, a.along, s), plus(b.at, b.along, t), -1.);
        let far = long(off);
        let at = |l: &Log, s: f64| {
            let k = (s + l.foot) / l.length * l.parts.len() as f64;
            l.parts[(k as usize).min(l.parts.len() - 1)].radius
        };
        let deep = at(a, s) + at(b, t) - far;
        if deep <= 0. || far < 1e-9 {
            continue;
        }
        let n = off.map(|v| v / far);
        let close = dot(plus(b.pace(t), a.pace(s), -1.), n);
        let size = (close + parts(deep, dt)) / (a.gives(s, n, 1.) + b.gives(t, n, 1.));
        if size <= 0. {
            continue;
        }
        logs[i].hit(s, n, size, 1.);
        logs[i].keep();
        let other = &mut logs[j];
        let was = (other.speed, other.spin);
        other.hit(t, n, -size, 1.);
        other.keep();
        if other.rests() {
            if other.quick() > 2. * SLOW {
                other.slow = 0.;
            } else {
                (other.speed, other.spin) = was;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const G: f64 = 9.81;
    fn run(
        log: Log,
        ground: impl Fn(f64, f64) -> [f64; 3],
        water: impl Fn(f64, f64) -> Option<[f64; 4]>,
        firm: &[Firm],
        ticks: u64,
    ) -> Log {
        let world = World {
            ground,
            water,
            size: [1000.; 2],
            gravity: G,
        };
        let mut logs = [log];
        for t in 0..ticks {
            let near = |_: &Log, _: f64| firm.iter().copied().enumerate().collect();
            step(&mut logs, &world, near, t, 0.1, |_| {});
        }
        let [log] = logs;
        log
    }
    fn lying(y: f64) -> Log {
        let mut log = Log::dead(4., 0.3, [500., y, 500.], [1., 0., 0.]);
        log.slow = 0.;
        log
    }

    #[test]
    fn floats_as_deep_as_its_weight_says_and_drifts_with_the_stream() {
        let log = run(
            lying(2.2),
            |_, _| [0.; 3],
            |_, _| Some([2., 2., 0., 0.8]),
            &[],
            400,
        );
        // 600 of 1000 under water.
        let t = (2. - log.at[1]) / 0.3 + 0.5;
        assert!((t * t * (3. - 2. * t) - 0.6).abs() < 0.02, "{t}");
        assert!((log.speed[2] - 0.8).abs() < 0.03, "{:?}", log.speed);
        assert!(log.along[1].abs() < 0.02);
    }
    #[test]
    fn falls_and_rests_on_ground_and_slides_on_a_slope_only_when_it_is_steep() {
        let log = run(lying(1.5), |_, _| [0.; 3], |_, _| None, &[], 60);
        assert!(log.rests() && (log.at[1] - 0.15).abs() < 0.02, "{log:?}");
        // Along the axis friction holds to a slope of 0.6.
        let hill = |k: f64| move |x: f64, _: f64| [k * (x - 500.), k, 0.];
        let place = |k: f64| {
            let at = [500., 0.15 * (1. + k * k).sqrt(), 500.];
            Log::dead(4., 0.3, at, [1., k, 0.])
        };
        let still = run(place(0.45), hill(0.45), |_, _| None, &[], 50);
        assert!((still.at[0] - 500.).abs() < 0.02, "{still:?}");
        let slid = run(place(0.75), hill(0.75), |_, _| None, &[], 20);
        // g (sin - 0.6 cos) for two seconds, less the first look around.
        let pulls = G * (0.75 - 0.6) / 1.25;
        let went = (500. - slid.at[0]) * 1.25;
        assert!(
            went > 0.7 * 0.5 * pulls * 4. && went < 1.1 * 0.5 * pulls * 4.,
            "{went}"
        );
    }
    #[test]
    fn a_stem_stops_it_and_it_swings_around_in_the_stream() {
        let post = Firm::Post {
            at: [501.2, 0., 505.],
            radius: 0.2,
            height: 20.,
        };
        let stream = |_: f64, _: f64| Some([2., 2., 0., 1.]);
        let log = run(lying(2.), |_, _| [0.; 3], stream, &[post], 100);
        let past = log.far([501.2, log.at[1], 505.]);
        assert!(past > 0.15, "went into the stem: {past}");
        assert!(log.along[2].abs() > 0.3, "did not swing: {:?}", log.along);
        assert!(log.speed[2] > 0. && log.at[2] < 512.);
    }
    #[test]
    fn a_stream_pushes_the_limbs_that_hang_in_it_under_a_dry_stem() {
        let mut tree = Tree::standing([500., 500.], 0., 24.);
        (tree.holds, tree.lean, tree.way) = (false, [1., 0.], [1., 0.]);
        let mut log = Log::felled(&tree);
        log.at[1] = 2.;
        // The water ends a metre below the stem.
        let push = |speed: f64| {
            let world = World {
                ground: |_: f64, _: f64| [-50., 0., 0.],
                water: |_: f64, _: f64| Some([1., 1., 0., speed]),
                size: [1000.; 2],
                gravity: G,
            };
            let (mut next, mut takes) = (log.clone(), 0.);
            let dt = 1e-4;
            next.part(&world, &[], dt, &mut |blow| {
                if let Blow::Drags(_, [_, z], _) = blow {
                    takes += z;
                }
            });
            assert!((takes + next.kg * next.speed[2]).abs() < 1e-9);
            next.kg * next.speed[2] / dt
        };
        let limbs: f64 = log.limbs().map(|l| l.area).sum();
        let whole = TWIGS * (CROWN - 1.) * tree.stem_kg();
        assert!((limbs / whole - 1.).abs() < 0.06, "{limbs} {whole}");
        // Limbs fold, so twice the speed pushes 2^1.5 times as hard.
        let [slow, fast] = [0.5, 1.].map(push);
        println!("{slow:.0} N at 0.5 m/s, {fast:.0} N at 1 m/s on {limbs:.0} m2");
        assert!((fast / slow - 2_f64.powf(1.5)).abs() < 0.01);
        assert!(fast > 0.02 * 500. * limbs && fast < 0.5 * 500. * limbs);
    }
    #[test]
    fn a_drifting_log_takes_from_the_stream_what_it_gets() {
        let mut log = lying(2.);
        let world = World {
            ground: |_: f64, _: f64| [0.; 3],
            water: |_: f64, _: f64| Some([2., 2., 0.3, 0.8]),
            size: [1000.; 2],
            gravity: G,
        };
        let mut takes = [0.; 2];
        log.part(&world, &[], 0.01, &mut |blow| {
            if let Blow::Drags(_, [x, z], _) = blow {
                takes = [takes[0] + x, takes[1] + z];
            }
        });
        // Half of it lies in the water, which moves along with it.
        let heavy = log.kg + 0.5 * log.kg / DEAD_KG_M3 * WATER_KG_M3;
        for (got, gave) in [(log.speed[0], takes[0]), (log.speed[2], takes[1])] {
            assert!(got > 0. && (got * heavy + gave).abs() < 1e-9);
        }
    }
    #[test]
    fn two_logs_share_their_momentum() {
        let mut logs = [lying(10.), lying(10.)];
        logs[1].at[2] = 500.35;
        logs[0].speed = [0., 0., 2.];
        logs[1].slow = -1.;
        for _ in 0..10 {
            for l in &mut logs {
                l.at = plus(l.at, l.speed, 0.01);
            }
            meet(&mut logs, 0, &[1], 0.01);
        }
        let sum = logs[0].speed[2] + logs[1].speed[2];
        assert!((sum - 2.).abs() < 1e-9 && logs[1].speed[2] >= logs[0].speed[2]);
        assert!(!logs[1].rests());
    }
    #[test]
    fn a_felled_tree_keeps_its_pose_its_mass_and_its_pace() {
        let mut tree = Tree::standing([500., 500.], 0., 24.);
        tree.fell([0.6, 0.8]);
        for _ in 0..400 {
            if tree.lean[0] > 0.7 {
                break;
            }
            tree.fall(|_, _| 0., G, 0.1);
        }
        let log = Log::felled(&tree);
        assert!(
            (log.kg / (CROWN * tree.stem_kg()) - 1.).abs() < 0.05,
            "{}",
            log.kg
        );
        // The foot stands still, the tip moves as far out as the stem is long.
        let [foot, tip] = [-log.foot, log.length - log.foot].map(|s| log.pace(s));
        assert!(long(foot) < 1e-9 && (long(tip) - tree.rate * 24.).abs() < 1e-9);
        assert!(tip[1] < 0. && tip[0] > 0.);
        let mut again = tree;
        log.pose(&mut again);
        for (a, b) in again
            .lean
            .iter()
            .chain(&again.way)
            .zip(tree.lean.iter().chain(&tree.way))
        {
            assert!((a - b).abs() < 1e-9);
        }
        // It comes to rest on flat ground, and fresh wood floats low.
        let rest = run(log.clone(), |_, _| [0.; 3], |_, _| None, &[], 200);
        assert!(
            rest.rests() && rest.along[1].abs() < 0.2,
            "{:?}",
            (rest.numbers(), rest.quick())
        );
        let mut wet = log;
        wet.at[1] += 1.;
        let wet = run(
            wet,
            |_, _| [-9., 0., 0.],
            |_, _| Some([0., 9., 0., 0.]),
            &[],
            600,
        );
        assert!(wet.at[1] < 0.2 && wet.at[1] > -1.5, "{:?}", wet.at);
    }
    #[test]
    fn a_save_holds_all_of_it() {
        let log = run(lying(3.), |_, _| [0.; 3], |_, _| None, &[], 4);
        let mut other = lying(0.);
        other.load(&log.numbers()).unwrap();
        assert_eq!(other.numbers(), log.numbers());
        let mut bad = log.numbers();
        bad[6] = 2.;
        assert!(other.load(&bad).is_none());
    }
}
