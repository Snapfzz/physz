//! Exact single-tick solution for one isolated pair with constant capacities.
pub mod preset;
use physz_core::tick_seconds;
use std::num::NonZeroU32;

/// Temperatures in K, heat capacities in J/K, conductance in W/K.
/// Returns None for invalid inputs or unrepresentable intermediates.
pub fn step_pair(t: [f64; 2], c: [f64; 2], g: f64, hz: NonZeroU32) -> Option<[f64; 2]> {
    if !g.is_finite()
        || g < 0.0
        || t.iter().any(|x| !x.is_finite() || *x < 0.0)
        || c.iter().any(|x| !x.is_finite() || *x <= 0.0)
    {
        return None;
    }
    let inv = c[0].recip() + c[1].recip();
    let exponent = -g * tick_seconds(hz) * inv;
    if !exponent.is_finite() {
        return None;
    }
    let delta = (t[1] - t[0]) * -exponent.exp_m1();
    let next = [
        t[0] + delta * (c[0].recip() / inv),
        t[1] - delta * (c[1].recip() / inv),
    ];
    next.iter()
        .all(|x| x.is_finite() && *x >= 0.0)
        .then_some(next)
}

#[test]
fn isolated_pair() {
    let hz = NonZeroU32::new(60).unwrap();
    for (capacity, disconnect, expected) in [
        (100.0, false, 318.393972),
        (100.0, true, 300.0 + 50.0 * (-0.2_f64 * 119.0 / 60.0).exp()),
        (200.0, false, (850.0 + 200.0 * (-0.75_f64).exp()) / 3.0),
    ] {
        let mut t = [350.0, 250.0];
        for tick in 1..=300 {
            let g = if disconnect && tick >= 120 { 0.0 } else { 10.0 };
            t = step_pair(t, [100.0, capacity], g, hz).unwrap();
            assert!(t[0] >= t[1]);
            assert!((100.0 * (t[0] - 350.0) + capacity * (t[1] - 250.0)).abs() < 1e-6);
        }
        assert!((t[0] - expected).abs() < 0.01);
    }
    assert!(step_pair([350.0, 250.0], [0.0, 1.0], 1.0, hz).is_none());
    assert!(step_pair([350.0, 250.0], [1.0; 2], f64::NAN, hz).is_none());
}
