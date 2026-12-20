//! Instantaneous sphere overlap query. Each median owns one sphere.
type Sphere = [f64; 4];

fn build(ids: &mut [u32], bounds: &mut [f64], s: &[Sphere], axis: usize) -> f64 {
    if ids.is_empty() {
        return 0.0;
    }
    let mid = ids.len() / 2;
    let (left, id, right) = ids.select_nth_unstable_by(mid, |&a, &b| {
        s[a as usize][axis]
            .total_cmp(&s[b as usize][axis])
            .then(a.cmp(&b))
    });
    let next = (axis + 1) % 3;
    let r = s[*id as usize][3]
        .max(build(left, &mut bounds[..mid], s, next))
        .max(build(right, &mut bounds[mid + 1..], s, next));
    bounds[mid] = r;
    r
}

struct Query<'a> {
    spheres: &'a [Sphere],
    limit: usize,
    pairs: Vec<[u32; 2]>,
}
impl Query<'_> {
    fn visit(&mut self, i: u32, ids: &[u32], bounds: &[f64], axis: usize) -> Option<()> {
        if ids.is_empty() {
            return Some(());
        }
        let mid = ids.len() / 2;
        let j = ids[mid];
        let a = self.spheres[i as usize];
        let b = self.spheres[j as usize];
        if i < j && (a[0] - b[0]).hypot(a[1] - b[1]).hypot(a[2] - b[2]) <= a[3] + b[3] {
            if self.pairs.len() >= self.limit {
                return None;
            }
            self.pairs.push([i, j]);
        }
        let delta = a[axis] - b[axis];
        let reach = a[3] + bounds[mid];
        let next = (axis + 1) % 3;
        if delta <= reach {
            self.visit(i, &ids[..mid], &bounds[..mid], next)?;
        }
        if delta >= -reach {
            self.visit(i, &ids[mid + 1..], &bounds[mid + 1..], next)?;
        }
        Some(())
    }
}

/// XYZR in metres. Reject invalid geometry and pair-budget overflow atomically.
pub fn overlaps(data: &[f64], limit: u32) -> Option<Vec<u32>> {
    let (spheres, tail) = data.as_chunks::<4>();
    if !tail.is_empty()
        || spheres.len() > u32::MAX as usize
        || limit > u32::MAX / 2
        || spheres
            .iter()
            .any(|s| s[3] <= 0.0 || s.iter().any(|v| !v.is_finite() || v.abs() > f64::MAX / 2.0))
    {
        return None;
    }
    let mut ids: Vec<_> = (0..spheres.len() as u32).collect();
    let mut bounds = vec![0.0; ids.len()];
    build(&mut ids, &mut bounds, spheres, 0);
    let mut query = Query {
        spheres,
        limit: limit as usize,
        pairs: Vec::new(),
    };
    for i in 0..spheres.len() as u32 {
        query.visit(i, &ids, &bounds, 0)?;
    }
    query.pairs.sort_unstable();
    Some(query.pairs.into_flattened())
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
