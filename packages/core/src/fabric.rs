//! Cloth prediction, attachment limits and velocity reconstruction. SI units throughout.

/// Header: vertex count, seconds, downward gravity, dry/wet mass ratio,
/// wind present (0/1), air velocity xyz. Then inverse dry masses, positions,
/// velocities and zero-based triangle triples. Returns predicted xyz.
pub fn predict(input: &[f64]) -> Option<Vec<f64>> {
    let (&[count, h, gravity, wet, known, wx, wy, wz], rows) = input.split_first_chunk::<8>()?;
    let n = count as u32 as usize;
    if n < 3
        || n as f64 != count
        || h <= 0.
        || wet <= 0.
        || wet > 1.
        || !matches!(known, 0. | 1.)
        || !input.iter().all(|x| x.is_finite())
    {
        return None;
    }
    let (inverse, rows) = rows.split_at_checked(n)?;
    let width = n.checked_mul(3)?;
    let (positions, rows) = rows.split_at_checked(width)?;
    let (velocity, faces) = rows.split_at_checked(width)?;
    if inverse.iter().any(|x| *x < 0.) || faces.is_empty() || !faces.len().is_multiple_of(3) {
        return None;
    }
    let faces: Vec<[usize; 3]> = faces
        .as_chunks::<3>()
        .0
        .iter()
        .map(|face| {
            let [a, b, c] = face.map(|x| x as usize);
            let whole = [a, b, c].iter().zip(face).all(|(&i, &x)| i as f64 == x);
            (whole && a != b && a != c && b != c).then_some([a, b, c])
        })
        .collect::<Option<_>>()?;
    let mut next = positions.as_chunks::<3>().0.to_vec();
    advance(
        h,
        gravity,
        wet,
        (known == 1.).then_some([wx, wy, wz]),
        inverse,
        &faces,
        &mut next,
        velocity.as_chunks::<3>().0,
    )?;
    Some(next.into_flattened())
}

/// Move free vertices under wind on every face and gravity. One inverse mass and
/// one velocity per position. None if a face or a result is out of range.
#[allow(clippy::too_many_arguments)]
pub fn advance(
    h: f64,
    gravity: f64,
    wet: f64,
    wind: Option<[f64; 3]>,
    inverse: &[f64],
    faces: &[[usize; 3]],
    positions: &mut [[f64; 3]],
    velocity: &[[f64; 3]],
) -> Option<()> {
    let mut gain = vec![[0.; 3]; positions.len()];
    for &[a, b, c] in faces {
        let [from, to, last] = [*positions.get(a)?, *positions.get(b)?, *positions.get(c)?];
        let Some(wind) = wind else { continue };
        let [x, y, z]: [f64; 3] = std::array::from_fn(|k| to[k] - from[k]);
        let [u, v, w]: [f64; 3] = std::array::from_fn(|k| last[k] - from[k]);
        let normal = [y * w - z * v, z * u - x * w, x * v - y * u];
        let size = crate::spatial::span(normal);
        if size < 1e-12 {
            continue;
        }
        let mut speed = 0.;
        for k in 0..3 {
            let mean = (velocity[a][k] + velocity[b][k] + velocity[c][k]) / 3.;
            speed += normal[k] * (wind[k] - mean);
        }
        speed /= size;
        let load = 0.1 * speed * speed.abs() * h;
        for i in [a, b, c] {
            let factor = load * inverse[i] * wet;
            for k in 0..3 {
                gain[i][k] += normal[k] * factor;
            }
        }
    }
    let mut finite = true;
    for (((p, v), gain), inverse) in positions.iter_mut().zip(velocity).zip(gain).zip(inverse) {
        if *inverse == 0. {
            continue;
        }
        for k in 0..3 {
            let mut speed = v[k] + gain[k];
            if k == 1 {
                speed -= gravity * h;
            }
            p[k] += speed * h;
            finite &= p[k].is_finite();
        }
    }
    finite.then_some(())
}

#[test]
fn prediction_v1() {
    for line in include_str!("../../../benchmarks/fixtures/cloth-predict-v1.txt").lines() {
        let data: Vec<f64> = line
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let result = predict(&data[..32]);
        if data.len() == 32 {
            assert!(result.is_none());
        } else {
            assert_eq!(result.unwrap(), data[32..]);
        }
    }
}

/// Length of a vector. None if it is not finite.
pub fn norm(vector: [f64; 3]) -> Option<f64> {
    let size = crate::spatial::span(vector);
    size.is_finite().then_some(size)
}

/// Apply unilateral reach limits before local distance constraints.
/// Each vertex has one fixed anchor or -1 for an unbound component.
pub(crate) fn limit_reach(p: &mut [f64], inv: &[f64], limits: &[f64]) -> Option<()> {
    for (i, &[anchor, reach]) in limits.as_chunks::<2>().0.iter().enumerate() {
        if reach < 0. {
            return None;
        }
        if anchor == -1. {
            if reach != 0. {
                return None;
            }
            continue;
        }
        let j = anchor as usize;
        if j as f64 != anchor || *inv.get(j)? != 0. || inv[i] == 0. {
            return None;
        }
        let delta: [f64; 3] = std::array::from_fn(|k| p[3 * j + k] - p[3 * i + k]);
        let [x, y, z] = delta;
        if x * x + y * y + z * z > reach * reach {
            let r = norm(delta)?;
            let factor = (r - reach) / r;
            for k in 0..3 {
                p[3 * i + k] += delta[k] * factor;
            }
        }
    }
    Some(())
}

/// N, substep seconds, damping per second, old XYZ, constrained XYZ.
pub fn velocity(input: &[f64]) -> Option<Vec<f64>> {
    let (&[n, h, damping], data) = input.split_first_chunk::<3>()?;
    if !(1.0..=4225.).contains(&n)
        || n.fract() != 0.
        || !input.iter().all(|v| v.is_finite())
        || data.len() != 6 * n as usize
    {
        return None;
    }
    let (before, after) = data.split_at(data.len() / 2);
    let mut speeds = before.as_chunks::<3>().0.to_vec();
    settle(h, damping, &mut speeds, after.as_chunks::<3>().0)?;
    Some(speeds.into_flattened())
}

/// Replace each old position by the damped velocity that reaches the new one.
pub fn settle(h: f64, damping: f64, old: &mut [[f64; 3]], new: &[[f64; 3]]) -> Option<()> {
    if h <= 0. || damping < 0. {
        return None;
    }
    let scale = (-damping * h).exp() / h;
    let mut finite = true;
    for (a, b) in old.iter_mut().zip(new) {
        for k in 0..3 {
            a[k] = (b[k] - a[k]) * scale;
            finite &= a[k].is_finite();
        }
    }
    finite.then_some(())
}

#[test]
fn correction_v1() {
    for line in include_str!("../../../benchmarks/fixtures/cloth-correct-v1.txt").lines() {
        let data: Vec<f64> = line
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let (input, expected) = data[3..].split_at(data[1] as usize);
        assert_eq!(expected.len(), data[2] as usize);
        let result = if data[0] == 0. {
            crate::spatial::cloth_reach(input)
        } else {
            velocity(input)
        };
        if expected.is_empty() {
            assert!(result.is_none());
            continue;
        }
        let result = result.unwrap();
        assert_eq!(result.len(), expected.len());
        for (a, b) in result.iter().zip(expected) {
            assert!((a - b).abs() < 1e-12);
        }
    }
}
