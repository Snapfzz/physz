//! Broken water: the bubbles in it and the unrest behind what stands in it. The stream
//! carries both along, bubbles burst and eddies die. Nothing here acts on the water.
//! Only + - * / and square roots.

/// Shallower water carries neither, m.
const WET_M: f64 = 0.05;
/// Mean time until a bubble rises and bursts in fresh water, s.
pub const BURST_S: f64 = 2.;
/// Water that meets at this speed is white all over, m/s.
const WHITE_MPS: f64 = 2.2;
/// Drag of a stone or stem, all of which goes into eddies.
const DRAG: f64 = 1.;
/// Loss of the energy of eddies over its power 1.5, times the depth: 0.09^0.75 / 0.07,
/// with the constant of the k-epsilon model and eddies of 0.07 of the depth, as in pipes.
const DIES: f64 = 2.35;

/// Per cell: share of the surface that is white, and energy of the eddies, m²/s².
#[derive(Default)]
pub struct Froth {
    pub air: Vec<f64>,
    pub eddies: Vec<f64>,
    was: [Vec<f64>; 2],
}

/// Water in square cells: depth, m, and flow to the next cell along x and z, m²/s.
pub struct Stream<'a> {
    pub columns: usize,
    pub cell_m: f64,
    pub depth: &'a [f64],
    pub along: &'a [f64],
    pub across: &'a [f64],
}
impl Stream<'_> {
    /// Mean speed in a cell, m/s.
    pub fn speed(&self, i: usize) -> f64 {
        let w = self.columns;
        let mean = |row: &[f64], j: Option<usize>| 0.5 * (row[i] + j.map_or(row[i], |j| row[j]));
        let x = mean(self.along, (!i.is_multiple_of(w)).then(|| i - 1));
        let z = mean(self.across, (i >= w).then(|| i - w));
        (x * x + z * z).sqrt() / self.depth[i]
    }
}

impl Froth {
    pub fn clear(&mut self) {
        self.air.fill(0.);
        self.eddies.fill(0.);
    }
    /// Let `seconds` pass. `breaks` is the speed, m/s, at which water breaks in a cell,
    /// `stands` the cells with something in the water and its wet face, m².
    pub fn step(
        &mut self,
        stream: &Stream,
        breaks: impl Fn(usize) -> f64,
        stands: impl Iterator<Item = (usize, f64)>,
        seconds: f64,
    ) {
        let (w, dx, n) = (stream.columns, stream.cell_m, stream.depth.len());
        self.air.resize(n, 0.);
        self.eddies.resize(n, 0.);
        for (i, face) in stands {
            let h = stream.depth[i];
            if h > WET_M {
                let v = stream.speed(i);
                self.eddies[i] += 0.5 * DRAG * face * v * v * v / (h * dx * dx) * seconds;
                // No eddy turns faster than the water that made it.
                self.eddies[i] = self.eddies[i].min(0.5 * v * v);
            }
        }
        std::mem::swap(&mut self.was[0], &mut self.air);
        std::mem::swap(&mut self.was[1], &mut self.eddies);
        self.air.resize(n, 0.);
        self.eddies.resize(n, 0.);
        for i in 0..n {
            let h = stream.depth[i];
            if h <= WET_M {
                (self.air[i], self.eddies[i]) = (0., 0.);
                continue;
            }
            let enters = [
                (!i.is_multiple_of(w)).then(|| (i - 1, stream.along[i - 1])),
                (i % w + 1 < w).then(|| (i + 1, -stream.along[i])),
                (i >= w).then(|| (i - w, stream.across[i - w])),
                (i + w < n).then(|| (i + w, -stream.across[i])),
            ];
            let share = |q: f64| q.max(0.) * seconds / (h * dx);
            let sum: f64 = enters.iter().flatten().map(|e| share(e.1)).sum();
            let less = 1. / sum.max(1.);
            let [mut air, mut eddies] = [&self.was[0], &self.was[1]].map(|was| {
                let new = |&(j, q): &(usize, f64)| share(q) * less * (was[j] - was[i]);
                was[i] + enters.iter().flatten().map(new).sum::<f64>()
            });
            air /= 1. + seconds / BURST_S;
            eddies /= 1. + seconds * DIES * eddies.max(0.).sqrt() / h;
            self.air[i] = air.max((breaks(i) / WHITE_MPS).min(1.));
            self.eddies[i] = eddies.max(0.);
        }
    }
    /// Root mean square speed of the eddies against that of the water, 0 to 1.
    pub fn unrest(&self, stream: &Stream, i: usize) -> f64 {
        if self.eddies.get(i).is_none_or(|&k| k <= 0.) || stream.depth[i] <= WET_M {
            return 0.;
        }
        let eddy = (2. / 3. * self.eddies[i]).sqrt();
        eddy / (eddy + stream.speed(i))
    }
    /// How far a picture breaks the surface into foam, 0 to 1.3: where fast water meets
    /// eddies, and wherever it is very fast. The speeds are by eye.
    pub fn breaks(&self, stream: &Stream, i: usize) -> f64 {
        if stream.depth[i] <= WET_M {
            return 0.;
        }
        whitens(stream.speed(i), self.unrest(stream, i))
    }
}
/// Foam of water at a speed, m/s, with this unrest, 0 to 1.3.
pub fn whitens(speed: f64, unrest: f64) -> f64 {
    let over = |from: f64, to: f64| {
        let t = ((speed - from) / (to - from)).clamp(0., 1.);
        t * t * (3. - 2. * t)
    };
    0.7 * (2. * unrest).min(1.) * over(0.3, 1.1) + 0.6 * over(1.3, 2.4)
}

#[test]
fn foam_drifts_with_the_stream_and_bursts_and_eddies_trail_behind_a_stone() {
    // A channel one metre deep at 1 m/s along x.
    let (w, n) = (40, 120);
    let stream = Stream {
        columns: w,
        cell_m: 1.,
        depth: &vec![1.; n],
        along: &vec![1.; n],
        across: &vec![0.; n],
    };
    let mut froth = Froth::default();
    froth.step(&stream, |i| f64::from(i == 45) * 5., [].into_iter(), 0.1);
    assert_eq!(froth.air[45], 1.);
    let sum = |f: &Froth| f.air.iter().sum::<f64>();
    let middle = |f: &Froth| {
        let at = f.air.iter().enumerate().map(|(i, a)| (i % w) as f64 * a);
        at.sum::<f64>() / sum(f)
    };
    for _ in 0..50 {
        froth.step(&stream, |_| 0., [].into_iter(), 0.1);
    }
    assert!((middle(&froth) - 10.).abs() < 1e-6, "{}", middle(&froth));
    assert!((sum(&froth) - (-2.5_f64).exp()).abs() < 0.01);
    for _ in 0..600 {
        froth.step(&stream, |_| 0., [(50, 0.3)].into_iter(), 0.1);
    }
    let unrest: Vec<f64> = (45..75).map(|i| froth.unrest(&stream, i)).collect();
    assert!(
        unrest[4] == 0. && unrest[5] > 0.15 && unrest[5] < 0.45,
        "{unrest:?}"
    );
    // It breaks behind the stone and not before it.
    assert!(froth.breaks(&stream, 49) == 0. && froth.breaks(&stream, 50) > 0.1);
    assert!(unrest[6..].windows(2).all(|p| p[1] < p[0]) && unrest[12] < 0.6 * unrest[5]);
    froth.clear();
    assert_eq!(sum(&froth), 0.);
}
