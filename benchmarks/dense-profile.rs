//! Finite face-centred cubic lattice with known post-impact velocity.
use physz_core::spatial::{ContactExchange, overlaps};
use std::time::Instant;

fn main() {
    let n: i32 = std::env::args().nth(1).unwrap().parse().unwrap();
    assert!((2..=128).contains(&n));
    let drift = [0.25, -0.5, 0.125];
    let mut rows = Vec::new();
    let mut edges = 0;
    for x in 0..n {
        for y in 0..n {
            for z in 0..n {
                if (x + y + z) % 2 != 0 {
                    continue;
                }
                // Add the opposite of a compressive impulse on every bond. Cancelling
                // those impulses gives common drift with zero relative normal speed.
                let mut v = drift;
                for dx in -1..=1 {
                    for dy in -1..=1 {
                        for dz in -1..=1 {
                            if dx * dx + dy * dy + dz * dz != 2
                                || ![x + dx, y + dy, z + dz].iter().all(|q| (0..n).contains(q))
                            {
                                continue;
                            }
                            edges += 1;
                            for (s, d) in v.iter_mut().zip([dx, dy, dz]) {
                                *s += f64::from(d);
                            }
                        }
                    }
                }
                rows.push([
                    (rows.len() + 1) as f64,
                    f64::from(x % 4),
                    f64::from(x),
                    f64::from(y),
                    f64::from(z),
                    std::f64::consts::FRAC_1_SQRT_2,
                    1.,
                    v[0],
                    v[1],
                    v[2],
                ]);
            }
        }
    }
    let order = std::env::args().nth(2).unwrap_or_else(|| "sorted".into());
    match order.as_str() {
        "sorted" => (),
        "reverse" => rows.reverse(),
        "shuffle" => {
            let mut state = 613_u64;
            for i in (1..rows.len()).rev() {
                state = state.wrapping_mul(6364136223846793005).wrapping_add(1);
                rows.swap(i, (state >> 32) as usize % (i + 1));
            }
        }
        _ => panic!("expected sorted, reverse or shuffle"),
    }
    let pairs = edges / 2;
    let geometry: Vec<_> = rows.iter().flat_map(|r| r[2..6].iter().copied()).collect();
    assert_eq!(overlaps(&geometry, pairs).unwrap().len(), edges as usize);
    let original = rows.clone();
    let start = Instant::now();
    let ok = ContactExchange::step_rows(rows.as_flattened_mut(), 60, pairs).is_some();
    let elapsed = start.elapsed();
    println!(
        "{order} n={n} bodies={} pairs={pairs} elapsed={elapsed:?} accepted={ok}",
        rows.len()
    );
    if !ok {
        assert_eq!(original, rows);
        panic!("contact solve rejected");
    }
    let mut worst = 0_f64;
    let mut momentum = [0.; 3];
    for (a, b) in original.iter().zip(&rows) {
        assert_eq!(a[0], b[0]);
        for i in 0..3 {
            momentum[i] += b[7 + i] - a[7 + i];
            worst = worst.max((b[7 + i] - drift[i]).abs());
            assert!((b[2 + i] - a[2 + i] - drift[i] / 60.).abs() < 1e-8);
        }
    }
    println!("max speed error={worst:e} momentum={momentum:?}");
    assert!(worst < 1e-7 && momentum.iter().all(|v| v.abs() < 1e-9));
}
