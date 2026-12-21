use super::{BTreeMap, ContactExchange, Inbox, Vector};
use crate::spatial::{Sphere, invalid_sphere, touching};

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SphereState {
    pub sphere: Sphere,
    pub mass_kg: f64,
    pub velocity_mps: Vector,
}

/// Limits for one resident contact step.
#[derive(Clone, Copy, Debug)]
pub struct IslandBudget {
    pub max_pairs: u32,
    pub max_sweeps: u32,
    pub tolerance_mps: f64,
    pub max_threads: usize,
}

impl SphereState {
    fn advance(&mut self, hz: u32, acceleration_y: f64) -> Option<()> {
        let mut row = [0.; 13];
        row[..3].copy_from_slice(&self.sphere[..3]);
        row[3..6].copy_from_slice(&self.velocity_mps);
        row[9] = 1.;
        let moved = crate::flight::step(row, acceleration_y, hz)?;
        self.velocity_mps.copy_from_slice(&moved[3..6]);
        self.sphere[..3].copy_from_slice(&moved[..3]);
        if !self.valid() {
            return None;
        }
        Some(())
    }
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

fn unresolved(velocities: &[Vector], contacts: &[Constraint], tolerance_mps: f64) -> bool {
    contacts.iter().any(|c| {
        let [a, b] = c.rows;
        let vn = speed(velocities[a], velocities[b], c.normal);
        !vn.is_finite() || vn < -tolerance_mps || (c.lambda > 0. && vn > tolerance_mps)
    })
}

fn relaxation(sweep: u32) -> f64 {
    if sweep < 128 { 1. } else { 1.75 }
}

fn project(
    relaxation: f64,
    velocities: &mut [Vector],
    masses: &[f64],
    contacts: &mut [Constraint],
) -> Option<()> {
    for c in contacts {
        let [a, b] = c.rows;
        let vn = speed(velocities[a], velocities[b], c.normal);
        let inv = c.inv;
        let trial = c.lambda - relaxation * (vn / inv);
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
    Some(())
}

impl ContactExchange {
    /// One serial, stateless step in caller row order. Publish only after all rows pass.
    pub fn step_rows(data: &mut [f64], hz: u32, limit: u32) -> Option<()> {
        Self::step_rows_accelerated(data, hz, limit, 0.)
    }

    pub fn step_rows_accelerated(
        data: &mut [f64],
        hz: u32,
        limit: u32,
        acceleration_y: f64,
    ) -> Option<()> {
        let (rows, tail) = data.as_chunks_mut::<10>();
        if !tail.is_empty() || rows.is_empty() {
            return None;
        }
        if rows.len() >= 3 && rows[0][5] > 0. && rows.iter().all(|r| r[3..6] == rows[0][3..6]) {
            let mut order: Vec<_> = (0..rows.len()).collect();
            order.sort_unstable_by(|&i, &j| rows[i][2].total_cmp(&rows[j][2]));
            if order
                .windows(2)
                .all(|p| rows[p[1]][2] - rows[p[0]][2] == 2. * rows[0][5])
            {
                return step_chain(rows, &order, hz, limit, acceleration_y);
            }
        }
        Self::step_general(rows, hz, limit, acceleration_y)
    }

    fn step_general(
        rows: &mut [[f64; 10]],
        hz: u32,
        limit: u32,
        acceleration_y: f64,
    ) -> Option<()> {
        let mut bodies = BTreeMap::new();
        let mut owners = BTreeMap::new();
        for &[id, owner, x, y, z, r, mass_kg, vx, vy, vz] in rows.iter() {
            let key = id as u32;
            if f64::from(key) != id
                || f64::from(owner as u32) != owner
                || owners.insert(key, owner as u32).is_some()
            {
                return None;
            }
            bodies.insert(
                key,
                SphereState {
                    sphere: [x, y, z, r],
                    mass_kg,
                    velocity_mps: [vx, vy, vz],
                },
            );
        }
        let next = Self::step_islands_accelerated(
            0,
            hz,
            &bodies,
            &owners,
            IslandBudget {
                max_pairs: limit,
                max_sweeps: 512,
                tolerance_mps: 1e-9,
                max_threads: 1,
            },
            acceleration_y,
        )?;
        for row in rows {
            let body = next[&(row[0] as u32)];
            row[2..5].copy_from_slice(&body.sphere[..3]);
            row[7..].copy_from_slice(&body.velocity_mps);
        }
        Some(())
    }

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
        #[cfg(not(target_arch = "wasm32"))]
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
                // A single edge has no sums across contacts. Keep the first sweep on the stack.
                if let &[edge] = group.as_slice() {
                    let pair = edge.map(|i| ids[i as usize]);
                    let [a, b] = pair.map(|id| bodies[&id]);
                    let masses = [a.mass_kg, b.mass_kg];
                    let mut velocities = [a.velocity_mps, b.velocity_mps];
                    let mut one = [Constraint {
                        pair,
                        rows: [0, 1],
                        inv: masses[0].recip() + masses[1].recip(),
                        normal: normal(a.sphere, b.sphere)?,
                        lambda: 0.,
                        slot: 0,
                    }];
                    project(1., &mut velocities, &masses, &mut one)?;
                    if !unresolved(&velocities, &one, tolerance_mps) {
                        // One sweep updates velocity by exactly the delivered impulse / mass.
                        let j = one[0].normal.map(|n| -n * one[0].lambda);
                        for (id, impulse) in [(pair[0], j), (pair[1], j.map(|x| -x))] {
                            results.push(Inbox {
                                tick: tick + 1,
                                worker: owners[&id],
                                // Match signed zero in the general reduction.
                                impulses: vec![(id, impulse.map(|x| 0. + x))],
                            });
                        }
                        continue;
                    }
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
        #[cfg(target_arch = "wasm32")]
        let results = run()?;
        #[cfg(not(target_arch = "wasm32"))]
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

    /// Experimental force-free tick. Only contacts present at tick start participate.
    /// Returns a new snapshot so a late invalid translation cannot publish partial state.
    pub fn step_islands(
        tick: u64,
        hz: u32,
        bodies: &BTreeMap<u32, SphereState>,
        owners: &BTreeMap<u32, u32>,
        budget: IslandBudget,
    ) -> Option<BTreeMap<u32, SphereState>> {
        Self::step_islands_accelerated(tick, hz, bodies, owners, budget, 0.)
    }

    /// Uniform acceleration does not change relative velocity at contact.
    pub fn step_islands_accelerated(
        tick: u64,
        hz: u32,
        bodies: &BTreeMap<u32, SphereState>,
        owners: &BTreeMap<u32, u32>,
        budget: IslandBudget,
        acceleration_y: f64,
    ) -> Option<BTreeMap<u32, SphereState>> {
        if hz == 0 || !acceleration_y.is_finite() {
            return None;
        }
        let inboxes = Self::solve_islands(
            tick,
            bodies,
            owners,
            budget.max_pairs,
            budget.max_sweeps,
            budget.tolerance_mps,
            budget.max_threads,
        )?;
        let mut next = bodies.clone();
        for inbox in inboxes {
            for (id, impulse) in inbox.impulses {
                let body = next.get_mut(&id)?;
                for (speed, j) in body.velocity_mps.iter_mut().zip(impulse) {
                    *speed += j / body.mass_kg;
                }
            }
        }
        for body in next.values_mut() {
            body.advance(hz, acceleration_y)?;
        }
        Some(next)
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
        for sweep in 0..sweeps {
            let relaxation = relaxation(sweep);
            project(relaxation, &mut velocities, &masses, &mut contacts)?;
            if unresolved(&velocities, &contacts, tolerance_mps) {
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
            if unresolved(&velocities, &contacts, tolerance_mps) {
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

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn resident_contact_step() {
    let mut bodies = BTreeMap::new();
    for (id, x, mass_kg, v) in [(1, 0., 1., 4.), (2, 2., 3., 0.), (3, 4.5, 4., 0.)] {
        bodies.insert(
            id,
            SphereState {
                sphere: [x, 0., 0., 1.],
                mass_kg,
                velocity_mps: [v, 0., 0.],
            },
        );
    }
    let owners = BTreeMap::from([(1, 7), (2, 8), (3, 7)]);
    let step = |tick, hz, input: &BTreeMap<_, _>, limit, lanes| {
        ContactExchange::step_islands(
            tick,
            hz,
            input,
            &owners,
            IslandBudget {
                max_pairs: limit,
                max_sweeps: 128,
                tolerance_mps: 1e-12,
                max_threads: lanes,
            },
        )
    };
    assert!(step(0, 0, &bodies, 2, 1).is_none());
    let first = step(0, 2, &bodies, 2, 1).unwrap();
    assert_eq!(first, step(0, 2, &bodies, 2, 4).unwrap());
    for (id, x, v) in [(1, 0.5, 1.), (2, 2.5, 1.), (3, 4.5, 0.)] {
        assert_eq!(first[&id].sphere[0], x);
        assert_eq!(first[&id].velocity_mps[0], v);
    }
    assert!(step(1, 2, &first, 1, 4).is_none());
    let second = step(1, 2, &first, 2, 4).unwrap();
    assert_eq!(second, step(1, 2, &first, 2, 1).unwrap());
    let mut momentum = 0.;
    for (id, b) in second {
        assert!((b.sphere[0] - first[&id].sphere[0] - 0.25).abs() < 1e-9);
        assert!((b.velocity_mps[0] - 0.5).abs() < 1e-9);
        momentum += b.mass_kg * b.velocity_mps[0];
    }
    assert!((momentum - 4.).abs() < 1e-9);
    bodies.get_mut(&3).unwrap().velocity_mps[0] = f64::MAX;
    let before = bodies.clone();
    assert!(step(0, 1, &bodies, 2, 4).is_none());
    assert_eq!(bodies, before);
}

#[test]
fn contact_step_rows() {
    for line in include_str!("../../../../../benchmarks/fixtures/contact-step-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|s| s.parse().unwrap())
            .collect();
        let valid = v[2] == 1.;
        let n = if valid {
            (v.len() - 3) / 2
        } else {
            v.len() - 3
        };
        let mut input = v[3..3 + n].to_vec();
        assert_eq!(
            ContactExchange::step_rows(&mut input, v[0] as u32, v[1] as u32).is_some(),
            valid
        );
        assert_eq!(input, if valid { &v[3 + n..] } else { &v[3..] });
        let mut falling = v[3..3 + n].to_vec();
        assert_eq!(
            ContactExchange::step_rows_accelerated(
                &mut falling,
                v[0] as u32,
                v[1] as u32,
                -2. * v[0] * v[0]
            )
            .is_some(),
            valid
        );
        if valid {
            for row in input.as_chunks_mut::<10>().0 {
                row[3] -= 1.;
                row[8] -= 2. * v[0];
            }
        }
        assert_eq!(falling, input);
    }
}

#[test]
fn isolated_pair_matches_seam_reduction() {
    let owners = BTreeMap::from([(1, 7), (2, 8)]);
    let mut bodies = BTreeMap::from([
        (
            1,
            SphereState {
                sphere: [0., 0., 0., 2.],
                mass_kg: 1.5,
                velocity_mps: [2., 3., -1.],
            },
        ),
        (
            2,
            SphereState {
                sphere: [3., 4., 0., 3.],
                mass_kg: 4.,
                velocity_mps: [0.; 3],
            },
        ),
    ]);
    for v in [[0.; 3], [4., 6., 1.], [2., 3., -1.], [-1e5, 1e4, 0.]] {
        bodies.get_mut(&2).unwrap().velocity_mps = v;
        for sweeps in [1, 32] {
            let reference =
                ContactExchange::solve_resident(4, &bodies, &owners, 1, sweeps, 1e-9).unwrap();
            assert_eq!(
                ContactExchange::solve_islands(4, &bodies, &owners, 1, sweeps, 1e-9, 2).unwrap(),
                reference
            );
        }
    }
    bodies.get_mut(&2).unwrap().sphere = [0., 0., 0., 3.];
    assert!(ContactExchange::solve_islands(4, &bodies, &owners, 1, 32, 1e-9, 2).is_none());
}

/// One committed generation inventory. Pages are addressed by worker ID.
/// The directory is supplied independently so missing entire pages are detected.
pub type SpherePages = BTreeMap<u32, BTreeMap<u32, SphereState>>;

impl ContactExchange {
    /// Solve all resident pages together, then migrate the integrated bodies.
    /// The host may release the old pages only after successful publication.
    pub fn step_pages(
        tick: u64,
        hz: u32,
        pages: &SpherePages,
        directory: &BTreeMap<u32, u32>,
        budget: IslandBudget,
        mut destination: impl FnMut(u32, &SphereState) -> Option<u32>,
    ) -> Option<SpherePages> {
        let mut bodies = BTreeMap::new();
        for (&worker, page) in pages {
            if page.is_empty() {
                return None;
            }
            for (&id, &body) in page {
                if directory.get(&id) != Some(&worker) {
                    return None;
                }
                bodies.insert(id, body);
            }
        }
        let next = Self::step_islands(tick, hz, &bodies, directory, budget)?;
        let mut output = SpherePages::new();
        for (id, body) in next {
            output
                .entry(destination(id, &body)?)
                .or_default()
                .insert(id, body);
        }
        Some(output)
    }
}

#[test]
fn migrate_contact_pages() {
    let ball = |x, v| SphereState {
        sphere: [x, 0., 0., 1.],
        mass_kg: 1.,
        velocity_mps: [v, 0., 0.],
    };
    let original = SpherePages::from([
        (10, BTreeMap::from([(1, ball(-1., 4.))])),
        (20, BTreeMap::from([(2, ball(1., 0.))])),
    ]);
    let directory = BTreeMap::from([(1, 10), (2, 20)]);
    let budget = IslandBudget {
        max_pairs: 1,
        max_sweeps: 8,
        tolerance_mps: 1e-12,
        max_threads: 2,
    };
    let step = ContactExchange::step_pages;
    let route = |_: u32, b: &SphereState| Some(if b.sphere[0] >= 0. { 20 } else { 10 });
    let mut pages = original.clone();
    pages.remove(&10);
    assert!(step(0, 1, &pages, &directory, budget, route).is_none());
    pages.insert(10, original[&10].clone());
    assert!(
        ContactExchange::step_pages(0, 1, &pages, &directory, budget, |id, _| (id == 1)
            .then_some(20))
        .is_none()
    );
    assert_eq!(pages, original);
    pages = step(0, 1, &pages, &directory, budget, route).unwrap();
    assert!(!pages.contains_key(&10));
    assert_eq!(
        pages[&20],
        BTreeMap::from([(1, ball(1., 2.)), (2, ball(3., 2.))])
    );
    assert!(step(1, 1, &pages, &directory, budget, route).is_none());
    let reloaded = step(
        1,
        1,
        &pages,
        &BTreeMap::from([(1, 20), (2, 20)]),
        budget,
        route,
    )
    .unwrap();
    assert_eq!(
        reloaded[&20],
        BTreeMap::from([(1, ball(3., 2.)), (2, ball(5., 2.))])
    );
}

// For equal-radius spheres touching in increasing x order the contact
// constraints are vx[i] <= vx[i+1]. Project by mass-weighted adjacent pooling.
fn step_chain(
    rows: &mut [[f64; 10]],
    order: &[usize],
    hz: u32,
    limit: u32,
    gravity: f64,
) -> Option<()> {
    if limit > u32::MAX / 2 || rows.len() - 1 > limit as usize {
        return None;
    }
    let mut ids = Vec::with_capacity(rows.len());
    let mut blocks: Vec<(usize, f64, f64)> = Vec::new();
    let mut next = Vec::with_capacity(rows.len());
    for (i, &index) in order.iter().enumerate() {
        let [id, owner, x, y, z, r, m, v, u, w] = rows[index];
        let body = SphereState {
            sphere: [x, y, z, r],
            mass_kg: m,
            velocity_mps: [v, u, w],
        };
        if !body.valid()
            || id <= 0.
            || f64::from(id as u32) != id
            || f64::from(owner as u32) != owner
        {
            return None;
        }
        ids.push(id as u32);
        next.push(body);
        let (mut mass, mut speed) = (m, v);
        while let Some(&(_, left_mass, left_speed)) = blocks.last() {
            if left_speed <= speed {
                break;
            }
            blocks.pop();
            let sum = left_mass + mass;
            if !sum.is_finite() {
                return None;
            }
            speed = if left_mass >= mass {
                left_speed + (speed - left_speed) * (mass / sum)
            } else {
                speed + (left_speed - speed) * (left_mass / sum)
            };
            if !speed.is_finite() {
                return None;
            }
            mass = sum;
        }
        blocks.push((i + 1, mass, speed));
    }
    ids.sort_unstable();
    if ids.windows(2).any(|w| w[0] == w[1]) {
        return None;
    }
    let mut start = 0;
    for (end, _, speed) in blocks {
        for b in &mut next[start..end] {
            b.velocity_mps[0] = speed;
            b.advance(hz, gravity)?;
        }
        start = end;
    }
    for (&index, b) in order.iter().zip(next) {
        let row = &mut rows[index];
        row[2..5].copy_from_slice(&b.sphere[..3]);
        row[7..].copy_from_slice(&b.velocity_mps);
    }
    Some(())
}

#[test]
fn chain_vs_general() {
    for i in 0..81 {
        let mut rows: Vec<_> = (0..4)
            .map(|j| {
                [
                    1. + j as f64,
                    0.,
                    2. * j as f64,
                    0.,
                    0.,
                    1.,
                    1. + j as f64,
                    ((i / 3_i32.pow(j)) % 3) as f64 - 1.,
                    1.,
                    0.,
                ]
            })
            .collect();
        let mut shuffled = rows.clone();
        let mut other = rows.clone();
        other.reverse();
        ContactExchange::step_rows_accelerated(rows.as_flattened_mut(), 60, 3, -9.81).unwrap();
        ContactExchange::step_general(&mut other, 60, 3, -9.81).unwrap();
        other.reverse();
        shuffled.swap(0, 2);
        ContactExchange::step_rows_accelerated(shuffled.as_flattened_mut(), 60, 3, -9.81).unwrap();
        shuffled.swap(0, 2);
        assert_eq!(rows, shuffled);
        for (a, b) in rows.as_flattened().iter().zip(other.as_flattened()) {
            assert!((a - b).abs() < 1e-8);
        }
    }
}

#[cfg(test)]
#[path = "mixed.rs"]
mod mixed;
