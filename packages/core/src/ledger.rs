//! SCALE-2. One stable parcel ID covers the same physical inventory across
//! resolution changes. Counts describe its discretization, never extra mass.
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[repr(i64)]
pub enum Representation {
    Body = 0,
    Droplet = 1,
    Particle = 2,
    MeshElement = 3,
    Cell = 4,
}

/// Fixed-point millionths of kg, J and kg m/s (x, y, z), respectively.
/// Flux is signed into the parcel. Stored energy uses a common reference.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Inventory {
    pub mass: i64,
    pub energy: i64,
    pub momentum: [i64; 3],
}

impl From<[i64; 5]> for Inventory {
    fn from([mass, energy, x, y, z]: [i64; 5]) -> Self {
        Self {
            mass,
            energy,
            momentum: [x, y, z],
        }
    }
}

impl Inventory {
    pub(crate) fn components(self) -> [i64; 5] {
        let [x, y, z] = self.momentum;
        [self.mass, self.energy, x, y, z]
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Record {
    pub owner: u64,
    pub revision: u64,
    pub kind: Representation,
    pub count: u64,
    pub resolution_um: u64,
    pub inventory: Inventory,
    pub uncertainty: Inventory,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Change {
    pub parcel: u64,
    pub from_owner: u64,
    pub next: Record,
    pub flux: Inventory,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Fault {
    Interval,
    Duplicate(u64),
    Missing(u64),
    WrongOwner(u64),
    Invalid(u64),
    Budget(u64),
}

#[derive(Debug, PartialEq, Eq)]
pub struct Receipt {
    pub start: u64,
    pub end: u64,
    pub change: Change,
    pub previous: Record,
    pub residual: [i128; 5],
}

#[derive(Clone)]
pub struct Ledger {
    tick: u64,
    budget: Inventory,
    parcels: BTreeMap<u64, Record>,
}

impl Ledger {
    pub fn new(budget: Inventory, initial: &[(u64, Record)]) -> Result<Self, Fault> {
        let mut ledger = Self {
            tick: 0,
            budget,
            parcels: BTreeMap::new(),
        };
        if initial.is_empty() || budget.components().iter().any(|v| *v < 0) {
            return Err(Fault::Invalid(0));
        }
        for &(id, record) in initial {
            ledger.validate(id, record)?;
            if ledger.parcels.insert(id, record).is_some() {
                return Err(Fault::Duplicate(id));
            }
        }
        Ok(ledger)
    }

    fn validate(&self, id: u64, record: Record) -> Result<(), Fault> {
        if id == 0
            || record.owner == 0
            || record.revision == 0
            || record.resolution_um == 0
            || record.count == 0
            || record.inventory.mass < 0
        {
            return Err(Fault::Invalid(id));
        }
        for (error, limit) in record
            .uncertainty
            .components()
            .into_iter()
            .zip(self.budget.components())
        {
            if !(0..=limit).contains(&error) {
                return Err(Fault::Budget(id));
            }
        }
        Ok(())
    }

    pub fn tick(&self) -> u64 {
        self.tick
    }

    pub fn read(&self, parcel: u64) -> Option<Record> {
        self.parcels.get(&parcel).copied()
    }

    pub(crate) fn layout(&self, bytes: &mut Vec<u8>) {
        for value in self.budget.components() {
            bytes.extend(value.to_le_bytes());
        }
        bytes.extend((self.parcels.len() as u64).to_le_bytes());
        for (&id, r) in &self.parcels {
            for word in [
                id,
                r.owner,
                r.revision,
                r.kind as u64,
                r.count,
                r.resolution_um,
            ] {
                bytes.extend(word.to_le_bytes());
            }
            for value in r.uncertainty.components() {
                bytes.extend(value.to_le_bytes());
            }
        }
    }

    pub(crate) fn write_inventories(&self, bytes: &mut Vec<u8>) {
        for r in self.parcels.values() {
            for value in r.inventory.components() {
                bytes.extend(value.to_le_bytes());
            }
        }
    }

    /// Regional exchanges are internal, so all five totals must match the template.
    pub(crate) fn restored(&self, tick: u64, bytes: &[u8]) -> Option<Self> {
        let (rows, tail) = bytes.as_chunks::<40>();
        if !tail.is_empty() || rows.len() != self.parcels.len() {
            return None;
        }
        let mut candidate = self.clone();
        let mut balance = [0_i128; 5];
        for (r, row) in candidate.parcels.values_mut().zip(rows) {
            let after = row.as_chunks::<8>().0;
            let values = std::array::from_fn(|i| i64::from_le_bytes(after[i]));
            if values[0] < 0 {
                return None;
            }
            for (i, before) in r.inventory.components().into_iter().enumerate() {
                balance[i] += i128::from(values[i]) - i128::from(before);
            }
            r.inventory = Inventory::from(values);
        }
        candidate.tick = tick;
        (balance == [0; 5]).then_some(candidate)
    }

    pub fn counts(&self) -> BTreeMap<Representation, u128> {
        let mut totals = BTreeMap::new();
        for record in self.parcels.values() {
            *totals.entry(record.kind).or_default() += u128::from(record.count);
        }
        totals
    }

    /// Untouched parcels carry forward unchanged with zero external flux.
    /// Return receipts in submission order only after every conversion validates.
    pub fn commit(
        &mut self,
        start: u64,
        end: u64,
        changes: &[Change],
    ) -> Result<Vec<Receipt>, Fault> {
        if start != self.tick || end <= start {
            return Err(Fault::Interval);
        }
        let mut seen = BTreeSet::new();
        let mut receipts = Vec::with_capacity(changes.len());
        for &change in changes {
            let Change {
                parcel,
                from_owner,
                next,
                flux,
            } = change;
            let previous = self.read(parcel).ok_or(Fault::Missing(parcel))?;
            if !seen.insert(parcel) {
                return Err(Fault::Duplicate(parcel));
            }
            if from_owner != previous.owner {
                return Err(Fault::WrongOwner(parcel));
            }
            self.validate(parcel, next)?;
            let before = previous.inventory.components();
            let after = next.inventory.components();
            let external = flux.components();
            let residual = std::array::from_fn(|i| {
                i128::from(after[i]) - i128::from(before[i]) - i128::from(external[i])
            });
            for (delta, limit) in residual.iter().zip(self.budget.components()) {
                if delta.abs() > i128::from(limit) {
                    return Err(Fault::Budget(parcel));
                }
            }
            receipts.push(Receipt {
                start,
                end,
                change,
                previous,
                residual,
            });
        }
        for receipt in &receipts {
            self.parcels
                .insert(receipt.change.parcel, receipt.change.next);
        }
        self.tick = end;
        Ok(receipts)
    }
}

// Binding v1 uses signed 64-bit words so JS callers can preserve fixed point via BigInt64Array.
fn inventory(words: &[i64]) -> Inventory {
    Inventory {
        mass: words[0],
        energy: words[1],
        momentum: [words[2], words[3], words[4]],
    }
}

fn decode(words: &[i64]) -> Option<Record> {
    use Representation::*;
    Some(Record {
        owner: words[0].try_into().ok()?,
        revision: words[1].try_into().ok()?,
        kind: match words[2] {
            0 => Body,
            1 => Droplet,
            2 => Particle,
            3 => MeshElement,
            4 => Cell,
            _ => return None,
        },
        count: words[3].try_into().ok()?,
        resolution_um: words[4].try_into().ok()?,
        inventory: inventory(&words[5..10]),
        uncertainty: inventory(&words[10..15]),
    })
}

/// The private inner ledger only holds records representable by the binding.
pub struct PackedLedger(Ledger, [u128; 5]);

impl PackedLedger {
    pub fn new(words: &[i64]) -> Option<Self> {
        let (budget, data) = words.split_at_checked(5)?;
        let (rows, tail) = data.as_chunks::<16>();
        if !tail.is_empty() {
            return None;
        }
        let initial = rows
            .iter()
            .map(|row| Some((row[0].try_into().ok()?, decode(&row[1..])?)))
            .collect::<Option<Vec<_>>>()?;
        let ledger = Ledger::new(inventory(budget), &initial).ok()?;
        let mut totals = [0; 5];
        for (kind, count) in ledger.counts() {
            totals[kind as usize] = count;
        }
        Some(Self(ledger, totals))
    }

    /// Low then high 64-bit limbs per representation, in discriminant order.
    pub fn counts(&self) -> [u64; 10] {
        let mut words = [0; 10];
        for (kind, count) in self.1.iter().copied().enumerate() {
            let index = 2 * kind;
            words[index] = count as u64;
            words[index + 1] = (count >> 64) as u64;
        }
        words
    }

    pub fn read(&self, parcel: i64) -> Option<[i64; 16]> {
        let r = self.0.read(parcel.try_into().ok()?)?;
        let mut out = [0; 16];
        out[0] = self.0.tick() as i64;
        out[1..].copy_from_slice(&Self::encode(r));
        Some(out)
    }

    fn encode(r: Record) -> [i64; 15] {
        let mut out = [0; 15];
        out[..5].copy_from_slice(&[
            r.owner as i64,
            r.revision as i64,
            r.kind as i64,
            r.count as i64,
            r.resolution_um as i64,
        ]);
        out[5..10].copy_from_slice(&r.inventory.components());
        out[10..].copy_from_slice(&r.uncertainty.components());
        out
    }

    /// Build a read-only regional plan, or propose net ledger edits for a full batch.
    /// Header: world Hz, subticks per world tick. Provider rows: id, revision,
    /// source, destination, period and stability limit in subticks.
    pub fn regional(&self, config: &[i64], samples: Option<&[i64]>) -> Option<Vec<i64>> {
        use crate::region::{Exchange, Provider, Region};
        let &[hz, period, ref data @ ..] = config else {
            return None;
        };
        let period = u32::try_from(period).ok()?;
        let hz = u32::try_from(hz)
            .ok()?
            .checked_mul(period)?
            .try_into()
            .ok()?;
        let (rows, tail) = data.as_chunks::<6>();
        if !tail.is_empty() || rows.len() > 65536 {
            return None;
        }
        let mut providers = Vec::with_capacity(rows.len());
        let mut parcels = BTreeMap::new();
        for &[id, revision, from, to, stride, limit] in rows {
            let provider = Provider {
                id: id.try_into().ok()?,
                revision: revision.try_into().ok()?,
                from: from.try_into().ok()?,
                to: to.try_into().ok()?,
                period: stride.try_into().ok()?,
                stability_limit: limit.try_into().ok()?,
            };
            for parcel in [provider.from, provider.to] {
                parcels.insert(parcel, self.0.read(parcel)?);
            }
            providers.push(provider);
        }
        let tick = self.0.tick.checked_mul(u64::from(period))?;
        let subset = Ledger {
            tick,
            budget: self.0.budget,
            parcels,
        };
        let mut region = Region::new(hz, period, subset, &providers, 65536).ok()?;
        let plan = region.plan().ok()?;
        if samples.is_some_and(|s| s.len() != 15 * plan.len()) {
            return None;
        }
        let mut result = Vec::new();
        let mut exchanges = Vec::new();
        for (i, window) in plan.into_iter().enumerate() {
            let p = window.provider;
            let stamp = [
                i64::from(hz.get()),
                p.id as i64,
                p.revision as i64,
                p.from as i64,
                p.to as i64,
                i64::from(p.period),
                i64::from(p.stability_limit),
                window.start.try_into().ok()?,
                window.end.try_into().ok()?,
            ];
            if let Some(data) = samples {
                let row = &data[i * 15..(i + 1) * 15];
                if row[..9] != stamp || row[9] != 1 {
                    return None;
                }
                exchanges.push(Exchange {
                    window,
                    converged: true,
                    amount: inventory(&row[10..]),
                });
            } else {
                result.extend(stamp);
            }
        }
        if samples.is_some() {
            for receipt in region.commit(&exchanges).ok()? {
                let c = receipt.change;
                result.extend([c.parcel as i64, c.from_owner as i64]);
                result.extend(Self::encode(c.next));
                result.extend(c.flux.components());
            }
        }
        Some(result)
    }

    /// Uniform vertical removal over a horizontal footprint, at ledger precision.
    pub fn lowered_bed(
        &self,
        parcel: i64,
        bed: i64,
        area: f64,
        density: f64,
        depth: f64,
    ) -> Option<i64> {
        let cell = self.0.read(parcel.try_into().ok()?)?;
        let mass = cell.inventory.mass;
        let mm = (depth * 1000.).round();
        if cell.kind != Representation::Cell
            || cell.uncertainty != Inventory::default()
            || !(1..=9007199254740991).contains(&mass)
            || ![area, density, depth]
                .iter()
                .all(|v| v.is_finite() && *v > 0.)
            || !(1.0..=9007199254740991.).contains(&mm)
            || mm / 1000. != depth
            || (area * density * depth * 1e6).round() != mass as f64
        {
            return None;
        }
        bed.checked_sub(mm as i64)
    }

    /// Transfer a whole resolved cell to a body owner at the failure boundary.
    /// The representation change itself supplies no impulse or energy.
    pub fn detach(&self, ids: &[i64], factor: f64) -> Option<Vec<i64>> {
        let &[parcel, owner, revision, body_owner] = ids else {
            return None;
        };
        let mut next = self.0.read(parcel.try_into().ok()?)?;
        if !factor.is_finite()
            || factor < 0.0
            || owner == body_owner
            || body_owner <= 0
            || next.owner != owner.try_into().ok()?
            || next.revision != revision.try_into().ok()?
            || next.kind != Representation::Cell
            || next.inventory.mass <= 0
            || next.uncertainty != Inventory::default()
        {
            return None;
        }
        if factor >= 1.0 {
            return Some(Vec::new());
        }
        next.owner = body_owner as u64;
        next.revision = revision.checked_add(1)? as u64;
        next.kind = Representation::Body;
        next.count = 1;
        let mut row = vec![parcel, owner];
        row.extend(Self::encode(next));
        row.extend([0; 5]);
        Some(row)
    }

    /// One downslope step on a straight +X, -Y plane. The bed and gravity
    /// are external. Store kinetic energy relative to a fixed internal offset.
    pub fn slide(&self, ids: &[i64], plane: &[f64], hz: u32) -> Option<Vec<i64>> {
        let &[parcel, owner, revision] = ids else {
            return None;
        };
        let &[rise, run, mu, gravity] = plane else {
            return None;
        };
        let mut next = self.0.read(parcel.try_into().ok()?)?;
        let before = next.inventory;
        let [px, py, pz] = before.momentum;
        if next.owner != owner.try_into().ok()?
            || next.revision != revision.try_into().ok()?
            || next.kind != Representation::Body
            || next.count != 1
            || next.uncertainty != Inventory::default()
            || before.mass <= 0
            || before.mass > 1 << 53
            || px.unsigned_abs() > 1 << 53
            || py.unsigned_abs() > 1 << 53
            || pz != 0
            || hz == 0
            || plane.iter().any(|x| !x.is_finite())
            || rise < 0.0
            || run <= 0.0
            || mu < 0.0
            || gravity <= 0.0
        {
            return None;
        }
        let len = rise.hypot(run);
        if !len.is_finite() {
            return None;
        }
        let (sin, cos) = (rise / len, run / len);
        let mass = before.mass as f64;
        let speed = (px as f64 * cos - py as f64 * sin) / mass;
        // Allow only component rounding from the preceding fixed-point step.
        if speed < 0.0 || (px as f64 * sin + py as f64 * cos).abs() > 1.0 {
            return None;
        }
        let acc = gravity * (sin - mu * cos);
        if !acc.is_finite() {
            return None;
        }
        let dt = 1.0 / f64::from(hz);
        let stop = acc < 0.0 && speed <= -acc * dt;
        let duration = if stop { speed / (-acc) } else { dt };
        let end = if stop { 0.0 } else { speed + acc * dt };
        let distance = (speed + end) * 0.5 * duration;
        let fixed = |v: f64| (v.abs() <= 9007199254740992.0).then_some(v.round() as i64);
        let dx = fixed(distance * cos * 1e6)?;
        let dy = fixed(-distance * sin * 1e6)?;
        let x = fixed(end * mass * cos)?;
        let y = fixed(-end * mass * sin)?;
        let kinetic =
            |a: i64, b: i64| fixed((a as f64 * a as f64 + b as f64 * b as f64) / (2.0 * mass));
        let work = kinetic(x, y)?.checked_sub(kinetic(px, py)?)?;
        next.inventory.energy = before.energy.checked_add(work)?;
        next.inventory.momentum = [x, y, 0];
        let mut result = vec![dx, dy, parcel, owner];
        result.extend(Self::encode(next));
        result.extend([0, work, x - px, y - py, 0]);
        Some(result)
    }

    fn water_mass(&self, id: i64, owner: i64) -> Option<i64> {
        let r = self.0.read(id.try_into().ok()?)?;
        (r.owner == owner.try_into().ok()?
            && r.kind == Representation::Cell
            && r.inventory.energy == 0
            && r.inventory.momentum == [0; 3]
            && r.uncertainty == Inventory::default())
        .then_some(r.inventory.mass)
    }

    /// Drainable freshwater above the zero-storage water table, in local equilibrium.
    pub fn pore_pressure(&self, ids: &[i64], params: &[f64]) -> Option<f64> {
        let &[id, owner] = ids else { return None };
        let &[area, yield_fraction, zero_depth, slip_depth, gravity] = params else {
            return None;
        };
        if params.iter().any(|x| !x.is_finite() || *x <= 0.0) || yield_fraction > 1.0 {
            return None;
        }
        let mass = self.water_mass(id, owner)?;
        if mass > 1 << 53 {
            return None;
        }
        // Divide by the exact mg/m³ scale to avoid rounding a full cell above grade.
        let rise = mass as f64 / 1e9 / (area * yield_fraction);
        if !rise.is_finite() || rise > zero_depth {
            return None;
        }
        let head = (slip_depth - (zero_depth - rise)).max(0.0);
        let pressure = 1000.0 * gravity * head;
        pressure.is_finite().then_some(pressure)
    }

    /// One explicit kinematic-wave step for a rectangular freshwater reach.
    /// Inputs: reach ID and bed elevations in mm, length and width in m, SI Manning n.
    pub fn manning(&self, ids: &[i64], geometry: &[f64], hz: u32) -> Option<i64> {
        self.manning_checked(ids, geometry, hz).ok()
    }

    /// Distinguish an unstable time step from insufficient mass resolution.
    pub fn manning_checked(
        &self,
        ids: &[i64],
        geometry: &[f64],
        hz: u32,
    ) -> Result<i64, &'static str> {
        const INVALID: &str = "Unresolved Manning discharge";
        let &[id, upstream, downstream] = ids else {
            return Err(INVALID);
        };
        let &[length, width, n] = geometry else {
            return Err(INVALID);
        };
        if upstream <= downstream || hz == 0 || geometry.iter().any(|v| !v.is_finite() || *v <= 0.0)
        {
            return Err(INVALID);
        }
        let mass = self
            .0
            .read(id.try_into().map_err(|_| INVALID)?)
            .ok_or(INVALID)?
            .inventory
            .mass;
        if mass == 0 {
            return Ok(0);
        }
        if mass > 1 << 53 {
            return Err(INVALID);
        }
        let area = mass as f64 * 1e-9 / length;
        let perimeter = width + 2.0 * area / width;
        let radius = area / perimeter;
        let slope = upstream.checked_sub(downstream).ok_or(INVALID)? as f64 * 0.001 / length;
        let velocity = radius.powf(2.0 / 3.0) * slope.sqrt() / n;
        let fraction = velocity / length / f64::from(hz);
        // For Q = A v, dQ/dA = v (1 + 2 width / (3 perimeter)).
        let courant = fraction * (1.0 + 2.0 / 3.0 * (width / perimeter));
        if !courant.is_finite() || courant <= 0.0 {
            return Err(INVALID);
        }
        if courant > 1.0 {
            return Err("Manning Courant number exceeds one");
        }
        let export = (mass as f64 * fraction).round() as i64;
        if export == 0 {
            return Err("Manning export rounds to zero mg");
        }
        (export > 0 && export <= mass)
            .then_some(export)
            .ok_or(INVALID)
    }

    /// Surface, soil, aquifer, reach and outlet parcel/owner pairs followed by
    /// interval mass limits (mg) and bed elevations (mm on one datum).
    pub fn catchment(&self, words: &[i64]) -> Option<Vec<i64>> {
        let (basins, tail) = words.as_chunks::<18>();
        if basins.is_empty() || !tail.is_empty() {
            return None;
        }
        let mut result = Vec::new();
        let mut exclusive = BTreeSet::new();
        let mut reaches = BTreeSet::new();
        let mut elevations = BTreeMap::new();
        let mut fluxes = BTreeMap::<i64, i128>::new();
        let mut order = Vec::new();
        for basin in basins {
            let pairs = basin[..10].as_chunks::<2>().0;
            for &[id, _] in &pairs[..3] {
                if !exclusive.insert(id) || elevations.contains_key(&id) {
                    return None;
                }
            }
            if !reaches.insert(basin[6]) {
                return None;
            }
            for (id, height) in [(basin[6], basin[16]), (basin[8], basin[17])] {
                if exclusive.contains(&id)
                    || elevations
                        .insert(id, height)
                        .is_some_and(|old| old != height)
                {
                    return None;
                }
            }
            let [infiltration, recharge, runoff, export] = self.catchment_balance(basin)?;
            result.extend([infiltration, recharge, runoff, export]);
            let flux = [
                -infiltration - runoff,
                infiltration - recharge,
                recharge,
                runoff - export,
                export,
            ];
            for (&[id, _], delta) in pairs.iter().zip(flux) {
                *fluxes.entry(id).or_default() += i128::from(delta);
                if basins.len() == 1 {
                    order.push(id);
                }
            }
        }
        if basins.len() > 1 {
            order.extend(fluxes.keys().copied());
        }
        for id in order {
            let delta = i64::try_from(fluxes[&id]).ok()?;
            let mut next = self.0.read(id.try_into().ok()?)?;
            next.inventory.mass = next.inventory.mass.checked_add(delta)?;
            result.extend([id, next.owner as i64]);
            result.extend(Self::encode(next));
            result.extend([delta, 0, 0, 0, 0]);
        }
        Some(result)
    }

    fn catchment_balance(&self, words: &[i64; 18]) -> Option<[i64; 4]> {
        let (pairs, limits) = words.split_at_checked(10)?;
        let &[
            capacity,
            field,
            intake,
            percolation,
            aquifer_capacity,
            flow,
            source_mm,
            outlet_mm,
        ] = limits
        else {
            return None;
        };
        if limits[..6].iter().any(|v| *v < 0) || field > capacity || source_mm <= outlet_mm {
            return None;
        }
        let mut ids = BTreeSet::new();
        let mut masses = [0; 5];
        for (mass, &[id, owner]) in masses.iter_mut().zip(pairs.as_chunks::<2>().0) {
            if !ids.insert(id) {
                return None;
            }
            *mass = self.water_mass(id, owner)?;
        }
        let [surface, soil, ground, reach, _] = masses;
        if soil > capacity || ground > aquifer_capacity {
            return None;
        }
        let infiltration = surface.min(intake).min(capacity - soil);
        let recharge = (soil + infiltration - field)
            .max(0)
            .min(percolation)
            .min(aquifer_capacity - ground);
        let runoff = surface - infiltration;
        // Only previously committed reach water may leave this interval.
        let export = reach.min(flow);
        Some([infiltration, recharge, runoff, export])
    }

    /// Six parcel/owner pairs, then rain, capacity, cover ppm and evaporation demand.
    pub fn canopy(&self, words: &[i64], hz: u32, density: f64, area: f64) -> Option<Vec<i64>> {
        self.moving_canopy(words, hz, density, area, &[])
    }

    pub fn moving_canopy(
        &self,
        words: &[i64],
        hz: u32,
        density: f64,
        area: f64,
        crowns: &[f64],
    ) -> Option<Vec<i64>> {
        use crate::region::{Exchange, Provider, Region};
        let &[rain, capacity, cover, demand] = words.get(12..)? else {
            return None;
        };
        let mut parcels = BTreeMap::new();
        let mut ids = [0; 6];
        for (id, pair) in ids.iter_mut().zip(words[..12].as_chunks::<2>().0) {
            *id = u64::try_from(pair[0]).ok()?;
            let record = self.0.read(*id)?;
            if record.owner != u64::try_from(pair[1]).ok()? || parcels.insert(*id, record).is_some()
            {
                return None;
            }
        }
        let [cloud, wet, ground, vapor, air, anchor] = ids;
        let stored = parcels[&wet].inventory.mass;
        let w = crate::canopy::water(stored, capacity, rain, cover.try_into().ok()?, demand)?;
        let links = [
            (cloud, wet),
            (cloud, ground),
            (wet, ground),
            (wet, vapor),
            (air, anchor),
        ];
        let providers: Vec<_> = links
            .into_iter()
            .enumerate()
            .map(|(i, (from, to))| Provider {
                id: i as u64 + 1,
                revision: 1,
                from,
                to,
                period: 1,
                stability_limit: 1,
            })
            .collect();
        let subset = Ledger {
            tick: self.0.tick,
            budget: self.0.budget,
            parcels,
        };
        let mut region = Region::new(hz.try_into().ok()?, 1, subset, &providers, 5).ok()?;
        let plan = region.plan().ok()?;
        let masses = [w.intercepted, w.throughfall, w.drainage, w.evaporation];
        let mut batch: Vec<_> = plan
            .iter()
            .zip(masses)
            .map(|(&window, mass)| Exchange {
                window,
                converged: true,
                amount: Inventory {
                    mass,
                    ..Inventory::default()
                },
            })
            .collect();
        let drag = crate::canopy::moving_wind(&region, plan[4], density, area, crowns)?;
        batch.push(drag);
        let mut result = masses.to_vec();
        result.push(w.retained);
        result.extend(drag.amount.momentum);
        for receipt in region.commit(&batch).ok()? {
            let c = receipt.change;
            result.extend([c.parcel as i64, c.from_owner as i64]);
            result.extend(Self::encode(c.next));
            result.extend(c.flux.components());
        }
        Some(result)
    }

    /// Propose an external mass export from a stationary, isothermal cell.
    /// Input: width, depth, rim, density, gravity magnitude, then XYZR spheres.
    /// Energy is relative sensible heat at the reference temperature.
    pub fn basin(&self, parcel: i64, owner: i64, input: &[f64]) -> Option<[i64; 22]> {
        let &[width, depth, rim, density, gravity, ref spheres @ ..] = input else {
            return None;
        };
        let r = self.0.read(parcel.try_into().ok()?)?;
        let mass = r.inventory.mass;
        if r.owner != u64::try_from(owner).ok()?
            || r.kind != Representation::Cell
            || r.inventory.energy != 0
            || r.inventory.momentum != [0; 3]
            || mass > (1_i64 << 53) - 1
        {
            return None;
        }
        let water = mass as f64 / 1e6 / density;
        if mass > 0 && water <= 0. {
            return None;
        }
        let mut tank = vec![width, depth, rim, water, density, gravity];
        tank.extend_from_slice(spheres);
        let solved = crate::hydrostatic::solve(&tank)?;
        let mut next = r;
        if solved[3] > 0. {
            let retained = solved[4] * 1e6;
            if !(0.0..=mass as f64).contains(&retained) {
                return None;
            }
            next.inventory.mass = retained.round() as i64;
            if next.inventory.mass == mass {
                // A sub-unit spill remains unresolved. Repeating this observation adds no new loss.
                next.uncertainty.mass = next.uncertainty.mass.max(1);
            } else if retained.fract() != 0. {
                next.uncertainty.mass = next.uncertainty.mass.checked_add(1)?;
            }
        }
        self.0.validate(parcel as u64, next).ok()?;
        let mut change = [0; 22];
        change[0] = parcel;
        change[1] = owner;
        change[2..17].copy_from_slice(&Self::encode(next));
        change[17] = next.inventory.mass - mass;
        Some(change)
    }

    /// Same-boundary spill into an unobstructed receiver. The first three
    /// geometry words are receiver dimensions, followed by the source basin.
    pub fn route(&self, ids: &[i64], geometry: &[f64]) -> Option<[i64; 44]> {
        let &[source, owner, target, recipient] = ids else {
            return None;
        };
        let (dims, input) = geometry.split_at_checked(3)?;
        if source == target {
            return None;
        }
        let export = self.basin(source, owner, input)?;
        let mut arrival = self.0.read(target.try_into().ok()?)?;
        if arrival.owner != u64::try_from(recipient).ok()?
            || arrival.kind != Representation::Cell
            || arrival.inventory.energy != 0
            || arrival.inventory.momentum != [0; 3]
        {
            return None;
        }
        let amount = -export[17];
        let mass = arrival.inventory.mass.checked_add(amount)?;
        if mass > (1_i64 << 53) - 1 {
            return None;
        }
        let water = mass as f64 / 1e6 / input[3];
        if mass > 0 && water <= 0. {
            return None;
        }
        let solved =
            crate::hydrostatic::solve(&[dims[0], dims[1], dims[2], water, input[3], input[4]])?;
        if solved[3] > 0. {
            return None;
        }
        arrival.inventory.mass = mass;
        if amount > 0 {
            arrival.uncertainty.mass = arrival.uncertainty.mass.checked_add(export[12])?;
        }
        self.0.validate(target as u64, arrival).ok()?;
        let mut rows = [0; 44];
        rows[..22].copy_from_slice(&export);
        rows[22] = target;
        rows[23] = recipient;
        rows[24..39].copy_from_slice(&Self::encode(arrival));
        rows[39] = amount;
        Some(rows)
    }

    pub fn commit(&mut self, words: &[i64]) -> Option<Vec<i64>> {
        let (interval, data) = words.split_at_checked(2)?;
        let (rows, tail) = data.as_chunks::<22>();
        if !tail.is_empty() {
            return None;
        }
        let mut changes = Vec::with_capacity(rows.len());
        let mut output = Vec::with_capacity(rows.len() * 20);
        for row in rows {
            changes.push(Change {
                parcel: row[0].try_into().ok()?,
                from_owner: row[1].try_into().ok()?,
                next: decode(&row[2..17])?,
                flux: inventory(&row[17..]),
            });
        }
        let receipts = self
            .0
            .commit(
                interval[0].try_into().ok()?,
                interval[1].try_into().ok()?,
                &changes,
            )
            .ok()?;
        for receipt in receipts {
            // Only accepted rows reach this loop. At most usize::MAX parcels
            // each contribute at most i64::MAX samples, so the sum fits u128.
            let next = receipt.change.next;
            self.1[receipt.previous.kind as usize] -= u128::from(receipt.previous.count);
            self.1[next.kind as usize] += u128::from(next.count);
            output.extend(Self::encode(receipt.previous));
            // The validated absolute residual is bounded by the signed i64 budget.
            output.extend(receipt.residual.map(|v| v as i64));
        }
        Some(output)
    }
}
