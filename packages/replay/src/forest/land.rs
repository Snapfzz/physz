//! The ground that a forest begins with: a river that winds down a valley. It is
//! authored, not grown, and sampled in metres, so the size of a cell does not
//! change the land. Only + - * / and square roots.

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
    /// Extent along x and z, m.
    pub size_m: [f64; 2],
}

/// Place, top and radius, m.
pub type Boulder = [f64; 4];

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
    fn spot(&self, x: f64, z: f64) -> Spot {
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
    pub fn boulders(&self) -> Vec<Boulder> {
        (0..self.boulders)
            .map(|i| {
                let p = |k| chance(self.seed ^ 0x5bd1, i, k);
                let z = p(0) * self.size_m[1];
                let radius = 0.6 + 1.1 * p(1) * p(1) * p(1);
                // Two of three lie in the river or on its banks.
                let x = if i % 3 < 2 {
                    self.middle(z) + (2. * p(2) - 1.) * 0.62 * self.width_m
                } else {
                    p(2) * self.size_m[0]
                };
                [
                    x,
                    self.spot(x, z).bed_m + radius * (0.35 + 0.4 * p(3)),
                    z,
                    radius,
                ]
            })
            .collect()
    }
    /// Ground with its boulders, as seen from the middle of a cell.
    pub fn lay(&self, x: f64, z: f64, boulders: &[Boulder]) -> Spot {
        let mut spot = self.spot(x, z);
        for &[a, top, b, radius] in boulders {
            let far = ((x - a) * (x - a) + (z - b) * (z - b)) / (radius * radius);
            if far < 1. {
                let stone = top - radius + radius * (1. - far).sqrt();
                let up = (stone - spot.bed_m).max(0.);
                spot.bed_m += up;
                spot.soil_m += up;
            }
        }
        spot
    }
}
