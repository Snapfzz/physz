use physz_core::ledger::PackedLedger;

#[test]
fn rectangular_reach_scales_with_slope_roughness_and_duration() {
    let mut words = [0; 21];
    words[5..12].copy_from_slice(&[1, 1, 1, 4, 1, 1000, 800_000_000_000]);
    let cases = include_str!("../../../benchmarks/fixtures/manning-v1.txt");
    assert_eq!(cases.lines().count(), 10);
    for line in cases.lines() {
        let v: Vec<_> = line.split_whitespace().collect();
        words[11] = v[0].parse().unwrap();
        let ledger = PackedLedger::new(&words).unwrap();
        let ids = [1, v[1].parse().unwrap(), 0];
        let geometry = [100., 4., v[2].parse().unwrap()];
        let expected: i64 = v[4].parse().unwrap();
        assert_eq!(
            ledger.manning(&ids, &geometry, v[3].parse().unwrap()),
            (expected >= 0).then_some(expected)
        );
        assert_eq!(ledger.manning(&ids, &[100., 4., f64::NAN], 1), None);
    }
}

#[test]
fn channel_recession_converges() {
    const TOTAL: i64 = 640_000_000_000;
    let mut previous = f64::INFINITY;
    for n in [5_i64, 10, 20, 40, 80] {
        let hz = n / 5;
        let mut words = vec![0; 5];
        // N reaches, one outlet, then three empty stores per reach.
        for id in 1..=4 * n + 1 {
            let mass = if id <= n { TOTAL / n } else { 0 };
            words.extend([id, 1, 1, 4, 1, 1000, mass, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        }
        let mut ledger = PackedLedger::new(&words).unwrap();
        let mut error = 0_f64;
        for tick in 0..60 * hz {
            let mut routes = Vec::new();
            for i in 0..n {
                let store = n + 2 + 3 * i;
                let top = (n - i) * 800 / n;
                let bottom = top - 800 / n;
                let flow = ledger
                    .manning_checked(
                        &[i + 1, top, bottom],
                        &[80. / n as f64, 4., 0.05],
                        hz as u32,
                    )
                    .unwrap();
                routes.extend([
                    store,
                    1,
                    store + 1,
                    1,
                    store + 2,
                    1,
                    i + 1,
                    1,
                    i + 2,
                    1,
                    0,
                    0,
                    0,
                    0,
                    0,
                    flow,
                    top,
                    bottom,
                ]);
            }
            let batch = ledger.catchment(&routes).unwrap();
            let mut edits = vec![tick, tick + 1];
            edits.extend_from_slice(&batch[4 * n as usize..]);
            ledger.commit(&edits).unwrap();
            let mass = |id| ledger.read(id).unwrap()[6];
            assert_eq!((1..=n + 1).map(mass).sum::<i64>(), TOTAL);
            for (t, reference) in [
                (40, 560.196536491),
                (50, 588.310863396),
                (60, 602.690648395),
            ] {
                if tick + 1 == t * hz {
                    error = error.max((mass(n + 1) as f64 / 1e9 - reference).abs());
                }
            }
        }
        println!("{n} cells: {error} m3");
        assert!(error < previous);
        previous = error;
    }
    assert!(previous < 0.03 * 640.);
}

#[test]
fn confluence() {
    let mut words = vec![0; 5];
    for id in 1..=13 {
        let mass = match id {
            4 => 90,
            8 => 60,
            _ => 0,
        };
        words.extend([
            id,
            (id + 3) / 4,
            1,
            4,
            1,
            1000,
            mass,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
            0,
        ]);
    }
    let mut ledger = PackedLedger::new(&words).unwrap();
    let data: Vec<i64> = include_str!("../../../benchmarks/fixtures/confluence-v1.txt")
        .split_whitespace()
        .map(|v| v.parse().unwrap())
        .collect();
    assert_eq!(data.len(), 70);
    let (routes, expected) = data.split_at(54);
    assert!(ledger.catchment(&routes[..18].repeat(2)).is_none());
    for (tick, masses) in expected.as_chunks::<4>().0.iter().copied().enumerate() {
        let plan = ledger.catchment(routes).unwrap();
        let mut request = vec![tick as i64, tick as i64 + 1];
        request.extend_from_slice(&plan[12..]);
        ledger.commit(&request).unwrap();
        assert_eq!([4, 8, 12, 13].map(|id| ledger.read(id).unwrap()[6]), masses);
    }
}
