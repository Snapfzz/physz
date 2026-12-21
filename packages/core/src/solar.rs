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

/// Finite, open-boundary terrain. Rows run north and columns east.
/// Each square cell is an opaque flat-topped column.
pub struct Terrain<'a> {
    width: usize,
    spacing_m: f64,
    heights_m: &'a [f64],
}

impl<'a> Terrain<'a> {
    pub fn new(width: usize, spacing_m: f64, heights_m: &'a [f64]) -> Option<Self> {
        if width == 0
            || heights_m.is_empty()
            || !heights_m.len().is_multiple_of(width)
            || !spacing_m.is_finite()
            || spacing_m <= 0.0
            || heights_m.iter().any(|h| !h.is_finite())
        {
            return None;
        }
        Some(Self {
            width,
            spacing_m,
            heights_m,
        })
    }

    /// Trace a point sun from the cell center. Ignore corner-only touches.
    pub fn budget(
        &self,
        cell: [usize; 2],
        request: Coverage,
        source: Radiation,
        mut facet: Facet,
    ) -> Option<Energy> {
        let clear = budget(request, source, facet)?;
        if clear.direct_j == 0.0 {
            return (cell[0] < self.width && cell[1] < self.heights_m.len() / self.width)
                .then_some(clear);
        }
        let [east, north, up] = source.toward_sun;
        let blocked = self.trace(cell, east, north, |top, distance| {
            let ray = distance * up;
            ray.is_finite().then(|| top.next_up() >= ray)
        })?;
        if blocked {
            facet.beam_visibility = 0.0;
            return budget(request, source, facet);
        }
        Some(clear)
    }

    /// Relative isotropic sky transmission for Facet::sky_visibility.
    /// Cache per cell, normal and terrain revision. Eight sectors per octant minimum.
    pub fn sky_visibility(&self, cell: [usize; 2], normal: [f64; 3], sectors: u16) -> Option<f64> {
        use std::f64::consts::{FRAC_PI_2, TAU};
        let [x, y, z] = normal;
        if !unit(normal) || z < 0.0 || sectors < 64 || !sectors.is_multiple_of(8) {
            return None;
        }
        let mut open = 0.0;
        let mut visible = 0.0;
        for i in 0..sectors {
            let angle = TAU * (f64::from(i) + 0.5) / f64::from(sectors);
            let (north, east) = angle.sin_cos();
            let mut horizon = 0.0_f64;
            self.trace(cell, east, north, |top, distance| {
                horizon = horizon.max(top.atan2(distance));
                Some(false)
            })?;
            let horizontal = x * east + y * north;
            let limit = (-horizontal).atan2(z).max(0.0);
            // Integrate positive projected solid angle from elevation h to zenith.
            let weight = |h: f64| {
                let (sin, cos) = h.sin_cos();
                (horizontal * (FRAC_PI_2 - h - sin * cos) + z * cos * cos).max(0.0)
            };
            open += weight(limit);
            visible += weight(limit.max(horizon));
        }
        Some((visible / open).clamp(0.0, 1.0))
    }

    fn trace(
        &self,
        cell: [usize; 2],
        east: f64,
        north: f64,
        mut stop: impl FnMut(f64, f64) -> Option<bool>,
    ) -> Option<bool> {
        let [mut x, mut y] = cell;
        let rows = self.heights_m.len() / self.width;
        if x >= self.width || y >= rows {
            return None;
        }
        let origin = self.heights_m[y * self.width + x];
        let mut dx = 0.5;
        let mut dy = 0.5;
        loop {
            let a = dx * north.abs();
            let b = dy * east.abs();
            if a <= b {
                x = x.wrapping_add_signed(if east < 0.0 { -1 } else { 1 });
            }
            if b <= a {
                y = y.wrapping_add_signed(if north < 0.0 { -1 } else { 1 });
            }
            if x >= self.width || y >= rows || (east == 0.0 && north == 0.0) {
                return Some(false);
            }
            let (distance, component) = if a <= b {
                (dx, east.abs())
            } else {
                (dy, north.abs())
            };
            let rise = self.heights_m[y * self.width + x] - origin;
            let top = rise * component;
            let run = distance * self.spacing_m;
            if !top.is_finite() || !run.is_finite() || run <= 0.0 || component == 0.0 {
                return None;
            }
            if stop(top, run)? {
                return Some(true);
            }
            if a <= b {
                dx += 1.0;
            }
            if b <= a {
                dy += 1.0;
            }
        }
    }
}

impl Energy {
    /// Uniform forcing over a whole-second interval at fixed tick frequency.
    pub fn per_tick(&self, seconds: u64, hz: std::num::NonZeroU32) -> Option<[f64; 6]> {
        let ticks = seconds.checked_mul(u64::from(hz.get()))?;
        (ticks != 0).then(|| {
            [
                self.direct_j,
                self.diffuse_j,
                self.incident_j,
                self.reflected_j,
                self.outgoing_j,
                self.stored_delta_j,
            ]
            .map(|v| v / ticks as f64)
        })
    }
}

impl Coverage {
    /// USNO approximate geometric sun at interval midpoint, east-positive longitude.
    pub fn sun_enu(&self) -> Option<[f64; 3]> {
        if self.start_unix_s < 0
            || self.end_unix_s > 4102444800
            || !(1..=60).contains(&self.end_unix_s.checked_sub(self.start_unix_s)?)
            || !(-90.0..=90.0).contains(&self.latitude_deg)
            || !(-180.0..=180.0).contains(&self.longitude_deg)
        {
            return None;
        }
        let seconds = (self.start_unix_s + self.end_unix_s) as f64 * 0.5;
        let days = (seconds - 946728000.0) / 86400.0;
        let anomaly = (357.529 + 0.98560028 * days).to_radians();
        let mean = 280.459 + 0.98564736 * days;
        let lambda = (mean + 1.915 * anomaly.sin() + 0.020 * (2.0 * anomaly).sin()).to_radians();
        let tilt = (23.439 - 0.00000036 * days).to_radians();
        let ra = (tilt.cos() * lambda.sin()).atan2(lambda.cos());
        let dec = (tilt.sin() * lambda.sin()).asin();
        let hour = (seconds.rem_euclid(86400.0) / 240.0 - 180.0 + self.longitude_deg + mean)
            .to_radians()
            - ra;
        let (sin_lat, cos_lat) = self.latitude_deg.to_radians().sin_cos();
        let meridian = dec.cos() * hour.cos();
        Some([
            -dec.cos() * hour.sin(),
            cos_lat * dec.sin() - sin_lat * meridian,
            sin_lat * dec.sin() + cos_lat * meridian,
        ])
    }
}

/// Packed solar-tick-v1 input shared by native and WASM hosts.
pub fn tick(
    input: &[f64],
    heights: &[f64],
    hz: u32,
    automatic: bool,
) -> Result<[f64; 6], &'static str> {
    let &[
        id,
        revision,
        lat,
        lon,
        start,
        end,
        east,
        north,
        up,
        direct,
        diffuse,
        x,
        y,
        z,
        area,
        albedo,
        loss,
        width,
        spacing,
        col,
        row,
        sectors,
    ] = input
    else {
        return Err("Invalid solar layout");
    };
    if [id, revision, start, end, width, col, row, sectors]
        .iter()
        .any(|v| v.fract() != 0.0 || v.abs() > 9007199254740991.0)
        || id <= 0.0
        || revision <= 0.0
        || col < 0.0
        || row < 0.0
        || width > u32::MAX as f64
        || row > u32::MAX as f64
        || col > u32::MAX as f64
        || sectors > 65535.0
    {
        return Err("Invalid solar index");
    }
    let coverage = Coverage {
        source: id as u64,
        revision: revision as u64,
        latitude_deg: lat,
        longitude_deg: lon,
        start_unix_s: start as i64,
        end_unix_s: end as i64,
    };
    let source = Radiation {
        coverage,
        toward_sun: if automatic {
            coverage
                .sun_enu()
                .ok_or("Invalid solar ephemeris interval")?
        } else {
            [east, north, up]
        },
        direct_normal_w_m2: direct,
        diffuse_horizontal_w_m2: diffuse,
    };
    let terrain = Terrain::new(width as usize, spacing, heights).ok_or("Invalid solar terrain")?;
    let cell = [col as usize, row as usize];
    let normal = [x, y, z];
    let facet = Facet {
        normal,
        area_m2: area,
        albedo,
        beam_visibility: 1.0,
        sky_visibility: terrain
            .sky_visibility(cell, normal, sectors as u16)
            .ok_or("Invalid solar horizon")?,
        outgoing_w_m2: loss,
    };
    let energy = terrain
        .budget(cell, coverage, source, facet)
        .ok_or("Invalid solar budget")?;
    energy
        .per_tick(
            (end as i64 - start as i64) as u64,
            std::num::NonZeroU32::new(hz).ok_or("Invalid frequency")?,
        )
        .ok_or("Invalid solar duration")
}
