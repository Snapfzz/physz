//! Simulation time and module resolution, independent of rendering.
use std::num::NonZeroU32;

pub fn tick_seconds(hz: NonZeroU32) -> f64 {
    1.0 / f64::from(hz.get())
}

pub mod bag;
pub mod canopy;
pub mod clock;
pub mod flight;
pub mod hydrostatic;
pub mod ledger;
pub mod mass;
pub mod mechanics;
pub mod modules;
pub mod projectile;
pub mod region;
pub mod registry;
pub mod slope;
pub mod solar;
pub mod spatial;
pub mod timeline;
