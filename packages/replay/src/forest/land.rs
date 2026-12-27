//! The ground that a forest begins with: a river that winds down a valley. It is
//! authored, not grown, and sampled in metres, so the size of a cell does not
//! change the land. Only + - * / and square roots.
use physz_core::stones::{SINK, Stone};
use physz_core::trees::Tree;
use physz_core::wood::Log;

pub struct Shape {
    pub seed: u32,
    /// Fall of the valley, m/m.
    pub fall: f64,
    pub width_m: f64,
    pub depth_m: f64,
    /// Flat ground on each side of the river, m.
    pub plain_m: f64,
    pub relief_m: f64,
    /// Depth to the rock on the hills and in the valley, m.
    pub soil_m: [f64; 2],
    pub boulders: usize,
    pub stones: usize,
    pub trees: usize,
    /// Fallen logs and branches, of which one in ten is a log.
    pub wood: usize,
    /// Extent along x and z, m.
    pub size_m: [f64; 2],
}

pub struct Spot {
    pub bed_m: f64,
    pub soil_m: f64,
    /// Distance from the middle of the river in half widths.
    pub off: f64,
}

fn hash(seed: u32, x: i64, z: i64) -> u32 {
    let mut h = seed ^ (x as u32).wrapping_mul(0x9e37_79b1) ^ (z as u32).wrapping_mul(0x85eb_ca77);
    for k in [0x7feb_352d_u32, 0x846c_a68b] {
        h = (h ^ (h >> 15)).wrapping_mul(k);
    }
    h ^ (h >> 16)
}
/// From 0 to 1.
fn chance(seed: u32, i: usize, k: i64) -> f64 {
    f64::from(hash(seed, i as i64, k)) / f64::from(u32::MAX)
}
fn ease(t: f64) -> f64 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}

/// Gradient noise, about -1 to 1.
fn noise(seed: u32, x: f64, z: f64) -> f64 {
    let (i, j) = (x.floor(), z.floor());
    let (u, v) = (x - i, z - j);
    let corner = |a: i64, b: i64| {
        let h = hash(seed, i as i64 + a, j as i64 + b);
        let part = |h: u32| f64::from(h & 1023) / 511.5 - 1.;
        part(h) * (u - a as f64) + part(h >> 10) * (v - b as f64)
    };
    let fade = |t: f64| t * t * t * (t * (t * 6. - 15.) + 10.);
    let (s, t) = (fade(u), fade(v));
    let top = corner(0, 0) * (1. - s) + corner(1, 0) * s;
    let low = corner(0, 1) * (1. - s) + corner(1, 1) * s;
    1.6 * (top * (1. - t) + low * t)
}

impl Shape {
    fn wave(&self, k: u32, x: f64, z: f64, metres: f64) -> f64 {
        noise(self.seed.wrapping_add(k * 101), x / metres, z / metres)
    }
    /// Middle of the river at `z`.
    fn middle(&self, z: f64) -> f64 {
        0.5 * self.size_m[0]
            + 0.15 * self.size_m[0] * self.wave(1, 0.5, z, 105.)
            + 0.03 * self.size_m[0] * self.wave(2, 0.5, z, 38.)
    }
    /// The ground without its stones.
    pub fn spot(&self, x: f64, z: f64) -> Spot {
        let middle = self.middle(z);
        let lean = 0.5 * (self.middle(z + 1.) - self.middle(z - 1.));
        let bend = self.middle(z + 4.) + self.middle(z - 4.) - 2. * middle;
        let across = (x - middle) / (1. + lean * lean).sqrt();
        let half = 0.5 * self.width_m * (1. + 0.28 * self.wave(3, 0.5, z, 17.));
        let off = across / half;
        let level = self.fall * (self.size_m[1] - z);
        // Pools and riffles, and a river that digs at the outside of its bends.
        let dig = self.depth_m * (1. + 0.3 * self.wave(4, 0.5, z, 21.));
        let tilt = (-0.9 * bend).clamp(-0.6, 0.6);
        let channel = dig * (1. - off * off).max(0.) * (1. + tilt * off);
        let beyond = across.abs() - half;
        let bank = ease(beyond / 3.);
        let plain = self.plain_m * (1. + 0.75 * self.wave(5, z / 60. + across.signum(), z, 60.));
        let climb = ease((beyond - plain) / (0.36 * self.size_m[0]));
        let gully = self.wave(6, x, z, 34.).abs();
        let hill = climb
            * self.relief_m
            * (0.8 + 0.35 * self.wave(7, x, z, 90.) + 0.22 * ease(3. * gully));
        let small = 0.55 * self.wave(8, x, z, 23.)
            + 0.22 * self.wave(9, x, z, 9.)
            + 0.1 * self.wave(10, x, z, 3.7);
        let cobble = 0.07 * self.wave(11, x, z, 2.3);
        let bed = level - channel
            + cobble * (1. - bank)
            + bank * (0.25 + 0.02 * beyond.max(0.) + small)
            + hill;
        let [thin, thick] = self.soil_m;
        let soil = thick + (thin - thick) * ease(3. * climb);
        Spot {
            bed_m: bed,
            soil_m: soil * (1. + 0.15 * self.wave(12, x, z, 19.)),
            off,
        }
    }
    /// Trees on dry ground beside the river, each a few metres from the next.
    pub fn trees(&self, ground: impl Fn(f64, f64) -> f64) -> Vec<Tree> {
        let mut grown: Vec<Tree> = Vec::new();
        for i in 0..8 * self.trees {
            let p = |k| chance(self.seed ^ 0x3a77, i, k);
            let [x, z] = [p(0) * self.size_m[0], p(1) * self.size_m[1]];
            let foot = ground(x, z);
            let off = (x - self.middle(z)).abs();
            let above = foot - self.fall * (self.size_m[1] - z);
            let young = p(2) < 0.24;
            let apart = if young { 1.6 } else { 3.1 };
            let crowded = |t: &Tree| {
                let (a, b) = (t.at[0] - x, t.at[1] - z);
                a * a + b * b < apart * apart
            };
            if off < 0.62 * self.width_m
                || above < 0.3
                || (off < 1.2 * self.width_m && p(3) < 0.4)
                || grown.iter().any(crowded)
            {
                continue;
            }
            let height = if young {
                1.5 + 5. * p(4)
            } else {
                19. + 11. * p(4)
            };
            grown.push(Tree::standing([x, z], foot, height));
            if grown.len() == self.trees {
                break;
            }
        }
        grown
    }
    /// Dead wood on the dry ground beside the river, clear of the trees and stones.
    pub fn wood(
        &self,
        ground: impl Fn(f64, f64) -> f64,
        trees: &[Tree],
        stones: &[Stone],
    ) -> Vec<Log> {
        let mut laid: Vec<Log> = Vec::new();
        for i in 0..8 * self.wood {
            if laid.len() == self.wood {
                break;
            }
            let p = |k| chance(self.seed ^ 0x71c9, i, k);
            let big = laid.len() * 10 < self.wood;
            let [length, width] = if big {
                [2.5 + 4.5 * p(0), 0.22 + 0.3 * p(1)]
            } else {
                [0.6 + 1.6 * p(0), 0.03 + 0.06 * p(1)]
            };
            let z = p(2) * self.size_m[1];
            let side = if p(3) < 0.5 { -1. } else { 1. };
            let x = self.middle(z) + side * (0.62 * self.width_m + 24. * p(4));
            let (a, b) = (2. * p(5) - 1., 2. * p(6) - 1.);
            let flat = (a * a + b * b).sqrt().max(1e-3);
            let (a, b) = (a / flat, b / flat);
            let reach = 0.5 * length;
            let ends = [-1., 1.].map(|k| [x + k * reach * a, z + k * reach * b]);
            let inside = |[x, z]: [f64; 2]| {
                (1. ..self.size_m[0] - 1.).contains(&x) && (1. ..self.size_m[1] - 1.).contains(&z)
            };
            if !ends.into_iter().all(inside) {
                continue;
            }
            let [low, high] = ends.map(|[x, z]| ground(x, z));
            let y = 0.5 * (low + high) + 0.5 * width;
            let log = Log::dead(
                length,
                width,
                [x, y, z],
                [a * length, high - low, b * length],
            );
            let above = |t: &Tree| log.far([t.at[0], y, t.at[1]]) > t.width;
            let clear = |s: &Stone| log.far(s.at) > s.radius;
            let apart = |o: &Log| {
                let d = [0, 1, 2].map(|k| o.at[k] - log.at[k]);
                let near = 0.5 * (o.length + length);
                !big || d[0] * d[0] + d[1] * d[1] + d[2] * d[2] > near * near
            };
            if low.min(high) - self.fall * (self.size_m[1] - z) > 0.2
                && trees.iter().all(above)
                && stones.iter().all(clear)
                && laid.iter().all(apart)
            {
                laid.push(log);
            }
        }
        laid
    }
    /// Boulders and stones as they lie on `ground`, the larger ones first. One that
    /// would cut into another is left out.
    pub fn stones(&self, ground: impl Fn(f64, f64) -> f64) -> Vec<Stone> {
        let mut laid: Vec<Stone> = Vec::new();
        for i in 0..self.boulders + self.stones {
            let big = i < self.boulders;
            let p = |k| chance(self.seed ^ 0x5bd1, i, k);
            let z = p(0) * self.size_m[1];
            let radius = if big {
                0.6 + 1.1 * p(1) * p(1) * p(1)
            } else {
                0.08 + 0.38 * p(1) * p(1) * p(1)
            };
            // Two of three boulders lie in the river or on its banks, and every stone.
            let x = if !big {
                self.middle(z) + (p(2) + p(4) - 1.) * self.width_m
            } else if i % 3 < 2 {
                self.middle(z) + (2. * p(2) - 1.) * 0.62 * self.width_m
            } else {
                p(2) * self.size_m[0]
            };
            // Boulders sit deep. Of the stones some lie loose and some are half buried.
            let deep = if big {
                1.65 - 0.4 * p(3)
            } else {
                SINK + 1.2 * p(3) * p(3)
            };
            let half = (1. - p(5) * p(5)).sqrt();
            let turn = [0., p(5), 0., half];
            let y = ground(x, z) + radius * (1. - deep);
            let stone = Stone::resting(radius, x, y, z, turn);
            let clear = |o: &Stone| {
                let d = [0, 1, 2].map(|k| o.at[k] - stone.at[k]);
                let near = o.radius + radius;
                d[0] * d[0] + d[1] * d[1] + d[2] * d[2] > near * near
            };
            if (radius..self.size_m[0] - radius).contains(&x)
                && (radius..self.size_m[1] - radius).contains(&z)
                && laid.iter().all(clear)
            {
                laid.push(stone);
            }
        }
        laid
    }
}
