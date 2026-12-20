use physz_core::mechanics::{LinkBroken, LinkError, Supports};

#[test]
fn one_event_per_link_and_alternate_anchor() {
    let mut net = Supports::default();
    let direct = net.connect(1, 2, 5.).unwrap();
    net.connect(3, 1, 5.).unwrap();
    let backup = net.connect(3, 4, 5.).unwrap();
    for _ in 0..2 {
        assert_eq!(net.apply_impulse(direct, [0., -4.9, 0.]), Ok(None));
    }
    assert!(net.supported(1, &[2]));
    assert_eq!(
        net.apply_impulse(direct, [3., 0., -4.]),
        Ok(Some(LinkBroken {
            id: direct,
            ends: [1, 2]
        }))
    );
    assert_eq!(net.apply_impulse(direct, [6., 0., 0.]), Ok(None));
    assert!(!net.supported(1, &[2]));
    assert!(net.supported(1, &[2, 4]));
    assert!(net.apply_impulse(backup, [-6., 0., 0.]).unwrap().is_some());
    assert!(!net.supported(1, &[2, 4]));
}

#[test]
fn invalid_inputs_leave_links_intact() {
    let mut net = Supports::default();
    for limit in [0., -1., f64::INFINITY, f64::NAN] {
        assert_eq!(net.connect(1, 2, limit), Err(LinkError::InvalidThreshold));
    }
    assert_eq!(net.connect(1, 1, 5.), Err(LinkError::SameEndpoint));
    assert_eq!(net.apply_impulse(0, [1.; 3]), Err(LinkError::UnknownLink));
    let id = net.connect(1, 2, 1.).unwrap();
    assert_eq!(
        net.apply_impulse(id, [f64::NAN; 3]),
        Err(LinkError::InvalidImpulse)
    );
    assert!(net.supported(1, &[2]));
}
