use physz_core::clock::{Clock, Mode};
use physz_thermal::step_pair;
use std::num::NonZeroU32;

#[test]
fn thermal_traces_are_independent_of_render_schedule() {
    let hz = NonZeroU32::new(60).unwrap();
    for (off, on, conducting) in [(301, 301, 300), (120, 301, 119), (120, 180, 240)] {
        let mut reference = None;
        for fps in [None, Some(30), Some(60), Some(120)] {
            let mode = fps.map_or(Mode::Fixed, |_| Mode::Elapsed(hz));
            let mut clock = Clock::new(hz.get(), mode).unwrap();
            let mut state = [350.0, 250.0];
            for _ in 0..5 * fps.unwrap_or(60) {
                let next = match fps {
                    None => clock.step().unwrap(),
                    Some(rate) => {
                        let (next, skipped) = clock.advance(1.0 / f64::from(rate)).unwrap();
                        assert_eq!(skipped, 0.0);
                        next
                    }
                };
                for tick in clock.tick() + 1..=next.tick() {
                    let separated = (off..on).contains(&tick);
                    let g = if separated { 0.0 } else { 10.0 };
                    let before = state;
                    state = step_pair(state, [100.0; 2], g, hz).unwrap();
                    if separated {
                        assert_eq!(state, before);
                    }
                    if tick == on {
                        assert!(state[0] < before[0]);
                    }
                }
                clock = next;
            }
            assert_eq!(clock.tick(), 300);
            let delta = 50.0 * (-f64::from(conducting) / 300.0).exp();
            assert!((state[0] - (300.0 + delta)).abs() <= 0.01);
            assert!((state[1] - (300.0 - delta)).abs() <= 0.01);
            assert!((state[0] + state[1] - 600.0).abs() / 600.0 <= 1e-5);
            assert_eq!(*reference.get_or_insert(state), state);
        }
    }
}
