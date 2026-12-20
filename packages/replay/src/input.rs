//! Decode the public wire format before constructing providers or live state.
use physz_thermal::preset::{Body, Link, ThermalPreset};
use serde_json::Value;
use std::num::NonZeroU32;

pub(crate) struct Input<'a> {
    pub hz: NonZeroU32,
    pub bodies: Vec<Body<'a>>,
    pub links: Vec<Link<'a>>,
    pub connected: bool,
}

fn invalid(path: &str) -> String {
    format!("InvalidValue at {path}")
}

fn fields(v: &Value, path: &str, allowed: &[&str]) -> Result<(), String> {
    let object = v.as_object().ok_or_else(|| invalid(path))?;
    for key in object.keys() {
        if !allowed.contains(&key.as_str()) {
            return Err(format!("UnknownField at {path}.{key}"));
        }
    }
    Ok(())
}

pub(crate) fn validate(root: &Value) -> Result<Input<'_>, String> {
    fields(root, "$", &["schemaVersion", "hz", "upAxis", "modules"])?;
    if root["schemaVersion"].as_f64() != Some(1.) {
        return Err("UnsupportedVersion at schemaVersion".into());
    }
    let hz = root["hz"]
        .as_f64()
        .filter(|v| v.fract() == 0. && (1.0..=u32::MAX as f64).contains(v))
        .ok_or_else(|| invalid("hz"))? as u32;
    let up_axis = root["upAxis"]
        .as_str()
        .filter(|s| matches!(*s, "Y" | "Z"))
        .ok_or_else(|| invalid("upAxis"))?;
    let modules = root["modules"]
        .as_array()
        .filter(|v| (1..=2).contains(&v.len()))
        .ok_or_else(|| invalid("modules"))?;
    let module = &modules[0];
    let path = "modules[0]";
    fields(module, path, &["type", "bodies", "links"])?;
    if module["type"] != "thermal" {
        return Err("UnsupportedModule at modules[0].type".into());
    }
    let mut bodies = Vec::new();
    for (i, b) in module["bodies"]
        .as_array()
        .ok_or_else(|| invalid("modules[0].bodies"))?
        .iter()
        .enumerate()
    {
        let p = format!("{path}.bodies[{i}]");
        fields(
            b,
            &p,
            &["id", "temperatureC", "temperatureK", "heatCapacityJPerK"],
        )?;
        let temperature_k = if let Some(c) = b.get("temperatureC") {
            if b.get("temperatureK").is_some() {
                return Err(format!("ConflictingUnits at {p}.temperatureC"));
            }
            c.as_f64()
                .filter(|v| *v >= -273.15)
                .ok_or_else(|| invalid(&format!("{p}.temperatureC")))?
                + 273.15
        } else {
            b["temperatureK"].as_f64().unwrap_or(f64::NAN)
        };
        bodies.push(Body {
            id: b["id"].as_str().unwrap_or(""),
            temperature_k,
            heat_capacity_j_per_k: b["heatCapacityJPerK"].as_f64().unwrap_or(f64::NAN),
        });
    }
    let mut links = Vec::new();
    for (i, l) in module["links"]
        .as_array()
        .ok_or_else(|| invalid("modules[0].links"))?
        .iter()
        .enumerate()
    {
        fields(
            l,
            &format!("{path}.links[{i}]"),
            &["id", "from", "to", "conductanceWPerK"],
        )?;
        links.push(Link {
            id: l["id"].as_str().unwrap_or(""),
            from: l["from"].as_str().unwrap_or(""),
            to: l["to"].as_str().unwrap_or(""),
            conductance_w_per_k: l["conductanceWPerK"].as_f64().unwrap_or(f64::NAN),
        });
    }
    let hz = ThermalPreset {
        schema_version: 1,
        hz,
        up_axis,
        bodies: &bodies,
        links: &links,
    }
    .validate()
    .map_err(|e| format!("{:?} at {path}.{}", e.kind, e.path))?;
    let connected = if let Some(c) = modules.get(1) {
        if !c.is_object() {
            return Err(invalid("modules[1]"));
        }
        if c["type"] != "contacts" {
            return Err("UnsupportedModule at modules[1].type".into());
        }
        fields(c, "modules[1]", &["type", "connected"])?;
        c["connected"]
            .as_bool()
            .ok_or_else(|| invalid("modules[1].connected"))?
    } else {
        true
    };
    Ok(Input {
        hz,
        bodies,
        links,
        connected,
    })
}
