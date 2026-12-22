//! Typed input for a world with one isolated-pair thermal module.
use std::collections::HashSet;
use std::num::NonZeroU32;

#[derive(Clone, Copy)]
pub struct Body<'a> {
    pub id: &'a str,
    pub temperature_k: f64,
    pub heat_capacity_j_per_k: f64,
}

#[derive(Clone, Copy)]
pub struct Link<'a> {
    pub id: &'a str,
    pub from: &'a str,
    pub to: &'a str,
    pub conductance_w_per_k: f64,
}

pub struct ThermalPreset<'a> {
    pub schema_version: u32,
    pub hz: u32,
    pub up_axis: &'a str,
    pub bodies: &'a [Body<'a>],
    pub links: &'a [Link<'a>],
}

#[derive(Debug, PartialEq, Eq)]
pub enum ErrorKind {
    UnsupportedVersion,
    InvalidValue,
    DuplicateId,
    UnknownBody,
    SharedEndpoint,
}

#[derive(Debug, PartialEq, Eq)]
pub struct PresetError {
    pub kind: ErrorKind,
    pub path: String,
}

impl ThermalPreset<'_> {
    /// Validate without creating simulation state. Paths use SDK field names.
    pub fn validate(&self) -> Result<NonZeroU32, PresetError> {
        use ErrorKind::*;
        let error = |kind, path| PresetError { kind, path };
        if self.schema_version != 1 {
            return Err(error(UnsupportedVersion, "schemaVersion".into()));
        }
        let hz = NonZeroU32::new(self.hz).ok_or_else(|| error(InvalidValue, "hz".into()))?;
        if !matches!(self.up_axis, "Y" | "Z") {
            return Err(error(InvalidValue, "upAxis".into()));
        }
        // Match the wire decoder's Unicode whitespace and byte order mark rule.
        let blank = |id: &str| id.chars().all(|c| c.is_whitespace() || c == '\u{feff}');
        let mut bodies = HashSet::new();
        for (i, b) in self.bodies.iter().enumerate() {
            let field = |kind, name: &str| error(kind, format!("bodies[{i}].{name}"));
            if blank(b.id) {
                return Err(field(InvalidValue, "id"));
            }
            if !bodies.insert(b.id) {
                return Err(field(DuplicateId, "id"));
            }
            if !b.temperature_k.is_finite() || b.temperature_k < 0.0 {
                return Err(field(InvalidValue, "temperatureK"));
            }
            if !b.heat_capacity_j_per_k.is_finite() || b.heat_capacity_j_per_k <= 0.0 {
                return Err(field(InvalidValue, "heatCapacityJPerK"));
            }
        }
        let mut links = HashSet::new();
        let mut used = HashSet::new();
        for (i, link) in self.links.iter().enumerate() {
            let field = |kind, name: &str| error(kind, format!("links[{i}].{name}"));
            if blank(link.id) {
                return Err(field(InvalidValue, "id"));
            }
            if bodies.contains(link.id) || !links.insert(link.id) {
                return Err(field(DuplicateId, "id"));
            }
            for (name, id) in [("from", link.from), ("to", link.to)] {
                if !bodies.contains(id) {
                    return Err(field(UnknownBody, name));
                }
                if !used.insert(id) {
                    return Err(field(SharedEndpoint, name));
                }
            }
            if !link.conductance_w_per_k.is_finite() || link.conductance_w_per_k < 0.0 {
                return Err(field(InvalidValue, "conductanceWPerK"));
            }
        }
        Ok(hz)
    }
}
