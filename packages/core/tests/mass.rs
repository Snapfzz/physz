use physz_core::mass::properties;

fn check(shape: u32, sides: [f64; 3], density: f64, volume: f64, moments: [f64; 3]) {
    let mass = volume * density;
    let expected = [volume, mass, moments[0], moments[1], moments[2]];
    for (source, value) in [(1, mass), (2, density)] {
        let result = properties(shape, sides, source, value, true).unwrap();
        for (actual, reference) in result.into_iter().zip(expected) {
            assert!((actual / reference - 1.).abs() < 1e-12);
        }
    }
}

#[test]
fn box_integrated_over_eight_gauss_points() {
    for sides in [[0.25, 2., 3.], [3., 0.25, 2.], [2., 3., 0.25]] {
        let density = 2.5;
        let [a, b, c] = sides.map(|length| length / 2.);
        let weight = a * b * c;
        let mut moments = [0.; 3];
        let node = 1. / 3_f64.sqrt();
        for x in [-node * a, node * a] {
            for y in [-node * b, node * b] {
                for z in [-node * c, node * c] {
                    for (i, axis) in [x, y, z].into_iter().enumerate() {
                        moments[i] += density * weight * (x * x + y * y + z * z - axis * axis);
                    }
                }
            }
        }
        check(2, sides, density, 8. * weight, moments);
    }
}

#[test]
fn sphere_integrated_over_disks() {
    // Three-point Gauss integration is exact for the quartic polar moment integrand.
    let node = 0.6_f64.sqrt();
    for radius in [0.06, 0.5, 2.] {
        let density = 7800.;
        let mut volume = 0.;
        let mut inertia = 0.;
        for (u, w) in [(-node, 5.), (0., 8.), (node, 5.)] {
            let disk_r2 = radius * radius * (1. - u * u);
            let dv = std::f64::consts::PI * disk_r2 * radius * w / 9.;
            volume += dv;
            inertia += density * dv * disk_r2 / 2.;
        }
        check(1, [radius, 0., 0.], density, volume, [inertia; 3]);
    }
}
