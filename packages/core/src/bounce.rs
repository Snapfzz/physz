//! Light of one lamp and of the night sky after one bounce, on a grid of cells. A
//! closure for display, solved once for a place. Walls are dull and one shade. Light
//! that bounces twice is left out.
use std::f64::consts::PI;

/// Rays from each cell.
const RAYS: usize = 40;
/// Share of the light that walls and ground send back.
const WALLS: f64 = 0.42;
/// Sky that a ray finds on a wall, and under the horizon beyond the grid. By eye.
const SKY: [f64; 2] = [0.06, 0.25];
/// Lamp light from the street past the open end, along +z. By eye.
const STREET: f64 = 0.035;
/// The last part of the way to the lamp is not tested, so its own housing casts no
/// shade (cells).
const HOUSING: f64 = 1.2;
const LIMIT: usize = 1 << 20;

struct Grid {
    size: [usize; 3],
    solid: Vec<bool>,
}
struct Hit {
    cell: usize,
    axis: usize,
    sign: f64,
}
impl Grid {
    fn at(&self, [i, j, k]: [usize; 3]) -> usize {
        i + self.size[0] * (j + self.size[1] * k)
    }
    fn fill(&mut self, block: &[f64; 6], cell: f64) {
        let mut span = [(0, 0); 3];
        for (axis, span) in span.iter_mut().enumerate() {
            let (mut a, mut b) = (block[axis] / cell, block[axis + 3] / cell);
            // A thin slab still fills one layer.
            let lack = 1. - (b - a);
            if lack > 0. {
                a -= lack / 2.;
                b += lack / 2.;
            }
            let end = |v: f64| ((v + 0.5).floor().max(0.) as usize).min(self.size[axis]);
            *span = (end(a), end(b));
        }
        for k in span[2].0..span[2].1 {
            for j in span[1].0..span[1].1 {
                for i in span[0].0..span[0].1 {
                    let index = self.at([i, j, k]);
                    self.solid[index] = true;
                }
            }
        }
    }
    /// The first solid cell on a ray, within `far` cells.
    fn walk(&self, from: [f64; 3], way: [f64; 3], far: f64) -> Option<Hit> {
        let mut cell = from.map(|v| v.floor() as i64);
        let step = way.map(|d| if d > 0. { 1 } else { -1 });
        let each = way.map(|d| (1. / d).abs());
        let mut next = [0, 1, 2].map(|k| {
            let low = cell[k] as f64;
            (if way[k] > 0. {
                low + 1. - from[k]
            } else {
                from[k] - low
            }) * each[k]
        });
        loop {
            let axis = if next[0] < next[1] && next[0] < next[2] {
                0
            } else if next[1] < next[2] {
                1
            } else {
                2
            };
            if next[axis] > far {
                return None;
            }
            cell[axis] += step[axis];
            next[axis] += each[axis];
            if !(0..self.size[axis] as i64).contains(&cell[axis]) {
                return None;
            }
            let index = self.at(cell.map(|v| v as usize));
            if self.solid[index] {
                let sign = -step[axis] as f64;
                return Some(Hit {
                    cell: index,
                    axis,
                    sign,
                });
            }
        }
    }
    /// Light of a lamp on one face of a solid cell, for a lamp of 1 cd.
    fn lit(&self, hit: &Hit, lamp: [f64; 3], cell: f64) -> f64 {
        let [nx, ny, _] = self.size;
        let mut from =
            [hit.cell % nx, hit.cell / nx % ny, hit.cell / nx / ny].map(|v| v as f64 + 0.5);
        from[hit.axis] += 0.52 * hit.sign;
        let way = [0, 1, 2].map(|k| lamp[k] - from[k]);
        let long = way.iter().map(|v| v * v).sum::<f64>().sqrt();
        let facing = way[hit.axis] * hit.sign / long;
        let way = way.map(|v| if v == 0. { 1e-6 } else { v / long });
        if facing > 0. && self.walk(from, way, long - HOUSING).is_none() {
            facing / (long * cell).powi(2)
        } else {
            0.
        }
    }
}

/// Input: cells along x, y and z, width of a cell (m), lamp x, y, z (m from the low
/// corner of the grid), then solid boxes as low x, y, z and high x, y, z (m). The lowest
/// layer is ground. Output per cell, x fastest: light of a lamp of 1 cd after one
/// bounce, and the share of the sky that is seen, both as radiance from all sides.
pub fn bounce(input: &[f64]) -> Option<Vec<f64>> {
    let (&[nx, ny, nz, cell, x, y, z], blocks) = input.split_first_chunk::<7>()?;
    let (blocks, []) = blocks.as_chunks::<6>() else {
        return None;
    };
    let size = [nx, ny, nz].map(|v| v as usize);
    if input.iter().any(|v| !v.is_finite())
        || size.map(|v| v as f64) != [nx, ny, nz]
        || size.iter().any(|v| !(3..=1024).contains(v))
        || size.iter().product::<usize>() > LIMIT
        || cell <= 0.
    {
        return None;
    }
    let count = size.iter().product();
    let mut grid = Grid {
        size,
        solid: vec![false; count],
    };
    for block in blocks {
        grid.fill(block, cell);
    }
    for k in 0..size[2] {
        for i in 0..size[0] {
            let index = grid.at([i, 0, k]);
            grid.solid[index] = true;
        }
    }
    let lamp = [x, y, z].map(|v| v / cell);
    let mut known = vec![f64::NAN; 6 * count];
    let mut found = vec![0.; 2 * count];
    for k in 0..size[2] {
        for j in 0..size[1] {
            for i in 0..size[0] {
                let index = grid.at([i, j, k]);
                if grid.solid[index] {
                    continue;
                }
                let spin = ((i * 7 + j * 13 + k * 29) % 16) as f64 * PI / 8.;
                let (mut lamplight, mut open) = (0., 0.);
                for ray in 0..RAYS {
                    // Even turns by the golden angle.
                    let y = 1. - (2 * ray + 1) as f64 / RAYS as f64;
                    let (sin, cos) = (ray as f64 * 2.399_96 + spin).sin_cos();
                    let flat = (1. - y * y).sqrt();
                    let way = [flat * cos, y, flat * sin];
                    let from = [i, j, k].map(|v| v as f64 + 0.5);
                    if let Some(hit) = grid.walk(from, way, f64::INFINITY) {
                        let face = 6 * hit.cell + 2 * hit.axis + usize::from(hit.sign > 0.);
                        if known[face].is_nan() {
                            known[face] = grid.lit(&hit, lamp, cell);
                        }
                        lamplight += known[face];
                        open += SKY[0];
                    } else {
                        open += if y > 0. { 1. } else { SKY[1] };
                        if way[2] > 0.3 && y < 0.6 {
                            lamplight += STREET;
                        }
                    }
                }
                found[2 * index] = lamplight * WALLS / PI / RAYS as f64;
                found[2 * index + 1] = open / RAYS as f64;
            }
        }
    }
    // Soften the noise of few rays, then carry the light into the walls, so that reading
    // between cells draws no dark seam.
    let mut full: Vec<bool> = grid.solid.iter().map(|v| !v).collect();
    let (row, layer) = (size[0], size[0] * size[1]);
    for pass in 0..3 {
        let (mut next, mut filled) = (found.clone(), full.clone());
        for k in 1..size[2] - 1 {
            for j in 1..size[1] - 1 {
                for i in 1..size[0] - 1 {
                    let index = grid.at([i, j, k]);
                    if full[index] != (pass == 0) {
                        continue;
                    }
                    let near = [index, index + 1, index - 1, index + row, index - row];
                    let near = near.into_iter().chain([index + layer, index - layer]);
                    let mut sum = [0.; 3];
                    for (n, by) in near.enumerate().filter(|(_, by)| full[*by]) {
                        let w = if n == 0 { 2. } else { 1. };
                        for (s, v) in sum.iter_mut().zip([1., found[2 * by], found[2 * by + 1]]) {
                            *s += w * v;
                        }
                    }
                    if sum[0] > 0. {
                        next[2 * index] = sum[1] / sum[0];
                        next[2 * index + 1] = sum[2] / sum[0];
                        filled[index] = true;
                    }
                }
            }
        }
        (found, full) = (next, filled);
    }
    Some(found)
}

#[test]
fn a_yard_is_lit_from_its_walls_and_the_sky() {
    // Ground, a lamp 3 m up, and a wall along x between the lamp and the far side.
    let wall = [0., 0., 3., 6., 6., 3.3];
    let row = |blocks: &[f64]| [&[20., 20., 20., 0.3, 3., 3., 1.5][..], blocks].concat();
    let open = bounce(&row(&[])).unwrap();
    let shut = bounce(&row(&wall)).unwrap();
    let at = |i: usize, j: usize, k: usize| 2 * (i + 20 * (j + 20 * k));
    // Over open ground more than half of all is sky.
    assert!(open[at(10, 10, 5) + 1] > 0.5 && open[at(10, 10, 5) + 1] < 0.75);
    // A wall sends light back to the lamp's side and keeps it from the other.
    assert!(shut[at(10, 10, 7)] > 1.5 * open[at(10, 10, 7)]);
    let behind = |all: &[f64]| all[at(10, 3, 14)];
    assert!(behind(&shut) < behind(&open));
    assert!(shut[at(10, 3, 14) + 1] < open[at(10, 3, 14) + 1]);
    assert!(bounce(&[2., 20., 20., 0.3, 3., 3., 1.5]).is_none());
    assert!(bounce(&row(&[1.])).is_none() && bounce(&[f64::NAN; 7]).is_none());
}
