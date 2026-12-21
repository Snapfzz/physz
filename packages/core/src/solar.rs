//! Interval energy on one opaque terrain facet. Directions use local east, north, up.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Coverage {
    pub source: u64,
    pub revision: u64,
    pub latitude_deg: f64,
    pub longitude_deg: f64,
    pub start_unix_s: i64,
    pub end_unix_s: i64,
}

#[derive(Clone, Copy)]
pub struct Radiation {
    pub coverage: Coverage,
    pub toward_sun: [f64; 3],
    pub direct_normal_w_m2: f64,
    pub diffuse_horizontal_w_m2: f64,
}

#[derive(Clone, Copy)]
pub struct Facet {
    pub normal: [f64; 3],
    pub area_m2: f64,
    pub albedo: f64,
    pub beam_visibility: f64,
    /// Fraction of the tilted sky contribution remaining after local obstruction.
    pub sky_visibility: f64,
    /// Non-reflected losses supplied by the thermal model.
    pub outgoing_w_m2: f64,
}

#[derive(Debug, PartialEq)]
pub struct Energy {
    pub direct_j: f64,
    pub diffuse_j: f64,
    pub incident_j: f64,
    pub reflected_j: f64,
    pub outgoing_j: f64,
    pub stored_delta_j: f64,
}

fn unit([x, y, z]: [f64; 3]) -> bool {
    (x * x + y * y + z * z - 1.0).abs() <= 1e-12
}

/// Require an exact interval sample. Split at changes in geometry or illumination.
pub fn budget(request: Coverage, source: Radiation, facet: Facet) -> Option<Energy> {
    let seconds = request.end_unix_s.checked_sub(request.start_unix_s)?;
    let [x, y, z] = facet.normal;
    let [e, n, u] = source.toward_sun;
    if request != source.coverage
        || request.source == 0
        || request.revision == 0
        || seconds <= 0
        || !(-90.0..=90.0).contains(&request.latitude_deg)
        || !(-180.0..=180.0).contains(&request.longitude_deg)
        || !unit(facet.normal)
        || !unit(source.toward_sun)
        || z < 0.0
        || facet.area_m2 <= 0.0
        || [facet.albedo, facet.beam_visibility, facet.sky_visibility]
            .iter()
            .any(|v| !(0.0..=1.0).contains(v))
        || [
            source.direct_normal_w_m2,
            source.diffuse_horizontal_w_m2,
            facet.outgoing_w_m2,
        ]
        .iter()
        .any(|v| !v.is_finite() || *v < 0.0)
    {
        return None;
    }
    let scale = facet.area_m2 * seconds as f64;
    let cosine = if u > 0.0 {
        (x * e + y * n + z * u).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let direct_j = source.direct_normal_w_m2 * cosine * facet.beam_visibility * scale;
    let diffuse_j =
        source.diffuse_horizontal_w_m2 * ((1.0 + z) * 0.5) * facet.sky_visibility * scale;
    let incident_j = direct_j + diffuse_j;
    let reflected_j = incident_j * facet.albedo;
    let outgoing_j = facet.outgoing_w_m2 * scale;
    let stored_delta_j = incident_j - reflected_j - outgoing_j;
    stored_delta_j.is_finite().then_some(Energy {
        direct_j,
        diffuse_j,
        incident_j,
        reflected_j,
        outgoing_j,
        stored_delta_j,
    })
}
