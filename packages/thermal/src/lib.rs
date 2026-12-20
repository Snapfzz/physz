//! Exact single-tick solution for one isolated pair with constant capacities.
pub mod preset;
use physz_core::tick_seconds;
use std::num::NonZeroU32;

/// Temperatures in K, heat capacities in J/K, conductance in W/K.
/// Returns None for invalid inputs or unrepresentable intermediates.
pub fn step_pair(t: [f64; 2], c: [f64; 2], g: f64, hz: NonZeroU32) -> Option<[f64; 2]> {
    if !g.is_finite()
        || g < 0.0
        || t.iter().any(|x| !x.is_finite() || *x < 0.0)
        || c.iter().any(|x| !x.is_finite() || *x <= 0.0)
    {
        return None;
    }
    if g == 0.0 {
        return Some(t);
    }
    let inv = c[0].recip() + c[1].recip();
    let exponent = -g * tick_seconds(hz) * inv;
    if !exponent.is_finite() {
        return None;
    }
    let delta = (t[1] - t[0]) * -exponent.exp_m1();
    let next = [
        t[0] + delta * (c[0].recip() / inv),
        t[1] - delta * (c[1].recip() / inv),
    ];
    next.iter()
        .all(|x| x.is_finite() && *x >= 0.0)
        .then_some(next)
}

#[test]
fn isolated_pair() {
    let hz = NonZeroU32::new(60).unwrap();
    assert_eq!(
        step_pair([350.0, 250.0], [f64::from_bits(1), 100.0], 0.0, hz),
        Some([350.0, 250.0])
    );
    for (capacity, disconnect, expected) in [
        (100.0, false, 318.393972),
        (100.0, true, 300.0 + 50.0 * (-0.2_f64 * 119.0 / 60.0).exp()),
        (200.0, false, (850.0 + 200.0 * (-0.75_f64).exp()) / 3.0),
    ] {
        let mut t = [350.0, 250.0];
        for tick in 1..=300 {
            let g = if disconnect && tick >= 120 { 0.0 } else { 10.0 };
            t = step_pair(t, [100.0, capacity], g, hz).unwrap();
            assert!(t[0] >= t[1]);
            assert!((100.0 * (t[0] - 350.0) + capacity * (t[1] - 250.0)).abs() < 1e-6);
        }
        assert!((t[0] - expected).abs() < 0.01);
    }
    assert!(step_pair([350.0, 250.0], [0.0, 1.0], 1.0, hz).is_none());
    assert!(step_pair([350.0, 250.0], [1.0; 2], f64::NAN, hz).is_none());
}

/// Well-mixed liquid at one atmosphere. Dry states retain their last reading.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Water {
    pub kg: f64,
    pub celsius: f64,
}

impl Water {
    pub fn advance(self, watts: f64, air_c: f64, seconds: f64) -> Option<Self> {
        if !(0.0..=3.0).contains(&self.kg)
            || !(0.0..=100.0).contains(&self.celsius)
            || !(0.0..=5000.0).contains(&watts)
            || !(0.0..=40.0).contains(&air_c)
            || !(0.0..=86400.0).contains(&seconds)
        {
            return None;
        }
        if self.kg == 0.0 || seconds == 0.0 {
            return Some(self);
        }
        const LOSS_W_PER_K: f64 = 5.0;
        const CAPACITY_J_PER_KG_K: f64 = 4184.0;
        const LATENT_J_PER_KG: f64 = 2256000.0;
        let equilibrium = air_c + watts / LOSS_W_PER_K;
        let tau = self.kg * CAPACITY_J_PER_KG_K / LOSS_W_PER_K;
        if equilibrium > 100.0 {
            let boil = tau * ((100.0 - self.celsius) / (equilibrium - 100.0)).ln_1p();
            if seconds >= boil {
                let surplus = watts - LOSS_W_PER_K * (100.0 - air_c);
                return Some(Self {
                    kg: (self.kg - surplus * (seconds - boil) / LATENT_J_PER_KG).max(0.0),
                    celsius: 100.0,
                });
            }
        }
        let rise = (equilibrium - self.celsius) * -(-seconds / tau).exp_m1();
        Some(Self {
            celsius: (self.celsius + rise).min(100.0),
            ..self
        })
    }
}

#[test]
fn phase_boundary_and_invalid_input() {
    let water = Water {
        kg: 1.0,
        celsius: 100.0,
    };
    let after = water.advance(800.0, 20.0, 564.0).unwrap();
    assert!((after.kg - 0.9).abs() < 1e-12);
    assert!(after.advance(0.0, 20.0, 1.0).unwrap().celsius < 100.0);
    assert!(water.advance(f64::NAN, 20.0, 1.0).is_none());
    assert!(water.advance(100.0, 20.0, -1.0).is_none());
}

/// Returns kelvin and J/K. Supply zero mass for an explicit total capacity.
pub fn properties(
    unit: u32,
    temperature: f64,
    source: u32,
    value: f64,
    mass: f64,
) -> Result<[f64; 2], &'static str> {
    let kelvin = match unit {
        0 => temperature,
        1 => temperature + 273.15,
        _ => return Err("temperatureK"),
    };
    if !kelvin.is_finite() || kelvin < 0.0 {
        return Err("temperatureK");
    }
    let capacity = match source {
        0 if mass == 0.0 => value,
        1 if mass > 0.0 && value > 0.0 => mass * value,
        _ => return Err("heatCapacityJPerK"),
    };
    if !capacity.is_finite() || capacity <= 0.0 {
        return Err("heatCapacityJPerK");
    }
    Ok([kelvin, capacity])
}

#[test]
fn thermal_entity_v1() {
    for row in include_str!("../../../benchmarks/fixtures/thermal-entity-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|s| s.parse().unwrap()).collect();
        assert_eq!(v.len(), 9);
        let result = properties(v[0] as u32, v[1], v[2] as u32, v[3], v[4]);
        if v[6] == 0.0 {
            assert!(result.is_err());
            continue;
        }
        let [t, c] = result.unwrap();
        assert!((t - v[5]).abs() < 1e-12 && (c - v[6]).abs() < 1e-12);
        let [a, b] = step_pair([t, 250.0], [c, 100.0], 10.0, NonZeroU32::new(1).unwrap()).unwrap();
        assert!((a - v[7]).abs() < 1e-10 && (b - v[8]).abs() < 1e-10);
    }
}
