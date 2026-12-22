use super::{Query, Sphere, build, invalid_sphere};
use std::hash::{DefaultHasher, Hasher};

/// One committed seam between two disjoint, generation-sorted sphere sets.
/// The host assigns the seam once and supplies complete neighboring pages.
pub struct BoundaryScan<'a> {
    pub(super) tick: u64,
    remote_bound: Option<Sphere>,
    verification: Option<(u64, DefaultHasher)>,
    remaining: u32,
    last: u32,
    pub(super) generations: &'a [u32],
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
        let axes = super::successors(local);
        build(&mut ids, &mut bounds, local, axes[2], &axes);
        Some(Self {
            tick,
            remote_bound: None,
            verification: None,
            remaining: expected_remote,
            last: 0,
            generations,
            ids,
            bounds,
            query: Query {
                axes,
                vertical: None,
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
        let mut verification = self.verification.clone();
        let mut last = self.last;
        for &(id, ref sphere) in page {
            if id <= last || invalid_sphere(sphere) || self.generations.binary_search(&id).is_ok() {
                return None;
            }
            if self
                .remote_bound
                .is_some_and(|bound| required_radius(sphere, bound) > bound[3])
            {
                return None;
            }
            if let Some((_, hash)) = &mut verification {
                record_row(hash, id, sphere);
            }
            last = id;
        }
        if count == self.remaining
            && verification
                .as_ref()
                .is_some_and(|(expected, hash)| hash.finish() != *expected)
        {
            return None;
        }
        let start = self.query.pairs.len();
        for &(id, sphere) in page {
            if self
                .query
                .visit::<true>(id, sphere, &self.ids, &self.bounds, self.query.axes[2])
                .is_none()
            {
                self.query.pairs.truncate(start);
                return None;
            }
        }
        self.verification = verification;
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

/// Compact metadata retained when the sphere rows leave memory.
#[derive(Clone, Copy)]
pub struct SpherePage {
    tick: u64,
    key: u32,
    rows: u32,
    bound: Sphere,
    fingerprint: Option<u64>,
}

// Local consistency check only. Never persist or authenticate with this hash.
fn record_row(hash: &mut DefaultHasher, id: u32, sphere: &[f64]) {
    hash.write_u32(id);
    for v in sphere {
        hash.write_u64(v.to_bits());
    }
}

fn fingerprint<const N: usize>(generations: &[u32], rows: &[[f64; N]]) -> Option<u64> {
    if generations.len() != rows.len()
        || generations.first().copied().unwrap_or(0) == 0
        || generations.windows(2).any(|p| p[0] >= p[1])
    {
        return None;
    }
    let mut hash = DefaultHasher::new();
    for (&id, sphere) in generations.iter().zip(rows) {
        record_row(&mut hash, id, sphere);
    }
    Some(hash.finish())
}

fn required_radius(sphere: &Sphere, bound: Sphere) -> f64 {
    // L1 dominates Euclidean distance. Round each nonzero term out.
    let mut radius = sphere[3];
    for k in 0..3 {
        let offset = (sphere[k] - bound[k]).abs();
        if offset > 0.0 {
            radius = (radius + offset.next_up()).next_up();
        }
    }
    radius
}

impl SpherePage {
    /// Build at commit time. Empty pages are omitted from the directory.
    pub fn new(tick: u64, key: u32, spheres: &[Sphere]) -> Option<Self> {
        let mut lo = *spheres.first()?;
        let mut hi = lo;
        for sphere in spheres {
            if invalid_sphere(sphere) {
                return None;
            }
            for k in 0..3 {
                lo[k] = lo[k].min(sphere[k]);
                hi[k] = hi[k].max(sphere[k]);
            }
        }
        let mut bound = [0.0; 4];
        for k in 0..3 {
            bound[k] = lo[k].midpoint(hi[k]);
        }
        for sphere in spheres {
            bound[3] = bound[3].max(required_radius(sphere, bound));
        }
        if invalid_sphere(&bound) {
            return None;
        }
        Some(Self {
            tick,
            key,
            rows: u32::try_from(spheres.len()).ok()?,
            bound,
            fingerprint: None,
        })
    }

    /// Bind this in-process summary to the ordered generation and geometry rows.
    pub fn committed(tick: u64, key: u32, generations: &[u32], spheres: &[Sphere]) -> Option<Self> {
        let mut page = Self::new(tick, key, spheres)?;
        page.fingerprint = Some(fingerprint(generations, spheres)?);
        Some(page)
    }

    /// Return candidate page keys once, in ascending order, before any page I/O.
    pub fn candidates(tick: u64, pages: &[Self], limit: u32) -> Option<Vec<[u32; 2]>> {
        if pages.iter().any(|p| p.tick != tick) || pages.windows(2).any(|p| p[0].key >= p[1].key) {
            return None;
        }
        let bounds: Vec<_> = pages.iter().flat_map(|p| p.bound).collect();
        let pairs = super::overlaps(&bounds, limit)?;
        Some(
            pairs
                .as_chunks::<2>()
                .0
                .iter()
                .map(|&[a, b]| [pages[a as usize].key, pages[b as usize].key])
                .collect(),
        )
    }

    pub fn scan<'a>(
        &self,
        generations: &'a [u32],
        local: &'a [Sphere],
        neighbor: &Self,
        limit: u32,
    ) -> Option<BoundaryScan<'a>> {
        if self.tick != neighbor.tick
            || self.key >= neighbor.key
            || local.len() != self.rows as usize
            || self.fingerprint.is_some() != neighbor.fingerprint.is_some()
        {
            return None;
        }
        let actual = if self.fingerprint.is_some() {
            Self::committed(self.tick, self.key, generations, local)?
        } else {
            Self::new(self.tick, self.key, local)?
        };
        if actual.bound != self.bound || actual.fingerprint != self.fingerprint {
            return None;
        }
        let mut scan = BoundaryScan::new(self.tick, generations, local, neighbor.rows, limit)?;
        scan.verification = neighbor
            .fingerprint
            .map(|expected| (expected, DefaultHasher::new()));
        scan.remote_bound = Some(neighbor.bound);
        Some(scan)
    }
}

#[test]
fn page_directory() {
    let ball = |x: f64| [x, 0., 0., 1.];
    let local = [ball(-4.), ball(4.)];
    let a = SpherePage::new(7, 10, &local).unwrap();
    let b = SpherePage::new(7, 20, &[ball(0.)]).unwrap();
    let c = SpherePage::new(7, 30, &[ball(6.)]).unwrap();
    let d = SpherePage::new(7, 40, &[ball(50.)]).unwrap();
    let pages = [a, b, c, d];
    assert_eq!(SpherePage::candidates(7, &[a, d], 0), Some(vec![]));
    assert!(SpherePage::new(7, 1, &[]).is_none());
    assert!(SpherePage::new(7, 1, &[ball(f64::INFINITY)]).is_none());
    assert!(SpherePage::candidates(6, &pages, 2).is_none());
    assert!(SpherePage::candidates(7, &[a, a], 2).is_none());
    assert!(SpherePage::candidates(7, &pages, 1).is_none());
    let pairs = SpherePage::candidates(7, &pages, 2).unwrap();
    assert_eq!(pairs, [[10, 20], [10, 30]]);
    assert!(a.scan(&[1, 2], &[ball(-3.), ball(4.)], &b, 1).is_none());
    let mut gap = a.scan(&[1, 2], &local, &b, 0).unwrap();
    gap.push(7, &[(3, ball(0.))]).unwrap();
    assert!(gap.finish().unwrap().is_empty());
    let mut hit = a.scan(&[1, 2], &local, &c, 1).unwrap();
    assert!(hit.push(7, &[(4, [6., 0., 1., 1.])]).is_none());
    assert!(hit.push(7, &[(4, [6., 0., 0., 2.])]).is_none());
    hit.push(7, &[(4, ball(6.))]).unwrap();
    assert_eq!(hit.finish().unwrap(), [[2, 4]]);
}

#[test]
fn page_directory_against_integer_grid() {
    // Two spheres per page, with tangent neighbors on all three axes.
    let point = |i: usize| [i % 12, i / 12 % 6, i / 72].map(|v| 2 * v as i32);
    let rows: Vec<_> = (0..432)
        .map(|i| {
            let [x, y, z] = point(i).map(f64::from);
            [x, y, z, 1.]
        })
        .collect();
    let pages: Vec<_> = rows
        .as_chunks::<2>()
        .0
        .iter()
        .enumerate()
        .map(|(i, page)| SpherePage::new(3, i as u32, page).unwrap())
        .collect();
    let mut expected = Vec::new();
    for i in 0..rows.len() {
        for j in i + 1..rows.len() {
            let d2: i32 = (0..3).map(|k| (point(i)[k] - point(j)[k]).pow(2)).sum();
            if i / 2 != j / 2 && d2 <= 4 {
                expected.push([i as u32 + 1, j as u32 + 1]);
            }
        }
    }
    let candidates = SpherePage::candidates(3, &pages, 3000).unwrap();
    assert!(candidates.len() < pages.len() * (pages.len() - 1) / 2);
    let mut actual = Vec::new();
    for [a, b] in candidates {
        let ids = [2 * a + 1, 2 * a + 2];
        let i = 2 * a as usize;
        let j = 2 * b as usize;
        let mut scan = pages[a as usize]
            .scan(&ids, &rows[i..i + 2], &pages[b as usize], 4)
            .unwrap();
        scan.push(3, &[(2 * b + 1, rows[j])]).unwrap();
        scan.push(3, &[(2 * b + 2, rows[j + 1])]).unwrap();
        actual.extend(scan.finish().unwrap());
    }
    actual.sort_unstable();
    assert_eq!(actual, expected);
}

/// One-tick free-flight metadata. Keep predicted pairs separate from contacts.
#[derive(Clone, Copy)]
pub struct MotionPage {
    summary: SpherePage,
    motion_fingerprint: Option<u64>,
    hz: u32,
}

impl MotionPage {
    pub fn new(tick: u64, key: u32, hz: u32, rows: &[[f64; 8]]) -> Option<Self> {
        Some(Self {
            motion_fingerprint: None,
            summary: SpherePage::new(tick, key, &super::motion_bounds(rows, hz)?)?,
            hz,
        })
    }

    /// Bind the full input rows, including direction lost in the swept bounds.
    pub fn committed(tick: u64, key: u32, hz: u32, ids: &[u32], rows: &[[f64; 8]]) -> Option<Self> {
        let mut page = Self::new(tick, key, hz, rows)?;
        page.motion_fingerprint = Some(fingerprint(ids, rows)?);
        Some(page)
    }

    pub fn candidates(tick: u64, hz: u32, pages: &[Self], limit: u32) -> Option<Vec<[u32; 2]>> {
        if hz == 0
            || pages.iter().any(|p| {
                p.hz != hz
                    || p.motion_fingerprint.is_some() != pages[0].motion_fingerprint.is_some()
            })
        {
            return None;
        }
        let summaries: Vec<_> = pages.iter().map(|p| p.summary).collect();
        SpherePage::candidates(tick, &summaries, limit)
    }

    /// Return possible dependencies only. Never apply an impulse from this list.
    pub fn dependencies(
        &self,
        local: (&[u32], &[[f64; 8]]),
        neighbor: &Self,
        remote: (&[u32], &[[f64; 8]]),
        limit: u32,
    ) -> Option<Vec<[u32; 2]>> {
        if self.hz != neighbor.hz || remote.0.len() != remote.1.len() {
            return None;
        }
        if (self.motion_fingerprint.is_some() || neighbor.motion_fingerprint.is_some())
            && (self.motion_fingerprint? != fingerprint(local.0, local.1)?
                || neighbor.motion_fingerprint? != fingerprint(remote.0, remote.1)?)
        {
            return None;
        }
        let rows = super::motion_bounds(local.1, self.hz)?;
        let other = super::motion_bounds(remote.1, self.hz)?;
        let page = neighbor.summary;
        if SpherePage::new(page.tick, page.key, &other)?.bound != page.bound {
            return None;
        }
        let mut scan = self.summary.scan(local.0, &rows, &page, limit)?;
        let batch: Vec<_> = remote.0.iter().copied().zip(other).collect();
        scan.push(page.tick, &batch)?;
        scan.finish()
    }
}

#[test]
fn motion_pages_v1() {
    for line in include_str!("../../../../benchmarks/fixtures/motion-wake-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let hz = v[0] as u32;
        let rows = v[5..].as_chunks::<8>().0;
        if rows.len() != 2 {
            assert_eq!(
                MotionPage::new(9, 0, hz, rows).is_some(),
                v[4] == 1. && !rows.is_empty()
            );
            continue;
        }
        let a = MotionPage::new(9, 0, hz, &rows[..1]).unwrap();
        let b = MotionPage::new(9, 1, hz, &rows[1..]).unwrap();
        let pages = [a, b];
        let expected = (v[4] == 1.).then(|| vec![[0, 1]; v[3] as usize]);
        let limit = v[1] as u32;
        assert_eq!(MotionPage::candidates(9, hz, &pages, limit), expected);
        let deps = a.dependencies((&[2], &rows[..1]), &b, (&[1], &rows[1..]), limit);
        assert_eq!(deps, expected.map(|v| vec![[1, 2]; v.len()]));
        assert!(MotionPage::candidates(9, hz + 1, &pages, limit).is_none());
        assert!(MotionPage::candidates(8, hz, &pages, limit).is_none());
    }
}

#[test]
fn motion_pages_refine_mixed_rows() {
    let row = |x, vx| [x, 0., 0., 0.1, vx, 0., 0., 0.];
    let local = [row(-100., 0.), row(-2., 4.)];
    let remote = [row(2., -4.), row(100., 0.)];
    let a = MotionPage::new(5, 0, 1, &local).unwrap();
    let b = MotionPage::new(5, 1, 1, &remote).unwrap();
    let ids = [1, 4];
    let other = [2, 3];
    let query =
        |page: &MotionPage, limit| a.dependencies((&ids, &local), page, (&other, &remote), limit);
    assert_eq!(MotionPage::candidates(5, 1, &[a, b], 1).unwrap(), [[0, 1]]);
    assert_eq!(query(&b, 1).unwrap(), [[2, 4]]);
    assert!(query(&b, 0).is_none());
    let left = MotionPage::committed(5, 0, 1, &ids, &local).unwrap();
    let right = MotionPage::committed(5, 1, 1, &other, &remote).unwrap();
    assert!(MotionPage::candidates(5, 1, &[left, b], 1).is_none());
    assert!(query(&right, 1).is_none());
    let check = |r: &[[f64; 8]]| left.dependencies((&ids, &local), &right, (&other, r), 1);
    let reversed = [row(2., 4.), remote[1]];
    assert_eq!(
        super::motion_bounds(&remote, 1),
        super::motion_bounds(&reversed, 1)
    );
    assert!(check(&reversed).is_none());
    assert!(
        left.dependencies((&[1, 5], &local), &right, (&other, &remote), 1)
            .is_none()
    );
    assert!(MotionPage::committed(5, 0, 1, &[1, 1], &local).is_none());
    assert_eq!(check(&remote).unwrap(), [[2, 4]]);
    let wrong = MotionPage::new(5, 1, 2, &remote).unwrap();
    assert!(query(&wrong, 1).is_none());
    assert!(MotionPage::candidates(5, 1, &[a, wrong], 1).is_none());
}

#[test]
fn committed_rows_reject_substitution_before_publication() {
    let ball = |x| [x, 0., 0., 1.];
    let rows = [ball(-4.), ball(0.), ball(4.)];
    let a = SpherePage::committed(7, 1, &[1, 3, 5], &rows).unwrap();
    let b = SpherePage::committed(7, 2, &[2, 4, 6], &rows).unwrap();
    assert!(a.scan(&[1, 3, 7], &rows, &b, 3).is_none());
    assert!(
        a.scan(&[1, 3, 5], &rows, &SpherePage::new(7, 2, &rows).unwrap(), 3)
            .is_none()
    );
    let mut scan = a.scan(&[1, 3, 5], &rows, &b, 3).unwrap();
    scan.push(7, &[(2, rows[0])]).unwrap();
    assert!(scan.push(7, &[(4, ball(1.)), (6, rows[2])]).is_none());
    assert!(scan.push(7, &[(4, rows[1]), (8, rows[2])]).is_none());
    scan.push(7, &[(4, rows[1]), (6, rows[2])]).unwrap();
    assert_eq!(scan.finish().unwrap(), [[1, 2], [3, 4], [5, 6]]);
}

impl SpherePage {
    /// Stream complete connected groups of conservative page bounds. The host
    /// supplies immutable tick rows and stages results privately until Some.
    /// Discard all staged rows on None. The cap counts distinct input bodies
    /// per group, excluding directory metadata and solver scratch buffers.
    pub fn stage_groups(
        tick: u64,
        hz: u32,
        pages: &[Self],
        directory: &std::collections::BTreeMap<u32, u32>,
        limits: (u32, u32, super::IslandBudget),
        load: impl FnMut(u32) -> Option<Vec<(u32, super::SphereState)>>,
        stage: impl FnMut(u32, super::SphereState) -> Option<()>,
    ) -> Option<()> {
        Self::stage_checked(tick, hz, pages, Some(directory), limits, load, stage)
    }

    /// Same staging contract as stage_groups, with each page keyed by its
    /// first ID. IDs within a page must be consecutive. Gaps between pages
    /// are allowed. No per-body ownership directory is needed.
    pub fn stage_ranges(
        tick: u64,
        hz: u32,
        pages: &[Self],
        limits: (u32, u32, super::IslandBudget),
        load: impl FnMut(u32) -> Option<Vec<(u32, super::SphereState)>>,
        stage: impl FnMut(u32, super::SphereState) -> Option<()>,
    ) -> Option<()> {
        let mut last = 0;
        for page in pages {
            if page.key <= last {
                return None;
            }
            last = page.key.checked_add(page.rows.checked_sub(1)?)?;
        }
        Self::stage_checked(tick, hz, pages, None, limits, load, stage)
    }

    fn stage_checked(
        tick: u64,
        hz: u32,
        pages: &[Self],
        directory: Option<&std::collections::BTreeMap<u32, u32>>,
        limits: (u32, u32, super::IslandBudget),
        mut load: impl FnMut(u32) -> Option<Vec<(u32, super::SphereState)>>,
        mut stage: impl FnMut(u32, super::SphereState) -> Option<()>,
    ) -> Option<()> {
        use std::collections::BTreeMap;
        let (page_pair_limit, body_limit, budget) = limits;
        if hz == 0 || tick == u64::MAX || pages.iter().any(|p| p.fingerprint.is_none()) {
            return None;
        }
        let mut edges = Self::candidates(tick, pages, page_pair_limit)?;
        for pair in &mut edges {
            for key in pair {
                *key = u32::try_from(pages.binary_search_by_key(key, |p| p.key).ok()?).ok()?;
            }
        }
        let labels = super::components(u32::try_from(pages.len()).ok()?, &edges)?;
        let mut groups = BTreeMap::new();
        let mut total = 0usize;
        for (page, label) in pages.iter().zip(labels) {
            let (count, group) = groups.entry(label).or_insert((0u32, Vec::new()));
            *count = count.checked_add(page.rows)?;
            if *count > body_limit {
                return None;
            }
            total = total.checked_add(page.rows as usize)?;
            group.push(page);
        }
        if directory.is_some_and(|map| total != map.len()) {
            return None;
        }
        for (_, group) in groups.into_values() {
            let mut bodies = BTreeMap::new();
            let mut owners = BTreeMap::new();
            for page in group {
                let rows = load(page.key)?;
                if rows.len() != page.rows as usize {
                    return None;
                }
                let mut hash = DefaultHasher::new();
                let mut last = 0;
                for (offset, (id, body)) in rows.into_iter().enumerate() {
                    let owned = match directory {
                        Some(map) => map.get(&id) == Some(&page.key),
                        None => id == page.key + offset as u32,
                    };
                    if id <= last || !owned {
                        return None;
                    }
                    last = id;
                    record_row(&mut hash, id, &body.sphere);
                    bodies.insert(id, body);
                    owners.insert(id, page.key);
                }
                if Some(hash.finish()) != page.fingerprint {
                    return None;
                }
            }
            for (id, body) in
                super::ContactExchange::step_islands(tick, hz, &bodies, &owners, budget)?
            {
                stage(id, body)?;
            }
        }
        Some(())
    }
}

#[test]
fn streamed_contact_groups() {
    use super::{ContactExchange, IslandBudget, SphereState};
    use std::collections::BTreeMap;
    let budget = IslandBudget {
        max_pairs: 128,
        max_sweeps: 8,
        tolerance_mps: 1e-12,
        max_threads: 1,
    };
    let body = |id: u32| SphereState {
        sphere: [10. * f64::from(id / 2) + 2. * f64::from(id % 2), 0., 0., 1.],
        mass_kg: 1.,
        velocity_mps: [if id.is_multiple_of(2) { 4. } else { 0. }, 0., 0.],
    };
    let directory: BTreeMap<_, _> = (2..258).map(|id| (id, id + 1000)).collect();
    let pages: Vec<_> = directory
        .iter()
        .map(|(&id, &key)| SpherePage::committed(4, key, &[id], &[body(id).sphere]).unwrap())
        .collect();
    let load = |key: u32| Some(vec![(key - 1000, body(key - 1000))]);
    let mut actual = BTreeMap::new();
    SpherePage::stage_groups(
        4,
        60,
        &pages,
        &directory,
        (128, 2, budget),
        load,
        |id, b| {
            assert!(actual.insert(id, b).is_none());
            Some(())
        },
    )
    .unwrap();
    let all = directory.keys().map(|&id| (id, body(id))).collect();
    assert_eq!(
        actual,
        ContactExchange::step_islands(4, 60, &all, &directory, budget).unwrap()
    );
    let pair =
        |key| SpherePage::committed(4, key, &[2, 3], &[body(2).sphere, body(3).sphere]).unwrap();
    for invalid in [vec![pair(2), pair(3)], vec![pair(u32::MAX)]] {
        assert!(
            SpherePage::stage_ranges(
                4,
                60,
                &invalid,
                (128, 4, budget),
                |_| panic!("invalid range read"),
                |_, _| panic!("invalid range staged"),
            )
            .is_none()
        );
    }
    for key in [1, 2] {
        let mut seen = Vec::new();
        let result = SpherePage::stage_ranges(
            4,
            60,
            &[pair(key)],
            (128, 2, budget),
            |_| Some(vec![(2, body(2)), (3, body(3))]),
            |id, b| {
                assert_eq!(actual[&id], b);
                seen.push(id);
                Some(())
            },
        );
        assert_eq!(result.is_some(), key == 2);
        assert_eq!(seen, if key == 2 { vec![2, 3] } else { vec![] });
    }
    assert!(
        SpherePage::stage_groups(
            4,
            60,
            &pages,
            &directory,
            (128, 1, budget),
            |_| panic!("over budget"),
            |_, _| Some(())
        )
        .is_none()
    );
    let mut staged = 0;
    assert!(
        SpherePage::stage_groups(
            4,
            60,
            &pages,
            &directory,
            (128, 2, budget),
            |key| {
                let mut rows = load(key)?;
                if key == 1257 {
                    rows[0].1.sphere[0] += 1.;
                }
                Some(rows)
            },
            |_, _| {
                staged += 1;
                Some(())
            }
        )
        .is_none()
    );
    assert_eq!(staged, 254);
}
