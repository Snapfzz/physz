//! Water that lies and runs on ground, per square cell. Depth-averaged shallow
//! water with Manning friction. Depths sit in cells and discharges on the faces
//! between them, with the momentum balance of Stelling and Duinmeijer (2003).
//! A film much thinner than the step between two cells then still runs at the
//! speed of Manning, which collocated schemes miss (Delestre et al. 2012).
//! Only + - * / and square roots, so every host gets the same bits.

/// A film that surface tension holds in place, m.
pub const STILL_M: f64 = 1e-5;
/// Side of the blocks that sleep while they and their neighbours are still.
const TILE: usize = 8;
/// Share of a cell that the fastest waves of both axes may cross together.
const COURANT: f64 = 0.7;
/// More steps than this in one call means that the grid cannot hold the flow.
const STEPS: f64 = 64.;

/// Cube root of a positive normal number, from arithmetic alone.
pub fn cbrt(x: f64) -> f64 {
    let mut t = f64::from_bits(x.to_bits() / 3 + 0x2a9f_7893_0000_0000);
    for _ in 0..3 {
        let c = t * t * t;
        t *= (c + 2. * x) / (2. * c + x);
    }
    t
}

/// Rows run along +z, columns along +x. The first row takes in what is supplied,
/// water leaves over the last row, and the two other sides are divides.
#[derive(Clone, Copy)]
pub struct Ground<'a> {
    pub columns: usize,
    pub cell_m: f64,
    pub gravity: f64,
    pub bed_m: &'a [f64],
    /// Manning coefficient per cell, s/m^(1/3).
    pub manning: &'a [f64],
    /// Fall of the land beyond the last row, m/m.
    pub fall: f64,
}

/// Depth (m), and discharge per width (m²/s) through the face towards the next
/// column and towards the next row.
pub struct Water<'a> {
    pub depth_m: &'a mut [f64],
    pub along: &'a mut [f64],
    pub across: &'a mut [f64],
}

/// Buffers that hold nothing between two steps.
#[derive(Default)]
pub struct Surface {
    /// Next discharges along x and z.
    next: Vec<[f64; 2]>,
    /// Depth that passes over each face along x and z.
    over: Vec<[f64; 2]>,
    share: Vec<f64>,
    awake: Vec<bool>,
}

/// Depth over the sill between two cells.
fn sill(depth: &[f64], bed: &[f64], i: usize, j: usize) -> f64 {
    ((depth[i] + bed[i]).max(depth[j] + bed[j]) - bed[i].max(bed[j])).max(0.)
}

/// Slow a discharge by friction over `k`. Solved exactly at the end of the step,
/// so steady flow does not depend on the length of the step.
fn hold(q: f64, beside: f64, k: f64) -> f64 {
    q * 2. / (1. + (1. + 4. * k * (q * q + beside * beside).sqrt()).sqrt())
}

/// Call `f` with each awake stretch of cells, in row order.
fn stretches(awake: &[bool], w: usize, rows: usize, mut f: impl FnMut(usize, usize, usize)) {
    let across = w.div_ceil(TILE);
    for r in 0..rows {
        for t in 0..across {
            if awake[r / TILE * across + t] {
                f(r, t * TILE, ((t + 1) * TILE).min(w));
            }
        }
    }
}

impl Surface {
    /// Water crosses at most one cell per step, so a block wakes with its neighbours.
    fn wake(&mut self, w: usize, water: &Water, supply: &[f64]) {
        let rows = water.depth_m.len() / w;
        let (across, down) = (w.div_ceil(TILE), rows.div_ceil(TILE));
        let mut wet = vec![false; across * down];
        for (r, row) in water.depth_m.chunks_exact(w).enumerate() {
            for (t, part) in row.chunks(TILE).enumerate() {
                let tile = &mut wet[r / TILE * across + t];
                *tile = *tile || part.iter().any(|&h| h > STILL_M);
            }
        }
        for (i, &q) in supply.iter().enumerate() {
            wet[i / TILE] |= q > 0.;
        }
        self.awake.clear();
        for t in 0..down {
            for s in 0..across {
                self.awake.push(
                    (t.max(1) - 1..(t + 2).min(down))
                        .any(|v| (s.max(1) - 1..(s + 2).min(across)).any(|u| wet[v * across + u])),
                );
            }
        }
    }

    /// Let `seconds` pass. `supply` is the discharge per width that enters each
    /// cell of the first row, m²/s. Returns the volume that left over the last
    /// row, m³. None when a number is no longer finite or the flow is too fast for
    /// the cells. The water is then not fit for use.
    pub fn step(
        &mut self,
        ground: &Ground,
        water: &mut Water,
        supply: &[f64],
        seconds: f64,
    ) -> Option<f64> {
        let (w, dx, g) = (ground.columns, ground.cell_m, ground.gravity);
        let n = water.depth_m.len();
        if w == 0
            || n == 0
            || !n.is_multiple_of(w)
            || [ground.bed_m, ground.manning, water.along, water.across]
                .iter()
                .any(|row| row.len() != n)
            || supply.len() != w
            || !(dx > 0. && g > 0. && seconds > 0.)
        {
            return None;
        }
        self.next.resize(n, [0.; 2]);
        self.over.resize(n, [0.; 2]);
        self.share.resize(n, 1.);
        self.wake(w, water, supply);
        let mut pace = 0_f64;
        let mut finite = true;
        stretches(&self.awake, w, n / w, |r, from, to| {
            for i in r * w + from..r * w + to {
                let h = water.depth_m[i];
                finite &= h.is_finite();
                if h > STILL_M {
                    // A discharge that a block cannot hold is a fault, not a speed.
                    // Its speed is that over the face. A cell from which water falls
                    // is thin and would ask for many needless steps.
                    let face = |q: f64, there: Option<usize>| {
                        let over = there.map_or(h, |j| sill(water.depth_m, ground.bed_m, i, j));
                        q.abs() / over.max(0.01)
                    };
                    let speed = face(water.along[i], (i % w + 1 < w).then_some(i + 1))
                        + face(water.across[i], (i + w < n).then_some(i + w))
                        + 2. * (g * h).sqrt();
                    finite &= speed.is_finite();
                    pace = pace.max(speed);
                }
            }
        });
        let parts = (seconds * pace / (COURANT * dx)).ceil().max(1.);
        if !finite || parts > STEPS {
            return None;
        }
        let mut left = 0.;
        for part in 0..parts as u32 {
            if part > 0 {
                self.wake(w, water, supply);
            }
            left += self.part(ground, water, supply, seconds / parts);
        }
        left.is_finite().then_some(left)
    }

    fn part(&mut self, ground: &Ground, water: &mut Water, supply: &[f64], dt: f64) -> f64 {
        let (w, dx, g) = (ground.columns, ground.cell_m, ground.gravity);
        let (bed, manning) = (ground.bed_m, ground.manning);
        let n = bed.len();
        let rows = n / w;
        let rate = dt / dx;
        let tiles = w.div_ceil(TILE);
        let Self {
            next,
            over,
            share,
            awake,
        } = self;
        let up = |r: usize, c: usize| awake[r / TILE * tiles + c / TILE];
        let depth = &*water.depth_m;
        stretches(awake, w, rows, |r, from, to| {
            for i in r * w + from..r * w + to {
                let c = i - r * w;
                over[i] = [
                    if c + 1 < w {
                        sill(depth, bed, i, i + 1)
                    } else {
                        0.
                    },
                    if r + 1 < rows {
                        sill(depth, bed, i, i + w)
                    } else {
                        depth[i]
                    },
                ];
            }
        });
        // Beyond an awake block nothing moves. Its buffers there are out of date.
        let q = |i: usize, k: usize| [&*water.along, &*water.across][k][i];
        let speed = |r: usize, c: usize, k: usize| {
            let i = r * w + c;
            if up(r, c) && over[i][k] > STILL_M {
                q(i, k) / over[i][k]
            } else {
                0.
            }
        };
        stretches(awake, w, rows, |r, from, to| {
            for i in r * w + from..r * w + to {
                let c = i - r * w;
                for k in 0..2 {
                    next[i][k] = 0.;
                    let h = over[i][k];
                    if h <= STILL_M {
                        continue;
                    }
                    // One cell on (a) and one aside (b), in rows and columns.
                    let ((ar, ac, a), (br, bc, b)) = if k == 0 {
                        ((0, 1, 1), (1, 0, w))
                    } else {
                        ((1, 0, w), (0, 1, 1))
                    };
                    let edge = r + ar == rows;
                    let behind = r >= ar && c >= ac;
                    let aside = r >= br && c >= bc;
                    let here = speed(r, c, k);
                    // Momentum that enters through the cell behind and leaves
                    // through the one ahead, each carried by what flows there.
                    let mut gain = 0.;
                    let before = if behind {
                        q(i - a, k)
                    } else if k == 1 {
                        supply[c]
                    } else {
                        0.
                    };
                    let through = 0.5 * (before + q(i, k));
                    let from_behind = if behind {
                        speed(r - ar, c - ac, k)
                    } else {
                        here
                    };
                    gain += through * if through > 0. { from_behind } else { here };
                    if !edge {
                        let through = 0.5 * (q(i, k) + q(i + a, k));
                        let ahead = speed(r + ar, c + ac, k);
                        gain -= through * if through > 0. { here } else { ahead };
                    } else {
                        gain -= q(i, k) * here;
                    }
                    let mut beside = 0.;
                    let j = if edge { i } else { i + a };
                    if aside {
                        let through = 0.5 * (q(i - b, 1 - k) + q(j - b, 1 - k));
                        let there = speed(r - br, c - bc, k);
                        gain += through * if through > 0. { there } else { here };
                        beside += 0.5 * through;
                    }
                    if r + br < rows && c + bc < w {
                        let through = 0.5 * (q(i, 1 - k) + q(j, 1 - k));
                        let there = speed(r + br, c + bc, k);
                        gain -= through * if through > 0. { here } else { there };
                        beside += 0.5 * through;
                    }
                    let (drop, thick) = if edge {
                        (ground.fall * dx, h)
                    } else {
                        (
                            depth[i] + bed[i] - depth[j] - bed[j],
                            h.min(0.5 * (depth[i] + depth[j])),
                        )
                    };
                    let free = q(i, k) + rate * (gain + g * thick * drop);
                    let rough = 0.5 * (manning[i] + manning[j]);
                    let kept = hold(free, beside, dt * g * rough * rough / (h * h * cbrt(h)));
                    next[i][k] = if edge { kept.max(0.) } else { kept };
                }
            }
        });
        // No cell gives more water than it has.
        let ahead = |next: &[[f64; 2]], r: usize, c: usize, k: usize| {
            if up(r, c) { next[r * w + c][k] } else { 0. }
        };
        stretches(awake, w, rows, |r, from, to| {
            for i in r * w + from..r * w + to {
                let c = i - r * w;
                let mut out = next[i][0].max(0.) + next[i][1].max(0.);
                if c > 0 {
                    out -= ahead(next, r, c - 1, 0).min(0.);
                }
                if r > 0 {
                    out -= ahead(next, r - 1, c, 1).min(0.);
                }
                share[i] = if out * rate > depth[i] {
                    depth[i] / (out * rate)
                } else {
                    1.
                };
            }
        });
        let mut left = 0.;
        stretches(awake, w, rows, |r, from, to| {
            for i in r * w + from..r * w + to {
                let c = i - r * w;
                let far = [
                    (c + 1 < w && up(r, c + 1)).then_some(i + 1),
                    (r + 1 < rows && up(r + 1, c)).then_some(i + w),
                ];
                for (k, q) in [&mut *water.along, &mut *water.across]
                    .into_iter()
                    .enumerate()
                {
                    let giver = if next[i][k] > 0. { Some(i) } else { far[k] };
                    next[i][k] *= giver.map_or(1., |i| share[i]);
                    q[i] = next[i][k];
                }
                if r + 1 == rows {
                    left += next[i][1];
                }
            }
        });
        stretches(awake, w, rows, |r, from, to| {
            for i in r * w + from..r * w + to {
                let c = i - r * w;
                let west = if c > 0 { ahead(next, r, c - 1, 0) } else { 0. };
                let north = if r > 0 {
                    ahead(next, r - 1, c, 1)
                } else {
                    supply[c]
                };
                let h = water.depth_m[i] + rate * (west - next[i][0] + north - next[i][1]);
                // `max` would turn a number that is lost into a dry cell.
                left += if h.is_finite() { 0. } else { f64::NAN };
                water.depth_m[i] = h.max(0.);
            }
        });
        left * dt * dx
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Case {
        bed: Vec<f64>,
        manning: Vec<f64>,
        depth: Vec<f64>,
        along: Vec<f64>,
        across: Vec<f64>,
        columns: usize,
        cell: f64,
        fall: f64,
    }
    impl Case {
        fn new(columns: usize, rows: usize, cell: f64, n: f64, bed: impl Fn(f64) -> f64) -> Self {
            let size = columns * rows;
            Self {
                bed: (0..size)
                    .map(|i| bed((i / columns) as f64 * cell + 0.5 * cell))
                    .collect(),
                manning: vec![n; size],
                depth: vec![0.; size],
                along: vec![0.; size],
                across: vec![0.; size],
                columns,
                cell,
                fall: 0.,
            }
        }
        fn run(&mut self, surface: &mut Surface, supply: f64, seconds: f64) -> Option<f64> {
            surface.step(
                &Ground {
                    columns: self.columns,
                    cell_m: self.cell,
                    gravity: 9.81,
                    bed_m: &self.bed,
                    manning: &self.manning,
                    fall: self.fall,
                },
                &mut Water {
                    depth_m: &mut self.depth,
                    along: &mut self.along,
                    across: &mut self.across,
                },
                &vec![supply; self.columns],
                seconds,
            )
        }
    }

    #[test]
    fn cube_roots() {
        for x in [1e-9, 2.7e-3, 0.5, 1., 8., 343., 1e6] {
            assert!((cbrt(x) / x.powf(1. / 3.) - 1.).abs() < 1e-14, "{x}");
        }
    }

    #[test]
    fn a_lake_stays_at_rest() {
        // Bumps under and above the water, steps larger than the depth.
        let mut lake = Case::new(24, 40, 1., 0.03, |z| (z * 7.3 % 1.9) * 0.6);
        for i in 0..lake.bed.len() {
            lake.bed[i] += (i % 24 * 5 % 7) as f64 * 0.11;
            lake.depth[i] = (1. - lake.bed[i]).max(0.);
        }
        // Walls, so that nothing runs off the sides.
        for i in 0..lake.bed.len() {
            if i % 24 == 0 || i % 24 == 23 || i / 24 == 39 {
                (lake.bed[i], lake.depth[i]) = (3., 0.);
            }
        }
        let start = lake.depth.clone();
        let mut surface = Surface::default();
        for _ in 0..500 {
            assert_eq!(lake.run(&mut surface, 0., 0.1), Some(0.));
        }
        for (a, b) in lake.depth.iter().zip(start) {
            assert!((a - b).abs() < 1e-12, "{a} {b}");
        }
    }

    /// Mean error of depth against the exact dam break on wet ground (Stoker 1957).
    fn dam(cell: f64) -> f64 {
        let (high, low, t, g) = (1.0_f64, 0.2_f64, 6.0_f64, 9.81_f64);
        let rows = (100. / cell) as usize;
        let mut case = Case::new(1, rows, cell, 1e-9, |_| 0.);
        for (i, h) in case.depth.iter_mut().enumerate() {
            *h = if (i as f64 + 0.5) * cell < 50. {
                high
            } else {
                low
            };
        }
        let mut surface = Surface::default();
        for _ in 0..(t / 0.05).round() as u32 {
            case.run(&mut surface, 0., 0.05).unwrap();
        }
        // Depth behind the front, from the jump conditions, by bisection.
        let speed = |h: f64| 2. * ((g * high).sqrt() - (g * h).sqrt());
        let jump = |h: f64| (h - low) * (g * (h + low) / (2. * h * low)).sqrt();
        let (mut a, mut b) = (low, high);
        for _ in 0..80 {
            let m = 0.5 * (a + b);
            if speed(m) > jump(m) { a = m } else { b = m }
        }
        let (mid, u) = (a, speed(a));
        let front = mid * u / (mid - low);
        let exact = |x: f64| {
            let s = (x - 50.) / t;
            let c = (g * high).sqrt();
            if s < -c {
                high
            } else if s < u - (g * mid).sqrt() {
                (2. * c - s).powi(2) / (9. * g)
            } else if s < front {
                mid
            } else {
                low
            }
        };
        let sum: f64 = case
            .depth
            .iter()
            .enumerate()
            .map(|(i, h)| (h - exact((i as f64 + 0.5) * cell)).abs())
            .sum();
        sum / rows as f64
    }

    #[test]
    fn dam_break_converges() {
        let errors = [2., 1., 0.5].map(dam);
        println!("dam break, mean depth error {errors:?}");
        assert!(errors[0] < 0.03 && errors[2] < 0.015, "{errors:?}");
        assert!(errors[0] > 1.3 * errors[1] && errors[1] > 1.3 * errors[2]);
    }

    /// Steady flow down a slope: supplied discharge, then depth against Manning.
    fn normal(cell: f64, slope: f64, n: f64, q: f64) -> f64 {
        let rows = (120. / cell) as usize;
        let mut case = Case::new(3, rows, cell, n, |z| 50. - slope * z);
        case.fall = slope;
        let mut surface = Surface::default();
        let exact = (q * n / slope.sqrt()).powf(0.6);
        for _ in 0..40000 {
            case.run(&mut surface, q, 0.1).unwrap();
        }
        case.depth[3 * (rows / 2) + 1] / exact - 1.
    }

    #[test]
    fn steady_flow_matches_manning() {
        // A stream, then water on a hillside: 3 mm deep on a step of 0.2 m.
        for (slope, n, q) in [(0.01, 0.05, 0.4), (0.2, 0.3, 1e-4)] {
            for cell in [4., 2., 1.] {
                let error = normal(cell, slope, n, q);
                println!("slope {slope}, cell {cell} m: depth error {error:.4}");
                assert!(error.abs() < 0.03, "{slope} {cell} {error}");
            }
        }
    }

    #[test]
    fn dry_ground_takes_water_and_loses_none() {
        let mut case = Case::new(40, 60, 1., 0.05, |z| 3. - 0.05 * z);
        for i in 0..case.bed.len() {
            case.bed[i] += (i * 7919 % 13) as f64 * 0.05;
        }
        case.fall = 0.05;
        let mut surface = Surface::default();
        let mut left = 0.;
        for _ in 0..3000 {
            left += case.run(&mut surface, 0.05, 0.1).unwrap();
        }
        let held: f64 = case.depth.iter().sum();
        assert!(left > 100.);
        assert!((held + left - 40. * 0.05 * 300.).abs() < 1e-9 * 600.);
        assert!(case.depth.iter().all(|&h| h >= 0.));
    }

    #[test]
    fn refuses_what_it_cannot_step() {
        let mut case = Case::new(4, 4, 1., 0.05, |_| 0.);
        case.depth[5] = f64::NAN;
        case.depth[6] = 1.;
        case.along[6] = f64::INFINITY;
        assert_eq!(case.run(&mut Surface::default(), 0., 0.1), None);
        let mut fast = Case::new(4, 4, 1., 0.05, |_| 0.);
        fast.depth[5] = 1.;
        fast.along[5] = 1e4;
        assert_eq!(fast.run(&mut Surface::default(), 0., 0.1), None);
    }
}
