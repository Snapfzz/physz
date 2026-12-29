//! Air over ground and between trees, in cubic cells that follow the ground. Slow
//! flow that keeps its volume, driven by its own weight and by the wind above, and
//! held back by leaves. It carries warmth, vapour and mist. The sides wrap around, so
//! the land beyond is more of the same. Eddies below a cell mix after Smagorinsky
//! (1963) and Lilly (1962). Only + - * / and square roots.
use crate::light::{AIR, CP, GROUND, LATENT, full, wheel};
use crate::surface::cbrt;

/// Warmth that the lift of the air refers to, K.
const EVEN_K: f64 = 290.;
/// Drag of leaves, per area of one side.
const DRAG: f64 = 0.2;
const EDDY: f64 = 0.17;
/// Drops in a m³ of mist. Fewer drops are larger and fall faster.
const DROPS: f64 = 1e8;
/// Radius of the drops in so much mist, m.
pub fn drop_m(kg_m3: f64) -> f64 {
    cbrt(kg_m3 / (DROPS * 4. / 3. * std::f64::consts::PI * 1000.))
}
/// Air crosses at most this share of a cell in one step.
const COURANT: f64 = 0.85;
/// Share of the speed on the faces that is taken from the middles each second. It
/// removes ripples of two cells that the middles do not see.
const RIPPLE: f64 = 0.02;

/// Rows run along +z, columns along +x, layers upwards.
pub struct Room<'a> {
    pub columns: usize,
    pub rows: usize,
    pub cell_m: f64,
    pub gravity: f64,
    /// Height of the ground under each column of cells, m, without the fall of the whole
    /// land, which has no end when the sides wrap.
    pub land_m: &'a [f64],
    /// Leaf area, one side, in each cell, 1/m.
    pub leaves: &'a [f64],
}
impl Room<'_> {
    /// Cooling of rising air, K/m.
    pub fn lapse(&self) -> f64 {
        self.gravity / CP
    }
    fn layers(&self) -> usize {
        self.leaves.len() / self.land_m.len()
    }
    /// Height of the middle of a cell, m.
    pub fn height(&self, i: usize) -> f64 {
        let n = self.land_m.len();
        self.land_m[i % n] + ((i / n) as f64 + 0.5) * self.cell_m
    }
}

/// The air above the lid.
#[derive(Clone, Copy)]
pub struct Above {
    pub wind: [f64; 2],
    /// Warmth it would have at height 0, K, and its vapour, kg/kg.
    pub heat: f64,
    pub damp: f64,
}

/// Speed through the face towards +x, towards +z and upwards, m/s. Warmth that the air
/// would have at height 0, K. Vapour and mist, kg/kg.
pub struct Air {
    pub parts: [Vec<f64>; 6],
    pressure: Pressure,
    mid: [Vec<f64>; 3],
    next: [Vec<f64>; 6],
    mixing: Vec<f64>,
}

/// Solves for the pressure that keeps volume, wave by wave along x and z.
struct Pressure {
    /// Waves along x by cell and by wave, and along z by wave.
    along: [Vec<f64>; 2],
    across: Vec<f64>,
    /// Upper factor and divisor of the column of each wave.
    upper: Vec<f64>,
    under: Vec<f64>,
    p: Vec<f64>,
    spare: Vec<f64>,
}

/// Rows of an orthonormal set of waves over `n` cells, and their stiffness.
fn waves(n: usize) -> (Vec<f64>, Vec<f64>) {
    let mut table = vec![0.; n * n];
    let mut stiff = vec![0.; n];
    for m in 0..n {
        let f = m.div_ceil(2);
        stiff[m] = 2. - 2. * wheel(f as f64 / n as f64)[1];
        let size = if m == 0 || 2 * f == n { 1. } else { 2. };
        for c in 0..n {
            let [s, k] = wheel((f * c % n) as f64 / n as f64);
            table[m * n + c] = (size / n as f64).sqrt()
                * if m % 2 == 1 {
                    k
                } else if m == 0 {
                    1.
                } else {
                    s
                };
        }
    }
    // An even n ends with the cosine of the shortest wave. Its sine is zero.
    (table, stiff)
}

impl Pressure {
    fn new(w: usize, rows: usize, layers: usize) -> Self {
        let ((along, a), (across, b)) = (waves(w), waves(rows));
        let n = w * rows;
        let mut upper = vec![0.; n * layers];
        let mut under = vec![0.; n * layers];
        for i in 0..n {
            let mut before = 0.;
            for k in 0..layers {
                let ends = f64::from(k > 0) + f64::from(k + 1 < layers);
                // The mean pressure is free. Hold it at the ground.
                let pin = f64::from(i == 0 && k == 0);
                let d = a[i % w] + b[i / w] + ends + pin - before;
                under[k * n + i] = 1. / d;
                before = 1. / d;
                upper[k * n + i] = before;
            }
        }
        Self {
            along: [
                (0..w * w).map(|i| along[i % w * w + i / w]).collect(),
                along,
            ],
            across,
            upper,
            under,
            p: vec![0.; n * layers],
            spare: vec![0.; n * layers],
        }
    }
    /// Into waves, or back.
    fn turn(&mut self, w: usize, back: bool) {
        let rows = self.across.len().isqrt();
        for (p, spare) in self
            .p
            .chunks_exact_mut(w * rows)
            .zip(self.spare.chunks_exact_mut(w * rows))
        {
            spare.fill(0.);
            for (from, to) in p.chunks_exact(w).zip(spare.chunks_exact_mut(w)) {
                for (x, wave) in from
                    .iter()
                    .zip(self.along[usize::from(back)].chunks_exact(w))
                {
                    to.iter_mut().zip(wave).for_each(|(t, v)| *t += x * v);
                }
            }
            p.fill(0.);
            for m in 0..rows {
                for r in 0..rows {
                    let f = self.across[m * rows + r];
                    let (to, from) = if back { (r, m) } else { (m, r) };
                    let from = &spare[from * w..from * w + w];
                    p[to * w..to * w + w]
                        .iter_mut()
                        .zip(from)
                        .for_each(|(t, v)| *t += f * v);
                }
            }
        }
    }
    /// `p` holds what flows out of each cell and leaves with the pressure over it.
    fn solve(&mut self, w: usize, n: usize) {
        self.turn(w, false);
        let layers = self.p.len() / n;
        for k in 0..layers {
            let (low, here) = self.p.split_at_mut(k * n);
            let below = (k > 0).then(|| &low[(k - 1) * n..]);
            for i in 0..n {
                let more = below.map_or(0., |b| b[i]);
                here[i] = (more - here[i]) * self.under[k * n + i];
            }
        }
        for k in (0..layers - 1).rev() {
            let (here, up) = self.p.split_at_mut((k + 1) * n);
            for i in 0..n {
                here[k * n + i] += self.upper[k * n + i] * up[i];
            }
        }
        self.turn(w, true);
    }
}

/// What passes the faces of a row, from `a` to `b`, with `far` behind `a` and `past`
/// beyond `b`. The value on a face comes from upstream with the slope of van Leer (1977)
/// that makes no new high or low.
fn faces(share: &[f64], mixes: [&[f64]; 2], cells: [&[f64]; 4], c: f64, d: f64, out: &mut [f64]) {
    let w = out.len();
    let ([k, l], [far, a, b, past]) = (mixes.map(|m| &m[..w]), cells.map(|r| &r[..w]));
    let share = &share[..w];
    for x in 0..w {
        let q = c * share[x];
        // No branches here: the way of the flow changes too often to be guessed.
        let (v, w) = (a[x], b[x]);
        let (step, back, on) = (w - v, v - far[x], w - past[x]);
        let with = q > 0.;
        let from = if with { v } else { w };
        let before = if with { back } else { on };
        let ahead = if with { step } else { -step };
        let (m, n) = (before.abs(), ahead.abs());
        let small = if m < n { m } else { n };
        let mean = 0.25 * (before + ahead).abs();
        let small = if small < mean { small } else { mean };
        let slope = if before * ahead > 0. { small } else { 0. }.copysign(ahead);
        out[x] = q * (from + (1. - q.abs()) * slope) - 0.5 * d * (k[x] + l[x]) * step;
    }
}

impl Air {
    pub fn new(columns: usize, rows: usize, layers: usize) -> Self {
        let zero = || vec![0.; columns * rows * layers];
        Self {
            parts: std::array::from_fn(|_| zero()),
            pressure: Pressure::new(columns, rows, layers),
            mid: std::array::from_fn(|_| zero()),
            next: std::array::from_fn(|_| zero()),
            mixing: zero(),
        }
    }

    /// Speed of the air in the middle of a cell, m/s.
    pub fn speed(&self, room: &Room, i: usize) -> [f64; 3] {
        let (w, n) = (room.columns, room.land_m.len());
        let (r, c) = (i % n / w, i % w);
        let west = if c == 0 { i + w - 1 } else { i - 1 };
        let north = if r == 0 { i + n - w } else { i - w };
        let [u, v, up, ..] = &self.parts;
        let below = if i < n { 0. } else { up[i - n] };
        [
            0.5 * (u[west] + u[i]),
            0.5 * (v[north] + v[i]),
            0.5 * (below + up[i]),
        ]
    }

    /// Lift of a cell against the air above the lid, m/s². Measured against anything else
    /// the fall of the whole land would drive a wind of its own.
    fn lift(&self, g: f64, above: &Above, i: usize) -> f64 {
        let [_, _, _, heat, damp, mist] = &self.parts;
        let light = heat[i] * (1. + 0.61 * damp[i] - mist[i]);
        g * (light / (above.heat * (1. + 0.61 * above.damp)) - 1.)
    }

    /// Let the air move for `seconds`. Returns what went up through the lid per area of
    /// a cell: warmth in K m, vapour and mist in m.
    pub fn flow(&mut self, room: &Room, above: Above, seconds: f64) -> [f64; 3] {
        let steps = self.steps(room, seconds);
        let mut out = [0.; 3];
        for _ in 0..steps as usize {
            let up = self.pass(room, above, seconds / steps);
            for (sum, v) in out.iter_mut().zip(up) {
                *sum += v;
            }
        }
        out
    }
    /// Whole number of passes that the air as it moves now needs for `seconds`.
    pub fn steps(&self, room: &Room, seconds: f64) -> f64 {
        let most = (0..self.parts[0].len()).fold(0_f64, |m, i| {
            m.max(self.speed(room, i).iter().map(|v| v.abs()).sum())
        });
        (most * seconds / (COURANT * room.cell_m))
            .ceil()
            .clamp(1., 32.)
    }

    /// One pass of [`Air::flow`].
    pub fn pass(&mut self, room: &Room, above: Above, dt: f64) -> [f64; 3] {
        let (w, rows, dx, g) = (room.columns, room.rows, room.cell_m, room.gravity);
        let (n, layers) = (w * rows, room.layers());
        for i in 0..n * layers {
            let s = self.speed(room, i);
            for (mid, v) in self.mid.iter_mut().zip(s) {
                mid[i] = v;
            }
        }
        // What the air above the lid is like, for each of the six.
        let lid = [above.wind[0], above.wind[1], 0., above.heat, above.damp, 0.];
        self.mix(room, &lid, dt);
        let mut out = [0.; 3];
        for (part, &over) in lid.iter().enumerate() {
            // Clear air has no mist to move.
            if part == 5 && self.parts[5].iter().all(|&m| m == 0.) {
                self.next[5].fill(0.);
                continue;
            }
            let from = if part < 3 {
                &self.mid[part]
            } else {
                &self.parts[part]
            };
            let to = &mut self.next[part];
            to.copy_from_slice(from);
            let left = carry(
                [w, rows],
                dt / dx,
                dt / (dx * dx),
                &self.parts,
                &self.mixing,
                from,
                over,
                to,
            );
            if part >= 3 {
                out[part - 3] = left * dx;
            }
        }
        for part in 3..6 {
            std::mem::swap(&mut self.parts[part], &mut self.next[part]);
        }
        // Leaves and the ground hold the air back.
        for i in 0..n * layers {
            let [a, b, c] = [0, 1, 2].map(|p| self.next[p][i]);
            let speed = (a * a + b * b + c * c).sqrt();
            let mut hold = DRAG * room.leaves[i];
            if i < n {
                hold += GROUND / dx;
            }
            let keep = 1. / (1. + hold * speed * dt);
            for part in 0..3 {
                self.next[part][i] *= keep;
            }
        }
        // The change in the middles goes to the faces. So does the weight of the air,
        // also along the ground where that slopes.
        let lift: Vec<f64> = (0..n * layers).map(|i| self.lift(g, &above, i)).collect();
        let land = room.land_m;
        for i in 0..n * layers {
            let (r, c) = (i % n / w, i % w);
            let j = i % n;
            let east = if c + 1 == w { i + 1 - w } else { i + 1 };
            let south = if r + 1 == rows { i + w - n } else { i + w };
            let up = if i + n < n * layers {
                Some(i + n)
            } else {
                None
            };
            let faces = [
                (Some(east), (land[east % n] - land[j]) / dx),
                (Some(south), (land[south % n] - land[j]) / dx),
                (up, 1.),
            ];
            for (part, (to, slope)) in faces.into_iter().enumerate() {
                let Some(to) = to else {
                    self.parts[part][i] = 0.;
                    continue;
                };
                let was = 0.5 * (self.mid[part][i] + self.mid[part][to]);
                let new = 0.5 * (self.next[part][i] + self.next[part][to]);
                let v = &mut self.parts[part][i];
                *v +=
                    new - was + RIPPLE * dt * (was - *v) + slope * dt * 0.5 * (lift[i] + lift[to]);
            }
        }
        self.settle_volume(w, n);
        out
    }

    /// A new wind arrives with the air from the land upwind, which has the same wood on
    /// it, in the time that it needs to cross the room. Above plants `tall` m high it
    /// grows with the cube root of the height over 0.7 of theirs, up to `wind` at the
    /// lid. The air between the plants is left to the eddies.
    pub fn arrive(&mut self, room: &Room, wind: [f64; 2], tall: f64, seconds: f64) {
        let (dx, n) = (room.cell_m, room.land_m.len());
        let layers = room.layers();
        let up = |k: usize| (k as f64 + 0.5) * dx - 0.7 * tall;
        for k in (0..layers).filter(|&k| (k as f64 + 0.5) * dx > tall) {
            let share = cbrt(up(k) / up(layers - 1));
            let range = k * n..(k + 1) * n;
            let mean = [0, 1].map(|p| self.parts[p][range.clone()].iter().sum::<f64>() / n as f64);
            let size = |v: [f64; 2]| (v[0] * v[0] + v[1] * v[1]).sqrt();
            let pace = size(wind).max(size(mean)) * seconds / (room.columns as f64 * dx);
            for p in 0..2 {
                let more = (wind[p] * share - mean[p]) * pace / (1. + pace);
                self.parts[p][range.clone()]
                    .iter_mut()
                    .for_each(|v| *v += more);
            }
        }
    }

    /// Take away the part of the flow that would pile air up.
    fn settle_volume(&mut self, w: usize, n: usize) {
        let [u, v, up, ..] = &mut self.parts;
        for i in 0..u.len() {
            let west = if i % w == 0 { i + w - 1 } else { i - 1 };
            let north = if i % n < w { i + n - w } else { i - w };
            let below = if i < n { 0. } else { up[i - n] };
            self.pressure.p[i] = u[i] - u[west] + v[i] - v[north] + up[i] - below;
        }
        self.pressure.solve(w, n);
        let p = &self.pressure.p;
        for i in 0..u.len() {
            let east = if (i + 1) % w == 0 { i + 1 - w } else { i + 1 };
            let south = if i % n + w >= n { i + w - n } else { i + w };
            u[i] -= p[east] - p[i];
            v[i] -= p[south] - p[i];
            if i + n < p.len() {
                up[i] -= p[i + n] - p[i];
            }
        }
    }

    /// How fast eddies below a cell mix, m²/s.
    fn mix(&mut self, room: &Room, lid: &[f64; 6], dt: f64) {
        let (w, dx) = (room.columns, room.cell_m);
        let n = room.land_m.len();
        let long = (EDDY * dx) * (EDDY * dx);
        let most = 0.05 * dx * dx / dt;
        let [a, b, c] = &self.mid;
        let heat = &self.parts[3];
        for i in 0..a.len() {
            let (x, y) = (i % w, i % n);
            let east = if x + 1 == w { i + 1 - w } else { i + 1 };
            let west = if x == 0 { i + w - 1 } else { i - 1 };
            let south = if y + w >= n { i + w - n } else { i + w };
            let north = if y < w { i + n - w } else { i - w };
            let flat = |f: &[f64]| [f[east] - f[west], f[south] - f[north]];
            let tall = |f: &[f64], lid: f64| {
                if i < n {
                    2. * (f[i + n] - f[i])
                } else {
                    f.get(i + n).copied().unwrap_or(lid) - f[i - n]
                }
            };
            let ([ax, az], [bx, bz], [cx, cz]) = (flat(a), flat(b), flat(c));
            let (ay, by, cy) = (tall(a, lid[0]), tall(b, lid[1]), tall(c, 0.));
            let half = 0.5 / dx;
            let strain = (2. * (ax * ax + bz * bz + cy * cy)
                + (ay + cx) * (ay + cx)
                + (by + cz) * (by + cz)
                + (az + bx) * (az + bx))
                * half
                * half;
            let still = room.gravity / EVEN_K * tall(heat, lid[3]) * half;
            // `light::mixes` of still / strain, times the root of the strain.
            let rate = if still < 0. {
                (strain - 16. * still).sqrt()
            } else {
                strain * strain.sqrt() / (strain + 10. * still + 1e-12)
            };
            self.mixing[i] = (long * rate).min(most);
        }
    }

    /// Turn vapour that the air cannot hold into mist, and mist back where it can.
    pub fn condense(&mut self, room: &Room) {
        let lapse = room.lapse();
        let [.., heat, damp, mist] = &mut self.parts;
        for i in 0..heat.len() {
            let k = heat[i] - lapse * room.height(i);
            let [q, rise] = full(k);
            let more = ((damp[i] - q) / (1. + LATENT / CP * rise)).max(-mist[i]);
            if more != 0. {
                damp[i] -= more;
                mist[i] += more;
                heat[i] += LATENT / CP * more;
            }
        }
    }

    /// Drops sink by their weight (Stokes). `lands` takes what reaches the ground, kg/m².
    pub fn settle(&mut self, room: &Room, seconds: f64, mut lands: impl FnMut(usize, f64)) {
        let n = room.land_m.len();
        let mist = &mut self.parts[5];
        for i in 0..mist.len() {
            if mist[i] <= 0. {
                continue;
            }
            let size = drop_m(AIR * mist[i]);
            let down = mist[i] * (1.19e8 * size * size * seconds / room.cell_m).min(1.);
            mist[i] -= down;
            if i < n {
                lands(i, down * AIR * room.cell_m);
            } else {
                mist[i - n] += down;
            }
        }
    }
}

/// Move one quantity with the flow and mix it. Returns what left through the lid.
#[allow(clippy::too_many_arguments)]
fn carry(
    [w, rows]: [usize; 2],
    c: f64,
    d: f64,
    flow: &[Vec<f64>; 6],
    mixing: &[f64],
    from: &[f64],
    lid: f64,
    to: &mut [f64],
) -> f64 {
    let n = w * rows;
    let all = from.len();
    let mut out = vec![0.; w];
    let mut long = vec![0.; 2 * (w + 3)];
    for start in (0..all).step_by(w) {
        let row = start % n / w;
        let at = |to: usize| start + to * w - row * w;
        let (north, south, after) = (
            at((row + rows - 1) % rows),
            at((row + 1) % rows),
            at((row + 2) % rows),
        );
        let line = |j: usize| &from[j..j + w];
        let mix = |j: usize| &mixing[j..j + w];
        // Along x the row goes on past its ends.
        let (value, eddy) = long.split_at_mut(w + 3);
        for x in 0..w + 3 {
            value[x] = from[start + (x + w - 1) % w];
            eddy[x] = mixing[start + (x + w - 1) % w];
        }
        let here = |f: usize| &flow[f][start..start + w];
        faces(
            here(0),
            [&eddy[1..], &eddy[2..]],
            [value, &value[1..], &value[2..], &value[3..]],
            c,
            d,
            &mut out,
        );
        for x in 0..w {
            to[start + x] -= out[x];
            to[start + if x + 1 == w { 0 } else { x + 1 }] += out[x];
        }
        let mut give = |j: usize, out: &[f64]| {
            for x in 0..w {
                to[start + x] -= out[x];
                to[j + x] += out[x];
            }
        };
        faces(
            here(1),
            [mix(start), mix(south)],
            [line(north), line(start), line(south), line(after)],
            c,
            d,
            &mut out,
        );
        give(south, &out);
        let up = start + n;
        if up < all {
            let far = if start < n { start } else { start - n };
            let past = if up + n < all { up + n } else { up };
            faces(
                here(2),
                [mix(start), mix(up)],
                [line(far), line(start), line(up), line(past)],
                c,
                d,
                &mut out,
            );
            give(up, &out);
        }
    }
    let mut left = 0.;
    for i in all - n..all {
        let q = d * mixing[i] * (from[i] - lid);
        to[i] -= q;
        left += q;
    }
    left
}

#[cfg(test)]
mod tests {
    use super::*;

    fn even(room: &Room, layers: usize) -> Air {
        let mut air = Air::new(room.columns, room.rows, layers);
        air.parts[3].fill(EVEN_K);
        air
    }

    #[test]
    fn a_wave_in_layered_air_swings_at_its_own_pace() {
        // Exact: w = N k / sqrt(k² + m²) for a standing wave between ground and lid.
        let size = 256.;
        let layered = 0.02;
        let mut last = f64::INFINITY;
        for cells in [16, 32, 64] {
            let dx = size / cells as f64;
            let layers = cells / 2;
            let (land, leaves) = (vec![0.; cells * 4], vec![0.; cells * 4 * layers]);
            let room = Room {
                columns: cells,
                rows: 4,
                cell_m: dx,
                gravity: 9.81,
                land_m: &land,
                leaves: &leaves,
            };
            let mut air = even(&room, layers);
            let at = |i: usize| {
                let x = ((i % cells) as f64 + 0.5) * dx;
                let y = room.height(i);
                wheel(x / size)[1] * wheel(0.5 * y / (0.5 * size))[0]
            };
            for i in 0..leaves.len() {
                air.parts[3][i] += layered * room.height(i) + 0.02 * at(i);
            }
            let above = Above {
                wind: [0.; 2],
                heat: EVEN_K + layered * (0.5 * size + 0.5 * dx),
                damp: 0.,
            };
            let part = |air: &Air| {
                (0..leaves.len())
                    .map(|i| (air.parts[3][i] - EVEN_K - layered * room.height(i)) * at(i))
                    .sum::<f64>()
            };
            let (mut t, mut before) = (0., part(&air));
            // The first time that the wave passes its middle is a quarter of its time.
            let quarter = loop {
                air.flow(&room, above, 1.);
                t += 1.;
                let now = part(&air);
                if now <= 0. {
                    break t - now / (now - before);
                }
                before = now;
            };
            let slow = (9.81 / EVEN_K * layered).sqrt() / f64::sqrt(2.);
            let exact = 0.25 * std::f64::consts::TAU / slow;
            let off = (quarter / exact - 1.).abs();
            println!("cells {dx} m: {quarter:.1} s, exact {exact:.1} s");
            assert!(off < 0.05 && off < last + 0.002);
            last = off;
        }
    }

    #[test]
    fn keeps_volume_warmth_and_water() {
        let (w, layers) = (16, 8);
        let land: Vec<f64> = (0..w * w)
            .map(|i| 0.3 * (i % w % 5) as f64 - 0.1 * (i / w) as f64)
            .collect();
        let leaves: Vec<f64> = (0..w * w * layers)
            .map(|i| if i < 3 * w * w && i % 3 > 0 { 0.3 } else { 0. })
            .collect();
        let room = Room {
            columns: w,
            rows: w,
            cell_m: 8.,
            gravity: 9.81,
            land_m: &land,
            leaves: &leaves,
        };
        let mut air = even(&room, layers);
        air.parts[4].fill(0.0125);
        let above = Above {
            wind: [4., 1.],
            heat: EVEN_K + 1.,
            damp: 0.005,
        };
        let mut left = [0.; 3];
        let mut landed = 0.;
        let sums = |air: &Air| [3, 4, 5].map(|p| air.parts[p].iter().sum::<f64>() * 8.);
        let before = sums(&air);
        let mut warmed = 0.;
        for t in 0..600 {
            for i in 0..w * w {
                let k = if i % 7 == 0 { 0.02 } else { -0.01 };
                air.parts[3][i] += k;
                warmed += k * 8.;
            }
            let up = air.flow(&room, above, 1.);
            air.condense(&room);
            air.settle(&room, 1., |_, kg| landed += kg / AIR);
            (0..3).for_each(|p| left[p] += up[p]);
            if t % 100 == 0 {
                let [u, v, up, ..] = &air.parts;
                let worst = (0..u.len()).fold(0_f64, |m, i| {
                    let west = if i % w == 0 { i + w - 1 } else { i - 1 };
                    let north = if i % (w * w) < w {
                        i + w * w - w
                    } else {
                        i - w
                    };
                    let below = if i < w * w { 0. } else { up[i - w * w] };
                    m.max((u[i] - u[west] + v[i] - v[north] + up[i] - below).abs())
                });
                assert!(worst < 1e-12, "{worst}");
            }
        }
        let after = sums(&air);
        let water = after[1] + after[2] + left[1] + left[2] + landed - before[1] - before[2];
        let heat = after[0] + LATENT / CP * after[1] + left[0] + LATENT / CP * left[1]
            - before[0]
            - LATENT / CP * before[1]
            - warmed;
        println!("water {water:e} m, heat {heat:e} K m, landed {landed:e}");
        assert!(water.abs() < 1e-9 && heat.abs() < 1e-6 && landed > 0.);
        assert!(air.parts[4].iter().chain(&air.parts[5]).all(|&q| q >= 0.));
        // Wind is weaker between the leaves than over them.
        let pace = |k: usize| {
            (0..w * w)
                .map(|i| {
                    let [a, b, _] = air.speed(&room, k * w * w + i);
                    (a * a + b * b).sqrt()
                })
                .sum::<f64>()
        };
        println!(
            "wind by layer {:?}",
            (0..layers).map(|k| pace(k) / 256.).collect::<Vec<_>>()
        );
        assert!(pace(0) < 0.5 * pace(5));
    }

    #[test]
    fn air_at_rest_on_a_slope_stays_at_rest() {
        let land: Vec<f64> = (0..64)
            .map(|i| 0.2 * ((i % 8) * (7 - i % 8)) as f64)
            .collect();
        let leaves = vec![0.; 64 * 4];
        let room = Room {
            columns: 8,
            rows: 8,
            cell_m: 8.,
            gravity: 9.81,
            land_m: &land,
            leaves: &leaves,
        };
        let mut air = even(&room, 4);
        air.parts[3].fill(EVEN_K + 5.);
        let above = Above {
            wind: [0.; 2],
            heat: EVEN_K + 5.,
            damp: 0.,
        };
        for _ in 0..100 {
            air.flow(&room, above, 1.);
        }
        assert!(air.parts[..3].iter().flatten().all(|v| v.abs() < 1e-9));
        // Cold air at the ground runs down.
        air.parts[3][..64].fill(EVEN_K);
        air.flow(&room, above, 1.);
        assert!(air.parts[0][5] > 0. && air.parts[0][1] < 0.);
    }

    /// Not a check. Prints what one second costs.
    #[test]
    #[ignore = "a measurement"]
    fn what_a_second_costs() {
        let (w, layers) = (32, 16);
        let land = vec![0.; w * w];
        let leaves: Vec<f64> = (0..w * w * layers)
            .map(|i| if i < 4 * w * w && i % 3 > 0 { 0.2 } else { 0. })
            .collect();
        let room = Room {
            columns: w,
            rows: w,
            cell_m: 8.,
            gravity: 9.81,
            land_m: &land,
            leaves: &leaves,
        };
        let mut air = even(&room, layers);
        let above = Above {
            wind: [2., 1.],
            heat: EVEN_K,
            damp: 0.005,
        };
        let mut times = [0.; 6];
        let mut time = |k: usize, f: &mut dyn FnMut()| {
            let t = std::time::Instant::now();
            f();
            times[k] += t.elapsed().as_secs_f64();
        };
        for _ in 0..300 {
            time(0, &mut || {
                air.flow(&room, above, 1.);
            });
            time(1, &mut || air.condense(&room));
            time(2, &mut || air.settle_volume(w, w * w));
            time(3, &mut || air.mix(&room, &[0.; 6], 1.));
            let from = air.parts[3].clone();
            let mut to = from.clone();
            time(4, &mut || {
                carry(
                    [w, w],
                    0.1,
                    0.01,
                    &air.parts,
                    &air.mixing,
                    &from,
                    290.,
                    &mut to,
                );
            });
        }
        println!(
            "ms: flow {:.2}, condense {:.2}, volume {:.2}, mix {:.2}, carry one {:.2}",
            times[0] / 0.3,
            times[1] / 0.3,
            times[2] / 0.3,
            times[3] / 0.3,
            times[4] / 0.3
        );
    }
}
