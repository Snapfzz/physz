//! One free-flight tick with constant vertical acceleration and world angular velocity.
use std::num::NonZeroU32;

fn norm(q: [f64; 4]) -> f64 {
    q.iter().map(|v| v * v).sum::<f64>().sqrt()
}

fn valid(state: &[f64], acceleration: f64) -> bool {
    acceleration.is_finite()
        && state.iter().all(|v| v.is_finite())
        && (norm([state[6], state[7], state[8], state[9]]) - 1.).abs() <= 1e-9
}

/// Position (m), velocity (m/s), orientation (xyzw), angular velocity (rad/s).
/// Acceleration is signed along +Y. A rejected tick leaves the caller's state intact.
pub fn step(state: [f64; 13], acceleration: f64, hz: u32) -> Option<[f64; 13]> {
    let dt = crate::tick_seconds(NonZeroU32::new(hz)?);
    if !valid(&state, acceleration) {
        return None;
    }
    let [_, _, _, _, _, _, x, y, z, w, ax, ay, az] = state;
    let mut next = state;
    let dv = acceleration * dt;
    for axis in 0..3 {
        let mid = state[axis + 3] + if axis == 1 { dv * 0.5 } else { 0.0 };
        next[axis] += dt * mid;
    }
    next[4] += dv;
    let speed = ax.hypot(ay).hypot(az);
    if speed > 0.0 {
        let (s, r) = (speed * dt * 0.5).sin_cos();
        let [i, j, k] = [ax, ay, az].map(|v| v / speed * s);
        let q = [
            r * x + i * w + j * z - k * y,
            r * y + j * w + k * x - i * z,
            r * z + k * w + i * y - j * x,
            r * w - i * x - j * y - k * z,
        ];
        let n = norm(q);
        next[6..10].copy_from_slice(&q.map(|v| v / n));
    }
    next.iter().all(|v| v.is_finite()).then_some(next)
}

/// One signed Y acceleration after each 13-component body. Publish only a complete batch.
pub fn batch(data: &mut [f64], hz: u32) -> Option<()> {
    let (rows, tail) = data.as_chunks::<14>();
    if rows.is_empty() || !tail.is_empty() {
        return None;
    }
    let mut staged = Vec::with_capacity(rows.len());
    for row in rows {
        staged.push(step(row[..13].try_into().ok()?, row[13], hz)?);
    }
    for (row, next) in data.as_chunks_mut::<14>().0.iter_mut().zip(staged) {
        row[..13].copy_from_slice(&next);
    }
    Some(())
}

#[test]
fn flight_v1() {
    for row in include_str!("../../../benchmarks/fixtures/flight-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        assert_eq!(v.len(), 26);
        let result = step(v[3..16].try_into().unwrap(), v[1], v[0] as u32);
        let mut packed = vec![0.0; 14];
        packed[3] = 1.0;
        packed[9] = 1.0;
        packed.extend_from_slice(&v[3..16]);
        packed.push(v[1]);
        let before = packed.clone();
        let mut store = Motion::default();
        let candidate = store.stage(Some(&packed), v[0] as u32).map(<[f64]>::to_vec);
        assert_eq!(batch(&mut packed, v[0] as u32).is_some(), result.is_some());
        assert_eq!(store.commit(), result.is_some());
        if let Some(values) = candidate {
            assert_eq!(values, packed);
        }
        if v[2] == 0.0 {
            assert_eq!(packed, before);
            assert!(result.is_none());
            continue;
        }
        let actual = result.unwrap();
        assert_eq!(packed[14..27], actual);
        assert_eq!(actual[10..], v[13..16]);
        for (a, b) in actual.iter().zip(&v[16..]) {
            assert!((a - b).abs() < 1e-12);
        }
    }
}

/// Lowest representable sphere centre on a horizontal bed, in metres.
pub fn bed_floor(mm: f64, radius: f64) -> Option<f64> {
    let bed = mm / 1000.;
    let floor = bed + radius;
    (mm.fract() == 0. && mm.abs() <= 4503599627370495. && floor.is_finite() && floor > bed)
        .then_some(floor)
}

/// Per-world motion buffers. Rebuild the row set on membership changes only.
#[derive(Default)]
pub struct Motion {
    committed: Vec<f64>,
    candidate: Vec<f64>,
    staged: bool,
    // None runs the full solver. Only replacements can change acceleration
    // or spin. A body under gravity remains active even at an apex or on a bed.
    active: Option<Vec<usize>>,
    pending: Option<Vec<usize>>,
    replacing: bool,
    reuse: bool,
}

impl Motion {
    pub fn committed_rows(&self) -> &[f64] {
        &self.committed
    }

    /// Validate a previously committed snapshot without taking another step.
    pub fn restore(rows: &[f64]) -> Option<Self> {
        let (bodies, tail) = rows.as_chunks::<14>();
        if !tail.is_empty() || bodies.iter().any(|row| !valid(&row[..13], row[13])) {
            return None;
        }
        Some(Self {
            committed: rows.to_vec(),
            active: Self::active_rows(bodies),
            ..Self::default()
        })
    }

    fn active_rows(rows: &[[f64; 14]]) -> Option<Vec<usize>> {
        let mut active = Vec::new();
        for (i, row) in rows.iter().enumerate() {
            if row[3..6].iter().chain(&row[10..]).any(|&x| x != 0.) {
                active.push(i);
                if active.len() > rows.len() / 4 {
                    break;
                }
            }
        }
        (active.len() <= rows.len() / 4).then_some(active)
    }

    /// Move selected committed rows without integrating. Preserve relative order.
    pub fn split(&mut self, mask: &[u32]) -> Option<Self> {
        let rows = self.committed.as_chunks::<14>().0;
        if self.staged
            || mask.len() != rows.len()
            || !mask.contains(&0)
            || !mask.contains(&1)
            || mask.iter().any(|&bit| bit > 1)
        {
            return None;
        }
        let mut parts = [Self::default(), Self::default()];
        for (&bit, row) in mask.iter().zip(rows) {
            parts[bit as usize].committed.extend_from_slice(row);
        }
        for part in &mut parts {
            part.active = Self::active_rows(part.committed.as_chunks::<14>().0);
        }
        let [retained, moved] = parts;
        *self = retained;
        Some(moved)
    }

    pub fn len_words(&self) -> usize {
        self.committed.len()
    }
    pub fn is_staged(&self) -> bool {
        self.staged
    }
    pub fn discard(&mut self) {
        self.staged = false;
    }
    /// None reuses the last committed rows. An empty replacement clears all bodies.
    pub fn stage(&mut self, replacement: Option<&[f64]>, hz: u32) -> Option<&[f64]> {
        self.stage_beds(replacement, hz, &[])
    }

    /// Sorted triples of row index, horizontal bed (mm), sphere radius (m).
    pub fn stage_beds(
        &mut self,
        replacement: Option<&[f64]>,
        hz: u32,
        beds: &[f64],
    ) -> Option<&[f64]> {
        self.staged = false;
        let source = replacement.unwrap_or(&self.committed);
        if hz == 0 || !source.len().is_multiple_of(14) {
            return None;
        }
        self.replacing = replacement.is_some();
        self.reuse = false;
        let rows = source.as_chunks::<14>().0;
        if let Some(active) = &self.active
            && !self.replacing
            && beds.is_empty()
        {
            if active.is_empty() {
                self.reuse = true;
                self.staged = true;
                return Some(&self.committed);
            }
            self.candidate.clear();
            self.candidate.extend_from_slice(source);
            for &i in active {
                let row = rows[i];
                let next = step(row[..13].try_into().ok()?, row[13], hz)?;
                self.candidate[14 * i..14 * i + 13].copy_from_slice(&next);
            }
        } else {
            self.candidate.clear();
            self.candidate.reserve(source.len());
            for row in rows {
                self.candidate
                    .extend(step(row[..13].try_into().ok()?, row[13], hz)?);
                self.candidate.push(row[13]);
            }
        }
        if self.replacing {
            self.pending = Self::active_rows(rows);
        }
        let (contacts, tail) = beds.as_chunks::<3>();
        if !tail.is_empty() {
            return None;
        }
        let mut first = 0;
        for &[index, mm, radius] in contacts {
            let i = index as usize;
            if i < first || i >= source.len() / 14 || index != i as f64 {
                return None;
            }
            first = i + 1;
            let k = i * 14;
            let floor = bed_floor(mm, radius)?;
            if source[k + 13] > 0. || source[k + 1] < floor {
                return None;
            }
            // Under downward acceleration a concave flight arc can cross this
            // plane only on descent. Plastic normal contact persists to tick end.
            if self.candidate[k + 1] <= floor && self.candidate[k + 4] <= 0. {
                self.candidate[k + 1] = floor;
                self.candidate[k + 4] = 0.;
            }
        }
        self.staged = true;
        Some(&self.candidate)
    }

    pub fn commit(&mut self) -> bool {
        if !self.staged {
            return false;
        }
        if !self.reuse {
            std::mem::swap(&mut self.committed, &mut self.candidate);
        }
        if self.replacing {
            self.active = self.pending.take();
        }
        self.staged = false;
        true
    }
}

#[test]
fn bed_contact() {
    assert_eq!(bed_floor(-1000., 0.125), Some(-0.875));
    assert_eq!(bed_floor(4503599627370495., 0.0001), None);
    assert_eq!(bed_floor(0., f64::INFINITY), None);
    assert_eq!(bed_floor(0.5, 1.), None);
    let mut m = Motion::default();
    let mut row = [0.; 14];
    row[1] = 2.125;
    row[3] = 2.;
    row[9] = 1.;
    row[13] = -10.;
    let cases = include_str!("../../../benchmarks/fixtures/bed-contact-v1.txt");
    assert_eq!(cases.lines().count(), 4);
    for (i, line) in cases.lines().enumerate() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|w| w.parse().unwrap())
            .collect();
        let result = m.stage_beds(
            (i == 0).then_some(&row[..]),
            v[0] as u32,
            &[0., v[1], 0.125],
        );
        if v.len() == 2 {
            assert!(result.is_none());
            assert!(!m.commit());
        } else {
            assert_eq!(result.unwrap()[..6], [v[2], v[3], 0., 2., v[4], 0.]);
            assert!(m.commit());
        }
    }
}

#[test]
fn motion_v1() {
    let mut m = Motion::default();
    let mut row = [0.; 14];
    row[3] = 1.;
    row[9] = 1.;
    assert_eq!(m.stage(Some(&row), 1).unwrap()[0], 1.);
    assert!(m.commit());
    assert_eq!(m.stage(None, 1).unwrap()[0], 2.);
    row[9] = 0.;
    assert!(m.stage(Some(&row), 1).is_none());
    assert!(!m.commit());
    assert_eq!(m.stage(None, 1).unwrap()[0], 2.);
    assert!(m.commit());
    assert!(!m.commit());
    assert!(m.stage(Some(&[]), 1).unwrap().is_empty());
    assert!(m.commit());
    assert!(m.stage(None, 1).unwrap().is_empty());
}

#[test]
fn rest_v1() {
    let mut m = Motion::default();
    for line in include_str!("../../../benchmarks/fixtures/rest-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let mut rows = [0.; 56];
        for row in rows.as_chunks_mut::<14>().0 {
            row[9] = 1.;
        }
        rows[45] = v[0];
        rows[53] = v[1];
        rows[55] = v[2];
        m.stage(Some(&rows), 60).unwrap();
        assert!(m.commit());
        assert_eq!(m.active.as_ref().unwrap().len(), usize::from(v != [0.; 3]));
        batch(&mut rows, 60).unwrap();
        let mut invalid = rows;
        invalid[51] = 0.;
        assert!(m.stage(Some(&invalid), 60).is_none());
        assert!(!m.commit());
        for hz in [60, 1, 120] {
            batch(&mut rows, hz).unwrap();
            assert_eq!(m.stage(None, hz).unwrap(), rows);
            assert!(m.commit());
        }
    }
}
