//! A fire hose: pressure lost in the line, speed and flow at the nozzle, the arc of
//! the stream and the first thing it hits, and how the water splits there. `rinse`
//! runs what stays down a wall, a roof or over the ground. Sources, checks and
//! limits are in RESEARCH.md under "Fire spread and hose streams" and "Hose water
//! on walls and ground".
use crate::light::wheel;

const G: f64 = 9.80665;
/// Water at 20 °C, kg/m³.
const DENSITY: f64 = 998.2;
/// Darcy friction factor of lined hose, from the loss of 2 Q² psi per 100 ft at
/// 2½ inches with Q in 100 gpm. The same handbook gives 0.0146 at 1½ inches.
const ROUGH: f64 = 0.0145;
/// A smooth bore passes 29.7 d² √p gpm where the ideal is 29.84.
const BORE: f64 = 0.995;
/// The stream gives its speed up to the air within this many seconds for a one inch
/// nozzle, in step with the bore. Fitted to 41 measured reaches of straight streams
/// (11 to 280 gpm, 75 to 125 psi, 32 degrees); a free fit gives the bore the power 1.03.
const YIELD: f64 = 2.65;
const INCH: f64 = 0.0254;
/// Water at 20 °C against air (N/m), and its kinematic viscosity (m²/s).
const TENSION: f64 = 0.0728;
const VISCOSITY: f64 = 1.004e-6;
/// Weber number of a jet and the share of it that splatters off a wall, read from
/// the plateaus of figure 5 of Bhunia and Lienhard (1994). Above the last one,
/// where every fire hose is, the share is held.
const SPLATTER: [[f64; 2]; 5] = [
    [1450., 0.02],
    [3000., 0.14],
    [5500., 0.30],
    [7300., 0.37],
    [31_000., 0.75],
];
/// Straight pieces of the arc that are tried against what stands in the way.
const STEPS: usize = 128;
/// Bore lengths after which that share no longer grows.
const RIPE: f64 = 25.;

/// Share of a jet that a wall throws back: Weber number, distance over bore.
fn splatter(weber: f64, bores: f64) -> f64 {
    let [first, .., last] = SPLATTER;
    let share = if weber <= first[0] {
        first[1] * weber / first[0]
    } else if weber >= last[0] {
        last[1]
    } else {
        let i = SPLATTER.iter().rposition(|row| row[0] <= weber).unwrap();
        let ([a, low], [b, high]) = (SPLATTER[i], SPLATTER[i + 1]);
        low + (high - low) * (weber / a).ln() / (b / a).ln()
    };
    share * (bores / RIPE).min(1.)
}

type Point = [f64; 3];
fn minus(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: Point, b: Point) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: Point, b: Point) -> Point {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
/// Where the way from `a` by `d` meets a triangle, as a share of `d`.
fn meets(a: Point, d: Point, [p, q, r]: [Point; 3]) -> Option<f64> {
    let (u, v) = (minus(q, p), minus(r, p));
    let h = cross(d, v);
    let det = dot(u, h);
    if det == 0. {
        return None;
    }
    let s = minus(a, p);
    let k = cross(s, u);
    let (b, c, t) = (dot(s, h) / det, dot(d, k) / det, dot(v, k) / det);
    (b >= 0. && c >= 0. && b + c <= 1. && (0. ..=1.).contains(&t)).then_some(t)
}

/// Pump pressure over the air (Pa), hose length and bore (m), nozzle bore (m),
/// nozzle x, y, z (m), target x, y, z (m), wind along x and z (m/s), height of the
/// ground (m), number of points (2 to 256), then the water: held in the tank and
/// its size (kg), refill (kg/s), valve (0 shut to 1 open) and seconds. Then how far
/// the nozzle may be raised above the straight line to the target (radians), and ten
/// numbers per triangle in the way: three corners, and 1 where the water flies on
/// into a room.
///
/// Output: flow (kg/s), pressure at the nozzle (Pa), speed (m/s), push on the
/// nozzle (N), 1 if the stream passes the target or something stops it on that way,
/// elevation and heading of the nozzle (radians, heading from -z towards +x),
/// seconds in the air, water thrown in this step and water left in the tank (kg).
/// Then the end of the stream: number of the triangle or -1 for the ground, its
/// normal towards the water, speed there (m/s), share thrown back, radius that the
/// rest covers before it drains (m), then the water of this step that stays on the
/// surface and that splatters (kg). Then x, y, z of points at equal time steps.
///
/// The stream goes on until it hits a triangle or the ground. A target that needs
/// the nozzle raised further than allowed is missed, as with a real hose.
pub fn jet(input: &[f64]) -> Option<Vec<f64>> {
    let (row, faces) = input.split_first_chunk::<20>()?;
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
        lift,
    ] = row;
    let (faces, tail) = faces.as_chunks::<10>();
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
        || !(0. ..=std::f64::consts::FRAC_PI_2).contains(&lift)
        || !tail.is_empty()
        || faces.iter().any(|f| f[9] != 0. && f[9] != 1.)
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
    let near = needs(best) <= speed;
    let v = if near {
        let (mut a, mut b) = (1e-9, best);
        for _ in 0..80 {
            let half = 0.5 * (a + b);
            if needs(half) > speed {
                a = half
            } else {
                b = half
            }
        }
        launch(b)
    } else {
        launch(best).map(|c| c * speed / needs(best))
    };
    let sight = d[1].atan2(d[0].hypot(d[2]));
    let wants = v[1].atan2(v[0].hypot(v[2]));
    let raised = wants - sight > lift;
    let up = if raised { sight + lift } else { wants };
    let round = v[0].atan2(-v[2]);
    let v = if raised {
        [
            speed * up.cos() * round.sin(),
            speed * up.sin(),
            -speed * up.cos() * round.cos(),
        ]
    } else {
        v
    };
    let at = |t: f64| {
        let s = share(t);
        [
            nx + wx * t + (v[0] - wx) * s,
            ny + (v[1] + G * slow) * s - G * slow * t,
            nz + wz * t + (v[2] - wz) * s,
        ]
    };
    // Down to the ground, unless something is in the way.
    let (mut a, mut b) = (0., 1.);
    while at(b)[1] > floor {
        b += 1.;
    }
    // From the top of the arc on, height only falls.
    if v[1] > 0. {
        a = slow * (1. + v[1] / (G * slow)).ln();
        b = b.max(a);
    }
    for _ in 0..80 {
        let half = 0.5 * (a + b);
        if at(half)[1] > floor {
            a = half
        } else {
            b = half
        }
    }
    let mut time = b;
    let mut end = (-1., [0., 1., 0.], false);
    let mut from = [nx, ny, nz];
    for i in 0..STEPS {
        let (t, to) = (
            b * i as f64 / STEPS as f64,
            b * (i + 1) as f64 / STEPS as f64,
        );
        let next = at(to);
        let way = minus(next, from);
        let first = faces
            .iter()
            .enumerate()
            .filter_map(|(k, f)| {
                let corner = |i: usize| [f[i], f[i + 1], f[i + 2]];
                meets(from, way, [corner(0), corner(3), corner(6)]).map(|s| (s, k))
            })
            .min_by(|a, b| a.0.total_cmp(&b.0));
        if let Some((s, k)) = first {
            let f = faces[k];
            let edge = |i: usize| [f[i] - f[0], f[i + 1] - f[1], f[i + 2] - f[2]];
            let n = cross(edge(3), edge(6));
            let long = dot(n, n).sqrt().copysign(-dot(n, way));
            time = t + s * (to - t);
            end = (k as f64, n.map(|c| c / long), f[9] == 1.);
            break;
        }
        from = next;
    }
    let left = (-time / slow).exp();
    let fast = [
        wx + (v[0] - wx) * left,
        (v[1] + G * slow) * left - G * slow,
        wz + (v[2] - wz) * left,
    ];
    let arrives = dot(fast, fast).sqrt();
    let goes = minus(at(time), [nx, ny, nz]);
    // Only the speed against the wall drives the splatter.
    let back = if end.2 {
        0.
    } else {
        let head_on = dot(fast, end.1);
        splatter(
            DENSITY * head_on * head_on * bore / TENSION,
            dot(goes, goes).sqrt() / bore,
        )
    };
    // Where the pull of the surface stops the film: Aouad et al. (2016), equation 4,
    // at a contact angle of 90 degrees. The film is thin, so weight is left out.
    let stays = flow / DENSITY * (1. - back);
    let spread = 0.276 * (DENSITY * stays.powi(3) / (VISCOSITY * TENSION)).powf(0.25);
    let mut out = vec![
        flow,
        nozzle,
        speed,
        flow * speed,
        f64::from(near && !raised),
        up,
        round,
        time,
        thrown,
        (tank + supply * dt - thrown).min(holds),
        end.0,
        end.1[0],
        end.1[1],
        end.1[2],
        arrives,
        back,
        if end.2 { 0. } else { spread },
        if end.2 { 0. } else { thrown * (1. - back) },
        thrown * back,
    ];
    for i in 0..n {
        out.extend(at(time * i as f64 / (n - 1) as f64));
    }
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// Water that a hose throws back leaves the surface at these shares of the speed it
/// came with, slowest and fastest. By eye.
const LEAVES: [f64; 2] = [0.08, 0.25];
/// How fast that spray gives its speed up to the air, s: what the law of the stream
/// gives for a jet of 4.5 mm.
const SPRAY: f64 = YIELD * 0.0045 / INCH;

/// Spray where a stream hits. Input: speed there (m/s), gravity (m/s²), the vertical
/// part of the normal of the surface, 1 for a lake and 0 for anything firm, height of the
/// hit over what lies below (m), how many drops, and points per path. Output: how much
/// the sheet over the surface sags (1/m), how far it reaches (m), how steep it rises and
/// how far it is torn into separate jets (0 to 1), then where the spray comes down:
/// distance from the surface (m) and radius (m). Then per drop its seconds in the
/// air and x, y, z of points at equal times: to the side, up, and away from the
/// surface. Off a floor, z is any way along it.
///
/// A drop with a share f of the speed flies nearly the same path, f² as large and f as
/// long.
pub fn spatter(input: &[f64]) -> Option<Vec<f64>> {
    let &[speed, gravity, up, lake, below, count, points] = input else {
        return None;
    };
    let (n, m) = (count as usize, points as usize);
    if input.iter().any(|v| !v.is_finite())
        || speed < 0.
        || gravity <= 0.
        || !(-1. ..=1.).contains(&up)
        || (lake != 0. && lake != 1.)
        || below < 0.
        || [n as f64, m as f64] != [count, points]
        || !(1..=256).contains(&n)
        || !(2..=64).contains(&m)
    {
        return None;
    }
    let floor = up > 0.5;
    // Slow water still leaves, so that a trickle has a splash of its own.
    let speed = speed.max(4.);
    let sheet = 0.2 * speed;
    let mut out = vec![
        gravity / (2. * sheet * sheet),
        0.136 * sheet * sheet / gravity,
        match () {
            _ if lake == 1. => 1.5,
            _ if up > 0.8 => 0.75,
            _ => 0.42,
        },
        match () {
            _ if up > 0.8 => 1.,
            _ if up > 0.3 => 0.5,
            _ => 0.,
        },
        0.,
        0.,
    ];
    let mut lands = Vec::with_capacity(n);
    for i in 0..n {
        let part = |step: f64| (0.5 + i as f64 * step).fract();
        let (quick, lifts) = (part(0.754_877_7), part(0.569_840_3));
        let [side, rise] = wheel(part(0.381_966));
        let way = if floor {
            [0., 0.8 + lifts, 1.]
        } else {
            [side, rise, 0.25 + 0.9 * lifts]
        };
        let leaves = speed * (LEAVES[0] + (LEAVES[1] - LEAVES[0]) * quick * quick);
        let v = way.map(|c| c * leaves / dot(way, way).sqrt());
        let share = |t: f64| SPRAY * -(-t / SPRAY).exp_m1();
        let high = |t: f64| (v[1] + gravity * SPRAY) * share(t) - gravity * SPRAY * t;
        // From the top of its path on a drop only falls.
        let mut a = if v[1] > 0. {
            SPRAY * (v[1] / (gravity * SPRAY)).ln_1p()
        } else {
            0.
        };
        let mut b = a + 0.1;
        while high(b) > -below {
            b = 2. * b + 0.1;
        }
        for _ in 0..50 {
            let half = 0.5 * (a + b);
            if high(half) > -below {
                a = half
            } else {
                b = half
            }
        }
        out.push(b);
        for k in 0..m {
            let t = b * k as f64 / (m - 1) as f64;
            out.extend([v[0] * share(t), high(t), v[2] * share(t)]);
        }
        lands.push([v[0] * share(b), v[2] * share(b)]);
    }
    let mean = |of: &dyn Fn(&[f64; 2]) -> f64| lands.iter().map(of).sum::<f64>() / n as f64;
    let away = if floor { 0. } else { mean(&|p| p[1]) };
    out[4] = away;
    // An even disc with this spread has twice the mean square for its radius.
    out[5] = (2. * mean(&|p| p[0].powi(2) + (p[1] - away).powi(2))).sqrt();
    Some(out)
}

/// Drops that let go of an edge. Input: their width (mm), height of the edge (m),
/// gravity (m/s²) and number of points. Output: seconds in the air, then the fall (m)
/// at equal times. Drag grows with the square of the speed, as in
/// [`crate::arrivals::dripped`].
pub fn drips(input: &[f64]) -> Option<Vec<f64>> {
    let &[mm, height, gravity, points] = input else {
        return None;
    };
    let m = points as usize;
    if m as f64 != points || !(2..=64).contains(&m) || height <= 0. {
        return None;
    }
    // Far down a drop falls at its last speed.
    let last = crate::arrivals::dripped(mm, 1e6, gravity)?;
    let slows = last * last / gravity;
    let time = last / gravity * (height / slows).exp().acosh();
    let fall = |t: f64| slows * (gravity * t / last).cosh().ln();
    let mut out = vec![time];
    out.extend((0..m).map(|k| fall(time * k as f64 / (m - 1) as f64)));
    out.iter().all(|v| v.is_finite()).then_some(out)
}

/// What a surface does with the water on it, for [`rinse`]: water taken up (kg/m²), the
/// time that takes (s) and the depth level ground keeps (m). Assumed, not measured.
pub fn soaks(surface: &[u8]) -> Option<[f64; 3]> {
    Some(match surface {
        b"timber" => [0.35, 2.5, 0.],
        b"brick" => [0.5, 3., 0.],
        b"trodden-soil" => [9., 6., 0.006],
        _ => return None,
    })
}

#[test]
fn spray_flies_and_comes_down() {
    let wall = spatter(&[28., G, 0., 0., 2., 48., 9.]).unwrap();
    let rows: Vec<_> = wall[6..].chunks(28).collect();
    assert_eq!(rows.len(), 48);
    for row in &rows {
        // Starts at the hit, leaves the wall and ends on the ground.
        assert!(row[1..4] == [0.; 3] && row[27] > 0. && (row[26] + 2.).abs() < 1e-9);
        assert!(row[0] > 0.3 && row[0] < 2.);
    }
    assert!(
        (0.3..2.).contains(&wall[4]) && (0.5..3.).contains(&wall[5]),
        "{:?}",
        &wall[..6]
    );
    let floor = spatter(&[28., G, 1., 0., 0., 24., 9.]).unwrap();
    assert!(floor[4] == 0. && floor[5] > 0.5);
    // More speed throws further.
    assert!(spatter(&[14., G, 1., 0., 0., 24., 9.]).unwrap()[5] < floor[5]);
    assert!(spatter(&[28., G, 1., 0., 0., 0., 9.]).is_none() && spatter(&[1.; 5]).is_none());
}
#[test]
fn drips_speed_up_to_the_speed_of_rain() {
    let out = drips(&[4., 2.62, G, 9.]).unwrap();
    assert!(out[1] == 0. && (out[9] - 2.62).abs() < 1e-9);
    // Close to free fall over the height of a porch.
    let free = (2_f64 * 2.62 / G).sqrt();
    assert!(out[0] > free && out[0] < 1.06 * free, "{} {free}", out[0]);
    let speed = crate::arrivals::dripped(4., 2.62, G).unwrap();
    let k = drips(&[4., 2.62 + 1e-6, G, 2.]).unwrap()[0] - out[0];
    assert!((1e-6 / k / speed - 1.).abs() < 1e-3);
    assert!(drips(&[4., 0., G, 9.]).is_none() && drips(&[9., 1., G, 9.]).is_none());
}

/// Water on a sheet of cells in one step. Input: columns, rows, cell width (m),
/// seconds, water a surface takes up (kg/m²) and the time that takes (s), depth that
/// stays on level ground (m), splash count, then per row its length down the slope
/// (m) and the sine of the slope, per splash the column and row it is centred on, its
/// radius (m) and its water (kg), then depth of the film (m) and water taken up (0 to
/// 1) per cell, the top row first.
///
/// Output: film and water taken up per cell, then what leaves each column at the
/// bottom (kg) and what runs off elsewhere (kg).
///
/// On a slope the film runs down at the speed of a smooth laminar film (Nusselt),
/// solved backwards in time, so any step is stable. Level ground keeps its depth and
/// passes the rest on to its neighbours.
pub fn rinse(input: &[f64]) -> Option<Vec<f64>> {
    let (&[columns, rows, wide, dt, takes, soon, keeps, count], rest) =
        input.split_first_chunk::<8>()?;
    let (nx, ny, hits) = (columns as usize, rows as usize, count as usize);
    if input.iter().any(|v| !v.is_finite())
        || [nx as f64, ny as f64, hits as f64] != [columns, rows, count]
        || !(1..=256).contains(&nx)
        || !(1..=256).contains(&ny)
        || hits > 256
        || rest.len() != 2 * ny + 4 * hits + 2 * nx * ny
        || wide <= 0.
        || dt <= 0.
        || takes < 0.
        || soon <= 0.
        || keeps < 0.
    {
        return None;
    }
    let (slopes, rest) = rest.split_at(2 * ny);
    let (splashes, cells) = rest.split_at(4 * hits);
    let slopes = slopes.as_chunks::<2>().0;
    if slopes
        .iter()
        .any(|s| s[0] <= 0. || !(0. ..=1.).contains(&s[1]))
        || splashes.chunks(4).any(|s| s[2] <= 0. || s[3] < 0.)
        || cells
            .as_chunks::<2>()
            .0
            .iter()
            .any(|c| c[0] < 0. || !(0. ..=1.).contains(&c[1]))
    {
        return None;
    }
    let mut film: Vec<f64> = cells.iter().step_by(2).map(|h| h * DENSITY).collect();
    let mut held: Vec<f64> = cells.iter().skip(1).step_by(2).copied().collect();
    let area = |j: usize| wide * slopes[j][0];
    let mut lost = 0.;
    for hit in splashes.chunks(4) {
        let row = (hit[1].max(0.) as usize).min(ny - 1);
        let s = [
            hit[0],
            hit[1],
            hit[2] / wide,
            hit[2] / slopes[row][0],
            hit[3],
        ];
        // Deepest in the middle. Water beside the sheet is lost.
        let mut parts = Vec::new();
        let mut whole = 0.;
        let (low, high) = ((s[1] - s[3]).floor() as i64, (s[1] + s[3]).ceil() as i64);
        let (left, right) = ((s[0] - s[2]).floor() as i64, (s[0] + s[2]).ceil() as i64);
        if high - low > 1024 || right - left > 1024 {
            return None;
        }
        for j in low..=high {
            for i in left..=right {
                let off = ((i as f64 + 0.5 - s[0]) / s[2]).hypot((j as f64 + 0.5 - s[1]) / s[3]);
                let part = (1. - off * off).max(0.);
                whole += part;
                if (0..nx as i64).contains(&i) && (0..ny as i64).contains(&j) {
                    parts.push((j as usize * nx + i as usize, part));
                }
            }
        }
        if whole == 0. {
            let (i, j) = (s[0].floor(), s[1].floor());
            whole = 1.;
            if (0. ..columns).contains(&i) && (0. ..rows).contains(&j) {
                parts.push((j as usize * nx + i as usize, 1.));
            }
        }
        let mut caught = 0.;
        for (k, part) in parts {
            let kg = s[4] * part / whole;
            film[k] += kg / area(k / nx);
            caught += kg;
        }
        lost += s[4] - caught;
    }
    let mut below = vec![0.; nx];
    let drunk = -(-dt / soon).exp_m1();
    for (j, &[long, sine]) in slopes.iter().enumerate() {
        for (i, below) in below.iter_mut().enumerate() {
            let k = j * nx + i;
            let water = film[k] + *below / area(j);
            let sinks = ((1. - held[k]) * takes * drunk).min(water);
            if takes > 0. {
                held[k] = (held[k] + sinks / takes).min(1.);
            }
            let water = water - sinks;
            // h + rate h³ = water, all as kg/m². The left side only grows.
            let rate = dt * G * sine / (3. * VISCOSITY * long * DENSITY * DENSITY);
            let mut h = water;
            for _ in 0..60 {
                let step = (h + rate * h * h * h - water) / (1. + 3. * rate * h * h);
                h -= step;
                if step.abs() <= 1e-14 * water {
                    break;
                }
            }
            film[k] = h.clamp(0., water);
            *below = (water - film[k]) * area(j);
        }
    }
    // Four sweeps carry a puddle four cells in one step.
    let deep = keeps * DENSITY;
    for _ in 0..4 {
        let spare: Vec<f64> = film
            .iter()
            .enumerate()
            .map(|(k, &h)| {
                if slopes[k / nx][1] == 0. {
                    (h - deep).max(0.) * 0.2
                } else {
                    0.
                }
            })
            .collect();
        for (k, &over) in spare.iter().enumerate() {
            let (i, j) = (k % nx, k / nx);
            film[k] -= 4. * over;
            for (is, to) in [
                (i > 0, k.wrapping_sub(1)),
                (i + 1 < nx, k + 1),
                (j > 0, k.wrapping_sub(nx)),
                (j + 1 < ny, k + nx),
            ] {
                if is {
                    film[to] += over * area(j) / area(to / nx);
                } else {
                    lost += over * area(j);
                }
            }
        }
    }
    let mut out: Vec<f64> = film
        .iter()
        .zip(&held)
        .flat_map(|(&f, &h)| [f / DENSITY, h])
        .collect();
    out.extend(below);
    out.push(lost.max(0.));
    out.iter().all(|v| v.is_finite()).then_some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const PSI: f64 = 6894.757;
    const FOOT: f64 = 0.3048;
    const GPM: f64 = DENSITY * 3.785_411_784e-3 / 60.;

    /// Tank, its size, refill, valve and seconds, then a nozzle free to point up.
    const WATER: [f64; 6] = [900., 1000., 5., 1., 0.1, 1.5];
    /// Numbers before the points.
    const HEAD: usize = 19;

    /// A square of 40 m across a point, as two triangles.
    fn wall(at: Point, u: Point, v: Point, open: f64) -> Vec<f64> {
        let far = |a: f64, b: f64| [0, 1, 2].map(|k| at[k] + 20. * (a * u[k] + b * v[k]));
        [
            [far(-1., -1.), far(1., -1.), far(1., 1.)],
            [far(-1., -1.), far(1., 1.), far(-1., 1.)],
        ]
        .iter()
        .flat_map(|t| t.concat().into_iter().chain([open]))
        .collect()
    }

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

    /// Measured reach of straight streams at 32 degrees in still air: psi, gpm, feet.
    /// The bore is the one that passes this flow. The nozzle is taken 1 m up.
    #[test]
    fn reaches_as_far_as_measured() {
        let mut square = 0.;
        let rows = [
            [75., 11., 50.],
            [75., 52., 107.],
            [75., 108., 127.],
            [75., 217., 165.],
            [100., 25., 64.],
            [100., 60., 115.],
            [100., 125., 155.],
            [100., 250., 175.],
            [125., 34., 97.],
            [125., 106., 145.],
            [125., 280., 195.],
        ];
        for [psi, gpm, feet] in rows {
            let speed = BORE * (2. * psi * PSI / DENSITY).sqrt();
            let area = gpm * GPM / DENSITY / speed;
            let slow = YIELD * (4. * area / std::f64::consts::PI).sqrt() / INCH;
            let up = speed * 32_f64.to_radians().sin();
            let ahead = speed * 32_f64.to_radians().cos();
            let share = |t: f64| slow * -(-t / slow).exp_m1();
            let (mut a, mut b) = (0.1, 30.);
            for _ in 0..80 {
                let t = 0.5 * (a + b);
                if 1. + (up + G * slow) * share(t) > G * slow * t {
                    a = t
                } else {
                    b = t
                }
            }
            let miss = ahead * share(a) / FOOT / feet - 1.;
            println!("{psi} psi {gpm} gpm: {miss:+.2}");
            assert!(miss.abs() < 0.3, "{psi} psi {gpm} gpm: {miss}");
            square += miss * miss;
        }
        assert!((square / rows.len() as f64).sqrt() < 0.13);
    }

    #[test]
    fn the_stream_passes_the_target() {
        for (to, wind) in [
            ([3., 4., -12.], 0.),
            ([-5., 0.5, -9.], 5.),
            ([0., 9., -8.], -3.),
        ] {
            let row = [
                7e5, 40., 0.0635, 0.019, 0., 1., 0., to[0], to[1], to[2], wind, 0., 0., 256.,
            ];
            let free = spray(row).unwrap();
            assert_eq!((free[4], free[10]), (1., -1.));
            assert!(free[free.len() - 2].abs() < 1e-9);
            // A wall through the target stops it there.
            let mut hit = [&row[..], &WATER].concat();
            hit.extend(wall(to, [1., 0., 0.], [0., 1., 0.], 0.));
            let out = jet(&hit).unwrap();
            let end = &out[out.len() - 3..];
            assert!(
                end.iter().zip(to).all(|(a, b)| (a - b).abs() < 5e-3),
                "{end:?}"
            );
            assert!(out[10] >= 0. && out[7] < free[7]);
            assert_eq!(out[11..14], [0., 0., 1.]);
            assert_eq!(out[HEAD..HEAD + 3], [0., 1., 0.]);
            // It leaves along the aim at the nozzle speed.
            let gone: f64 = (0..3)
                .map(|k| (out[HEAD + 3 + k] - out[HEAD + k]).powi(2))
                .sum();
            assert!((gone.sqrt() / (out[7] / 255. * out[2]) - 1.).abs() < 0.03);
            // The room behind an opening takes all of it.
            let at = hit.len();
            (hit[at - 1], hit[at - 11]) = (1., 1.);
            assert_eq!(jet(&hit).unwrap()[15..HEAD], [0.; 4]);
        }
        // Heading grows from -z towards +x.
        assert!(aim(7e5, 0., 0.019, [5., 1., -5.], 0.)[6] > 0.7);
    }

    /// The nearest of several things stops it, from either side.
    #[test]
    fn a_roof_shelters_what_is_below() {
        let mut row = vec![
            7e5, 40., 0.0635, 0.019, 0., 1., 0., 0., 1.5, -9., 0., 0., 0., 9.,
        ];
        row.extend(WATER);
        row.extend(wall([0., 0., -9.], [1., 0., 0.], [0., 1., 0.], 0.));
        row.extend(wall([0., 0., -5.], [0., 1., 0.], [1., 0., 0.], 0.));
        let out = jet(&row).unwrap();
        assert!(out[10] >= 2. && (out[out.len() - 1] + 5.).abs() < 1e-3);
        assert_eq!(out[13], 1.);
        // A grazing hit splatters less than a square one.
        let mut slant = row[..20].to_vec();
        slant.extend(wall([0., 1.5, -9.], [1., 0., 0.], [0., 0.02, 1.], 0.));
        let graze = jet(&slant).unwrap();
        assert!(graze[10] >= 0. && graze[15] < 0.3 && out[15] == 0.75);
        assert!(graze[16] > out[16]);
    }

    #[test]
    fn a_nozzle_that_may_not_rise_falls_short() {
        let far = |lift: f64| {
            let mut row = vec![
                7e5, 0., 0.0635, 0.013, 0., 1.2, 0., 0., 2., -45., 0., 0., 0., 33.,
            ];
            row.extend([900., 1000., 5., 1., 0.1, lift]);
            jet(&row).unwrap()
        };
        let (free, held) = (far(1.5), far(0.1));
        assert!(free[4] == 0. && held[4] == 0.);
        assert!(free[5] > held[5] && (held[5] - (0.8_f64 / 45.).atan() - 0.1).abs() < 1e-12);
        let top = |out: &[f64]| {
            out[HEAD..]
                .iter()
                .skip(1)
                .step_by(3)
                .fold(0., |a: f64, &b| a.max(b))
        };
        assert!(top(&free) > top(&held));
        // More pressure, a wider bore and a shorter line all help.
        let far = [0., 8., -20.];
        assert_eq!(aim(3e5, 0., 0.013, far, 0.)[4], 0.);
        assert_eq!(aim(9e5, 0., 0.03, far, 0.)[4], 1.);
        assert!(aim(9e5, 200., 0.03, far, 0.)[2] < aim(9e5, 0., 0.03, far, 0.)[2]);
    }

    /// Figure 5 of Bhunia and Lienhard (1994), read by eye to 0.03.
    #[test]
    fn splatter_follows_the_measurements() {
        for (weber, bores, share) in [
            (31_243., 34., 0.75),
            (7564., 60., 0.37),
            (5420., 60., 0.30),
            (5373., 18., 0.21),
            (3101., 45., 0.14),
            (1430., 30., 0.02),
        ] {
            let out = splatter(weber, bores);
            assert!((out - share).abs() < 0.031, "{weber}: {out}");
        }
        assert!(splatter(1e6, 1e4) == 0.75 && splatter(0., 1.) == 0.);
    }

    /// Columns, rows, width, seconds, take up, its time, depth kept.
    fn sheet(head: [f64; 7], slope: f64, hits: &[[f64; 4]], cells: &[f64]) -> Vec<f64> {
        let mut row = head.to_vec();
        row.push(hits.len() as f64);
        for _ in 0..head[1] as usize {
            row.extend([0.1, slope]);
        }
        row.extend(hits.concat());
        row.extend(cells);
        rinse(&row).unwrap()
    }

    #[test]
    fn water_on_a_sheet_is_kept_in_total() {
        for slope in [1., 0.2, 0.] {
            let mut cells = vec![0.; 2 * 12 * 9];
            let mut gone = 0.;
            for i in 0..200 {
                let kg = if i < 60 { 0.05 } else { 0. };
                let hits = [[4., 3., 0.25, kg], [11.5, 8.5, 0.4, kg]];
                let out = sheet([12., 9., 0.1, 0.03, 0.4, 2., 0.002], slope, &hits, &cells);
                gone += out[216..].iter().sum::<f64>();
                cells = out[..216].to_vec();
            }
            let on: f64 = cells
                .chunks(2)
                .map(|c| (c[0] * DENSITY + 0.4 * c[1]) * 0.01)
                .sum();
            assert!((on + gone - 6.).abs() < 1e-9, "{slope}: {on} {gone}");
            assert!(cells.chunks(2).any(|c| c[1] > 0.5));
        }
    }

    /// A steady feed gives the film of Nusselt, h³ = 3 ν q / (g sin), at any step.
    #[test]
    fn a_steady_film_has_its_known_depth() {
        for (dt, slope) in [(0.01, 1.), (0.2, 1.), (0.05, 0.3)] {
            let mut cells = vec![0.; 2 * 20];
            for _ in 0..(60. / dt) as usize {
                let feed = [[0.5, 0.5, 0.01, 0.02 * dt]];
                let out = sheet([1., 20., 0.1, dt, 0., 1., 0.], slope, &feed, &cells);
                cells = out[..40].to_vec();
            }
            // 0.02 kg/s over 0.1 m.
            let known = (3. * VISCOSITY * 0.2 / DENSITY / (G * slope)).cbrt();
            for c in cells.chunks(2) {
                assert!((c[0] / known - 1.).abs() < 1e-6, "{} {known}", c[0]);
            }
        }
    }

    #[test]
    fn level_ground_spreads_a_puddle() {
        let mut cells = vec![0.; 2 * 21 * 21];
        for i in 0..400 {
            let hits = [[10.5, 10.5, 0.1, if i < 100 { 0.1 } else { 0. }]];
            let out = sheet([21., 21., 0.1, 0.05, 0., 1., 0.01], 0., &hits, &cells);
            cells = out[..882].to_vec();
        }
        let wet = cells.chunks(2).filter(|c| c[0] > 0.005).count();
        // 10 kg at about 10 mm covers one square metre.
        assert!((90..=140).contains(&wet), "{wet}");
        assert!(cells.chunks(2).all(|c| c[0] < 1.05 * 0.01));
    }

    #[test]
    fn a_sheet_refuses_bad_rows() {
        let good = [1., 1., 0.1, 0.1, 1., 1., 0., 0., 0.1, 1., 0., 0.];
        assert!(rinse(&good).is_some());
        for (at, bad) in [
            (0, 0.),
            (1, 1.5),
            (2, 0.),
            (3, -1.),
            (5, 0.),
            (7, 1.),
            (8, 0.),
            (9, 2.),
            (10, -1.),
            (11, 1.1),
            (4, f64::NAN),
        ] {
            let mut row = good;
            row[at] = bad;
            assert!(rinse(&row).is_none(), "{at}");
        }
    }

    #[test]
    fn the_tank_empties_and_refills() {
        let row = [
            7e5, 40., 0.0635, 0.019, 0., 1., 0., 3., 4., -12., 0., 0., 0., 2.,
        ];
        let run = |water: [f64; 5]| jet(&[&row[..], &water, &[1.5]].concat()).unwrap();
        let open = run([900., 1000., 5., 1., 0.1]);
        assert!((open[8] - 0.1 * open[0]).abs() < 1e-12);
        assert!((open[9] - (900. + 0.5 - open[8])).abs() < 1e-9);
        assert_eq!(run([900., 1000., 5., 0., 0.1])[8..10], [0., 900.5]);
        // An empty tank passes on what the hydrant gives, a full one spills it.
        assert_eq!(run([0., 1000., 5., 1., 0.1])[8..10], [0.5, 0.]);
        assert_eq!(run([1000., 1000., 5., 0., 0.1])[9], 1000.);
        assert!(jet(&[&row[..], &[2., 1., 0., 1., 0.1, 1.5]].concat()).is_none());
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
