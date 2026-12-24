//! Trees as stems on a plate of roots. Each holds until its own weight and the water
//! at its stem outweigh what is left of its ground, then it falls as a stiff rod.
//! Only + - * / and square roots.
use std::f64::consts::PI;

/// Fresh stem wood, kg/m³, share of a cylinder that a stem fills, and branches and
/// needles on top of the stem's own mass.
const FRESH_KG_M3: f64 = 900.;
const TAPER: f64 = 0.45;
const CROWN: f64 = 1.3;
/// Turning moment that roots withstand per kg of stem, N m/kg.
const ANCHOR: f64 = 130.;
/// Roots reach this deep under the plate, m.
const DEEP: f64 = 0.5;
const DRAG: f64 = 1.;
const WATER_KG_M3: f64 = 1000.;
const PARTS: usize = 10;
/// Numbers of a tree in a save.
pub const NUMBERS: usize = 7;

#[derive(Clone, Copy, Debug)]
pub struct Tree {
    pub at: [f64; 2],
    pub height: f64,
    /// Width of the stem at the breast and radius of the crown, m.
    pub width: f64,
    pub crown: f64,
    /// Height of the foot, m.
    pub foot: f64,
    /// Sine and cosine of the lean from upright, and its rate, 1/s.
    pub lean: [f64; 2],
    pub rate: f64,
    /// Where it leans to.
    pub way: [f64; 2],
    /// Its roots hold.
    pub holds: bool,
}

impl Tree {
    pub fn standing(at: [f64; 2], foot: f64, height: f64) -> Self {
        Self {
            at,
            height,
            width: height / 60.,
            crown: 0.6 + 0.08 * height,
            foot,
            lean: [0., 1.],
            rate: 0.,
            way: [1., 0.],
            holds: true,
        }
    }
    pub fn stem_kg(&self) -> f64 {
        0.25 * PI * self.width * self.width * self.height * TAPER * FRESH_KG_M3
    }
    /// Radius of the plate of roots, m.
    pub fn plate(&self) -> f64 {
        0.3 + 4. * self.width
    }
    pub fn numbers(&self) -> [f64; NUMBERS] {
        let ([a, b], [c, d]) = (self.lean, self.way);
        [self.foot, a, b, self.rate, c, d, f64::from(self.holds)]
    }
    /// None when no tree can be in this state.
    pub fn load(&mut self, row: &[f64]) -> Option<()> {
        let &[foot, a, b, rate, c, d, holds] = row else {
            return None;
        };
        let unit = |a: f64, b: f64| (a * a + b * b - 1.).abs() < 1e-6;
        let fits = row.iter().all(|v| v.is_finite()) && unit(a, b) && unit(c, d);
        if !fits || rate.abs() > 100. {
            return None;
        }
        (self.foot, self.lean, self.rate) = (foot, [a, b], rate);
        (self.way, self.holds) = ([c, d], holds != 0.);
        Some(())
    }

    /// Whether the ground, the weight and the water still leave it standing.
    pub fn check(&mut self, ground: impl Fn(f64, f64) -> f64, [depth, u, v]: [f64; 3], g: f64) {
        const SIDE: f64 = std::f64::consts::FRAC_1_SQRT_2;
        const RING: [[f64; 2]; 8] = [
            [1., 0.],
            [SIDE, SIDE],
            [0., 1.],
            [-SIDE, SIDE],
            [-1., 0.],
            [-SIDE, -SIDE],
            [0., -1.],
            [SIDE, -SIDE],
        ];
        // Share of the plate that still lies on ground, and where its middle went.
        let (mut kept, mut gone) = (0., [0.; 2]);
        for [a, b] in RING {
            for far in [0.45, 0.9] {
                let (a, b) = (a * far * self.plate(), b * far * self.plate());
                let lost = self.foot - ground(self.at[0] + a, self.at[1] + b);
                let part = (1. - lost / DEEP).clamp(0., 1.) / 16.;
                kept += part;
                gone[0] -= part * a;
                gone[1] -= part * b;
            }
        }
        let stem = self.stem_kg();
        let speed = (u * u + v * v).sqrt();
        let water = 0.25 * WATER_KG_M3 * DRAG * self.width * depth * depth * speed;
        let turn = [0, 1].map(|k| {
            let off = if kept > 0. { gone[k] / kept } else { 0. };
            CROWN * stem * g * off + water * [u, v][k]
        });
        let size = (turn[0] * turn[0] + turn[1] * turn[1]).sqrt();
        // Both the area that holds and the arm it holds with shrink.
        if size > ANCHOR * stem * kept * kept.sqrt() || kept < 0.05 {
            let way = if size > 1e-9 {
                turn.map(|m| m / size)
            } else {
                self.way
            };
            self.fell(way);
        }
    }
    /// Cut it, or let it go, so that it falls along `way`, a unit vector.
    pub fn fell(&mut self, way: [f64; 2]) {
        if self.holds {
            (self.holds, self.way, self.rate) = (false, way, 0.12);
        }
    }

    /// Fall for `seconds`. Returns whether it moved. It stops where the stem or the
    /// crown meets the ground.
    pub fn fall(&mut self, ground: impl Fn(f64, f64) -> f64, g: f64, seconds: f64) -> bool {
        if self.holds {
            return false;
        }
        let from = self.lean;
        let dt = seconds / PARTS as f64;
        for _ in 0..PARTS {
            // A rod that is thicker at its foot.
            self.rate += 1.3 * g / self.height * self.lean[0] * dt;
            let [s, c] = self.lean;
            let step = [s + c * self.rate * dt, c - s * self.rate * dt];
            let long = (step[0] * step[0] + step[1] * step[1]).sqrt();
            let step = step.map(|v| v / long);
            let meets = (2..=12).any(|k| {
                let t = f64::from(k) / 12.;
                let out = t * self.height * step[0];
                let under = ground(
                    self.at[0] + out * self.way[0],
                    self.at[1] + out * self.way[1],
                );
                // Branches keep the upper stem off the ground.
                let clear = 0.5 * self.width + if t > 0.4 { 0.15 * self.crown } else { 0. };
                self.foot + t * self.height * step[1] < under + clear
            });
            if meets {
                self.rate = 0.;
                break;
            }
            self.lean = step;
        }
        self.lean != from
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stands_on_whole_ground_and_falls_to_where_it_was_lost() {
        let mut tree = Tree::standing([0., 0.], 0., 24.);
        println!(
            "{:.0} kg of stem, plate {:.1} m",
            tree.stem_kg(),
            tree.plate()
        );
        tree.check(|_, _| 0., [0.; 3], 9.81);
        assert!(tree.holds);
        // A little of its ground gone changes nothing.
        tree.check(|x, _| if x > 1.2 { -2. } else { 0. }, [0.; 3], 9.81);
        assert!(tree.holds);
        // A flood at the stem of a tree on whole ground does not fell it.
        tree.check(|_, _| 0., [1.5, 2.5, 0.], 9.81);
        assert!(tree.holds);
        tree.check(|x, _| if x > -0.9 { -2. } else { 0. }, [0.; 3], 9.81);
        assert!(!tree.holds && tree.way[0] > 0.9);
        let mut seconds = 0.;
        while tree.fall(|_, _| -0.5, 9.81, 0.1) {
            seconds += 0.1;
        }
        println!("down after {seconds:.1} s, lean {:?}", tree.lean);
        assert!((2.0..8.).contains(&seconds));
        assert!(tree.lean[0] > 0.99);
    }

    #[test]
    fn a_rod_falls_as_fast_as_its_energy_says() {
        let mut tree = Tree::standing([0., 0.], 0., 20.);
        tree.fell([1., 0.]);
        let before = 0.5 * tree.rate * tree.rate;
        while tree.lean[1] > 0.5 {
            tree.fall(|_, _| -100., 9.81, 0.1);
        }
        let gained = 0.5 * tree.rate * tree.rate - before;
        let expected = 1.3 * 9.81 / 20. * (1. - tree.lean[1]);
        println!("{gained:.4} against {expected:.4}");
        assert!((gained / expected - 1.).abs() < 0.01);
    }
}
