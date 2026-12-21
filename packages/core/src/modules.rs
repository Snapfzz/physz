//! Resolve one world's same-tick dependencies before initializing any provider.
use std::collections::{BTreeSet, HashMap};

pub struct Module<'a> {
    pub id: &'a str,
    pub provides: &'a [&'a str],
    pub requires: &'a [&'a str],
}

#[derive(Debug, PartialEq, Eq)]
pub enum ResolveError<'a> {
    InvalidName(&'a str),
    DuplicateModule(&'a str),
    DuplicateProvider {
        capability: &'a str,
        first: &'a str,
        second: &'a str,
    },
    MissingProvider {
        module: &'a str,
        capability: &'a str,
    },
    Cycle(Vec<&'a str>),
}

/// Return indices in dependency order. Registration order breaks ties.
/// Prior-tick snapshot reads do not belong in `requires`.
pub fn resolve<'a>(modules: &[Module<'a>]) -> Result<Vec<usize>, ResolveError<'a>> {
    use ResolveError::*;
    let mut ids = BTreeSet::new();
    let mut owners = HashMap::<&str, usize>::new();
    for (index, m) in modules.iter().enumerate() {
        if m.id.trim().is_empty()
            || m.provides
                .iter()
                .chain(m.requires)
                .any(|s| s.trim().is_empty())
        {
            return Err(InvalidName(m.id));
        }
        if !ids.insert(m.id) {
            return Err(DuplicateModule(m.id));
        }
        for &capability in m.provides {
            if let Some(first) = owners.insert(capability, index) {
                return Err(DuplicateProvider {
                    capability,
                    first: modules[first].id,
                    second: m.id,
                });
            }
        }
    }
    let mut consumers = vec![Vec::new(); modules.len()];
    let mut pending = vec![0; modules.len()];
    let mut ready = BTreeSet::new();
    for (index, m) in modules.iter().enumerate() {
        for &capability in m.requires {
            let &owner = owners.get(capability).ok_or(MissingProvider {
                module: m.id,
                capability,
            })?;
            consumers[owner].push(index);
            pending[index] += 1;
        }
        if pending[index] == 0 {
            ready.insert(index);
        }
    }
    let mut order = Vec::with_capacity(modules.len());
    while let Some(i) = ready.pop_first() {
        order.push(i);
        for &consumer in &consumers[i] {
            pending[consumer] -= 1;
            if pending[consumer] == 0 {
                ready.insert(consumer);
            }
        }
    }
    if let Some(mut i) = pending.iter().position(|&n| n > 0) {
        // Follow unresolved providers to exclude downstream consumers from the cycle.
        let mut seen = HashMap::new();
        let mut chain = Vec::new();
        loop {
            if let Some(start) = seen.insert(i, chain.len()) {
                return Err(Cycle(chain.split_off(start)));
            }
            chain.push(modules[i].id);
            i = modules[i]
                .requires
                .iter()
                .map(|c| owners[c])
                .find(|&j| pending[j] > 0)
                .expect("pending edge has an unresolved provider");
        }
    }
    Ok(order)
}

#[derive(Debug, PartialEq, Eq)]
pub enum StartupError<'a, E> {
    Graph(ResolveError<'a>),
    Init { module: &'a str, source: E },
}

/// Instances belong to one world. T can be an application enum or trait object.
pub struct WorldModules<T> {
    instances: Vec<T>,
}

impl<T> WorldModules<T> {
    /// Dependencies are passed in declaration order. Clone owned service handles
    /// during construction if the consumer needs them after startup.
    pub fn start<'a, E>(
        modules: &[Module<'a>],
        mut init: impl FnMut(&Module<'a>, &[&T]) -> Result<T, E>,
    ) -> Result<Self, StartupError<'a, E>> {
        let order = resolve(modules).map_err(StartupError::Graph)?;
        let mut providers = HashMap::<&str, usize>::new();
        let mut world = Self {
            instances: Vec::with_capacity(order.len()),
        };
        for index in order {
            let module = &modules[index];
            let inputs: Vec<_> = module
                .requires
                .iter()
                .map(|name| &world.instances[providers[name]])
                .collect();
            let instance = init(module, &inputs).map_err(|source| StartupError::Init {
                module: module.id,
                source,
            })?;
            for &name in module.provides {
                providers.insert(name, world.instances.len());
            }
            world.instances.push(instance);
        }
        Ok(world)
    }

    /// Dependency order, independent of the host's registration order.
    pub fn instances(&self) -> &[T] {
        &self.instances
    }
}

impl<T> Drop for WorldModules<T> {
    fn drop(&mut self) {
        // Consumers release their handles before the providers they use.
        while self.instances.pop().is_some() {}
    }
}

#[cfg(test)]
mod tests {
    use super::{Module, ResolveError::*, resolve};
    const HEAT: Module = Module {
        id: "thermal",
        provides: &["temperature"],
        requires: &["contacts"],
    };
    const HOST: Module = Module {
        id: "adapter",
        provides: &["contacts"],
        requires: &[],
    };
    const VIEW: Module = Module {
        id: "view",
        provides: &[],
        requires: &["temperature"],
    };
    #[test]
    fn independent_registries_and_stable_order() {
        let other = Module {
            id: "fixture",
            ..HOST
        };
        assert_eq!(resolve(&[VIEW, HEAT, HOST]), Ok(vec![2, 1, 0]));
        assert_eq!(resolve(&[other, HEAT, VIEW]), Ok(vec![0, 1, 2]));
        assert_eq!(
            resolve(&[
                HEAT,
                HOST,
                Module {
                    id: "clock",
                    provides: &[],
                    requires: &[]
                }
            ]),
            Ok(vec![1, 0, 2])
        );
    }
    #[test]
    fn invalid_bindings() {
        assert_eq!(
            resolve(&[HEAT]),
            Err(MissingProvider {
                module: "thermal",
                capability: "contacts"
            })
        );
        assert_eq!(resolve(&[HOST, HOST]), Err(DuplicateModule("adapter")));
        assert_eq!(
            resolve(&[
                HOST,
                Module {
                    id: "other",
                    ..HOST
                }
            ]),
            Err(DuplicateProvider {
                capability: "contacts",
                first: "adapter",
                second: "other"
            })
        );
        assert_eq!(
            resolve(&[Module { id: " ", ..HOST }]),
            Err(InvalidName(" "))
        );
    }
    #[test]
    fn cycle_excludes_blocked_view() {
        let feedback = Module {
            requires: &["temperature"],
            ..HOST
        };
        assert_eq!(
            resolve(&[VIEW, HEAT, feedback]),
            Err(Cycle(vec!["thermal", "adapter"]))
        );
        assert_eq!(
            resolve(&[Module {
                requires: &["contacts"],
                ..HOST
            }]),
            Err(Cycle(vec!["adapter"]))
        );
    }
}

/// Each row holds a phase followed by one dependency flag per provider.
/// Registration indices are stable across the phase sort.
pub fn schedule(count: usize, graph: &[u8]) -> Option<Vec<u32>> {
    inspect_schedule(count, graph).ok()
}

/// Report registration indices so hosts can substitute world-local IDs.
pub fn try_schedule(count: usize, graph: &[u8]) -> Result<Vec<u32>, String> {
    inspect_schedule(count, graph).map_err(|error| match error {
        ScheduleError::Invalid => "Invalid provider graph".into(),
        ScheduleError::Flag => "Invalid provider flag".into(),
        ScheduleError::Phase([a, b]) => format!("Invalid phase dependency: #{a} -> #{b}"),
        ScheduleError::Cycle(path) => format!(
            "Provider cycle: #{}",
            path.iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(" -> #")
        ),
    })
}

#[derive(Debug)]
pub enum ScheduleError {
    Invalid,
    Flag,
    Phase([u32; 2]),
    Cycle(Vec<u32>),
}

pub fn inspect_schedule(count: usize, graph: &[u8]) -> Result<Vec<u32>, ScheduleError> {
    use ScheduleError::*;
    if !(1..=256).contains(&count) || graph.len() != count * (count + 1) {
        return Err(Invalid);
    }
    let rows: Vec<_> = graph.chunks_exact(count + 1).collect();
    if rows.iter().any(|row| row[0] >= 5) {
        return Err(Invalid);
    }
    if rows.iter().any(|row| row[1..].iter().any(|&flag| flag > 1)) {
        return Err(Flag);
    }
    let names: Vec<_> = (0..count).map(|i| i.to_string()).collect();
    let ids: Vec<_> = names.iter().map(String::as_str).collect();
    let mut deps = Vec::with_capacity(count);
    for (index, row) in rows.iter().enumerate() {
        let mut required = Vec::new();
        for (i, &flag) in row[1..].iter().enumerate() {
            if flag == 1 {
                if rows[i][0] > row[0] {
                    return Err(Phase([index as u32, i as u32]));
                }
                required.push(ids[i]);
            }
        }
        deps.push(required);
    }
    let mut indices: Vec<_> = (0..count).collect();
    indices.sort_by_key(|&i| rows[i][0]);
    let modules: Vec<_> = indices
        .iter()
        .map(|&i| Module {
            id: ids[i],
            provides: &ids[i..=i],
            requires: &deps[i],
        })
        .collect();
    match resolve(&modules) {
        Ok(order) => Ok(order.into_iter().map(|i| indices[i] as u32).collect()),
        Err(ResolveError::Cycle(mut cycle)) => {
            cycle.push(cycle[0]);
            Err(Cycle(
                cycle
                    .into_iter()
                    .map(|id| id.parse().expect("registration index"))
                    .collect(),
            ))
        }
        Err(_) => Err(Invalid),
    }
}

#[test]
fn schedule_identifies_original_indices() {
    // The first consumer is blocked by the cycle but does not participate.
    assert_eq!(
        try_schedule(3, &[2, 0, 1, 0, 1, 0, 0, 1, 1, 0, 1, 0]).unwrap_err(),
        "Provider cycle: #1 -> #2 -> #1"
    );
    assert_eq!(
        try_schedule(2, &[0, 0, 1, 1, 0, 0]).unwrap_err(),
        "Invalid phase dependency: #0 -> #1"
    );
}

#[test]
fn schedule_v1() {
    for row in include_str!("../../../benchmarks/fixtures/schedule-v1.txt").lines() {
        let v: Vec<u16> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let n = v[0] as usize;
        let (graph, expected) = v[1..].split_at(n * (n + 1));
        let flags: Vec<_> = graph.iter().map(|&x| u8::try_from(x).unwrap()).collect();
        let result = schedule(n, &flags);
        if expected == [255] {
            assert!(result.is_none());
        } else {
            assert_eq!(
                result.unwrap(),
                expected.iter().copied().map(u32::from).collect::<Vec<_>>()
            );
        }
    }
}

#[test]
fn full_provider_chain() {
    let mut graph = vec![0; 256 * 257];
    for i in 0..255 {
        graph[i * 257 + i + 2] = 1;
    }
    assert_eq!(
        schedule(256, &graph).unwrap(),
        (0..256).rev().collect::<Vec<_>>()
    );
    graph[255 * 257 + 1] = 1;
    assert!(schedule(256, &graph).is_none());
}
