//! Open rectangular basin with a horizontal free surface and prescribed, separated spheres.
use std::f64::consts::PI;

fn cap(y: f64, r: f64, level: f64) -> f64 {
    let h = (level - y + r).clamp(0., 2. * r);
    PI * h * h * (r - h / 3.)
}

/// Input width, depth, rim, water volume, density, gravity magnitude then XYZR rows.
/// Output level, displaced, retained, spilled, retained mass, fluid reaction then
/// displaced volume and upward buoyancy per sphere, in SI units.
pub fn solve(input: &[f64]) -> Option<Vec<f64>> {
    equilibrium(input, false)
}

pub(crate) fn equilibrium(input: &[f64], bed: bool) -> Option<Vec<f64>> {
    let &[width, depth, rim, water, rho, g, ref data @ ..] = input else {
        return None;
    };
    let area = width * depth;
    if input.iter().any(|x| !x.is_finite())
        || [width, depth, rim, rho, g, area, area * rim]
            .iter()
            .any(|&x| x <= 0. || !x.is_finite())
        || water < 0.
    {
        return None;
    }
    let (spheres, tail) = data.as_chunks::<4>();
    if !tail.is_empty() {
        return None;
    }
    for &[x, y, z, r] in spheres {
        if r <= 0.
            || x <= r
            || z <= r
            || y < r
            || (!bed && y == r)
            || x + r >= width
            || z + r >= depth
            || y - r >= y
            || cap(y, r, y) <= 0.
        {
            return None;
        }
    }
    crate::spatial::overlaps(data, 0)?;
    let capacity = |level: f64| {
        area * level
            - spheres
                .iter()
                .map(|&[_, y, _, r]| cap(y, r, level))
                .sum::<f64>()
    };
    let max = capacity(rim);
    if !max.is_finite() || max <= 0. {
        return None;
    }
    let retained = water.min(max);
    let mut low = 0.;
    let mut high = rim;
    if retained == 0. {
        high = 0.;
    } else if retained < max {
        for _ in 0..96 {
            let mid = low + (high - low) / 2.;
            if mid == low || mid == high {
                break;
            }
            if capacity(mid) < retained {
                low = mid;
            } else {
                high = mid;
            }
        }
    }
    let mut out = Vec::with_capacity(6 + 2 * spheres.len());
    out.extend([high, 0., retained, water - retained, rho * retained, 0.]);
    for &[_, y, _, r] in spheres {
        let v = cap(y, r, high);
        let f = rho * v * g;
        out[1] += v;
        out[5] -= f;
        out.extend([v, f]);
    }
    let residual = area * high - out[1] - retained;
    if !residual.is_finite()
        || residual.abs() > 1e-12 * retained
        || !out.iter().all(|x| x.is_finite())
    {
        return None;
    }
    Some(out)
}

#[test]
fn hydrostatic_v1() {
    for line in include_str!("../../../benchmarks/fixtures/hydrostatic-v1.txt").lines() {
        let row: Vec<f64> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let (input, expected) = row[1..].split_at(row[0] as usize);
        let result = solve(input);
        if expected.is_empty() {
            assert!(result.is_none());
            continue;
        }
        let v = result.unwrap();
        assert_eq!(v.len(), expected.len());
        for (i, (a, b)) in v.iter().zip(expected).enumerate() {
            let tol = if i == 4 {
                1e-8
            } else if i >= 5 && i % 2 == 1 {
                1e-7
            } else {
                1e-10
            };
            assert!((a - b).abs() < tol, "{a} {b}");
        }
        assert!((v[2] + v[3] - input[3]).abs() < 1e-10);
        assert!((v[5] + v.iter().skip(7).step_by(2).sum::<f64>()).abs() < 1e-7);
    }
    assert!(solve(&[1., 1., 1., 1., f64::NAN, 1.]).is_none());
}

/// One vertical degree of freedom. Position and radius in metres.
#[derive(Clone, Copy, Debug)]
pub struct Heave {
    pub sphere: [f64; 4],
    pub mass_kg: f64,
    pub velocity_mps: f64,
}

pub struct HeaveStep {
    pub bodies: Vec<Heave>,
    pub level_m: f64,
    pub water_kg: f64,
    pub buoyancy_ns: Vec<f64>,
    pub water_reaction_ns: f64,
}

/// Experimental hydrostatic restoring force only. Basin header as in solve().
/// No spill, contact response, added mass, waves or damping.
pub fn heave(basin: [f64; 6], bodies: &[Heave], hz: u32) -> Option<HeaveStep> {
    Some(vertical(basin, bodies, hz, false)?.0)
}

pub(crate) fn vertical(
    basin: [f64; 6],
    bodies: &[Heave],
    hz: u32,
    bed: bool,
) -> Option<(HeaveStep, f64)> {
    let dt = crate::tick_seconds(std::num::NonZeroU32::new(hz)?);
    let mut input = Vec::with_capacity(6 + 4 * bodies.len());
    input.extend(basin);
    for b in bodies {
        if !b.mass_kg.is_normal() || b.mass_kg <= 0. || !b.velocity_mps.is_finite() {
            return None;
        }
        input.extend(b.sphere);
    }
    let start = equilibrium(&input, bed)?;
    if start[3] != 0. {
        return None;
    }
    let mut next = bodies.to_vec();
    let mut paths = Vec::with_capacity(8 * bodies.len());
    let mut free_flight = true;
    let mut peak_displaced = 0.;
    for (i, b) in next.iter_mut().enumerate() {
        let [x, y, z, r] = b.sphere;
        let v = b.velocity_mps;
        let a = start[7 + 2 * i] / b.mass_kg - basin[5];
        paths.extend([x, y, z, r, 0., v, 0., a]);
        let mut lowest = y;
        if a > 0. && v < 0. {
            let t = -v / a;
            if t < dt {
                lowest = y + 0.5 * v * t;
            }
        }
        b.sphere[1] += (v + 0.5 * a * dt) * dt;
        lowest = lowest.min(b.sphere[1]);
        if lowest <= r {
            if !bed || (lowest < r && b.sphere[1] > r) {
                return None;
            }
            b.sphere[1] = b.sphere[1].max(r);
            free_flight = false;
            lowest = r;
        }
        // Conservative even when bodies reach their lowest points at different times.
        peak_displaced += cap(lowest, r, basin[2]);
        input[7 + 4 * i] = b.sphere[1];
    }
    if basin[3] > basin[0] * basin[1] * basin[2] - peak_displaced {
        return None;
    }
    crate::spatial::vertical_clear(&paths, hz, free_flight)?;
    let end = equilibrium(&input, bed)?;
    if end[3] != 0. {
        return None;
    }
    let mut bed_ns = 0.;
    let mut buoyancy_ns = Vec::with_capacity(next.len());
    for (i, b) in next.iter_mut().enumerate() {
        let k = 7 + 2 * i;
        let impulse = (0.5 * start[k] + 0.5 * end[k]) * dt;
        b.velocity_mps += impulse / b.mass_kg - basin[5] * dt;
        if !b.velocity_mps.is_finite() {
            return None;
        }
        if bed && b.sphere[1] == b.sphere[3] {
            if b.velocity_mps > 0. && bodies[i].velocity_mps < 0. {
                return None;
            }
            if b.velocity_mps < 0. {
                bed_ns += b.mass_kg * b.velocity_mps;
                b.velocity_mps = 0.;
            }
        }
        buoyancy_ns.push(impulse);
    }
    let water_reaction_ns = -buoyancy_ns.iter().sum::<f64>();
    (water_reaction_ns.is_finite() && bed_ns.is_finite()).then_some((
        HeaveStep {
            bodies: next,
            level_m: end[0],
            water_kg: end[4],
            buoyancy_ns,
            water_reaction_ns,
        },
        bed_ns,
    ))
}

#[test]
fn vertical_balance() {
    let basin = [10., 10., 10., 500., 1000., 10.];
    let mass = 1000. * PI / 6.;
    let body = Heave {
        sphere: [2., 2., 2., 0.5],
        mass_kg: mass,
        velocity_mps: 0.,
    };
    let mut heavy = body;
    heavy.mass_kg *= 2.;
    heavy.sphere[0] = 7.;
    let step = heave(basin, &[body, heavy], 10).unwrap();
    assert!((step.water_kg - 500000.).abs() < 1e-8);
    assert!((step.bodies[0].sphere[1] - 2.).abs() < 1e-10);
    assert!(step.bodies[0].velocity_mps.abs() < 1e-10);
    assert!((step.bodies[1].sphere[1] - 1.975).abs() < 1e-10);
    assert!((step.bodies[1].velocity_mps + 0.5).abs() < 1e-10);
    let dp = step
        .bodies
        .iter()
        .map(|b| b.velocity_mps * b.mass_kg)
        .sum::<f64>();
    assert!((dp + step.water_reaction_ns + 3. * mass).abs() < 1e-8);
    let mut dry = basin;
    dry[3] = 0.;
    let fall = heave(dry, &[body], 10).unwrap();
    assert!((fall.bodies[0].sphere[1] - 1.95).abs() < 1e-10);
    assert_eq!(fall.bodies[0].velocity_mps, -1.);
    assert!(heave(dry, &[body], 1).is_none());
    let mut full = basin;
    full[3] = 1000.;
    assert!(heave(full, &[body], 10).is_none());
    heavy.sphere[1] = 5.1;
    let position = |hz| {
        let mut b = heavy;
        for _ in 0..hz / 2 {
            b = heave(basin, &[b], hz).unwrap().bodies[0];
        }
        b.sphere[1]
    };
    let reference = position(960);
    let errors = [30, 60, 120].map(|hz| (position(hz) - reference).abs());
    eprintln!("heave refinement errors (m): {errors:?}");
    assert!(errors[0] > errors[1] && errors[1] > errors[2]);
}

#[test]
fn reject_transient_overflow_and_crossing() {
    let basin = [10., 10., 2., 199.7, 1000., 10.];
    let mut b = Heave {
        sphere: [2., 2., 2., 0.5],
        mass_kg: 100.,
        velocity_mps: -2.,
    };
    // At the rim half immersion fits. A deeper interior minimum would spill.
    assert!(heave(basin, &[b], 4).is_none());
    assert!(heave(basin, &[b], 60).is_some());
    b.sphere[1] = 4.;
    b.velocity_mps = -12.;
    let mut other = b;
    other.sphere[1] = 2.;
    other.velocity_mps = 12.;
    let dry = [10., 10., 2., 0., 1000., 10.];
    assert!(heave(dry, &[b], 5).is_some());
    assert!(heave(dry, &[other], 5).is_some());
    assert!(heave(dry, &[b, other], 5).is_none());
    let mut upper = b;
    upper.sphere[1] = 6.;
    for speed in [-12., -10.] {
        upper.velocity_mps = speed;
        let pair = heave(dry, &[upper, b], 5).unwrap();
        for (actual, body) in pair.bodies.iter().zip([upper, b]) {
            let single = heave(dry, &[body], 5).unwrap();
            assert_eq!(actual.sphere, single.bodies[0].sphere);
            assert_eq!(actual.velocity_mps, single.bodies[0].velocity_mps);
        }
    }
    other.sphere[0] = 3.;
    assert!(heave(dry, &[b, other], 5).is_none());
    other.sphere[0] = 3.25;
    let mut high = b;
    high.sphere[1] = 12.;
    high.velocity_mps = 0.;
    let bodies = [b, other, high];
    for group in [&bodies[..2], &bodies[..]] {
        let clear = heave(dry, group, 5).unwrap();
        for (i, &body) in group.iter().enumerate() {
            let single = heave(dry, &[body], 5).unwrap();
            assert_eq!(clear.bodies[i].sphere, single.bodies[0].sphere);
            assert_eq!(clear.bodies[i].velocity_mps, single.bodies[0].velocity_mps);
        }
    }
}
