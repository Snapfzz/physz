//! Water in the ground. A topsoil that wets from above by Green and Ampt (1911)
//! and drains by Clapp and Hornberger (1978), over a subsoil that holds back its
//! field capacity and lets the rest stand on the rock and flow sideways after
//! Darcy and Dupuit. Water meets the surface where the ground is full.
//! Only + - * / and square roots. Volumes are metres of water on the cell.

/// One kind of soil.
#[derive(Clone, Copy)]
pub struct Soil {
    /// Pore volume and the share of the soil that it holds against gravity.
    pub porosity: f64,
    pub field: f64,
    /// Suction at the wetting front, m of water.
    pub suction_m: f64,
    /// Saturated conductivity downwards and sideways, m/s.
    pub down_mps: f64,
    pub sideways_mps: f64,
    /// Exponent 2b + 3 of the conductivity against saturation.
    pub exponent: u32,
    /// Thickness of the topsoil, m.
    pub top_m: f64,
}

impl Soil {
    pub fn valid(&self) -> bool {
        self.field > 0.
            && self.field < self.porosity
            && self.porosity < 1.
            && [self.suction_m, self.down_mps, self.sideways_mps]
                .iter()
                .all(|v| *v >= 0. && v.is_finite())
            && self.top_m > 0.
            && self.top_m.is_finite()
    }
    /// Water that leaves the ground by gravity, as a share of its volume.
    fn free(&self) -> f64 {
        self.porosity - self.field
    }
    fn room(&self, soil_m: f64) -> (f64, f64) {
        (
            self.porosity * self.top_m,
            self.porosity * (soil_m - self.top_m),
        )
    }
}

/// Water on the surface, in the topsoil and in the subsoil of one cell, m.
pub type Column = [f64; 3];

/// Move what does not fit back up. Every volume keeps its water.
pub fn settle(soil: &Soil, soil_m: f64, column: &mut Column) {
    let (top, sub) = soil.room(soil_m);
    let up = (column[2] - sub).max(0.);
    column[2] -= up;
    column[1] += up;
    let up = (column[1] - top).max(0.);
    column[1] -= up;
    column[0] += up;
}

/// Let rain (m) and the film soak in and the topsoil drain for `seconds`.
/// `soil_m` is the depth of the ground to the rock, more than the topsoil.
pub fn soak(soil: &Soil, soil_m: f64, column: &mut Column, rain_m: f64, seconds: f64) {
    let (top, sub) = soil.room(soil_m);
    let can = soil.down_mps * seconds;
    let wet = column[1] / top;
    let mut drained = can;
    for _ in 0..soil.exponent {
        drained *= wet;
    }
    let drained = drained.min(sub - column[2]).max(0.).min(column[1]);
    column[1] -= drained;
    column[2] += drained;
    column[0] += rain_m;
    // What stands above field capacity is the water behind the wetting front:
    // d front / dt = K (1 + suction * room / front), taken at the end of the step.
    let front = (column[1] - soil.field * soil.top_m).max(0.);
    let b = front - can;
    let pull = can * (front + soil.suction_m * soil.free());
    let taken = 0.5 * ((b * b + 4. * pull).sqrt() - b);
    let taken = taken.min(column[0]).min(top - column[1]).max(0.);
    column[0] -= taken;
    column[1] += taken;
}

/// Height of standing ground water above the rock, m. It continues in the film
/// where the ground is full.
pub fn table(soil: &Soil, soil_m: f64, column: &Column) -> f64 {
    let (top, sub) = soil.room(soil_m);
    let under = soil_m - soil.top_m;
    if column[2] < sub * (1. - 1e-9) {
        return (column[2] - soil.field * under).max(0.) / soil.free();
    }
    if column[1] < top * (1. - 1e-9) {
        return under + (column[1] - soil.field * soil.top_m).max(0.) / soil.free();
    }
    soil_m + column[0]
}

/// Water (m) that seeps from cell `a` to cell `b` in `seconds`, below zero the
/// other way. Each holds the bed of the ground, the depth of its soil, its table
/// and the free water that it can give, all in m.
pub fn seep(soil: &Soil, a: [f64; 4], b: [f64; 4], cell_m: f64, seconds: f64) -> f64 {
    let drop = (a[0] - a[1] + a[2]) - (b[0] - b[1] + b[2]);
    let from = if drop > 0. { a } else { b };
    let thick = from[2].min(from[1]);
    let flow = soil.sideways_mps * thick * drop.abs() * seconds / (cell_m * cell_m);
    // A quarter of the gap per face keeps the exchange stable, a quarter of the
    // water keeps it positive.
    let flow = flow
        .min(0.25 * soil.free() * drop.abs())
        .min(0.25 * from[3]);
    if drop > 0. { flow } else { -flow }
}

/// Free water of the subsoil, m. This is what `seep` may take.
pub fn loose(soil: &Soil, soil_m: f64, column: &Column) -> f64 {
    (column[2] - soil.field * (soil_m - soil.top_m)).max(0.)
}

#[cfg(test)]
mod tests {
    use super::*;

    // Sandy loam. Porosity and conductivity from Clapp and Hornberger (1978),
    // table 2, suction from Rawls et al. (1983), table 2.
    const LOAM: Soil = Soil {
        porosity: 0.435,
        field: 0.25,
        suction_m: 0.11,
        down_mps: 3.47e-5,
        sideways_mps: 3e-4,
        exponent: 13,
        top_m: 0.3,
    };

    #[test]
    fn ponded_ground_follows_green_and_ampt() {
        // Without drainage, until the front has filled two thirds of the topsoil.
        let soil = Soil {
            exponent: 1000,
            ..LOAM
        };
        for (step, limit) in [(60., 0.08), (15., 0.025), (1., 0.005)] {
            let mut column = [1., soil.field * soil.top_m, 0.1];
            let start = column[1];
            let mut t = 0.;
            while t < 540. {
                soak(&soil, 2., &mut column, 0., step);
                t += step;
            }
            let front = column[1] - start;
            // Exact: K t = F - S ln(1 + F / S).
            let s = soil.suction_m * soil.free();
            let (mut a, mut b) = (0., 1.);
            for _ in 0..80 {
                let m = 0.5 * (a + b);
                if m - s * (1. + m / s).ln() < soil.down_mps * t {
                    a = m
                } else {
                    b = m
                }
            }
            println!("step {step} s: {front:.5} m, exact {a:.5} m");
            assert!((front / a - 1.).abs() < limit, "{front} {a}");
        }
    }

    #[test]
    fn rain_raises_a_mound_between_two_ditches() {
        // Steady recharge R between drains at a fixed level: h² = h0² + R x (L - x) / K.
        let (length, level, recharge) = (40., 1., 2e-7);
        for cell in [4., 2., 1.] {
            let n = (length / cell) as usize + 1;
            let soil_m = 4.;
            let held = LOAM.field * (soil_m - LOAM.top_m);
            let set = held + level * LOAM.free();
            let mut sub = vec![set; n];
            // Explicit steps, a minute long as in the universe.
            for _ in 0..200_000 {
                let state: Vec<[f64; 4]> = sub
                    .iter()
                    .map(|&s| {
                        let c = [0., 0., s];
                        [
                            0.,
                            soil_m,
                            table(&LOAM, soil_m, &c),
                            loose(&LOAM, soil_m, &c),
                        ]
                    })
                    .collect();
                for i in 0..n - 1 {
                    let q = seep(&LOAM, state[i], state[i + 1], cell, 60.);
                    sub[i] -= q;
                    sub[i + 1] += q;
                }
                for s in &mut sub {
                    *s += recharge * 60.;
                }
                (sub[0], sub[n - 1]) = (set, set);
            }
            let middle = table(&LOAM, soil_m, &[0., 0., sub[n / 2]]);
            let exact =
                (level * level + recharge * length * length / 4. / LOAM.sideways_mps).sqrt();
            println!("cell {cell} m: table {middle:.4} m, exact {exact:.4} m");
            assert!((middle / exact - 1.).abs() < 0.01);
        }
    }

    #[test]
    fn columns_keep_their_water() {
        let mut column = [0.2, 0.1, 0.9];
        for i in 0..2000 {
            let rain = if i % 7 == 0 { 1e-3 } else { 0. };
            let before: f64 = column.iter().sum();
            soak(&LOAM, 2.5, &mut column, rain, 60.);
            settle(&LOAM, 2.5, &mut column);
            assert!((column.iter().sum::<f64>() - before - rain).abs() < 1e-12);
            assert!(column.iter().all(|&v| v >= 0.));
        }
        // Full ground: the table is the water surface.
        assert!((table(&LOAM, 2.5, &column) - 2.5 - column[0]).abs() < 1e-12);
        assert!(LOAM.valid() && !Soil { field: 0.5, ..LOAM }.valid());
    }
}
