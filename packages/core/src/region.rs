//! Synchronize prescribed internal transfers on a common integer time grid.
use crate::ledger::{Change, Fault, Inventory, Ledger, Receipt};
use std::collections::BTreeMap;
use std::num::NonZeroU32;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Provider {
    pub id: u64,
    pub revision: u64,
    pub from: u64,
    pub to: u64,
    pub period: u32,
    pub stability_limit: u32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Window {
    pub provider: Provider,
    pub hz: NonZeroU32,
    pub start: u64,
    pub end: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Exchange {
    pub window: Window,
    /// Integrated over this interval, in the fixed-point units of Inventory.
    pub amount: Inventory,
    pub converged: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub enum RegionError {
    Checkpoint,
    Schedule,
    Interval,
    Missing,
    Unresolved(Window),
    Overflow,
    Ledger(Fault),
}

/// Clone only at a committed boundary for an in-memory checkpoint.
#[derive(Clone)]
pub struct Region {
    hz: NonZeroU32,
    ledger: Ledger,
    period: u32,
    providers: BTreeMap<u64, Provider>,
    steps: usize,
}

impl Region {
    pub fn new(
        hz: NonZeroU32,
        period: u32,
        ledger: Ledger,
        providers: &[Provider],
        max_steps: usize,
    ) -> Result<Self, RegionError> {
        let mut by_id = BTreeMap::new();
        let mut steps = 0usize;
        if period == 0 || providers.is_empty() {
            return Err(RegionError::Schedule);
        }
        for &p in providers {
            if p.id == 0
                || p.revision == 0
                || p.from == p.to
                || p.period == 0
                || p.period > p.stability_limit
                || !period.is_multiple_of(p.period)
                || by_id.insert(p.id, p).is_some()
            {
                return Err(RegionError::Schedule);
            }
            for parcel in [p.from, p.to] {
                if ledger.read(parcel).is_none() {
                    return Err(RegionError::Missing);
                }
            }
            steps = steps
                .checked_add((period / p.period) as usize)
                .ok_or(RegionError::Overflow)?;
            if steps > max_steps {
                return Err(RegionError::Schedule);
            }
        }
        Ok(Self {
            hz,
            ledger,
            period,
            providers: by_id,
            steps,
        })
    }

    pub fn hz(&self) -> NonZeroU32 {
        self.hz
    }

    pub fn ledger(&self) -> &Ledger {
        &self.ledger
    }

    fn checkpoint_header(&self, tick: u64) -> Vec<u8> {
        let mut bytes = b"PHYSZRG1".to_vec();
        bytes.extend(tick.to_le_bytes());
        bytes.extend(self.hz.get().to_le_bytes());
        bytes.extend(self.period.to_le_bytes());
        bytes.extend((self.providers.len() as u64).to_le_bytes());
        for p in self.providers.values() {
            for word in [p.id, p.revision, p.from, p.to] {
                bytes.extend(word.to_le_bytes());
            }
            bytes.extend(p.period.to_le_bytes());
            bytes.extend(p.stability_limit.to_le_bytes());
        }
        self.ledger.layout(&mut bytes);
        bytes
    }

    /// Deterministic little-endian snapshot of the committed exchange state.
    pub fn checkpoint(&self) -> Vec<u8> {
        let mut bytes = self.checkpoint_header(self.ledger.tick());
        self.ledger.write_inventories(&mut bytes);
        bytes
    }

    /// Restore against a trusted region definition and an independently supplied boundary.
    pub fn restore(&self, tick: u64, bytes: &[u8]) -> Result<Self, RegionError> {
        let elapsed = tick
            .checked_sub(self.ledger.tick())
            .ok_or(RegionError::Interval)?;
        if !elapsed.is_multiple_of(u64::from(self.period)) {
            return Err(RegionError::Interval);
        }
        let header = self.checkpoint_header(tick);
        let data = bytes
            .strip_prefix(header.as_slice())
            .ok_or(RegionError::Checkpoint)?;
        let ledger = self
            .ledger
            .restored(tick, data)
            .ok_or(RegionError::Checkpoint)?;
        Ok(Self {
            hz: self.hz,
            ledger,
            period: self.period,
            providers: self.providers.clone(),
            steps: self.steps,
        })
    }

    /// Capture all providers at the committed boundary in provider ID order.
    pub fn checkpoint_with(
        &self,
        encode: impl Fn(Provider, u64) -> Option<Vec<u8>>,
    ) -> Result<Vec<u8>, RegionError> {
        let mut bytes = b"PHYSZPS1".to_vec();
        for &provider in self.providers.values() {
            let state = encode(provider, self.ledger.tick()).ok_or(RegionError::Checkpoint)?;
            bytes.extend(provider.id.to_le_bytes());
            bytes.extend((state.len() as u64).to_le_bytes());
            bytes.extend(state);
        }
        bytes.extend(self.checkpoint());
        Ok(bytes)
    }

    /// Decode into detached states. Publish only after the entire call succeeds.
    pub fn restore_with<T>(
        &self,
        tick: u64,
        bytes: &[u8],
        decode: impl Fn(Provider, u64, &[u8]) -> Option<T>,
    ) -> Result<(Self, BTreeMap<u64, T>), RegionError> {
        let mut data = bytes
            .strip_prefix(b"PHYSZPS1")
            .ok_or(RegionError::Checkpoint)?;
        // Provider revisions live in the trailing regional header. Check it
        // before passing any payload to a potentially incompatible decoder.
        let mut payloads = Vec::with_capacity(self.providers.len());
        for &provider in self.providers.values() {
            let rest = data
                .strip_prefix(&provider.id.to_le_bytes())
                .ok_or(RegionError::Checkpoint)?;
            let (size, rest) = rest
                .split_first_chunk::<8>()
                .ok_or(RegionError::Checkpoint)?;
            let len =
                usize::try_from(u64::from_le_bytes(*size)).map_err(|_| RegionError::Overflow)?;
            let (payload, rest) = rest.split_at_checked(len).ok_or(RegionError::Checkpoint)?;
            payloads.push((provider, payload));
            data = rest;
        }
        let region = self.restore(tick, data)?;
        let mut states = BTreeMap::new();
        for (provider, payload) in payloads {
            states.insert(
                provider.id,
                decode(provider, tick, payload).ok_or(RegionError::Checkpoint)?,
            );
        }
        Ok((region, states))
    }

    pub fn plan(&self) -> Result<Vec<Window>, RegionError> {
        let start = self.ledger.tick();
        start
            .checked_add(u64::from(self.period))
            .ok_or(RegionError::Overflow)?;
        let mut windows = Vec::with_capacity(self.steps);
        for p in self.providers.values() {
            for i in 0..self.period / p.period {
                let t = start + u64::from(i * p.period);
                windows.push(Window {
                    provider: *p,
                    hz: self.hz,
                    start: t,
                    end: t + u64::from(p.period),
                });
            }
        }
        windows.sort_unstable_by_key(|w| (w.end, w.provider.id));
        Ok(windows)
    }

    /// Simultaneous arrivals are netted before checking nonnegative mass.
    /// A later arrival cannot repair an earlier overdraw.
    pub fn commit(&mut self, exchanges: &[Exchange]) -> Result<Vec<Receipt>, RegionError> {
        if exchanges.len() != self.steps {
            return Err(RegionError::Interval);
        }
        let windows = self.plan()?;
        let mut net = BTreeMap::<u64, [i128; 5]>::new();
        let mut index = 0;
        for group in exchanges.chunk_by(|a, b| a.window.end == b.window.end) {
            for exchange in group {
                let window = windows[index];
                index += 1;
                if exchange.window != window {
                    return Err(RegionError::Interval);
                }
                if !exchange.converged || exchange.amount.mass < 0 {
                    return Err(RegionError::Unresolved(window));
                }
                let p = window.provider;
                for (id, sign) in [(p.from, -1_i128), (p.to, 1)] {
                    let delta = net.entry(id).or_default();
                    for (slot, value) in delta.iter_mut().zip(exchange.amount.components()) {
                        *slot += sign * i128::from(value);
                    }
                }
            }
            for exchange in group {
                let p = exchange.window.provider;
                let initial = self.ledger.read(p.from).ok_or(RegionError::Missing)?;
                if i128::from(initial.inventory.mass) + net[&p.from][0] < 0 {
                    return Err(RegionError::Unresolved(exchange.window));
                }
            }
        }
        let mut changes = Vec::with_capacity(net.len());
        for (parcel, delta) in net {
            let mut next = self.ledger.read(parcel).ok_or(RegionError::Missing)?;
            let before = next.inventory.components();
            let mut flux = [0; 5];
            let mut after = [0; 5];
            for i in 0..5 {
                flux[i] = i64::try_from(delta[i]).map_err(|_| RegionError::Overflow)?;
                after[i] = before[i]
                    .checked_add(flux[i])
                    .ok_or(RegionError::Overflow)?;
            }
            next.inventory = Inventory::from(after);
            changes.push(Change {
                parcel,
                from_owner: next.owner,
                next,
                flux: Inventory::from(flux),
            });
        }
        let start = self.ledger.tick();
        self.ledger
            .commit(start, start + u64::from(self.period), &changes)
            .map_err(RegionError::Ledger)
    }
}

/// One owner for a regional ledger and its provider states. Move the owner
/// between threads or consume it to release the live state during transfer.
pub struct ResidentRegion<T> {
    region: Box<Region>,
    states: BTreeMap<u64, T>,
}

/// A move-only PHYSZPS1 bundle. Contains no solver objects or thread handles.
#[must_use]
pub struct RegionTransfer {
    tick: u64,
    bytes: Vec<u8>,
}

impl<T> ResidentRegion<T> {
    pub fn new(region: Region, states: BTreeMap<u64, T>) -> Result<Self, RegionError> {
        if region.providers.keys().ne(states.keys()) {
            return Err(RegionError::Missing);
        }
        Ok(Self {
            region: Box::new(region),
            states,
        })
    }

    pub fn region(&self) -> &Region {
        &self.region
    }

    pub fn states(&self) -> &BTreeMap<u64, T> {
        &self.states
    }

    /// Compute detached successor states in schedule order. A provider returns
    /// None for missing forcing or nonconvergence. Callbacks must be pure.
    pub fn advance(
        &mut self,
        expected_tick: u64,
        mut evaluate: impl FnMut(Window, &T) -> Option<(Inventory, T)>,
    ) -> Result<Vec<Receipt>, RegionError> {
        if expected_tick != self.region.ledger.tick() {
            return Err(RegionError::Interval);
        }
        let mut next = BTreeMap::new();
        let mut batch = Vec::with_capacity(self.region.steps);
        for window in self.region.plan()? {
            let id = window.provider.id;
            let prior = next.get(&id).unwrap_or(&self.states[&id]);
            let (amount, state) = evaluate(window, prior).ok_or(RegionError::Unresolved(window))?;
            next.insert(id, state);
            batch.push(Exchange {
                window,
                amount,
                converged: true,
            });
        }
        let receipts = self.region.commit(&batch)?;
        self.states = next;
        Ok(receipts)
    }

    /// Return the still-live owner if any provider cannot be encoded.
    pub fn park(
        self,
        encode: impl Fn(Provider, u64, &T) -> Option<Vec<u8>>,
    ) -> Result<RegionTransfer, (RegionError, Self)> {
        let bytes = self
            .region
            .checkpoint_with(|p, tick| encode(p, tick, &self.states[&p.id]));
        match bytes {
            Ok(bytes) => Ok(RegionTransfer {
                tick: self.region.ledger.tick(),
                bytes,
            }),
            Err(error) => Err((error, self)),
        }
    }
}

impl RegionTransfer {
    /// Supply the expected committed tick independently. On rejection the
    /// original bundle remains available for retry on a compatible worker.
    pub fn resume<T>(
        self,
        template: &Region,
        expected_tick: u64,
        decode: impl Fn(Provider, u64, &[u8]) -> Option<T>,
    ) -> Result<ResidentRegion<T>, (RegionError, Self)> {
        if self.tick != expected_tick {
            return Err((RegionError::Interval, self));
        }
        match template.restore_with(expected_tick, &self.bytes, decode) {
            Ok((region, states)) => Ok(ResidentRegion {
                region: Box::new(region),
                states,
            }),
            Err(error) => Err((error, self)),
        }
    }
}
