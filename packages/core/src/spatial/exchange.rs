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
        let Some(tick) = self.tick.checked_add(1) else {
            return Err(self);
        };
        let mut sums = [BTreeMap::new(), BTreeMap::new()];
        for (&pair, &(owner, impulse)) in &self.pending {
            let Some(v) = impulse else {
                return Err(self);
            };
            for (side, id) in pair.into_iter().enumerate() {
                let total = sums[owner ^ side].entry(id).or_insert([0.; 3]);
                for i in 0..3 {
                    total[i] += if side == 0 { v[i] } else { -v[i] };
                    if !total[i].is_finite() {
                        return Err(self);
                    }
                }
            }
        }
        let mut workers = self.workers.into_iter();
        Ok(sums.map(|map| Inbox {
            tick,
            worker: workers.next().unwrap(),
            impulses: map.into_iter().collect(),
        }))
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
