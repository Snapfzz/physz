//! `forest@0.1`: ground, soil, stones, rain and a river. A host opens a description, acts
//! on it, lets time pass and reads it. It never learns the order of the laws.
mod land;

use land::Shape;
use physz_core::ground::{self, Soil};
use physz_core::stones::{self, Around, Stone};
use physz_core::surface::{Ground, Surface, Water, cbrt};
use serde_json::{Value, json};
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

const NAME: &str = "forest@0.1";
/// One tick moves surface water by a tenth of a second.
pub const TICK_S: f64 = 0.1;
/// Soil takes its turn once a minute, row by row, so no tick does it all.
const TURN: u64 = 600;
const TURN_S: f64 = 60.;
/// Highest rates that an act or a record may set, mm/h and m³/s.
const MOST_RAIN: f64 = 500.;
const MOST_INFLOW: f64 = 1000.;
/// Rows of numbers that make up the state.
const ROWS: usize = 7;

/// Rate from a second on. The last one holds.
type Record = Vec<[f64; 2]>;

struct Plan {
    /// Digest of the description, so that a state finds the forest it belongs to.
    print: u64,
    columns: usize,
    rows: usize,
    cell_m: f64,
    gravity: f64,
    shape: Shape,
    soil: Soil,
    river: f64,
    floor: f64,
    rain: Record,
    inflow: Record,
    /// Catchment above the first row: m³/s of runoff per mm/h, and its lag, s.
    upstream: [f64; 2],
}

fn number(v: &Value, key: &str, low: f64, high: f64) -> Result<f64, String> {
    v[key]
        .as_f64()
        .filter(|x| (low..=high).contains(x))
        .ok_or_else(|| format!("InvalidValue at {key}: expected {low} to {high}"))
}
fn fields(v: &Value, path: &str, known: &[&str]) -> Result<(), String> {
    let object = v
        .as_object()
        .ok_or_else(|| format!("InvalidValue at {path}"))?;
    match object.keys().find(|k| !known.contains(&k.as_str())) {
        Some(key) => Err(format!("UnknownField at {path}.{key}")),
        None => Ok(()),
    }
}
fn pair(v: &Value, key: &str, low: f64, high: f64) -> Result<[f64; 2], String> {
    let list = v[key].as_array().filter(|a| a.len() == 2);
    let at = |i: usize| {
        list.and_then(|a| a[i].as_f64())
            .filter(|x| (low..=high).contains(x))
            .ok_or_else(|| format!("InvalidValue at {key}[{i}]: expected {low} to {high}"))
    };
    Ok([at(0)?, at(1)?])
}
fn record(v: &Value, key: &str, high: f64) -> Result<Record, String> {
    let wrong = || format!("InvalidValue at {key}: expected rising [second, rate] rows from 0");
    let rows = v[key].as_array().ok_or_else(wrong)?;
    let list: Record = rows
        .iter()
        .map(|row| {
            let a = row.as_array().filter(|a| a.len() == 2)?;
            let (s, rate) = (a[0].as_f64()?, a[1].as_f64()?);
            (s >= 0. && (0. ..=high).contains(&rate)).then_some([s, rate])
        })
        .collect::<Option<_>>()
        .ok_or_else(wrong)?;
    if list.first().is_none_or(|r| r[0] != 0.) || list.windows(2).any(|w| w[1][0] <= w[0][0]) {
        return Err(wrong());
    }
    Ok(list)
}

impl Plan {
    fn read(text: &str) -> Result<Self, String> {
        if text.len() > 1 << 20 {
            return Err("LimitExceeded at $".into());
        }
        let v: Value = serde_json::from_str(text).map_err(|e| format!("InvalidJson: {e}"))?;
        fields(
            &v,
            "$",
            &[
                "universe",
                "cells",
                "cellM",
                "gravityMps2",
                "land",
                "soil",
                "roughness",
                "rainMmPerH",
                "inflowM3ps",
                "upstream",
            ],
        )?;
        if v["universe"] != NAME {
            return Err(format!("UnsupportedVersion at universe: expected {NAME}"));
        }
        let [columns, rows] = pair(&v, "cells", 16., 600.)?;
        if columns.fract() != 0. || rows.fract() != 0. {
            return Err("InvalidValue at cells: expected whole numbers".into());
        }
        let cell_m = number(&v, "cellM", 0.25, 16.)?;
        let land = &v["land"];
        fields(
            land,
            "land",
            &[
                "seed",
                "fall",
                "riverWidthM",
                "riverDepthM",
                "floodplainM",
                "reliefM",
                "soilM",
                "boulders",
                "stones",
            ],
        )?;
        let earth = &v["soil"];
        fields(
            earth,
            "soil",
            &[
                "porosity",
                "fieldCapacity",
                "suctionM",
                "downMps",
                "sidewaysMps",
                "exponent",
                "topsoilM",
            ],
        )?;
        let soil = Soil {
            porosity: number(earth, "porosity", 0.05, 0.95)?,
            field: number(earth, "fieldCapacity", 0.01, 0.9)?,
            suction_m: number(earth, "suctionM", 0., 10.)?,
            down_mps: number(earth, "downMps", 0., 0.01)?,
            sideways_mps: number(earth, "sidewaysMps", 0., 0.01)?,
            exponent: number(earth, "exponent", 1., 64.)? as u32,
            top_m: number(earth, "topsoilM", 0.05, 1.)?,
        };
        if !soil.valid() {
            return Err("InvalidValue at soil: field capacity must be below porosity".into());
        }
        let rough = &v["roughness"];
        fields(rough, "roughness", &["river", "floor"])?;
        let above = &v["upstream"];
        fields(above, "upstream", &["areaKm2", "runoffShare", "lagS"])?;
        let shape = Shape {
            seed: number(land, "seed", 0., f64::from(u32::MAX))? as u32,
            fall: number(land, "fall", 1e-4, 0.1)?,
            width_m: number(land, "riverWidthM", 1., 60.)?,
            depth_m: number(land, "riverDepthM", 0.1, 6.)?,
            plain_m: number(land, "floodplainM", 0., 500.)?,
            relief_m: number(land, "reliefM", 0., 200.)?,
            // Ground under the topsoil has to exist everywhere.
            soil_m: pair(land, "soilM", 1.5 * soil.top_m + 0.1, 20.)?,
            boulders: number(land, "boulders", 0., 1000.)? as usize,
            stones: number(land, "stones", 0., 4000.)? as usize,
            size_m: [columns * cell_m, rows * cell_m],
        };
        let digest = |h: u64, b: u8| (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3);
        Ok(Self {
            print: v.to_string().bytes().fold(0xcbf2_9ce4_8422_2325, digest),
            columns: columns as usize,
            rows: rows as usize,
            cell_m,
            gravity: number(&v, "gravityMps2", 0.1, 100.)?,
            shape,
            soil,
            river: number(rough, "river", 0.005, 1.)?,
            floor: number(rough, "floor", 0.005, 1.)?,
            rain: record(&v, "rainMmPerH", MOST_RAIN)?,
            inflow: record(&v, "inflowM3ps", MOST_INFLOW)?,
            upstream: [
                // One mm/h on one km² is 1/3.6 m³/s.
                number(above, "areaKm2", 0., 100.)? * number(above, "runoffShare", 0., 1.)? / 3.6,
                number(above, "lagS", 1., 1e6)?,
            ],
        })
    }
}

/// The rate that a record gives from tick `now` on, if it changes there.
fn due(record: &Record, now: u64) -> Option<f64> {
    let tick = |s: f64| (s / TICK_S).round() as u64;
    record.iter().rfind(|r| tick(r[0]) == now).map(|r| r[1])
}

/// Height of the ground at a place and its slopes along x and z.
fn lie(ground: &[f64], w: usize, dx: f64, x: f64, z: f64) -> [f64; 3] {
    let rows = ground.len() / w;
    let part = |v: f64, most: usize| {
        let v = (v / dx - 0.5).clamp(0., (most - 1) as f64);
        let i = (v as usize).min(most - 2);
        (i, v - i as f64)
    };
    let ((c, u), (r, v)) = (part(x, w), part(z, rows));
    let i = r * w + c;
    let [a, b, d, e] = [i, i + 1, i + w, i + w + 1].map(|i| ground[i]);
    [
        (a * (1. - u) + b * u) * (1. - v) + (d * (1. - u) + e * u) * v,
        ((b - a) * (1. - v) + (e - d) * v) / dx,
        ((d - a) * (1. - u) + (e - b) * u) / dx,
    ]
}
/// Whether a stone is large enough to shape the bed that the cells see.
fn shapes(s: &Stone, dx: f64) -> bool {
    s.radius > 0.25 * dx
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct Forest {
    plan: Plan,
    manning: Vec<f64>,
    stones: Vec<Stone>,
    tick: u64,
    rain_mm_h: f64,
    inflow_m3ps: f64,
    outflow_m3ps: f64,
    /// Runoff from the catchment above.
    runoff_m3ps: f64,
    /// Cells of the first row that belong to the river.
    mouth: Vec<bool>,
    /// Height of the ground without its stones, and its depth to the rock.
    ground: Vec<f64>,
    earth: Vec<f64>,
    /// The same two with the mean height of the stones on each cell. Water runs
    /// over these.
    bed: Vec<f64>,
    soil: Vec<f64>,
    film: Vec<f64>,
    top: Vec<f64>,
    sub: Vec<f64>,
    along: Vec<f64>,
    across: Vec<f64>,
    surface: Surface,
    supply: Vec<f64>,
    /// Rain since the last turn of each row, m.
    fallen: Vec<f64>,
    /// Stones under way in the last tick.
    moving: usize,
    fault: bool,
    #[cfg(feature = "instruments")]
    pub books: Books,
}

/// What the debug build adds: water that crossed the edge (m³), and the past.
#[cfg(feature = "instruments")]
#[derive(Default)]
pub struct Books {
    pub rain: f64,
    pub inflow: f64,
    pub outflow: f64,
    pub seepage: f64,
    begun: f64,
    /// Tick, books and state every `apart` ticks, and every act since the beginning.
    saves: Vec<(u64, [f64; 4], Vec<u8>)>,
    apart: u64,
    acts: Vec<(u64, String, Vec<f64>)>,
}

impl Forest {
    fn begin(plan: Plan) -> Self {
        let Plan {
            columns: w,
            rows,
            cell_m: dx,
            ..
        } = plan;
        let n = w * rows;
        let spots: Vec<_> = (0..n)
            .map(|i| {
                let at = |k: usize| (k as f64 + 0.5) * dx;
                plan.shape.spot(at(i % w), at(i / w))
            })
            .collect();
        let ground: Vec<f64> = spots.iter().map(|s| s.bed_m).collect();
        let earth: Vec<f64> = spots.iter().map(|s| s.soil_m).collect();
        let wide = |i: usize| spots[i].off.abs() < 1.15;
        let manning = (0..n)
            .map(|i| if wide(i) { plan.river } else { plan.floor })
            .collect();
        let mut forest = Self {
            manning,
            stones: plan.shape.stones(|x, z| lie(&ground, w, dx, x, z)[0]),
            tick: 0,
            rain_mm_h: plan.rain[0][1],
            inflow_m3ps: plan.inflow[0][1],
            outflow_m3ps: 0.,
            runoff_m3ps: 0.,
            mouth: (0..w).map(wide).collect(),
            film: vec![0.; n],
            top: vec![0.; n],
            sub: vec![0.; n],
            along: vec![0.; n],
            across: vec![0.; n],
            surface: Surface::default(),
            supply: vec![0.; w],
            fallen: vec![0.; rows],
            moving: 0,
            fault: false,
            #[cfg(feature = "instruments")]
            books: Books::default(),
            bed: ground.clone(),
            soil: earth.clone(),
            ground,
            earth,
            plan,
        };
        forest.lay(0..n);
        let Plan { soil, inflow, .. } = &forest.plan;
        // The river starts at the depth that carries its inflow in each row.
        let speed = forest.plan.shape.fall.sqrt() / forest.plan.river;
        let carried = |level: f64, r: usize| -> f64 {
            (r * w..r * w + w)
                .filter(|&i| wide(i))
                .map(|i| (level - forest.bed[i]).max(0.))
                .filter(|&h| h > 0.)
                .map(|h| h * cbrt(h) * cbrt(h) * speed * dx)
                .sum()
        };
        for r in 0..rows {
            let river = (r * w..r * w + w).filter(|&i| wide(i));
            let mut low = river.map(|i| forest.bed[i]).fold(f64::INFINITY, f64::min);
            if low == f64::INFINITY {
                low = forest.bed[r * w..r * w + w]
                    .iter()
                    .copied()
                    .fold(low, f64::min);
            }
            let mut high = low + 10.;
            for _ in 0..50 {
                let level = 0.5 * (low + high);
                if carried(level, r) < inflow[0][1] {
                    low = level
                } else {
                    high = level
                }
            }
            for (i, spot) in (r * w..).zip(&spots[r * w..r * w + w]) {
                let deep = forest.soil[i];
                let under = deep - soil.top_m;
                let h = low - forest.bed[i];
                if wide(i) && h > 0. {
                    forest.film[i] = h;
                    forest.across[i] = h * cbrt(h) * cbrt(h) * speed;
                    forest.top[i] = soil.porosity * soil.top_m;
                    forest.sub[i] = soil.porosity * under;
                    continue;
                }
                // Ground water rises slowly away from the river.
                let away = (spot.off.abs() - 1.).max(0.) * 0.5 * forest.plan.shape.width_m;
                let stands = (low + 0.02 * away - forest.bed[i] + deep).clamp(0., 0.9 * under);
                forest.top[i] = soil.field * soil.top_m;
                forest.sub[i] = soil.field * under + (soil.porosity - soil.field) * stands;
            }
        }
        #[cfg(feature = "instruments")]
        forest.start_books();
        forest
    }

    /// Raise the cells of `at` by the stones that lie on them, taken anew from all
    /// stones so that a loaded forest gets the same bits.
    fn lay(&mut self, at: impl Iterator<Item = usize>) {
        let (w, dx) = (self.plan.columns, self.plan.cell_m);
        let large: Vec<_> = self.stones.iter().filter(|s| shapes(s, dx)).collect();
        for i in at {
            let (x, z) = ((i % w) as f64 * dx, (i / w) as f64 * dx);
            let mut sum = 0.;
            for s in &large {
                let r = s.radius;
                if s.at[0] + r <= x
                    || s.at[0] - r >= x + dx
                    || s.at[2] + r <= z
                    || s.at[2] - r >= z + dx
                {
                    continue;
                }
                for k in 0..16 {
                    let part = |k: usize| (k as f64 + 0.5) * 0.25 * dx;
                    let (a, b) = (x + part(k % 4) - s.at[0], z + part(k / 4) - s.at[2]);
                    let high = r * r - a * a - b * b;
                    if high > 0. {
                        sum += (s.at[1] + high.sqrt() - self.ground[i]).max(0.);
                    }
                }
            }
            let lift = sum / 16.;
            self.bed[i] = self.ground[i] + lift;
            self.soil[i] = self.earth[i] + lift;
        }
    }

    /// Stones take their turn, and water finds its new way around those that moved.
    fn tumble(&mut self) {
        let Plan {
            columns: w,
            rows,
            cell_m: dx,
            gravity,
            ..
        } = self.plan;
        let (ground, bed, film) = (&self.ground, &self.bed, &self.film);
        let (along, across) = (&self.along, &self.across);
        let around = |s: &Stone| {
            // Means over the wet cells that the stone touches, weighted by depth.
            let reach = |v: f64, most: usize| {
                let cell = |v: f64| ((v / dx).max(0.) as usize).min(most - 1);
                cell(v - s.radius - 0.5 * dx)..=cell(v + s.radius + 0.5 * dx)
            };
            let (mut deep, mut level, mut u, mut v) = (0., 0., 0., 0.);
            for r in reach(s.at[2], rows) {
                for i in reach(s.at[0], w).map(|c| r * w + c) {
                    let h = film[i];
                    if h > 0.01 {
                        deep += h;
                        level += h * (bed[i] + h);
                        u += 0.5 * (along[i] + if i % w > 0 { along[i - 1] } else { 0. });
                        v += 0.5 * (across[i] + if r > 0 { across[i - w] } else { across[i] });
                    }
                }
            }
            if deep == 0. {
                return Around::default();
            }
            let level = level / deep;
            let under = lie(ground, w, dx, s.at[0], s.at[2])[0];
            Around {
                level,
                depth: (level - under).max(0.),
                speed: [u / deep, v / deep],
            }
        };
        let before: Vec<_> = self.stones.iter().map(|s| s.at).collect();
        let moved = stones::step(
            &mut self.stones,
            |x, z| lie(ground, w, dx, x, z),
            around,
            self.plan.shape.size_m,
            gravity,
            TICK_S,
        );
        self.moving = moved.len();
        let mut cells = Vec::new();
        for i in moved {
            let s = &self.stones[i];
            if shapes(s, dx) {
                for at in [before[i], s.at] {
                    let cell = |v: f64, most: usize| ((v / dx).max(0.) as usize).min(most - 1);
                    for r in cell(at[2] - s.radius, rows)..=cell(at[2] + s.radius, rows) {
                        cells.extend(
                            (cell(at[0] - s.radius, w)..=cell(at[0] + s.radius, w))
                                .map(|c| r * w + c),
                        );
                    }
                }
            }
        }
        cells.sort_unstable();
        cells.dedup();
        self.lay(cells.iter().copied());
        for i in cells {
            self.put(i, self.column(i));
        }
    }

    fn column(&self, i: usize) -> ground::Column {
        [self.film[i], self.top[i], self.sub[i]]
    }
    fn put(&mut self, i: usize, mut column: ground::Column) {
        ground::settle(&self.plan.soil, self.soil[i], &mut column);
        [self.film[i], self.top[i], self.sub[i]] = column;
    }

    /// One row of ground takes its minute.
    fn turn(&mut self, r: usize) {
        let (w, dx) = (self.plan.columns, self.plan.cell_m);
        let soil = self.plan.soil;
        let rain = std::mem::take(&mut self.fallen[r]);
        for i in r * w..r * w + w {
            let mut column = self.column(i);
            ground::soak(&soil, self.soil[i], &mut column, rain, TURN_S);
            self.put(i, column);
        }
        let side = |f: &Self, i: usize| {
            let (deep, column) = (f.soil[i], f.column(i));
            [
                f.bed[i],
                deep,
                ground::table(&soil, deep, &column),
                ground::loose(&soil, deep, &column),
            ]
        };
        #[cfg(feature = "instruments")]
        {
            self.books.rain += rain * dx * dx * w as f64;
        }
        for i in r * w..r * w + w {
            for j in [
                (i % w + 1 < w).then_some(i + 1),
                (r + 1 < self.plan.rows).then_some(i + w),
            ]
            .into_iter()
            .flatten()
            {
                let q = ground::seep(&soil, side(self, i), side(self, j), dx, TURN_S);
                if q != 0. {
                    self.sub[i] -= q;
                    self.sub[j] += q;
                    self.put(i, self.column(i));
                    self.put(j, self.column(j));
                }
            }
            if r + 1 == self.plan.rows {
                let here = side(self, i);
                let mut beyond = here;
                beyond[0] -= self.plan.shape.fall * dx;
                let q = ground::seep(&soil, here, beyond, dx, TURN_S);
                self.sub[i] -= q;
                #[cfg(feature = "instruments")]
                {
                    self.books.seepage += q * dx * dx;
                }
            }
        }
    }

    fn step(&mut self) -> Result<(), String> {
        let Plan {
            columns: w,
            rows,
            cell_m: dx,
            gravity,
            ..
        } = self.plan;
        // The first rates hold from the beginning, so an act before it counts.
        if self.tick > 0 {
            let rain = due(&self.plan.rain, self.tick);
            self.rain_mm_h = rain.unwrap_or(self.rain_mm_h);
            let inflow = due(&self.plan.inflow, self.tick);
            self.inflow_m3ps = inflow.unwrap_or(self.inflow_m3ps);
        }
        let rain = self.rain_mm_h / 1000. / 3600. * TICK_S;
        for r in 0..rows {
            self.fallen[r] += rain;
            if r as u64 * TURN / rows as u64 == self.tick % TURN {
                self.turn(r);
            }
        }
        // The catchment above answers the rain as one linear store.
        let [per_mm_h, lag] = self.plan.upstream;
        self.runoff_m3ps += (self.rain_mm_h * per_mm_h - self.runoff_m3ps) * (TICK_S / lag);
        let inflow = self.inflow_m3ps + self.runoff_m3ps;
        // The river enters through its own bed, most where that is deepest. Rain
        // that stands elsewhere on the first row must not draw the river there.
        let mut total = 0.;
        for ((q, &h), &river) in self.supply.iter_mut().zip(&self.film).zip(&self.mouth) {
            *q = if river && h > 1e-3 {
                h * cbrt(h) * cbrt(h)
            } else {
                0.
            };
            total += *q;
        }
        if total == 0. {
            let river = |i: usize| self.mouth[i] || !self.mouth.contains(&true);
            let lowest = (0..w)
                .filter(|&i| river(i))
                .fold(None, |a, b| match a {
                    Some(a) if self.bed[a] <= self.bed[b] => Some(a),
                    _ => Some(b),
                })
                .unwrap_or(0);
            self.supply[lowest] = 1.;
            total = 1.;
        }
        for q in &mut self.supply {
            *q *= inflow / (total * dx);
        }
        let left = self.surface.step(
            &Ground {
                columns: w,
                cell_m: dx,
                gravity,
                bed_m: &self.bed,
                manning: &self.manning,
                fall: self.plan.shape.fall,
            },
            &mut Water {
                depth_m: &mut self.film,
                along: &mut self.along,
                across: &mut self.across,
            },
            &self.supply,
            TICK_S,
        );
        let Some(left) = left else {
            self.fault = true;
            return Err(format!("SolverFailure at tick {}", self.tick + 1));
        };
        self.outflow_m3ps = left / TICK_S;
        self.tumble();
        self.tick += 1;
        #[cfg(feature = "instruments")]
        {
            self.books.inflow += inflow * TICK_S;
            self.books.outflow += left;
            self.keep();
        }
        Ok(())
    }

    #[cfg(feature = "instruments")]
    /// All water in the forest, m³.
    fn water(&self) -> f64 {
        let area = self.plan.cell_m * self.plan.cell_m;
        let sum = |row: &[f64]| row.iter().sum::<f64>() * area;
        sum(&self.film) + sum(&self.top) + sum(&self.sub)
    }
    fn state(&self) -> [&Vec<f64>; ROWS] {
        [
            &self.ground,
            &self.earth,
            &self.film,
            &self.top,
            &self.sub,
            &self.along,
            &self.across,
        ]
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Forest {
    /// Open a description. Nothing else is needed.
    pub fn open(description: &str) -> Result<Forest, String> {
        Ok(Self::begin(Plan::read(description)?))
    }

    /// Let ticks of a tenth of a second pass.
    pub fn pass(&mut self, ticks: u32) -> Result<(), String> {
        if self.fault {
            return Err("SolverFailure: open or load the forest again".into());
        }
        for _ in 0..ticks {
            self.step()?;
        }
        Ok(())
    }

    /// `rain` [mm/h], `inflow` [m³/s], or `dig` [x, z, radius, depth] in metres.
    /// Dug soil leaves the forest. Its water stays. `push` [x, z, along x, along z]
    /// gives an impulse in N s to the stone there.
    pub fn act(&mut self, name: &str, values: &[f64]) -> Result<(), String> {
        let wrong = || format!("InvalidAct {name}");
        match (name, values) {
            ("rain", &[rate]) if (0. ..=MOST_RAIN).contains(&rate) => self.rain_mm_h = rate,
            ("inflow", &[rate]) if (0. ..=MOST_INFLOW).contains(&rate) => self.inflow_m3ps = rate,
            ("dig", &[x, z, radius, depth])
                if values.iter().all(|v| v.is_finite()) && radius > 0. && depth > 0. =>
            {
                let (w, dx) = (self.plan.columns, self.plan.cell_m);
                for i in 0..self.bed.len() {
                    let at = |k: usize| (k as f64 + 0.5) * dx;
                    let (a, b) = (at(i % w) - x, at(i / w) - z);
                    let far = (a * a + b * b) / (radius * radius);
                    if far < 1. {
                        // Rock and a little ground above it stay.
                        let most = self.earth[i] - 1.2 * self.plan.soil.top_m;
                        let cut = (depth * (1. - far * far)).min(most).max(0.);
                        self.ground[i] -= cut;
                        self.earth[i] -= cut;
                        self.lay(std::iter::once(i));
                        self.put(i, self.column(i));
                    }
                }
            }
            // The nearest stone within reach takes an impulse. A buried one keeps still.
            ("push", &[x, z, east, south])
                if values.iter().all(|v| v.is_finite()) && east * east + south * south <= 1e12 =>
            {
                let far = |s: &Stone| {
                    let (a, b) = (s.at[0] - x, s.at[2] - z);
                    (a * a + b * b).sqrt() - s.radius
                };
                let near = (0..self.stones.len())
                    .min_by(|&a, &b| far(&self.stones[a]).total_cmp(&far(&self.stones[b])))
                    .filter(|&i| far(&self.stones[i]) < 0.5)
                    .ok_or_else(wrong)?;
                let at = self.stones[near].at;
                let under = lie(
                    &self.ground,
                    self.plan.columns,
                    self.plan.cell_m,
                    at[0],
                    at[2],
                )[0];
                self.stones[near].kick(under, [east, south]);
            }
            _ => return Err(wrong()),
        }
        #[cfg(feature = "instruments")]
        self.books
            .acts
            .push((self.tick, name.into(), values.to_vec()));
        Ok(())
    }

    pub fn tick(&self) -> f64 {
        self.tick as f64
    }

    /// One number by its name, in the unit that `about` lists.
    pub fn read(&self, name: &str) -> Option<f64> {
        let area = self.plan.cell_m * self.plan.cell_m;
        Some(match name {
            "time" => self.tick as f64 * TICK_S,
            "rain" => self.rain_mm_h,
            "inflow" => self.inflow_m3ps + self.runoff_m3ps,
            "runoff" => self.runoff_m3ps,
            "outflow" => self.outflow_m3ps,
            "surfaceWater" => self.film.iter().sum::<f64>() * area,
            "stonesMoving" => self.moving as f64,
            "groundWater" => (self.top.iter().sum::<f64>() + self.sub.iter().sum::<f64>()) * area,
            _ => return None,
        })
    }

    /// One field by its name, row by row along +z, in the units of `about`.
    pub fn field(&self, name: &str) -> Option<Vec<f32>> {
        let (w, n) = (self.plan.columns, self.bed.len());
        let soil = &self.plan.soil;
        Some(match name {
            "bed" => self.bed.iter().map(|&v| v as f32).collect(),
            "flow" => {
                let mut out = Vec::with_capacity(4 * n);
                for i in 0..n {
                    let h = self.film[i];
                    let mean = |row: &[f64], before: Option<usize>, enters: f64| {
                        let q = 0.5 * (row[i] + before.map_or(enters, |j| row[j]));
                        if h > 1e-3 { q / h } else { 0. }
                    };
                    let west = (i % w > 0).then(|| i - 1);
                    let north = (i >= w).then(|| i - w);
                    let enters = if i < w { self.supply[i] } else { 0. };
                    let wet = self.top[i] / (soil.porosity * soil.top_m);
                    out.extend(
                        [
                            h,
                            mean(&self.along, west, 0.),
                            mean(&self.across, north, enters),
                            wet,
                        ]
                        .map(|v| v as f32),
                    );
                }
                out
            }
            "table" => (0..n)
                .map(|i| {
                    let deep = self.soil[i];
                    (self.bed[i] - deep + ground::table(soil, deep, &self.column(i))) as f32
                })
                .collect(),
            "ground" => self.ground.iter().map(|&v| v as f32).collect(),
            "stones" => self
                .stones
                .iter()
                .flat_map(|s| {
                    let rest = [s.radius, s.mass_kg()];
                    s.at.into_iter().chain(rest).chain(s.turn)
                })
                .map(|v| v as f32)
                .collect(),
            _ => return None,
        })
    }

    /// What this universe holds, its laws, and what it leaves out.
    pub fn about(&self) -> String {
        let field = |name: &str, unit: &str, holds: &str| json!({ "name": name, "unit": unit, "holds": holds });
        json!({
            "universe": NAME,
            "matter": ["water on the ground", "water in topsoil and subsoil", "soil", "stones"],
            "space": {
                "cells": [self.plan.columns, self.plan.rows],
                "cellM": self.plan.cell_m,
                "axes": "x east, z downstream, y up, metres",
            },
            "time": { "tickS": TICK_S, "surfaceWaterS": TICK_S, "groundS": TURN_S },
            "laws": [
                { "law": "Shallow water with Manning friction", "source": "Stelling and Duinmeijer 2003", "limits": "One speed per depth. No spray, waves below two cells or turbulence. At most 64 steps per tick." },
                { "law": "Infiltration", "source": "Green and Ampt 1911", "limits": "One front in the topsoil. With steps of a minute the first nine minutes take in about 6% too little." },
                { "law": "Drainage of the topsoil", "source": "Clapp and Hornberger 1978", "limits": "One kind of soil. No roots, cracks or burrows." },
                { "law": "Runoff from the catchment above", "source": "Rational method with one linear store", "limits": "A fixed share of the rain runs off, wet or dry before. No flood wave." },
                { "law": "Ground water", "source": "Darcy 1856, Dupuit 1863", "limits": "Flat flow above tight rock. Water that passes the topsoil joins it at once." },
                { "law": "Stones that water, slope and pushes move", "source": "Forces of Costa 1983, contacts of rolling spheres", "limits": "Forces and contacts of spheres. Water loses no momentum to a moving stone. A stone narrower than half a cell gives the bed no shape. Pebbles below 16 cm are part of the bed." },
            ],
            "outside": ["rain", "river inflow without rain"],
            "reads": [
                field("time", "s", "since the beginning"),
                field("rain", "mm/h", ""),
                field("inflow", "m3/s", "over the first row, with the runoff"),
                field("runoff", "m3/s", "from the catchment above the first row"),
                field("outflow", "m3/s", "over the last row"),
                field("surfaceWater", "m3", ""),
                field("stonesMoving", "1", "in the last tick"),
                field("groundWater", "m3", ""),
            ],
            "fields": [
                field("bed", "m", "height of the ground with the mean height of the stones on it"),
                field("ground", "m", "height of the ground without stones"),
                field("flow", "m, m/s, m/s, 1", "depth, speed along x, speed along z, saturation of the topsoil"),
                field("table", "m", "height of the ground water"),
                field("stones", "m, kg, 1", "middle x, y, z, radius, mass, and turn as a quaternion x, y, z, w of each"),
            ],
            "acts": { "rain": ["mm/h"], "inflow": ["m3/s"], "dig": ["x m", "z m", "radius m", "depth m"], "push": ["x m", "z m", "along x N s", "along z N s"] },
            "notModelled": ["sun, air and evaporation", "plants, animals and soil life", "erosion", "snow, ice and fire"],
        })
        .to_string()
    }

    /// The whole state at this tick. `load` continues to the same history.
    pub fn save(&self) -> Result<Vec<u8>, String> {
        if self.fault {
            return Err("SolverFailure: there is no whole state to save".into());
        }
        let mut out = NAME.as_bytes().to_vec();
        out.extend(self.plan.print.to_le_bytes());
        out.extend(self.tick.to_le_bytes());
        for v in [
            self.rain_mm_h,
            self.inflow_m3ps,
            self.outflow_m3ps,
            self.runoff_m3ps,
        ] {
            out.extend(v.to_le_bytes());
        }
        let edge = self.supply.iter().chain(&self.fallen);
        out.extend(edge.flat_map(|v| v.to_le_bytes()));
        for row in self.state() {
            out.extend(row.iter().flat_map(|v| v.to_le_bytes()));
        }
        let stones = self.stones.iter().flat_map(Stone::numbers);
        out.extend(stones.flat_map(f64::to_le_bytes));
        Ok(out)
    }

    /// Continue from a state saved from the same description. A state that does
    /// not fit changes nothing.
    pub fn load(&mut self, state: &[u8]) -> Result<(), String> {
        let wrong = "InvalidState";
        let body = state.strip_prefix(NAME.as_bytes()).ok_or(wrong)?;
        let (words, rest) = body.as_chunks::<8>();
        let (w, n) = (self.plan.columns, self.bed.len());
        let head = 4 + w + self.plan.rows;
        if !rest.is_empty()
            || words.len() != 2 + head + ROWS * n + stones::NUMBERS * self.stones.len()
            || u64::from_le_bytes(words[0]) != self.plan.print
        {
            return Err(wrong.into());
        }
        let tick = u64::from_le_bytes(words[1]);
        let numbers: Vec<f64> = words[2..].iter().map(|b| f64::from_le_bytes(*b)).collect();
        let (rows, stones) = numbers[head..].split_at(ROWS * n);
        let top = self.plan.soil.top_m;
        if tick >= 1 << 53
            || numbers.iter().any(|v| !v.is_finite())
            || !(0. ..=MOST_RAIN).contains(&numbers[0])
            || !(0. ..=MOST_INFLOW).contains(&numbers[1])
            || numbers[2..head].iter().any(|&v| v < 0.)
            || rows[n..2 * n].iter().any(|&v| v <= top)
            || rows[2 * n..5 * n].iter().any(|&v| v < 0.)
        {
            return Err(wrong.into());
        }
        let size = self.plan.shape.size_m;
        let stones: Option<Vec<Stone>> = stones
            .chunks_exact(stones::NUMBERS)
            .zip(&self.stones)
            .map(|(row, s)| Stone::from(s.radius, row, size))
            .collect();
        self.stones = stones.ok_or(wrong)?;
        self.tick = tick;
        [
            self.rain_mm_h,
            self.inflow_m3ps,
            self.outflow_m3ps,
            self.runoff_m3ps,
        ] = [numbers[0], numbers[1], numbers[2], numbers[3]];
        self.supply.copy_from_slice(&numbers[4..4 + w]);
        self.fallen.copy_from_slice(&numbers[4 + w..head]);
        for (to, from) in [
            &mut self.ground,
            &mut self.earth,
            &mut self.film,
            &mut self.top,
            &mut self.sub,
            &mut self.along,
            &mut self.across,
        ]
        .into_iter()
        .zip(rows.chunks_exact(n))
        {
            to.copy_from_slice(from);
        }
        self.lay(0..n);
        self.moving = self.stones.iter().filter(|s| !s.rests()).count();
        self.fault = false;
        #[cfg(feature = "instruments")]
        self.start_books();
        Ok(())
    }
}

/// The debug build only.
#[cfg(feature = "instruments")]
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Forest {
    /// The books and the past start here.
    fn start_books(&mut self) {
        // `begin` and `load` clear the fault before they come here.
        let state = self.save().unwrap_or_default();
        self.books = Books {
            begun: self.water(),
            saves: vec![(self.tick, [0.; 4], state)],
            apart: TURN,
            ..Books::default()
        };
    }

    fn keep(&mut self) {
        if !self.tick.is_multiple_of(self.books.apart) {
            return;
        }
        let Ok(state) = self.save() else { return };
        let b = &self.books;
        let sums = [b.rain, b.inflow, b.outflow, b.seepage];
        self.books.saves.push((self.tick, sums, state));
        // Thin out the past instead of growing without end.
        if self.books.saves.len() > 32 {
            self.books.apart *= 2;
            let apart = self.books.apart;
            self.books
                .saves
                .retain(|(t, ..)| t.is_multiple_of(apart) || *t < apart);
        }
    }

    /// Water that the books cannot explain, m³.
    pub fn residual(&self) -> f64 {
        let b = &self.books;
        self.water() - b.begun - b.rain - b.inflow + b.outflow + b.seepage
    }

    /// Return to a past tick by running from the state kept before it.
    pub fn rewind(&mut self, tick: f64) -> Result<(), String> {
        let to = tick as u64;
        let past = self.books.saves.iter().rfind(|(t, ..)| *t <= to);
        let Some((_, sums, state)) = past.filter(|_| (0. ..=self.tick()).contains(&tick)) else {
            return Err("OutOfReach".into());
        };
        let (sums, state) = (*sums, state.clone());
        let mut kept = std::mem::take(&mut self.books);
        self.load(&state)?;
        self.books.begun = kept.begun;
        [
            self.books.rain,
            self.books.inflow,
            self.books.outflow,
            self.books.seepage,
        ] = sums;
        // An act at the tick of a save came after it.
        let from = self.tick;
        for (at, name, values) in kept.acts.iter().filter(|a| a.0 >= from) {
            if *at > to {
                break;
            }
            self.pass((at - self.tick) as u32)?;
            self.act(name, values)?;
        }
        self.pass((to - self.tick) as u32)?;
        kept.saves.retain(|(t, ..)| *t <= to);
        kept.acts.retain(|a| a.0 <= to);
        self.books.saves = kept.saves;
        self.books.acts = kept.acts;
        self.books.apart = kept.apart;
        Ok(())
    }
}
