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
