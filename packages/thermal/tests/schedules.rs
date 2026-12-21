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

#[test]
fn relaxation() {
    let hz = NonZeroU32::new(1).unwrap();
    let hot = step_pair([1000., 0.], [1., 1e20], 100., hz).unwrap();
    assert!(hot[0] >= hot[1]);
    assert!(hot.iter().all(|x| (x - 1e-17).abs() < 1e-30));
    assert_eq!(
        step_pair([0., 1000.], [1e20, 1.], 100., hz),
        Some([hot[1], hot[0]])
    );
    for rate in [1, 30, 60, 240] {
        let mut t = [400., 200.];
        let g = 0.75 * std::f64::consts::LN_2;
        for second in 1..=10 {
            for _ in 0..rate {
                let next = step_pair(t, [1., 3.], g, NonZeroU32::new(rate).unwrap()).unwrap();
                assert!(t[0] >= next[0] && next[0] >= next[1] && next[1] >= t[1]);
                assert!((next[0] + 3. * next[1] - 1000.).abs() < 1e-8);
                t = next;
            }
            let fraction = 0.5_f64.powi(second);
            assert!((t[0] - (250. + 150. * fraction)).abs() < 1e-9);
            assert!((t[1] - (250. - 50. * fraction)).abs() < 1e-9);
        }
    }
}

#[test]
fn saturated_water_reference() {
    use physz_thermal::Water;
    let table: Vec<_> = include_str!("../../../benchmarks/fixtures/water-nist5078-v1.txt")
        .lines()
        .map(|line| {
            let mut row = line.split_whitespace().map(|s| s.parse::<f64>().unwrap());
            [
                row.next().unwrap(),
                row.next().unwrap(),
                row.next().unwrap(),
            ]
        })
        .collect();
    assert_eq!(table.len(), 5);
    let mut failures = Vec::new();
    for segment in table.windows(2) {
        let [celsius, h, _] = segment[1];
        let reference = 1000. * (h - segment[0][1]) / (celsius - segment[0][0]);
        let cooled = Water { kg: 1., celsius }.advance(0., 0., 100.).unwrap();
        let capacity = 500. / (celsius / cooled.celsius).ln();
        assert!((capacity - 4184.).abs() < 1e-9);
        if (capacity / reference - 1.).abs() > 0.005 {
            failures.push(celsius);
        }
    }
    let steam = Water {
        kg: 1.,
        celsius: 100.,
    }
    .advance(800., 20., 564.)
    .unwrap();
    let latent = 0.4 * 564. / (1. - steam.kg);
    assert!((latent / table[4][2] - 1.).abs() <= 0.0005);
    if std::env::var_os("PHYSZ_REQUIRE_WATER").is_some() {
        assert!(
            failures.is_empty(),
            "Failed interval endpoints {failures:?}"
        );
    } else {
        assert_eq!(failures, [100.]);
    }
}

#[test]
fn water_power() {
    let rows = include_str!("../../../benchmarks/fixtures/water-power-v1.txt");
    assert_eq!(rows.lines().count(), 12);
    for line in rows.lines() {
        let mut row = line.split_whitespace().map(|v| v.parse::<f64>().unwrap());
        let water = physz_thermal::Water {
            kg: row.next().unwrap(),
            celsius: row.next().unwrap(),
        };
        let net = water.net_watts(row.next().unwrap(), row.next().unwrap());
        let expected = row.next().unwrap();
        assert_eq!(net, (expected != -9999.).then_some(expected));
    }
}

#[test]
fn water_boiling_boundaries() {
    use physz_thermal::Water;

    // At 1000 W and 0 °C ambient, equilibrium is 200 °C.
    // Integrate each 10 K band analytically for a 1 kg sample.
    for (advance, low, high) in [
        (
            Water::advance as fn(Water, f64, f64, f64) -> Option<Water>,
            4184.,
            4184.,
        ),
        (Water::advance_v2, 4200.747, 4210.174),
    ] {
        let boil = (low * 1.2_f64.ln() + (high - low) * 1.1_f64.ln()) / 5.;
        let sample = |t| {
            advance(
                Water {
                    kg: 1.,
                    celsius: 80.,
                },
                1000.,
                0.,
                t,
            )
            .unwrap()
        };
        let before = sample(boil - 1.);
        assert!(before.celsius < 100.);
        assert_eq!(before.kg, 1.);
        let dry = 2_256_000. / 500.;
        for (elapsed, mass) in [
            (0., 1.),
            (1., 1. - 1. / dry),
            (dry / 2., 0.5),
            (dry, 0.),
            (dry + 1., 0.),
        ] {
            let state = sample(boil + elapsed);
            assert!((state.celsius - 100.).abs() < 1e-10);
            assert!((state.kg - mass).abs() < 1e-12);
            assert!(state.kg >= 0.);
        }
    }
}
