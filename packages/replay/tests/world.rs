use physz_core::clock::Mode;
use physz_replay::world::ThermalWorld;
use serde_json::Value;
use std::rc::Rc;
const WORLD: &str = include_str!("../../../benchmarks/fixtures/world.json");

#[test]
fn invalid_wire_never_starts_providers() {
    let cases: Vec<(String, Value, String)> =
        serde_json::from_str(include_str!("../../../benchmarks/fixtures/rejections.json")).unwrap();
    for (path, value, error) in cases {
        let mut root: Value = serde_json::from_str(WORLD).unwrap();
        *root.pointer_mut(&path).unwrap() = value;
        let result = ThermalWorld::with_provider(&root.to_string(), Mode::Fixed, || {
            panic!("started invalid world")
        });
        assert_eq!(result.err(), Some(error));
    }
    for json in [
        "{",
        &WORLD.replace("\"temperatureK\": 250,", ""),
        &WORLD.replace("\"from\":", "\"extra\":"),
    ] {
        assert!(ThermalWorld::create(json, 0).is_err());
    }
}

#[test]
fn separate_providers_and_ordered_inputs() {
    let mut a = ThermalWorld::create(WORLD, 0).unwrap();
    let mut b =
        ThermalWorld::with_provider(WORLD, Mode::Fixed, || Rc::new(|_, _, _| false)).unwrap();
    for w in [&mut a, &mut b] {
        assert_eq!(w.temperatures(), [350., 250.]);
        w.enqueue(1., "ab", "conductance", 0.).unwrap();
        w.enqueue(1., "ab", "conductance", 10.).unwrap();
        assert!(w.enqueue(1., "ab", "conductance", -1.).is_err());
        assert!(w.enqueue(1., "missing", "contact", 0.).is_err());
        w.step().unwrap();
        assert!(w.enqueue(1., "ab", "contact", 0.).is_err());
        assert_eq!(w.events(), [1., 0., 1., 1., 0., 1.]);
    }
    assert!(a.temperatures()[0] < 350.);
    assert_eq!(b.temperatures(), [350., 250.]);
    assert!(a.entropy_production_j_per_k().unwrap() > 0.);
    assert_eq!(b.entropy_production_j_per_k(), Some(0.));
    a.enqueue(2., "ab", "contact", 0.).unwrap();
    a.reset();
    a.step().unwrap();
    assert!(a.events().is_empty());
    let prev = a.temperatures();
    a.step().unwrap();
    assert!(a.temperatures()[0] < prev[0]);
}

#[test]
fn failed_second_tick_of_frame_keeps_first_commit() {
    let json = WORLD.replace(
        "\"heatCapacityJPerK\": 100",
        "\"heatCapacityJPerK\": 0.000001",
    );
    let mut w = ThermalWorld::create(&json, 4).unwrap();
    w.enqueue(120., "ab", "conductance", f64::MAX).unwrap();
    for _ in 0..59 {
        w.advance(1. / 30.).unwrap();
    }
    let err = w.advance(1. / 30.).unwrap_err();
    assert!(err.contains("120 thermal ab bodies a b"));
    assert_eq!(w.tick(), 119.);
    assert!(w.events().is_empty());
    let snapshot = w.temperatures();
    let entropy = w.entropy_production_j_per_k().unwrap();
    assert_eq!(w.advance(1. / 60.).unwrap_err(), err);
    assert_eq!(w.temperatures(), snapshot);
    assert_eq!(w.entropy_production_j_per_k(), Some(entropy));
    w.reset();
    assert_eq!(w.tick(), 0.);
    w.advance(1. / 60.).unwrap();
}

#[test]
fn same_trace_across_hosts() {
    for (off, on, n) in [(301, 301, 300), (120, 301, 119), (120, 180, 240)] {
        for fps in [0, 30, 60, 120] {
            let mut world = ThermalWorld::create(WORLD, if fps == 0 { 0 } else { 4 }).unwrap();
            for _ in 0..2 {
                if off <= 300 {
                    world.enqueue(off as f64, "ab", "contact", 0.).unwrap();
                }
                if on <= 300 {
                    world.enqueue(on as f64, "ab", "contact", 1.).unwrap();
                }
                if fps == 0 {
                    for _ in 0..300 {
                        world.step().unwrap();
                    }
                } else {
                    for _ in 0..fps * 5 {
                        assert_eq!(world.advance(1. / fps as f64).unwrap(), 0.);
                    }
                }
                let delta = 50. * (-f64::from(n) / 300.).exp();
                let t = world.temperatures();
                assert_eq!(world.tick(), 300.);
                assert!((t[0] - 300. - delta).abs() <= 0.01 && (t[1] - 300. + delta).abs() <= 0.01);
                assert!((t[0] + t[1] - 600.).abs() / 600. <= 1e-5);
                world.reset();
            }
        }
    }
}

#[test]
fn bounded_inputs_fail_before_stepping() {
    assert!(ThermalWorld::create(WORLD, 3601).is_err());
    assert!(ThermalWorld::create(&" ".repeat(4194305), 0).is_err());
    let mut world = ThermalWorld::create(WORLD, 0).unwrap();
    for _ in 0..65536 {
        world.enqueue(1., "ab", "contact", 1.).unwrap();
    }
    assert!(world.enqueue(1., "ab", "contact", 0.).is_err());
    world.reset();
    world.enqueue(1., "ab", "contact", 0.).unwrap();
}

#[test]
fn sphere_contact_drives_heat_on_the_same_tick() {
    let rows = include_str!("../../../benchmarks/fixtures/contact-heat-v1.txt");
    let mut world = ThermalWorld::create(WORLD, 0).unwrap();
    for (i, row) in rows.lines().enumerate() {
        let [x, expected, hot, cold]: [f64; 4] = row
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect::<Vec<_>>()
            .try_into()
            .unwrap();
        let pair = [0., 0., 0., 0.5, x, 0., 0., 0.5];
        let pairs = physz_core::spatial::overlaps(&pair, 1).unwrap();
        let contact = f64::from(!pairs.is_empty());
        assert_eq!(contact, expected);
        world
            .enqueue((i + 1) as f64, "ab", "contact", contact)
            .unwrap();
        world.step().unwrap();
        let state = world.temperatures();
        assert!((state[0] - hot).abs() < 1e-10 && (state[1] - cold).abs() < 1e-10);
    }
    assert_eq!(world.tick(), 6.);
}
