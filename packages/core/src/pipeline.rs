//! One application tick. Hosts keep payloads and staged outputs. This module
//! decides which provider may finish, when a tick commits and when a world stops.
use crate::modules::try_schedule;
use crate::timeline::Timeline;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Idle,
    Running,
    /// Terminal. Private solvers may be ahead of the last committed tick.
    Faulted,
}

pub struct Pipeline {
    timeline: Timeline,
    order: Vec<u32>,
    phase: Phase,
    completed: usize,
    staged: u32,
    tick: u64,
    commands: u64,
    events: u64,
}

impl Pipeline {
    /// Takes the packed graph accepted by [`crate::modules::schedule`].
    pub fn new(count: usize, graph: &[u8]) -> Result<Self, String> {
        Ok(Self {
            timeline: Timeline::default(),
            order: try_schedule(count, graph)?,
            phase: Phase::Idle,
            completed: 0,
            staged: 0,
            tick: 0,
            commands: 0,
            events: 0,
        })
    }

    pub fn enqueue(&mut self, tick: u64) -> bool {
        self.phase == Phase::Idle && self.timeline.enqueue(tick)
    }

    /// Command indices for the next tick, in submission order.
    pub fn due(&self) -> &[u32] {
        self.timeline.due()
    }

    pub fn begin(&mut self) -> bool {
        if self.phase != Phase::Idle {
            return false;
        }
        self.phase = Phase::Running;
        self.completed = 0;
        self.staged = 0;
        true
    }

    /// Count one event from the provider currently due to finish.
    pub fn emit(&mut self) -> bool {
        let accepted = self.phase == Phase::Running
            && self.completed < self.order.len()
            && self.staged < 65536;
        self.staged += u32::from(accepted);
        accepted
    }

    /// Accept a provider's staged output by registration index.
    pub fn complete(&mut self, provider: u32) -> bool {
        let accepted =
            self.phase == Phase::Running && self.order.get(self.completed) == Some(&provider);
        self.completed += usize::from(accepted);
        accepted
    }

    /// Publish only after every provider has finished.
    pub fn commit(&mut self) -> bool {
        let count = self.timeline.due().len() as u32;
        if self.phase != Phase::Running
            || self.completed != self.order.len()
            || !self.timeline.commit(self.tick + 1, count)
        {
            return false;
        }
        self.phase = Phase::Idle;
        self.tick += 1;
        self.commands += u64::from(count);
        self.events += u64::from(self.staged);
        true
    }

    /// Discard the attempt and keep its commands due. Retry only when no
    /// provider changed private state. Otherwise the world stops here.
    pub fn abort(&mut self, retry: bool) -> bool {
        if self.phase == Phase::Faulted || (retry && self.phase == Phase::Idle) {
            return false;
        }
        self.phase = if retry { Phase::Idle } else { Phase::Faulted };
        true
    }

    /// Committed tick, commands and events, then the phase.
    pub fn status(&self) -> [u64; 4] {
        [self.tick, self.commands, self.events, self.phase as u64]
    }
}

#[test]
fn pipeline_v1() {
    let mut lines = include_str!("../../../benchmarks/fixtures/pipeline-v1.txt")
        .lines()
        .map(|line| {
            line.split_whitespace()
                .map(|x| x.parse().unwrap())
                .collect::<Vec<u64>>()
        });
    let head = lines.next().unwrap();
    let graph: Vec<_> = head[1..].iter().map(|&x| x as u8).collect();
    let mut p = Pipeline::new(head[0] as usize, &graph).unwrap();
    for (row, v) in lines.enumerate() {
        let accepted = match v[0] {
            0 => p.enqueue(v[1]),
            1 => {
                let started = p.begin();
                assert!(!started || p.due().len() as u64 == v[1]);
                started
            }
            2 => p.emit(),
            3 => p.complete(v[1] as u32),
            4 => p.commit(),
            5 => p.abort(v[1] == 1),
            _ => panic!("unexpected operation"),
        };
        assert_eq!(accepted, v[2] == 1, "row {row}");
        assert_eq!(p.status(), v[3..], "row {row}");
    }
}

#[test]
fn event_limit_applies_per_tick() {
    let mut p = Pipeline::new(1, &[0, 0]).unwrap();
    for tick in 1..=2 {
        assert!(p.begin());
        assert!((0..65536).all(|_| p.emit()));
        assert!(!p.emit());
        assert!(p.complete(0) && p.commit());
        assert_eq!(p.status(), [tick, 0, tick * 65536, 0]);
    }
}
