//! Five consecutive coupled steps, then a fresh replay. No rendering.
use physz_core::{channel::guided_bed, hydrostatic::Heave};
use std::{num::NonZeroU32, time::Instant};

fn main() {
    let mut args = std::env::args().skip(1);
    assert_eq!(
        args.next().as_deref(),
        Some("rust-cpu"),
        "unsupported backend"
    );
    let mut arg = || args.next().unwrap().parse::<usize>().unwrap();
    let (n, columns, stride, hz) = (arg(), arg(), arg(), arg());
    let threads: NonZeroU32 = args.next().map_or(NonZeroU32::MIN, |v| v.parse().unwrap());
    assert!(args.next().is_none());
    assert!(
        (1..=1_200_000).contains(&n) && (1..=n).contains(&columns) && n.is_multiple_of(columns),
        "unsupported scene budget"
    );
    let per = n / columns;
    assert!(
        per <= 16 && stride > 0 && (60..=240).contains(&hz),
        "unsupported density, active stride or frequency"
    );
    let rate = NonZeroU32::new(hz as u32).unwrap();
    let mut samples = Vec::new();
    let mut trace = Vec::new();
    let mut volume_error = 0.0_f64;
    let mut impulse_error = 0.0_f64;
    let mut started = 0;
    for pass in 0..2 {
        let mut cells = vec![[2., 0.]; columns];
        let mut bodies: Vec<Vec<_>> = (0..columns)
            .map(|i| {
                (0..per)
                    .map(|j| {
                        let id = i * per + j;
                        let moving = id.is_multiple_of(stride);
                        if moving && pass == 0 {
                            started += 1;
                        }
                        Heave {
                            sphere: [0.5, if moving { 2.203 } else { 0.2 }, j as f64 + 0.5, 0.2],
                            mass_kg: 80. + (id as f64) * 1e-6,
                            velocity_mps: if moving { -1. } else { 0. },
                        }
                    })
                    .collect()
            })
            .collect();
        for tick in 0..5 {
            let now = Instant::now();
            let dims = [1., per as f64, 4.];
            let step = if threads.get() == 1 {
                guided_bed(&cells, &bodies, dims, 1000., 9.81, rate)
            } else {
                physz_core::channel::guided_bed_parallel(
                    &cells, &bodies, dims, 1000., 9.81, rate, threads,
                )
            }
            .unwrap();
            let elapsed = now.elapsed().as_micros();
            if pass == 0 {
                samples.push(elapsed);
            }
            let mut hash = 0xcbf29ce484222325u64;
            let mut record = |v: f64| {
                assert!(v.is_finite());
                hash = (hash ^ v.to_bits()).wrapping_mul(0x100000001b3);
            };
            let mut dp = 0.;
            let mut volume = 0.;
            assert_eq!(step.bodies.len(), columns);
            for (i, group) in step.bodies.iter().enumerate() {
                assert_eq!(group.len(), per);
                for (j, b) in group.iter().enumerate() {
                    let old = bodies[i][j];
                    assert_eq!(b.mass_kg, old.mass_kg);
                    assert_eq!(b.sphere[0], old.sphere[0]);
                    assert_eq!(b.sphere[2..], old.sphere[2..]);
                    assert!(b.sphere[1] >= b.sphere[3]);
                    if (i * per + j).is_multiple_of(stride) {
                        assert!(b.velocity_mps < 0.);
                    } else {
                        assert_eq!(b.velocity_mps, 0.);
                    }
                    dp += b.mass_kg * (b.velocity_mps - old.velocity_mps + 9.81 / hz as f64);
                    record(b.mass_kg);
                    record(b.sphere[1]);
                    record(b.velocity_mps);
                }
                volume += (step.cells[i][0] - 2.) * per as f64;
                record(step.cells[i][0]);
                record(step.cells[i][1]);
                record(step.levels_m[i]);
            }
            record(step.vertical_reaction_ns);
            record(step.bed_reaction_ns);
            step.walls_ns.into_iter().for_each(record);
            let residual = (dp + step.vertical_reaction_ns + step.bed_reaction_ns).abs();
            assert!(residual <= 1e-9 * n as f64 && volume.abs() <= 1e-10 * n as f64);
            volume_error = volume_error.max(volume.abs());
            impulse_error = impulse_error.max(residual);
            if pass == 0 {
                trace.push(hash);
            } else {
                assert_eq!(trace[tick], hash);
            }
            cells = step.cells;
            bodies = step.bodies;
        }
    }
    println!(
        "{n} {columns} {stride} {hz} {started} {volume_error:e} {impulse_error:e} {samples:?} {trace:?}"
    );
}
