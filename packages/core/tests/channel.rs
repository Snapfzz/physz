use physz_core::ledger::PackedLedger;

#[test]
fn rectangular_reach_scales_with_slope_roughness_and_duration() {
    let mut words = [0; 21];
    words[5..12].copy_from_slice(&[1, 1, 1, 4, 1, 1000, 800_000_000_000]);
    let ledger = PackedLedger::new(&words).unwrap();
    let flow = |drop, n, hz| ledger.manning(&[1, drop, 0], &[100., 4., n], hz);
    // 2 m depth, hydraulic radius 1 m, velocity 2 m/s at 1% grade.
    assert_eq!(flow(1000, 0.05, 1), Some(16_000_000_000));
    assert_eq!(flow(250, 0.05, 1), Some(8_000_000_000));
    assert_eq!(flow(1000, 0.1, 1), Some(8_000_000_000));
    assert_eq!(flow(1000, 0.05, 2), Some(8_000_000_000));
    assert_eq!(flow(1000, 0.001, 1), None);
    assert_eq!(flow(1000, 0.001, 2), Some(400_000_000_000));
    assert_eq!(flow(0, 0.05, 1), None);
    assert_eq!(flow(1000, f64::NAN, 1), None);
    words[11] = 1_000_000;
    let shallow = PackedLedger::new(&words).unwrap();
    assert_eq!(
        shallow.manning(&[1, 1000, 0], &[100., 4., 0.05], 1),
        Some(4)
    );
    assert_eq!(shallow.manning(&[1, 1000, 0], &[100., 4., 0.05], 10), None);
    words[11] = 0;
    assert_eq!(
        PackedLedger::new(&words)
            .unwrap()
            .manning(&[1, 1000, 0], &[100., 4., 0.05], 1),
        Some(0)
    );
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
