//! Banks of soil that running water cuts and that slide when they stand too steep.
//! Water takes soil from the wet face of a bank, carries it as a cloud and drops it
//! where it slackens. What slid lies loose at the foot until water takes it too.
//! Heights are metres of soil as it lies, per cell. Only + - * / and square roots.
use crate::surface::cbrt;

const WATER_N_M3: f64 = 9810.;
/// Share of the drag of a stream that its bank feels, against its bed.
const FACE: f64 = 0.75;
/// Share that loose grains feel. The rest pushes on stones and bends.
const SKIN: f64 = 0.2;
/// Loose soil starts to move at this drag and settles below it, Pa.
const LOOSE_PA: f64 = 0.2;
/// Loose soil gives way this many times as easily as a bank.
const LOOSE: f64 = 10.;
/// Fine sand and silt sink at this speed, m/s.
const SINKING: f64 = 0.002;
/// A slide ends at this share of the steepest slope that would have stood.
const COMES_TO_REST: f64 = 0.8;
/// Water shallower than this carries nothing, m.
pub const CARRIES_M: f64 = 0.02;

#[derive(Clone, Copy)]
pub struct Bank {
    /// Drag that starts to take soil, Pa, and soil taken per drag beyond it, m³/(N s).
    pub holds_pa: f64,
    pub gives: f64,
    pub cohesion_pa: f64,
    /// Tangent of the friction angle.
    pub friction: f64,
    /// Weight of moist soil, N/m³.
    pub weight: f64,
}

/// Drag of water on its bed, Pa. `q` is discharge per width.
pub fn drag(depth: f64, q: f64, manning: f64) -> f64 {
    let u = q / depth;
    WATER_N_M3 * manning * manning * u * u / cbrt(depth)
}

impl Bank {
    /// Height that a bank face `wet` metres high under a drag loses from its cell of
    /// `cell_m`. `roots` is cohesion that they add, Pa.
    pub fn cut(&self, drag: f64, wet: f64, roots: f64, cell_m: f64, seconds: f64) -> f64 {
        // Roots hold grains as well as blocks: strength of both kinds adds up.
        let holds = self.holds_pa * (1. + roots / self.cohesion_pa);
        let over = (FACE * drag - holds).max(0.);
        self.gives * over / (1. + roots / self.cohesion_pa) * wet / cell_m * seconds
    }
    /// Height of loose soil that goes up into the water. Negative when it settles.
    pub fn stir(&self, drag: f64, loose: f64, cloud: f64, depth: f64, seconds: f64) -> f64 {
        let felt = SKIN * drag;
        if felt > LOOSE_PA {
            (LOOSE * self.gives * (felt - LOOSE_PA) * seconds).min(loose)
        } else {
            -(cloud * SINKING * (1. - felt / LOOSE_PA) * seconds / depth).min(cloud)
        }
    }
    /// Steepest slope that stands with a drop of `drop` metres. `wet` is the share of
    /// the drop that is full of water with none outside to press back. Cohesion acts
    /// on a slide that is as thick as the drop or as the soil, `deep`.
    pub fn stands(&self, drop: f64, deep: f64, wet: f64, roots: f64) -> f64 {
        self.friction * (1. - wet * WATER_N_M3 / self.weight)
            + (self.cohesion_pa + roots) / (self.weight * drop.min(deep))
    }
    /// Height that slides from a cell to the one `drop` metres below it.
    pub fn slide(&self, drop: f64, deep: f64, wet: f64, roots: f64, cell_m: f64) -> f64 {
        let steepest = self.stands(drop, deep, wet, roots) * cell_m;
        if drop <= steepest {
            return 0.;
        }
        0.5 * (drop - COMES_TO_REST * steepest)
    }
}

/// Let water carry its cloud of soil. `silt` is metres of soil per cell, `enters` the
/// soil that comes with the supply of each cell of the first row, m per second.
/// Returns what left over the last row, in metres of one cell.
pub fn carry(
    columns: usize,
    cell_m: f64,
    [depth, along, across]: [&[f64]; 3],
    silt: &mut [f64],
    next: &mut Vec<f64>,
    enters: &[f64],
    seconds: f64,
) -> f64 {
    let (w, n) = (columns, silt.len());
    next.clear();
    next.resize(n, 0.);
    let mut left = 0.;
    for i in 0..n {
        let have = silt[i];
        if have == 0. {
            continue;
        }
        if depth[i] < CARRIES_M {
            next[i] += have;
            continue;
        }
        let c = i % w;
        let west = if c > 0 { (-along[i - 1]).max(0.) } else { 0. };
        let north = if i >= w { (-across[i - w]).max(0.) } else { 0. };
        let (east, south) = (along[i].max(0.), across[i].max(0.));
        let k = seconds / (cell_m * depth[i]);
        let out = (west + north + east + south) * k;
        let k = have * if out > 1. { k / out } else { k };
        next[i] += have - (west + north + east + south) * k;
        if c > 0 {
            next[i - 1] += west * k;
        }
        if i >= w {
            next[i - w] += north * k;
        }
        if c + 1 < w {
            next[i + 1] += east * k;
        }
        if i + w < n {
            next[i + w] += south * k;
        } else {
            left += south * k;
        }
    }
    for (to, v) in next.iter_mut().zip(enters) {
        *to += v * seconds;
    }
    silt.copy_from_slice(next);
    left
}

#[cfg(test)]
mod tests {
    use super::*;
    const LOAM: Bank = Bank {
        holds_pa: 2.,
        gives: 3e-6,
        cohesion_pa: 3000.,
        friction: 0.65,
        weight: 17000.,
    };

    #[test]
    fn a_steep_wet_bank_slides_and_roots_or_water_outside_hold_it() {
        let slides = |drop, wet, roots| LOAM.slide(drop, 9., wet, roots, 1.) > 0.;
        assert!(!slides(0.7, 0., 0.));
        assert!(slides(0.7, 1., 0.) && !slides(0.7, 1., 5000.));
        assert!(slides(1.2, 0., 0.));
        // Afterwards it stands.
        let drop = 1.2 - 2. * LOAM.slide(1.2, 9., 0., 0., 1.);
        assert!(drop > 0. && !slides(drop, 0., 0.));
        // Without cohesion the limit is that of dry sand, and half of it when full.
        let sand = Bank {
            cohesion_pa: 0.,
            ..LOAM
        };
        assert!((sand.stands(1., 9., 0., 0.) - 0.65).abs() < 1e-12);
        assert!((sand.stands(1., 9., 1., 0.) / 0.65 - (1. - 9810. / 17000.)).abs() < 1e-12);
    }

    #[test]
    fn a_cloud_moves_with_the_water_and_none_is_lost() {
        let (w, n) = (4, 40);
        let (depth, along, across) = (vec![0.5; n], vec![0.; n], vec![0.5; n]);
        let mut silt = vec![0.; n];
        silt[1] = 0.01;
        let (mut next, mut left) = (Vec::new(), 0.);
        let middle = |s: &[f64]| {
            let all: f64 = s.iter().sum();
            (0..n).map(|i| s[i] * (i / w) as f64).sum::<f64>() / all
        };
        for _ in 0..25 {
            left += carry(
                w,
                1.,
                [&depth, &along, &across],
                &mut silt,
                &mut next,
                &[0.; 4],
                0.2,
            );
        }
        // 1 m/s for 5 s.
        assert!((middle(&silt) - 5.).abs() < 0.3);
        for _ in 0..100 {
            left += carry(
                w,
                1.,
                [&depth, &along, &across],
                &mut silt,
                &mut next,
                &[0.; 4],
                0.2,
            );
        }
        assert!((left + silt.iter().sum::<f64>() - 0.01).abs() < 1e-15 && left > 0.0099);
    }

    #[test]
    fn a_fast_stream_cuts_and_a_slow_one_lets_soil_settle() {
        let (flood, calm) = (drag(1.5, 3.75, 0.045), drag(0.4, 0.04, 0.045));
        println!("{flood:.0} Pa in a flood, {calm:.2} Pa in a pool");
        let hour = LOAM.cut(flood, 1., 0., 1., 3600.);
        println!("a flood takes {hour:.2} m of a bank 1 m high in an hour");
        assert!((0.1..3.).contains(&hour));
        assert!(LOAM.cut(flood, 1., 6000., 1., 3600.) < 0.4 * hour);
        assert_eq!(LOAM.cut(calm, 1., 0., 1., 3600.), 0.);
        assert!(LOAM.stir(flood, 0.1, 0., 1.5, 1.) > 0.);
        assert!(LOAM.stir(calm, 0.1, 0.001, 0.4, 1.) < 0.);
    }
}
