//! Wind in the trees, which `forest@0.3` adds. The air of the climate and gusts over it
//! bend every tree that stands. The laws are in the core.
use super::climate::Climate;
use physz_core::gusts::{Gusts, WAVES};
use physz_core::trees::{self, Beam, Touch, Tree};

/// Numbers of a tree in a save, and of the whole wood.
pub const NUMBERS: usize = 6;
pub const SINGLES: usize = WAVES + 3;

pub struct Wind {
    /// Height of the wood, m, from every tree that ever stood.
    pub tall: f64,
    /// Four columns of air around each tree and their shares.
    near: Vec<[(usize, f64); 4]>,
    beams: Vec<Beam>,
    /// State: passes of the air in the two seconds that run now.
    pub steps: f64,
    gusts: Gusts,
    /// How far the top of each tree is from upright, m, and its speed.
    pub bends: Vec<[f64; 4]>,
    /// Mean wind at each crown and over the whole wood at its top, of the last two seconds
    /// that ended, m/s.
    means: Vec<[f64; 2]>,
    top: [f64; 2],
    /// From the state: share of the wind that the gusts add over each column of air.
    adds: Vec<[f64; 2]>,
    /// Plants that spring back from a hand. Only a picture reads them, so they are not in
    /// a save.
    touches: Vec<Touch>,
}
/// So many places of pressed plants at once. A new one takes the place of the oldest.
pub const TOUCHES: usize = 4;

fn around(c: &Climate, [x, z]: [f64; 2]) -> [(usize, f64); 4] {
    let part = |v: f64, most: usize| {
        let v = (v / c.room().cell_m - 0.5).clamp(0., (most - 1) as f64);
        let i = (v as usize).min(most - 2);
        (i, v - i as f64)
    };
    let ((a, u), (b, v)) = (part(x, c.w), part(z, c.rows));
    let i = b * c.w + a;
    [
        (i, (1. - u) * (1. - v)),
        (i + 1, u * (1. - v)),
        (i + c.w, (1. - u) * v),
        (i + c.w + 1, u * v),
    ]
}
fn blend(near: &[(usize, f64); 4], of: impl Fn(usize) -> [f64; 2]) -> [f64; 2] {
    near.iter().fold([0.; 2], |s, &(i, share)| {
        let v = of(i);
        [s[0] + share * v[0], s[1] + share * v[1]]
    })
}
/// Wind over a column at a height above its ground.
fn at(c: &Climate, column: usize, up: f64) -> [f64; 2] {
    let v = (up / c.room().cell_m - 0.5).clamp(0., (c.layers - 1) as f64);
    let k = (v as usize).min(c.layers - 2);
    let speed = |k: usize| c.air.speed(&c.room(), k * c.w * c.rows + column);
    let ([a, b, _], [d, e, _]) = (speed(k), speed(k + 1));
    let t = v - k as f64;
    [a + (d - a) * t, b + (e - b) * t]
}
/// The wind with what a gust adds along it and across it.
fn gusty([x, z]: [f64; 2], [a, b]: [f64; 2]) -> [f64; 2] {
    [x * (1. + a) - z * b, z * (1. + a) + x * b]
}

impl Wind {
    pub fn new(trees: &[Tree], climate: &Climate) -> Self {
        // Tall trees count most: the cube of their height over its square.
        let square: f64 = trees.iter().map(|t| t.height * t.height).sum();
        let cube: f64 = trees.iter().map(|t| t.height * t.height * t.height).sum();
        let mut wind = Self {
            tall: if trees.is_empty() { 1. } else { cube / square },
            near: trees.iter().map(|t| around(climate, t.at)).collect(),
            beams: trees.iter().map(Tree::beam).collect(),
            steps: 1.,
            gusts: Gusts::default(),
            bends: vec![[0.; 4]; trees.len()],
            means: vec![[0.; 2]; trees.len()],
            top: [0.; 2],
            adds: vec![[0.; 2]; climate.w * climate.rows],
            touches: Vec::new(),
        };
        wind.hear(trees, climate);
        wind
    }
    /// Take the wind from the air when its two seconds are over.
    pub fn hear(&mut self, trees: &[Tree], climate: &Climate) {
        for ((to, t), near) in self.means.iter_mut().zip(trees).zip(&self.near) {
            *to = blend(near, |i| at(climate, i, trees::MIDDLE * t.height));
        }
        let n = self.adds.len();
        let sum = (0..n).fold([0.; 2], |s, i| {
            let v = at(climate, i, self.tall);
            [s[0] + v[0], s[1] + v[1]]
        });
        self.top = sum.map(|v| v / n as f64);
        self.blow(climate);
    }
    fn blow(&mut self, c: &Climate) {
        self.gusts
            .over(self.top, self.tall, c.w, c.room().cell_m, &mut self.adds);
    }
    /// Wind at the crown of a tree at this moment, m/s along x and z.
    pub fn at(&self, i: usize) -> [f64; 2] {
        gusty(self.means[i], blend(&self.near[i], |i| self.adds[i]))
    }
    pub fn pass(&mut self, trees: &[Tree], climate: &Climate, seconds: f64) {
        self.gusts.pass(self.top, self.tall, seconds);
        self.blow(climate);
        self.touches.retain_mut(|t| t.spring(seconds));
        for (i, t) in trees.iter().enumerate() {
            let mut bend = self.bends[i];
            if t.holds {
                self.beams[i].sway(&mut bend, self.at(i), seconds);
            } else if bend != [0.; 4] {
                // Cut, it springs back while it falls.
                self.beams[i].sway(&mut bend, [0.; 2], seconds);
                if bend.iter().all(|v| v.abs() < 1e-3) {
                    bend = [0.; 4];
                }
            }
            self.bends[i] = bend;
        }
    }
    /// Of each tree: how far its top is from upright, m, and how far the tips of its limbs
    /// bend, as a share of their length.
    pub fn sway(&self, trees: &[Tree]) -> Vec<f32> {
        (trees.iter().enumerate())
            .flat_map(|(i, t)| {
                let [x, z] = trees::limb(if t.holds { self.at(i) } else { [0.; 2] });
                [self.bends[i][0], self.bends[i][1], x, z].map(|v| v as f32)
            })
            .collect()
    }
    /// How far grass leans over each column of air, as the sine of its angle.
    pub fn grass(&self, climate: &Climate) -> Vec<f32> {
        (self.adds.iter().enumerate())
            .flat_map(|(i, gust)| trees::blade(gusty(at(climate, i, 0.), *gust)))
            .map(|v| v as f32)
            .collect()
    }

    /// Wind with its gusts between the crowns over each column of air, m/s along x and z.
    pub fn between(&self, climate: &Climate) -> Vec<f32> {
        let up = trees::MIDDLE * self.tall;
        (self.adds.iter().enumerate())
            .flat_map(|(i, gust)| gusty(at(climate, i, up), *gust))
            .map(|v| v as f32)
            .collect()
    }

    /// Press the plants at a place aside.
    pub fn press(&mut self, at: [f64; 2], lean: [f64; 2]) {
        if self.touches.len() == TOUCHES {
            self.touches.remove(0);
        }
        let rate = [0.; 2];
        self.touches.push(Touch { at, lean, rate });
    }
    /// Of each pressed place: x, z, and how far grass leans there.
    pub fn pressed(&self) -> Vec<f32> {
        (self.touches.iter())
            .flat_map(|t| [t.at[0], t.at[1], t.lean[0], t.lean[1]])
            .map(|v| v as f32)
            .collect()
    }

    pub fn numbers(&self) -> impl Iterator<Item = f64> + '_ {
        let trees = self.bends.iter().zip(&self.means);
        [self.steps, self.top[0], self.top[1]]
            .into_iter()
            .chain(self.gusts.0)
            .chain(trees.flat_map(|(&[a, b, c, d], &[e, f])| [a, b, c, d, e, f]))
    }
    /// The state in the numbers of a save, if it fits.
    pub fn read(&self, numbers: &[f64]) -> Option<State> {
        let (singles, trees) = numbers.split_first_chunk::<SINGLES>()?;
        let (trees, rest) = trees.as_chunks::<NUMBERS>();
        let ([steps, x, z], gusts) = singles.split_first_chunk::<3>()?;
        let fits = (1. ..=32.).contains(steps)
            && steps.fract() == 0.
            && [x, z].iter().all(|v| v.abs() < 200.)
            && gusts.iter().all(|v| (0. ..=1.).contains(v))
            && trees.iter().flatten().all(|v| v.abs() < 1e4);
        (fits && rest.is_empty() && trees.len() == self.bends.len())
            .then(|| (*singles, trees.to_vec()))
    }
    pub fn load(&mut self, (singles, trees): State, climate: &Climate) {
        [self.steps, self.top[0], self.top[1]] = [singles[0], singles[1], singles[2]];
        self.gusts.0.copy_from_slice(&singles[3..]);
        self.touches.clear();
        for (i, [a, b, c, d, e, f]) in trees.into_iter().enumerate() {
            (self.bends[i], self.means[i]) = ([a, b, c, d], [e, f]);
        }
        self.blow(climate);
    }
}
/// The numbers of a save that belong to the wind.
type State = ([f64; SINGLES], Vec<[f64; NUMBERS]>);
