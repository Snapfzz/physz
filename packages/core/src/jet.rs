//! A fire hose: pressure lost in the line, speed and flow at the nozzle, and the
//! arc of the stream to a target. Sources, checks and limits are in RESEARCH.md
//! under "Fire spread and hose streams".
const G: f64 = 9.80665;
/// Water at 20 °C, kg/m³.
const DENSITY: f64 = 998.2;
/// Darcy friction factor of lined hose, from the loss of 2 Q² psi per 100 ft at
/// 2½ inches with Q in 100 gpm. The same handbook gives 0.0146 at 1½ inches.
const ROUGH: f64 = 0.0145;
/// A smooth bore passes 29.7 d² √p gpm where the ideal is 29.84.
const BORE: f64 = 0.995;
/// The stream gives its speed up to the air within this many seconds for a one inch
/// nozzle. Set by the reach of 65 ft at 50 psi and 30 degrees.
const YIELD: f64 = 1.;
const INCH: f64 = 0.0254;

/// Pump pressure over the air (Pa), hose length and bore (m), nozzle bore (m),
/// nozzle x, y, z (m), target x, y, z (m), wind along x and z (m/s), height of the
/// ground (m), number of points (2 to 256), then the water: held in the tank and
/// its size (kg), refill (kg/s), valve (0 shut to 1 open) and seconds.
///
/// Output: flow (kg/s), pressure at the nozzle (Pa), speed (m/s), push on the
/// nozzle (N), 1 if the stream reaches the target, elevation and heading of the
/// nozzle (radians, heading from -z towards +x), seconds in the air, water thrown
/// in this step and water left in the tank (kg), then x, y, z of points along the
/// stream at equal time steps. A target out of reach gets the
/// arc that comes nearest, down to the ground.
pub fn jet(input: &[f64]) -> Option<Vec<f64>> {
    let &[
        pump,
        length,
        hose,
        bore,
        nx,
        ny,
        nz,
        tx,
        ty,
        tz,
        wx,
        wz,
        floor,
        count,
        tank,
        holds,
        supply,
        valve,
        dt,
    ] = input
    else {
        return None;
    };
    let n = count as usize;
    if input.iter().any(|v| !v.is_finite())
        || pump <= 0.
        || length < 0.
        || hose <= 0.
        || !(bore > 0. && bore <= hose)
        || count != n as f64
        || !(2..=256).contains(&n)
        || ny < floor
        || ty < floor
        || !(0. ..=holds).contains(&tank)
        || supply < 0.
        || !(0. ..=1.).contains(&valve)
        || dt <= 0.
    {
        return None;
    }
    // Continuity ties the speed in the hose to the speed at the nozzle.
    let line = ROUGH * length / hose * (bore / hose).powi(4) * BORE * BORE;
    let nozzle = pump / (1. + line);
    let speed = BORE * (2. * nozzle / DENSITY).sqrt();
    let flow = DENSITY * std::f64::consts::PI / 4. * bore * bore * speed;

    let thrown = (flow * valve * dt).min(tank + supply * dt);

    let slow = YIELD * bore / INCH;
    let d = [tx - nx, ty - ny, tz - nz];
    if d == [0.; 3] {
        return None;
    }
    // Speed over the wind decays as exp(-t / slow), so the launch that passes the
    // target after a given time is known.
    let share = |t: f64| slow * -(-t / slow).exp_m1();
    let launch = |t: f64| {
        let s = share(t);
        [
            wx + (d[0] - wx * t) / s,
            (d[1] + G * slow * (t - s)) / s,
            wz + (d[2] - wz * t) / s,
        ]
    };
    let size = |v: [f64; 3]| (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    let needs = |t: f64| size(launch(t));
    // Half the slope of the squared launch speed over the flight time.
    let slope = |t: f64| {
        let (s, left) = (share(t), (-t / slow).exp());
        let v = launch(t);
        let turn = [-wx, G * slow * (1. - left), -wz];
        (0..3)
            .map(|k| {
                let still = if k == 1 { 0. } else { [wx, 0., wz][k] };
                v[k] * (turn[k] - (v[k] - still) * left) / s
            })
            .sum::<f64>()
    };
    // The launch speed falls with the flight time and then rises. Its least value
    // decides whether the target is in reach, and the flat arc lies before it.
    let (mut a, mut b) = (1e-6_f64, 60.);
    for _ in 0..80 {
        let half = 0.5 * (a + b);
        if slope(half) < 0. { a = half } else { b = half }
    }
    let best = 0.5 * (a + b);
    let hits = needs(best) <= speed;
    let (v, time) = if hits {
        let (mut a, mut b) = (1e-9, best);
        for _ in 0..80 {
            let half = 0.5 * (a + b);
            if needs(half) > speed {
                a = half
            } else {
                b = half
            }
        }
        (launch(b), b)
    } else {
        let v = launch(best).map(|c| c * speed / needs(best));
        let height = |t: f64| ny + (v[1] + G * slow) * share(t) - G * slow * t - floor;
        let (mut a, mut b) = (best, best);
        while height(b) > 0. {
            b += 1.;
        }
        if height(a) <= 0. {
            a = 0.;
        }
        for _ in 0..80 {
            let half = 0.5 * (a + b);
            if height(half) > 0. {
                a = half
            } else {
                b = half
            }
        }
        (v, b)
    };
    let mut out = vec![
        flow,
        nozzle,
        speed,
        flow * speed,
        f64::from(hits),
        v[1].atan2(v[0].hypot(v[2])),
        v[0].atan2(-v[2]),
        time,
        thrown,
        (tank + supply * dt - thrown).min(holds),
    ];
    for i in 0..n {
        let t = time * i as f64 / (n - 1) as f64;
        let s = share(t);
        out.extend([
            nx + wx * t + (v[0] - wx) * s,
            ny + (v[1] + G * slow) * s - G * slow * t,
            nz + wz * t + (v[2] - wz) * s,
        ]);
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PSI: f64 = 6894.757;
    const FOOT: f64 = 0.3048;
    const GPM: f64 = DENSITY * 3.785_411_784e-3 / 60.;

    /// Tank, its size, refill, valve and seconds.
    const WATER: [f64; 5] = [900., 1000., 5., 1., 0.1];

    fn spray(row: [f64; 14]) -> Option<Vec<f64>> {
        jet(&[&row[..], &WATER].concat())
    }
    fn aim(pump: f64, length: f64, bore: f64, to: [f64; 3], wind: f64) -> Vec<f64> {
        spray([
            pump, length, 0.0635, bore, 0., 1., 0., to[0], to[1], to[2], wind, 0., 0., 33.,
        ])
        .unwrap()
    }

    #[test]
    fn flow_and_friction_match_the_handbook() {
        // One inch at 50 psi: 29.7 √50 gpm.
        let out = aim(50. * PSI, 0., INCH, [0., 1., -10.], 0.);
        assert!((out[0] / GPM / (29.7 * 50_f64.sqrt()) - 1.).abs() < 5e-3);
        // 2 Q² psi per 100 ft of 2½ inch hose, and 3.6 times the flow at 1½ inches.
        for (hose, factor) in [(2.5, 1.), (1.5, 3.6)] {
            let row = [
                120. * PSI,
                200. * FOOT,
                hose * INCH,
                0.75 * INCH,
                0.,
                1.,
                0.,
                0.,
                1.,
                -10.,
                0.,
                0.,
                0.,
                2.,
            ];
            let out = spray(row).unwrap();
            let q = out[0] / GPM / 100. * factor;
            let lost = 120. - out[1] / PSI;
            assert!(
                (lost / (2. * 2. * q * q) - 1.).abs() < 0.03,
                "{hose}: {lost}"
            );
        }
    }

    /// The reach rule, 65 √(p / 50) ft, claims 8 percent for hand lines.
    #[test]
    fn reaches_as_far_as_the_rule() {
        for psi in [30., 50., 80., 100.] {
            let speed = BORE * (2. * psi * PSI / DENSITY).sqrt();
            let up = speed * 30_f64.to_radians().sin();
            let ahead = speed * 30_f64.to_radians().cos();
            let (mut a, mut b) = (0.1, 20.);
            for _ in 0..80 {
                let t = 0.5 * (a + b);
                let s = YIELD * -(-t / YIELD).exp_m1();
                if (up + G * YIELD) * s > G * YIELD * t {
                    a = t
                } else {
                    b = t
                }
            }
            let reach = ahead * YIELD * -(-a / YIELD).exp_m1() / FOOT;
            let rule = 65. * (psi / 50_f64).sqrt();
            println!("{psi} psi: {reach:.0} ft, rule {rule:.0} ft");
            assert!((reach / rule - 1.).abs() < 0.08, "{psi}: {reach} {rule}");
        }
    }

    #[test]
    fn the_stream_ends_on_the_target() {
        for (to, wind) in [
            ([3., 4., -12.], 0.),
            ([-5., 0.5, -9.], 5.),
            ([0., 9., -8.], -3.),
        ] {
            let out = aim(7e5, 40., 0.019, to, wind);
            assert_eq!(out[4], 1.);
            let end = &out[out.len() - 3..];
            assert!(
                end.iter().zip(to).all(|(a, b)| (a - b).abs() < 1e-9),
                "{end:?}"
            );
            assert_eq!(out[10..13], [0., 1., 0.]);
            // It leaves along the aim at the nozzle speed.
            let first = 0.9 * out[7] / 32.;
            let gone: f64 = (0..3).map(|k| (out[13 + k] - out[10 + k]).powi(2)).sum();
            assert!(gone.sqrt() > first * out[2] * 0.9);
        }
        // Heading grows from -z towards +x.
        assert!(aim(7e5, 0., 0.019, [5., 1., -5.], 0.)[6] > 0.7);
    }

    #[test]
    fn a_far_target_gets_the_nearest_arc() {
        let out = aim(3e5, 0., 0.013, [0., 20., -40.], 0.);
        assert_eq!(out[4], 0.);
        assert!(out[out.len() - 2].abs() < 1e-6 && out[out.len() - 1] < -3.);
        // More pressure, a wider bore and a shorter line all help.
        let far = [0., 8., -20.];
        assert_eq!(aim(3e5, 0., 0.013, far, 0.)[4], 0.);
        assert_eq!(aim(9e5, 0., 0.03, far, 0.)[4], 1.);
        assert!(aim(9e5, 200., 0.03, far, 0.)[2] < aim(9e5, 0., 0.03, far, 0.)[2]);
    }

    #[test]
    fn the_tank_empties_and_refills() {
        let row = [
            7e5, 40., 0.0635, 0.019, 0., 1., 0., 3., 4., -12., 0., 0., 0., 2.,
        ];
        let run = |water: [f64; 5]| jet(&[&row[..], &water].concat()).unwrap();
        let open = run(WATER);
        assert!((open[8] - 0.1 * open[0]).abs() < 1e-12);
        assert!((open[9] - (900. + 0.5 - open[8])).abs() < 1e-9);
        assert_eq!(run([900., 1000., 5., 0., 0.1])[8..10], [0., 900.5]);
        // An empty tank passes on what the hydrant gives, a full one spills it.
        assert_eq!(run([0., 1000., 5., 1., 0.1])[8..10], [0.5, 0.]);
        assert_eq!(run([1000., 1000., 5., 0., 0.1])[9], 1000.);
        assert!(jet(&[&row[..], &[2., 1., 0., 1., 0.1]].concat()).is_none());
    }

    #[test]
    fn rejects_bad_rows() {
        let good = [
            7e5, 40., 0.0635, 0.019, 0., 1., 0., 3., 4., -12., 0., 0., 0., 8.,
        ];
        assert!(spray(good).is_some() && jet(&good).is_none());
        for (at, bad) in [
            (0, 0.),
            (1, -1.),
            (3, 0.07),
            (5, -1.),
            (8, -0.1),
            (12, 1.5),
            (13, 1.),
            (13, 2.5),
            (10, f64::NAN),
        ] {
            let mut row = good;
            row[at] = bad;
            assert!(spray(row).is_none(), "{at}");
        }
        assert!(spray([7e5, 0., 0.06, 0.02, 0., 1., 0., 0., 1., 0., 0., 0., 0., 8.]).is_none());
    }
}
