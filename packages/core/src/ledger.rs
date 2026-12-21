//! SCALE-2. One stable parcel ID covers the same physical inventory across
//! resolution changes. Counts describe its discretization, never extra mass.
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Representation {
    Body,
    Droplet,
    Particle,
    MeshElement,
    Cell,
}

/// Fixed-point millionths of kg, J and kg m/s (x, y, z), respectively.
/// Flux is signed into the parcel. Stored energy uses a common reference.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Inventory {
    pub mass: i64,
    pub energy: i64,
    pub momentum: [i64; 3],
}

impl Inventory {
    fn components(self) -> [i64; 5] {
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
