//! Ordered command indices into the host's immutable recording.
use std::collections::BTreeMap;

#[derive(Default)]
pub struct Timeline {
    committed: u64,
    recorded: u32,
    pending: BTreeMap<u64, Vec<u32>>,
}

impl Timeline {
    pub fn enqueue(&mut self, tick: u64) -> bool {
        if tick <= self.committed || tick > (1 << 53) - 1 || self.recorded >= 65536 {
            return false;
        }
        self.pending.entry(tick).or_default().push(self.recorded);
        self.recorded += 1;
        true
    }

    /// Reading the next batch never consumes it.
    pub fn due(&self) -> &[u32] {
        self.pending
            .get(&(self.committed + 1))
            .map_or(&[], Vec::as_slice)
    }

    /// Refuse stale acknowledgements, including an intervening same-tick enqueue.
    pub fn commit(&mut self, tick: u64, count: u32) -> bool {
        if tick != self.committed + 1 || tick > (1 << 53) - 1 || self.due().len() != count as usize
        {
            return false;
        }
        self.pending.remove(&tick);
        self.committed = tick;
        true
    }
}

#[test]
fn timeline_v1() {
    let mut q = Timeline::default();
    for line in include_str!("../../../benchmarks/fixtures/timeline-v1.txt").lines() {
        let v: Vec<u64> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let accepted = match v[0] {
            0 => q.enqueue(v[1]),
            1 => q.commit(v[1], v[2] as u32),
            _ => panic!("unexpected operation"),
        };
        assert_eq!(accepted, v[3] == 1);
        assert_eq!(
            q.due(),
            v[4..].iter().map(|&x| x as u32).collect::<Vec<_>>()
        );
    }
    let mut bounded = Timeline::default();
    for _ in 0..65536 {
        assert!(bounded.enqueue(1));
    }
    assert!(!bounded.enqueue(2));
    assert!(bounded.commit(1, 65536));
    assert!(!bounded.enqueue(2));
}
