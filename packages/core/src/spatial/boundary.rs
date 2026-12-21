use super::{Query, Sphere, build, invalid_sphere};

/// One committed seam between two disjoint, generation-sorted sphere sets.
/// The host assigns the seam once and supplies complete neighboring pages.
pub struct BoundaryScan<'a> {
    tick: u64,
    remaining: u32,
    last: u32,
    generations: &'a [u32],
    ids: Vec<u32>,
    bounds: Vec<f64>,
    query: Query<'a>,
}

impl<'a> BoundaryScan<'a> {
    pub fn new(
        tick: u64,
        generations: &'a [u32],
        local: &'a [Sphere],
        expected_remote: u32,
        limit: u32,
    ) -> Option<Self> {
        if local.len() != generations.len()
            || local.len() > u32::MAX as usize
            || local.iter().any(invalid_sphere)
            || generations.first() == Some(&0)
            || generations.windows(2).any(|p| p[0] >= p[1])
        {
            return None;
        }
        let mut ids: Vec<_> = (0..local.len() as u32).collect();
        let mut bounds = vec![0.0; ids.len()];
        build(&mut ids, &mut bounds, local, 0);
        Some(Self {
            tick,
            remaining: expected_remote,
            last: 0,
            generations,
            ids,
            bounds,
            query: Query {
                spheres: local,
                limit: limit as usize,
                pairs: Vec::new(),
            },
        })
    }

    /// On failure discard the whole page, preserving earlier accepted pages.
    pub fn push(&mut self, tick: u64, page: &[(u32, Sphere)]) -> Option<()> {
        let count = u32::try_from(page.len()).ok()?;
        if tick != self.tick || count == 0 || count > self.remaining {
            return None;
        }
        let mut last = self.last;
        for &(id, ref sphere) in page {
            if id <= last || invalid_sphere(sphere) || self.generations.binary_search(&id).is_ok() {
                return None;
            }
            last = id;
        }
        let start = self.query.pairs.len();
        for &(id, sphere) in page {
            if self
                .query
                .visit::<true>(id, sphere, &self.ids, &self.bounds, 0)
                .is_none()
            {
                self.query.pairs.truncate(start);
                return None;
            }
        }
        self.last = last;
        self.remaining -= count;
        Some(())
    }

    /// Sorted generation pairs. The lower generation owns the contact.
    pub fn finish(mut self) -> Option<Vec<[u32; 2]>> {
        if self.remaining != 0 {
            return None;
        }
        for pair in &mut self.query.pairs {
            pair[1] = self.generations[pair[1] as usize];
            pair.sort_unstable();
        }
        self.query.pairs.sort_unstable();
        Some(self.query.pairs)
    }
}

#[test]
fn streamed_seam() {
    let ball = |x: f64| [x, 0., 0., 1.];
    let local = [ball(0.), ball(4.)];
    let scan = |limit| BoundaryScan::new(9, &[2, 4], &local, 3, limit).unwrap();
    let remote = [(1, ball(-2.)), (3, ball(2.)), (5, ball(6.))];
    assert!(scan(4).finish().is_none());
    for width in 1..=3 {
        let mut s = scan(4);
        for page in remote.chunks(width) {
            s.push(9, page).unwrap();
        }
        assert_eq!(s.finish().unwrap(), [[1, 2], [2, 3], [3, 4], [4, 5]]);
    }
    let mut s = scan(3);
    s.push(9, &remote[..1]).unwrap();
    assert!(s.push(8, &remote[1..]).is_none());
    assert!(s.push(9, &remote[..1]).is_none());
    assert!(s.push(9, &[(2, ball(0.))]).is_none());
    assert!(s.push(9, &[(3, ball(f64::NAN))]).is_none());
    assert!(s.push(9, &remote[1..]).is_none());
    s.push(9, &[remote[1], (5, ball(9.))]).unwrap();
    assert_eq!(s.finish().unwrap(), [[1, 2], [2, 3], [3, 4]]);
}

#[test]
fn streamed_grid_against_integer_distances() {
    let grid = |i: i32| [i % 7, i / 7 % 7, i / 49, 1 + i % 3];
    let mut local = Vec::new();
    let mut ids = Vec::new();
    let mut remote = Vec::new();
    let mut expected = Vec::new();
    for i in 0..343 {
        let id = i as u32 + 1;
        let sphere = grid(i).map(f64::from);
        if i % 2 == 0 {
            local.push(sphere);
            ids.push(id);
        } else {
            remote.push((id, sphere));
        }
        for j in i + 1..343 {
            if i % 2 == j % 2 {
                continue;
            }
            let a = grid(i);
            let b = grid(j);
            let d2: i32 = (0..3).map(|k| (a[k] - b[k]).pow(2)).sum();
            if d2 <= (a[3] + b[3]).pow(2) {
                expected.push([id, j as u32 + 1]);
            }
        }
    }
    for width in [1, 17, remote.len()] {
        let mut scan =
            BoundaryScan::new(1, &ids, &local, remote.len() as u32, expected.len() as u32).unwrap();
        for page in remote.chunks(width) {
            scan.push(1, page).unwrap();
        }
        assert_eq!(scan.finish().unwrap(), expected);
    }
}
