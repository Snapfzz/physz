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
pub fn water(
    stored: i64,
    capacity: i64,
    rain: i64,
    cover_ppm: u32,
    demand: i64,
) -> Option<Water> {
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
    let [x,y,z] = air.momentum.map(|p| p as f64 / air.mass as f64);
    let dt = (window.end - window.start) as f64 / f64::from(region.hz().get());
    // Exact decay for dv/dt = -rho Cd A |v| v / (2m).
    let ratio = 0.5 * density_kg_m3 * drag_area_m2 * x.hypot(y).hypot(z) * dt / (air.mass as f64 * 1e-6);
    if !ratio.is_finite() { return None; }
    let fraction = ratio / (1.0 + ratio);
    Some(Exchange {
        window,
        converged: true,
        amount: Inventory {
            momentum: air.momentum.map(|p| (p as f64 * fraction).round() as i64),
            ..Inventory::default()
        },
    })
}
