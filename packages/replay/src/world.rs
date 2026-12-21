//! One validated thermal world. The adapter only accepts tick-indexed inputs.
use crate::input::validate;
use physz_core::{
    clock::{Clock, Mode},
    modules::{Module, WorldModules},
};
use physz_thermal::step_pair;
use std::{
    collections::{BTreeMap, HashMap},
    num::NonZeroU32,
    rc::Rc,
};
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

pub type Contact = Rc<dyn Fn(u64, &str, bool) -> bool>;

#[derive(Clone)]
struct Link {
    id: String,
    a: usize,
    b: usize,
    g: f64,
    connected: bool,
}
#[derive(Clone, Copy)]
enum Change {
    Contact(bool),
    Conductance(f64),
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct ThermalWorld {
    hz: NonZeroU32,
    clock: Clock,
    initial_clock: Clock,
    ids: Vec<String>,
    capacities: Vec<f64>,
    temperatures: Vec<f64>,
    staged: Vec<f64>,
    initial: Vec<f64>,
    links: Vec<Link>,
    initial_links: Vec<Link>,
    pending_count: usize,
    commands: BTreeMap<u64, Vec<(usize, Change)>>,
    events: Vec<f64>,
    modules: WorldModules<Contact>,
    fault: Option<String>,
}

impl ThermalWorld {
    /// Committed state without WASM number conversion or a second allocation.
    pub fn snapshot(&self) -> (u64, &[f64]) {
        (self.clock.tick(), &self.temperatures)
    }

    /// Providers must be deterministic from the recorded tick, link and input.
    pub fn with_provider(
        json: &str,
        mode: Mode,
        provider: impl FnOnce() -> Contact,
    ) -> Result<Self, String> {
        if json.len() > 4 * 1024 * 1024 {
            return Err("LimitExceeded at $".into());
        }
        let root = serde_json::from_str(json).map_err(|_| "InvalidJson at $")?;
        let input = validate(&root)?;
        let clock = Clock::new(input.hz.get(), mode).map_err(|_| "InvalidValue at hz")?;
        if matches!(mode,Mode::Elapsed(limit) if limit.get()>3600) {
            return Err("LimitExceeded at catchUp".into());
        }
        let mut provider = Some(provider);
        let modules = WorldModules::start(
            &[
                Module {
                    id: "thermal",
                    provides: &["temperatures"],
                    requires: &["contacts"],
                },
                Module {
                    id: "contacts",
                    provides: &["contacts"],
                    requires: &[],
                },
            ],
            |m, deps: &[&Contact]| match m.id {
                "contacts" => Ok(provider.take().ok_or("DuplicateProvider")?()),
                "thermal" => Ok(Rc::clone(deps[0])),
                _ => Err("UnsupportedModule"),
            },
        )
        .map_err(|e| format!("{e:?}"))?;
        let index: HashMap<_, _> = input
            .bodies
            .iter()
            .enumerate()
            .map(|(i, b)| (b.id, i))
            .collect();
        let initial: Vec<_> = input.bodies.iter().map(|b| b.temperature_k).collect();
        let links: Vec<_> = input
            .links
            .iter()
            .map(|l| Link {
                id: l.id.to_owned(),
                a: index[l.from],
                b: index[l.to],
                g: l.conductance_w_per_k,
                connected: input.connected,
            })
            .collect();
        Ok(Self {
            hz: input.hz,
            clock,
            initial_clock: clock,
            ids: input.bodies.iter().map(|b| b.id.to_owned()).collect(),
            capacities: input
                .bodies
                .iter()
                .map(|b| b.heat_capacity_j_per_k)
                .collect(),
            temperatures: initial.clone(),
            staged: initial.clone(),
            initial,
            initial_links: links.clone(),
            links,
            pending_count: 0,
            commands: BTreeMap::new(),
            events: vec![],
            modules,
            fault: None,
        })
    }

    fn run(&mut self, next: Clock) -> Result<(), String> {
        if let Some(ref e) = self.fault {
            return Err(e.clone());
        }
        let contact = self.modules.instances().last().expect("thermal adapter");
        for tick in self.clock.tick() + 1..=next.tick() {
            let changes = self.commands.get(&tick);
            // Only command ticks need a candidate copy of the link settings.
            let mut pending = changes.map(|_| self.links.clone());
            if let (Some(list), Some(links)) = (changes, pending.as_mut()) {
                for &(i, change) in list {
                    match change {
                        Change::Contact(on) => links[i].connected = on,
                        Change::Conductance(g) => links[i].g = g,
                    }
                }
            }
            for l in pending.as_ref().unwrap_or(&self.links) {
                let (a, b) = (l.a, l.b);
                let g = if contact(tick, &l.id, l.connected) {
                    l.g
                } else {
                    0.
                };
                let Some([ta, tb]) = step_pair(
                    [self.temperatures[a], self.temperatures[b]],
                    [self.capacities[a], self.capacities[b]],
                    g,
                    self.hz,
                ) else {
                    let error = format!(
                        "SolverFailure at tick {tick} thermal {} bodies {} {}",
                        l.id, self.ids[a], self.ids[b]
                    );
                    self.fault = Some(error.clone());
                    return Err(error);
                };
                self.staged[a] = ta;
                self.staged[b] = tb;
            }
            std::mem::swap(&mut self.staged, &mut self.temperatures);
            if let Some(links) = pending {
                self.links = links;
                for (i, change) in self.commands.remove(&tick).unwrap_or_default() {
                    self.pending_count -= 1;
                    self.events.extend([
                        tick as f64,
                        i as f64,
                        match change {
                            Change::Contact(_) => 0.,
                            Change::Conductance(_) => 1.,
                        },
                    ]);
                }
            }
            self.clock = self.clock.committed_tick().map_err(|e| format!("{e:?}"))?;
        }
        self.clock = next;
        Ok(())
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl ThermalWorld {
    /// A zero limit selects a host-driven fixed clock.
    pub fn create(json: &str, limit: u32) -> Result<ThermalWorld, String> {
        let mode = NonZeroU32::new(limit).map_or(Mode::Fixed, Mode::Elapsed);
        Self::with_provider(json, mode, || Rc::new(|_, _, connected| connected))
    }
    pub fn tick(&self) -> f64 {
        self.clock.tick() as f64
    }
    pub fn temperatures(&self) -> Vec<f64> {
        self.temperatures.clone()
    }
    /// The contact provider only switches internal links. The entire world
    /// is isolated, so stored entropy change equals production since reset.
    pub fn entropy_production_j_per_k(&self) -> Option<f64> {
        physz_thermal::constant_capacity_entropy_change(
            &self.initial,
            &self.temperatures,
            &self.capacities,
        )
    }
    pub fn events(&mut self) -> Vec<f64> {
        std::mem::take(&mut self.events)
    }
    pub fn pause(&mut self, paused: bool) {
        self.clock = self.clock.paused(paused)
    }
    pub fn enqueue(&mut self, tick: f64, id: &str, kind: &str, value: f64) -> Result<(), String> {
        if tick.fract() != 0. || tick <= self.tick() || tick > 9007199254740991. {
            return Err("InvalidTick".into());
        }
        let i = self
            .links
            .iter()
            .position(|l| l.id == id)
            .ok_or("UnknownLink")?;
        let change = match kind {
            "contact" if value == 0. || value == 1. => Change::Contact(value == 1.),
            "conductance" if value.is_finite() && value >= 0. => Change::Conductance(value),
            _ => return Err("InvalidCommand".into()),
        };
        if self.pending_count + self.events.len() / 3 >= 65536 {
            return Err("Command buffer full".into());
        }
        self.pending_count += 1;
        self.commands
            .entry(tick as u64)
            .or_default()
            .push((i, change));
        Ok(())
    }
    pub fn step(&mut self) -> Result<(), String> {
        self.run(self.clock.step().map_err(|e| format!("{e:?}"))?)
    }
    pub fn advance(&mut self, dt: f64) -> Result<f64, String> {
        let (next, skipped) = self.clock.advance(dt).map_err(|e| format!("{e:?}"))?;
        self.run(next)?;
        Ok(skipped)
    }
    pub fn reset(&mut self) {
        self.clock = self.initial_clock;
        self.temperatures.clone_from(&self.initial);
        self.staged.clone_from(&self.initial);
        self.links.clone_from(&self.initial_links);
        self.pending_count = 0;
        self.commands.clear();
        self.events.clear();
        self.fault = None;
    }
}
