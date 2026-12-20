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
            || y <= r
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
    let mut out = vec![high, 0., retained, water - retained, rho * retained, 0.];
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
