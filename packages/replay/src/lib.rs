//! Batch adapter for the two versioned conformance fixtures.
use physz_thermal::Water;

/// Return two readings per tick. Reject invalid batches without partial output.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn replay(scenario: &str, inputs: &[f64]) -> Option<Vec<f64>> {
    if inputs.is_empty() || inputs.len() > 86400 {
        return None;
    }
    let mut trace = Vec::with_capacity(inputs.len() * 2);
    match scenario {
        "pair-v1" | "pair-connected" | "pair-reconnect" => {
            let mut world = world::ThermalWorld::create(
                include_str!("../../../benchmarks/fixtures/world.json"),
                0,
            )
            .ok()?;
            let mut previous = 10.0;
            for &conductance in inputs {
                if previous != conductance {
                    let tick = world.tick() + 1.0;
                    world
                        .enqueue(
                            tick,
                            "ab",
                            "contact",
                            if conductance == 0.0 { 0.0 } else { 1.0 },
                        )
                        .ok()?;
                    world.enqueue(tick, "ab", "conductance", conductance).ok()?;
                    previous = conductance;
                }
                world.step().ok()?;
                trace.extend(world.temperatures());
            }
        }
        "campfire-v1" | "campfire-v2" => {
            let mut water = Water {
                kg: 1.0,
                celsius: 20.0,
            };
            for &watts in inputs {
                water = if scenario == "campfire-v2" {
                    water.advance_v2(watts, 20.0, 1.0)?
                } else {
                    water.advance(watts, 20.0, 1.0)?
                };
                trace.extend([water.celsius, water.kg]);
            }
        }
        _ => return None,
    }
    Some(trace)
}

#[test]
fn replay_is_isolated() {
    let trace = replay("pair-v1", &[10.0, 0.0]).unwrap();
    assert_eq!(trace[..2], trace[2..]);
    assert!(replay("campfire-v1", &[100.0, -1.0]).is_none());
    assert!(replay("pair-v2", &[1.0]).is_none());
    assert!(replay("pair-v1", &[]).is_none());
    assert_eq!(Some(trace), replay("pair-v1", &[10.0, 0.0]));
}

mod input;
pub mod world;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn water_net_watts(kg: f64, celsius: f64, watts: f64, air: f64) -> Option<f64> {
    Water { kg, celsius }.net_watts(watts, air)
}

pub fn thermal_sample(kg: f64, celsius: f64, watts: f64, air: f64, dt: f64) -> Option<Vec<f64>> {
    thermal_sample_model(kg, celsius, watts, air, dt, false)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen(js_name=thermal_sample))]
pub fn thermal_sample_model(
    kg: f64,
    celsius: f64,
    watts: f64,
    air: f64,
    dt: f64,
    variable: bool,
) -> Option<Vec<f64>> {
    let initial = Water { kg, celsius };
    let water = if variable {
        initial.advance_v2(watts, air, dt)
    } else {
        initial.advance(watts, air, dt)
    }?;
    Some(vec![water.kg, water.celsius, watts * dt])
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn body_force(
    mass: f64,
    gravity: &[f64],
    solver_gravity: bool,
    density: f64,
    displaced: f64,
    impulse: &[f64],
) -> Result<Vec<f64>, String> {
    use physz_core::mechanics::{Gravity, Loads};
    let g = gravity.try_into().map_err(|_| "InvalidGravity")?;
    let loads = Loads {
        gravity: if solver_gravity {
            Gravity::Solver(g)
        } else {
            Gravity::Framework(g)
        },
        density_kg_m3: density,
        displaced_m3: displaced,
        impulse_ns: impulse.try_into().map_err(|_| "InvalidImpulse")?,
    };
    loads
        .force_n(mass)
        .map(Vec::from)
        .map_err(|e| format!("{e:?}"))
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub struct SphereFlight(physz_core::projectile::Projectile);
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl SphereFlight {
    pub fn launch(p: &[f64]) -> Result<SphereFlight, String> {
        use physz_core::projectile::{Projectile, Surface};
        let &[
            gravity,
            restitution,
            friction,
            rolling,
            mass,
            radius,
            height,
            dx,
            dy,
            impulse,
        ] = p
        else {
            return Err("Invalid fields".into());
        };
        Projectile::launch(
            std::num::NonZeroU32::new(120).unwrap(),
            Surface {
                gravity,
                restitution,
                friction,
                rolling,
            },
            mass,
            radius,
            height,
            [dx, dy],
            impulse,
        )
        .map(Self)
        .ok_or_else(|| "Invalid launch".into())
    }
    pub fn sand_depth(&self, stopping: f64) -> Result<f64, String> {
        self.0
            .sand_depth(stopping)
            .ok_or_else(|| "Invalid sand depth".into())
    }
    pub fn sand_offset(&self, depth: f64, x: f64, z: f64) -> Result<f64, String> {
        self.0
            .sand_offset(depth, x, z)
            .ok_or_else(|| "Invalid sand offset".into())
    }
    pub fn advance(&mut self, ticks: u32) -> Result<Vec<f64>, String> {
        if ticks > 120 {
            return Err("Tick limit".into());
        }
        for _ in 0..ticks {
            self.0.step();
        }
        let s = &self.0;
        Ok(vec![
            s.x,
            s.clearance,
            -s.rotation,
            s.vx,
            s.vy,
            s.spin,
            s.first_contact.unwrap_or(-1.),
            s.impacts as f64,
            s.reference_range,
            s.speed,
            if s.resting() { 1. } else { 0. },
        ])
    }
}

#[test]
fn shot_v1() {
    for line in include_str!("../../../benchmarks/fixtures/shot-v1.txt").lines() {
        let row: Vec<f64> = line
            .split_whitespace()
            .map(|s| s.parse().unwrap())
            .collect();
        let mut shot =
            SphereFlight::launch(&[8., row[0], row[1], 0.125, 2., 0.5, 1., 1., 0., 14.]).unwrap();
        let depth = shot.sand_depth(200.).unwrap();
        assert_eq!(depth, 0.04);
        assert_eq!(shot.sand_depth(100.).unwrap(), 0.049);
        assert_eq!(shot.sand_offset(depth, 3.5, 0.).unwrap(), 0.);
        let mut ticks = row[2] as u32;
        while ticks > 120 {
            shot.advance(120).unwrap();
            ticks -= 120;
        }
        let pose = shot.advance(ticks).unwrap();
        if pose[6] >= 0. {
            assert!(shot.sand_depth(200.).is_err());
            assert!((shot.sand_offset(depth, 3.5, 0.).unwrap() + depth).abs() < 1e-9);
            let rim = shot.sand_offset(depth, 3.8, 0.3).unwrap();
            assert!((rim - 0.024 * (-6.5_f64).exp()).abs() < 1e-9);
        }
        assert_eq!(pose.len(), row.len() - 3);
        for (actual, expected) in pose.iter().zip(&row[3..]) {
            assert!(
                (actual - expected).abs() < 1e-9,
                "{line}: {actual} vs {expected}"
            );
        }
    }
}
