//! Uniform solids in SI units. Zero output denotes an unrequested property.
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
