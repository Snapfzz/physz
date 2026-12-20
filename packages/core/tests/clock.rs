use physz_core::clock::{Clock, ClockError, Mode};
use std::num::NonZeroU32;

fn elapsed() -> Clock {
    Clock::new(60, Mode::Elapsed(NonZeroU32::new(4).unwrap())).unwrap()
}

#[test]
fn ticks_are_local_and_modes_are_exclusive() {
    assert_eq!(Clock::new(0, Mode::Fixed), Err(ClockError::InvalidRate));
    let fixed = Clock::new(60, Mode::Fixed).unwrap();
    assert_eq!(fixed.step().unwrap().tick(), 1);
    assert_eq!(fixed.advance(0.1), Err(ClockError::MixedMode));
    let clock = elapsed();
    assert_eq!(clock.step(), Err(ClockError::MixedMode));
    for dt in [-1.0, f64::NAN, f64::INFINITY, f64::MAX] {
        assert_eq!(clock.advance(dt), Err(ClockError::InvalidElapsed));
    }
    assert_eq!(clock.tick(), 0);
    assert_eq!(clock.advance(0.0).unwrap(), (clock, 0.0));
}

#[test]
fn catch_up_discards_whole_ticks_and_pause_adds_no_debt() {
    let (clock, skipped) = elapsed().advance(6.5 / 60.0).unwrap();
    assert_eq!(clock.tick(), 4);
    assert_eq!(skipped, 2.0 / 60.0);
    let paused = clock.paused(true);
    assert_eq!(paused.advance(10.0).unwrap(), (paused, 0.0));
    let (next, _) = paused.paused(false).advance(0.5 / 60.0).unwrap();
    assert_eq!(next.tick(), 5);
    let fixed = Clock::new(60, Mode::Fixed).unwrap().paused(true);
    assert_eq!(fixed.step().unwrap(), fixed);
}

#[test]
fn render_schedules_agree_after_five_seconds() {
    for fps in [30, 60, 120, 600] {
        let mut clock = elapsed();
        for _ in 0..5 * fps {
            let (next, skipped) = clock.advance(1.0 / f64::from(fps)).unwrap();
            assert_eq!(skipped, 0.0);
            clock = next;
        }
        assert_eq!(clock.tick(), 300);
    }
}
