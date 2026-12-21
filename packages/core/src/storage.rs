//! Constant-area storage with prescribed, integrated interval fluxes.

/// Area (m²), initial volume (m³), rain (mm), upstream, runoff, infiltration
/// and evaporation (m³). Return final volume and signed change (m³).
pub fn balance(input: [f64; 7]) -> Option<[f64; 2]> {
    let [
        area,
        initial,
        rain,
        upstream,
        runoff,
        infiltration,
        evaporation,
    ] = input;
    if area == 0. || input.iter().any(|v| !v.is_finite() || *v < 0.) {
        return None;
    }
    let change = area * rain / 1000. + upstream - runoff - infiltration - evaporation;
    let end = initial + change;
    (end.is_finite() && end >= 0.).then_some([end, change])
}

#[test]
fn storage_v1() {
    for row in include_str!("../../../benchmarks/fixtures/storage-v1.txt").lines() {
        let v: Vec<f64> = row.split_whitespace().map(|x| x.parse().unwrap()).collect();
        let result = balance(v[..7].try_into().unwrap());
        if v[7] == 0. {
            assert_eq!(result, None);
        } else {
            let [end, delta] = result.unwrap();
            assert!((end - v[8]).abs() < 1e-12);
            assert!((delta - v[9]).abs() < 1e-12);
        }
    }
    for i in 0..7 {
        for bad in [f64::NAN, f64::INFINITY, -1.] {
            let mut input = [1.; 7];
            input[i] = bad;
            assert_eq!(balance(input), None);
        }
    }
}
