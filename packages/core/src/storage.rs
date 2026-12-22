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

/// `balance` on a flat bed. Bed elevation and observed final volume, NaN when
/// unknown, then the seven balance inputs. Output: final volume, change,
/// surface elevation and residual against the observation.
pub fn basin(input: [f64; 9]) -> Option<[f64; 4]> {
    let [bed, observed, flux @ ..] = input;
    let [end, change] = balance(flux)?;
    if bed.is_infinite() || observed.is_infinite() || observed < 0. {
        return None;
    }
    let surface = bed + end / flux[0];
    (!surface.is_infinite()).then_some([end, change, surface, end - observed])
}

/// Melting point only. Liquid water, snow and ice (kg), supplied heat (J) and
/// latent heat of fusion (J/kg). Snow melts first. Output: the three masses and
/// the heat left for the caller.
pub fn melt(input: [f64; 5]) -> Option<[f64; 4]> {
    let [water, snow, ice, heat, fusion] = input;
    if input.iter().any(|v| !v.is_finite())
        || [water, snow, ice].iter().any(|v| *v < 0.)
        || fusion <= 0.
    {
        return None;
    }
    let melted = snow.min((heat / fusion).max(0.));
    let thawed = (-water).max(ice.min(heat / fusion - melted));
    let result = [
        water + (melted + thawed),
        snow - melted,
        ice - thawed,
        heat - (melted + thawed) * fusion,
    ];
    result.iter().all(|v| v.is_finite()).then_some(result)
}

/// What a wet surface looks like. Input: cell pitch, soil depth (m), porosity,
/// then (bed, film, pore) triples. Output: mean film depth (m) and saturation,
/// then film depth, saturation and water surface elevation (m) per cell.
pub fn wetness(input: &[f64]) -> Option<Vec<f64>> {
    let (&[pitch, depth, porosity], cells) = input.split_first_chunk::<3>()?;
    let (cells, tail) = cells.as_chunks::<3>();
    let area = pitch * pitch;
    let capacity = area * depth * porosity;
    if !tail.is_empty()
        || cells.is_empty()
        || input.iter().any(|x| !x.is_finite())
        || pitch <= 0.
        || !(porosity > 0. && porosity <= 1.)
        || !(capacity > 0. && capacity.is_finite())
    {
        return None;
    }
    let mut out = vec![0.; 2];
    for &[bed, film, pore] in cells {
        // Solver round-off may leave a pore a hair above its capacity.
        if film < 0. || pore < 0. || pore > capacity * (1. + 1e-9) {
            return None;
        }
        let row = [film / area, pore / capacity, bed + film / area];
        out[0] += row[0] / cells.len() as f64;
        out[1] += row[1] / cells.len() as f64;
        out.extend(row);
    }
    Some(out)
}

/// Water in an upright round vessel. Input: inner radius (m), water (kg) and its
/// temperature (°C, 0 to 100). Output: depth (m) and density (kg/m³) after Kell
/// (1975), equation 16, at one atmosphere.
pub fn pour(input: &[f64]) -> Option<[f64; 2]> {
    let &[radius, kg, c] = input else {
        return None;
    };
    if !(radius > 0. && radius.is_finite() && kg >= 0. && (0. ..=100.).contains(&c)) {
        return None;
    }
    let top = [
        -280.542_53e-12,
        105.563_02e-9,
        -46.170_461e-6,
        -7.987_040_1e-3,
        16.945_176,
        999.839_52,
    ]
    .iter()
    .fold(0., |sum, k| sum * c + k);
    let density = top / (1. + 16.879_850e-3 * c);
    let depth = kg / (density * std::f64::consts::PI * radius * radius);
    depth.is_finite().then_some([depth, density])
}

#[test]
fn water_in_a_pot() {
    // IAPWS-95 at 101 325 Pa: 4, 20, 60 and 99.9 °C.
    for (c, density) in [(4., 999.97), (20., 998.21), (60., 983.20), (99.9, 958.44)] {
        assert!(
            (pour(&[0.1, 1., c]).unwrap()[1] - density).abs() < 0.05,
            "{c}"
        );
    }
    let [depth, density] = pour(&[0.115, 1., 20.]).unwrap();
    assert!((depth * std::f64::consts::PI * 0.115 * 0.115 * density - 1.).abs() < 1e-12);
    assert_eq!(pour(&[0.1, 0., 20.]).unwrap()[0], 0.);
    assert!(pour(&[0., 1., 20.]).is_none() && pour(&[0.1, 1., 101.]).is_none());
}

/// One tick of a bare patch. Area, depth, porosity, intake, drainage and
/// evaporation rates (m/s), film, pore, recharge, evaporated and infiltrated
/// volumes (m³), rain (mm), seconds. Output: film, pore, saturation and the
/// three running totals. Zero seconds reads the state.
pub fn patch(input: [f64; 13]) -> Option<[f64; 6]> {
    let [
        area,
        depth,
        porosity,
        intake,
        drain,
        evaporation,
        film,
        pore,
        recharge,
        evaporated,
        infiltrated,
        rain,
        dt,
    ] = input;
    let capacity = area * depth * porosity;
    if input.iter().any(|x| !x.is_finite() || *x < 0.)
        || area == 0.
        || depth == 0.
        || porosity > 1.
        || !capacity.is_finite()
        || pore > capacity
    {
        return None;
    }
    if dt == 0. {
        let saturation = if capacity > 0. { pore / capacity } else { 0. };
        return Some([film, pore, saturation, recharge, evaporated, infiltrated]);
    }
    let next = soil([
        area,
        depth,
        porosity,
        film,
        pore,
        (rain * area) / 1000.,
        intake,
        drain,
        evaporation * area * dt,
        dt,
    ])?;
    let result = [
        next[0],
        next[1],
        next[5],
        recharge + next[3],
        evaporated + next[4],
        infiltrated + next[2],
    ];
    result.iter().all(|v| v.is_finite()).then_some(result)
}

/// One tick of a slope that drains into a lake. Header: lake bed (m), lake area
/// (m²), lake volume (m³), rain (mm), recharge and evaporated totals (m³),
/// exported, detached and deposited totals (kg), sediment flag, critical shear,
/// erodibility, bulk density, capacity, then columns, pitch, seconds, Manning n,
/// soil depth, porosity, intake, drainage and evaporation. Cells follow as
/// (bed, film, pore) triples, then (bed, suspended) kg pairs with sediment.
/// Output: lake volume, lake surface, saturation, film, outlet, the five totals,
/// direct rain (m³), then the same cells. Zero seconds reads the state.
pub fn hillside(input: &[f64]) -> Option<Vec<f64>> {
    let (
        &[
            lake_bed,
            lake_area,
            volume,
            rain,
            recharge,
            evaporated,
            exported,
            detached,
            deposited,
            sediment,
        ],
        rest,
    ) = input.split_first_chunk::<10>()?;
    let (material, rest) = rest.split_first_chunk::<4>()?;
    let (
        &[
            columns,
            pitch,
            dt,
            manning,
            depth,
            porosity,
            intake,
            drain,
            evaporation,
        ],
        cells,
    ) = rest.split_first_chunk::<9>()?;
    let eroding = sediment == 1.;
    let stride = if eroding { 5 } else { 3 };
    if !(eroding || sediment == 0.) || cells.is_empty() || !cells.len().is_multiple_of(stride) {
        return None;
    }
    let count = cells.len() / stride;
    let (cells, masses) = cells.split_at(3 * count);
    let still = |volume, rain, inflow| {
        basin([
            lake_bed,
            f64::NAN,
            lake_area,
            volume,
            rain,
            inflow,
            0.,
            0.,
            0.,
        ])
    };
    let [_, _, stage, _] = still(volume, 0., 0.)?;
    let mut totals = [recharge, evaporated, exported, detached, deposited];
    let direct = still(0., rain, 0.)?[0];
    let mut out = vec![0.; 11];
    let mut outlet = 0.;
    let mut saturation = 0.;
    if dt == 0. {
        out.extend_from_slice(cells);
        out.extend_from_slice(masses);
    } else {
        let water = [
            columns,
            pitch,
            dt,
            manning,
            stage,
            rain / 1000.,
            depth,
            porosity,
            intake,
            drain,
            evaporation,
        ];
        let next = if eroding {
            let mut packed = material.to_vec();
            packed.extend(water);
            for (cell, mass) in cells
                .as_chunks::<3>()
                .0
                .iter()
                .zip(masses.as_chunks::<2>().0)
            {
                packed.extend_from_slice(cell);
                packed.extend_from_slice(mass);
            }
            erosion(&packed)?
        } else {
            let mut packed = water.to_vec();
            packed.extend_from_slice(cells);
            runoff(&packed)?
        };
        let (flow, tail) = next.split_at(4 + 3 * count);
        outlet = flow[0];
        saturation = flow[3];
        totals[0] += flow[1];
        totals[1] += flow[2];
        out.extend_from_slice(&flow[4..]);
        if let Some((sums, masses)) = tail.split_first_chunk::<3>() {
            for (total, sum) in totals[2..].iter_mut().zip(sums) {
                *total += sum;
            }
            out.extend_from_slice(masses);
        }
    }
    let [volume, _, surface, _] = still(volume, rain, outlet)?;
    let film = out[11..11 + 3 * count].iter().skip(1).step_by(3).sum();
    out[..5].copy_from_slice(&[volume, surface, saturation, film, outlet]);
    out[5..10].copy_from_slice(&totals);
    out[10] = direct;
    out.iter().all(|v| v.is_finite()).then_some(out)
}

#[test]
fn storage_world_v1() {
    for line in include_str!("../../../benchmarks/fixtures/storage-world-v1.txt").lines() {
        let (call, expected) = line.split_once('=').unwrap();
        let mut words = call.split_whitespace();
        let kernel = words.next().unwrap();
        let input: Vec<f64> = words.map(|v| v.parse().unwrap()).collect();
        let row = input.as_slice();
        let actual = match kernel {
            "basin" => basin(row.try_into().unwrap()).map(Vec::from),
            "melt" => melt(row.try_into().unwrap()).map(Vec::from),
            "patch" => patch(row.try_into().unwrap()).map(Vec::from),
            "hillside" => hillside(row),
            _ => panic!("{line}"),
        };
        let expected: Vec<f64> = expected
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let actual = actual.unwrap_or_default();
        assert_eq!(actual.len(), expected.len(), "{line}: {actual:?}");
        for (a, b) in actual.iter().zip(expected) {
            assert!(
                (a - b).abs() < 1e-12 || a.is_nan() && b.is_nan(),
                "{line}: {actual:?}"
            );
        }
    }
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

/// Square cells, row major. Closed sides, one-way lake along the final row.
/// Header: columns, pitch, seconds, Manning n, lake stage, rain depth,
/// soil depth, porosity, intake, drainage and evaporation rates (SI).
/// Cells: bed elevation, film and pore volumes. Output: lake receipt,
/// recharge, evaporation, mean saturation then updated cell triples.
pub fn runoff(input: &[f64]) -> Option<Vec<f64>> {
    route(input, None, None)
}

#[derive(Default)]
struct Flux {
    water: f64,
    faces: Vec<(usize, f64, f64)>,
}

/// Prefix the runoff header with critical shear (Pa), erodibility (s/m),
/// dry bulk density and capacity concentration (kg/m³). Append available
/// and suspended kg to each cell. The result extends runoff with exported,
/// detached and deposited kg followed by updated mass pairs.
pub fn erosion(input: &[f64]) -> Option<Vec<f64>> {
    erosion_with_reach(input, None)
}

fn erosion_with_reach(input: &[f64], reach: Option<f64>) -> Option<Vec<f64>> {
    let (&[critical, k, rho, capacity], input) = input.split_first_chunk::<4>()?;
    if rho <= 0.
        || [critical, k, rho, capacity]
            .iter()
            .any(|v| !v.is_finite() || *v < 0.)
    {
        return None;
    }
    let (header, rows) = input.split_at_checked(11)?;
    let (cells, tail) = rows.as_chunks::<5>();
    if !tail.is_empty() || cells.is_empty() {
        return None;
    }
    let mut water = header.to_vec();
    for cell in cells {
        if cell[3..].iter().any(|v| !v.is_finite() || *v < 0.) {
            return None;
        }
        water.extend_from_slice(&cell[..3]);
    }
    let mut flux = Vec::with_capacity(cells.len());
    let mut out = route(&water, Some(&mut flux), reach)?;
    let area = header[1] * header[1];
    let dt = header[2];
    let offset = out.len();
    out.resize(offset + 3 + 2 * cells.len(), 0.);
    for (i, f) in flux.iter().enumerate() {
        let [_, _, _, bed, load] = cells[i];
        let volume: f64 = f.faces.iter().map(|v| v.1).sum();
        let shear = if volume > 0. {
            f.faces.iter().map(|v| v.1 / volume * v.2).sum()
        } else {
            0.
        };
        let limit = capacity * f.water;
        if !limit.is_finite() || !shear.is_finite() {
            return None;
        }
        // Instant settling of excess load is a control, pending settling-rate data.
        let deposited = (load - limit).max(0.);
        let detached = if limit > load && shear > critical {
            (k * (shear - critical) * area * dt * (1. - load / limit))
                .min(bed)
                .min(limit - load)
        } else {
            0.
        };
        let moving = load.min(limit) + detached;
        let mut remaining = moving;
        for &(j, q, _) in &f.faces {
            let carried = moving * (q / f.water);
            remaining -= carried;
            let dest = if j < cells.len() {
                offset + 4 + 2 * j
            } else {
                offset
            };
            out[dest] += carried;
        }
        if remaining < 0. {
            return None;
        }
        out[offset + 1] += detached;
        out[offset + 2] += deposited;
        out[offset + 3 + 2 * i] = bed - detached + deposited;
        out[offset + 4 + 2 * i] += remaining;
        out[4 + 3 * i] += (deposited - detached) / (rho * area);
    }
    out.iter().all(|x| x.is_finite()).then_some(out)
}

fn route(input: &[f64], mut flux: Option<&mut Vec<Flux>>, reach: Option<f64>) -> Option<Vec<f64>> {
    let (
        &[
            width,
            dx,
            dt,
            n,
            lake,
            rain,
            depth,
            porosity,
            intake,
            drain,
            evap,
        ],
        rows,
    ) = input.split_first_chunk::<11>()?;
    let (cells, tail) = rows.as_chunks::<3>();
    let w = width as usize;
    if !tail.is_empty()
        || cells.is_empty()
        || w == 0
        || w as f64 != width
        || !cells.len().is_multiple_of(w)
        || !input.iter().all(|x| x.is_finite())
        || dx <= 0.
        || dt <= 0.
        || n <= 0.
        || rain < 0.
        || evap < 0.
    {
        return None;
    }
    let area = dx * dx;
    let mut result = vec![0.; 4 + rows.len()];
    let mut levels = Vec::with_capacity(cells.len());
    for (i, &[bed, film, pore]) in cells.iter().enumerate() {
        let [water, stored, _, recharge, lost, sat] = soil([
            area,
            depth,
            porosity,
            film,
            pore,
            rain * area,
            intake,
            drain,
            evap * area * dt,
            dt,
        ])?;
        result[1] += recharge;
        result[2] += lost;
        result[3] += sat;
        result[4 + 3 * i..7 + 3 * i].copy_from_slice(&[bed, water, stored]);
        if let Some(f) = flux.as_mut() {
            f.push(Flux {
                water,
                ..Flux::default()
            });
        }
        levels.push(bed + water / area);
    }
    result[3] /= cells.len() as f64;
    if !levels.iter().all(|v| v.is_finite()) {
        return None;
    }
    for (i, &head) in levels.iter().enumerate() {
        let mut fraction = 0.;
        let mut transfer = |j: usize| -> Option<()> {
            let downstream = levels.get(j).copied().unwrap_or(lake);
            let dh = head - downstream;
            let h = head - cells[i][0].max(cells.get(j).map_or(lake, |c| c[0]));
            if dh <= 0. || h <= 0. {
                return Some(());
            }
            // Only the boundary gradient changes. Cell storage and face width still use dx.
            let distance = if j >= cells.len() {
                reach.unwrap_or(dx)
            } else {
                dx
            };
            let courant = h.powf(2. / 3.) * (dh / distance).sqrt() * dt / (n * dx);
            // Limit each face to one quarter of the head gap to prevent overshoot.
            if !courant.is_finite() {
                return None;
            }
            fraction += courant;
            let volume = area * (h * courant).min(dh * 0.25);
            if let Some(f) = flux.as_mut()
                && volume > 0.
            {
                f[i].faces.push((j, volume, 9810. * h * dh / distance));
            }
            result[5 + 3 * i] -= volume;
            if j < cells.len() {
                result[5 + 3 * j] += volume;
            } else {
                result[0] += volume;
            }
            Some(())
        };
        if i % w > 0 {
            transfer(i - 1)?;
        }
        if i % w + 1 < w {
            transfer(i + 1)?;
        }
        if i >= w {
            transfer(i - w)?;
        }
        transfer(i + w)?;
        if fraction > 0.6 || result[5 + 3 * i] < 0. {
            return None;
        }
    }
    result.iter().all(|x| x.is_finite()).then_some(result)
}

#[test]
fn runoff_v1() {
    for line in include_str!("../../../benchmarks/fixtures/runoff-v1.txt").lines() {
        let data: Vec<f64> = line
            .split_whitespace()
            .map(|v| v.parse().unwrap())
            .collect();
        let actual = runoff(&data[..17]);
        if data.len() == 17 {
            assert!(actual.is_none());
            continue;
        }
        let out = actual.unwrap();
        for (i, k) in [0, 5, 8].into_iter().enumerate() {
            assert!((out[k] - data[17 + i]).abs() < 1e-12);
        }
    }
}

#[test]
fn erosion_v1() {
    for line in include_str!("../../../benchmarks/fixtures/erosion-v1.txt").lines() {
        let v: Vec<f64> = line
            .split_whitespace()
            .map(|x| x.parse().unwrap())
            .collect();
        let out = erosion(&v[..20]).unwrap();
        assert_eq!(out.len(), 12);
        for (a, b) in out[7..].iter().zip(&v[20..]) {
            assert!((a - b).abs() < 1e-12);
        }
        assert!((out[4] - (out[9] - out[8]) / 1000.).abs() < 1e-12);
    }
    for lake in [0., 2.] {
        // A dry receiving cell cannot re-export mass in the same step.
        let mut data = [
            9800., 1., 1000., 2., 1., 1., 0.1, 1., 0., 0., 1., 0., 0., 0., 0., 0., 1., 0., 5., 0.,
            0., 0., 0., 5., 0.,
        ];
        data[8] = lake;
        let first = erosion(&data).unwrap();
        assert_eq!(first[10], 0.);
        assert!((first[16] - 0.1).abs() < 1e-12);
        let mut exported = 0.;
        for _ in 0..100 {
            let out = erosion(&data).unwrap();
            exported += out[10];
            for i in 0..2 {
                data[15 + 5 * i..18 + 5 * i].copy_from_slice(&out[4 + 3 * i..7 + 3 * i]);
                data[18 + 5 * i..20 + 5 * i].copy_from_slice(&out[13 + 2 * i..15 + 2 * i]);
            }
            assert!((exported + out[13..].iter().sum::<f64>() - 10.).abs() < 1e-9);
        }
        if lake == 2. {
            assert_eq!(exported, 0.);
        }
    }
}

#[test]
fn valley_outlet_reach() {
    // Prescribe the same receiving head for both arms to exclude lake feedback.
    for factor in [1, 2, 4] {
        let w = 8 * factor;
        let count = w * 20 * factor;
        let dx = 0.5 / factor as f64;
        for rate in [60, 120] {
            let dt = 1. / rate as f64;
            let mut initial = vec![
                0.1, 0.001, 1500., 5., w as f64, dx, dt, 0.035, -0.25, 0., 0.002, 0.4, 1e-5, 2e-7,
                1e-7,
            ];
            for i in 0..count {
                let x = ((i % w) as f64 + 0.5) * dx;
                let z = ((i / w) as f64 + 0.5) * dx;
                initial.extend([
                    0.01 * (9.75 - z + (x - 2.).abs()),
                    0.,
                    0.,
                    15. * dx * dx,
                    0.,
                ]);
            }
            let mut baseline: Option<[f64; 3]> = None;
            for reach in [None, Some(0.5)] {
                let mut state = initial.clone();
                let mut water = 0.;
                let mut losses = 0.;
                let mut export = 0.;
                let offset = 4 + 3 * count;
                for tick in 0..30 * rate {
                    state[9] = if tick < 10 * rate { 2.5e-5 * dt } else { 0. };
                    let out = erosion_with_reach(&state, reach).unwrap();
                    water += out[0];
                    losses += out[1] + out[2];
                    export += out[offset];
                    for (i, c) in state[15..].as_chunks_mut::<5>().0.iter_mut().enumerate() {
                        c[..3].copy_from_slice(&out[4 + 3 * i..7 + 3 * i]);
                        c[3..].copy_from_slice(&out[offset + 3 + 2 * i..offset + 5 + 2 * i]);
                    }
                }
                let mut peak = 0_f64;
                let mut sediment = export;
                let mut strip = [0_f64; 8];
                for (i, c) in state[15..].as_chunks::<5>().0.iter().enumerate() {
                    let drop = initial[15 + 5 * i] - c[0];
                    peak = peak.max(drop);
                    if i >= count - w * factor {
                        strip[(i % w) / factor] += drop / (factor * factor) as f64;
                    } else {
                        assert_eq!(drop, 0.);
                    }
                    losses += c[1] + c[2];
                    sediment += c[3] + c[4];
                }
                assert!((losses + water - 0.01).abs() < 1e-10);
                assert!((sediment - 600.).abs() < 1e-8);
                eprintln!(
                    "{dx} {rate} {reach:?} outlet_ml={:.4} export_g={:.6} peak_um={:.6}",
                    water * 1e6,
                    export * 1e3,
                    peak * 1e6
                );
                assert!((strip.iter().sum::<f64>() * 0.25 * 1500. - export).abs() < 1e-10);
                eprintln!(
                    "strip peak um {:.6}",
                    strip.into_iter().fold(0_f64, f64::max) * 1e6
                );
                let metrics = [water, export, peak];
                if let Some(control) = baseline {
                    if factor == 1 {
                        assert_eq!(metrics, control);
                    } else {
                        for (fixed, original) in metrics.into_iter().zip(control) {
                            assert!(fixed > 0. && fixed < original);
                        }
                    }
                } else {
                    baseline = Some(metrics);
                }
            }
        }
    }
}

#[test]
fn wetness_reads_cells() {
    // 0.5 m cells, 2 mm skin: 0.25 l is 1 mm of film, 0.1 l half fills the pores.
    let input = [0.5, 0.002, 0.4, 0.1, 0.00025, 0.0001, 0.2, 0., 0.];
    let expected = [0.0005, 0.25, 0.001, 0.5, 0.101, 0., 0., 0.2];
    for (a, b) in wetness(&input).unwrap().iter().zip(expected) {
        assert!((a - b).abs() < 1e-15);
    }
    for (i, bad) in [(0, 0.), (2, 1.1), (4, -1e-9), (5, 0.0003), (3, f64::NAN)] {
        let mut row = input;
        row[i] = bad;
        assert_eq!(wetness(&row), None, "{i}");
    }
    assert_eq!(wetness(&input[..3]), None);
    assert_eq!(wetness(&input[..8]), None);
}
