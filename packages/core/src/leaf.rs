//! One leaf that rain strikes. Its blade bends about its foot and twists about its
//! midrib, each as a damped spring, after Bhosale, Esmaili, Bhar and Jung (2020),
//! doi:10.1088/1748-3190/ab68a8. A drop hands over its momentum. Water that stays on the
//! blade weighs it down and slows its swing, and more stays in heavier rain (Keim,
//! Skaugset and Weiler 2006, doi:10.1016/j.advwatres.2005.07.017).
//!
//! The linear law was checked for bends up to a tenth of the length. Beyond that only
//! the lever of the load shrinks here, as the blade turns away from it. The blade is flat
//! and its petiole does not move.
/// The mature Katsura leaves of that paper: length, m, and breadth, m, mass, kg, area,
/// m², and bending stiffness EI, N m².
const LONG_M: f64 = 0.07;
const KG: f64 = 460e-6;
const AREA_M2: f64 = 40e-4;
const EI: f64 = 8e-6;
/// First mode of a cantilever, 1.875².
const FIRST: f64 = 3.5161;
/// Pace of the twist over that of the bend. The paper saw 1.5 to 2.
const TWIST: f64 = 1.75;
/// Share of critical damping: the swing falls by e in 0.7 s, where the paper saw 0.5 to
/// 1 s at 25 rad/s.
const DAMPS: f64 = 0.057;
/// Water that a wet leaf keeps, m: least, at `KEEPS_AT` mm/h, and more for each e-fold of
/// the rain. The measured branches held 0.05 to 1.1 mm and 0.2 mm more at 420 than at
/// 20 mm/h. That a leaf here holds 0.1 mm at 20 mm/h is a choice.
const KEEPS_M: [f64; 3] = [5e-5, 1e-4, 6.6e-5];
const KEEPS_AT: f64 = 20.;
/// What is more than that leaves over the tip with this lag, s. A choice.
const DRAINS_S: f64 = 3.;
/// Drying, m/s. Link, Unsworth and Marks (2004) saw 0.14 mm/h from a wet canopy.
const DRIES_MPS: f64 = 0.14e-3 / 3600.;
const WATER_KG_M3: f64 = 1000.;
/// A blade turns no farther than this, rad, up or twisted. Down it can hang.
const MOST: f64 = 1.4;

type Way = [f64; 3];
/// Sine and cosine of an angle that a blade can turn, within 1e-6. Millions a second are
/// needed, and the exact ones of `light` take ten times as long.
fn arc(x: f64) -> [f64; 2] {
    let q = x * x;
    let s = 1. - q / 6. * (1. - q / 20. * (1. - q / 42. * (1. - q / 72. * (1. - q / 110.))));
    let c = 1.
        - q / 2.
            * (1. - q / 12. * (1. - q / 30. * (1. - q / 56. * (1. - q / 90. * (1. - q / 132.)))));
    [x * s, c]
}
fn dot(a: Way, b: Way) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: Way, b: Way) -> Way {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn unit(a: Way) -> Option<Way> {
    let long = dot(a, a).sqrt();
    (long > 1e-9).then(|| a.map(|v| v / long))
}

/// How a leaf grows, in the world with y up.
#[derive(Clone, Copy, Debug)]
pub struct Blade {
    /// From its foot to its tip, from its midrib to its side, and the level axis that it
    /// sags about. Unit vectors.
    along: Way,
    aside: Way,
    hinge: Way,
    /// How far a metre of it reaches sideways, m.
    level: f64,
    /// Length and breadth, m.
    pub size: [f64; 2],
    area: f64,
    kg: f64,
    /// Springs of the bend and of the twist, N m.
    springs: [f64; 2],
}

/// Bend and its rate, twist and its rate, rad and 1/s, and water on the blade, m.
#[derive(Clone, Copy, Debug, Default)]
pub struct Leaf {
    pub bend: f64,
    pub bends: f64,
    pub twist: f64,
    pub twists: f64,
    pub film: f64,
}

/// Water that a leaf keeps in rain of `mm_per_h`, m.
pub fn keeps(mm_per_h: f64) -> f64 {
    let [least, at, more] = KEEPS_M;
    (at + more * (mm_per_h.max(1e-3) / KEEPS_AT).ln()).max(least)
}

impl Blade {
    /// A leaf from its foot to its `tip` with the way to its side, m, and its area, m².
    /// Tissue is as thick as that of the measured leaf, so its spring follows from its
    /// breadth and length. None when it has no size.
    pub fn new(tip: Way, side: Way, area: f64) -> Option<Self> {
        let along = unit(tip)?;
        let off = dot(side, along);
        let aside = unit([0, 1, 2].map(|k| side[k] - off * along[k]))?;
        let size = [dot(tip, tip).sqrt(), 2. * dot(side, aside)];
        if !(area > 0. && size.iter().all(|v| (1e-3..1.).contains(v))) {
            return None;
        }
        let kg = KG / AREA_M2 * area;
        let ratio = LONG_M / size[0];
        let pace = FIRST * (EI / (KG * LONG_M * LONG_M * LONG_M)).sqrt() * ratio * ratio;
        let [long, wide] = Self::turns(kg, size);
        let fast = TWIST * pace;
        Some(Self {
            along,
            aside,
            // One that stands upright sags to its face.
            hinge: unit(cross(along, [0., -1., 0.])).unwrap_or(aside),
            level: (along[0] * along[0] + along[2] * along[2]).sqrt(),
            size,
            area,
            kg,
            springs: [long * pace * pace, wide * fast * fast],
        })
    }
    /// Turning inertia about the foot, of a rod, and about the midrib, of an ellipse.
    fn turns(kg: f64, [long, wide]: [f64; 2]) -> [f64; 2] {
        [kg * long * long / 3., kg * wide * wide / 16.]
    }
    fn wet_kg(&self, film: f64) -> f64 {
        WATER_KG_M3 * film * self.area
    }
    /// The way from the foot to a point that is `far` along the midrib and `off` to its
    /// side, both m, when the blade is bent and twisted.
    pub fn point(&self, leaf: &Leaf, far: f64, off: f64) -> Way {
        // The blade curves, so a point turns by its share of the bend.
        let [s, c] = arc(leaf.twist);
        let lift = cross(self.along, self.aside);
        let at = [0, 1, 2].map(|k| far * self.along[k] + off * (c * self.aside[k] + s * lift[k]));
        let [s, c] = arc(leaf.bend * (far / self.size[0]).clamp(0., 1.));
        let (up, over) = (dot(self.hinge, at), cross(self.hinge, at));
        [0, 1, 2].map(|k| c * at[k] + s * over[k] + (1. - c) * up * self.hinge[k])
    }
    /// A drop of `kg` that flies with `speed`, m/s, lands `far` and `off`. All of its
    /// momentum goes in, as on a wet leaf. Its water stays until it drains.
    pub fn strike(&self, leaf: &mut Leaf, kg: f64, speed: Way, [far, off]: [f64; 2]) {
        let at = self.point(leaf, far, off);
        let turn = cross(at, speed.map(|v| kg * v));
        let [long, wide] = Self::turns(self.kg + self.wet_kg(leaf.film), self.size);
        // It leaves together with the blade, so its own mass slows the turn.
        let meets = |rate: f64, gets: f64, turns: f64, arm: f64| {
            (rate * turns + gets) / (turns + kg * arm * arm)
        };
        leaf.bends = meets(leaf.bends, dot(turn, self.hinge), long, far);
        leaf.twists = meets(leaf.twists, dot(turn, self.along), wide, off);
        leaf.film += kg / (WATER_KG_M3 * self.area);
    }
    /// Turning moment of the water, N m, when the blade is bent.
    fn load(&self, leaf: &Leaf, g: f64) -> f64 {
        let [s, c] = arc(leaf.bend);
        0.5 * self.size[0] * g * self.wet_kg(leaf.film) * (self.level * c + self.along[1] * s)
    }
    /// Let it swing for `seconds` in rain that lets it keep `keeps` m of water. The middle
    /// of the step counts, so it gains no energy at any length of it.
    pub fn swing(&self, leaf: &mut Leaf, keeps: f64, g: f64, seconds: f64) {
        let still = leaf.bends.abs() + leaf.twists.abs() + leaf.bend.abs() + leaf.twist.abs();
        if leaf.film == 0. && still < 1e-4 {
            *leaf = Leaf::default();
            return;
        }
        let turns = Self::turns(self.kg + self.wet_kg(leaf.film), self.size);
        let half = 0.5 * seconds;
        let step = |at: &mut f64, rate: &mut f64, spring: f64, turns: f64, load: f64| {
            let stiff = spring / turns;
            let damp = 2. * DAMPS * stiff.sqrt();
            let mean = (*rate + half * (load / turns - stiff * *at))
                / (1. + half * damp + half * half * stiff);
            *at += seconds * mean;
            *rate = 2. * mean - *rate;
            if at.abs() > MOST {
                (*at, *rate) = (at.clamp(-MOST, MOST), 0.);
            }
        };
        let load = self.load(leaf, g);
        step(
            &mut leaf.bend,
            &mut leaf.bends,
            self.springs[0],
            turns[0],
            load,
        );
        step(
            &mut leaf.twist,
            &mut leaf.twists,
            self.springs[1],
            turns[1],
            0.,
        );
        let over = (leaf.film - keeps).max(0.);
        leaf.film -= over * seconds / (DRAINS_S + seconds);
        leaf.film = (leaf.film - DRIES_MPS * seconds).max(0.);
    }
    /// At rest with this much water, m.
    pub fn rest(&self, film: f64, g: f64) -> Leaf {
        let mut leaf = Leaf {
            film,
            ..Leaf::default()
        };
        // The lever shrinks as it sags. Half a step at a time settles for any load.
        for _ in 0..24 {
            let next = self.load(&leaf, g) / self.springs[0];
            leaf.bend = (0.5 * (leaf.bend + next)).clamp(-MOST, MOST);
        }
        leaf
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const G: f64 = 9.81;

    /// The measured leaf, level.
    fn katsura() -> Blade {
        Blade::new([LONG_M, 0., 0.], [0., 0., 0.03], AREA_M2).unwrap()
    }

    #[test]
    fn angles_are_good_enough() {
        for k in -140..=140 {
            let x = f64::from(k) / 100.;
            let [s, c] = arc(x);
            assert!((s - x.sin()).abs() < 1e-6 && (c - x.cos()).abs() < 1e-6);
        }
    }

    #[test]
    fn a_drop_moves_the_measured_leaf_as_measured() {
        let blade = katsura();
        // 25 mg at 1.4 m/s, the paper's 25 µJ, at 0.6 of the length.
        let mut leaf = Leaf::default();
        blade.strike(&mut leaf, 25e-6, [0., -1.4, 0.], [0.6 * LONG_M, 0.]);
        assert!(leaf.bends > 0. && leaf.twists.abs() < 1e-9);
        leaf.film = 0.;
        let given = 0.5 * Blade::turns(KG, blade.size)[0] * leaf.bends * leaf.bends;
        let (mut most, mut last, mut crossings, mut late) = (0_f64, 0., 0, 0_f64);
        for k in 0..2400 {
            blade.swing(&mut leaf, 0., G, 1. / 2400.);
            most = most.max(leaf.bend);
            late = if k >= 1680 { late.max(leaf.bend) } else { 0. };
            crossings += u32::from(last < 0. && leaf.bend >= 0.);
            last = leaf.bend;
        }
        let tip = most * LONG_M * 1000.;
        println!(
            "gets {:.2} µJ, tip {tip:.1} mm, {crossings} swings/s, {late:.4} of {most:.4} left after 0.7 s",
            given * 1e6
        );
        // The paper saw up to 2.5 µJ and tips at 0.01 to 0.1 of the length.
        assert!((0.5..2.5).contains(&(given * 1e6)) && (0.01..0.1).contains(&most));
        assert!((3..=5).contains(&crossings));
        assert!((0.25..0.45).contains(&(late / most)));
        // Off the midrib it twists, faster than it bends.
        let mut leaf = Leaf::default();
        blade.strike(&mut leaf, 25e-6, [0., -1.4, 0.], [0.5 * LONG_M, 0.02]);
        assert!(leaf.twists.abs() > 1.);
    }

    #[test]
    fn heavier_rain_leaves_it_hanging_lower_and_dry_air_lifts_it() {
        let blade = katsura();
        let mut before = 0.;
        for rain in [5., 25., 100.] {
            let rest = blade.rest(keeps(rain), G);
            // It hangs where the water and the spring balance.
            let off = blade.load(&rest, G) - blade.springs[0] * rest.bend;
            println!(
                "{rain} mm/h: {:.2} mm, {:.1}°",
                rest.film * 1e3,
                rest.bend.to_degrees()
            );
            assert!(off.abs() < 1e-6 * blade.springs[0] && rest.bend > before + 0.05);
            before = rest.bend;
        }
        // A cantilever with the same load spread along it bends as far while it is small.
        let film = 1e-5;
        let beam = blade.wet_kg(film) * G * LONG_M * LONG_M / (8. * EI);
        assert!((blade.rest(film, G).bend / beam - 1.).abs() < 0.05);
        let mut leaf = blade.rest(keeps(100.), G);
        for _ in 0..120 * 30 {
            blade.swing(&mut leaf, keeps(0.), G, 1. / 120.);
        }
        assert!(leaf.bend < 0.4 * before && leaf.film > 0.);
        for _ in 0..3600 {
            blade.swing(&mut leaf, keeps(0.), G, 1.);
        }
        assert!(leaf.film == 0. && leaf.bend.abs() < 1e-3);
    }

    #[test]
    fn no_step_or_drop_shakes_it_loose() {
        let blade = Blade::new([0.02, 0.02, 0.], [0., 0.001, 0.01], 4e-4).unwrap();
        let mut leaf = Leaf::default();
        for k in 0..20_000 {
            let off = if k % 3 == 0 { 0.008 } else { -0.008 };
            blade.strike(&mut leaf, 1e-4, [2., -9., 1.], [0.02, off]);
            blade.swing(
                &mut leaf,
                keeps(500.),
                G,
                if k % 2 == 0 { 0.1 } else { 0.008 },
            );
            assert!(leaf.bend.abs() <= MOST && leaf.twist.abs() <= MOST && leaf.film < 0.1);
        }
        for bad in [[0.; 3], [f64::NAN; 3], [2., 0., 0.]] {
            assert!(Blade::new(bad, [0., 0., 0.01], 1e-3).is_none());
        }
        assert!(Blade::new([0.05, 0., 0.], [0.02, 0., 0.], 1e-3).is_none());
    }
}
