//! Interval evidence at one place. Hosts select rows by location and source.
//! Times are seconds in the host's clock. Rows may arrive in any order.

/// Wind speed (m/s), wind origin (deg), temperature (°C), humidity (%), visibility (m).
const RANGES: [[f64; 2]; 5] = [
    [0., f64::INFINITY],
    [0., 360.],
    [-273.15, f64::INFINITY],
    [0., 100.],
    [0., f64::INFINITY],
];
const DIRECTION: u32 = 1;

pub fn measurement(kind: u32, value: f64) -> bool {
    RANGES
        .get(kind as usize)
        .is_some_and(|&[low, high]| value.is_finite() && (low..=high).contains(&value))
}

/// Closed interval test for visibility and climate ranges.
pub fn within(value: f64, low: f64, high: f64) -> Option<bool> {
    ([value, low, high].iter().all(|v| v.is_finite()) && low <= high)
        .then(|| (low..=high).contains(&value))
}

struct Row {
    index: usize,
    kind: f64,
    value: f64,
    /// Clipped to the period.
    span: [f64; 2],
    whole: bool,
}

/// Period start and end, then (kind, value, start, end) rows.
fn overlapping(input: &[f64]) -> Option<([f64; 2], Vec<Row>)> {
    let (&[from, to], rows) = input.split_first_chunk::<2>()?;
    let (rows, tail) = rows.as_chunks::<4>();
    if !tail.is_empty() || to <= from || input.iter().any(|v| !v.is_finite()) {
        return None;
    }
    if rows.iter().any(|[.., start, end]| end <= start) {
        return None;
    }
    let mut order: Vec<usize> = (0..rows.len()).collect();
    order.sort_by(|&a, &b| rows[a][2].total_cmp(&rows[b][2]));
    let found = order
        .into_iter()
        .filter(|&i| rows[i][2] < to && rows[i][3] > from)
        .map(|index| {
            let [kind, value, start, end] = rows[index];
            let span = [start.max(from), end.min(to)];
            Row {
                index,
                kind,
                value,
                span,
                whole: span == [start, end],
            }
        })
        .collect();
    Some(([from, to], found))
}

/// Kind 0 is a rate in mm/h, kind 1 a total in mm. Output: depth (mm, NaN when
/// the rows leave a gap), then the used row indices in time order.
pub fn rainfall(input: &[f64]) -> Result<Vec<f64>, &'static str> {
    let ([from, to], rows) = overlapping(input).ok_or("Invalid precipitation")?;
    let mut through = from;
    let mut mm = 0.;
    let mut gap = false;
    let mut out = vec![f64::NAN];
    for row in rows {
        let [start, end] = row.span;
        if row.value < 0. || (row.kind != 0. && row.kind != 1.) {
            return Err("Invalid precipitation");
        }
        if start < through {
            return Err("Invalid overlapping precipitation");
        }
        if row.kind == 1. && !row.whole {
            return Err("Invalid partial accumulated total");
        }
        gap |= start > through;
        mm += if row.kind == 1. {
            row.value
        } else {
            (row.value * (end - start)) / 3600.
        };
        through = end;
        out.push(row.index as f64);
    }
    if !mm.is_finite() {
        return Err("Invalid precipitation");
    }
    if !gap && through == to {
        out[0] = mm;
    }
    Ok(out)
}

/// Rows of one measurement kind. Output: value (NaN when unresolved), conflict
/// flag, gap count, gaps, then (index, start, end) of each used row. A value
/// needs full coverage and agreement.
pub fn resolve(input: &[f64]) -> Option<Vec<f64>> {
    let ([from, to], rows) = overlapping(input)?;
    let mut through = from;
    let mut covering = f64::NAN;
    let mut agreed: Option<f64> = None;
    let mut varies = false;
    let mut conflict = false;
    let mut gaps = Vec::new();
    for row in &rows {
        if row.kind < 0. || !measurement(row.kind as u32, row.value) {
            return None;
        }
        // North has two names.
        let value = if row.kind as u32 == DIRECTION && row.value == 360. {
            0.
        } else {
            row.value
        };
        varies |= *agreed.get_or_insert(value) != value;
        let [start, end] = row.span;
        if start > through {
            gaps.extend([through, start]);
        }
        conflict |= start < through && value != covering;
        if end > through {
            through = end;
            covering = value;
        }
    }
    if through < to {
        gaps.extend([through, to]);
    }
    let known = gaps.is_empty() && agreed.is_some() && !varies;
    let mut out = vec![
        if known { covering } else { f64::NAN },
        f64::from(u8::from(conflict)),
        (gaps.len() / 2) as f64,
    ];
    out.extend(gaps);
    for row in &rows {
        out.extend([row.index as f64, row.span[0], row.span[1]]);
    }
    Some(out)
}

/// Lower and upper probability, then temperatures (°C). Linear interpolation
/// between closest ranks.
pub fn quantiles(input: &[f64]) -> Option<Vec<f64>> {
    let (&[lower, upper], values) = input.split_first_chunk::<2>()?;
    if !(lower >= 0. && lower < upper && upper <= 1.)
        || values.is_empty()
        || !values.iter().all(|&v| measurement(2, v))
    {
        return None;
    }
    let mut values = values.to_vec();
    values.sort_by(f64::total_cmp);
    let at = |p: f64| {
        let rank = (values.len() - 1) as f64 * p;
        let i = rank.floor() as usize;
        values[i] + (values[rank.ceil() as usize] - values[i]) * (rank - i as f64)
    };
    Some(vec![at(lower), at(upper)])
}

#[test]
fn weather_v1() {
    for line in include_str!("../../../benchmarks/fixtures/weather-v1.txt").lines() {
        let (call, expected) = line.split_once('=').unwrap();
        let mut words = call.split_whitespace();
        let kernel = words.next().unwrap();
        let input: Vec<f64> = words.map(|v| v.parse().unwrap()).collect();
        let actual = match kernel {
            "rainfall" => rainfall(&input).ok(),
            "resolve" => resolve(&input),
            "quantiles" => quantiles(&input),
            "within" => within(input[0], input[1], input[2]).map(|v| vec![f64::from(u8::from(v))]),
            _ => panic!("{line}"),
        };
        let expected: Vec<f64> = expected
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        match actual {
            None => assert!(expected.is_empty(), "{line}"),
            Some(actual) => {
                assert_eq!(actual.len(), expected.len(), "{line}: {actual:?}");
                for (a, b) in actual.iter().zip(expected) {
                    assert!((a - b).abs() < 1e-12 || a.is_nan() && b.is_nan(), "{line}");
                }
            }
        }
    }
    assert_eq!(rainfall(&[0., 1.]).unwrap().len(), 1);
    assert!(!measurement(2, -274.) && !measurement(5, 0.) && measurement(1, 360.));
}
