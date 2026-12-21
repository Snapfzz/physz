//! Static infinite slope with an effective-stress Mohr-Coulomb failure plane.
#[derive(Clone, Copy, Debug)]
pub struct Slope {
    pub rise_m: f64,
    pub run_m: f64,
    pub vertical_depth_m: f64,
    pub bulk_density_kg_m3: f64,
    pub friction_deg: f64,
    pub cohesion_pa: f64,
    pub root_cohesion_pa: f64,
    pub surcharge_pa: f64,
}

#[derive(Debug)]
pub struct Balance {
    pub effective_normal_pa: f64,
    pub driving_pa: f64,
    pub resistance_pa: f64,
    pub factor: f64,
}

impl Slope {
    /// Surcharge is a vertical load per horizontal area. Pressure is gauge
    /// pressure on the slip plane. Loss of compressive contact is unresolved.
    pub fn evaluate(self, gravity: f64, pressure_pa: f64) -> Option<Balance> {
        if [
            gravity,
            self.rise_m,
            self.run_m,
            self.vertical_depth_m,
            self.bulk_density_kg_m3,
        ]
        .iter()
        .any(|x| !x.is_finite() || *x <= 0.0)
            || [
                pressure_pa,
                self.cohesion_pa,
                self.root_cohesion_pa,
                self.surcharge_pa,
            ]
            .iter()
            .any(|x| !x.is_finite() || *x < 0.0)
            || !(0.0..90.0).contains(&self.friction_deg)
        {
            return None;
        }
        let length = self.rise_m.hypot(self.run_m);
        let cosine = self.run_m / length;
        let sine = self.rise_m / length;
        let vertical =
            self.bulk_density_kg_m3 * gravity * self.vertical_depth_m + self.surcharge_pa;
        let effective_normal_pa = vertical * cosine * cosine - pressure_pa;
        let driving_pa = vertical * cosine * sine;
        let resistance_pa = self.cohesion_pa
            + self.root_cohesion_pa
            + effective_normal_pa * self.friction_deg.to_radians().tan();
        let factor = resistance_pa / driving_pa;
        if !factor.is_finite()
            || !effective_normal_pa.is_finite()
            || effective_normal_pa <= 0.0
            || !driving_pa.is_finite()
            || driving_pa <= 0.0
        {
            return None;
        }
        Some(Balance {
            effective_normal_pa,
            driving_pa,
            resistance_pa,
            factor,
        })
    }
}

/// Shared slope-v1 layout for the WASM and native bindings.
pub fn balance(values: [f64; 10]) -> Option<[f64; 4]> {
    let [
        rise_m,
        run_m,
        vertical_depth_m,
        bulk_density_kg_m3,
        friction_deg,
        cohesion_pa,
        root_cohesion_pa,
        surcharge_pa,
        gravity,
        pressure,
    ] = values;
    let b = Slope {
        rise_m,
        run_m,
        vertical_depth_m,
        bulk_density_kg_m3,
        friction_deg,
        cohesion_pa,
        root_cohesion_pa,
        surcharge_pa,
    }
    .evaluate(gravity, pressure)?;
    Some([
        b.effective_normal_pa,
        b.driving_pa,
        b.resistance_pa,
        b.factor,
    ])
}
