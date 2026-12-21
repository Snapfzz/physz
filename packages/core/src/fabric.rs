//! Free cloth prediction before constraints. SI units throughout.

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
    let mut delta = vec![0.; width];
    let wind = [wx, wy, wz];
    for face in faces.as_chunks::<3>().0 {
        let [a, b, c] = face.map(|x| x as usize);
        if [a, b, c]
            .iter()
            .zip(face)
            .any(|(&i, &x)| i >= n || i as f64 != x)
            || a == b
            || a == c
            || b == c
        {
            return None;
        }
        if known == 0. {
            continue;
        }
        let edge = |i: usize| std::array::from_fn(|k| positions[3 * i + k] - positions[3 * a + k]);
        let [x, y, z] = edge(b);
        let [u, v, w] = edge(c);
        let normal = [y * w - z * v, z * u - x * w, x * v - y * u];
        if !normal.iter().all(|x| x.is_finite()) {
            return None;
        }
        let scale = normal.iter().fold(0_f64, |m, x| m.max(x.abs()));
        if scale == 0. {
            continue;
        }
        let mut sum = 0.;
        let mut compensation = 0.;
        for x in normal {
            let q = x / scale;
            let term = q * q - compensation;
            let next = sum + term;
            compensation = (next - sum) - term;
            sum = next;
        }
        let size = scale * sum.sqrt();
        if !size.is_finite() {
            return None;
        }
        if size < 1e-12 {
            continue;
        }
        let mut speed = 0.;
        for k in 0..3 {
            let mean = (velocity[3 * a + k] + velocity[3 * b + k] + velocity[3 * c + k]) / 3.;
            speed += normal[k] * (wind[k] - mean);
        }
        speed /= size;
        for i in [a, b, c] {
            let factor = 0.1 * speed * speed.abs() * h * inverse[i] * wet;
            for k in 0..3 {
                delta[3 * i + k] += normal[k] * factor;
            }
        }
    }
    for (i, v) in delta.iter_mut().enumerate() {
        *v = if inverse[i / 3] == 0. {
            positions[i]
        } else {
            let mut speed = velocity[i] + *v;
            if i % 3 == 1 {
                speed -= gravity * h;
            }
            positions[i] + speed * h
        };
        if !v.is_finite() {
            return None;
        }
    }
    Some(delta)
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
