//! One fabric world. Owns topology, constraints, contacts, water and motion.
//! SI units throughout. Hosts supply pins, wind, one sphere, limbs and exposure.
use physz_core::fabric::{self, norm};
use physz_core::{mass::cloth_mass, spatial};
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

type Vec3 = [f64; 3];
/// First and last vertex of each cell. The rest follow in a chain.
type Bins = HashMap<[i64; 3], [usize; 2], BuildHasherDefault<CellHasher>>;

/// Cell keys come from our own positions, so SipHash is not needed. Lookups go
/// by key only: the hash never changes the visiting order.
#[derive(Default)]
struct CellHasher(u64);
impl Hasher for CellHasher {
    fn finish(&self) -> u64 {
        self.0 ^ (self.0 >> 29)
    }
    fn write(&mut self, bytes: &[u8]) {
        for word in bytes.chunks(8) {
            let mut key = [0; 8];
            key[..word.len()].copy_from_slice(word);
            self.write_u64(u64::from_le_bytes(key));
        }
    }
    fn write_u64(&mut self, key: u64) {
        self.0 = (self.0.rotate_left(5) ^ key).wrapping_mul(0x9e37_79b9_7f4a_7c15);
    }
}

/// kg/m², stretch, shear, bend, damping /s, friction, water capacity kg/kg.
/// Illustrative presets. Not measured fabric.
pub const FABRICS: [[f64; 7]; 4] = [
    [0.18, 0.84, 0.5, 0.09, 1.4, 0.4, 0.65],
    [0.08, 0.72, 0.42, 0.035, 0.9, 0.24, 0.3],
    [0.42, 0.92, 0.7, 0.22, 1.8, 0.52, 0.8],
    [0.8, 0.96, 0.76, 0.38, 2.1, 0.61, 0.18],
];
/// End-of-substep clearance for face interiors, revision 27.
pub const PROJECT_SURFACE: u32 = 1;
/// Report depth of nonadjacent vertices against faces.
pub const MEASURE_SELF: u32 = 2;
/// Sweep free vertices against translating, fully pinned faces.
pub const SWEEP_PINNED: u32 = 4;
/// Same sweep with rounded edges.
pub const SWEEP_ROUNDED: u32 = 8;

/// Steps of gravity, threads and body contact inside one substep. A step a
/// quarter as long leaves a sixteenth of the stretch under the same load.
const SPLIT: u32 = 4;
const NOTICEABLE: f64 = 1e-6;

struct Mesh {
    rest: Vec<Vec3>,
    triangles: Vec<[usize; 3]>,
    pins: Vec<usize>,
    pinned: Vec<bool>,
    seams: Vec<[usize; 2]>,
    adjacent: Vec<Vec<usize>>,
    constraints: Vec<spatial::Constraint>,
    /// Constraints that follow a thread. The rest resist shear or folding.
    threads: Vec<usize>,
    anchors: Vec<f64>,
    inverse: Vec<f64>,
    faces: Vec<f64>,
    fixed: Vec<[usize; 3]>,
    fabric: [f64; 7],
    dry: f64,
    gravity: f64,
    thickness: f64,
    substeps: u32,
    flags: u32,
}

#[derive(Clone)]
struct Pose {
    wind: Option<Vec3>,
    pins: Vec<Vec3>,
    sphere: Option<(Vec3, f64)>,
    limbs: Vec<Limb>,
}

/// Two axis ends with a radius at each. The radius is linear along the axis.
type Limb = [[f64; 4]; 2];

/// Point on the limb axis nearest to `p`, with its radius.
fn on_axis([a, b]: &Limb, p: Vec3) -> (f64, [f64; 4]) {
    let (mut dot, mut length) = (0., 0.);
    for k in 0..3 {
        let edge = b[k] - a[k];
        dot += (p[k] - a[k]) * edge;
        length += edge * edge;
    }
    let t = if length > 0. {
        (dot / length).clamp(0., 1.)
    } else {
        0.
    };
    (t, blend(a, b, t))
}
fn blend(a: &[f64; 4], b: &[f64; 4], t: f64) -> [f64; 4] {
    std::array::from_fn(|k| a[k] + (b[k] - a[k]) * t)
}

#[derive(Clone)]
struct State {
    positions: Vec<Vec3>,
    velocity: Vec<Vec3>,
    pose: Pose,
    /// Pose staged for the next step.
    next: Pose,
    load: [f64; 2],
    /// Retained, absorbed, evaporated, runoff kg, temperature C, unused J.
    water: [f64; 6],
    /// Sphere sweep before the current positions: radii, center, relative xyz.
    sweep: [f64; 5],
    before: Vec<f64>,
    report: Report,
}

/// Committed diagnostics. Lengths in metres, durations in seconds.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Report {
    pub max_strain: f64,
    pub pin_error: f64,
    pub seam_gap: f64,
    pub self_depth: f64,
    pub self_surface_depth: f64,
    pub depth: f64,
    pub surface_depth: f64,
    pub self_surface_seconds: f64,
    pub surface_seconds: f64,
    pub sphere_seconds: f64,
    pub self_seconds: f64,
    pub overlap_seconds: f64,
}

/// Rest sheet and solver settings for [`Cloth::new`].
pub struct Pattern<'a> {
    pub fabric: [f64; 7],
    pub gravity: f64,
    pub thickness: f64,
    pub substeps: u32,
    pub flags: u32,
    /// xyz per vertex.
    pub positions: &'a [f64],
    pub triangles: &'a [u32],
    pub pins: &'a [u32],
    /// Vertex pairs held at zero distance.
    pub seams: &'a [u32],
}

pub struct Cloth {
    mesh: Mesh,
    state: State,
}

fn sub(a: Vec3, b: Vec3) -> Vec3 {
    std::array::from_fn(|k| a[k] - b[k])
}
fn shift(a: &mut Vec3, v: Vec3, t: f64) {
    for k in 0..3 {
        a[k] += v[k] * t;
    }
}
fn unpack(rows: &[f64]) -> Vec<Vec3> {
    rows.as_chunks::<3>().0.to_vec()
}
fn floats<'a>(ids: impl IntoIterator<Item = &'a [usize; 3]>) -> impl Iterator<Item = f64> {
    ids.into_iter().flatten().map(|&i| i as f64)
}

impl Mesh {
    fn new(p: &Pattern) -> Option<Self> {
        let n = p.positions.len() / 3;
        let index = |i: &u32| (*i as usize) < n;
        if !p.positions.len().is_multiple_of(3)
            || !(3..=4225).contains(&n)
            || p.triangles.is_empty()
            || !p.triangles.len().is_multiple_of(3)
            || p.triangles.len() > 3 * 8192
            || !p.seams.len().is_multiple_of(2)
            || !p.positions.iter().chain(&p.fabric).all(|x| x.is_finite())
            || !p.fabric[1..4].iter().all(|k| (0.0..=1.).contains(k))
            || !p.gravity.is_finite()
            || !p.thickness.is_finite()
            || p.thickness <= 0.
            || !(1..=16).contains(&p.substeps)
            || ![p.triangles, p.pins, p.seams]
                .iter()
                .all(|ids| ids.iter().all(index))
        {
            return None;
        }
        let rest = unpack(p.positions);
        let pins: Vec<usize> = p.pins.iter().map(|&i| i as usize).collect();
        let mut pinned = vec![false; n];
        for &i in &pins {
            if std::mem::replace(&mut pinned[i], true) {
                return None;
            }
        }
        // Normalize the mesh before mass, constraints and replay.
        let mut packed = vec![p.fabric[0], n as f64];
        packed.extend(p.positions);
        packed.extend(p.triangles.iter().map(|&i| f64::from(i)));
        let packed = cloth_mass(&packed)?;
        let (mass, ordered) = packed[1..].split_at(n);
        let triangles: Vec<[usize; 3]> = ordered
            .as_chunks::<3>()
            .0
            .iter()
            .map(|t| t.map(|i| i as usize))
            .collect();
        let mut mesh = Self {
            adjacent: vec![Vec::new(); n],
            constraints: Vec::new(),
            threads: Vec::new(),
            anchors: Vec::with_capacity(2 * n),
            inverse: mass
                .iter()
                .zip(&pinned)
                .map(|(m, &pin)| if pin { 0. } else { 1. / m })
                .collect(),
            faces: floats(&triangles).collect(),
            fixed: Vec::new(),
            seams: p
                .seams
                .as_chunks::<2>()
                .0
                .iter()
                .map(|s| s.map(|i| i as usize))
                .collect(),
            dry: packed[0],
            fabric: p.fabric,
            gravity: p.gravity,
            thickness: p.thickness,
            substeps: p.substeps,
            flags: p.flags,
            rest,
            triangles,
            pins,
            pinned,
        };
        let [_, stretch, shear, bend, ..] = p.fabric;
        // Spread over the steps of a substep, a fold keeps its force. Applied in
        // one of them it kicks the cloth, which then never comes to rest.
        let bend = bend / f64::from(SPLIT);
        // The hypotenuse of a woven cell runs across the threads: it is the
        // longest side of every face it borders. Unlike a test against the
        // axes, this also holds for a sheet cut to a curved shape.
        let mut threads = std::collections::HashSet::new();
        for &[a, b, c] in &mesh.triangles {
            let sides = [[a, b], [b, c], [c, a]];
            let mut length = [0.; 3];
            for (l, [i, j]) in length.iter_mut().zip(sides) {
                *l = norm(sub(mesh.rest[i], mesh.rest[j]))?;
            }
            for k in 0..3 {
                let other = length[(k + 1) % 3].max(length[(k + 2) % 3]);
                if length[k] <= other * (1. + 1e-9) {
                    let [i, j] = sides[k];
                    threads.insert([i.min(j), i.max(j)]);
                }
            }
        }
        // Opposite vertex of an edge seen once, None after its second face.
        let mut edges: HashMap<[usize; 2], Option<usize>> = HashMap::new();
        for t in 0..mesh.triangles.len() {
            let [a, b, c] = mesh.triangles[t];
            for [i, j, k] in [[a, b, c], [b, c, a], [c, a, b]] {
                let key = [i.min(j), i.max(j)];
                match edges.get(&key).copied() {
                    None => {
                        let length = norm(sub(mesh.rest[i], mesh.rest[j]))?;
                        let woven = threads.contains(&key);
                        if woven {
                            mesh.threads.push(mesh.constraints.len());
                        }
                        let stiffness = if woven { stretch } else { shear };
                        mesh.constraints.push(([i, j], length, stiffness));
                        mesh.link(i, j);
                        edges.insert(key, Some(k));
                    }
                    Some(Some(other)) => {
                        let span = norm(sub(mesh.rest[k], mesh.rest[other]))?;
                        mesh.constraints.push(([k, other], span, bend));
                        mesh.link(k, other);
                        edges.insert(key, None);
                    }
                    Some(None) => return None,
                }
            }
        }
        for s in 0..mesh.seams.len() {
            let [a, b] = mesh.seams[s];
            if a == b || mesh.adjacent[a].contains(&b) {
                return None;
            }
            mesh.constraints.push(([a, b], 0., 1.));
            mesh.link(a, b);
        }
        mesh.interleave();
        // A path along mesh edges bounds extension without pulling folded
        // layers together.
        let mut anchor: Vec<Option<usize>> = (0..n).map(|i| mesh.pinned[i].then_some(i)).collect();
        let mut reach = vec![0.; n];
        let mut queue = mesh.pins.clone();
        let mut head = 0;
        while let Some(&i) = queue.get(head) {
            head += 1;
            for &j in &mesh.adjacent[i] {
                if anchor[j].is_some() || !edges.contains_key(&[i.min(j), i.max(j)]) {
                    continue;
                }
                anchor[j] = anchor[i];
                reach[j] = reach[i] + norm(sub(mesh.rest[i], mesh.rest[j]))?;
                queue.push(j);
            }
        }
        for i in 0..n {
            let bound = anchor[i].filter(|_| !mesh.pinned[i]);
            mesh.anchors
                .extend([bound.map_or(-1., |a| a as f64), reach[i]]);
        }
        if mesh.flags & (SWEEP_PINNED | SWEEP_ROUNDED) != 0 {
            mesh.flags |= MEASURE_SELF;
            mesh.fixed = mesh
                .triangles
                .iter()
                .filter(|t| t.iter().all(|&i| mesh.pinned[i]))
                .copied()
                .collect();
        }
        Some(mesh)
    }

    /// Order the sweep in waves that share no vertex, so a processor can overlap
    /// the rows of a wave. Rows with a common vertex keep their order: the result
    /// stays the same to the last bit.
    fn interleave(&mut self) {
        let mut ready = vec![0; self.rest.len()];
        let wave: Vec<usize> = (self.constraints.iter())
            .map(|&([a, b], ..)| {
                let wave = ready[a].max(ready[b]);
                (ready[a], ready[b]) = (wave + 1, wave + 1);
                wave
            })
            .collect();
        let mut order: Vec<usize> = (0..wave.len()).collect();
        order.sort_by_key(|&row| wave[row]);
        let mut place = vec![0; order.len()];
        for (to, &from) in order.iter().enumerate() {
            place[from] = to;
        }
        self.constraints = order.iter().map(|&row| self.constraints[row]).collect();
        self.threads.iter_mut().for_each(|row| *row = place[*row]);
    }

    fn link(&mut self, a: usize, b: usize) {
        for (i, j) in [(a, b), (b, a)] {
            if !self.adjacent[i].contains(&j) {
                self.adjacent[i].push(j);
            }
        }
    }

    /// Visit nonadjacent pairs closer than two thicknesses, in vertex order.
    fn close_pairs(
        &self,
        positions: &mut [Vec3],
        mut visit: impl FnMut(&mut [Vec3], usize, usize, f64) -> Option<()>,
    ) -> Option<()> {
        let size = 2. * self.thickness;
        // Cells four times the search radius: most searches meet one or two
        // cells per axis, not three.
        let cell = |x: f64| (x / (4. * size)).floor() as i64;
        let mut bins = Bins::with_capacity_and_hasher(positions.len(), Default::default());
        let end = positions.len();
        let mut after = vec![end; end];
        for i in 0..end {
            let [x, y, z] = positions[i].map(|x| cell(x - size)..=cell(x + size));
            for u in x {
                for v in y.clone() {
                    for w in z.clone() {
                        let mut next = bins.get(&[u, v, w]).map_or(end, |cell| cell[0]);
                        while next < end {
                            let j = next;
                            next = after[j];
                            let [a, b, c] = sub(positions[i], positions[j]);
                            if a * a + b * b + c * c < size * size && !self.adjacent[i].contains(&j)
                            {
                                visit(positions, i, j, norm([a, b, c])?)?;
                            }
                        }
                    }
                }
            }
            bins.entry(positions[i].map(cell))
                .and_modify(|[_, last]| after[std::mem::replace(last, i)] = i)
                .or_insert([i, i]);
        }
        Some(())
    }

    fn separate(&self, positions: &mut [Vec3]) -> Option<()> {
        let size = 2. * self.thickness;
        self.close_pairs(positions, |p, i, j, _| {
            let mut row = [0.; 13];
            row[0] = 2.;
            row[1..4].copy_from_slice(&p[i]);
            row[4..7].copy_from_slice(&p[j]);
            row[7..13].copy_from_slice(&[self.inverse[i], self.inverse[j], 0., 1., size, 1.]);
            let out = unpack(&spatial::cloth_project(&row)?);
            (p[i], p[j]) = (out[0], out[1]);
            Some(())
        })
    }

    fn sweep_pinned(&self, before: &[Vec3], positions: &mut [Vec3]) -> Option<()> {
        let size = 2. * self.thickness;
        let rounded = self.flags & SWEEP_ROUNDED != 0;
        for i in 0..positions.len() {
            if self.inverse[i] == 0. {
                continue;
            }
            let mut contacts: Vec<f64> = Vec::new();
            let predicted = positions[i];
            let mut candidate = predicted;
            for pass in 0.. {
                let known = contacts.len();
                for face in &self.fixed {
                    if face.iter().any(|j| self.adjacent[i].contains(j)) {
                        continue;
                    }
                    let [a, b, c] = *face;
                    let ab = sub(before[b], before[a]);
                    let ac = sub(before[c], before[a]);
                    let start = sub(before[i], before[a]);
                    let end = sub(candidate, positions[a]);
                    let clear = (0..3).any(|k| {
                        start[k].min(end[k]) > 0_f64.max(ab[k]).max(ac[k]) + size
                            || start[k].max(end[k]) < 0_f64.min(ab[k]).min(ac[k]) - size
                    });
                    if clear {
                        continue;
                    }
                    let mut row = [size; 13];
                    row[1..].copy_from_slice([start, end, ab, ac].as_flattened());
                    if rounded {
                        let correction = spatial::translating_triangle(row)?;
                        if norm(correction)? > 1e-11 {
                            contacts.extend(correction);
                            contacts.extend(sub(candidate, predicted));
                        }
                    } else {
                        let correction = spatial::translating_face(row)?;
                        shift(&mut positions[i], correction, 1.);
                        candidate = positions[i];
                    }
                }
                if contacts.len() == known {
                    break;
                }
                if pass >= 16 {
                    return None;
                }
                let delta = if contacts.len() == 6 {
                    [contacts[0], contacts[1], contacts[2]]
                } else {
                    spatial::shifted_contact_planes(&contacts)?
                };
                candidate = std::array::from_fn(|k| predicted[k] + delta[k]);
                if self.fixed.len() == 1 {
                    break;
                }
            }
            positions[i] = candidate;
        }
        Some(())
    }

    fn self_surface(&self, positions: &[Vec3]) -> Option<f64> {
        let mut order: Vec<usize> = (0..positions.len()).collect();
        order.sort_by(|&i, &j| positions[i][0].total_cmp(&positions[j][0]));
        let size = 2. * self.thickness;
        let mut depth = 0_f64;
        for face in &self.triangles {
            let [a, b, c] = face.map(|i| positions[i]);
            let low: Vec3 = std::array::from_fn(|k| a[k].min(b[k]).min(c[k]) - size);
            let high: Vec3 = std::array::from_fn(|k| a[k].max(b[k]).max(c[k]) + size);
            let left = order.partition_point(|&i| positions[i][0] < low[0]);
            for &i in &order[left..] {
                let p = positions[i];
                if p[0] > high[0] {
                    break;
                }
                if (1..3).any(|k| p[k] < low[k] || p[k] > high[k])
                    || face.contains(&i)
                    || face.iter().any(|j| self.adjacent[i].contains(j))
                {
                    continue;
                }
                let mut row = [size; 10];
                row[1..].copy_from_slice([sub(a, p), sub(b, p), sub(c, p)].as_flattened());
                depth = depth.max(spatial::surface_depth(&row)?);
            }
        }
        Some(depth)
    }

    /// Geometry of the committed sheet. Durations stay zero.
    fn measure(&self, state: &State) -> Option<Report> {
        let p = &state.positions;
        let mut report = Report::default();
        // Along threads only: a fold shortens the span across it without
        // straining the fabric.
        for &t in &self.threads {
            let ([a, b], rest, _) = self.constraints[t];
            let gap = norm(sub(p[a], p[b]))?;
            report.max_strain = report.max_strain.max((gap / rest - 1.).abs());
        }
        for &[a, b] in &self.seams {
            report.seam_gap = report.seam_gap.max(norm(sub(p[a], p[b]))?);
        }
        for (&i, &target) in self.pins.iter().zip(&state.pose.pins) {
            report.pin_error = report.pin_error.max(norm(sub(p[i], target))?);
        }
        if let Some((center, radius)) = state.pose.sphere {
            let radius = radius + self.thickness;
            for &x in p {
                report.depth = report.depth.max(radius - norm(sub(x, center))?);
            }
            let mut rows = vec![radius];
            for &i in self.triangles.as_flattened() {
                rows.extend(sub(p[i], center));
            }
            report.surface_depth = spatial::surface_depth(&rows)?;
        }
        for limb in &state.pose.limbs {
            for &x in p {
                let (_, [a, b, c, radius]) = on_axis(limb, x);
                let gap = norm(sub(x, [a, b, c]))?;
                report.depth = report.depth.max(radius + self.thickness - gap);
            }
        }
        let size = 2. * self.thickness;
        self.close_pairs(&mut p.clone(), |_, _, _, gap| {
            report.self_depth = report.self_depth.max(size - gap);
            Some(())
        })?;
        if self.flags & MEASURE_SELF != 0 {
            report.self_surface_depth = self.self_surface(p)?;
        }
        Some(report)
    }

    fn step(&self, s: &mut State, dt: f64) -> Option<()> {
        let prev = std::mem::replace(&mut s.pose, s.next.clone());
        let [_, _, _, _, damping, friction, capacity] = self.fabric;
        let [rain, heat] = std::mem::take(&mut s.load);
        s.water = crate::cloth_moisture([capacity, self.dry, s.water[0], s.water[4], rain, heat])?;
        let wet = self.dry / (self.dry + s.water[0]);
        let steps = SPLIT * self.substeps;
        let substeps = f64::from(steps);
        let h = dt / substeps;
        let mut previous = prev.sphere;
        // Limbs move linearly over the tick once both ends of the motion exist.
        let start = if prev.limbs.len() == s.pose.limbs.len() {
            prev.limbs.clone()
        } else {
            s.pose.limbs.clone()
        };
        let limbs_at = |end: &[Limb], t: f64| -> Vec<Limb> {
            let pairs = start.iter().zip(end);
            pairs
                .map(|(a, b)| [blend(&a[0], &b[0], t), blend(&a[1], &b[1], t)])
                .collect()
        };
        let mut opened = s.positions.clone();
        for step in 1..=steps {
            // Self-contact and pinned faces are resolved once per substep.
            let (first, whole) = (step % SPLIT == 1, step % SPLIT == 0);
            let step = f64::from(step);
            let mut before = s.positions.clone();
            if first {
                opened.clone_from(&before);
            }
            fabric::advance(
                h,
                self.gravity,
                wet,
                s.pose.wind,
                &self.inverse,
                &self.triangles,
                &mut s.positions,
                &s.velocity,
            )?;
            for (j, &i) in self.pins.iter().enumerate() {
                s.positions[i] = prev.pins[j];
                let travel = sub(s.pose.pins[j], prev.pins[j]);
                shift(&mut s.positions[i], travel, step / substeps);
            }
            let mut sphere = s.pose.sphere;
            if let (Some((center, radius)), Some((from, start))) = (sphere, prev.sphere)
                && step < substeps
            {
                let mut at = from;
                shift(&mut at, sub(center, from), step / substeps);
                sphere = Some((at, start + (radius - start) * step / substeps));
            }
            let limbs = [step - 1., step].map(|k| limbs_at(&s.pose.limbs, k / substeps));
            let p = s.positions.as_flattened_mut();
            spatial::relax(p, &self.inverse, Some(&self.anchors), &self.constraints)?;
            // A push made once per substep sets a speed over all its steps.
            let mut pushed = Vec::new();
            if whole {
                pushed.clone_from(&s.positions);
                self.separate(&mut s.positions)?;
                for (from, &to) in pushed.iter_mut().zip(&s.positions) {
                    *from = sub(to, *from);
                }
            }
            self.limb_contacts(&limbs, &before, &mut s.positions)?;
            if let Some((center, radius)) = sphere {
                let radius = radius + self.thickness;
                let swept = previous.map(|(from, r)| (from, r + self.thickness));
                if let Some((from, start)) = swept {
                    s.sweep = [start, radius, center[0], center[1], center[2]];
                    s.before = before.iter().flat_map(|&p| sub(p, from)).collect();
                    s.positions = self.faces_against(s, spatial::cloth_face_batch)?;
                }
                for (i, &origin) in before.iter().enumerate() {
                    if self.inverse[i] == 0. {
                        continue;
                    }
                    let prior = s.positions[i];
                    let p = &mut s.positions[i];
                    if let Some((from, start)) = swept {
                        let from = sub(origin, from);
                        let to = sub(*p, center);
                        let correction = if start == radius {
                            spatial::sweep(from, to, radius)?
                        } else {
                            let mut row = [start; 8];
                            row[..6].copy_from_slice([from, to].as_flattened());
                            row[7] = radius;
                            spatial::sweep_radius(row)?
                        };
                        shift(p, correction, 1.);
                    }
                    let mut out = sub(*p, center);
                    let r = norm(out)?;
                    if r < radius {
                        if r == 0. {
                            out[2] = 1.;
                        }
                        shift(p, out, (radius - r) / if r == 0. { 1. } else { r });
                    }
                    let push = sub(*p, prior);
                    if push.iter().any(|&x| x != 0.) {
                        let motion = previous.map_or([0.; 3], |(from, _)| sub(center, from));
                        let mut row = [friction; 7];
                        row[..3].copy_from_slice(&sub(sub(prior, origin), motion));
                        row[3..6].copy_from_slice(&push);
                        shift(p, spatial::friction(row)?, 1.);
                    }
                }
            }
            if whole && !self.fixed.is_empty() {
                let free = s.positions.clone();
                self.sweep_pinned(&opened, &mut s.positions)?;
                for ((push, &from), &to) in pushed.iter_mut().zip(&free).zip(&s.positions) {
                    shift(push, sub(to, from), 1.);
                }
            }
            if self.flags & PROJECT_SURFACE != 0
                && let Some((center, radius)) = sphere
            {
                s.sweep[1] = radius + self.thickness;
                s.sweep[2..].copy_from_slice(&center);
                s.positions = self.faces_against(s, spatial::cloth_endpoint_batch)?;
            }
            previous = sphere;
            for (from, push) in before.iter_mut().zip(pushed) {
                shift(from, push, 1. - 1. / f64::from(SPLIT));
            }
            fabric::settle(h, damping, &mut before, &s.positions)?;
            s.velocity = before;
        }
        let old = s.report;
        let mut next = self.measure(s)?;
        let lasting = |depth: f64, seconds: f64| {
            if depth > NOTICEABLE { seconds + dt } else { 0. }
        };
        next.self_surface_seconds = lasting(next.self_surface_depth, old.self_surface_seconds);
        next.surface_seconds = lasting(next.surface_depth, old.surface_seconds);
        next.sphere_seconds = lasting(next.depth, old.sphere_seconds);
        next.self_seconds = lasting(next.self_depth, old.self_seconds);
        let worst = next
            .surface_depth
            .max(next.depth)
            .max(next.self_depth)
            .max(next.self_surface_depth);
        next.overlap_seconds = lasting(worst, old.overlap_seconds);
        s.report = next;
        Some(())
    }

    /// Push free vertices out of each limb, then resist sliding along it. There
    /// is no sweep, so a limb must travel less than its radius per substep.
    fn limb_contacts(
        &self,
        [from, to]: &[Vec<Limb>; 2],
        before: &[Vec3],
        positions: &mut [Vec3],
    ) -> Option<()> {
        for (old, limb) in from.iter().zip(to) {
            // A sphere around the whole limb rules most vertices out cheaply.
            let [a, b] = limb;
            let middle: Vec3 = std::array::from_fn(|k| (a[k] + b[k]) / 2.);
            let half = norm(sub([a[0], a[1], a[2]], middle))?;
            let reach = half + a[3].max(b[3]) + self.thickness;
            let far = reach * reach * (1. + 1e-9);
            for (i, p) in positions.iter_mut().enumerate() {
                let [x, y, z] = sub(*p, middle);
                if self.inverse[i] == 0. || x * x + y * y + z * z > far {
                    continue;
                }
                let (t, [x, y, z, radius]) = on_axis(limb, *p);
                let radius = radius + self.thickness;
                let mut out = sub(*p, [x, y, z]);
                let [x2, y2, z2] = out.map(|v| v * v);
                if x2 + y2 + z2 >= radius * radius {
                    continue;
                }
                let gap = norm(out)?;
                if gap == 0. {
                    out[2] = 1.;
                }
                let prior = *p;
                let reach = if gap == 0. { 1. } else { gap };
                shift(p, out, (radius - gap) / reach);
                let [a, b, c, _] = blend(&old[0], &old[1], t);
                let motion = sub([x, y, z], [a, b, c]);
                let mut row = [self.fabric[5]; 7];
                row[..3].copy_from_slice(&sub(sub(prior, before[i]), motion));
                row[3..6].copy_from_slice(&sub(*p, prior));
                shift(p, spatial::friction(row)?, 1.);
            }
        }
        Some(())
    }

    fn faces_against(
        &self,
        s: &State,
        solve: impl Fn(&[f64]) -> Option<Vec<f64>>,
    ) -> Option<Vec<Vec3>> {
        let mut row = vec![s.positions.len() as f64];
        row.extend(s.sweep);
        row.extend(&self.inverse);
        row.extend(&s.before);
        row.extend(s.positions.as_flattened());
        row.extend(&self.faces);
        Some(unpack(&solve(&row)?))
    }
}

impl Cloth {
    /// Packed pattern: fabric[7], gravity, thickness, substeps, flags, then
    /// vertex, triangle, pin and seam counts, xyz, and zero-based indices.
    pub fn decode(input: &[f64]) -> Option<Self> {
        let (header, data) = input.split_first_chunk::<15>()?;
        let word = |x: f64| (f64::from(x as u32) == x).then_some(x as u32);
        let [vertices, triangles, pins, seams] = [11, 12, 13, 14].map(|i| word(header[i]));
        let (positions, ids) = data.split_at_checked(3 * vertices? as usize)?;
        let ids: Vec<u32> = ids.iter().map(|&x| word(x)).collect::<Option<_>>()?;
        let (triangles, rest) = ids.split_at_checked(3 * triangles? as usize)?;
        let (pins, seams_rows) = rest.split_at_checked(pins? as usize)?;
        if seams_rows.len() != 2 * seams? as usize {
            return None;
        }
        Self::new(&Pattern {
            fabric: *header.first_chunk()?,
            gravity: header[7],
            thickness: header[8],
            substeps: word(header[9])?,
            flags: word(header[10])?,
            positions,
            triangles,
            pins,
            seams: seams_rows,
        })
    }

    pub fn new(pattern: &Pattern) -> Option<Self> {
        let mesh = Mesh::new(pattern)?;
        let pose = Pose {
            wind: None,
            pins: mesh.pins.iter().map(|&i| mesh.rest[i]).collect(),
            sphere: None,
            limbs: Vec::new(),
        };
        let n = mesh.rest.len();
        let mut state = State {
            positions: mesh.rest.clone(),
            velocity: vec![[0.; 3]; n],
            next: pose.clone(),
            pose,
            load: [0.; 2],
            water: crate::cloth_moisture([pattern.fabric[6], mesh.dry, 0., 20., 0., 0.])?,
            sweep: [0.; 5],
            before: vec![0.; 3 * n],
            report: Report::default(),
        };
        state.report = mesh.measure(&state)?;
        Some(Self { mesh, state })
    }

    /// Stage the input for the next step. Later calls replace pins, wind and
    /// sphere, and add rain (kg) and heat (J). Rejected input changes nothing.
    /// Pins hold xyz per pinned vertex in pattern order.
    pub fn pose(
        &mut self,
        pins: &[f64],
        wind: Option<Vec3>,
        sphere: Option<[f64; 4]>,
        [rain, heat]: [f64; 2],
    ) -> Option<()> {
        let finite = |v: &[f64]| v.iter().all(|x| x.is_finite());
        let load = [self.state.load[0] + rain, self.state.load[1] + heat];
        if pins.len() != 3 * self.mesh.pins.len()
            || !finite(pins)
            || wind.is_some_and(|v| !finite(&v))
            || sphere.is_some_and(|v| !finite(&v) || v[3] <= 0.)
            || rain < 0.
            || heat < 0.
            || !finite(&load)
        {
            return None;
        }
        let pins = unpack(pins);
        for &[a, b, c] in &self.mesh.fixed {
            let slot = |i| self.mesh.pins.iter().position(|&p| p == i);
            for j in [b, c] {
                let edge = sub(self.mesh.rest[j], self.mesh.rest[a]);
                let current = sub(pins[slot(j)?], pins[slot(a)?]);
                if norm(sub(current, edge))? > 1e-12 * norm(edge)?.max(1.) {
                    return None;
                }
            }
        }
        self.state.load = load;
        self.state.next = Pose {
            wind,
            pins,
            sphere: sphere.map(|[x, y, z, r]| ([x, y, z], r)),
            limbs: std::mem::take(&mut self.state.next.limbs),
        };
        Some(())
    }

    /// Stage the limbs of a body for the next step and those after it. Each row
    /// is one tapered capsule: end xyz and radius, then the other end. Up to 64
    /// rows. An empty slice removes the body. Rejected input changes nothing.
    pub fn limbs(&mut self, rows: &[f64]) -> Option<()> {
        let (ends, rest) = rows.as_chunks::<4>();
        let (limbs, odd) = ends.as_chunks::<2>();
        if !rest.is_empty()
            || !odd.is_empty()
            || limbs.len() > 64
            || !rows.iter().all(|x| x.is_finite())
            || ends.iter().any(|end| end[3] <= 0.)
        {
            return None;
        }
        self.state.next.limbs = limbs.to_vec();
        Some(())
    }

    /// Packed pose: wind flag, wind xyz, sphere flag, center xyz, radius,
    /// rain kg, heat J, then pin xyz. Values behind a zero flag are ignored.
    pub fn stage(&mut self, input: &[f64]) -> Option<()> {
        let (&[air, x, y, z, ball, a, b, c, radius, rain, heat], pins) =
            input.split_first_chunk::<11>()?;
        if ![air, ball].iter().all(|x| matches!(x, 0. | 1.)) {
            return None;
        }
        self.pose(
            pins,
            (air == 1.).then_some([x, y, z]),
            (ball == 1.).then_some([a, b, c, radius]),
            [rain, heat],
        )
    }

    /// Advance one tick. On failure the committed state and staged pose stay.
    pub fn step(&mut self, seconds: f64) -> Option<()> {
        if !(seconds > 0. && seconds <= 1. / 30.) {
            return None;
        }
        let mut next = self.state.clone();
        self.mesh.step(&mut next, seconds)?;
        self.state = next;
        Some(())
    }

    pub fn positions(&self) -> &[f64] {
        self.state.positions.as_flattened()
    }
    /// Oriented faces in solver order.
    pub fn triangles(&self) -> impl Iterator<Item = u32> {
        self.mesh.triangles.as_flattened().iter().map(|&i| i as u32)
    }
    pub fn dry_kg(&self) -> f64 {
        self.mesh.dry
    }
    /// Retained, absorbed, evaporated, runoff kg, temperature C, unused J.
    pub fn water(&self) -> [f64; 6] {
        self.state.water
    }
    pub fn report(&self) -> Report {
        self.state.report
    }
    pub fn wet_kg(&self) -> f64 {
        self.mesh.dry + self.state.water[0]
    }
    /// Dry kg, water[6], then the report in field order.
    pub fn summary(&self) -> [f64; 19] {
        let [a, b, c, d, e, f] = self.state.water;
        let r = self.state.report;
        [
            self.mesh.dry,
            a,
            b,
            c,
            d,
            e,
            f,
            r.max_strain,
            r.pin_error,
            r.seam_gap,
            r.self_depth,
            r.self_surface_depth,
            r.depth,
            r.surface_depth,
            r.self_surface_seconds,
            r.surface_seconds,
            r.sphere_seconds,
            r.self_seconds,
            r.overlap_seconds,
        ]
    }
}

/// Traces recorded from the TypeScript solver before it moved here. WASM
/// matches them exactly. Native libm rounds hypot differently. The limb trace
/// was recorded from this solver.
#[test]
fn cloth_world_v1() {
    let close = |a: &[f64], b: &[f64]| {
        assert_eq!(a.len(), b.len());
        assert!(a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-9));
    };
    let mut world = None;
    for line in concat!(
        include_str!("../../../benchmarks/fixtures/cloth-world-v1.txt"),
        include_str!("../../../benchmarks/fixtures/cloth-limbs-v1.txt")
    )
    .lines()
    {
        let (kind, data) = line.split_once(' ').unwrap();
        let data: Vec<f64> = data.split(' ').map(|v| v.parse().unwrap()).collect();
        if kind == "pattern" {
            world = Cloth::decode(&data);
        }
        let world = world.as_mut().unwrap();
        match kind {
            "limbs" => world.limbs(&data).unwrap(),
            "pose" => {
                world.stage(&data).unwrap();
                world.step(1. / 60.).unwrap();
            }
            "summary" => close(&world.summary(), &data),
            "positions" => close(world.positions(), &data),
            _ => assert_eq!(kind, "pattern"),
        }
    }
}

#[test]
fn rejected_input_keeps_state() {
    let positions = [0., 0., 0., 1., 0., 0., 0., 1., 0.];
    let pattern = Pattern {
        fabric: FABRICS[0],
        gravity: 9.81,
        thickness: 0.01,
        substeps: 3,
        flags: 0,
        positions: &positions,
        triangles: &[0, 1, 2],
        pins: &[0],
        seams: &[],
    };
    assert!(
        Cloth::new(&Pattern {
            pins: &[0, 0],
            ..pattern
        })
        .is_none()
    );
    assert!(
        Cloth::new(&Pattern {
            pins: &[3],
            ..pattern
        })
        .is_none()
    );
    assert!(
        Cloth::new(&Pattern {
            seams: &[0, 1],
            ..pattern
        })
        .is_none()
    );
    assert!(
        Cloth::new(&Pattern {
            substeps: 0,
            ..pattern
        })
        .is_none()
    );
    let mut world = Cloth::new(&pattern).unwrap();
    let start = world.positions().to_vec();
    assert!(world.pose(&[0.; 2], None, None, [0.; 2]).is_none());
    assert!(world.pose(&[0.; 3], None, Some([0.; 4]), [0.; 2]).is_none());
    assert!(world.pose(&[0.; 3], None, None, [-1., 0.]).is_none());
    assert!(world.step(1.).is_none());
    // Finite input that overflows inside the solver must not commit.
    world
        .pose(&[0.; 3], Some([f64::MAX; 3]), None, [0.; 2])
        .unwrap();
    assert!(world.step(1. / 60.).is_none());
    assert_eq!(world.positions(), start);
    world.pose(&[0.; 3], None, None, [0.; 2]).unwrap();
    world.step(1. / 60.).unwrap();
    assert_eq!(world.positions()[..3], start[..3]);
    assert!(world.positions()[4] < 0.);
}

/// A square sheet dropped flat onto a level tapered limb.
#[test]
fn sheet_rests_on_a_limb() {
    let side = 13;
    let at = |i: usize| 0.05 * (i as f64 - 6.);
    let mut positions = Vec::new();
    let mut triangles = Vec::new();
    for j in 0..side {
        for i in 0..side {
            positions.extend([at(i), 0.2, at(j)]);
            if i + 1 < side && j + 1 < side {
                let a = (j * side + i) as u32;
                let b = a + side as u32;
                triangles.extend([a, b, a + 1, a + 1, b, b + 1]);
            }
        }
    }
    let mut cloth = Cloth::new(&Pattern {
        fabric: FABRICS[1],
        gravity: 9.80665,
        thickness: 0.004,
        substeps: 6,
        flags: 0,
        positions: &positions,
        triangles: &triangles,
        pins: &[],
        seams: &[],
    })
    .unwrap();
    let limb = [-0.6, 0., 0., 0.1, 0.6, 0., 0., 0.08];
    assert!(cloth.limbs(&limb[..7]).is_none());
    assert!(cloth.limbs(&[f64::NAN; 8]).is_none());
    assert!(cloth.limbs(&[0.; 8]).is_none());
    assert!(cloth.limbs(&limb.repeat(65)).is_none());
    cloth.limbs(&limb).unwrap();
    for _ in 0..90 {
        cloth.pose(&[], None, None, [0.; 2]).unwrap();
        cloth.step(1. / 60.).unwrap();
    }
    // The middle lies on top while both hems hang beside the limb.
    let y = |i: usize| cloth.positions()[3 * i + 1];
    let middle = y(side * 6 + 6);
    assert!((middle - 0.094).abs() < 0.01, "{middle}");
    assert!(
        y(6) < 0. && y(side * 12 + 6) < 0.,
        "{} {}",
        y(6),
        y(side * 12 + 6)
    );
    assert!(cloth.report().depth < 0.002, "{:?}", cloth.report());
    // Its swing dies out and leaves no jitter.
    let mut before = Vec::new();
    for _ in 0..1200 {
        before = cloth.positions().to_vec();
        cloth.step(1. / 60.).unwrap();
    }
    let pairs = before.iter().zip(cloth.positions());
    let moved = pairs.fold(0_f64, |m, (a, b)| m.max((a - b).abs()));
    assert!(moved < 1e-5, "{moved} m in one tick");
    let middle = cloth.positions()[3 * (side * 6 + 6) + 1];
    // Lifting the limb carries the sheet. Removing it lets the sheet fall.
    for tick in 1..=30 {
        let mut up = limb;
        up[1] = 0.005 * f64::from(tick);
        up[5] = up[1];
        cloth.limbs(&up).unwrap();
        cloth.step(1. / 60.).unwrap();
    }
    let lifted = cloth.positions()[3 * (side * 6 + 6) + 1];
    assert!((lifted - middle - 0.15).abs() < 0.015, "{lifted} {middle}");
    cloth.limbs(&[]).unwrap();
    for _ in 0..30 {
        cloth.step(1. / 60.).unwrap();
    }
    assert!(cloth.positions()[3 * (side * 6 + 6) + 1] < lifted - 0.3);
}

#[test]
fn waves_keep_the_order_at_every_vertex() {
    let positions: Vec<f64> = (0..16)
        .flat_map(|i| [f64::from(i % 4), f64::from(i / 4), 0.])
        .collect();
    let triangles: Vec<u32> = (0..12)
        .filter(|i| i % 4 < 3)
        .flat_map(|a| [a, a + 4, a + 1, a + 1, a + 4, a + 5])
        .collect();
    let pattern = Pattern {
        fabric: FABRICS[1],
        gravity: 9.81,
        thickness: 0.004,
        substeps: 3,
        flags: 0,
        positions: &positions,
        triangles: &triangles,
        pins: &[],
        seams: &[],
    };
    let mut mesh = Mesh::new(&pattern).unwrap();
    mesh.constraints.reverse();
    let last = mesh.constraints.len() - 1;
    mesh.threads.iter_mut().for_each(|row| *row = last - *row);
    let seen = |mesh: &Mesh| -> Vec<Vec<[usize; 2]>> {
        let pairs = mesh.constraints.iter().map(|row| row.0);
        let at = |i| pairs.clone().filter(|pair| pair.contains(&i)).collect();
        (0..mesh.rest.len()).map(at).collect()
    };
    let threads = |mesh: &Mesh| -> Vec<[usize; 2]> {
        let rows = mesh.threads.iter();
        rows.map(|&row| mesh.constraints[row].0).collect()
    };
    let before = (seen(&mesh), threads(&mesh));
    let pairs: Vec<_> = mesh.constraints.iter().map(|row| row.0).collect();
    mesh.interleave();
    assert_eq!((seen(&mesh), threads(&mesh)), before);
    let after: Vec<_> = mesh.constraints.iter().map(|row| row.0).collect();
    assert_ne!(after, pairs);
}

#[test]
fn threads_do_not_depend_on_the_cut() {
    let sheet = |turn: f64| {
        let (sin, cos) = turn.sin_cos();
        let mut positions = Vec::new();
        let mut triangles = Vec::new();
        for j in 0..4_u32 {
            for i in 0..4_u32 {
                let [x, y] = [i, j].map(|k| 0.05 * f64::from(k));
                positions.extend([x * cos, y * cos - x * sin * sin, x * sin * cos + y * sin]);
                if i < 3 && j < 3 {
                    let a = 4 * j + i;
                    triangles.extend([a, a + 4, a + 1, a + 1, a + 4, a + 5]);
                }
            }
        }
        let pattern = Pattern {
            fabric: FABRICS[1],
            gravity: 9.80665,
            thickness: 0.004,
            substeps: 3,
            flags: 0,
            positions: &positions,
            triangles: &triangles,
            pins: &[],
            seams: &[],
        };
        let mesh = Mesh::new(&pattern).unwrap();
        let stiffness: Vec<f64> = mesh.constraints.iter().map(|c| c.2).collect();
        (mesh.threads, stiffness)
    };
    let flat = sheet(0.);
    assert_eq!(flat.0.len(), 24);
    assert_eq!(flat, sheet(0.7));
}

#[test]
fn load_over_a_limb_does_not_stretch_threads() {
    let rows = 40;
    let positions: Vec<f64> = (0..3 * rows)
        .flat_map(|i| [(i % 3) as f64 * 0.04, (i / 3) as f64 * -0.04, 0.])
        .collect();
    let triangles: Vec<u32> = (0..3 * (rows as u32 - 1))
        .filter(|i| i % 3 < 2)
        .flat_map(|a| [a, a + 3, a + 1, a + 1, a + 3, a + 4])
        .collect();
    let mut cloth = Cloth::new(&Pattern {
        fabric: FABRICS[1],
        gravity: 9.81,
        thickness: 0.004,
        substeps: 4,
        flags: 0,
        positions: &positions,
        triangles: &triangles,
        pins: &[0, 1, 2],
        seams: &[],
    })
    .unwrap();
    // Pushed 8 cm sideways, so no straight line to the pins carries the load.
    let limb = [-0.2, -0.12, 0.02, 0.06, 0.3, -0.12, 0.02, 0.06];
    cloth.limbs(&limb).unwrap();
    for _ in 0..240 {
        cloth.step(1. / 60.).unwrap();
    }
    let strain = cloth.report().max_strain;
    assert!(strain < 0.02, "{strain}");
}
