//! Uniform solids and triangular sheets in SI units. Zero output denotes an unrequested property.
use std::f64::consts::PI;

fn positive(x: f64, field: &'static str) -> Result<f64, &'static str> {
    if x.is_finite() && x > 0.0 {
        Ok(x)
    } else {
        Err(field)
    }
}

/// Shape 1 takes a radius and two zeros. Shape 2 takes full side lengths.
/// Source 0 requests volume only, 1 supplies mass, 2 supplies density.
/// Returns volume, mass and three centroidal principal moments.
pub fn properties(
    shape: u32,
    sides: [f64; 3],
    source: u32,
    value: f64,
    spin: bool,
) -> Result<[f64; 5], &'static str> {
    let [x, y, z] = sides;
    let volume = match shape {
        1 if y == 0.0 && z == 0.0 => 4.0 * PI * positive(x, "shape.radiusM")?.powi(3) / 3.0,
        2 => {
            for side in sides {
                positive(side, "shape.extentsM")?;
            }
            x * y * z
        }
        _ => return Err("shape"),
    };
    positive(volume, "volumeM3")?;
    let mass = match source {
        0 if value == 0.0 && !spin => return Ok([volume, 0.0, 0.0, 0.0, 0.0]),
        1 => value,
        2 => positive(value, "densityKgM3")? * volume,
        _ => return Err("massKg"),
    };
    positive(mass, "massKg")?;
    let mut out = [volume, mass, 0.0, 0.0, 0.0];
    if spin {
        let moments = if shape == 1 {
            [0.4 * mass * (x * x); 3]
        } else {
            [y * y + z * z, x * x + z * z, x * x + y * y].map(|sum| mass * sum / 12.0)
        };
        for (slot, moment) in out[2..].iter_mut().zip(moments) {
            *slot = positive(moment, "inertiaKgM2")?;
        }
    }
    Ok(out)
}

#[test]
fn entity_v1() {
    for row in include_str!("../../../benchmarks/fixtures/mass-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|s| s.parse().unwrap()).collect();
        let result = properties(v[0] as u32, [v[1], v[2], v[3]], v[4] as u32, v[5], true);
        if v[6] == 0.0 {
            assert!(result.is_err());
        } else {
            for (a, b) in result.unwrap().iter().zip(&v[6..]) {
                assert!((a - b).abs() < 1e-12);
            }
        }
    }
    assert_eq!(
        properties(2, [1.0; 3], 0, 0.0, false),
        Ok([1.0, 0.0, 0.0, 0.0, 0.0])
    );
    assert!(properties(2, [1.0; 3], 0, 0.0, true).is_err());
}

/// Areal density, vertex count, XYZ positions and oriented index triples.
/// Returns total kg, kg per vertex and canonical face indices.
pub fn cloth_mass(input: &[f64]) -> Option<Vec<f64>> {
    let [density, count, data @ ..] = input else {
        return None;
    };
    if !(3.0..=4225.).contains(count)
        || count.fract() != 0.
        || *density <= 0.
        || !density.is_finite()
    {
        return None;
    }
    let n = *count as usize;
    let (coords, ids) = data.split_at_checked(3 * n)?;
    if ids.len() > 8192 * 3 || !coords.iter().all(|x| x.is_finite()) {
        return None;
    }
    let mut words = Vec::with_capacity(ids.len() + 1);
    words.push(n as u32);
    for &id in ids {
        if id != f64::from(id as u32) {
            return None;
        }
        words.push(id as u32);
    }
    let faces = crate::spatial::cloth_faces(&words)?;
    let points = coords.as_chunks::<3>().0;
    let mut result = vec![0.; n + 1];
    for &[a, b, c] in faces.as_chunks::<3>().0 {
        let edge = |i: u32| std::array::from_fn(|k| points[i as usize][k] - points[a as usize][k]);
        let [x, y, z] = edge(b);
        let [u, v, w] = edge(c);
        let area = (y * w - z * v).hypot(z * u - x * w).hypot(x * v - y * u) * 0.5;
        if area <= 1e-12 || !area.is_finite() {
            return None;
        }
        for i in [a, b, c] {
            result[1 + i as usize] += density * area / 3.;
        }
    }
    if result[1..]
        .iter()
        .any(|m| *m <= 0. || !m.recip().is_finite())
    {
        return None;
    }
    result[0] = result[1..].iter().sum();
    if !result[0].is_finite() {
        return None;
    }
    result.extend(faces.into_iter().map(f64::from));
    Some(result)
}

#[test]
fn cloth_mass_v1() {
    for line in include_str!("../../../benchmarks/fixtures/cloth-mass-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|s| s.parse().unwrap())
            .collect();
        let (input, expected) = v[2..].split_at(v[0] as usize);
        assert_eq!(expected.len(), v[1] as usize);
        assert_eq!(
            cloth_mass(input).as_deref(),
            (!expected.is_empty()).then_some(expected)
        );
    }
    assert!(cloth_mass(&[1., 3.]).is_none());
    assert!(cloth_mass(&[f64::NAN; 14]).is_none());
}
