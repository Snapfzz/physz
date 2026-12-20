//! One free-flight tick with constant vertical acceleration and world angular velocity.
use std::num::NonZeroU32;

/// Position (m), velocity (m/s), orientation (xyzw), angular velocity (rad/s).
/// Acceleration is signed along +Y. A rejected tick leaves the caller's state intact.
pub fn step(state: [f64; 13], acceleration: f64, hz: u32) -> Option<[f64; 13]> {
    let dt = crate::tick_seconds(NonZeroU32::new(hz)?);
    if !acceleration.is_finite() || state.iter().any(|v| !v.is_finite()) {
        return None;
    }
    let [_, _, _, _, _, _, x, y, z, w, ax, ay, az] = state;
    let norm = |q: [f64; 4]| q.iter().map(|v| v * v).sum::<f64>().sqrt();
    if (norm([x, y, z, w]) - 1.0).abs() > 1e-9 {
        return None;
    }
    let mut next = state;
    let dv = acceleration * dt;
    for axis in 0..3 {
        let mid = state[axis + 3] + if axis == 1 { dv * 0.5 } else { 0.0 };
        next[axis] += dt * mid;
    }
    next[4] += dv;
    let speed = ax.hypot(ay).hypot(az);
    if speed > 0.0 {
        let (s, r) = (speed * dt * 0.5).sin_cos();
        let [i, j, k] = [ax, ay, az].map(|v| v / speed * s);
        let q = [
            r * x + i * w + j * z - k * y,
            r * y + j * w + k * x - i * z,
            r * z + k * w + i * y - j * x,
            r * w - i * x - j * y - k * z,
        ];
        let n = norm(q);
        next[6..10].copy_from_slice(&q.map(|v| v / n));
    }
    next.iter().all(|v| v.is_finite()).then_some(next)
}

#[test]
fn flight_v1() {
    for row in include_str!("../../../benchmarks/fixtures/flight-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        assert_eq!(v.len(), 26);
        let result = step(v[3..16].try_into().unwrap(), v[1], v[0] as u32);
        if v[2] == 0.0 {
            assert!(result.is_none());
            continue;
        }
        let actual = result.unwrap();
        assert_eq!(actual[10..], v[13..16]);
        for (a, b) in actual.iter().zip(&v[16..]) {
            assert!((a - b).abs() < 1e-12);
        }
    }
}
