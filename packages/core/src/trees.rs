//! Trees as stems on a plate of roots. Each holds until its own weight and the water
//! at its stem outweigh what is left of its ground, then it falls as a stiff rod.
//! In wind the stem bends as a beam in its first mode, and limbs and blades of grass
//! bend with the wind of the moment. What falls into water throws it aside.
//! Only + - * / and square roots.
use crate::light::AIR;
use std::f64::consts::PI;

/// Fresh stem wood, kg/m³, share of a cylinder that a stem fills, and branches and
/// needles on top of the stem's own mass.
pub const FRESH_KG_M3: f64 = 900.;
pub const TAPER: f64 = 0.45;
pub const CROWN: f64 = 1.3;
/// Turning moment that roots withstand per kg of stem, N m/kg.
const ANCHOR: f64 = 130.;
/// Roots reach this deep under the plate, m.
const DEEP: f64 = 0.5;
const DRAG: f64 = 1.;
const WATER_KG_M3: f64 = 1000.;
const PARTS: usize = 10;
/// Drag of a conifer crown and the wind that would halve its face, after Rudnicki,
/// Mitchell and Novak (2004): 0.47 and about 60% of its face left at 20 m/s.
const CROWN_DRAG: f64 = 0.47;
const FOLDS_MPS: f64 = 30.;
/// Bending stiffness of green wood, Pa. Jackson et al. (2019) take 9.5 GPa.
const STIFF_PA: f64 = 9.5e9;
/// First mode of a uniform cantilever: 1.875² / 4, for the pace in 1/s of a round stem.
const FIRST: f64 = 0.879;
/// Shape of that mode is taken as height squared. Share of the stem's mass that moves
/// with the top, for a stem that tapers and a crown that the wind meets mostly at
/// 0.75 of the height, as wind grows quickly there.
const MOVES: f64 = 0.11;
pub const MIDDLE: f64 = 0.75;
/// Damping inside the wood and between crowns, as a share of critical. Air adds its own.
const DAMPS: f64 = 0.05;
/// Largest bend, as a share of the height. The beam is linear and holds for less.
const MOST_BEND: f64 = 0.3;
/// Bend at the tip over the length of a limb per (m/s)²: a cantilever 60 times as long as
/// it is thick, half as broad with its twigs as it is long.
const LIMB: f64 = 4.9e-4;
/// The same for a blade of grass 25 cm long, 4 mm wide and 0.3 mm thick of 1 GPa, by the
/// wind at 4 m. At the grass 0.39 of that is left (log profile over litter of 3 cm).
const BLADE: f64 = 0.076;
/// Pace of that blade when it springs back, 1/s: first mode of a cantilever of 800 kg/m³,
/// and its damping as a share of critical, which is assumed.
const SPRINGS: f64 = 5.45;
const SETTLES: f64 = 0.1;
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
    /// `wind` is what the air and the bent crown add to the turning moment, N m.
    pub fn check(
        &mut self,
        ground: impl Fn(f64, f64) -> f64,
        [depth, u, v]: [f64; 3],
        wind: [f64; 2],
        g: f64,
    ) {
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
            CROWN * stem * g * off + water * [u, v][k] + wind[k]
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
    /// Force of the air on the crown over the square of the wind, kg/m, at a wind.
    fn catches(&self, speed: f64) -> f64 {
        let face = PI * self.crown * 0.35 * self.height;
        0.5 * AIR * CROWN_DRAG * face / (1. + speed / FOLDS_MPS)
    }
    /// What the wind needs to know of it to bend it.
    pub fn beam(&self) -> Beam {
        let kg = MOVES * self.stem_kg();
        Beam {
            pace: FIRST * self.width / (self.height * self.height)
                * (STIFF_PA / FRESH_KG_M3).sqrt(),
            catches: MIDDLE * MIDDLE * self.catches(0.) / kg,
            most: MOST_BEND * self.height,
        }
    }
    /// Turning moment at the foot, N m, of the wind in the crown and of the weight that
    /// hangs over when the stem is bent.
    pub fn strain(&self, bend: &[f64; 4], wind: [f64; 2], g: f64) -> [f64; 2] {
        let speed = (wind[0] * wind[0] + wind[1] * wind[1]).sqrt();
        let push = self.catches(speed) * speed * MIDDLE * self.height;
        let hangs = CROWN * self.stem_kg() * g * 2. * MOVES;
        [0, 1].map(|k| push * wind[k] + hangs * bend[k])
    }

    /// Where a falling stem that leant by `from` a moment ago now meets the stem of
    /// `other` or its limbs: place along it, height on the other, both m, and how deep
    /// the limbs reach into each other, 0 to 1. The last is 1 when the stems meet.
    pub fn meets(&self, from: [f64; 2], other: &Tree) -> Option<[f64; 3]> {
        let off = [other.at[0] - self.at[0], other.at[1] - self.at[1]];
        let ahead = off[0] * self.way[0] + off[1] * self.way[1];
        let aside = (off[0] * self.way[1] - off[1] * self.way[0]).abs();
        let reach = |[s, c]: [f64; 2]| {
            let place = ahead / s.max(1e-9);
            let high = self.foot + place * c - other.foot;
            (place < self.height && high > 0. && high < other.height).then_some([place, high])
        };
        if ahead < 0.5 || aside > self.crown + other.crown || reach(from).is_some() {
            return None;
        }
        let [place, high] = reach(self.lean)?;
        if aside < 0.5 * (self.width + other.width) {
            return Some([place, high, 1.]);
        }
        let wide = |t: &Tree, up: f64| {
            let up = up / t.height;
            if up > 0.4 {
                t.crown * (1. - up) / 0.6
            } else {
                0.
            }
        };
        let room = wide(self, place) + wide(other, high);
        (aside < room).then(|| [place, high, 0.9 * (1. - aside / room)])
    }
    /// Turning inertia about the foot, kg m². A rod that is thicker at its foot turns
    /// with a fifth of its mass at the top.
    fn turns(&self) -> f64 {
        0.2 * CROWN * self.stem_kg() * self.height * self.height
    }
    /// A falling stem strikes a standing one at `[place, high, deep]` of `meets`. The
    /// one that stands gives way as a beam, so the blow peaks at the pace of the fall
    /// times the root of its stiffness there and the inertia of what falls. Returns
    /// the speed that its top takes, m/s, or None when that tears its roots.
    pub fn knock(&mut self, other: &mut Tree, [place, high, deep]: [f64; 3]) -> Option<f64> {
        let up = high / other.height;
        let moves = MOVES * other.stem_kg() / (up * up * up * up);
        let turns = self.turns();
        if deep == 1. {
            let pace = other.beam().pace;
            // A cantilever is stiffer nearer its foot, with the cube of the height.
            let stiff = MOVES * other.stem_kg() * pace * pace / (up * up * up);
            let force = self.rate * (stiff * turns).sqrt();
            if force * high > ANCHOR * other.stem_kg() {
                // Both go on together.
                let both = self.rate * turns / (turns + other.turns());
                other.fell(self.way);
                other.rate = other.rate.max(both);
                self.rate = both;
                return None;
            }
        }
        // Limbs share their momentum with the crown that they brush.
        let limbs = deep * (CROWN - 1.) * self.stem_kg();
        let speed = self.rate * place * self.lean[1].abs();
        let gets = speed * limbs / (limbs + moves);
        self.rate *= turns / (turns + limbs * place * place * moves / (limbs + moves));
        Some((gets / (up * up)).min(2. * other.beam().most * other.beam().pace))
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

    /// What went into water since the stem leant by `from` at `rate`: parts of the stem,
    /// and the limbs that hang under it from 0.4 of its height on. `level` gives the
    /// surface of the water at a place and its depth. Each part shares its momentum with
    /// the water it drives aside, a round of its own size (von Karman 1929), and the tree
    /// slows by that. `into` gets the place, the speed that this water leaves with, m/s,
    /// and its mass, kg.
    pub fn strike(
        &mut self,
        (from, rate): ([f64; 2], f64),
        step_m: f64,
        level: impl Fn(f64, f64) -> Option<[f64; 2]>,
        mut into: impl FnMut([f64; 2], f64, f64),
    ) {
        let n = (self.height / step_m) as usize + 1;
        let part = self.height / n as f64;
        let line = self.stem_kg() / n as f64;
        let round = 0.25 * PI * self.width * self.width;
        let mut taken = 0.;
        for k in 0..n {
            let out = (k as f64 + 0.5) * part;
            let far = out * self.lean[0];
            let mut enters = |aside: f64, hangs: f64, kg: f64, water: &dyn Fn(f64) -> f64| {
                let [e, s] = self.way;
                let at = [
                    self.at[0] + far * e - aside * s,
                    self.at[1] + far * s + aside * e,
                ];
                let Some([top, depth]) = level(at[0], at[1]) else {
                    return;
                };
                let low = |lean: [f64; 2]| self.foot + out * lean[1] - hangs;
                if low(from) < top || low(self.lean) >= top {
                    return;
                }
                let water = water(depth);
                into(at, rate * out * kg / (kg + water), water);
                taken += water * out * out;
            };
            enters(0., 0.5 * self.width, line, &|depth| {
                WATER_KG_M3 * part * round.min(depth * self.width)
            });
            let up = out / self.height;
            if up > 0.4 {
                // A cone of limbs. Each displaces its own size, thick or thin.
                let wide = self.crown * (1. - up) / 0.6;
                let kg = (CROWN - 1.) * self.stem_kg() / (0.6 * n as f64) / 3.;
                for aside in [-0.6, 0., 0.6] {
                    let hangs = wide * (1. - aside * aside);
                    enters(aside * wide, hangs, kg, &|_| kg * WATER_KG_M3 / FRESH_KG_M3);
                }
            }
        }
        let turns = self.turns();
        self.rate *= turns / (turns + taken);
    }
}
/// Plants that a hand pressed aside and let go.
#[derive(Clone, Copy)]
pub struct Touch {
    pub at: [f64; 2],
    /// Sine of the angle at which grass leans there, and its rate, 1/s.
    pub lean: [f64; 2],
    pub rate: [f64; 2],
}
impl Touch {
    /// Let it spring back for `seconds`. Returns whether it still moves. The middle of
    /// the step counts, so it gains no energy at any length of it.
    pub fn spring(&mut self, seconds: f64) -> bool {
        let half = 0.5 * SPRINGS * seconds;
        for k in 0..2 {
            let (lean, rate) = (self.lean[k], self.rate[k]);
            let mean = (rate - half * SPRINGS * lean) / (1. + 2. * SETTLES * half + half * half);
            self.lean[k] = lean + mean * seconds;
            self.rate[k] = 2. * mean - rate;
        }
        let [[a, b], [c, d]] = [self.lean, self.rate.map(|v| v / SPRINGS)];
        a * a + b * b + c * c + d * d > 1e-4
    }
}
/// A stem that wind bends.
#[derive(Clone, Copy)]
pub struct Beam {
    /// Of its swing, 1/s.
    pace: f64,
    /// Push per moving mass and square of the wind, 1/m.
    catches: f64,
    /// Farthest that the top may be from upright, m.
    most: f64,
}
impl Beam {
    /// Let `wind` at the crown bend it for `seconds`. `bend` is how far the top is from
    /// upright, m, and its speed. Steps of any length stay stable.
    pub fn sway(&self, bend: &mut [f64; 4], wind: [f64; 2], seconds: f64) {
        let part = MIDDLE * MIDDLE;
        let met = [wind[0] - part * bend[2], wind[1] - part * bend[3]];
        let speed = (met[0] * met[0] + met[1] * met[1]).sqrt();
        let push = self.catches * speed / (1. + speed / FOLDS_MPS);
        // The middle of the step, solved for its speed.
        let half = 0.5 * seconds;
        let spring = self.pace * self.pace;
        let damp = 2. * DAMPS * self.pace + push * part;
        let under = 1. / (1. + half * damp + half * half * spring);
        for k in 0..2 {
            let (at, was) = (bend[k], bend[k + 2]);
            let mid = (was + half * (push * wind[k] - spring * at)) * under;
            bend[k] = at + seconds * mid;
            bend[k + 2] = 2. * mid - was;
        }
        let far = bend[0] * bend[0] + bend[1] * bend[1];
        if far > self.most * self.most {
            let share = self.most / far.sqrt();
            *bend = [bend[0] * share, bend[1] * share, 0., 0.];
        }
    }
}
/// How far the tip of a limb bends in a wind, as a share of its length, along x and z.
pub fn limb(wind: [f64; 2]) -> [f64; 2] {
    let speed = (wind[0] * wind[0] + wind[1] * wind[1]).sqrt();
    wind.map(|v| LIMB * speed * v / (1. + speed / FOLDS_MPS))
}
/// Farthest that a limb trails in a stream, as a share of its length. By eye.
const TRAILS: f64 = 0.5;
/// How far the tip of a limb under water trails in a stream, as a share of its length:
/// the bend in air with the density of water, and limbs that fold as `wood` has them.
pub fn trails(speed: f64) -> f64 {
    let bend = LIMB * WATER_KG_M3 / AIR * speed * speed * crate::wood::folds(speed);
    bend / (1. + (bend / TRAILS) * (bend / TRAILS)).sqrt()
}
/// Pace of a limb under water against that in air: it takes as much water along as it
/// displaces.
pub fn slows() -> f64 {
    (FRESH_KG_M3 / (FRESH_KG_M3 + WATER_KG_M3)).sqrt()
}
/// How far a blade of grass leans in the wind 4 m above it, as the sine of its angle, along x and z.
pub fn blade(wind: [f64; 2]) -> [f64; 2] {
    let speed = (wind[0] * wind[0] + wind[1] * wind[1]).sqrt();
    let bends = BLADE * speed * speed;
    let lean = BLADE * speed / (1. + bends * bends).sqrt();
    wind.map(|v| v * lean)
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
        tree.check(|_, _| 0., [0.; 3], [0.; 2], 9.81);
        assert!(tree.holds);
        // A little of its ground gone changes nothing.
        tree.check(
            |x, _| if x > 1.2 { -2. } else { 0. },
            [0.; 3],
            [0.; 2],
            9.81,
        );
        assert!(tree.holds);
        // A flood at the stem of a tree on whole ground does not fell it.
        tree.check(|_, _| 0., [1.5, 2.5, 0.], [0.; 2], 9.81);
        assert!(tree.holds);
        tree.check(
            |x, _| if x > -0.9 { -2. } else { 0. },
            [0.; 3],
            [0.; 2],
            9.81,
        );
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
    fn a_stem_sways_at_the_pace_of_its_beam_and_comes_to_rest_where_the_wind_holds_it() {
        let tree = Tree::standing([0., 0.], 0., 24.);
        let mut bend = [0.5, 0., 0., 0.];
        let (mut turns, mut before) = (0, bend[0]);
        for _ in 0..1000 {
            tree.beam().sway(&mut bend, [0.; 2], 0.1);
            turns += usize::from(before > 0. && bend[0] <= 0.);
            before = bend[0];
        }
        let hz = turns as f64 / 100.;
        println!("{hz} Hz, {:.4} m left", bend[0]);
        // 3.516/(2 pi) d/(4 h²) sqrt(E/rho) of a uniform cantilever.
        let beam = 0.1399 * 0.4 / (24. * 24.) * (9.5e9_f64 / 900.).sqrt();
        assert!((hz / beam - 1.).abs() < 0.05, "{beam}");
        assert!(bend[0].abs() < 0.005);
        for speed in [2., 6., 15.] {
            let mut bend = [0.; 4];
            for _ in 0..3000 {
                tree.beam().sway(&mut bend, [speed, 0.], 0.1);
            }
            let force = tree.catches(speed) * speed * speed * MIDDLE * MIDDLE;
            let pace = std::f64::consts::TAU * beam;
            let held = force / (MOVES * tree.stem_kg() * pace * pace);
            println!("{speed} m/s bends it {:.2} m", bend[0]);
            assert!((bend[0] / held - 1.).abs() < 0.01 && bend[1] == 0.);
        }
        // A sapling is stiff for a step of 0.1 s and still keeps its head.
        let young = Tree::standing([0., 0.], 0., 1.5);
        let mut bend = [0.; 4];
        for k in 0..2000 {
            young
                .beam()
                .sway(&mut bend, [f64::from(k % 7) * 3., -4.], 0.1);
            assert!(bend[0].abs() <= 0.45 && bend[1].abs() <= 0.45);
        }
    }

    #[test]
    fn grass_springs_back_past_upright_and_settles() {
        let mut touch = Touch {
            at: [0.; 2],
            lean: [0.8, -0.3],
            rate: [0.; 2],
        };
        let (mut least, mut ticks) = (1_f64, 0);
        while touch.spring(0.1) {
            least = least.min(touch.lean[0]);
            ticks += 1;
        }
        // e^(-pi z / sqrt(1 - z²)) of it on the other side.
        assert!((least / 0.8 + 0.73).abs() < 0.05, "{least}");
        assert!((40..120).contains(&ticks), "{ticks}");
    }

    #[test]
    fn wind_fells_a_tree_only_in_a_storm() {
        let holds = |speed: f64| {
            let mut tree = Tree::standing([0., 0.], 0., 24.);
            let mut bend = [0.; 4];
            for _ in 0..600 {
                tree.beam().sway(&mut bend, [0., speed], 0.1);
            }
            let strain = tree.strain(&bend, [0., speed], 9.81);
            tree.check(|_, _| 0., [0.; 3], strain, 9.81);
            (tree.holds, tree.way)
        };
        assert!(holds(12.).0);
        let least = (12..60).find(|&v| !holds(f64::from(v)).0).unwrap();
        println!("falls at {least} m/s at the crown");
        assert!((18..40).contains(&least) && holds(f64::from(least)).1[1] > 0.99);
    }

    #[test]
    fn a_stem_that_falls_into_water_gives_it_momentum_once() {
        let mut tree = Tree::standing([0., 0.], 1., 20.);
        tree.fell([1., 0.]);
        let river = |x: f64, _: f64| (4. ..14.).contains(&x).then_some([0., 0.8]);
        let (mut hits, mut fastest) = (Vec::new(), 0_f64);
        loop {
            let from = (tree.lean, tree.rate);
            if !tree.fall(
                |x, _| if (4. ..14.).contains(&x) { -0.8 } else { 0. },
                9.81,
                0.1,
            ) {
                break;
            }
            tree.strike(from, 0.5, river, |at, speed, kg| {
                hits.push(at[0]);
                fastest = fastest.max(speed);
                assert!(speed >= 0. && kg > 0.);
            });
        }
        println!("{} parts, up to {fastest:.1} m/s", hits.len());
        // Limbs weigh about as much as the water they drive aside.
        assert!(hits.len() > 5 && (3. ..14.).contains(&fastest));
        // No part goes in twice: at most three sides of limbs and the stem at a place.
        let most = |x: f64| hits.iter().filter(|h| (**h - x).abs() < 0.24).count();
        assert!(hits.iter().all(|x| most(*x) <= 4));
    }

    #[test]
    fn a_falling_stem_takes_a_slim_one_along_and_only_shakes_a_stout_one() {
        let mut falls = Tree::standing([0., 0.], 0., 25.);
        falls.fell([1., 0.]);
        let before = [0.5, 0.75_f64.sqrt()];
        (falls.lean, falls.rate) = ([0.6, 0.8], 0.8);
        let at = |x: f64, z: f64, tall: f64| Tree::standing([x, z], 0., tall);
        // Its tip comes down past 12.5 m, so nothing beyond meets it, nor behind.
        assert!(falls.meets(before, &at(16., 0., 25.)).is_none());
        assert!(falls.meets(before, &at(-14., 0., 25.)).is_none());
        let met = falls.meets(before, &at(14., 0., 25.)).unwrap();
        assert_eq!(met[2], 1.);
        let (mut one, mut slim) = (falls, at(14., 0., 20.));
        assert!(one.knock(&mut slim, met).is_none() && !slim.holds);
        assert!(one.rate < 0.8 && slim.rate == one.rate);
        let mut slow = falls;
        slow.rate = 0.2;
        let mut stout = at(14., 0., 30.);
        assert!(slow.knock(&mut stout, met).unwrap() > 0. && stout.holds);
        // Crowns brush at the side, and stems that pass far off do not.
        let mut near = at(14., 0.8, 25.);
        let brush = falls.meets(before, &near).unwrap();
        assert!(brush[2] < 1.);
        let mut one = falls;
        let shakes = one.knock(&mut near, brush).unwrap();
        assert!(shakes > 0.1 && one.rate < 0.8 && near.holds, "{shakes}");
        assert!(falls.meets(before, &at(14., 9., 25.)).is_none());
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
