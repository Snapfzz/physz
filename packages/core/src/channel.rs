//! Experimental, fully wet, one-dimensional closed rectangular channel.
use std::num::NonZeroU32;

/// Depth (m), discharge per unit width (m²/s).
pub type Cell = [f64; 2];

pub struct Step {
    pub cells: Vec<Cell>,
    /// Signed impulses applied by the two walls to the water, N·s.
    pub walls_ns: [f64; 2],
}

fn flux([h, q]: Cell, [k, p]: Cell, g: f64) -> Cell {
    let speed = |d: f64, f: f64| (f / d).abs() + (g * d).sqrt();
    let s = speed(h, q).max(speed(k, p));
    let pressure = |d: f64, f: f64| f * (f / d) + 0.5 * g * d * d;
    [
        0.5 * (q + p - s * (k - h)),
        0.5 * (pressure(h, q) + pressure(k, p) - s * (p - q)),
    ]
}

/// Apply one signed horizontal impulse per cell, then advance one fixed tick.
/// Reject Courant numbers above 0.5 after forcing, before publication.
pub fn advance(
    cells: &[Cell],
    impulses_ns: &[f64],
    dx_m: f64,
    width_m: f64,
    density_kg_m3: f64,
    gravity_mps2: f64,
    hz: NonZeroU32,
) -> Option<Step> {
    let g = gravity_mps2;
    let dt = crate::tick_seconds(hz);
    let ratio = dt / dx_m;
    let scale = width_m * density_kg_m3;
    let weight = scale * dx_m;
    if cells.is_empty()
        || cells.len() != impulses_ns.len()
        || [dx_m, width_m, density_kg_m3, g, ratio, scale, weight]
            .iter()
            .any(|x| !x.is_normal() || *x <= 0.)
    {
        return None;
    }
    let mut next = cells.to_vec();
    for ([h, q], impulse) in next.iter_mut().zip(impulses_ns) {
        *q += impulse / weight;
        let speed = (*q / *h).abs() + (g * *h).sqrt();
        if *h <= 0. || !speed.is_finite() || speed * ratio > 0.5 {
            return None;
        }
    }
    let mirror = |[h, q]: Cell| [h, -q];
    let mut left = flux(mirror(next[0]), next[0], g);
    let first = left[1];
    for i in 0..next.len() {
        let cell = next[i];
        let neighbor = next.get(i + 1).copied().unwrap_or_else(|| mirror(cell));
        let right = flux(cell, neighbor, g);
        let [h, q] = [0, 1].map(|k| cell[k] + ratio * (left[k] - right[k]));
        if !h.is_finite() || h <= 0. || !q.is_finite() {
            return None;
        }
        next[i] = [h, q];
        left = right;
    }
    let walls_ns = [first, -left[1]].map(|f| f * dt * scale);
    walls_ns.iter().all(|x| x.is_finite()).then_some(Step {
        cells: next,
        walls_ns,
    })
}

#[test]
fn standing_mode() {
    let mut previous = f64::INFINITY;
    for n in [32, 64, 128] {
        let dx = 16. / n as f64;
        let hz = NonZeroU32::new(n as u32 / 2).unwrap();
        let mode = |i: usize| 1e-5 * (std::f64::consts::PI * (i as f64 + 0.5) / n as f64).cos();
        let mut cells: Vec<_> = (0..n).map(|i| [1. + mode(i), 0.]).collect();
        let loads = vec![0.; n];
        let mut momentum = 0.;
        for _ in 0..8 * hz.get() {
            let step = advance(&cells, &loads, dx, 1., 1000., 4., hz).unwrap();
            cells = step.cells;
            momentum += step.walls_ns.iter().sum::<f64>();
        }
        let volume = dx * cells.iter().map(|c| c[0]).sum::<f64>();
        let actual = 1000. * dx * cells.iter().map(|c| c[1]).sum::<f64>();
        assert!((volume - 16.).abs() < 1e-10);
        assert!((actual - momentum).abs() < 1e-8);
        let error = cells
            .iter()
            .enumerate()
            .map(|(i, c)| (c[0] - (1. - mode(i))).abs())
            .fold(0., f64::max);
        eprintln!("{n} cells max error {error:e} m");
        assert!(error < previous);
        previous = error;
    }
    assert!(previous < 4e-7);
}

#[test]
fn forced_balance() {
    let water = [[1., 0.]; 3];
    let run = |loads: &[f64]| {
        advance(
            &water,
            loads,
            1.,
            2.,
            1000.,
            9.81,
            NonZeroU32::new(10).unwrap(),
        )
    };
    assert_eq!(run(&[0.; 3]).unwrap().cells, water);
    let step = run(&[100., -20., 0.]).unwrap();
    let p = step.cells.iter().map(|c| c[1]).sum::<f64>() * 2000.;
    assert!((p - 80. - step.walls_ns.iter().sum::<f64>()).abs() < 1e-8);
    assert!(run(&[1e6, 0., 0.]).is_none());
    assert!(run(&[0., f64::NAN, 0.]).is_none());
    assert!(run(&[]).is_none());
}

/// Fully immersed point mass. The host supplies a linear drag coefficient.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Particle {
    pub x_m: f64,
    pub velocity_mps: f64,
    pub mass_kg: f64,
    pub drag_kg_s: f64,
}

pub struct CoupledStep {
    pub water: Step,
    pub particles: Vec<Particle>,
    pub water_impulses_ns: Vec<f64>,
    /// Kinetic energy removed by the implicit drag step, including numerical damping.
    pub loss_j: f64,
}

/// One implicit horizontal drag exchange per starting cell followed by transport.
pub fn coupled(
    cells: &[Cell],
    particles: &[Particle],
    dx_m: f64,
    width_m: f64,
    density_kg_m3: f64,
    gravity_mps2: f64,
    hz: NonZeroU32,
) -> Option<CoupledStep> {
    let dt = crate::tick_seconds(hz);
    let length = dx_m * cells.len() as f64;
    let scale = width_m * density_kg_m3 * dx_m;
    let mut sums = vec![[0.; 2]; cells.len()];
    let mut rows = Vec::with_capacity(particles.len());
    for p in particles {
        if !p.mass_kg.is_normal()
            || p.mass_kg <= 0.
            || !p.drag_kg_s.is_finite()
            || p.drag_kg_s < 0.
            || !(0.0..length).contains(&p.x_m)
            || !p.velocity_mps.is_finite()
        {
            return None;
        }
        let i = (p.x_m / dx_m).floor() as usize;
        let &[h, q] = cells.get(i)?;
        let slip = p.velocity_mps - q / h;
        let k = p.drag_kg_s * dt;
        let m = p.mass_kg;
        let weight = if k < m {
            k / (1. + k / m)
        } else {
            m / (1. + m / k)
        };
        sums[i][0] += weight;
        sums[i][1] += weight * slip;
        rows.push((i, weight, slip));
    }
    let mut impulses = vec![0.; cells.len()];
    let mut next = particles.to_vec();
    let mut loss = 0.;
    for (p, (i, weight, slip)) in next.iter_mut().zip(rows) {
        let denominator = scale * cells[i][0] + sums[i][0];
        if !denominator.is_finite() || !sums[i][1].is_finite() {
            return None;
        }
        let du = sums[i][1] / denominator;
        let impulse = weight * (slip - du);
        let dv = impulse / p.mass_kg;
        p.velocity_mps -= dv;
        p.x_m += dt * p.velocity_mps;
        if !(0.0..length).contains(&p.x_m) || !p.velocity_mps.is_finite() {
            return None;
        }
        impulses[i] += impulse;
        // Implicit relative work plus the discrete kinetic correction.
        loss += impulse * ((slip - du) - 0.5 * dv);
    }
    let water = advance(
        cells,
        &impulses,
        dx_m,
        width_m,
        density_kg_m3,
        gravity_mps2,
        hz,
    )?;
    for (&j, &[h, _]) in impulses.iter().zip(cells) {
        loss += 0.5 * j * (j / (scale * h));
    }
    loss.is_finite().then_some(CoupledStep {
        water,
        particles: next,
        water_impulses_ns: impulses,
        loss_j: loss,
    })
}

#[test]
fn shared_cell_drag() {
    let a = Particle {
        x_m: 1.2,
        velocity_mps: 4.,
        mass_kg: 1.,
        drag_kg_s: 10.,
    };
    let b = Particle {
        x_m: 1.6,
        velocity_mps: -1.,
        mass_kg: 2.,
        drag_kg_s: 20.,
    };
    let run = |p: &[Particle]| {
        coupled(
            &[[1., 0.]; 3],
            p,
            1.,
            1.,
            2.,
            1.,
            NonZeroU32::new(10).unwrap(),
        )
    };
    let step = run(&[a, b]).unwrap();
    let reverse = run(&[b, a]).unwrap();
    assert_eq!(step.particles, [reverse.particles[1], reverse.particles[0]]);
    assert_eq!(step.water.cells, reverse.water.cells);
    let u = step.water_impulses_ns[1] / 2.;
    assert!((u - 2. / 7.).abs() < 1e-12);
    let [v, w] = [0, 1].map(|i| step.particles[i].velocity_mps);
    let momentum = v + 2. * w + 2. * step.water.cells.iter().map(|c| c[1]).sum::<f64>();
    assert!((momentum - 2. - step.water.walls_ns.iter().sum::<f64>()).abs() < 1e-8);
    assert!((9. - 0.5 * v * v - w * w - u * u - step.loss_j).abs() < 1e-12);
    assert!(step.loss_j > 0.);
    assert_eq!(run(&[Particle { drag_kg_s: 0., ..a }]).unwrap().loss_j, 0.);
    assert_eq!(
        run(&[Particle {
            velocity_mps: 0.,
            ..a
        }])
        .unwrap()
        .loss_j,
        0.
    );
    assert!(
        run(&[Particle {
            drag_kg_s: -1.,
            ..b
        }])
        .is_none()
    );
    assert!(run(&[Particle { x_m: 2.99, ..a }]).is_none());
}

#[test]
fn drag_refinement() {
    // Isolate exchange from channel transport by carrying only pre-flux momentum.
    let mut previous = f64::INFINITY;
    for rate in [10, 20, 40] {
        let hz = NonZeroU32::new(rate).unwrap();
        let mut p = Particle {
            x_m: 0.1,
            velocity_mps: 1.,
            mass_kg: 1.,
            drag_kg_s: 1.,
        };
        let mut u = 0.;
        for _ in 0..rate {
            let step = coupled(&[[1., u]], &[p], 1., 1., 1., 1., hz).unwrap();
            u += step.water_impulses_ns[0];
            p = step.particles[0];
        }
        let error = (p.velocity_mps - u - (-2_f64).exp()).abs();
        eprintln!("{rate} Hz slip error {error:e} m/s");
        assert!(error < previous);
        previous = error;
    }
    assert!(previous < 0.007);
}

#[test]
fn coupled_transport() {
    let mut cells = vec![[1., 0.]; 16];
    let mut particles = vec![Particle {
        x_m: 5.99,
        velocity_mps: 2.,
        mass_kg: 5.,
        drag_kg_s: 4.,
    }];
    let hz = NonZeroU32::new(60).unwrap();
    let mut momentum = 10.;
    for _ in 0..60 {
        let step = coupled(&cells, &particles, 1., 1., 1000., 9.81, hz).unwrap();
        momentum += step.water.walls_ns.iter().sum::<f64>();
        cells = step.water.cells;
        particles = step.particles;
        let fluid = 1000. * cells.iter().map(|c| c[1]).sum::<f64>();
        assert!((fluid + particles[0].velocity_mps * 5. - momentum).abs() < 1e-8);
        assert!((cells.iter().map(|c| c[0]).sum::<f64>() - 16.).abs() < 1e-10);
        assert!(step.loss_j >= 0.);
    }
    assert!(particles[0].x_m > 6.);
    assert!(particles[0].velocity_mps < 2.);
    assert!(cells.iter().any(|c| c[0] != 1.));
}

/// A flat channel with fixed vertical guides. Sphere XZ coordinates are cell-local.
pub struct GuidedStep {
    /// Water-only equivalent depth and horizontal discharge. Feed back next tick.
    pub cells: Vec<Cell>,
    /// Free surface measured from the bed, including displaced volume.
    pub levels_m: Vec<f64>,
    pub bodies: Vec<Vec<crate::hydrostatic::Heave>>,
    pub walls_ns: [f64; 2],
    pub vertical_reaction_ns: f64,
    pub bed_reaction_ns: f64,
}

/// Experimental split step. Spheres remain entirely inside their assigned column.
pub fn guided(
    cells: &[Cell],
    bodies: &[Vec<crate::hydrostatic::Heave>],
    dimensions: [f64; 3],
    density: f64,
    gravity: f64,
    hz: NonZeroU32,
) -> Option<GuidedStep> {
    guided_step(cells, bodies, dimensions, density, gravity, hz, (false, 1))
}

/// Opt-in rigid, perfectly inelastic bed. Signed bed reaction is downward.
pub fn guided_bed(
    cells: &[Cell],
    bodies: &[Vec<crate::hydrostatic::Heave>],
    dimensions: [f64; 3],
    density: f64,
    gravity: f64,
    hz: NonZeroU32,
) -> Option<GuidedStep> {
    guided_step(cells, bodies, dimensions, density, gravity, hz, (true, 1))
}

/// Native bounded execution. Reductions and intercolumn transport stay ordered.
#[cfg(not(target_arch = "wasm32"))]
pub fn guided_bed_parallel(
    cells: &[Cell],
    bodies: &[Vec<crate::hydrostatic::Heave>],
    dimensions: [f64; 3],
    density: f64,
    gravity: f64,
    hz: NonZeroU32,
    threads: NonZeroU32,
) -> Option<GuidedStep> {
    let lanes = (threads.get() as usize).min(std::thread::available_parallelism().ok()?.get());
    guided_step(
        cells,
        bodies,
        dimensions,
        density,
        gravity,
        hz,
        (true, lanes),
    )
}

fn columns<T: Send>(
    output: &mut [T],
    lanes: usize,
    update: impl Fn(usize, &mut T) -> Option<()> + Sync,
) -> Option<()> {
    if lanes == 1 || output.len() < 2 {
        return output
            .iter_mut()
            .enumerate()
            .try_for_each(|(i, row)| update(i, row));
    }
    let size = output.len().div_ceil(lanes);
    std::thread::scope(|scope| {
        let mut chunks = output.chunks_mut(size);
        let first = chunks.next()?;
        let mut tasks = Vec::new();
        for (index, chunk) in chunks.enumerate() {
            let update = &update;
            tasks.push(
                std::thread::Builder::new()
                    .spawn_scoped(scope, move || {
                        chunk
                            .iter_mut()
                            .enumerate()
                            .try_for_each(|(j, row)| update((index + 1) * size + j, row))
                    })
                    .ok()?,
            );
        }
        first
            .iter_mut()
            .enumerate()
            .try_for_each(|(i, row)| update(i, row))?;
        for task in tasks {
            task.join().ok()??;
        }
        Some(())
    })
}

fn guided_step(
    cells: &[Cell],
    bodies: &[Vec<crate::hydrostatic::Heave>],
    [dx, width, rim]: [f64; 3],
    density: f64,
    gravity: f64,
    hz: NonZeroU32,
    (bed, lanes): (bool, usize),
) -> Option<GuidedStep> {
    use crate::hydrostatic::{equilibrium, vertical};
    let area = dx * width;
    if cells.len() != bodies.len()
        || !rim.is_normal()
        || rim <= 0.
        || !area.is_normal()
        || area <= 0.
    {
        return None;
    }
    let mut surface = cells.to_vec();
    let mut next = Vec::with_capacity(cells.len());
    let mut bed_reaction_ns = 0.;
    let mut reaction = 0.;
    let mut staged = vec![(0., 0., 0., Vec::new()); cells.len()];
    columns(&mut staged, lanes, |i, row| {
        let depth = cells[i][0];
        if depth <= 0. || depth > rim {
            return None;
        }
        if bodies[i].is_empty() {
            row.0 = depth;
        } else {
            let (step, support) = vertical(
                [dx, width, rim, area * depth, density, gravity],
                &bodies[i],
                hz.get(),
                bed,
            )?;
            *row = (step.level_m, support, step.water_reaction_ns, step.bodies);
        }
        Some(())
    })?;
    for (cell, (level, support, water, group)) in surface.iter_mut().zip(staged) {
        bed_reaction_ns += support;
        cell[0] = level;
        reaction += water;
        next.push(group);
    }
    if !reaction.is_finite() || !bed_reaction_ns.is_finite() {
        return None;
    }
    let loads = vec![0.; cells.len()];
    let mut flow = advance(&surface, &loads, dx, width, density, gravity, hz)?;
    let mut levels = vec![0.; cells.len()];
    for (i, cell) in flow.cells.iter_mut().enumerate() {
        if !next[i].is_empty() {
            cell[0] = cells[i][0] + (cell[0] - surface[i][0]);
        }
    }
    columns(&mut levels, lanes, |i, level| {
        let cell = flow.cells[i];
        if next[i].is_empty() {
            if cell[0] > rim {
                return None;
            }
            *level = cell[0];
            return Some(());
        }
        if cell[0] <= 0. {
            return None;
        }
        // Vertical integration already validated this volume at the final sphere positions.
        if cell[0] == cells[i][0] {
            *level = surface[i][0];
            return Some(());
        }
        let mut input = vec![dx, width, rim, area * cell[0], density, gravity];
        for body in &next[i] {
            input.extend(body.sphere);
        }
        let closure = equilibrium(&input, bed)?;
        if closure[3] != 0. {
            return None;
        }
        *level = closure[0];
        Some(())
    })?;
    Some(GuidedStep {
        cells: flow.cells,
        levels_m: levels,
        bodies: next,
        walls_ns: flow.walls_ns,
        vertical_reaction_ns: reaction,
        bed_reaction_ns,
    })
}

#[test]
fn guided_entry() {
    use crate::hydrostatic::Heave;
    let hz = NonZeroU32::new(120).unwrap();
    let mut cells = vec![[2., 0.]; 9];
    let mut groups = vec![vec![]; 9];
    groups[4].push(Heave {
        sphere: [0.5, 2.3, 0.5, 0.25],
        mass_kg: 100.,
        velocity_mps: -0.5,
    });
    let mut left_peak = 0.0_f64;
    let mut reaction = 0.;
    for _ in 0..60 {
        let step = guided(&cells, &groups, [1., 1., 4.], 1000., 9.81, hz).unwrap();
        let volume = step.cells.iter().map(|c| c[0]).sum::<f64>();
        assert!((volume - 18.).abs() < 1e-10);
        assert!((step.levels_m[3] - step.levels_m[5]).abs() < 1e-12);
        left_peak = left_peak.max(step.levels_m[3] - 2.);
        let dv = step.bodies[4][0].velocity_mps - groups[4][0].velocity_mps;
        assert!((100. * (dv + 9.81 / 120.) + step.vertical_reaction_ns).abs() < 1e-8);
        reaction += step.vertical_reaction_ns;
        cells = step.cells;
        groups = step.bodies;
    }
    assert!(left_peak > 0. && reaction < 0.);
    eprintln!("neighbor rise {left_peak} m, vertical reaction {reaction} N s");
}

#[test]
fn guided_controls() {
    use crate::hydrostatic::{Heave, heave};
    let hz = NonZeroU32::new(60).unwrap();
    let b = Heave {
        sphere: [0.5, 1., 0.5, 0.2],
        mass_kg: 50.,
        velocity_mps: 0.,
    };
    let input = [vec![b]];
    let run = |h| guided(&[[h, 0.]], &input, [1., 1., 3.], 1000., 9.81, hz);
    let single = run(1.).unwrap();
    let isolated = heave([1., 1., 3., 1., 1000., 9.81], &[b], 60).unwrap();
    assert_eq!(
        single.bodies[0][0].velocity_mps,
        isolated.bodies[0].velocity_mps
    );
    assert_eq!(single.levels_m[0], isolated.level_m);
    assert!(run(3.).is_none());
    let water = [[1., 0.], [1.2, 0.]];
    let empty = guided(&water, &[vec![], vec![]], [1., 1., 3.], 1000., 9.81, hz).unwrap();
    assert_eq!(
        empty.cells,
        advance(&water, &[0.; 2], 1., 1., 1000., 9.81, hz)
            .unwrap()
            .cells
    );
}

#[test]
fn guided_feedback() {
    let hz = NonZeroU32::new(60).unwrap();
    let b = crate::hydrostatic::Heave {
        sphere: [0.5, 1., 0.5, 0.2],
        mass_kg: 50.,
        velocity_mps: 0.,
    };
    let groups = [vec![b], vec![b]];
    let trial = |depth| {
        let cells = [[1., 0.], [depth, 0.]];
        let first = guided(&cells, &groups, [1., 1., 3.], 1000., 9.81, hz).unwrap();
        for (i, cell) in first.cells.iter().enumerate() {
            let mut input = vec![1., 1., 3., cell[0], 1000., 9.81];
            input.extend(first.bodies[i][0].sphere);
            assert_eq!(
                first.levels_m[i],
                crate::hydrostatic::solve(&input).unwrap()[0]
            );
        }
        let second = guided(&first.cells, &first.bodies, [1., 1., 3.], 1000., 9.81, hz).unwrap();
        assert!((second.cells[0][0] + second.cells[1][0] - 1. - depth).abs() < 1e-10);
        (
            first.bodies[0][0].velocity_mps,
            second.bodies[0][0].velocity_mps,
        )
    };
    let control = trial(1.);
    let incoming = trial(1.2);
    assert_eq!(control.0, incoming.0);
    assert!(incoming.1 > control.1);
    let cells = [[1., 0.]; 2];
    let overlapping = [vec![b], vec![b, b]];
    assert!(guided(&cells, &overlapping, [1., 1., 3.], 1000., 9.81, hz).is_none());
    assert!(guided(&cells, &groups, [1., 1., 3.], 1000., 9.81, NonZeroU32::MIN).is_none());
}

#[test]
fn guided_bed_support() {
    let hz = NonZeroU32::new(60).unwrap();
    let mass = 2000. * std::f64::consts::PI / 6.;
    let body = crate::hydrostatic::Heave {
        sphere: [1., 0.51, 1., 0.5],
        mass_kg: mass,
        velocity_mps: -1.,
    };
    let mut groups = vec![vec![body]];
    let wet = [[2., 0.]];
    let dims = [2., 2., 4.];
    assert!(guided(&wet, &groups, dims, 1000., 10., hz).is_none());
    for _ in 0..121 {
        let s = guided_bed(&wet, &groups, dims, 1000., 10., hz).unwrap();
        let v = groups[0][0].velocity_mps;
        assert_eq!(s.bodies[0][0].sphere[1], 0.5);
        assert_eq!(s.bodies[0][0].velocity_mps, 0.);
        assert!((s.bed_reaction_ns - mass * (v - 5. / 60.)).abs() < 1e-8);
        assert!((s.vertical_reaction_ns + s.bed_reaction_ns + mass * (10. / 60. - v)).abs() < 1e-8);
        groups = s.bodies;
    }
    groups[0][0].mass_kg = mass / 4.;
    let low = guided_bed(&[[0.01, 0.]], &groups, dims, 1000., 10., hz).unwrap();
    assert!(low.bed_reaction_ns < 0.);
    let high = guided_bed(&wet, &low.bodies, dims, 1000., 10., hz).unwrap();
    assert_eq!(high.bed_reaction_ns, 0.);
    assert!(high.bodies[0][0].sphere[1] > 0.5);
    assert!(high.bodies[0][0].velocity_mps > 0.);
}

#[test]
fn paired_entry_to_bed() {
    let mut cells = vec![[2., 0.]; 9];
    let mut groups = vec![vec![]; 9];
    for i in [2, 6] {
        groups[i].push(crate::hydrostatic::Heave {
            sphere: [0.5, 2.5, 0.5, 0.2],
            mass_kg: 80.,
            velocity_mps: 0.,
        });
    }
    let hz = NonZeroU32::new(120).unwrap();
    let mut supported = 0;
    for _ in 0..240 {
        let step = guided_bed(&cells, &groups, [1., 1., 4.], 1000., 9.81, hz).unwrap();
        let mut balance = step.vertical_reaction_ns + step.bed_reaction_ns;
        for i in [2, 6] {
            let b = step.bodies[i][0];
            assert!(b.sphere[1] >= 0.2);
            balance += 80. * (b.velocity_mps - groups[i][0].velocity_mps + 9.81 / 120.);
        }
        assert!(balance.abs() < 1e-8);
        assert!((step.cells.iter().map(|c| c[0]).sum::<f64>() - 18.).abs() < 1e-10);
        if step.bed_reaction_ns < 0. {
            supported += 1;
            for i in [2, 6] {
                assert_eq!(step.bodies[i][0].velocity_mps, 0.);
                assert_eq!(step.bodies[i][0].sphere[1], 0.2);
            }
        }
        cells = step.cells;
        groups = step.bodies;
    }
    assert!(supported >= 120);
}

#[cfg(not(target_arch = "wasm32"))]
#[test]
fn parallel_channel() {
    let mut groups = vec![vec![]; 11];
    for i in [0, 3, 4, 7, 10] {
        groups[i].push(crate::hydrostatic::Heave {
            sphere: [0.5, if i == 7 { 0.2 } else { 2.1 }, 0.5, 0.2],
            mass_kg: 80.,
            velocity_mps: 0.,
        });
    }
    let mut cells = vec![[2., 0.]; 11];
    let hz = NonZeroU32::new(120).unwrap();
    let dims = [1., 1., 4.];
    let run = |c: &[Cell], b: &[Vec<_>], n| {
        guided_bed_parallel(c, b, dims, 1000., 9.81, hz, NonZeroU32::new(n).unwrap())
    };
    for _ in 0..120 {
        let reference = guided_bed(&cells, &groups, dims, 1000., 9.81, hz).unwrap();
        let result = run(&cells, &groups, 4).unwrap();
        assert_eq!(result.cells, reference.cells);
        assert_eq!(result.levels_m, reference.levels_m);
        assert_eq!(result.walls_ns, reference.walls_ns);
        assert_eq!(result.vertical_reaction_ns, reference.vertical_reaction_ns);
        assert_eq!(result.bed_reaction_ns, reference.bed_reaction_ns);
        for (a, b) in result.bodies.iter().zip(reference.bodies) {
            assert_eq!(a.len(), b.len());
            for (x, y) in a.iter().zip(b) {
                assert_eq!(x.sphere, y.sphere);
                assert_eq!(x.velocity_mps, y.velocity_mps);
            }
        }
        cells = result.cells;
        groups = result.bodies;
    }
    groups[10][0].mass_kg = -1.;
    assert!(run(&cells, &groups, 4).is_none());
}

/// Packed host boundary v1. Counts are validated before allocation.
pub fn guided_bed_v1(input: &[f64]) -> Option<Vec<f64>> {
    use crate::hydrostatic::Heave;
    let &[dx, width, rim, rho, g, rate, ref rows @ ..] = input else {
        return None;
    };
    let hz = NonZeroU32::new(rate as u32)?;
    if f64::from(hz.get()) != rate {
        return None;
    }
    let mut cells = Vec::new();
    let mut groups = Vec::new();
    let mut rest = rows;
    while !rest.is_empty() {
        let &[h, q, count, ref tail @ ..] = rest else {
            return None;
        };
        let n = count as u32;
        if f64::from(n) != count {
            return None;
        }
        let (data, after) = tail.split_at_checked((n as usize).checked_mul(6)?)?;
        cells.push([h, q]);
        groups.push(
            data.as_chunks::<6>()
                .0
                .iter()
                .map(|&[x, y, z, r, m, v]| Heave {
                    sphere: [x, y, z, r],
                    mass_kg: m,
                    velocity_mps: v,
                })
                .collect(),
        );
        rest = after;
    }
    let step = guided_bed(&cells, &groups, [dx, width, rim], rho, g, hz)?;
    let mut out = Vec::with_capacity(input.len() - 2);
    out.extend(step.walls_ns);
    out.extend([step.vertical_reaction_ns, step.bed_reaction_ns]);
    for (i, group) in step.bodies.iter().enumerate() {
        out.extend(step.cells[i]);
        out.push(step.levels_m[i]);
        for b in group {
            out.extend(b.sphere);
            out.extend([b.mass_kg, b.velocity_mps]);
        }
    }
    Some(out)
}

#[test]
fn guided_boundary_v1() {
    for line in include_str!("../../../benchmarks/fixtures/guided-bed-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let (input, expected) = v[1..].split_at(v[0] as usize);
        let result = guided_bed_v1(input);
        if expected.is_empty() {
            assert!(result.is_none());
        } else {
            let actual = result.unwrap();
            assert_eq!(actual.len(), expected.len());
            for (a, b) in actual.iter().zip(expected) {
                assert!((a - b).abs() < 1e-9);
            }
        }
    }
}

#[test]
fn guided_entry_energy() {
    // One closed column, sphere initially above water, fully submerged at 0.5 s.
    // Water first moment = filled prism first moment minus sphere volume times Y.
    let volume = 4. * std::f64::consts::PI * 0.2_f64.powi(3) / 3.;
    let mut previous = f64::INFINITY;
    for rate in [30, 60, 120, 240] {
        let hz = NonZeroU32::new(rate).unwrap();
        let mut groups = vec![vec![crate::hydrostatic::Heave {
            sphere: [0.5, 2.5, 0.5, 0.2],
            mass_kg: 80.,
            velocity_mps: 0.,
        }]];
        for _ in 0..rate / 2 {
            let step = guided_bed(&[[2., 0.]], &groups, [1., 1., 4.], 1000., 9.81, hz).unwrap();
            assert_eq!(step.cells, [[2., 0.]]);
            assert_eq!(step.bed_reaction_ns, 0.);
            groups = step.bodies;
        }
        let body = groups[0][0];
        let y = body.sphere[1];
        assert!(y > 0.2 && y + 0.2 < 2.);
        let water_gain = 1000. * 9.81 * volume * (2. + volume / 2. - y);
        let loss = 80. * 9.81 * (2.5 - y);
        let error = (40. * body.velocity_mps.powi(2) + water_gain - loss).abs();
        println!("{rate} Hz entry energy residual {error} J");
        assert!(error < previous);
        previous = error;
        assert!(error < loss * 0.001);
    }
}

#[test]
fn guided_aristoff_entry() {
    // Experimental comparison only. Downward SI coordinates from center crossing.
    // Use an impulsive momentum transfer at crossing instead of fitting entry speed.
    fn cavity_depth(d: f64, cm: f64, cd: f64, r: f64, speed: f64, time: f64, steps: u32) -> f64 {
        let dt = time / f64::from(steps);
        let mut z = 0.;
        let mut v = speed * d / (d + cm);
        let acceleration = |z: f64, v: f64| {
            (9.81 * (d - 0.5 - 0.75 * z / r) - 0.375 * cd * v.abs() * v / r) / (d + cm)
        };
        for _ in 0..steps {
            let mid = v + 0.5 * dt * acceleration(z, v);
            v += dt * acceleration(z + 0.5 * dt * v, mid);
            z += dt * mid;
        }
        z
    }
    fn guided_depth(ratio: f64, r: f64, speed: f64, time: f64, rate: u32) -> f64 {
        let hz = NonZeroU32::new(rate).unwrap();
        let mut groups = vec![vec![crate::hydrostatic::Heave {
            sphere: [0.15, 0.4 + r, 0.25, r],
            mass_kg: ratio * 1000. * 4. * std::f64::consts::PI * r.powi(3) / 3.,
            velocity_mps: -speed,
        }]];
        let mut target = None;
        for _ in 1..=rate / 10 {
            let before = 0.4 - groups[0][0].sphere[1];
            let step = guided_bed(&[[0.4, 0.]], &groups, [0.3, 0.5, 0.6], 1000., 9.81, hz).unwrap();
            groups = step.bodies;
            let after = 0.4 - groups[0][0].sphere[1];
            if before < 0. && after >= 0. {
                target = Some(time * rate as f64 - before / (after - before));
            }
            if let Some(remaining) = target.as_mut() {
                if *remaining <= 1. {
                    return before + *remaining * (after - before);
                }
                *remaining -= 1.;
            }
        }
        panic!("Missing center crossing or observation")
    }
    // Aristoff et al. (2010), Figs. 3–4. Approximate dots at 60 ms, in cm.
    let r = 0.0127_f64;
    let cases: [(f64, f64, f64); 4] = [
        (0.86, 7.3, 13.07),
        (1.14, 8.4, 13.57),
        (2.30, 10.8, 14.36),
        (7.86, 14.2, 14.90),
    ];
    for (ratio, observed, baseline) in cases {
        let depths = [1000, 2000].map(|rate| 100. * guided_depth(ratio, r, 2.17, 0.060, rate));
        println!("density ratio {ratio}: {depths:?} cm, observed ~{observed} cm");
        for (cm, cd) in [(0., 0.), (0.25, 0.), (0., 0.07), (0.25, 0.07)] {
            let depth = 100. * cavity_depth(ratio, cm, cd, r, 2.17, 0.060, 120);
            assert!((depth - 100. * cavity_depth(ratio, cm, cd, r, 2.17, 0.060, 60)).abs() < 0.01);
            println!("Cm={cm} Cd={cd} depth={depth} cm");
        }
        assert!((depths[0] - depths[1]).abs() < 0.01);
        // Regression ceiling only. Physical acceptance remains open.
        assert!((depths[1] - observed).abs() <= (baseline - observed).abs() + 0.01);
    }

    // Billa et al., Fig. 15(f). No coefficient changes for the smaller sphere.
    let diameter = 0.01;
    let speed = 31500. * 0.89e-6 / diameter;
    for (t, observed) in [(3., 2.7), (6., 3.8), (9., 4.9)] {
        let depth = |offset: f64, steps| {
            let time = (t + offset) * diameter / speed;
            cavity_depth(1.12, 0.25, 0.07, diameter / 2., speed, time, steps) / diameter
        };
        let samples = [-0.5, 0., 0.5].map(|offset| {
            let z = depth(offset, 240);
            let time = (t + offset) * diameter / speed;
            let baseline = |hz| guided_depth(1.12, diameter / 2., speed, time, hz) / diameter;
            let guided = baseline(4000);
            assert!((guided - baseline(2000)).abs() < 0.001);
            println!("t*={t} shift={offset} guided={guided} cavity={z}");
            assert!((z - depth(offset, 120)).abs() < 0.001);
            z
        });
        assert!((samples[1] - observed).abs() < 0.7);
        println!("Billa t*={t}: {samples:?} diameters, observed ~{observed}");
        assert!(samples[0] < samples[1] && samples[1] < samples[2]);
    }
}
