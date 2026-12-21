//! Native Rust projection profile. Run one configuration per process.
use physz_core::spatial::{ContactExchange, SphereState};
use std::collections::BTreeMap;
use std::time::Instant;

fn main() {
    let mut args = std::env::args().skip(1);
    let width: u32 = args.next().unwrap().parse().unwrap();
    let lanes: usize = args.next().unwrap().parse().unwrap();
    assert!(matches!(width, 3 | 12));
    let stride: u32 = args.next().map_or(1, |s| s.parse().unwrap());
    let active = |i: u32| stride != 0 && (i / width).is_multiple_of(stride);
    let total = 12288;
    let mut bodies = BTreeMap::new();
    let mut owners = BTreeMap::new();
    for i in 0..total {
        let j = i % width;
        let x = 2. * f64::from(j);
        let y = 4. * f64::from(i / width % 64);
        let z = 4. * f64::from(i / width / 64);
        let vx = if j == 0 && active(i) {
            f64::from(width)
        } else {
            0.
        };
        bodies.insert(
            i + 1,
            SphereState {
                sphere: [x, y, z, 1.],
                mass_kg: 1.,
                velocity_mps: [vx, 0., 0.],
            },
        );
        owners.insert(i + 1, i % 4);
    }
    let limit = total - total / width;
    let mut samples = Vec::new();
    let mut worst = 0.0_f64;
    for run in 0..8 {
        let start = Instant::now();
        let output = if lanes == 0 {
            ContactExchange::solve_resident(7, &bodies, &owners, limit, 512, 1e-9)
        } else {
            ContactExchange::solve_islands(7, &bodies, &owners, limit, 512, 1e-9, lanes)
        }
        .unwrap();
        let elapsed = start.elapsed().as_micros();
        if run > 0 {
            samples.push(elapsed);
        }
        let mut seen = vec![false; total as usize];
        for inbox in output {
            assert_eq!(inbox.tick, 8);
            for (id, impulse) in inbox.impulses {
                assert_eq!(owners[&id], inbox.worker);
                assert!(!std::mem::replace(&mut seen[id as usize - 1], true));
                assert_eq!(impulse[1..], [0., 0.]);
                let target = if active(id - 1) { 1. } else { 0. };
                let error = (bodies[&id].velocity_mps[0] + impulse[0] - target).abs();
                if target == 0. {
                    assert_eq!(impulse, [0.; 3]);
                }
                assert!(error <= 1e-8);
                worst = worst.max(error);
            }
        }
        assert!(seen.into_iter().all(|v| v));
    }
    println!("{width} {lanes} {worst} {samples:?}");
}
