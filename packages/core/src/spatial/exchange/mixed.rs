use super::{Constraint, normal, project, unresolved};

#[test]
fn mixed_projection() {
    check_projection(false, false);
}

#[test]
fn mixed_oblique_projection() {
    check_projection(true, false);
}

#[test]
#[ignore = "exports rows for the native and WASM parity benchmark"]
fn export_mixed_rows() {
    check_projection(false, true);
    check_projection(true, true);
}

fn check_projection(oblique: bool, export: bool) {
    let mut counts = [0; 4];
    for seed in 1..=40_u32 {
        let mut state = seed;
        let mut draw = || {
            state = state.wrapping_mul(1664525).wrapping_add(1013904223);
            state >> 16
        };
        let mut sites = Vec::new();
        let mut masses = Vec::new();
        for x in 0..(5 + seed % 14) {
            for y in 0..3 {
                for z in 0..3 {
                    if (y, z) != (1, 1) && draw() % 5 == 0 {
                        continue;
                    }
                    let [x, y, z] = [x, y, z].map(f64::from);
                    sites.push(if oblique {
                        // Equal 13 m spacings with nonorthogonal x and z bonds.
                        [13. * x + 5. * z, 13. * y, 12. * z, 6.5]
                    } else {
                        [2. * x, 2. * y, 2. * z, 1.]
                    });
                    masses.push(1. + f64::from(draw() % 8));
                }
            }
        }
        let target: Vec<_> = sites
            .iter()
            .map(|p| [0.25, p[1] / (2. * p[3]), -0.125])
            .collect();
        let mut initial = target.clone();
        let mut bonds = Vec::new();
        for a in 0..sites.len() {
            for b in a + 1..sites.len() {
                let Some(n) = normal(sites[a], sites[b]) else {
                    continue;
                };
                // Adjacent layers separate. Within each layer undo a positive impulse.
                let impulse = if n[1] == 0. {
                    1. + f64::from(draw() % 7)
                } else {
                    0.
                };
                for (k, d) in n.iter().enumerate() {
                    initial[a][k] += impulse * d / masses[a];
                    initial[b][k] -= impulse * d / masses[b];
                }
                bonds.push(([a, b], n));
            }
        }
        if oblique {
            assert!(bonds.iter().any(|(_, n)| n[0] != 0. && n[2] != 0.));
        }
        if export {
            let mut rows = Vec::new();
            for (i, site) in sites.iter().enumerate() {
                rows.extend([(i + 1) as f64, (i % 3) as f64]);
                rows.extend(site);
                rows.push(masses[i]);
                rows.extend(initial[i]);
            }
            let input = rows.clone();
            super::ContactExchange::step_rows(&mut rows, 60, 65536).unwrap();
            for (row, expected) in rows.as_chunks::<10>().0.iter().zip(&target) {
                for k in 0..3 {
                    assert!((row[7 + k] - expected[k]).abs() < 1e-7);
                }
            }
            println!("MIXED [{input:?},{rows:?}]");
        }
        let solve = |accelerate: bool| {
            let mut v = initial.clone();
            let mut contacts: Vec<_> = bonds
                .iter()
                .map(|&([a, b], n)| Constraint {
                    rows: [a, b],
                    pair: [a as u32, b as u32],
                    slot: 0,
                    lambda: 0.,
                    normal: n,
                    inv: 1. / masses[a] + 1. / masses[b],
                })
                .collect();
            for sweep in 0..512 {
                let factor = if accelerate {
                    super::relaxation(sweep)
                } else {
                    1.
                };
                project(factor, &mut v, &masses, &mut contacts).unwrap();
                if !unresolved(&v, &contacts, 1e-9) {
                    for (row, expected) in v.iter().zip(&target) {
                        for k in 0..3 {
                            assert!((row[k] - expected[k]).abs() < 1e-7);
                        }
                    }
                    return true;
                }
            }
            false
        };
        counts[2 * usize::from(solve(false)) + usize::from(solve(true))] += 1;
    }
    eprintln!("neither, accelerated only, ordinary only, both: {counts:?}");
    assert_eq!(counts[2], 0);
    assert!(counts[1] > 0 && counts[3] > 0);
    assert_eq!(counts[0], 0);
}
