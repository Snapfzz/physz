use super::BoundaryScan;
use crate::mechanics::Vector;
use std::collections::BTreeMap;

/// One seam, one tick. Only confirmed snapshot contacts can open a batch.
pub struct ContactExchange {
    tick: u64,
    workers: [u32; 2],
    pending: BTreeMap<[u32; 2], (usize, Option<Vector>)>,
}

/// A committed worker inbox. Consume once before integrating the next tick.
#[derive(Debug, PartialEq)]
pub struct Inbox {
    pub tick: u64,
    pub worker: u32,
    pub impulses: Vec<(u32, Vector)>,
}

impl BoundaryScan<'_> {
    /// Workers are ordered local then remote. A pair's lower generation owns it.
    pub fn exchange(self, workers: [u32; 2]) -> Option<ContactExchange> {
        if workers[0] == workers[1] {
            return None;
        }
        let tick = self.tick;
        let local = self.generations;
        let pending = self
            .finish()?
            .into_iter()
            .map(|pair| {
                let owner = usize::from(local.binary_search(&pair[0]).is_err());
                (pair, (owner, None))
            })
            .collect();
        Some(ContactExchange {
            tick,
            workers,
            pending,
        })
    }
}

impl ContactExchange {
    pub fn assignments(&self) -> impl Iterator<Item = ([u32; 2], u32)> + '_ {
        self.pending
            .iter()
            .map(|(&pair, &(owner, _))| (pair, self.workers[owner]))
    }

    /// Solver contribution on the lower generation, in N·s. Zero is explicit.
    pub fn submit(
        &mut self,
        tick: u64,
        worker: u32,
        pair: [u32; 2],
        impulse: Vector,
    ) -> Option<()> {
        let (owner, slot) = self.pending.get_mut(&pair)?;
        if tick != self.tick
            || self.workers[*owner] != worker
            || slot.is_some()
            || !impulse.iter().all(|v| v.is_finite())
        {
            return None;
        }
        *slot = Some(impulse);
        Some(())
    }

    /// Retain incomplete batches for retry. Sum in pair order, independent of arrival.
    pub fn commit(self) -> Result<[Inbox; 2], Self> {
        let Some(mut inboxes) = Self::reduce(self.tick, std::slice::from_ref(&self)) else {
            return Err(self);
        };
        Ok(self.workers.map(|id| inboxes.remove(&id).unwrap()))
    }

    /// One slot per scheduled boundary, including empty scans. On failure
    /// the caller retains every slot for retry. Success consumes all slots.
    pub fn commit_frame(tick: u64, slots: &mut [Option<Self>]) -> Option<Vec<Inbox>> {
        if slots.iter().any(Option::is_none) {
            return None;
        }
        let inboxes = Self::reduce(tick, slots.iter().flatten())?;
        slots.fill_with(|| None);
        Some(inboxes.into_values().collect())
    }

    fn reduce<'a>(
        tick: u64,
        seams: impl IntoIterator<Item = &'a Self>,
    ) -> Option<BTreeMap<u32, Inbox>> {
        let next = tick.checked_add(1)?;
        let mut inboxes = BTreeMap::new();
        let mut ordered = BTreeMap::new();
        for seam in seams {
            if seam.tick != tick {
                return None;
            }
            for worker in seam.workers {
                inboxes.entry(worker).or_insert_with(|| Inbox {
                    tick: next,
                    worker,
                    impulses: Vec::new(),
                });
            }
            for (&pair, &(owner, impulse)) in &seam.pending {
                let workers = [seam.workers[owner], seam.workers[1 - owner]];
                if ordered.insert(pair, (workers, impulse?)).is_some() {
                    return None;
                }
            }
        }
        // Global ordering makes floating-point reduction independent of partitioning.
        let mut totals = BTreeMap::new();
        for (pair, (workers, v)) in ordered {
            for (side, id) in pair.into_iter().enumerate() {
                let (worker, total) = totals.entry(id).or_insert((workers[side], [0.; 3]));
                if *worker != workers[side] {
                    return None;
                }
                for i in 0..3 {
                    total[i] += if side == 0 { v[i] } else { -v[i] };
                    if !total[i].is_finite() {
                        return None;
                    }
                }
            }
        }
        for (id, (worker, total)) in totals {
            inboxes.get_mut(&worker)?.impulses.push((id, total));
        }
        Some(inboxes)
    }
}

#[test]
fn worker_exchange() {
    let ball = |x| [x, 0., 0., 1.];
    let local = [ball(-2.), ball(2.)];
    let mut scan = BoundaryScan::new(7, &[1, 3], &local, 1, 2).unwrap();
    scan.push(7, &[(2, ball(0.))]).unwrap();
    let mut batch = scan.exchange([10, 20]).unwrap();
    let tasks: Vec<_> = batch.assignments().collect();
    assert_eq!(tasks, [([1, 2], 10), ([2, 3], 20)]);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::scope(|scope| {
        for (pair, worker) in tasks {
            let tx = tx.clone();
            scope.spawn(move || {
                let v = if worker == 10 { -3. } else { -5. };
                tx.send((worker, pair, [v, 0., 0.])).unwrap();
            });
        }
    });
    assert!(batch.submit(6, 10, [1, 2], [0.; 3]).is_none());
    assert!(batch.submit(7, 20, [1, 2], [0.; 3]).is_none());
    assert!(batch.submit(7, 10, [1, 3], [0.; 3]).is_none());
    assert!(batch.submit(7, 10, [1, 2], [f64::NAN; 3]).is_none());
    for i in 0..2 {
        let (worker, pair, v) = rx.recv().unwrap();
        batch.submit(7, worker, pair, v).unwrap();
        assert!(batch.submit(7, worker, pair, v).is_none());
        if i == 0 {
            batch = batch.commit().unwrap_err();
        }
    }
    let [a, b] = batch.commit().ok().unwrap();
    assert_eq!((a.tick, a.worker, b.tick, b.worker), (8, 10, 8, 20));
    assert_eq!(a.impulses, [(1, [-3., 0., 0.]), (3, [5., 0., 0.])]);
    assert_eq!(b.impulses, [(2, [-2., 0., 0.])]);
}

#[test]
fn reject_overflow_and_missing_pages() {
    let local = [[0., 0., 0., 1.]];
    let open = |tick| BoundaryScan::new(tick, &[1], &local, 2, 2).unwrap();
    assert!(open(0).exchange([1, 2]).is_none());
    for tick in [0, u64::MAX] {
        let mut scan = open(tick);
        scan.push(tick, &[(2, local[0]), (3, local[0])]).unwrap();
        let mut batch = scan.exchange([1, 2]).unwrap();
        let value = if tick == 0 { f64::MAX } else { 0. };
        for id in [3, 2] {
            batch.submit(tick, 1, [1, id], [value; 3]).unwrap();
        }
        assert!(batch.commit().is_err());
    }
}

#[test]
fn shared_body_frame() {
    let seam = |worker, id, impulse: f64| {
        let local = [[0., 0., 0., 1.]];
        let mut scan = BoundaryScan::new(7, &[1], &local, 1, 1).unwrap();
        scan.push(7, &[(id, local[0])]).unwrap();
        let mut batch = scan.exchange([worker, id]).unwrap();
        batch.submit(7, worker, [1, id], [impulse, 0., 0.]).unwrap();
        Some(batch)
    };
    let mut slots = [seam(1, 2, 3.), None];
    let commit = ContactExchange::commit_frame;
    assert!(commit(7, &mut slots).is_none());
    slots[1] = seam(1, 2, 3.);
    assert!(commit(7, &mut slots).is_none());
    slots[1] = seam(4, 3, 5.);
    assert!(commit(7, &mut slots).is_none());
    slots[1] = seam(1, 3, 5.);
    assert!(commit(8, &mut slots).is_none());
    let result = commit(7, &mut slots).unwrap();
    assert_eq!(result.len(), 3);
    assert_eq!(result[0].impulses, [(1, [8., 0., 0.])]);
    assert_eq!(result[1].impulses, [(2, [-3., 0., 0.])]);
    assert_eq!(result[2].impulses, [(3, [-5., 0., 0.])]);
    assert!(commit(7, &mut slots).is_none());
    let mut large = [seam(1, 2, f64::MAX), seam(1, 3, f64::MAX)];
    assert!(commit(7, &mut large).is_none());
    assert!(large.iter().all(Option::is_some));
    let mut reordered = [seam(1, 4, 1.), seam(1, 3, -1e20), seam(1, 2, 1e20)];
    let ordered = commit(7, &mut reordered).unwrap();
    assert_eq!(ordered[0].impulses, [(1, [1., 0., 0.])]);
}

#[test]
fn directory_to_worker_frame() {
    use crate::spatial::SpherePage;
    let ids = [[3], [1], [2]];
    crate::spatial::validate_routing(
        [(1, 1), (2, 2), (3, 0)],
        &ids.each_ref().map(|row| row.as_slice()),
    )
    .unwrap();
    let rows = [-2., 0., 2.].map(|x| [[x, 0., 0., 1.]]);
    let pages: Vec<_> = rows
        .iter()
        .enumerate()
        .map(|(i, row)| SpherePage::committed(4, i as u32, &ids[i], row).unwrap())
        .collect();
    let schedule = SpherePage::candidates(4, &pages, 2).unwrap();
    assert_eq!(schedule, [[0, 1], [1, 2]]);
    let workers = [20, 40, 10];
    let mut slots = std::thread::scope(|scope| {
        let jobs: Vec<_> = schedule
            .into_iter()
            .map(|[a, b]| {
                let (i, j) = (a as usize, b as usize);
                let pages = &pages;
                scope.spawn(move || {
                    let mut scan = pages[i].scan(&ids[i], &rows[i], &pages[j], 1)?;
                    scan.push(4, &[(ids[j][0], rows[j][0])])?;
                    scan.exchange([workers[i], workers[j]])
                })
            })
            .collect();
        jobs.into_iter()
            .map(|job| job.join().unwrap())
            .collect::<Vec<_>>()
    });
    let commit = ContactExchange::commit_frame;
    for i in 0..2 {
        assert!(commit(4, &mut slots).is_none());
        let batch = slots[i].as_mut().unwrap();
        let (pair, owner) = batch.assignments().next().unwrap();
        assert_eq!(owner, 40);
        let x = if i == 0 { 3. } else { -5. };
        batch.submit(4, owner, pair, [x, 0., 0.]).unwrap();
    }
    let inboxes = commit(4, &mut slots).unwrap();
    assert!(inboxes.iter().all(|b| b.tick == 5));
    assert_eq!(inboxes[0].impulses, [(2, [5., 0., 0.])]);
    assert_eq!(inboxes[1].impulses, [(3, [-3., 0., 0.])]);
    assert_eq!(inboxes[2].impulses, [(1, [-2., 0., 0.])]);
}

mod normal;
pub use normal::IslandBudget;
pub use normal::{SpherePages, SphereState};
