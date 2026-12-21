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

#[test]
fn all_four_node_graphs() {
    let edges = [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)];
    for mask in 0..64 {
        let mut graph = Supports::default();
        let mut paths = [[false; 4]; 4];
        for (i, row) in paths.iter_mut().enumerate() {
            row[i] = true;
        }
        for (i, (a, b)) in edges.into_iter().enumerate() {
            let id = graph.connect(a, b, 5.).unwrap();
            if mask & (1 << i) == 0 {
                assert!(graph.apply_impulse(id, [3., 4., 0.]).unwrap().is_some());
                assert!(graph.apply_impulse(id, [3., 4., 0.]).unwrap().is_none());
            } else {
                paths[a as usize][b as usize] = true;
                paths[b as usize][a as usize] = true;
            }
        }
        for k in 0..4 {
            for a in 0..4 {
                for b in 0..4 {
                    paths[a][b] |= paths[a][k] && paths[k][b];
                }
            }
        }
        for (a, row) in paths.iter().enumerate() {
            for (b, &expected) in row.iter().enumerate() {
                assert_eq!(graph.supported(a as u32, &[b as u32]), expected);
            }
        }
    }
}

#[test]
fn chain_query() {
    let mut graph = Supports::default();
    for i in 0..10000 {
        graph.connect(i, i + 1, 1.).unwrap();
    }
    for _ in 0..5 {
        let started = std::time::Instant::now();
        assert!(graph.supported(0, &[10000]));
        println!("10000 links {} us", started.elapsed().as_micros());
    }
    graph.apply_impulse(5000, [1., 0., 0.]).unwrap();
    assert!(!graph.supported(0, &[10000]));
    graph.connect(5000, u32::MAX, 1.).unwrap();
    assert!(graph.supported(0, &[10000, u32::MAX]));
}

#[test]
fn support_bridge_v1() {
    let mut graph = Supports::default();
    graph.connect(1, 2, 5.).unwrap();
    graph.connect(1, 3, 5.).unwrap();
    graph.connect(3, 4, 6.).unwrap();
    for line in include_str!("../../../benchmarks/fixtures/supports-v1.txt").lines() {
        let mut row = line.split_whitespace();
        let id = row.next().unwrap().parse().unwrap();
        let impulse = std::array::from_fn(|_| row.next().unwrap().parse().unwrap());
        let event = graph.apply_impulse(id, impulse).unwrap();
        assert_eq!(event.map(|e| e.id), (row.next() == Some("1")).then_some(id));
        assert_eq!(graph.supported(1, &[2, 4]), row.next() == Some("1"));
    }
}
