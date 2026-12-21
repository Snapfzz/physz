use physz_core::slope::Slope;

#[test]
fn wet_and_dry_controls_with_root_reinforcement() {
    let bare = Slope {
        rise_m: 3.,
        run_m: 4.,
        vertical_depth_m: 1.,
        bulk_density_kg_m3: 2000.,
        friction_deg: 45.,
        cohesion_pa: 0.,
        root_cohesion_pa: 0.,
        surcharge_pa: 0.,
    };
    let dry = bare.evaluate(10., 0.).unwrap();
    assert_eq!(dry.driving_pa, 9600.);
    assert_eq!(dry.effective_normal_pa, 12800.);
    assert!((dry.factor - 4. / 3.).abs() < 1e-12);
    let wet = bare.evaluate(10., 8000.).unwrap();
    assert!((wet.factor - 0.5).abs() < 1e-12);
    let rooted = Slope {
        root_cohesion_pa: 6000.,
        ..bare
    };
    assert!((rooted.evaluate(10., 8000.).unwrap().factor - 1.125).abs() < 1e-12);
    assert!(bare.evaluate(10., 12800.).is_none());
    assert!(bare.evaluate(10., f64::NAN).is_none());
    assert!(bare.evaluate(0., 0.).is_none());
    assert!(Slope { run_m: 0., ..bare }.evaluate(10., 0.).is_none());
}

#[test]
fn pressure_tracks_resolved_drainable_mass() {
    use physz_core::ledger::PackedLedger;
    let mut words = [0; 21];
    words[5..12].copy_from_slice(&[8, 7, 1, 4, 1, 1000, 150000000]);
    let ledger = PackedLedger::new(&words).unwrap();
    let params = [1., 0.2, 1., 1., 9.81];
    let pressure = ledger.pore_pressure(&[8, 7], &params).unwrap();
    assert!((pressure - 7357.5).abs() < 1e-9);
    assert_eq!(
        ledger.pore_pressure(&[8, 7], &[1., 0.2, 2., 1., 9.81]),
        Some(0.)
    );
    assert!(
        ledger
            .pore_pressure(&[8, 7], &[1., 0.1, 1., 1., 9.81])
            .is_none()
    );
    assert!(ledger.pore_pressure(&[8, 6], &params).is_none());
    words[0] = 1;
    words[16] = 1;
    assert!(
        PackedLedger::new(&words)
            .unwrap()
            .pore_pressure(&[8, 7], &params)
            .is_none()
    );
}

#[test]
fn failure_boundary_preserves_inventory_without_duplicate_handoff() {
    use physz_core::ledger::PackedLedger;
    let mut words = [0; 21];
    words[5..16].copy_from_slice(&[11, 7, 1, 4, 12, 1000, 2000000000, 321, 40, -50, 60]);
    let mut ledger = PackedLedger::new(&words).unwrap();
    let ids = [11, 7, 1, 12];
    let cases = include_str!("../../../benchmarks/fixtures/bed-removal-v1.txt");
    assert_eq!(cases.lines().count(), 6);
    for line in cases.lines() {
        let v: Vec<_> = line.split_whitespace().collect();
        let bed = ledger.lowered_bed(
            11,
            v[0].parse().unwrap(),
            v[1].parse().unwrap(),
            v[2].parse().unwrap(),
            v[3].parse().unwrap(),
        );
        assert_eq!(bed, v[4].parse().ok());
    }
    assert!(ledger.detach(&ids, 1.).unwrap().is_empty());
    assert!(ledger.detach(&ids, f64::NAN).is_none());
    assert!(ledger.detach(&[11, 7, 2, 12], 0.9).is_none());
    let mut batch = vec![0, 1];
    batch.extend(ledger.detach(&ids, 0.9).unwrap());
    ledger.commit(&batch).unwrap();
    assert_eq!(ledger.read(11).unwrap()[6..11], words[11..16]);
    assert!(ledger.detach(&ids, 0.9).is_none());
    assert!(ledger.detach(&[11, 12, 2, 13], 0.9).is_none());
}

#[test]
fn block_accelerates_then_stops_inside_the_step() {
    use physz_core::ledger::PackedLedger;
    let mut words = [0; 21];
    words[5..13].copy_from_slice(&[11, 7, 1, 4, 12, 1000, 1000000, 321]);
    let mut ledger = PackedLedger::new(&words).unwrap();
    let mut batch = vec![0, 1];
    batch.extend(ledger.detach(&[11, 7, 1, 12], 0.5).unwrap());
    ledger.commit(&batch).unwrap();
    let ids = [11, 12, 2];
    let cases = include_str!("../../../benchmarks/fixtures/slide-v1.txt");
    assert_eq!(cases.lines().count(), 3);
    for (i, line) in cases.lines().enumerate() {
        let values: Vec<i64> = line
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let step = ledger
            .slide(&ids, &[3., 4., values[0] as f64 / 100., 10.], 1)
            .unwrap();
        assert_eq!(step[..2], values[1..3]);
        let mut batch = vec![i as i64 + 1, i as i64 + 2];
        batch.extend_from_slice(&step[2..]);
        ledger.commit(&batch).unwrap();
        let state = ledger.read(11).unwrap();
        assert_eq!(state[6], 1000000);
        assert_eq!(state[7..10], values[3..]);
        assert_eq!(state[10], 0);
        if i == 0 {
            assert!(ledger.slide(&ids, &[0., 4., 0.25, 10.], 1).is_none());
        }
    }
}

#[test]
fn shared_slope_layout() {
    let cases = include_str!("../../../benchmarks/fixtures/slope-v1.txt");
    assert_eq!(cases.lines().count(), 6);
    for line in cases.lines() {
        let row: Vec<f64> = line
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let actual = physz_core::slope::balance(row[..10].try_into().unwrap());
        if row.len() == 10 {
            assert!(actual.is_none());
            continue;
        }
        assert_eq!(row.len(), 14);
        for (i, v) in actual.unwrap().iter().enumerate() {
            assert!((v - row[10 + i]).abs() <= if i == 3 { 1e-12 } else { 1e-9 });
        }
    }
}

#[test]
fn groundwater_boundary() {
    let cases = include_str!("../../../benchmarks/fixtures/groundwater-v1.txt");
    assert_eq!(cases.lines().count(), 7);
    for line in cases.lines() {
        let row: Vec<f64> = line
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let mut words = [0; 21];
        words[5..12].copy_from_slice(&[8, 7, 1, 4, 1, 1000, row[0] as i64]);
        let ledger = physz_core::ledger::PackedLedger::new(&words).unwrap();
        let before = ledger.read(8);
        let result = ledger.pore_pressure(&[8, row[1] as i64], &row[2..7]);
        if row[7] < 0. {
            assert!(result.is_none());
        } else {
            assert!((result.unwrap() - row[7]).abs() <= 1e-9);
        }
        assert_eq!(ledger.read(8), before);
    }
}
