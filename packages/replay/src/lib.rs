//! Batch adapter for the two versioned conformance fixtures.
use physz_thermal::{Water, step_pair};
use std::num::NonZeroU32;

/// Return two readings per tick. Reject invalid batches without partial output.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn replay(scenario: &str, inputs: &[f64]) -> Option<Vec<f64>> {
    if inputs.is_empty() || inputs.len() > 86400 {
        return None;
    }
    let mut trace = Vec::with_capacity(inputs.len() * 2);
    match scenario {
        "pair-v1" => {
            let mut t = [350.0, 250.0];
            for &conductance in inputs {
                t = step_pair(t, [100.0; 2], conductance, NonZeroU32::new(60)?)?;
                trace.extend(t);
            }
        }
        "campfire-v1" => {
            let mut water = Water {
                kg: 1.0,
                celsius: 20.0,
            };
            for &watts in inputs {
                water = water.advance(watts, 20.0, 1.0)?;
                trace.extend([water.celsius, water.kg]);
            }
        }
        _ => return None,
    }
    Some(trace)
}

#[test]
fn replay_is_isolated() {
    let trace = replay("pair-v1", &[10.0, 0.0]).unwrap();
    assert_eq!(trace[..2], trace[2..]);
    assert!(replay("campfire-v1", &[100.0, -1.0]).is_none());
    assert!(replay("pair-v2", &[1.0]).is_none());
    assert!(replay("pair-v1", &[]).is_none());
    assert_eq!(Some(trace), replay("pair-v1", &[10.0, 0.0]));
}
