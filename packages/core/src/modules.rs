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
