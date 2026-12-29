//! Laws and numbers that a picture asks for by name. Each one lives with its owner. A
//! host passes a name and a packed row, and holds none of its own.
use crate::{blaze, bounce, jet, look, sight};

/// Runs one law. Those that need no input take an empty row. `None` for an unknown name
/// or a row that its owner rejects.
pub fn law(name: &[u8], input: &[f64]) -> Option<Vec<f64>> {
    let fixed = |values: &[f64]| input.is_empty().then(|| values.to_vec());
    if let Some(kind) = name.strip_prefix(b"fire/") {
        let &[fury] = input else { return None };
        return blaze::authored(kind, fury).map(Vec::from);
    }
    if let Some(surface) = name.strip_prefix(b"soaks/") {
        return fixed(&jet::soaks(surface)?);
    }
    match name {
        b"breaks-out" => blaze::breaks_out(input),
        b"shows" => blaze::shows(input),
        b"house-fire" => fixed(&blaze::HOUSE),
        b"spatter" => jet::spatter(input),
        b"drips" => jet::drips(input),
        b"daylight" => look::daylight(input),
        b"bounce" => bounce::bounce(input),
        b"lake" => fixed(&sight::lake()),
        b"soot" => fixed(&sight::SOOT),
        b"steam" => fixed(&sight::STEAM),
        b"echo" => fixed(&sight::ECHO),
        b"lawn" => fixed(&sight::LAWN),
        b"coals" => match input {
            &[watts] if watts >= 0. && watts.is_finite() => Some(sight::coals(watts).to_vec()),
            _ => None,
        },
        b"foam" => fixed(&sight::FOAM),
        b"ring" => match input {
            &[gravity] if gravity > 0. && gravity.is_finite() => {
                Some(sight::ring(gravity).to_vec())
            }
            _ => None,
        },
        b"hang" => match input {
            &[count] if (2. ..=256.).contains(&count) && count.fract() == 0. => {
                Some(sight::arc(count as usize))
            }
            _ => None,
        },
        b"streaks" => match input {
            &[rain, full, count] if count.fract() == 0. && count > 0. => {
                crate::arrivals::streaks(rain, full, count as usize)
            }
            _ => None,
        },
        _ => None,
    }
}

#[test]
fn laws_go_by_name() {
    assert_eq!(law(b"fire/roof", &[2.]).unwrap(), [3.2e6, 600., 6e8, 60.]);
    assert_eq!(law(b"soaks/brick", &[]).unwrap(), [0.5, 3., 0.]);
    assert_eq!(law(b"hang", &[5.]).unwrap(), [0., 0.75, 1., 0.75, 0.]);
    for (name, input) in [
        (&b"fire/paper"[..], &[1.][..]),
        (b"fire/roof", &[-1.]),
        (b"soaks/brick", &[1.]),
        (b"lake", &[1.]),
        (b"ring", &[0.]),
        (b"coals", &[-1.]),
        (b"hang", &[1.5]),
        (b"streaks", &[1., 45., 0.]),
        (b"gravity", &[]),
    ] {
        assert!(law(name, input).is_none(), "{name:?}");
    }
}

#[test]
fn laws_match_the_fixture() {
    for line in include_str!("../../../benchmarks/fixtures/laws-v1.txt").lines() {
        let (call, want) = line.split_once('=').unwrap();
        let (name, input) = call.split_once(' ').unwrap();
        let row = |text: &str| -> Vec<f64> {
            let words = text.split_whitespace();
            words.map(|v| v.parse().unwrap()).collect()
        };
        let got = law(name.as_bytes(), &row(input)).unwrap_or_default();
        let want = row(want);
        assert_eq!(got.len(), want.len(), "{line}");
        for (a, b) in got.iter().zip(&want) {
            assert!((a - b).abs() <= 1e-12 * b.abs().max(1.), "{line}");
        }
    }
}
