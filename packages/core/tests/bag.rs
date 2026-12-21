use physz_core::bag::Bag;

#[test]
fn centered_strike_and_rejected_inputs() {
    assert!(Bag::new(35., f64::NAN, 46.).is_err());
    let mut bag = Bag::new(35., 900., 46.).unwrap();
    bag.strike(36., 1.2, 0.).unwrap();
    let state = bag.advance(1).unwrap();
    let expected = 36. * 1.2 / (35. * 1.5681) * (1. - 0.58 / 240.) / 240.;
    assert!((state[0] - expected).abs() < 1e-12);
    assert_eq!(state[1], 0.);
    assert_eq!(bag.displacement(-0.18, -1.2, 0.), Some(state[2]));
    assert_eq!(bag.displacement(0.18, -1.2, 0.), Some(0.));
    assert!(bag.displacement(f64::NAN, 0., 0.).is_none());
    assert!(bag.strike(45., 1.3, 0.1).is_err());
    assert!(bag.advance(241).is_none());
    assert_eq!(bag.advance(0), Some(state));
    for _ in 0..20 {
        let [_, twist, _, peak, x, y, _, _] = bag.advance(240).unwrap();
        assert_eq!(twist, 0.);
        assert!((x.hypot(y) - 1.2).abs() < 1e-12);
        assert!((state[2]..=0.078).contains(&peak));
    }
}
