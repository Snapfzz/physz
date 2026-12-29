//! Simulation time and module resolution, independent of rendering.
use std::num::NonZeroU32;

pub fn tick_seconds(hz: NonZeroU32) -> f64 {
    1.0 / f64::from(hz.get())
}

pub mod air;
pub mod arrivals;
pub mod assess;
pub mod bag;
pub mod banks;
pub mod blaze;
pub mod bounce;
pub mod canopy;
pub mod channel;
pub mod clock;
pub mod environment;
pub mod fabric;
pub mod field;
pub mod flight;
pub mod froth;
pub mod ground;
pub mod gusts;
pub mod hydrostatic;
pub mod jet;
pub mod laws;
pub mod leaf;
pub mod ledger;
pub mod light;
pub mod look;
pub mod mass;
pub mod mechanics;
pub mod modules;
pub mod observation;
pub mod pipeline;
pub mod plume;
pub mod projectile;
pub mod region;
pub mod registry;
pub mod sight;
pub mod slope;
pub mod solar;
pub mod spatial;
pub mod splash;
pub mod stones;
pub mod storage;
pub mod surface;
pub mod timeline;
pub mod trees;
pub mod waves;
pub mod weather;
pub mod wood;

/// Exact World v2 profile revision to signed Y acceleration in SI units.
pub fn profile_gravity(profile: &[u8]) -> Option<f64> {
    match profile {
        b"earth-vacuum@1" => Some(-9.81),
        b"zero-gravity@1" => Some(0.),
        _ => None,
    }
}

/// Exact profile revision to illustrative coefficients, not measured materials.
/// Sand: restitution, friction, rolling, stopping (m/s²). Padding: spring (1/s²),
/// damping (1/s). Shot: mass (kg), radius and release height of its bottom (m).
/// Campfire: share of the heat that reaches a pot, radiated share, smoke per
/// joule into the pot (kg/J) and its extinction (m²/kg). Three-stone fires in
/// Jetter et al. (2012) passed 14 to 15% and gave 700 to 1400 mg per MJ.
/// Pine and oak: least flux that ignites them (W/m²) and ignition slope
/// (s^-0.547 per kW/m²), measured by Tran and White (1992), table 3.
pub fn material(profile: &[u8]) -> Option<&'static [f64]> {
    Some(match profile {
        b"loose@1" => &[0.09, 0.84, 1.15, 1400.],
        b"packed@1" => &[0.28, 0.58, 0.56, 3900.],
        b"leather@1" => &[900., 46.],
        b"shot-put@1" => &[7.26, 0.06, 1.9],
        b"campfire@1" => &[0.145, 0.2, 1e-9, 8700.],
        b"southern-pine@1" => &[10_680., 0.00735],
        b"red-oak@1" => &[10_530., 0.00516],
        _ => return None,
    })
}
