//! Simulation time and module resolution, independent of rendering.
use std::num::NonZeroU32;

pub fn tick_seconds(hz: NonZeroU32) -> f64 {
    1.0 / f64::from(hz.get())
}

pub mod arrivals;
pub mod bag;
pub mod canopy;
pub mod channel;
pub mod clock;
pub mod fabric;
pub mod field;
pub mod flight;
pub mod hydrostatic;
pub mod ledger;
pub mod mass;
pub mod mechanics;
pub mod modules;
pub mod observation;
pub mod pipeline;
pub mod projectile;
pub mod region;
pub mod registry;
pub mod slope;
pub mod solar;
pub mod spatial;
pub mod storage;
pub mod timeline;
pub mod waves;

/// Exact World v2 profile revision to signed Y acceleration in SI units.
pub fn profile_gravity(profile: &[u8]) -> Option<f64> {
    match profile {
        b"earth-vacuum@1" => Some(-9.81),
        b"zero-gravity@1" => Some(0.),
        _ => None,
    }
}
