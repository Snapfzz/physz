//! Atomic edits to the ordered entity and isolated thermal-link registry.
//! Hosts intern shared names to positive keys and keep the physical payloads.
use std::collections::{BTreeMap, HashMap, HashSet};

#[derive(Default)]
struct Registry {
    // ID -> (stable position, generation). Generation zero denotes a link.
    ids: HashMap<u32, (usize, u32)>,
    // Stable position -> (source row, generation).
    slots: BTreeMap<usize, (usize, u32)>,
}

impl Registry {
    fn validate(&self, rows: &[[u32; 4]]) -> Option<()> {
        let mut attached = HashSet::new();
        for &(index, generation) in self.slots.values() {
            if generation != 0 {
                continue;
            }
            for endpoint in &rows[index][2..] {
                let &(slot, gen_id) = self.ids.get(endpoint)?;
                let source = self.slots.get(&slot)?.0;
                if gen_id == 0 || rows[source][3] != 1 || !attached.insert(endpoint) {
                    return None;
                }
            }
        }
        Some(())
    }
}

/// Rows [operation, id, generation or from, thermal flag or to].
/// Initial rows use 0 body / 1 link. Edits use 2 insert, 3 replace,
/// 4 remove, 5 connect, 6 disconnect. Return serial then (source row, generation) pairs.
pub fn transact(mut serial: u32, words: &[u32]) -> Option<Vec<u32>> {
    let (rows, tail) = words.as_chunks::<4>();
    if !tail.is_empty() || rows.len() > u32::MAX as usize {
        return None;
    }
    let mut registry = Registry::default();
    let mut generations = HashSet::new();
    let mut modified = HashSet::new();
    let mut editing = false;
    for (index, &[op, id, a, b]) in rows.iter().enumerate() {
        if id == 0 || (editing && op < 2) {
            return None;
        }
        if op >= 2 && !editing {
            registry.validate(rows)?;
            editing = true;
        }
        let mut slot = index;
        if matches!(op, 3 | 4 | 6) {
            let (position, current) = registry.ids.remove(&id)?;
            if current != a || (op == 6) != (current == 0) || !modified.insert((id, op == 6)) {
                return None;
            }
            registry.slots.remove(&position);
            if op != 3 {
                if b != 0 {
                    return None;
                }
                continue;
            }
            slot = position;
        }
        let generation = match op {
            0 if a > 0 && a <= serial && b <= 1 && generations.insert(a) => a,
            1 | 5 => 0,
            2 | 3 if b <= 1 && (op == 3 || a == 0) => {
                serial = serial.checked_add(1)?;
                serial
            }
            _ => return None,
        };
        if registry.ids.insert(id, (slot, generation)).is_some() {
            return None;
        }
        registry.slots.insert(slot, (index, generation));
    }
    registry.validate(rows)?;
    let mut output = vec![serial];
    for (row, generation) in registry.slots.into_values() {
        output.extend([row as u32, generation]);
    }
    Some(output)
}

#[test]
fn registry_v1() {
    for line in include_str!("../../../benchmarks/fixtures/registry-v1.txt").lines() {
        let v: Vec<u32> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let (rows, expected) = v[2..].split_at(v[1] as usize);
        let result = transact(v[0], rows);
        if expected.is_empty() {
            assert!(result.is_none());
        } else {
            assert_eq!(result.unwrap(), expected);
        }
    }
}
