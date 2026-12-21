use physz_core::flight::step;
use std::f64::consts::FRAC_1_SQRT_2;

#[test]
fn constant_acceleration_and_world_spin_over_sixty_seconds() {
    for hz in [30, 60, 120, 240] {
        let h = FRAC_1_SQRT_2;
        let mut state = [1., 20000., -4., 3., 8., -2., h, 0., 0., h, 3., 4., 0.];
        let mut peak = [0.0_f64; 4];
        for tick in 1..=60 * hz {
            state = step(state, -9.81, hz).unwrap();
            let t = f64::from(tick) / f64::from(hz);
            let [px, py, pz, vx, vy, vz, x, y, z, w, ax, ay, az] = state;
            assert_eq!([vx, vz, ax, ay, az], [3., -2., 3., 4., 0.]);
            let position = (px - (1. + 3. * t))
                .hypot(py - (20000. + 8. * t - 4.905 * t * t))
                .hypot(pz - (-4. - 2. * t));
            // Local Y starts along world Z. Rotate it about (3,4,0)/5 by Rodrigues' formula.
            let (s, c) = (5. * t).sin_cos();
            let direction = (2. * (x * y - z * w) - 0.8 * s)
                .hypot(1. - 2. * (x * x + z * z) + 0.6 * s)
                .hypot(2. * (y * z + x * w) - c);
            let local_x = (1. - 2. * (y * y + z * z) - (0.36 + 0.64 * c))
                .hypot(2. * (x * y + z * w) - 0.48 * (1. - c))
                .hypot(2. * (x * z - y * w) + 0.8 * s);
            assert!(local_x.is_finite() && local_x < 1e-10);
            let speed = (vy - (8. - 9.81 * t)).abs();
            let norm = (x * x + y * y + z * z + w * w - 1.).abs();
            for (max, error) in peak.iter_mut().zip([position, speed, direction, norm]) {
                assert!(error.is_finite());
                *max = max.max(error);
            }
        }
        println!("hz={hz} peak={peak:?}");
        assert!(peak[0] < 1e-7 && peak[1] < 1e-8);
        assert!(peak[2] < 1e-10 && peak[3] < 1e-12);
    }
}

#[test]
fn world_profile_v1() {
    for line in include_str!("../../../benchmarks/fixtures/world-profile-v1.txt").lines() {
        let mut fields = line.split_whitespace();
        let profile = fields.next().unwrap().as_bytes();
        let valid = fields.next().unwrap() == "1";
        let gravity: f64 = fields.next().unwrap().parse().unwrap();
        assert_eq!(
            physz_core::profile_gravity(profile),
            valid.then_some(gravity)
        );
    }
}
