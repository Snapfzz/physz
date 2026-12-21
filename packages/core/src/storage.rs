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

/// Bare surface control volume. All water stores and interval fluxes are m³.
/// Rain is incident on this footprint only. Drainage leaves the bottom boundary.
pub fn soil(input: [f64; 10]) -> Option<[f64; 6]> {
    let [
        area,
        depth,
        porosity,
        film,
        pore,
        rain,
        intake,
        drain,
        demand,
        dt,
    ] = input;
    let capacity = area * depth * porosity;
    if input.iter().any(|x| !x.is_finite() || *x < 0.)
        || area == 0.
        || depth == 0.
        || porosity > 1.
        || dt == 0.
        || !capacity.is_finite()
        || pore > capacity
    {
        return None;
    }
    let supply = film + rain;
    let infiltrated = supply.min(intake * area * dt).min(capacity - pore);
    let surface = supply - infiltrated;
    let free_evap = surface.min(demand);
    let stored = (pore + infiltrated).min(capacity);
    let soil_evap = stored.min(demand - free_evap);
    let recharge = (stored - soil_evap).min(drain * area * dt);
    let retained = stored - soil_evap - recharge;
    let saturation = if capacity > 0. {
        retained / capacity
    } else {
        0.
    };
    let result = [
        surface - free_evap,
        retained,
        infiltrated,
        recharge,
        free_evap + soil_evap,
        saturation,
    ];
    result.iter().all(|x| x.is_finite()).then_some(result)
}

#[test]
fn soil_v1() {
    for line in include_str!("../../../benchmarks/fixtures/soil-v1.txt").lines() {
        let data: Vec<f64> = line
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let actual = soil(data[..10].try_into().unwrap());
        if data.len() == 10 {
            assert_eq!(actual, None);
            continue;
        }
        let actual = actual.unwrap();
        assert_eq!(data.len(), 16);
        for (a, b) in actual.iter().zip(&data[10..]) {
            assert!((a - b).abs() < 1e-12);
        }
        assert!(
            (data[3] + data[4] + data[5] - actual[0] - actual[1] - actual[3] - actual[4]).abs()
                < 1e-12
        );
    }
}
