use physz_core::projectile::{Projectile, Surface};

fn launch(hz: u32, restitution: f64, friction: f64) -> Projectile {
    let surface = Surface {
        gravity: 8.,
        restitution,
        friction,
        rolling: 0.125,
    };
    Projectile::launch(hz.try_into().unwrap(), surface, 2., 0.5, 1., [1., 0.], 14.).unwrap()
}

fn close(value: f64, expected: f64) {
    assert!((value - expected).abs() < 1e-9, "{value} vs {expected}");
}

#[test]
fn first_contact_slide_roll_and_stop() {
    for hz in [29, 60, 119, 240] {
        let mut shot = launch(hz, 0., 0.25);
        for tick in 1..=7 * hz {
            shot.step();
            let t = f64::from(tick) / f64::from(hz);
            if t > 0.5 && t < 1. {
                let u = t - 0.5;
                close(shot.vx, 6. - 2. * u);
                close(shot.spin, 5. + 10. * u);
                close(shot.x, 3.5 + (6. - u) * u);
                close(shot.rotation, (5. + 5. * u) * u);
            } else if t >= 1. {
                let u = (t - 1.).min(5.);
                close(shot.vx, 5. - u);
                close(shot.spin * 0.5, shot.vx);
                close(shot.x, 6.25 + (5. - 0.5 * u) * u);
                close(shot.rotation, 3.75 + (10. - u) * u);
            }
            if t > 0.5 {
                close(shot.first_contact.unwrap(), 3.5);
                close(shot.clearance, 0.);
                assert_eq!(shot.impacts, 1);
            }
        }
        assert!(shot.resting());
        close(shot.x, 18.75);
    }
}

#[test]
fn rebound_preserves_rolling_speed_in_flight() {
    for hz in [29, 60, 119, 240] {
        let mut shot = launch(hz, 0.5, 0.5);
        for tick in 1..hz {
            shot.step();
            let u = f64::from(tick) / f64::from(hz) - 0.5;
            if u > 0. {
                assert_eq!(shot.impacts, 1);
                close(shot.first_contact.unwrap(), 3.5);
                close(shot.x, 3.5 + 5. * u);
                close(shot.clearance, (2. - 4. * u) * u);
                close(shot.vy, 2. - 8. * u);
                close(shot.vx, 5.);
                close(shot.spin, 10.);
                close(shot.rotation, 10. * u);
            }
        }
    }
}

#[test]
fn material_profiles() {
    let rows = include_str!("../../../benchmarks/fixtures/material-v1.txt");
    assert_eq!(rows.lines().count(), 13);
    for line in rows.lines() {
        let mut row = line.split_whitespace();
        let kind = row.next().unwrap();
        let values: Vec<f64> = row.map(|v| v.parse().unwrap()).collect();
        let valid = match kind {
            "1" => physz_core::projectile::valid_sand(values[0], values[1], values[2], values[3]),
            "2" => physz_core::bag::valid_padding(values[0], values[1]),
            _ => panic!("Unknown profile"),
        };
        assert_eq!(valid, values[4] == 1.);
    }
}
