use super::{BTreeMap, ContactExchange, Inbox, Vector};
use crate::spatial::{Sphere, invalid_sphere, touching};

#[derive(Clone, Copy)]
pub struct SphereState {
    pub sphere: Sphere,
    pub mass_kg: f64,
    pub velocity_mps: Vector,
}

impl SphereState {
    fn valid(&self) -> bool {
        !invalid_sphere(&self.sphere)
            && self.mass_kg.is_normal()
            && self.mass_kg > 0.0
            && self.velocity_mps.iter().all(|v| v.is_finite())
    }
}

struct Constraint {
    pair: [u32; 2],
    rows: [usize; 2],
    inv: f64,
    normal: Vector,
    lambda: f64,
    slot: usize,
}

fn normal(a: Sphere, b: Sphere) -> Option<Vector> {
    let delta = [0, 1, 2].map(|k| b[k] - a[k]);
    let length = delta[0].hypot(delta[1]).hypot(delta[2]);
    if !touching(a, b) || !length.is_normal() {
        return None;
    }
    Some(delta.map(|v| v / length))
}

fn speed(a: Vector, b: Vector, n: Vector) -> f64 {
    (0..3).map(|k| (b[k] - a[k]) * n[k]).sum()
}

impl ContactExchange {
    /// Solve a complete resident snapshot, including contacts on the same worker.
    /// The single pair budget covers both local and cross-worker contacts.
    pub fn solve_resident(
        tick: u64,
        bodies: &BTreeMap<u32, SphereState>,
        owners: &BTreeMap<u32, u32>,
        limit: u32,
        sweeps: u32,
        tolerance_mps: f64,
    ) -> Option<Vec<Inbox>> {
        let (ids, pairs) = Self::contacts(bodies, owners, limit)?;
        let mut slots = Self::slots(tick, &ids, pairs.as_chunks::<2>().0, owners);
        Self::solve_normals(tick, &mut slots, bodies, sweeps, tolerance_mps)
    }

    fn contacts(
        bodies: &BTreeMap<u32, SphereState>,
        owners: &BTreeMap<u32, u32>,
        limit: u32,
    ) -> Option<(Vec<u32>, Vec<u32>)> {
        if bodies.contains_key(&0) || !bodies.keys().eq(owners.keys()) {
            return None;
        }
        let mut ids = Vec::with_capacity(bodies.len());
        let mut geometry = Vec::with_capacity(bodies.len());
        for (&id, body) in bodies {
            if !body.valid() {
                return None;
            }
            ids.push(id);
            geometry.push(body.sphere);
        }
        let pairs = crate::spatial::overlaps(geometry.as_flattened(), limit)?;
        Some((ids, pairs))
    }

    fn slots(
        tick: u64,
        ids: &[u32],
        pairs: &[[u32; 2]],
        owners: &BTreeMap<u32, u32>,
    ) -> Vec<Option<Self>> {
        let mut batches = BTreeMap::new();
        for &[i, j] in pairs {
            let pair = [ids[i as usize], ids[j as usize]];
            let workers = pair.map(|id| owners[&id]);
            let batch = batches.entry(workers).or_insert_with(|| Self {
                tick,
                workers,
                pending: BTreeMap::new(),
            });
            batch.pending.insert(pair, (0, None));
        }
        batches.into_values().map(Some).collect()
    }

    /// Native opt-in scheduling. Each connected component converges independently.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn solve_islands(
        tick: u64,
        bodies: &BTreeMap<u32, SphereState>,
        owners: &BTreeMap<u32, u32>,
        limit: u32,
        sweeps: u32,
        tolerance_mps: f64,
        threads: usize,
    ) -> Option<Vec<Inbox>> {
        if threads == 0 || sweeps == 0 || !tolerance_mps.is_finite() || tolerance_mps <= 0. {
            return None;
        }
        tick.checked_add(1)?;
        let (ids, pairs) = Self::contacts(bodies, owners, limit)?;
        let quiet: Vec<_> = bodies.values().map(|b| b.velocity_mps == [0.; 3]).collect();
        let edges = pairs.as_chunks::<2>().0;
        if edges.is_empty() {
            return Some(Vec::new());
        }
        let labels = crate::spatial::components(ids.len() as u32, edges)?;
        let mut groups = BTreeMap::new();
        for &edge in edges {
            groups
                .entry(labels[edge[0] as usize])
                .or_insert_with(Vec::new)
                .push(edge);
        }
        let jobs: Vec<_> = groups.into_values().collect();
        let lanes = threads
            .min(jobs.len())
            .min(std::thread::available_parallelism().ok()?.get());
        use std::sync::atomic::{AtomicUsize, Ordering};
        // Only the job index is shared. Inputs are immutable and each island owns its results.
        let next = AtomicUsize::new(0);
        let run = || {
            let mut results = Vec::new();
            while let Some(group) = jobs.get(next.fetch_add(1, Ordering::Relaxed)) {
                // With zero input velocity, zero impulse solves every normal.
                // No sleep state survives this call. Still reject undefined normals.
                if group.iter().flatten().all(|&i| quiet[i as usize]) {
                    let mut members = Vec::with_capacity(group.len() * 2);
                    for &[a, b] in group {
                        let pair = [ids[a as usize], ids[b as usize]];
                        let [x, y] = pair.map(|id| bodies[&id].sphere);
                        normal(x, y)?;
                        members.extend(pair);
                    }
                    members.sort_unstable();
                    members.dedup();
                    let mut output = BTreeMap::new();
                    for id in members {
                        let worker = owners[&id];
                        let inbox = output.entry(worker).or_insert_with(|| Inbox {
                            tick: tick + 1,
                            worker,
                            impulses: Vec::new(),
                        });
                        inbox.impulses.push((id, [0.; 3]));
                    }
                    results.extend(output.into_values());
                    continue;
                }
                let mut slots = Self::slots(tick, &ids, group, owners);
                results.extend(Self::solve_normals(
                    tick,
                    &mut slots,
                    bodies,
                    sweeps,
                    tolerance_mps,
                )?);
            }
            Some(results)
        };
        let results = std::thread::scope(|scope| {
            let mut handles = Vec::new();
            for _ in 1..lanes {
                handles.push(std::thread::Builder::new().spawn_scoped(scope, run).ok()?);
            }
            let mut all = run()?;
            for handle in handles {
                all.extend(handle.join().ok()??);
            }
            Some(all)
        })?;
        let mut merged = BTreeMap::new();
        for mut inbox in results {
            let target: &mut Inbox = merged.entry(inbox.worker).or_insert_with(|| Inbox {
                worker: inbox.worker,
                tick: inbox.tick,
                impulses: Vec::new(),
            });
            target.impulses.append(&mut inbox.impulses);
        }
        for inbox in merged.values_mut() {
            inbox.impulses.sort_unstable_by_key(|row| row.0);
        }
        Some(merged.into_values().collect())
    }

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
        let mut contacts = Vec::new();
        let mut indices = BTreeMap::new();
        let mut velocities = Vec::new();
        let mut masses = Vec::new();
        for (slot, entry) in slots.iter().enumerate() {
            let seam = entry.as_ref()?;
            if seam.tick != tick {
                return None;
            }
            for (&pair, &(_, response)) in &seam.pending {
                if response.is_some() {
                    return None;
                }
                for id in pair {
                    let body = bodies.get(&id)?;
                    if !body.valid() {
                        return None;
                    }
                    indices.entry(id).or_insert_with(|| {
                        masses.push(body.mass_kg);
                        velocities.push(body.velocity_mps);
                        velocities.len() - 1
                    });
                }
                let [a, b] = pair.map(|id| bodies[&id].sphere);
                let rows = pair.map(|id| indices[&id]);
                contacts.push(Constraint {
                    pair,
                    rows,
                    inv: masses[rows[0]].recip() + masses[rows[1]].recip(),
                    normal: normal(a, b)?,
                    lambda: 0.,
                    slot,
                });
            }
        }
        contacts.sort_unstable_by_key(|c| c.pair);
        if contacts.windows(2).any(|w| w[0].pair == w[1].pair) {
            return None;
        }
        let unresolved = |velocities: &[Vector], contacts: &[Constraint]| {
            contacts.iter().any(|c| {
                let [a, b] = c.rows;
                let vn = speed(velocities[a], velocities[b], c.normal);
                !vn.is_finite() || vn < -tolerance_mps || (c.lambda > 0. && vn > tolerance_mps)
            })
        };
        for _ in 0..sweeps {
            for c in &mut contacts {
                let [a, b] = c.rows;
                let vn = speed(velocities[a], velocities[b], c.normal);
                let inv = c.inv;
                let trial = c.lambda - vn / inv;
                if !trial.is_finite() || !inv.is_finite() {
                    return None;
                }
                let next = trial.max(0.);
                let change = next - c.lambda;
                c.lambda = next;
                for (id, impulse) in [(a, -change), (b, change)] {
                    let v = &mut velocities[id];
                    for (x, n) in v.iter_mut().zip(c.normal) {
                        *x += impulse * n / masses[id];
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
            for c in &contacts {
                let pair = c.pair;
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
                    velocities[indices[&id]] = v;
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

#[test]
fn resident_partition_invariance() {
    let mut bodies = BTreeMap::new();
    for (id, x, vx) in [(7, 0., 3.), (2, 2., 0.), (8, 4., 0.)] {
        bodies.insert(
            id,
            SphereState {
                sphere: [x, 0., 0., 1.],
                mass_kg: 1.,
                velocity_mps: [vx, 0., 0.],
            },
        );
    }
    let solve = ContactExchange::solve_resident;
    let mut reference = None;
    for assignment in 0..27 {
        let owners = BTreeMap::from([
            (7, assignment % 3),
            (2, assignment / 3 % 3),
            (8, assignment / 9),
        ]);
        assert!(solve(5, &bodies, &owners, 1, 64, 1e-12).is_none());
        let result = solve(5, &bodies, &owners, 2, 64, 1e-12).unwrap();
        let mut observed = BTreeMap::new();
        for inbox in result {
            assert_eq!(inbox.tick, 6);
            for (id, impulse) in inbox.impulses {
                assert_eq!(inbox.worker, owners[&id]);
                assert!((bodies[&id].velocity_mps[0] + impulse[0] - 1.).abs() < 1e-10);
                assert!(observed.insert(id, impulse.map(f64::to_bits)).is_none());
            }
        }
        assert_eq!(observed.len(), 3);
        assert_eq!(reference.get_or_insert_with(|| observed.clone()), &observed);
    }
    assert!(solve(5, &bodies, &BTreeMap::new(), 2, 64, 1e-12).is_none());
}

#[test]
fn resident_disconnected_groups() {
    let mut bodies = BTreeMap::new();
    let mut owners = BTreeMap::new();
    for (id, worker, x, y, vy) in [
        (1, 10, 0., 0., 2.),
        (2, 10, 0., 2., 0.),
        (3, 10, 8., 0., 0.),
        (4, 20, 8., 2., -4.),
        (5, 30, 20., 0., 0.),
    ] {
        bodies.insert(
            id,
            SphereState {
                sphere: [x, y, 0., 1.],
                mass_kg: 1.,
                velocity_mps: [0., vy, 0.],
            },
        );
        owners.insert(id, worker);
    }
    let solve = ContactExchange::solve_resident;
    let result = solve(1, &bodies, &owners, 2, 1, 1e-12).unwrap();
    assert_eq!(result.len(), 2);
    assert_eq!((result[0].worker, result[1].worker), (10, 20));
    let expected = [(1, [0., -1., 0.]), (2, [0., 1., 0.]), (3, [0., -2., 0.])];
    assert_eq!(result[0].impulses, expected);
    assert_eq!(result[1].impulses, [(4, [0., 2., 0.])]);
    bodies.get_mut(&5).unwrap().mass_kg = 0.;
    assert!(solve(1, &bodies, &owners, 2, 1, 1e-12).is_none());
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn independent_islands() {
    let mut bodies = BTreeMap::new();
    let mut owners = BTreeMap::new();
    for id in 1..=192 {
        let index = (id - 1) % 3;
        let group = (id - 1) / 3;
        bodies.insert(
            id,
            SphereState {
                sphere: [2. * f64::from(index), 10. * f64::from(group), 0., 1.],
                mass_kg: 1.,
                velocity_mps: [if index == 0 && group % 4 == 1 { 3. } else { 0. }, 0., 0.],
            },
        );
        owners.insert(id, id % 2);
    }
    let solve = |threads, sweeps| {
        ContactExchange::solve_islands(3, &bodies, &owners, 128, sweeps, 1e-12, threads)
    };
    let baseline = ContactExchange::solve_resident(3, &bodies, &owners, 128, 64, 1e-12).unwrap();
    assert!(solve(0, 64).is_none());
    assert!(solve(2, 1).is_none());
    for threads in [1, 2, 4, usize::MAX] {
        assert_eq!(solve(threads, 64).unwrap(), baseline);
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn exact_rest_rechecks_motion_and_ownership() {
    let mut bodies = BTreeMap::new();
    let mut owners = BTreeMap::from([(1, 7), (2, 7)]);
    for id in 1..=2 {
        bodies.insert(
            id,
            SphereState {
                sphere: [2. * f64::from(id), 0., 0., 1.],
                mass_kg: 1.,
                velocity_mps: [0.; 3],
            },
        );
    }
    for (tick, vx) in [0., 1e-15, 0., 4.].into_iter().enumerate() {
        owners.insert(2, 8 + tick as u32);
        bodies.get_mut(&1).unwrap().velocity_mps[0] = vx;
        let solve = ContactExchange::solve_islands;
        let result = solve(tick as u64, &bodies, &owners, 1, 8, 1e-12, 2).unwrap();
        assert_eq!(result[1].worker, owners[&2]);
        assert_eq!(result[1].impulses, [(2, [vx / 2., 0., 0.])]);
    }
    bodies.get_mut(&1).unwrap().velocity_mps = [0.; 3];
    bodies.get_mut(&1).unwrap().sphere = bodies[&2].sphere;
    assert!(ContactExchange::solve_islands(5, &bodies, &owners, 1, 8, 1e-12, 2).is_none());
}
