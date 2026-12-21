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
