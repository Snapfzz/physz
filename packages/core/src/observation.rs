//! Passive classification. Hosts establish datum compatibility and frame adjacency.

/// -1 unknown, 0 at or below, 1 above. Invalid measurements cannot imply a crossing.
pub fn elevation(surface: f64, level: f64, tolerance: f64) -> i32 {
    if !surface.is_finite() || !level.is_finite() || !tolerance.is_finite() || tolerance < 0. {
        return -1;
    }
    if surface > level + tolerance {
        1
    } else if surface <= level - tolerance {
        0
    } else {
        -1
    }
}

/// Only known opposite endpoints establish a transition.
pub fn transition(before: i32, after: i32) -> i32 {
    match (before, after) {
        (0, 1) => 1,
        (1, 0) => -1,
        _ => 0,
    }
}

#[test]
fn observation_v1() {
    for row in include_str!("../../../benchmarks/fixtures/observation-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let a = elevation(v[0], v[2], v[3]);
        let b = elevation(v[1], v[2], v[3]);
        assert_eq!([a, b, transition(a, b)].map(f64::from), v[4..]);
    }
    assert_eq!(elevation(f64::INFINITY, 0., 0.), -1);
    assert_eq!(elevation(1., 0., -1.), -1);
    assert_eq!(transition(2, 1), 0);
}
