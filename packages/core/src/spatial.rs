//! Instantaneous sphere overlap query. Each median owns one sphere.
type Sphere = [f64; 4];

// Constant centre coordinates cannot separate any pair of resident spheres.
fn successors(s: &[Sphere]) -> [usize; 3] {
    let varies = [0, 1, 2].map(|k| s.iter().any(|b| b[k] != s[0][k]));
    [0, 1, 2].map(|axis| {
        (1..=3)
            .map(|step| (axis + step) % 3)
            .find(|&k| varies[k])
            .unwrap_or(0)
    })
}

fn build(ids: &mut [u32], bounds: &mut [f64], s: &[Sphere], axis: usize, axes: &[usize; 3]) -> f64 {
    if ids.is_empty() {
        return 0.0;
    }
    let mid = ids.len() / 2;
    let (left, id, right) = ids.select_nth_unstable_by(mid, |&a, &b| {
        s[a as usize][axis]
            .total_cmp(&s[b as usize][axis])
            .then(a.cmp(&b))
    });
    let next = axes[axis];
    let r = s[*id as usize][3]
        .max(build(left, &mut bounds[..mid], s, next, axes))
        .max(build(right, &mut bounds[mid + 1..], s, next, axes));
    bounds[mid] = r;
    r
}

fn touching(a: Sphere, b: Sphere) -> bool {
    let [x, y, z] = [0, 1, 2].map(|i| a[i] - b[i]);
    let radius = a[3] + b[3];
    let limit = radius * radius;
    // Avoid an intermediate square root rounding an exact tangent outward.
    if limit.is_normal() {
        x * x + y * y + z * z <= limit
    } else {
        x.hypot(y).hypot(z) <= radius
    }
}

struct Query<'a> {
    axes: [usize; 3],
    vertical: Option<(&'a [[f64; 8]], bool)>,
    spheres: &'a [Sphere],
    limit: usize,
    pairs: Vec<[u32; 2]>,
}
impl Query<'_> {
    fn visit<const CROSS: bool>(
        &mut self,
        i: u32,
        a: Sphere,
        ids: &[u32],
        bounds: &[f64],
        axis: usize,
    ) -> Option<()> {
        if ids.is_empty() {
            return Some(());
        }
        let mid = ids.len() / 2;
        let j = ids[mid];
        let b = self.spheres[j as usize];
        if (CROSS || i < j)
            && touching(a, b)
            && potential_contact(self.vertical, i as usize, j as usize)
        {
            if self.pairs.len() >= self.limit {
                return None;
            }
            self.pairs.push([i, j]);
        }
        let delta = a[axis] - b[axis];
        let reach = a[3] + bounds[mid];
        let next = self.axes[axis];
        if delta <= reach {
            self.visit::<CROSS>(i, a, &ids[..mid], &bounds[..mid], next)?;
        }
        if delta >= -reach {
            self.visit::<CROSS>(i, a, &ids[mid + 1..], &bounds[mid + 1..], next)?;
        }
        Some(())
    }
}

fn invalid_sphere(s: &Sphere) -> bool {
    s[3] <= 0.0 || s.iter().any(|v| !v.is_finite() || v.abs() > f64::MAX / 2.0)
}

mod boundary;
mod exchange;
pub use boundary::{BoundaryScan, MotionPage, SpherePage};
mod ownership;
pub use exchange::IslandBudget;
pub use exchange::{ContactExchange, Inbox, SpherePages, SphereState};
pub use ownership::{validate_ownership, validate_routing};

fn potential_contact(vertical: Option<(&[[f64; 8]], bool)>, i: usize, j: usize) -> bool {
    let Some((rows, free_flight)) = vertical else {
        return true;
    };
    let (mut lo, mut hi) = (&rows[i], &rows[j]);
    if lo[1] > hi[1] {
        std::mem::swap(&mut lo, &mut hi);
    }
    // Without a bed clamp, a nondecreasing vertical gap is smallest at t = 0.
    if free_flight && hi[5] >= lo[5] && hi[7] >= lo[7] {
        let start = |r: &[f64; 8]| [r[0], r[1], r[2], r[3]];
        return touching(start(lo), start(hi));
    }
    let disk = |r: &[f64; 8]| [r[0], 0., r[2], r[3]];
    touching(disk(&rows[i]), disk(&rows[j]))
}

/// XYZR in metres. Reject invalid geometry and pair-budget overflow atomically.
pub fn overlaps(data: &[f64], limit: u32) -> Option<Vec<u32>> {
    let (spheres, tail) = data.as_chunks::<4>();
    if !tail.is_empty() {
        return None;
    }
    overlap_pairs(spheres, limit, None)
}

fn overlap_pairs(
    spheres: &[Sphere],
    limit: u32,
    vertical: Option<(&[[f64; 8]], bool)>,
) -> Option<Vec<u32>> {
    if spheres.len() > u32::MAX as usize
        || limit > u32::MAX / 2
        || spheres.iter().any(invalid_sphere)
    {
        return None;
    }
    // Small column checks need only a witness, not a search tree or a pair list.
    if limit == 0 && spheres.len() <= 16 {
        for (i, &a) in spheres.iter().enumerate() {
            if spheres[..i]
                .iter()
                .enumerate()
                .any(|(j, &b)| touching(a, b) && potential_contact(vertical, i, j))
            {
                return None;
            }
        }
        return Some(Vec::new());
    }
    let mut ids: Vec<_> = (0..spheres.len() as u32).collect();
    let mut bounds = vec![0.0; ids.len()];
    let axes = successors(spheres);
    build(&mut ids, &mut bounds, spheres, axes[2], &axes);
    let mut query = Query {
        axes,
        vertical,
        spheres,
        limit: limit as usize,
        pairs: Vec::new(),
    };
    for i in 0..spheres.len() as u32 {
        query.visit::<false>(i, spheres[i as usize], &ids, &bounds, axes[2])?;
    }
    query.pairs.sort_unstable();
    Some(query.pairs.into_flattened())
}

#[test]
fn zero_budget_matches_pair_query() {
    for n in 1..=17 {
        let mut data: Vec<_> = (0..n).flat_map(|i| [3. * i as f64, 0., 0., 1.]).collect();
        for offset in [0., 1., 1.5] {
            data[0] = offset;
            assert_eq!(
                overlaps(&data, 0).is_some(),
                overlaps(&data, 1).unwrap().is_empty()
            );
        }
    }
}

#[test]
fn spatial_v1() {
    for row in include_str!("../../../benchmarks/fixtures/spatial-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let (data, expected) = v[3..].split_at(v[0] as usize * 4);
        let actual = overlaps(data, v[1] as u32);
        if v[2] == 0.0 {
            assert!(actual.is_none());
        } else {
            assert_eq!(
                actual.unwrap(),
                expected.iter().map(|&x| x as u32).collect::<Vec<_>>()
            );
        }
    }
    assert!(overlaps(&[0.0; 3], 1).is_none());
    assert!(overlaps(&[f64::NAN, 0., 0., 1.], 1).is_none());
    assert!(overlaps(&[0., 0., 0., 1.].repeat(65536), 10).is_none());
}

/// A square root is one WASM instruction and rounds the same on every host.
/// hypot is a library call that took two thirds of a cloth tick. It remains for
/// squares that overflow or vanish.
pub(crate) fn span([x, y, z]: [f64; 3]) -> f64 {
    let square = x * x + y * y + z * z;
    if square.is_normal() {
        square.sqrt()
    } else {
        x.hypot(y).hypot(z)
    }
}

/// Correction in metres for a point crossing a fixed-radius sphere in relative coordinates.
/// Initial penetration is handled by the caller's endpoint contact pass.
pub fn sweep(start: [f64; 3], end: [f64; 3], radius: f64) -> Option<[f64; 3]> {
    sweep_hit(start, end, radius).map(|(_, delta)| delta)
}
fn sweep_hit(start: [f64; 3], end: [f64; 3], radius: f64) -> Option<(f64, [f64; 3])> {
    let r2 = radius * radius;
    if radius <= 0.0
        || r2 == 0.0
        || !r2.is_finite()
        || start.iter().chain(&end).any(|x| !x.is_finite())
    {
        return None;
    }
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let delta = std::array::from_fn(|i| end[i] - start[i]);
    let b = dot(start, delta);
    let c = dot(start, start) - r2;
    if !b.is_finite() || !c.is_finite() {
        return None;
    }
    if b >= 0.0 || c < -1e-12 * r2 {
        return Some((1., [0.; 3]));
    }
    // Compute the chord from closest approach. The quadratic discriminant
    // loses the radius when the starting distance dwarfs the sphere.
    let length = span(delta);
    if !length.is_finite() || length == 0. {
        return None;
    }
    let axis = delta.map(|v| v / length);
    let finish = dot(end, axis);
    let origin = if dot(end, end) < dot(start, start) {
        end
    } else {
        start
    };
    let projection = dot(origin, axis);
    let closest = std::array::from_fn(|i| origin[i] - projection * axis[i]);
    let chord2 = r2 - dot(closest, closest);
    if !chord2.is_finite() || !finish.is_finite() {
        return None;
    }
    if chord2 <= 0. {
        return Some((1., [0.; 3]));
    }
    let half = chord2.sqrt();
    if finish <= -half {
        return Some((1., [0.; 3]));
    }
    let entry = std::array::from_fn(|i| closest[i] - half * axis[i]);
    let depth = r2 - dot(entry, end);
    if !depth.is_finite() {
        return None;
    }
    let correction = entry.map(|v| v * (depth.max(0.) / r2));
    correction.iter().all(|v| v.is_finite()).then_some((
        ((-dot(start, axis) - half) / length).clamp(0., 1.),
        correction,
    ))
}

#[test]
fn sweep_v1() {
    for line in include_str!("../../../benchmarks/fixtures/sweep-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let result = sweep(
            v[..3].try_into().unwrap(),
            v[3..6].try_into().unwrap(),
            v[6],
        );
        if v[7] == 0.0 {
            assert!(result.is_none());
        } else {
            for (a, b) in result.unwrap().iter().zip(&v[8..]) {
                assert!((a - b).abs() < 1e-12);
            }
        }
    }
}

#[test]
fn exhaustive_integer_pairs() {
    for (n, mask) in (0..=64_u32).flat_map(|n| (0..8).map(move |mask| (n, mask))) {
        let scene: Vec<[i32; 4]> = (0..n as i32)
            .map(|i| {
                let mut row = [(i * 7) % 17 - 8, (i * i) % 11 - 5, i % 3, 1 + i % 4];
                for (k, v) in row[..3].iter_mut().enumerate() {
                    if mask & (1 << k) == 0 {
                        *v = 0;
                    }
                }
                row
            })
            .collect();
        let data: Vec<_> = scene.iter().flatten().copied().map(f64::from).collect();
        let mut expected = Vec::new();
        for (i, a) in scene.iter().enumerate() {
            for (j, b) in scene.iter().enumerate().skip(i + 1) {
                let squared: i32 = (0..3).map(|k| (a[k] - b[k]).pow(2)).sum();
                if squared <= (a[3] + b[3]).pow(2) {
                    expected.extend([i as u32, j as u32]);
                }
            }
        }
        let count = (expected.len() / 2) as u32;
        assert_eq!(overlaps(&data, count), Some(expected));
        if count > 0 {
            assert!(overlaps(&data, count - 1).is_none());
        }
    }
}

/// Snapshot plan: region count, one binary seed per region, then undirected
/// region index pairs. A seed activates its entire connected component.
pub fn wake_regions(words: &[u32]) -> Option<Vec<u32>> {
    let (&count, rest) = words.split_first()?;
    let (seeds, edges) = rest.split_at_checked(count as usize)?;
    let (pairs, tail) = edges.as_chunks::<2>();
    if !tail.is_empty() || seeds.iter().any(|&s| s > 1) {
        return None;
    }
    let labels = components(count, pairs)?;
    let mut active = seeds.to_vec();
    for (&label, &seed) in labels.iter().zip(seeds) {
        active[label as usize] |= seed;
    }
    Some(labels.iter().map(|&id| active[id as usize]).collect())
}

fn components(count: u32, pairs: &[[u32; 2]]) -> Option<Vec<u32>> {
    let mut parent: Vec<u32> = (0..count).collect();
    let mut size = vec![1u32; count as usize];
    fn root(parent: &mut [u32], mut i: u32) -> u32 {
        while parent[i as usize] != i {
            let next = parent[i as usize];
            parent[i as usize] = parent[next as usize];
            i = parent[i as usize];
        }
        i
    }
    for &[a, b] in pairs {
        if a >= count || b >= count {
            return None;
        }
        let mut x = root(&mut parent, a);
        let mut y = root(&mut parent, b);
        if x == y {
            continue;
        }
        if size[x as usize] < size[y as usize] {
            std::mem::swap(&mut x, &mut y);
        }
        parent[y as usize] = x;
        size[x as usize] += size[y as usize];
    }
    for i in 0..count {
        parent[i as usize] = root(&mut parent, i);
    }
    Some(parent)
}

#[test]
fn wake_v1() {
    for row in include_str!("../../../benchmarks/fixtures/wake-v1.txt").lines() {
        let v: Vec<u32> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let (input, expected) = v[2..].split_at(v[0] as usize);
        assert_eq!(
            wake_regions(input).as_deref(),
            (v[1] == 1).then_some(expected)
        );
    }
    let n = 65536;
    let mut chain = vec![0; n + 1];
    chain[0] = n as u32;
    chain[n] = 1;
    for i in 1..n as u32 {
        chain.extend([i - 1, i]);
    }
    assert_eq!(wake_regions(&chain).unwrap(), vec![1; n]);
}

#[test]
fn all_four_region_graphs() {
    let edges = [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)];
    for graph in 0..64 {
        for seeds in 0u32..16 {
            let mut words = vec![4];
            words.extend((0..4).map(|i| (seeds >> i) & 1u32));
            let mut expected = words[1..].to_vec();
            for (i, &(a, b)) in edges.iter().enumerate() {
                if graph & (1 << i) != 0 {
                    words.extend([a as u32, b as u32]);
                }
            }
            // Independent synchronous propagation. A simple path has at most three edges.
            for _ in 0..3 {
                let prior = expected.clone();
                for (i, &(a, b)) in edges.iter().enumerate() {
                    if graph & (1 << i) != 0 {
                        expected[a] |= prior[b];
                        expected[b] |= prior[a];
                    }
                }
            }
            assert_eq!(wake_regions(&words).unwrap(), expected);
        }
    }
}

/// Candidate pairs over one unedited free-flight tick. Each XYZR row
/// also supplies velocity XYZ and signed vertical acceleration (SI).
/// A start-centred sphere covers the path by the triangle inequality.
/// Outward rounding protects the displacement bound at each operation.
pub fn motion_pairs(data: &[f64], hz: u32, limit: u32) -> Option<Vec<u32>> {
    let (rows, tail) = data.as_chunks::<8>();
    if !tail.is_empty() {
        return None;
    }
    overlaps(&motion_bounds(rows, hz)?.into_flattened(), limit)
}

/// Vertical travel cannot close a gap between disjoint horizontal footprints.
pub(crate) fn vertical_clear(data: &[f64], hz: u32, free_flight: bool) -> Option<()> {
    let (rows, tail) = data.as_chunks::<8>();
    if !tail.is_empty() || rows.iter().any(|r| r[4] != 0. || r[6] != 0.) {
        return None;
    }
    overlap_pairs(&motion_bounds(rows, hz)?, 0, Some((rows, free_flight)))?;
    Some(())
}

#[test]
fn vertical_clear_requires_the_same_pair() {
    for n in [3, 16, 17, 64] {
        let mut rows: Vec<_> = (0..n)
            .map(|i| [0., 10. * i as f64, 0., 0.5, 0., 0., 0., 0.])
            .collect();
        rows[1] = [0., 2., 0., 0.5, 0., -3., 0., 0.];
        rows[0][5] = -3.;
        assert!(vertical_clear(rows.as_flattened(), 1, true).is_some());
        assert!(vertical_clear(rows.as_flattened(), 1, false).is_none());
        rows[1][1] = 1.;
        assert!(vertical_clear(rows.as_flattened(), 1, true).is_none());
        rows[0][5] = 0.;
        rows[1] = [1.25, 2., 0., 0.5, 0., -4., 0., 0.];
        assert!(vertical_clear(rows.as_flattened(), 1, true).is_some());
        rows[1][0] = 1.;
        assert!(vertical_clear(rows.as_flattened(), 1, true).is_none());
    }
}

#[test]
fn vertical_clear_rejects_invalid_envelopes() {
    let mut row = [0., 1., 0., 0.2, 0., f64::MAX, 0., 0.];
    assert!(vertical_clear(&row, 1, true).is_none());
    row[5] = 0.;
    row[4] = 1.;
    assert!(vertical_clear(&row, 1, true).is_none());
}

fn motion_bounds(rows: &[[f64; 8]], hz: u32) -> Option<Vec<Sphere>> {
    if hz == 0 {
        return None;
    }
    let dt = (1. / f64::from(hz)).next_up();
    let mut envelopes = Vec::with_capacity(rows.len());
    for &[x, y, z, r, vx, vy, vz, g] in rows {
        if r <= 0. || ![r, vx, vy, vz, g].iter().all(|v| v.is_finite()) {
            return None;
        }
        let mut reach = r;
        for speed in [vx, vy, vz] {
            if speed != 0. {
                reach = (reach + (speed.abs() * dt).next_up()).next_up();
            }
        }
        if g != 0. {
            let dv = (g.abs() * dt).next_up();
            reach = (reach + ((dv * 0.5).next_up() * dt).next_up()).next_up();
        }
        envelopes.push([x, y, z, reach]);
    }
    Some(envelopes)
}

#[test]
fn motion_wake_v1() {
    for row in include_str!("../../../benchmarks/fixtures/motion-wake-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let (input, output) = v[5..].split_at(v[2] as usize * 8);
        let expected: Vec<_> = output.iter().map(|&x| x as u32).collect();
        assert_eq!(expected.len(), v[3] as usize * 2);
        assert_eq!(
            motion_pairs(input, v[0] as u32, v[1] as u32),
            (v[4] == 1.).then_some(expected)
        );
    }
    assert!(motion_pairs(&[0.; 7], 1, 0).is_none());
    assert!(motion_pairs(&[f64::MAX; 8], 1, 0).is_none());
}

#[test]
fn motion_sample_oracle() {
    // Two spheres of radius 1/4 m. Scale positions by 512 so all samples,
    // including exact tangencies, can be checked with integer arithmetic.
    let mut hits = 0;
    for x in -5_i64..=5 {
        for vx in -4_i64..=4 {
            for vy in -3_i64..=3 {
                for g in [-8_i64, 0, 8] {
                    let intersects = (0..=16).any(|t| {
                        let dx = x * 512 + vx * t * 32;
                        let dy = 512 + vy * t * 32 + g * t * t;
                        dx * dx + dy * dy <= 256 * 256
                    });
                    if intersects {
                        hits += 1;
                        let mut data = vec![0., 0., 0., 0.25, 0., 0., 0., 0.];
                        data.extend([x as f64, 1., 0., 0.25, vx as f64, vy as f64, 0., g as f64]);
                        assert_eq!(motion_pairs(&data, 1, 1).unwrap(), [0, 1]);
                        let rows = data.as_chunks::<8>().0;
                        let a = MotionPage::new(5, 3, 1, &rows[..1]).unwrap();
                        let b = MotionPage::new(5, 7, 1, &rows[1..]).unwrap();
                        assert_eq!(MotionPage::candidates(5, 1, &[a, b], 1).unwrap(), [[3, 7]]);
                        let found = a.dependencies((&[9], &rows[..1]), &b, (&[4], &rows[1..]), 1);
                        assert_eq!(found.unwrap(), [[4, 9]]);
                    }
                }
            }
        }
    }
    assert!(hits > 0);
}

/// Resident boundary handoff. Region and body counts, seed flags, rows
/// [old generation, old region, new generation, new region], then sorted
/// unique body-index pairs. Output flags followed by one owner per pair.
pub fn route_regions(words: &[u32]) -> Option<Vec<u32>> {
    let &[regions, count, ref rest @ ..] = words else {
        return None;
    };
    let (seeds, rest) = rest.split_at_checked(regions as usize)?;
    let (rows, edges) = rest.split_at_checked((count as usize).checked_mul(4)?)?;
    let bodies = rows.as_chunks::<4>().0;
    let (pairs, tail) = edges.as_chunks::<2>();
    if !tail.is_empty() || seeds.iter().any(|&seed| seed > 1) {
        return None;
    }
    let mut seen = std::collections::HashSet::new();
    let mut graph = vec![regions];
    graph.extend_from_slice(seeds);
    for &[id, from, next, to] in bodies {
        if id == 0 || id != next || !seen.insert(id) || from >= regions || to >= regions {
            return None;
        }
        if from != to {
            graph[1 + from as usize] = 1;
            graph[1 + to as usize] = 1;
        }
    }
    let mut owners = Vec::with_capacity(pairs.len());
    let mut previous = None;
    for &[a, b] in pairs {
        if a >= b || b >= count || previous >= Some([a, b]) {
            return None;
        }
        previous = Some([a, b]);
        let x = bodies[a as usize];
        let y = bodies[b as usize];
        graph.extend([x[3], y[3]]);
        owners.push(if x[0] < y[0] { x[3] } else { y[3] });
    }
    let mut result = wake_regions(&graph)?;
    result.extend(owners);
    Some(result)
}

#[test]
fn handoff_v1() {
    for line in include_str!("../../../benchmarks/fixtures/handoff-v1.txt").lines() {
        let v: Vec<u32> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let (words, expected) = v[2..].split_at(v[0] as usize);
        assert_eq!(
            route_regions(words).as_deref(),
            (v[1] == 1).then_some(expected)
        );
    }
}

#[test]
fn exhaustive_three_body_handoff() {
    // Each body's old and new region independently ranges over 0..3.
    // Generations deliberately disagree with row order.
    let ids = [30, 10, 20];
    let edges = [(0, 1), (0, 2), (1, 2)];
    for assignment in 0..729u32 {
        let old = [1, 3, 9].map(|stride| assignment / stride % 3);
        let new = [27, 81, 243].map(|stride| assignment / stride % 3);
        for mask in 0..8 {
            for seeds in 0..8u32 {
                let mut active = [seeds & 1, seeds >> 1 & 1, seeds >> 2];
                let mut input = vec![3, 3];
                input.extend(active);
                for i in 0..3 {
                    input.extend([ids[i], old[i], ids[i], new[i]]);
                    if old[i] != new[i] {
                        active[old[i] as usize] = 1;
                        active[new[i] as usize] = 1;
                    }
                }
                let mut owners = Vec::new();
                // Explicit reachability matrix, independent of union-find.
                let mut reach = [1u32, 2, 4];
                for (bit, (a, b)) in edges.into_iter().enumerate() {
                    if mask & (1 << bit) == 0 {
                        continue;
                    }
                    input.extend([a as u32, b as u32]);
                    owners.push(new[if ids[a] < ids[b] { a } else { b }]);
                    reach[new[a] as usize] |= 1 << new[b];
                    reach[new[b] as usize] |= 1 << new[a];
                }
                let awake = active[0] | active[1] << 1 | active[2] << 2;
                for k in 0..3 {
                    for i in 0..3 {
                        if reach[i] & (1 << k) != 0 {
                            reach[i] |= reach[k];
                        }
                    }
                }
                let mut expected = reach.map(|r| u32::from(r & awake != 0)).to_vec();
                expected.extend(owners);
                assert_eq!(route_regions(&input), Some(expected), "{input:?}");
            }
        }
    }
}

/// Relative linear trajectory with a positive, linearly interpolated radius.
pub fn sweep_radius(input: [f64; 8]) -> Option<[f64; 3]> {
    let [x, y, z, u, v, w, r0, r1] = input;
    if !r0.is_normal() || r0 <= 0. || !r1.is_normal() || r1 <= 0. {
        return None;
    }
    // Scaling p(t) by r1/r(t) traces the same segment in a new parameter
    // s = t*r1/r(t). The endpoint and correction remain in metres.
    let scale = r1 / r0;
    if !scale.is_normal() {
        return None;
    }
    sweep([x * scale, y * scale, z * scale], [u, v, w], r1)
}

#[test]
fn sweep_radius_v1() {
    for row in include_str!("../../../benchmarks/fixtures/sweep-radius-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        assert_eq!(v.len(), 12);
        let result = sweep_radius(v[..8].try_into().unwrap());
        assert_eq!(result.is_some(), v[8] == 1.);
        if let Some(actual) = result {
            for (a, b) in actual.iter().zip(&v[9..]) {
                assert!((a - b).abs() < 1e-12);
            }
        }
    }
}

/// Relative displacement, outward projection (metres), Coulomb coefficient.
pub fn friction(input: [f64; 7]) -> Option<[f64; 3]> {
    let [x, y, z, a, b, c, mu] = input;
    if mu < 0. || !input.iter().all(|v| v.is_finite()) {
        return None;
    }
    let depth = span([a, b, c]);
    if depth == 0. || mu == 0. {
        return Some([0.; 3]);
    }
    let [i, j, k] = [a, b, c].map(|v| v / depth);
    let normal = x * i + y * j + z * k;
    let tangent = [x - normal * i, y - normal * j, z - normal * k];
    let slip = span(tangent);
    if !depth.is_finite() || !slip.is_finite() {
        return None;
    }
    if slip == 0. {
        return Some([0.; 3]);
    }
    Some(tangent.map(|v| -v * (mu * depth / slip).min(1.)))
}

#[test]
fn friction_v1() {
    for row in include_str!("../../../benchmarks/fixtures/friction-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        assert_eq!(v.len(), 11);
        let result = friction(v[..7].try_into().unwrap());
        assert_eq!(result.is_some(), v[7] == 1.);
        if let Some(actual) = result {
            for (a, b) in actual.iter().zip(&v[8..]) {
                assert!((a - b).abs() < 1e-12);
            }
        }
    }
}

/// Effective sphere radius then triangles relative to the sphere center, in metres.
pub fn surface_depth(input: &[f64]) -> Option<f64> {
    let (&radius, rows) = input.split_first()?;
    if radius <= 0.
        || rows.is_empty()
        || !rows.len().is_multiple_of(9)
        || !input.iter().all(|x| x.is_finite())
    {
        return None;
    }
    type V = [f64; 3];
    let dot = |a: V, b: V| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let sub = |a: V, b: V| -> V { std::array::from_fn(|i| a[i] - b[i]) };
    let cross = |[x, y, z]: V, [u, v, w]: V| [y * w - z * v, z * u - x * w, x * v - y * u];
    let mut nearest = radius;
    for row in rows.as_chunks::<9>().0 {
        let [a, b, c]: [V; 3] = row.as_chunks::<3>().0.try_into().unwrap();
        let n = cross(sub(b, a), sub(c, a));
        let norm = span(n);
        if !norm.is_finite() {
            return None;
        }
        let mut inside = norm > 0.;
        for (p, q) in [(a, b), (b, c), (c, a)] {
            let edge = sub(q, p);
            let side = dot(cross(p, q), n);
            if !side.is_finite() {
                return None;
            }
            inside &= side >= 0.;
            let length2 = dot(edge, edge);
            let t = if length2 == 0. {
                0.
            } else {
                (-dot(p, edge) / length2).clamp(0., 1.)
            };
            let [x, y, z] = sub(p, edge.map(|x| -t * x));
            let distance = span([x, y, z]);
            if !distance.is_finite() {
                return None;
            }
            nearest = nearest.min(distance);
        }
        if inside {
            nearest = nearest.min(dot(a, n.map(|x| x / norm)).abs());
        }
    }
    Some(radius - nearest)
}

#[test]
fn surface_depth_v1() {
    for row in include_str!("../../../benchmarks/fixtures/surface-depth-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        assert!((surface_depth(&v[..10]).unwrap_or(-1.) - v[10]).abs() < 1e-12);
    }
    assert!(surface_depth(&[1.; 9]).is_none());
    assert!(surface_depth(&[f64::NAN; 10]).is_none());
}

/// Sweep the material point beneath the initial sphere center, then distribute
/// its normal correction with inverse-mass weighted barycentric gradients.
pub fn face_sweep(row: [f64; 23]) -> Option<[f64; 9]> {
    let [r0, r1, wa, wb, wc, ..] = row;
    if !row.iter().all(|x| x.is_finite()) || r0 <= 0. || r1 <= 0. || wa.min(wb).min(wc) < 0. {
        return None;
    }
    let mut current = row;
    let mut total = face_projection(&row, false)?;
    if total == [0.; 9] {
        return Some(total);
    }
    for _ in 0..4 {
        for i in 0..9 {
            current[14 + i] = row[14 + i] + total[i];
        }
        let correction = face_projection(&current, true)?;
        if correction == [0.; 9] {
            break;
        }
        for i in 0..9 {
            total[i] += correction[i];
        }
    }
    total.iter().all(|x| x.is_finite()).then_some(total)
}

fn face_projection(row: &[f64; 23], endpoint: bool) -> Option<[f64; 9]> {
    let [r0, r1, wa, wb, wc, ..] = *row;
    let w = [wa, wb, wc];
    let points = row[5..].as_chunks::<3>().0;
    let face = if endpoint { &points[3..] } else { &points[..3] };
    let cross = |a: [f64; 3], b: [f64; 3]| {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    };
    let mut weights = [0.; 3];
    let edge = |j: usize| std::array::from_fn(|k| face[j][k] - face[0][k]);
    let n = cross(edge(1), edge(2));
    let dot = |v: [f64; 3]| v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
    let area = dot(n);
    if !area.is_finite() {
        return None;
    }
    if area == 0. {
        return Some([0.; 9]);
    }
    for (i, x) in weights.iter_mut().enumerate() {
        *x = dot(cross(face[(i + 1) % 3], face[(i + 2) % 3])) / area;
        if !x.is_finite() {
            return None;
        }
        if *x < -32. * f64::EPSILON {
            return Some([0.; 9]);
        }
    }
    // Snap roundoff on shared edges. Vertex contacts have their own sweep.
    for x in &mut weights {
        if x.abs() <= 32. * f64::EPSILON {
            *x = 0.;
        }
    }
    if weights.iter().filter(|&&x| x > 0.).count() < 2 {
        return Some([0.; 9]);
    }
    let sum = weights.iter().sum::<f64>();
    let weights = weights.map(|x| x / sum);
    let denom: f64 = weights.iter().zip(w).map(|(b, m)| b * b * m).sum();
    if denom == 0. {
        return Some([0.; 9]);
    }
    if !denom.is_finite() {
        return None;
    }
    let sample = |j: usize, k: usize| (0..3).map(|i| weights[i] * points[j + i][k]).sum::<f64>();
    let delta = if endpoint {
        let height = dot(face[0]) / area.sqrt();
        let depth = r1 - height.abs();
        if depth <= 0. {
            return Some([0.; 9]);
        }
        n.map(|x| x * height.signum() * depth / area.sqrt())
    } else {
        sweep_radius([
            sample(0, 0),
            sample(0, 1),
            sample(0, 2),
            sample(3, 0),
            sample(3, 1),
            sample(3, 2),
            r0,
            r1,
        ])?
    };
    if !endpoint && delta == [0.; 3] {
        return face_projection(row, true);
    }
    let result: [f64; 9] =
        std::array::from_fn(|i| delta[i % 3] * weights[i / 3] * w[i / 3] / denom);
    result.iter().all(|x| x.is_finite()).then_some(result)
}

/// Project ordered sphere contacts with the revision 27 endpoint pass.
pub fn cloth_endpoint_batch(input: &[f64]) -> Option<Vec<f64>> {
    face_batch(input, true)
}

/// Sweep ordered cloth faces against a moving sphere.
pub fn cloth_face_batch(input: &[f64]) -> Option<Vec<f64>> {
    face_batch(input, false)
}

fn face_batch(input: &[f64], endpoint: bool) -> Option<Vec<f64>> {
    if input.len() < 6 || !input.iter().all(|v| v.is_finite()) {
        return None;
    }
    let n = input[0] as usize;
    if n < 3 || n > (input.len() - 6) / 7 || n as f64 != input[0] {
        return None;
    }
    let (inverse, rest) = input[6..].split_at(n);
    let (before, rest) = rest.split_at(3 * n);
    let (current, faces) = rest.split_at(3 * n);
    if inverse.iter().any(|&v| v < 0.) || faces.is_empty() || !faces.len().is_multiple_of(3) {
        return None;
    }
    let mut out = current.to_vec();
    let mut row = [0.; 23];
    row[..2].copy_from_slice(&input[1..3]);
    for _ in 0..if endpoint { 8 } else { 1 } {
        let mut changed = false;
        for face in faces.as_chunks::<3>().0 {
            let mut indices = [0; 3];
            for (j, &value) in face.iter().enumerate() {
                let i = value as usize;
                if i >= n || i as f64 != value || indices[..j].contains(&i) {
                    return None;
                }
                indices[j] = i;
                row[2 + j] = inverse[i];
                for k in 0..3 {
                    row[5 + 3 * j + k] = before[3 * i + k];
                    row[14 + 3 * j + k] = out[3 * i + k] - input[3 + k];
                }
            }
            let correction = if endpoint {
                face_endpoint(row)
            } else {
                face_sweep(row)
            }?;
            changed |= correction.iter().any(|x| x.abs() > 1e-9);
            for (j, i) in indices.into_iter().enumerate() {
                for k in 0..3 {
                    out[3 * i + k] += correction[3 * j + k];
                }
            }
        }
        if !changed {
            break;
        }
    }
    if !out.iter().all(|x| x.is_finite()) {
        return None;
    }
    Some(out)
}

/// Endpoint-only projection for an interior face or its closest segment.
pub fn face_endpoint(row: [f64; 23]) -> Option<[f64; 9]> {
    if !row.iter().all(|x| x.is_finite()) || row[1] <= 0. || row[2..5].iter().any(|&x| x < 0.) {
        return None;
    }
    let delta = face_projection(&row, true)?;
    if delta != [0.; 9] {
        return Some(delta);
    }
    let points = row[14..].as_chunks::<3>().0;
    let mut nearest = row[1];
    let mut correction = [0.; 9];
    for (i, j) in [(0, 1), (1, 2), (2, 0)] {
        let p = points[i];
        let d: [f64; 3] = std::array::from_fn(|k| points[j][k] - p[k]);
        let dot = |a: [f64; 3]| a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
        let len2 = dot(d);
        let t = if len2 == 0. {
            0.
        } else {
            (-dot(p) / len2).clamp(0., 1.)
        };
        let q: [f64; 3] = std::array::from_fn(|k| p[k] + t * d[k]);
        let r = span(q);
        if !r.is_finite() {
            return None;
        }
        if r >= nearest {
            continue;
        }
        let denom = (1. - t) * (1. - t) * row[i + 2] + t * t * row[j + 2];
        if denom == 0. {
            continue;
        }
        if r == 0. || !denom.is_finite() {
            return None;
        }
        nearest = r;
        correction.fill(0.);
        for (v, b) in [(i, 1. - t), (j, t)] {
            for k in 0..3 {
                correction[3 * v + k] = q[k] / r * (row[1] - r) * b * row[v + 2] / denom;
            }
        }
    }
    correction
        .iter()
        .all(|x| x.is_finite())
        .then_some(correction)
}

#[test]
fn endpoint_edge() {
    let mut row = [0.; 23];
    row[1..5].copy_from_slice(&[1., 1., 1., 1.]);
    row[14..].copy_from_slice(&[-1., 0.5, 0., 1., 0.5, 0., 0., 2., 0.]);
    assert_eq!(
        face_endpoint(row),
        Some([0., 0.5, 0., 0., 0.5, 0., 0., 0., 0.])
    );
    let mut centered = row;
    centered[15] = 0.;
    centered[18] = 0.;
    centered[20] = 2.;
    centered[21] = 0.;
    assert!(face_endpoint(centered).is_none());
    row[2] = 0.;
    assert_eq!(
        face_endpoint(row),
        Some([0., 0., 0., 0., 1., 0., 0., 0., 0.])
    );
    row[3] = 0.;
    row[4] = 0.;
    assert_eq!(face_endpoint(row), Some([0.; 9]));
}

#[test]
fn face_sweep_v1() {
    for line in include_str!("../../../benchmarks/fixtures/face-sweep-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|s| s.parse().unwrap())
            .collect();
        assert_eq!(v.len(), 33);
        let result = face_sweep(v[..23].try_into().unwrap());
        assert_eq!(result.is_some(), v[23] == 1.);
        if let Some(out) = result {
            for (a, b) in out.iter().zip(&v[24..]) {
                assert!((a - b).abs() < 1e-12);
            }
        }
    }
}

#[test]
fn face_pin() {
    let row = [
        1., 1., 0., 1., 1., -3., -3., 2., 3., -3., 2., 0., 6., 2., -3., -3., -2., 3., -3., -2., 0.,
        6., -2.,
    ];
    let delta = face_sweep(row).unwrap();
    assert_eq!(&delta[..3], &[0.; 3]);
    assert!(delta[5] >= 4.5 && delta[8] >= 4.5);
}

#[test]
fn oblique_face_entry() {
    let row = [
        1., 1., 1., 1., 1., -3., -3., 2., 3., -3., 2., 0., 6., 2., -2.8, -3., -2., 3.2, -3., -2.,
        0.2, 6., -2.,
    ];
    let correction = face_sweep(row).unwrap();
    assert!(correction[0] > 0.);
    assert!(correction[2] >= 3. - 1e-12);
}

/// Vertex count followed by oriented triples. Preserve winding and vertex IDs.
pub fn cloth_faces(input: &[u32]) -> Option<Vec<u32>> {
    let (&count, ids) = input.split_first()?;
    if !(3..=4225).contains(&count)
        || !(3..=8192 * 3).contains(&ids.len())
        || !ids.len().is_multiple_of(3)
    {
        return None;
    }
    let mut faces = ids.as_chunks::<3>().0.to_vec();
    let mut seen = std::collections::BTreeSet::new();
    for face in &mut faces {
        let mut key = *face;
        key.sort_unstable();
        if key[2] >= count || key[0] == key[1] || key[1] == key[2] || !seen.insert(key) {
            return None;
        }
        let first = face.iter().position(|&v| v == key[0])?;
        face.rotate_left(first);
    }
    faces.sort_unstable();
    Some(faces.into_flattened())
}

#[test]
fn cloth_faces_v1() {
    for line in include_str!("../../../benchmarks/fixtures/cloth-faces-v1.txt").lines() {
        let v: Vec<u32> = line
            .split_whitespace()
            .map(|s| s.parse().unwrap())
            .collect();
        let (input, expected) = v[2..].split_at(v[0] as usize);
        assert_eq!(
            cloth_faces(input).as_deref(),
            (v[1] == 1).then_some(expected)
        );
    }
}

/// One ordered distance projection pass. N, N XYZ triples, N inverse masses,
/// then (i, j, rest distance, stiffness) rows. Return only the updated XYZ.
pub fn cloth_project(input: &[f64]) -> Option<Vec<f64>> {
    project_pass(input, false)
}
/// Like cloth_project, with N (pinned index or -1, reach metres) pairs after masses.
pub fn cloth_reach(input: &[f64]) -> Option<Vec<f64>> {
    project_pass(input, true)
}
fn project_pass(input: &[f64], limits: bool) -> Option<Vec<f64>> {
    let (&count, data) = input.split_first()?;
    if !(2.0..=4225.).contains(&count) || count.fract() != 0. || !data.iter().all(|x| x.is_finite())
    {
        return None;
    }
    let n = count as usize;
    let (xyz, tail) = data.split_at_checked(3 * n)?;
    let (inv, rows) = tail.split_at_checked(n)?;
    let (bounds, rows) = rows.split_at_checked(if limits { 2 * n } else { 0 })?;
    if inv.iter().any(|w| *w < 0.) || rows.is_empty() || !rows.len().is_multiple_of(4) {
        return None;
    }
    let mut p = xyz.to_vec();
    relax(
        &mut p,
        inv,
        limits.then_some(bounds),
        &constraints(n, rows)?,
    )?;
    Some(p)
}

/// Vertex pair with a rest distance and stiffness.
pub type Constraint = ([usize; 2], f64, f64);

/// Checked (i, j, rest distance, stiffness) rows for [`relax`].
pub fn constraints(count: usize, rows: &[f64]) -> Option<Vec<Constraint>> {
    let row = |&[a, b, rest, k]: &[f64; 4]| {
        let known = |x: f64| (0.0..count as f64).contains(&x) && x.fract() == 0.;
        (a != b
            && rest >= 0.
            && rest.is_finite()
            && (0.0..=1.).contains(&k)
            && known(a)
            && known(b))
        .then_some(([a as usize, b as usize], rest, k))
    };
    rows.as_chunks::<4>().0.iter().map(row).collect()
}

/// One ordered distance pass in place, after optional reach limits. Inverse
/// masses must be finite and nonnegative, one per xyz triple.
pub fn relax(
    p: &mut [f64],
    inv: &[f64],
    limits: Option<&[f64]>,
    rows: &[Constraint],
) -> Option<()> {
    if let Some(bounds) = limits {
        crate::fabric::limit_reach(p, inv, bounds)?;
    }
    let points = p.as_chunks_mut::<3>().0;
    for &([i, j], rest, k) in rows {
        let sum = inv[i] + inv[j];
        if sum == 0. || k == 0. {
            continue;
        }
        let [from, to] = [points[i], points[j]];
        let mut diff: [f64; 3] = std::array::from_fn(|axis| to[axis] - from[axis]);
        let r = span(diff);
        if r == 0. {
            diff[2] = 1.;
        }
        let divisor = if r == 0. { sum } else { r * sum };
        if !divisor.is_finite() || divisor == 0. {
            return None;
        }
        let scale = k * (r - rest) / divisor;
        let [a, b] = [scale * inv[i], scale * inv[j]];
        points[i] = std::array::from_fn(|axis| from[axis] + diff[axis] * a);
        points[j] = std::array::from_fn(|axis| to[axis] - diff[axis] * b);
    }
    p.iter().all(|x| x.is_finite()).then_some(())
}

#[test]
fn cloth_project_v1() {
    for line in include_str!("../../../benchmarks/fixtures/cloth-project-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|s| s.parse().unwrap())
            .collect();
        let (input, expected) = v[2..].split_at(v[0] as usize);
        assert_eq!(expected.len(), v[1] as usize);
        assert_eq!(
            cloth_project(input).as_deref(),
            (!expected.is_empty()).then_some(expected)
        );
    }
    assert!(cloth_project(&[f64::NAN; 13]).is_none());
}

/// Interior contact with a translating triangle. The two vertex samples
/// are relative to corner A at their respective times. AB and AC are fixed.
/// Return the world-space correction on the free vertex, preserving slip.
pub fn translating_face(input: [f64; 13]) -> Option<[f64; 3]> {
    translating_face_hit(input).map(|(_, delta)| delta)
}
fn translating_face_hit(input: [f64; 13]) -> Option<(f64, [f64; 3])> {
    let radius = input[0];
    if radius <= 0. || !input.iter().all(|v| v.is_finite()) {
        return None;
    }
    let [start, end, ab, ac]: [[f64; 3]; 4] = input[1..].as_chunks::<3>().0.try_into().ok()?;
    let cross =
        |[x, y, z]: [f64; 3], [a, b, c]: [f64; 3]| [y * c - z * b, z * a - x * c, x * b - y * a];
    let n = cross(ab, ac);
    let norm = span(n);
    if !norm.is_finite() {
        return None;
    }
    if norm == 0. {
        return Some((1., [0.; 3]));
    }
    let unit = n.map(|v| v / norm);
    let dot = |v: [f64; 3]| v[0] * unit[0] + v[1] * unit[1] + v[2] * unit[2];
    let h0 = dot(start);
    let h1 = dot(end);
    if !h0.is_finite() || !h1.is_finite() {
        return None;
    }
    let side = if h0 == 0. { h1.signum() } else { h0.signum() };
    let gap = radius - side * h1;
    if gap <= 0. {
        return Some((1., [0.; 3]));
    }
    // For initial overlap evaluate the endpoint instead of extrapolating.
    let t = if h0.abs() < radius {
        1.
    } else {
        let travel = h0.abs() - side * h1;
        if !travel.is_finite() || travel <= 0. {
            return None;
        }
        (h0.abs() - radius) / travel
    };
    let p = std::array::from_fn(|k| start[k] * (1. - t) + end[k] * t);
    let b = dot(cross(p, ac)) / norm;
    let c = dot(cross(ab, p)) / norm;
    if !b.is_finite() || !c.is_finite() || !gap.is_finite() {
        return None;
    }
    if b < 0. || c < 0. || b + c > 1. {
        return Some((1., [0.; 3]));
    }
    Some((t, unit.map(|x| x * side * gap)))
}

#[test]
fn translating_face_crossing() {
    let mut row = [
        0.02, 0.25, 0.25, 0.1, 0.5, 0.25, -0.1, 1., 0., 0., 0., 1., 0.,
    ];
    let correction = translating_face(row).unwrap();
    assert_eq!(&correction[..2], &[0., 0.]);
    assert!((correction[2] - 0.12).abs() < 1e-12);
    row[1] = 2.;
    assert_eq!(translating_face(row), Some([0.; 3]));
    row[0] = 0.;
    assert_eq!(translating_face(row), None);
}

/// Earliest entry into a translating triangle thickened by a ball.
/// Each finite edge contributes a cylinder and each corner a sphere.
pub fn translating_triangle(input: [f64; 13]) -> Option<[f64; 3]> {
    let mut best = translating_face_hit(input)?;
    let [start, end, b, c]: [[f64; 3]; 4] = input[1..].as_chunks::<3>().0.try_into().ok()?;
    let sub = |a: [f64; 3], b: [f64; 3]| std::array::from_fn::<_, 3, _>(|k| a[k] - b[k]);
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let a = [0.; 3];
    for (p, q, opposite) in [(a, b, c), (b, c, a), (c, a, b)] {
        let u = sub(start, p);
        let v = sub(end, p);
        let corner = sweep_hit(u, v, input[0])?;
        if corner.0 < best.0 {
            best = corner;
        }
        let edge = sub(q, p);
        let length = span(edge);
        if !length.is_finite() {
            return None;
        }
        if length == 0. {
            continue;
        }
        let axis = edge.map(|x| x / length);
        let (s0, s1) = (dot(u, axis), dot(v, axis));
        let radial = |x, h: f64| sub(x, axis.map(|k| h * k));
        // A sweep skips initial penetration. The clamped point is closest
        // on this segment. Its normal supports the entire triangle only
        // when the remaining corner is also behind its tangent plane.
        let along = s0.clamp(0., length);
        let offset = radial(u, along);
        let distance = span(offset);
        if distance > 0.
            && distance < input[0]
            && dot(offset, radial(sub(opposite, p), along)) <= 0.
        {
            let normal = offset.map(|x| x / distance);
            let deficit = input[0] - dot(normal, radial(v, along));
            if !deficit.is_finite() {
                return None;
            }
            return Some(normal.map(|x| x * deficit.max(0.)));
        }
        let hit = sweep_hit(radial(u, s0), radial(v, s1), input[0])?;
        let axial = (1. - hit.0) * s0 + hit.0 * s1;
        if hit.0 < best.0 && (0.0..=length).contains(&axial) {
            best = hit;
        }
    }
    Some(best.1)
}

#[test]
fn translating_face_boundary() {
    let mut row = [
        0.05, 0.5, -0.03, 0.1, 0.5, -0.03, -0.1, 1., 0., 0., 0., 1., 0.,
    ];
    assert_eq!(translating_face(row), Some([0.; 3]));
    let d = translating_triangle(row).unwrap();
    assert!(d[0].abs() < 1e-12 && (d[1] + 0.0672).abs() < 1e-12 && (d[2] - 0.0896).abs() < 1e-12);
    row[1] = -0.2;
    row[4] = -0.2;
    assert_eq!(translating_triangle(row), Some([0.; 3]));
    row[1] = -0.018;
    row[4] = -0.018;
    row[2] = -0.024;
    row[5] = -0.024;
    let d = translating_triangle(row).unwrap();
    assert!(
        (d[0] + 0.04032).abs() < 1e-12
            && (d[1] + 0.05376).abs() < 1e-12
            && (d[2] - 0.0896).abs() < 1e-12
    );
}

#[test]
fn translating_face_first_entry() {
    // Parallel to the plane, crossing two edges. The first (AC) stops X
    // travel at -0.05 m, even when the final projection is inside the face.
    for end in [0.25, 1.2] {
        let mut row = [0.05, -0.2, 0.25, 0., end, 0.25, 0., 1., 0., 0., 0., 1., 0.];
        for _ in 0..2 {
            let [x, y, z] = translating_triangle(row).unwrap();
            assert!((x + end + 0.05).abs() < 1e-12 && y.abs() < 1e-12 && z.abs() < 1e-12);
            row.swap(7, 10);
            row.swap(8, 11);
        }
    }
    let tangent = [
        0.05, 0.5, -0.05, 0.1, 0.5, -0.05, -0.1, 1., 0., 0., 0., 1., 0.,
    ];
    assert_eq!(translating_triangle(tangent), Some([0.; 3]));
}

#[test]
fn translating_face_initial_boundary() {
    let mut edge = [
        0.05, 0.4, -0.018, 0.024, 0.6, -0.018, 0.024, 1., 0., 0., 0., 1., 0.,
    ];
    let [x, y, z] = translating_triangle(edge).unwrap();
    assert!(x.abs() < 1e-12 && (y + 0.012).abs() < 1e-12 && (z - 0.016).abs() < 1e-12);
    edge[5] = -0.08;
    assert_eq!(translating_triangle(edge), Some([0.; 3]));
    let corner = [
        0.05, -0.018, -0.024, 0., -0.018, -0.024, 0., 1., 0., 0., 0., 1., 0.,
    ];
    let [x, y, z] = translating_triangle(corner).unwrap();
    assert!((x + 0.012).abs() < 1e-12 && (y + 0.016).abs() < 1e-12 && z.abs() < 1e-12);
    let inside = [
        0.05, 0.25, 0.01, 0.03, 0.25, 0.01, 0.03, 1., 0., 0., 0., 1., 0.,
    ];
    let [x, y, z] = translating_triangle(inside).unwrap();
    assert!(x.abs() < 1e-12 && y.abs() < 1e-12 && (z - 0.02).abs() < 1e-12);
}

/// Minimum displacement satisfying contact planes from one predicted point.
/// Each nonzero correction c encodes the half-space c·x >= c·c.
pub fn contact_planes(input: &[f64]) -> Option<[f64; 3]> {
    let (rows, tail) = input.as_chunks::<3>();
    if rows.is_empty() || !tail.is_empty() || rows.len() > 8192 {
        return None;
    }
    let mut planes = Vec::with_capacity(rows.len());
    for &c in rows {
        let d = span(c);
        if !d.is_finite() || d == 0. {
            return None;
        }
        planes.push((c.map(|v| v / d), d, 0.));
    }
    solve_planes(planes)
}

/// Each record stores a correction and the displacement at which it was
/// discovered. Express all inequalities relative to the original prediction.
pub fn shifted_contact_planes(input: &[f64]) -> Option<[f64; 3]> {
    let (rows, tail) = input.as_chunks::<6>();
    if rows.is_empty() || !tail.is_empty() || rows.len() > 8192 {
        return None;
    }
    let mut planes = Vec::with_capacity(rows.len());
    for &[x, y, z, dx, dy, dz] in rows {
        let length = span([x, y, z]);
        if !length.is_finite() || length == 0. {
            return None;
        }
        let n = [x / length, y / length, z / length];
        let d = length + n[0] * dx + n[1] * dy + n[2] * dz;
        if !d.is_finite() {
            return None;
        }
        planes.push((n, d, 0.));
    }
    solve_planes(planes)
}

fn solve_planes(mut planes: Vec<([f64; 3], f64, f64)>) -> Option<[f64; 3]> {
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let mut x = [0.; 3];
    // Coordinate ascent on nonnegative multipliers. A previously active
    // plane can release its correction when a stronger plane supersedes it.
    for _ in 0..128 {
        let mut largest = 0_f64;
        for (n, d, lambda) in &mut planes {
            let next = (*lambda + (*d - dot(*n, x))).max(0.);
            let step = next - *lambda;
            *lambda = next;
            largest = largest.max(step.abs());
            for k in 0..3 {
                x[k] += step * n[k];
            }
        }
        if !x.iter().all(|v| v.is_finite()) {
            return None;
        }
        if largest <= 1e-12 && planes.iter().all(|&(n, d, _)| dot(n, x) >= d - 1e-12) {
            return Some(x);
        }
    }
    None
}

#[test]
fn contact_planes_controls() {
    for row in [
        [0.01, 0., 0., -0.006, 0.008, 0.],
        [-0.006, 0.008, 0., 0.01, 0., 0.],
    ] {
        let [x, y, z] = contact_planes(&row).unwrap();
        assert!((x - 0.01).abs() < 1e-10 && (y - 0.02).abs() < 1e-10 && z == 0.);
    }
    let d = contact_planes(&[1., 0., 0., 2., 0., 0., 0., 1., 0., 0., 0., 3.]).unwrap();
    assert_eq!(d, [2., 1., 3.]);
    assert!(contact_planes(&[1., 0., 0., -1., 0., 0.]).is_none());
    assert!(contact_planes(&[0.; 3]).is_none());
    assert!(contact_planes(&[1., 2.]).is_none());
    assert!(contact_planes(&[f64::NAN, 1., 0.]).is_none());
}

#[test]
fn shifted_contact_planes_controls() {
    let row = [0.01, 0., 0., 0., 0., 0., -0.0024, 0.0032, 0., 0.01, 0., 0.];
    let [x, y, z] = shifted_contact_planes(&row).unwrap();
    assert!((x - 0.01).abs() < 1e-10 && (y - 0.005).abs() < 1e-10 && z == 0.);
    assert_eq!(shifted_contact_planes(&row[6..]), Some([0.; 3]));
    assert!(shifted_contact_planes(&[1., 0., 0., 0., 0., 0., -1., 0., 0., 0., 0., 0.]).is_none());
    assert!(shifted_contact_planes(&[1., 0., 0., f64::NAN, 0., 0.]).is_none());
}
