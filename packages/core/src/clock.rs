//! Per-world clock. Retain the returned clock only after the planned work succeeds.
use std::num::NonZeroU32;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    Fixed,
    /// Maximum number of ticks to run per advance.
    Elapsed(NonZeroU32),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClockError {
    InvalidRate,
    MixedMode,
    InvalidElapsed,
    TickOverflow,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Clock {
    hz: NonZeroU32,
    mode: Mode,
    tick: u64,
    fraction: f64,
    paused: bool,
}

impl Clock {
    pub fn new(hz: u32, mode: Mode) -> Result<Self, ClockError> {
        Ok(Self {
            hz: NonZeroU32::new(hz).ok_or(ClockError::InvalidRate)?,
            mode,
            tick: 0,
            fraction: 0.0,
            paused: false,
        })
    }

    pub fn tick(self) -> u64 {
        self.tick
    }

    pub fn paused(self, paused: bool) -> Self {
        Self { paused, ..self }
    }

    fn next(self, ticks: u64) -> Result<Self, ClockError> {
        let tick = self
            .tick
            .checked_add(ticks)
            .ok_or(ClockError::TickOverflow)?;
        Ok(Self { tick, ..self })
    }

    /// Record one successfully solved tick within an already planned batch.
    pub fn committed_tick(self) -> Result<Self, ClockError> {
        self.next(1)
    }

    pub fn step(self) -> Result<Self, ClockError> {
        if self.mode != Mode::Fixed {
            return Err(ClockError::MixedMode);
        }
        self.next(u64::from(!self.paused))
    }

    /// Return the candidate clock and skipped seconds. Only whole ticks are dropped.
    pub fn advance(self, seconds: f64) -> Result<(Self, f64), ClockError> {
        let Mode::Elapsed(limit) = self.mode else {
            return Err(ClockError::MixedMode);
        };
        let hz = f64::from(self.hz.get());
        let ticks = seconds * hz + self.fraction;
        // Above this range f64 cannot distinguish consecutive tick counts.
        if seconds < 0.0 || !ticks.is_finite() || ticks >= (1_u64 << 53) as f64 {
            return Err(ClockError::InvalidElapsed);
        }
        if self.paused || seconds == 0.0 {
            return Ok((self, 0.0));
        }
        // Repeated fractional frames can finish just below a whole tick.
        let ticks = if ticks.ceil() - ticks <= 4.0 * f64::EPSILON {
            ticks.ceil()
        } else {
            ticks
        };
        let run = ticks.floor().min(f64::from(limit.get()));
        let mut next = self.next(run as u64)?;
        next.fraction = ticks.fract();
        Ok((next, (ticks.floor() - run) / hz))
    }
}

/// Bounded application dispatch. Output: ticks to run, fractional tick, skipped seconds.
pub fn plan(hz: u32, limit: u32, fraction: f64, seconds: f64) -> Option<[f64; 3]> {
    if !(1..=3600).contains(&hz)
        || !(1..=3600).contains(&limit)
        || !(0.0..1.0).contains(&fraction)
        || !(0.0..=1.0).contains(&seconds)
    {
        return None;
    }
    let mut clock = Clock::new(hz, Mode::Elapsed(NonZeroU32::new(limit)?)).ok()?;
    clock.fraction = fraction;
    let (next, skipped) = clock.advance(seconds).ok()?;
    Some([next.tick as f64, next.fraction, skipped])
}

#[test]
fn dispatch_v1() {
    for row in include_str!("../../../benchmarks/fixtures/dispatch-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        assert_eq!(v.len(), 7);
        let actual = plan(v[0] as u32, v[1] as u32, v[2], v[3]);
        if v[4] < 0.0 {
            assert!(actual.is_none());
            continue;
        }
        for (a, b) in actual.unwrap().iter().zip(&v[4..]) {
            assert!((a - b).abs() < 1e-13);
        }
    }
}
