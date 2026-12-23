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

/// Wrinkles smaller than the mesh of a cloth. Input: vertex count, then rest XYZ
/// (m), texture coordinates and current XYZ (m) per vertex, then vertex triples.
/// Output per vertex: steepest slope of the wrinkles times the cosine and the sine
/// of twice their angle, 0 to 1. The angle points across the crests, from u to v.
///
/// A thin sheet buckles instead of taking compression, so the length that the mesh
/// lost across the crests lies in sine waves (tension field). Their slope follows
/// from that length alone. The wavelength does not: it needs bending stiffness and
/// tension, so the caller chooses it. Compression alike in all directions has no
/// crests and gives zero. Give and slip of the threads are left out, which makes
/// the wrinkles of a sheared weave too steep.
pub fn wrinkles(input: &[f64]) -> Option<Vec<f64>> {
    let (&count, rows) = input.split_first()?;
    let n = count as u32 as usize;
    let (rows, faces) = rows.split_at_checked(n.checked_mul(8)?)?;
    let (rows, (faces, tail)) = (rows.as_chunks::<8>().0, faces.as_chunks::<3>());
    if n as f64 != count
        || faces.is_empty()
        || !tail.is_empty()
        || !input.iter().all(|x| x.is_finite())
    {
        return None;
    }
    let mut sum = vec![[0.; 3]; n];
    for face in faces {
        let ids = face.map(|x| x as usize);
        if ids.iter().zip(face).any(|(&i, &x)| i as f64 != x || i >= n) {
            return None;
        }
        let [a, b, c] = ids.map(|i| rows[i]);
        let edge = |to: [f64; 8]| -> [f64; 8] { std::array::from_fn(|k| to[k] - a[k]) };
        let (i, j) = (edge(b), edge(c));
        let dot = |a: &[f64], b: &[f64]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
        // First axis along one side at rest, the second one square to it.
        let long = dot(&i, &i).sqrt();
        let skew = dot(&i, &j) / long;
        let tall = (dot(&j, &j) - skew * skew).sqrt();
        if !(long > 0. && tall > 0.) {
            return None;
        }
        // Metric of the current shape in those axes. Its smaller root is the
        // square of the smallest stretch.
        let (side, turn) = (&i[5..], &j[5..]);
        let k = std::array::from_fn::<f64, 3, _>(|k| side[k] / long);
        let l = std::array::from_fn::<f64, 3, _>(|m| (turn[m] - skew * k[m]) / tall);
        let (half, shear) = ((dot(&k, &k) - dot(&l, &l)) / 2., dot(&k, &l));
        let spread = half.hypot(shear);
        let least = ((dot(&k, &k) + dot(&l, &l)) / 2. - spread).max(0.).sqrt();
        let area = long * tall / 2.;
        let mut pull = [0.; 2];
        // The slope goes with the root of the loss, which would show rounding.
        if least < 1. - 1e-12 && spread > 0. {
            // Crests run along the largest stretch.
            let (sin, cos) = (shear.atan2(half) / 2.).sin_cos();
            let [u, v] = [3, 4].map(|t| {
                let first = i[t] / long;
                cos * first + sin * (j[t] - skew * first) / tall
            });
            let size = u * u + v * v;
            if size > 0. {
                let steep = steepness(1. / least - 1.);
                pull = [steep * (v * v - u * u) / size, -2. * steep * u * v / size];
            }
        }
        for i in ids {
            for (total, x) in sum[i].iter_mut().zip([pull[0], pull[1], 1.]) {
                *total += area * x;
            }
        }
    }
    let out = sum.into_iter().flat_map(|[x, y, area]| {
        let area = if area > 0. { area } else { 1. };
        [x / area, y / area]
    });
    Some(out.collect())
}

/// Steepest slope of a sine wave whose arc is longer than its base by a share.
/// Series of the arc length, within 0.3% up to a slope of 1, where it stops.
fn steepness(excess: f64) -> f64 {
    (excess * (4. + 3. * excess)).sqrt().min(1.)
}

#[test]
fn wrinkles_hold_the_lost_length() {
    // The arc of the drawn wave has the length that the mesh lost.
    for slope in [0.05, 0.2, 0.5, 0.8, 0.99_f64] {
        let steps = 4096;
        let arc: f64 = (0..steps)
            .map(|i| (f64::from(i) / f64::from(steps) * std::f64::consts::TAU).cos())
            .map(|c| (1. + slope * slope * c * c).sqrt())
            .sum::<f64>()
            / f64::from(steps);
        assert!((steepness(arc - 1.) / slope - 1.).abs() < 3e-3, "{slope}");
    }
    assert_eq!(steepness(f64::INFINITY), 1.);
    // One square, stretched along its axes, sheared, then turned in space.
    let run = |rest: f64, map: &dyn Fn(f64, f64) -> [f64; 3]| {
        let mut row = vec![4.];
        for [u, v] in [[0., 0.], [1., 0.], [0., 1.], [1., 1.]] {
            row.extend([u * rest, 0., v * rest, u, v]);
            row.extend(map(u * rest, v * rest));
        }
        row.extend([0., 1., 2., 3., 2., 1.]);
        wrinkles(&row).unwrap()
    };
    let near = |out: Vec<f64>, want: [f64; 2]| {
        for pair in out.as_chunks::<2>().0 {
            for k in 0..2 {
                assert!((pair[k] - want[k]).abs() < 1e-9, "{pair:?} {want:?}");
            }
        }
    };
    let slope = steepness(1. / 0.9 - 1.);
    near(run(1., &|u, v| [u, v, 0.]), [0.; 2]);
    near(run(1., &|u, v| [1.1 * u, v, 0.]), [0.; 2]);
    // Waves travel along the side that shrank, whatever the size of the cell.
    near(run(1., &|u, v| [0.9 * u, v, 0.]), [slope, 0.]);
    near(run(0.04, &|u, v| [0.9 * u, v, 7.]), [slope, 0.]);
    near(run(1., &|u, v| [0., 1.1 * u, 0.9 * v]), [-slope, 0.]);
    // Threads that keep their length and lean toward each other squeeze the cloth
    // along one diagonal by the sine of half the angle.
    let lean = 0.1_f64;
    let squeezed = (1. - lean.sin()).sqrt();
    let sheared = steepness(1. / squeezed - 1.);
    near(
        run(1., &|u, v| [u + v * lean.sin(), 0., v * lean.cos()]),
        [0., -sheared],
    );
    near(
        run(1., &|u, v| [u - v * lean.sin(), 0., v * lean.cos()]),
        [0., sheared],
    );
    // Compression alike in every direction has no crests.
    near(run(1., &|u, v| [0.5 * u, 0.5 * v, 0.]), [0.; 2]);
    let flat = [3., 0., 0., 0., 0., 0., 0., 0., 0.];
    assert!(wrinkles(&flat).is_none());
    let mut row = vec![3.];
    for [u, v] in [[0., 0.], [1., 0.], [0., 1.]] {
        row.extend([u, v, 0., u, v, u, v, 0.]);
    }
    for faces in [
        &[][..],
        &[0., 1.],
        &[0., 1., 3.],
        &[0., 1., 1.],
        &[0., 1., 0.5],
    ] {
        let mut row = row.clone();
        row.extend(faces);
        assert!(wrinkles(&row).is_none(), "{faces:?}");
    }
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
