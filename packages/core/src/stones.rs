//! Stones that lie on, fall to, roll over and are carried across ground. Each is a
//! sphere in its forces and contacts, whatever its drawn shape. It lies in a pit
//! of its own size, and rolling out means climbing over the rim of that pit, so
//! what holds it follows from how deep it sits. Only + - * / and square roots.
use crate::surface::cbrt;
use std::f64::consts::PI;

pub const STONE_KG_M3: f64 = 2650.;
const WATER_KG_M3: f64 = 1000.;
/// Drag of rough natural stones, between 0.5 of a sphere and 1.2 of a cube. Lift
/// as Costa (1983) and later force balances of boulders take it.
const DRAG: f64 = 0.95;
const LIFT: f64 = 0.178;
/// A stone sinks this share of its radius between the smaller grains under it. It
/// then rolls out at 26 degrees, as large grains on a finer bed do.
pub const SINK: f64 = 0.1;
/// Loss while rolling over a bed of grains, as a share of the normal force.
const ROLLING: f64 = 0.15;
/// What is left of the speed of two stones, or of a stone and the ground.
const BOUNCE: f64 = 0.2;
const PARTS: usize = 10;
/// Numbers of a stone in a save.
pub const NUMBERS: usize = 14;
/// Slower than this for half a second, a stone comes to rest.
const SLOW: f64 = 0.03;
const REST: f64 = 5.;

#[derive(Clone, Copy, Debug)]
pub struct Stone {
    pub radius: f64,
    /// Middle, m, and velocity, m/s. y is up.
    pub at: [f64; 3],
    pub speed: [f64; 3],
    /// Unit quaternion x, y, z, w.
    pub turn: [f64; 4],
    /// Middle and depth of the pit it leaves.
    pub pit: [f64; 3],
    /// Ticks for which it was slow. Negative while it rests.
    pub slow: f64,
}

/// Water around a stone: level of its surface, depth, speed along x and z.
#[derive(Clone, Copy, Default)]
pub struct Around {
    pub level: f64,
    pub depth: f64,
    pub speed: [f64; 2],
}

/// Share of a sphere below `t` of its height. Exact for its volume and within a
/// twentieth for its face.
fn below(t: f64) -> f64 {
    let t = t.clamp(0., 1.);
    t * t * (3. - 2. * t)
}
fn dot(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Forces of water per kg of stone and of the water it drags along.
struct Push {
    /// Weight less buoyancy, m/s².
    weight: f64,
    /// Drag per relative speed squared, 1/m.
    drag: f64,
    lift: f64,
    stream: [f64; 2],
}

impl Stone {
    pub fn resting(radius: f64, x: f64, y: f64, z: f64, turn: [f64; 4]) -> Self {
        Self {
            radius,
            at: [x, y, z],
            speed: [0.; 3],
            turn,
            pit: [x, z, 0.],
            slow: -1.,
        }
    }
    /// What a save holds besides the radius.
    pub fn numbers(&self) -> [f64; NUMBERS] {
        let ([x, y, z], [u, v, w]) = (self.at, self.speed);
        let ([a, b, c, d], [e, f, g]) = (self.turn, self.pit);
        [x, y, z, u, v, w, a, b, c, d, e, f, g, self.slow]
    }
    /// None when no stone within `size` can be in this state.
    pub fn from(radius: f64, row: &[f64], size: [f64; 2]) -> Option<Self> {
        let &[x, y, z, u, v, w, a, b, c, d, e, f, g, slow] = row else {
            return None;
        };
        let long = a * a + b * b + c * c + d * d;
        let fits = row.iter().all(|v| v.is_finite())
            && (0. ..=size[0]).contains(&x)
            && (0. ..=size[1]).contains(&z)
            && [y, u, v, w].iter().all(|v| v.abs() < 1e4)
            && (long - 1.).abs() < 1e-6;
        fits.then_some(Self {
            radius,
            at: [x, y, z],
            speed: [u, v, w],
            turn: [a, b, c, d],
            pit: [e, f, g],
            slow,
        })
    }
    /// Give a horizontal impulse, N s. A stone buried to its middle or more stays.
    pub fn kick(&mut self, ground: f64, impulse: [f64; 2]) {
        if self.rests() {
            if ground >= self.at[1] {
                return;
            }
            self.wake(ground);
        }
        self.speed[0] += impulse[0] / self.mass_kg();
        self.speed[2] += impulse[1] / self.mass_kg();
    }
    /// See [`strikes`].
    pub fn strikes(&self) -> (f64, f64) {
        strikes(self.mass_kg(), dot(self.speed, self.speed).sqrt())
    }
    pub fn rests(&self) -> bool {
        self.slow < 0.
    }
    pub fn mass_kg(&self) -> f64 {
        4. / 3. * PI * self.radius * self.radius * self.radius * STONE_KG_M3
    }

    fn push(&self, water: Around, ground: f64, g: f64) -> Push {
        let r = self.radius;
        let low = self.at[1] - r;
        let wet = |level: f64| below((level - low) / (2. * r));
        if water.depth <= 0. || water.level <= low {
            return Push {
                weight: g,
                drag: 0.,
                lift: 0.,
                stream: [0.; 2],
            };
        }
        let under = wet(water.level);
        let face = (under - wet(ground)).max(0.);
        // Added mass of a sphere is half the water it displaces.
        let ratio = WATER_KG_M3 / STONE_KG_M3;
        let mass = 1. + 0.5 * ratio * under;
        // Water near the bed is slower than its mean over the depth. The mean of a
        // profile that grows with the sixth root of height, which is Manning's.
        let tall = (self.at[1] + r - ground).clamp(0., water.depth) / water.depth;
        let near = cbrt(tall.max(1e-6)).sqrt();
        let part = 0.375 * ratio / r * face / mass;
        Push {
            weight: g * (1. - ratio * under) / mass,
            drag: DRAG * part,
            lift: LIFT * part,
            stream: water.speed.map(|v| v * near),
        }
    }

    /// Whether water, slope or a missing footing sets a resting stone in motion.
    fn leaves(&self, water: Around, ground: [f64; 3], g: f64) -> bool {
        let r = self.radius;
        let deep = ground[0] + r - self.at[1];
        if deep < 0.5 * SINK * r {
            return true;
        }
        if deep >= r {
            return false;
        }
        let p = self.push(water, ground[0], g);
        let [u, v] = p.stream;
        let fast = (u * u + v * v).sqrt();
        let x = p.drag * fast * u - p.weight * ground[1];
        let z = p.drag * fast * v - p.weight * ground[2];
        let rim = (deep * (2. * r - deep)).sqrt();
        let down = (p.weight - p.lift * fast * fast).max(0.);
        x * x + z * z > (down * rim / (r - deep)) * (down * rim / (r - deep))
    }

    fn wake(&mut self, ground: f64) {
        let deep = ground + self.radius - self.at[1];
        self.pit = [self.at[0], self.at[2], deep.max(0.)];
        self.slow = 0.;
    }

    /// Height that carries the middle of the stone, and its slopes.
    fn seat(&self, ground: [f64; 3]) -> [f64; 3] {
        let (r, deep) = (self.radius, self.pit[2]);
        let mut seat = [ground[0] + (1. - SINK) * r, ground[1], ground[2]];
        if deep > SINK * r {
            let rim = (deep * (2. * r - deep)).sqrt();
            let (x, z) = (self.at[0] - self.pit[0], self.at[2] - self.pit[1]);
            let far = (x * x + z * z).sqrt();
            let left = rim - far;
            if left > 0. {
                let high = (r * r - left * left).sqrt();
                if high < (1. - SINK) * r {
                    seat[0] = ground[0] + high;
                    if far > 1e-9 {
                        seat[1] += left / high * x / far;
                        seat[2] += left / high * z / far;
                    }
                }
            }
        }
        seat
    }

    fn part(&mut self, water: Around, ground: [f64; 3], g: f64, dt: f64) {
        let p = self.push(water, ground[0], g);
        let before = self.speed;
        let [u, v] = [p.stream[0] - before[0], p.stream[1] - before[2]];
        let fast = (u * u + v * v).sqrt();
        let k = p.drag * fast * dt;
        self.speed[0] += k * u / (1. + k);
        self.speed[2] += k * v / (1. + k);
        self.speed[1] -= p.weight * dt;
        self.speed[1] /= 1. + p.drag * before[1].abs() * dt;
        let seat = self.seat(ground);
        if self.at[1] <= seat[0] + 1e-3 {
            self.speed[1] += p.lift * fast * fast * dt;
            let long = (1. + seat[1] * seat[1] + seat[2] * seat[2]).sqrt();
            let n = [-seat[1] / long, 1. / long, -seat[2] / long];
            let into = -dot(self.speed, n);
            if into > 0. {
                // A small part of a hard landing comes back.
                let back = if into > 0.5 { BOUNCE * into } else { 0. };
                for (a, n) in self.speed.iter_mut().zip(n) {
                    *a += (into + back) * n;
                }
                let across = dot(before, n);
                // Rolling takes up two parts in seven of what speeds it up.
                for ((a, b), n) in self.speed.iter_mut().zip(before).zip(n) {
                    let slid = b - across * n;
                    if back == 0. {
                        *a = slid + (*a - slid) * 5. / 7.;
                    }
                }
                let along = dot(self.speed, self.speed).sqrt();
                let lost = ROLLING * into;
                let keep = if along > lost { 1. - lost / along } else { 0. };
                self.speed = self.speed.map(|a| a * keep);
                self.roll(n, dt);
            }
        }
        for (a, v) in self.at.iter_mut().zip(self.speed) {
            *a += v * dt;
        }
    }

    /// Turn as a sphere does that rolls without slipping on a plane with normal `n`.
    fn roll(&mut self, n: [f64; 3], dt: f64) {
        let [u, v, w] = self.speed.map(|a| 0.5 * a * dt / self.radius);
        let [a, b, c] = [
            n[1] * w - n[2] * v,
            n[2] * u - n[0] * w,
            n[0] * v - n[1] * u,
        ];
        let [x, y, z, s] = self.turn;
        let q = [
            x + a * s + b * z - c * y,
            y + b * s + c * x - a * z,
            z + c * s + a * y - b * x,
            s - a * x - b * y - c * z,
        ];
        let long = (q.iter().map(|v| v * v).sum::<f64>()).sqrt();
        self.turn = q.map(|v| v / long);
    }
}

/// Speed that a stone of `kg` leaves the water with that it falls into at `speed`, m/s,
/// and the mass of that water, kg: half of what a sphere of its size displaces. The two
/// share their momentum (von Karman 1929).
pub fn strikes(kg: f64, speed: f64) -> (f64, f64) {
    let water = 0.5 * kg * WATER_KG_M3 / STONE_KG_M3;
    (speed * kg / (kg + water), water)
}

/// Let `seconds` pass. `ground` gives height and slopes at a place, `around` the
/// water at a stone. Stones stay between 0 and `size`. Returns those that moved.
pub fn step(
    stones: &mut [Stone],
    ground: impl Fn(f64, f64) -> [f64; 3],
    around: impl Fn(&Stone) -> Around,
    size: [f64; 2],
    gravity: f64,
    seconds: f64,
) -> Vec<usize> {
    let mut moving: Vec<(usize, Around, Vec<usize>)> = Vec::new();
    for (i, s) in stones.iter_mut().enumerate() {
        let under = ground(s.at[0], s.at[2]);
        // Most stones lie buried to their middle and need no look at the water.
        if s.rests() && under[0] >= s.at[1] {
            continue;
        }
        let water = around(s);
        if s.rests() && s.leaves(water, under, gravity) {
            s.wake(under[0]);
        }
        if !s.rests() {
            moving.push((i, water, Vec::new()));
        }
    }
    // Stones that one can meet in this step. A blow may double the fastest speed.
    let quick = |s: &Stone| dot(s.speed, s.speed).sqrt();
    let fastest = moving
        .iter()
        .map(|m| quick(&stones[m.0]))
        .fold(1., f64::max);
    let beside = |stones: &[Stone], i: usize| -> Vec<usize> {
        let s = &stones[i];
        let meets = |&j: &usize| {
            let o = &stones[j];
            let gap = [0, 1, 2].map(|a| s.at[a] - o.at[a]);
            let near = s.radius + o.radius + 4. * fastest * seconds;
            j != i && dot(gap, gap) < near * near
        };
        (0..stones.len()).filter(meets).collect()
    };
    for (i, _, near) in &mut moving {
        *near = beside(stones, *i);
    }
    let dt = seconds / PARTS as f64;
    for _ in 0..PARTS {
        let mut k = 0;
        while k < moving.len() {
            let (i, water) = (moving[k].0, moving[k].1);
            let nearby = std::mem::take(&mut moving[k].2);
            let turn = k;
            k += 1;
            let mut woken = Vec::new();
            let mut s = stones[i];
            s.part(water, ground(s.at[0], s.at[2]), gravity, dt);
            for (a, k) in [(0, 0), (2, 1)] {
                if !(s.radius..=size[k] - s.radius).contains(&s.at[a]) {
                    s.at[a] = s.at[a].clamp(s.radius, size[k] - s.radius);
                    s.speed[a] = 0.;
                }
            }
            for &j in &nearby {
                let other = &mut stones[j];
                let near = s.radius + other.radius;
                let gap = [0, 1, 2].map(|a| s.at[a] - other.at[a]);
                let far = dot(gap, gap);
                if far >= near * near || far == 0. {
                    continue;
                }
                let far = far.sqrt();
                let n = gap.map(|a| a / far);
                let [a, mut b] = [s.mass_kg(), other.mass_kg()];
                let meet = -(0..3)
                    .map(|k| (s.speed[k] - other.speed[k]) * n[k])
                    .sum::<f64>();
                let blow = (1. + if meet > 0.5 { BOUNCE } else { 0. }) * meet;
                if other.rests() {
                    // A stone deep in its pit, or one that is hardly touched, stays.
                    let under = ground(other.at[0], other.at[2])[0];
                    let deep = under + other.radius - other.at[1];
                    if deep < other.radius && blow * a / (a + b) > SLOW {
                        other.wake(under);
                        woken.push(j);
                    } else {
                        b = f64::INFINITY;
                    }
                }
                let [mine, its] = if b == f64::INFINITY {
                    [1., 0.]
                } else {
                    [b / (a + b), a / (a + b)]
                };
                let apart = 0.5 * (near - far);
                for (k, n) in n.into_iter().enumerate() {
                    s.at[k] += apart * mine * n;
                    other.at[k] -= apart * its * n;
                    if meet > 0. {
                        s.speed[k] += blow * mine * n;
                        other.speed[k] -= blow * its * n;
                    }
                }
            }
            moving[turn].2 = nearby;
            let seat = s.seat(ground(s.at[0], s.at[2]));
            s.at[1] = s.at[1].max(seat[0]);
            stones[i] = s;
            for j in woken {
                moving.push((j, Around::default(), beside(stones, j)));
            }
        }
    }
    for &(i, water, _) in &moving {
        let s = &mut stones[i];
        let under = ground(s.at[0], s.at[2]);
        let slow = dot(s.speed, s.speed) < SLOW * SLOW;
        s.slow = if slow { s.slow + 1. } else { 0. };
        if s.slow >= REST && !s.leaves(water, under, gravity) {
            s.slow = -1.;
            s.speed = [0.; 3];
        }
    }
    moving.into_iter().map(|(i, ..)| i).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    const G: f64 = 9.81;
    const SIZE: [f64; 2] = [1000.; 2];
    fn lying(r: f64) -> Stone {
        Stone::resting(r, 500., (1. - SINK) * r, 500., [0., 0., 0., 1.])
    }

    #[test]
    fn water_moves_a_stone_near_the_speed_seen_in_floods() {
        // Costa's mean speed at which floods moved boulders, 0.27 d^0.40 with d in
        // mm, as the CSDMS manual gives it.
        for d in [0.1_f64, 0.3, 0.6, 1.2] {
            let stone = lying(d / 2.);
            let mut u = 0.;
            let depth = 2. * d;
            while !stone.leaves(
                Around {
                    level: depth,
                    depth,
                    speed: [u, 0.],
                },
                [0.; 3],
                G,
            ) {
                u += 0.01;
            }
            let costa = 0.27 * (1000. * d).powf(0.40);
            println!("{d} m moves at {u:.2} m/s, Costa {costa:.2}");
            assert!((0.6..1.4).contains(&(u / costa)));
        }
    }

    #[test]
    fn rolls_down_a_slope_as_a_sphere_does() {
        let slope = 0.6_f64;
        let ground = |x: f64, _| [-slope * (x - 500.), -slope, 0.];
        let long = (1. + slope * slope).sqrt();
        let mut s = [lying(0.3)];
        s[0].at[1] = 0.9 * 0.3;
        for _ in 0..20 {
            step(&mut s, ground, |_| Around::default(), SIZE, G, 0.1);
        }
        let v = dot(s[0].speed, s[0].speed).sqrt();
        // Two parts in seven go into its spin, and rolling costs a share of the weight.
        let expected = 2. * G * (5. / 7. * slope - ROLLING) / long;
        println!("{v:.2} m/s after 2 s, expected {expected:.2}");
        assert!((v / expected - 1.).abs() < 0.03);
        assert!((s[0].turn.iter().map(|q| q * q).sum::<f64>() - 1.).abs() < 1e-12);
    }

    #[test]
    fn stays_in_its_pit_falls_without_ground_and_hits_others() {
        let flat = |_, _| [0.; 3];
        let dry = |_: &Stone| Around::default();
        let mut deep = lying(0.5);
        deep.at[1] = -0.1;
        let mut s = [deep];
        assert!(step(&mut s, flat, dry, SIZE, G, 0.1).is_empty());
        // The ground under it is gone.
        for _ in 0..60 {
            step(&mut s, |_, _| [-3., 0., 0.], dry, SIZE, G, 0.1);
        }
        assert!((s[0].at[1] - (0.45 - 3.)).abs() < 1e-3 && s[0].rests());
        // One stone hits another of the same size, and momentum passes over.
        let (mut a, mut b) = (lying(0.3), lying(0.3));
        a.at[0] = 499.35;
        a.wake(0.);
        a.speed = [2., 0., 0.];
        b.at[0] = 500.;
        let mut s = [a, b];
        step(&mut s, flat, dry, SIZE, G, 0.1);
        println!("{:?} {:?}", s[0].speed, s[1].speed);
        assert!(s[1].speed[0] > 0.8 && s[0].speed[0] < s[1].speed[0]);
        for _ in 0..200 {
            step(&mut s, flat, dry, SIZE, G, 0.1);
        }
        assert!(s.iter().all(Stone::rests));
        assert!(s[1].at[0] - s[0].at[0] >= 0.6 - 1e-6);
    }
}
