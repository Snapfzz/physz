use super::{BTreeMap, ContactExchange, Inbox, Vector};
use crate::spatial::{Sphere, invalid_sphere, touching};

#[derive(Clone, Copy)]
pub struct SphereState {
    pub sphere: Sphere,
    pub mass_kg: f64,
    pub velocity_mps: Vector,
}

struct Constraint {
    normal: Vector,
    lambda: f64,
    slot: usize,
}

fn speed(a: Vector, b: Vector, n: Vector) -> f64 {
    (0..3).map(|k| (b[k] - a[k]) * n[k]).sum()
}

impl ContactExchange {
    /// Experimental frictionless, perfectly inelastic projection. Input velocities
    /// include external loads. Only fresh solver-owned seams may participate.
    pub fn solve_normals(
        tick: u64,
        slots: &mut [Option<Self>],
        bodies: &BTreeMap<u32, SphereState>,
        sweeps: u32,
        tolerance_mps: f64,
    ) -> Option<Vec<Inbox>> {
        if !tolerance_mps.is_finite() || tolerance_mps <= 0.0 {
            return None;
        }
        let mut contacts = BTreeMap::new();
        let mut velocities = BTreeMap::new();
        for (slot, entry) in slots.iter().enumerate() {
            let seam = entry.as_ref()?;
            if seam.tick != tick {
                return None;
            }
            for (&pair, &(_, response)) in &seam.pending {
                if response.is_some() || contacts.contains_key(&pair) {
                    return None;
                }
                for id in pair {
                    let body = bodies.get(&id)?;
                    if invalid_sphere(&body.sphere)
                        || !body.mass_kg.is_normal()
                        || body.mass_kg <= 0.0
                        || !body.velocity_mps.iter().all(|v| v.is_finite())
                    {
                        return None;
                    }
                    velocities.insert(id, body.velocity_mps);
                }
                let [a, b] = pair.map(|id| bodies[&id].sphere);
                let delta = [0, 1, 2].map(|k| b[k] - a[k]);
                let length = delta[0].hypot(delta[1]).hypot(delta[2]);
                if !touching(a, b) || !length.is_normal() {
                    return None;
                }
                contacts.insert(
                    pair,
                    Constraint {
                        normal: delta.map(|v| v / length),
                        lambda: 0.,
                        slot,
                    },
                );
            }
        }
        let unresolved = |velocities: &BTreeMap<u32, Vector>,
                          contacts: &BTreeMap<[u32; 2], Constraint>| {
            contacts.iter().any(|(&[a, b], c)| {
                let vn = speed(velocities[&a], velocities[&b], c.normal);
                !vn.is_finite() || vn < -tolerance_mps || (c.lambda > 0. && vn > tolerance_mps)
            })
        };
        for _ in 0..sweeps {
            for (&[a, b], c) in &mut contacts {
                let vn = speed(velocities[&a], velocities[&b], c.normal);
                let inv = bodies[&a].mass_kg.recip() + bodies[&b].mass_kg.recip();
                let trial = c.lambda - vn / inv;
                if !trial.is_finite() || !inv.is_finite() {
                    return None;
                }
                let next = trial.max(0.);
                let change = next - c.lambda;
                c.lambda = next;
                for (id, impulse) in [(a, -change), (b, change)] {
                    let v = velocities.get_mut(&id)?;
                    for (x, n) in v.iter_mut().zip(c.normal) {
                        *x += impulse * n / bodies[&id].mass_kg;
                        if !x.is_finite() {
                            return None;
                        }
                    }
                }
            }
            if unresolved(&velocities, &contacts) {
                continue;
            }
            let mut staged = Vec::new();
            for entry in slots.iter().flatten() {
                staged.push(Self {
                    tick,
                    workers: entry.workers,
                    pending: entry.pending.clone(),
                });
            }
            for (&pair, c) in &contacts {
                let seam = &mut staged[c.slot];
                let worker = seam.workers[seam.pending[&pair].0];
                seam.submit(tick, worker, pair, c.normal.map(|n| -n * c.lambda))?;
            }
            let result = Self::reduce(tick, &staged)?;
            // Check the impulses actually delivered after deterministic summation.
            for inbox in result.values() {
                for &(id, impulse) in &inbox.impulses {
                    let body = bodies[&id];
                    let v = [0, 1, 2].map(|k| body.velocity_mps[k] + impulse[k] / body.mass_kg);
                    if !v.iter().all(|x| x.is_finite()) {
                        return None;
                    }
                    velocities.insert(id, v);
                }
            }
            if unresolved(&velocities, &contacts) {
                return None;
            }
            slots.fill_with(|| None);
            return Some(result.into_values().collect());
        }
        None
    }
}

#[test]
fn normal_projection() {
    use crate::spatial::BoundaryScan;
    let ball = |id: u32| [2. * f64::from(id), 0., 0., 1.];
    let seam = |a, b| {
        let ids = [a];
        let local = [ball(a)];
        let mut scan = BoundaryScan::new(4, &ids, &local, 1, 1)?;
        scan.push(4, &[(b, ball(b))])?;
        scan.exchange([a, b])
    };
    let mut bodies = BTreeMap::new();
    for id in 1..=3 {
        bodies.insert(
            id,
            SphereState {
                sphere: ball(id),
                mass_kg: 1.,
                velocity_mps: [if id == 1 { 3. } else { 0. }, 0., 0.],
            },
        );
    }
    let solve = ContactExchange::solve_normals;
    let mut slots = [seam(2, 3), seam(1, 2)];
    assert!(solve(4, &mut slots, &bodies, 1, 1e-12).is_none());
    let result = solve(4, &mut slots, &bodies, 64, 1e-12).unwrap();
    assert!(slots.iter().all(Option::is_none));
    let mut momentum = 0.;
    let mut energy = 0.;
    assert_eq!(result.len(), 3);
    for inbox in result {
        let v = bodies[&inbox.worker].velocity_mps[0] + inbox.impulses[0].1[0];
        assert!((v - 1.).abs() < 1e-10);
        momentum += v;
        energy += 0.5 * v * v;
    }
    assert!((momentum - 3.).abs() < 1e-10);
    assert!(energy <= 4.5);
    bodies.get_mut(&1).unwrap().velocity_mps = [4., 2., 0.];
    bodies.get_mut(&2).unwrap().mass_kg = 3.;
    let pair = solve(4, &mut [seam(1, 2)], &bodies, 1, 1e-12).unwrap();
    assert_eq!(pair[0].impulses, [(1, [-3., 0., 0.])]);
    assert_eq!(pair[1].impulses, [(2, [3., 0., 0.])]);
    bodies.get_mut(&1).unwrap().velocity_mps[0] = -4.;
    let apart = solve(4, &mut [seam(1, 2)], &bodies, 1, 1e-12).unwrap();
    assert_eq!(apart[0].impulses, [(1, [0.; 3])]);
}
