//! Gusts over a wood: eddies that the canopy sheds and that travel with the wind. A
//! sum of plane waves carried along at one speed (Taylor's frozen pattern). They come as
//! shares of the mean wind at each place, so still air has none.
//!
//! Eddies stand 8 shear lengths apart and travel at 1.8 times the wind at the tops of
//! the plants (Raupach, Finnigan and Brunet 1996, as cited by arXiv:1601.07960, eq. 2).
//! That the shear length is half the height of the wood, how strong the gusts are and
//! how their strength spreads over the waves are declared closures.
//! Only + - * / and square roots.
use crate::light::wheel;

pub const WAVES: usize = 8;
const APART: f64 = 8.;
const SHEAR: f64 = 0.5;
const CARRIED: f64 = 1.8;
/// Spread of the gusts along and across the wind, as shares of its mean.
pub const STRENGTH: [f64; 2] = [0.5, 0.4];
/// Of each wave: length over that of the eddies, turn from the wind as a tangent, and
/// share of the strength.
const SET: [[f64; 3]; WAVES] = [
    [2.1, 0.15, 0.7],
    [1.5, -0.35, 0.9],
    [1.12, 0.4, 1.],
    [0.93, -0.1, 1.],
    [0.77, -0.6, 0.8],
    [0.62, 0.25, 0.65],
    [0.5, 0.7, 0.5],
    [0.41, -0.3, 0.4],
];

/// Where each wave is, in turns. The rest follows from the wind.
#[derive(Clone, Copy, Debug)]
pub struct Gusts(pub [f64; WAVES]);
impl Default for Gusts {
    fn default() -> Self {
        // Any start that is not in step.
        Self(std::array::from_fn(|i| {
            let v = 0.618_033_988_749_894_9 * (i * i + 3 * i + 1) as f64;
            v - v.floor()
        }))
    }
}
impl Gusts {
    /// Turns per metre along x and z.
    fn wave(i: usize, way: [f64; 2], tall: f64) -> [f64; 2] {
        let [long, turn, _] = SET[i];
        let per_m = 1. / (long * APART * SHEAR * tall * (1. + turn * turn).sqrt());
        [
            (way[0] - turn * way[1]) * per_m,
            (way[1] + turn * way[0]) * per_m,
        ]
    }
    /// Let the wind `top` at the tops of plants `tall` m high carry them for `seconds`.
    pub fn pass(&mut self, top: [f64; 2], tall: f64, seconds: f64) {
        let speed = (top[0] * top[0] + top[1] * top[1]).sqrt();
        if speed < 1e-6 {
            return;
        }
        let way = top.map(|v| v / speed);
        for (i, at) in self.0.iter_mut().enumerate() {
            let [x, z] = Self::wave(i, way, tall);
            *at += CARRIED * seconds * (x * top[0] + z * top[1]);
            *at -= at.floor();
        }
    }
    /// Share of the mean wind that the gusts add along it and across it, at the middle of
    /// each cell of a grid, rows along +z.
    pub fn over(&self, top: [f64; 2], tall: f64, columns: usize, cell_m: f64, to: &mut [[f64; 2]]) {
        to.fill([0.; 2]);
        let speed = (top[0] * top[0] + top[1] * top[1]).sqrt();
        if speed < 1e-6 {
            return;
        }
        let way = top.map(|v| v / speed);
        let whole = SET.iter().map(|s| 0.5 * s[2] * s[2]).sum::<f64>().sqrt();
        for (i, at) in self.0.iter().enumerate() {
            let [x, z] = Self::wave(i, way, tall);
            let [a, b] = STRENGTH.map(|s| s * SET[i][2] / whole);
            let [turn_s, turn_c] = wheel(x * cell_m);
            for (r, row) in to.chunks_exact_mut(columns).enumerate() {
                let start = 0.5 * cell_m * x + (r as f64 + 0.5) * cell_m * z - at;
                let [mut s, mut c] = wheel(start);
                for v in row {
                    v[0] += a * c;
                    v[1] += b * s;
                    [s, c] = [s * turn_c + c * turn_s, c * turn_c - s * turn_s];
                }
            }
        }
    }
}

#[test]
fn gusts_have_their_strength_and_travel_with_the_wind() {
    let (mut gusts, wind, tall) = (Gusts::default(), [2., 1.5], 20.);
    let (mut sum, mut squares, mut n) = ([0.; 2], [0.; 2], 0.);
    let mut field = vec![[0.; 2]; 64 * 64];
    for _ in 0..200 {
        gusts.pass(wind, tall, 7.3);
        gusts.over(wind, tall, 64, 8., &mut field);
        for v in &field {
            for k in 0..2 {
                sum[k] += v[k];
                squares[k] += v[k] * v[k];
            }
            n += 1.;
        }
    }
    let spread = squares.map(|s| (s / n).sqrt());
    println!("mean {:?}, spread {spread:?}", sum.map(|s| s / n));
    assert!(sum.iter().all(|s| (s / n).abs() < 0.03));
    assert!((0..2).all(|k| (spread[k] / STRENGTH[k] - 1.).abs() < 0.05));
    // After the time that 1.8 times the wind needs for five cells east and none south the
    // whole pattern stands there.
    let wind = [2., 0.];
    let mut later = field.clone();
    gusts.over(wind, tall, 64, 8., &mut field);
    gusts.pass(wind, tall, 5. * 8. / (1.8 * 2.));
    gusts.over(wind, tall, 64, 8., &mut later);
    for r in 0..64 {
        for c in 0..59 {
            assert!((later[r * 64 + c + 5][0] - field[r * 64 + c][0]).abs() < 1e-9);
        }
    }
    gusts.over([0.; 2], tall, 64, 8., &mut later);
    assert!(later.iter().all(|v| *v == [0.; 2]));
}
