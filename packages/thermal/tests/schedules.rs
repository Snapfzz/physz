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

fn saturation_table() -> Vec<[f64; 3]> {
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
    table
}

#[test]
fn saturated_water_reference() {
    use physz_thermal::Water;
    let table = saturation_table();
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

#[test]
fn variable_water_enthalpy_intervals() {
    use physz_thermal::Water;

    for (table, count) in [
        (
            include_str!("../../../benchmarks/fixtures/water-1atm-v2.txt"),
            10,
        ),
        (
            include_str!("../../../benchmarks/fixtures/water-nist5078-v1.txt"),
            5,
        ),
    ] {
        let mut rows: Vec<_> = table
            .lines()
            .map(|line| {
                let mut values = line.split_whitespace().map(|v| v.parse::<f64>().unwrap());
                (values.next().unwrap(), values.next().unwrap())
            })
            .collect();
        assert_eq!(rows.len(), count);
        for watts in [1000., 0.] {
            for interval in rows.windows(2) {
                let (celsius, start) = interval[0];
                let (target, end) = interval[1];
                let at = |t| Water { kg: 1., celsius }.advance_v2(watts, 0., t).unwrap();
                // Stay on the liquid side of the first arrival, including at boiling.
                let (mut low, mut high) = (0., 2400.);
                for _ in 0..48 {
                    let mid = (low + high) / 2.;
                    if (at(mid).celsius - target) * (target - celsius) < 0. {
                        low = mid;
                    } else {
                        high = mid;
                    }
                }
                assert!((at(low).celsius - target).abs() < 1e-9);
                let integrate = |n: u32| {
                    let dt = low / f64::from(n);
                    let mut sum = 0.;
                    for k in 0..=n {
                        let sample = at(dt * f64::from(k));
                        assert_eq!(sample.kg, 1.);
                        let weight = if k == 0 || k == n { 0.5 } else { 1. };
                        sum += weight * sample.net_watts(watts, 0.).unwrap();
                    }
                    sum * dt
                };
                let energy = integrate(512);
                let refinement = (integrate(256) / energy - 1.).abs();
                let error = (energy / (1000. * (end - start)) - 1.).abs();
                assert!(
                    refinement < 1e-5 && error <= 0.005,
                    "{celsius} to {target} C: error {error}, refinement {refinement}"
                );
            }
            rows.reverse();
        }
    }
}

#[test]
fn water_vaporization() {
    use physz_thermal::Water;
    let table = saturation_table();
    for advance in [Water::advance, Water::advance_v2] {
        let boiling = Water {
            kg: 1.,
            celsius: 100.,
        };
        let steam = advance(boiling, 800., 20., 564.).unwrap();
        assert_eq!(steam.celsius, 100.);
        let latent = 0.4 * 564. / (1. - steam.kg);
        assert!((latent / table[4][2] - 1.).abs() <= 0.0005);
    }
}
