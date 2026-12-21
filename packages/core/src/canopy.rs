//! Fixed canopy, isothermal water storage and finite air parcel drag.
use crate::ledger::Inventory;
use crate::region::{Exchange, Region, Window};

/// All masses in milligrams. Interception includes overflow before drainage.
#[derive(Debug, PartialEq, Eq)]
pub struct Water {
    pub intercepted: i64,
    pub throughfall: i64,
    pub drainage: i64,
    pub evaporation: i64,
    pub retained: i64,
}

/// Partition one interval. Evaporation demand must be supplied by the host.
pub fn water(stored: i64, capacity: i64, rain: i64, cover_ppm: u32, demand: i64) -> Option<Water> {
    if stored < 0 || stored > capacity || rain < 0 || demand < 0 || cover_ppm > 1_000_000 {
        return None;
    }
    let intercepted = ((i128::from(rain) * i128::from(cover_ppm) + 500_000) / 1_000_000) as i64;
    let captured = intercepted.min(capacity - stored);
    let wet = stored + captured;
    let evaporation = demand.min(wet);
    Some(Water {
        intercepted,
        throughfall: rain - intercepted,
        drainage: intercepted - captured,
        evaporation,
        retained: wet - evaporation,
    })
}

/// One air-to-anchor window starting at the committed boundary. Use one
/// aggregate drag area (Cd times frontal area) per air parcel. The anchor
/// receives impulse only. Dissipation is outside this momentum model.
pub fn wind(
    region: &Region,
    window: Window,
    density_kg_m3: f64,
    drag_area_m2: f64,
) -> Option<Exchange> {
    moving_wind(region, window, density_kg_m3, drag_area_m2, &[])
}

/// Hold the drag-weighted crown speed fixed over this window.
/// Each row contains a relative drag weight and X/Z speed in m/s.
pub fn moving_wind(
    region: &Region,
    window: Window,
    density_kg_m3: f64,
    drag_area_m2: f64,
    crowns: &[f64],
) -> Option<Exchange> {
    let ledger = region.ledger();
    if window.start != ledger.tick()
        || window.end <= window.start
        || !density_kg_m3.is_finite()
        || density_kg_m3 <= 0.0
        || !drag_area_m2.is_finite()
        || drag_area_m2 < 0.0
    {
        return None;
    }
    let air = ledger.read(window.provider.from)?.inventory;
    if air.mass <= 0 || air.momentum.iter().any(|p| p.unsigned_abs() > 1 << 53) {
        return None;
    }
    let (rows, tail) = crowns.as_chunks::<3>();
    if !tail.is_empty() {
        return None;
    }
    let mut weight = 0.0;
    let mut drift = [0.0; 3];
    for &[w, vx, vz] in rows {
        if w < 0.0 || !w.is_finite() || !vx.is_finite() || !vz.is_finite() {
            return None;
        }
        weight += w;
        drift[0] += w * vx;
        drift[2] += w * vz;
    }
    if !weight.is_finite() || (!rows.is_empty() && weight == 0.0 && drag_area_m2 > 0.0) {
        return None;
    }
    let mut relative = air.momentum.map(|p| p as f64);
    if weight > 0.0 {
        for (p, v) in relative.iter_mut().zip(drift) {
            *p -= v / weight * air.mass as f64;
            if !p.is_finite() || p.abs() > 9007199254740992.0 {
                return None;
            }
        }
    }
    let [x, y, z] = relative.map(|p| p / air.mass as f64);
    let dt = (window.end - window.start) as f64 / f64::from(region.hz().get());
    // Exact decay for dv/dt = -rho Cd A |v| v / (2m).
    let ratio =
        0.5 * density_kg_m3 * drag_area_m2 * x.hypot(y).hypot(z) * dt / (air.mass as f64 * 1e-6);
    if !ratio.is_finite() {
        return None;
    }
    let fraction = ratio / (1.0 + ratio);
    Some(Exchange {
        window,
        converged: true,
        amount: Inventory {
            momentum: relative.map(|p| (p * fraction).round() as i64),
            ..Inventory::default()
        },
    })
}

/// Disjoint shares of one stand snapshot. Sorted rows are tree ID, relative
/// storage capacity and effective drag area. Output is ID, water and XYZ impulse.
pub fn refine(trees: &[i64], totals: &[i64]) -> Option<Vec<i64>> {
    let (rows, tail) = trees.as_chunks::<3>();
    let &[water, x, y, z] = totals else {
        return None;
    };
    if water < 0 || !tail.is_empty() || rows.is_empty() {
        return None;
    }
    let mut sums = [0_i64; 2];
    let mut last = 0;
    for &[id, capacity, drag] in rows {
        if id <= last || capacity < 0 || drag < 0 {
            return None;
        }
        last = id;
        sums[0] = sums[0].checked_add(capacity)?;
        sums[1] = sums[1].checked_add(drag)?;
    }
    if (sums[0] == 0 && water != 0) || (sums[1] == 0 && [x, y, z] != [0; 3]) {
        return None;
    }
    let mut output = Vec::with_capacity(rows.len().checked_mul(5)?);
    let mut prefix = [0_i64; 2];
    let mut previous = [0_i64; 4];
    for &[id, capacity, drag] in rows {
        prefix[0] += capacity;
        prefix[1] += drag;
        output.push(id);
        // Differences of cumulative allocations preserve even signed rounding remainders.
        for (i, total) in [water, x, y, z].into_iter().enumerate() {
            let k = usize::from(i != 0);
            let cumulative =
                (i128::from(total) * i128::from(prefix[k]) / i128::from(sums[k].max(1))) as i64;
            output.push(cumulative - previous[i]);
            previous[i] = cumulative;
        }
    }
    Some(output)
}

/// Uniform vertical cantilever, horizontal mean point force at the crown.
/// Return base moment, rupture moment, elastic X/Z displacement and overload flag.
/// At overload, displacement is evaluated at the threshold.
pub fn stem(material: &[f64], impulse: &[i64], hz: std::num::NonZeroU32) -> Option<[f64; 5]> {
    let &[height, diameter, young, strength] = material else {
        return None;
    };
    let &[x, _, z] = impulse else { return None };
    if material.iter().any(|v| !v.is_finite() || *v <= 0.0) || height <= diameter {
        return None;
    }
    let scale = f64::from(hz.get()) * 1e-6;
    let fx = x as f64 * scale;
    let fz = z as f64 * scale;
    let moment = fx.hypot(fz) * height;
    let section = std::f64::consts::PI * diameter.powi(3) / 32.0;
    let limit = section * strength;
    let stiffness = 3.0 * young * (section * diameter / 2.0) / height.powi(3);
    if !moment.is_finite()
        || !limit.is_finite()
        || limit <= 0.0
        || !stiffness.is_finite()
        || stiffness <= 0.0
    {
        return None;
    }
    let overloaded = moment >= limit;
    let compliance = if overloaded { limit / moment } else { 1.0 } / stiffness;
    let dx = fx * compliance;
    let dz = fz * compliance;
    // Reject large deflections outside this linear model.
    if !dx.hypot(dz).is_finite() || dx.hypot(dz) > 0.1 * height {
        return None;
    }
    Some([moment, limit, dx, dz, f64::from(overloaded)])
}

/// Exact first-mode displacement and velocity for a held elastic equilibrium.
/// State order is X, Z, dX/dt, dZ/dt. Damping is a fraction of critical.
pub fn sway(
    state: &[f64],
    equilibrium: &[f64],
    height: f64,
    frequency: f64,
    damping: f64,
    hz: std::num::NonZeroU32,
) -> Option<[f64; 4]> {
    let &[x, z, vx, vz] = state else { return None };
    let &[tx, tz] = equilibrium else { return None };
    let rate = f64::from(hz.get());
    if !(0.0..=1.0).contains(&damping)
        || !(frequency > 0.0 && frequency < rate * 0.5)
        || !height.is_finite()
        || height <= 0.0
        || x.hypot(z) > 0.1 * height
        || tx.hypot(tz) > 0.1 * height
    {
        return None;
    }
    let omega = std::f64::consts::TAU * frequency;
    let decay = damping * omega;
    let wd = omega * ((1.0 - damping) * (1.0 + damping)).sqrt();
    let angle = wd / rate;
    let envelope = (-decay / rate).exp();
    let c = envelope * angle.cos();
    let s = envelope
        * if wd == 0.0 {
            1.0 / rate
        } else {
            angle.sin() / wd
        };
    let axis = |p: f64, v: f64, target: f64| {
        let offset = p - target;
        (
            p + offset * (c + decay * s - 1.0) + v * s,
            v * (c - decay * s) - offset * omega * omega * s,
        )
    };
    let (x, vx) = axis(x, vx, tx);
    let (z, vz) = axis(z, vz, tz);
    let next = [x, z, vx, vz];
    (next.iter().all(|v| v.is_finite()) && x.hypot(z) <= 0.1 * height).then_some(next)
}
