//! Conditional judgements over supplied evidence. An assessment never changes
//! physical state. Hosts own claim text, provenance and scope selection.

/// Verdict code, then a mask of the quantities or conditions behind it.
pub type Verdict = [u32; 2];
pub const MET: u32 = 0;
pub const EXCLUDED: u32 = 1;
pub const CONFLICT: u32 = 2;
pub const MISSING: u32 = 3;
pub const UNCERTAIN: u32 = 4;

/// Strict overtopping at one point. Input: tolerance (m), then (quantity, low,
/// high) rows with 0 for water level and 1 for bank elevation, one datum.
pub fn overtopping(input: &[f64]) -> Option<Verdict> {
    let (&tolerance, rows) = input.split_first()?;
    let (rows, tail) = rows.as_chunks::<3>();
    if !tail.is_empty() || !tolerance.is_finite() || tolerance < 0. {
        return None;
    }
    let mut bounds: [Option<[f64; 2]>; 2] = [None; 2];
    for &[quantity, low, high] in rows {
        if !low.is_finite() || !high.is_finite() || low > high {
            return None;
        }
        let slot = match quantity {
            0. => 0,
            1. => 1,
            _ => return None,
        };
        let [a, b] = bounds[slot].unwrap_or([low, high]);
        bounds[slot] = Some([a.max(low), b.min(high)]);
    }
    let mask = |test: fn(&Option<[f64; 2]>) -> bool| {
        u32::from(test(&bounds[0])) | u32::from(test(&bounds[1])) << 1
    };
    let conflict = mask(|b| b.is_some_and(|[low, high]| low > high));
    if conflict != 0 {
        return Some([CONFLICT, conflict]);
    }
    let [Some(water), Some(bank)] = bounds else {
        return Some([MISSING, mask(Option::is_none)]);
    };
    Some(if water[0] > bank[1] + tolerance {
        [MET, 0]
    } else if water[1] <= bank[0] - tolerance {
        [EXCLUDED, 0]
    } else {
        [UNCERTAIN, 3]
    })
}

/// Conditions: 0 moving air, 1 loose leaves, 2 agitation, 3 air path, 4 active
/// source, 5 audible at listener. Models: 0 excitation, 1 propagation, 2 hearing.
pub fn sound_conditions(model: u32) -> u32 {
    [0b000_111, 0b011_000, 0b111_000]
        .get(model as usize)
        .copied()
        .unwrap_or(0)
}

/// Bits set in `yes` and `no` are conditions observed true and false.
pub fn sound(model: u32, yes: u32, no: u32) -> Option<Verdict> {
    let needed = sound_conditions(model);
    if needed == 0 {
        return None;
    }
    let (yes, no) = (yes & needed, no & needed);
    Some(if yes & no != 0 {
        [CONFLICT, yes & no]
    } else if no != 0 {
        [EXCLUDED, no.isolate_lowest_one()]
    } else if yes != needed {
        [MISSING, needed & !yes]
    } else {
        [MET, 0]
    })
}

#[test]
fn assess_v1() {
    for line in include_str!("../../../benchmarks/fixtures/assess-v1.txt").lines() {
        let (call, expected) = line.split_once('=').unwrap();
        let mut words = call.split_whitespace();
        let kernel = words.next().unwrap();
        let input: Vec<f64> = words.map(|v| v.parse().unwrap()).collect();
        let actual = if kernel == "sound" {
            sound(input[0] as u32, input[1] as u32, input[2] as u32)
        } else {
            overtopping(&input)
        };
        let expected: Vec<u32> = expected
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        assert_eq!(
            actual.map(Vec::from).unwrap_or_default(),
            expected,
            "{line}"
        );
    }
    assert_eq!(overtopping(&[f64::NAN]), None);
}
