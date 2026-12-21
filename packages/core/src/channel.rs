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
