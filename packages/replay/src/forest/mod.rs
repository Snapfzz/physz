//! `forest@0.1`: ground, soil, stones, trees, rain and a river. `forest@0.2` adds sun, air
//! and what they take from the ground. `forest@0.3` lets wind bend the trees, water
//! that something falls into is thrown up and aside, and wood lies, rolls and drifts. A host opens a description, acts on it, lets time pass and reads it. It never learns the order of the laws.
mod climate;
mod land;
pub mod leaves;
mod sight;
mod wind;

use climate::{Climate, Setting};
use land::Shape;
use physz_core::arrivals::{dripped, landings, shower};
use physz_core::banks::{self, Bank, CARRIES_M};
use physz_core::froth::{Froth, Stream};
use physz_core::ground::{self, Soil};
use physz_core::splash;
use physz_core::stones::{self, Around, Stone};
use physz_core::surface::{Ground, Surface, Water, cbrt};
use physz_core::trees::{self, Tree};
use physz_core::wood::{self, Blow, Firm, Log, World};
use serde_json::{Value, json};
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;
use wind::Wind;

/// Water shallower than this throws nothing up, m.
const SPRAYS_M: f64 = 0.05;
/// Drops wider than this throw a jet that the eye sees, mm.
const SPLASH_MM: f64 = 2.;
/// Widths of rain drops that a picture gets.
const SIZES: usize = 16;
/// Width of a drop that hangs from a leaf until it falls, mm, and the height it falls
/// from as a share of the wood. Both by choice.
const DRIP_MM: f64 = 5.;
const DRIPS_FROM: f64 = 0.5;
const NAMES: [&str; 3] = ["forest@0.1", "forest@0.2", "forest@0.3"];
/// One tick moves surface water by a tenth of a second.
pub const TICK_S: f64 = 0.1;
/// Soil takes its turn once a minute, row by row, so no tick does it all.
const TURN: u64 = 600;
const TURN_S: f64 = 60.;
/// Highest rates that an act or a record may set, mm/h and m³/s.
const MOST_RAIN: f64 = 500.;
const MOST_INFLOW: f64 = 1000.;
/// Rows of numbers that make up the state.
const ROWS: usize = 10;
/// Dry soil, kg per m³ of its grains.
const GRAINS_KG_M3: f64 = 2650.;
/// Water above what a crown holds drips off with this lag, s.
const DRIP_S: f64 = 300.;
/// Slope of the ground that litter and moss still cover. Steeper soil lies bare.
const BARE: f64 = 0.35;
/// Cohesion that roots add right at a grown tree, Pa.
const ROOTS_PA: f64 = 8000.;
const WATER_KG_M3: f64 = 1000.;

/// Rate from a second on. The last one holds.
type Record = Vec<[f64; 2]>;

struct Plan {
    name: &'static str,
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
    bank: Bank,
    /// Soil in what the river brings beyond its first rate, kg/m³ of that water.
    muddy: f64,
    /// Rain that the crowns hold, m.
    crowns_m: f64,
    rain: Record,
    inflow: Record,
    /// Catchment above the first row: m³/s of runoff per mm/h, and its lag, s.
    upstream: [f64; 2],
}

/// The sky and what lives under it, which `forest@0.2` adds.
fn setting(v: &Value, soil: &Soil, cell_m: f64, cells: [f64; 2]) -> Result<Setting, String> {
    fields(
        v,
        "climate",
        &[
            "latitudeDeg",
            "day",
            "startHour",
            "airCellM",
            "airTopM",
            "sky",
            "riverC",
            "groundC",
            "leafM2PerM2",
            "litterSPerM",
            "stomataMps",
            "wilting",
            "morning",
        ],
    )?;
    let set = Setting {
        latitude: number(v, "latitudeDeg", -66., 66.)?,
        day: number(v, "day", 1., 365.)?,
        hour: number(v, "startHour", 0., 24.)?,
        cell_m: number(v, "airCellM", 2., 32.)?,
        top_m: number(v, "airTopM", 32., 512.)?,
        sky: climate::rows(&v["sky"]).ok_or(
            "InvalidValue at sky: expected rising [second, C, humidity, wind x, wind z, cloud] rows from 0",
        )?,
        river_c: number(v, "riverC", 0., 35.)?,
        ground_c: number(v, "groundC", -20., 45.)?,
        leaves: number(v, "leafM2PerM2", 0., 20.)?,
        litter: number(v, "litterSPerM", 0., 1e5)?,
        stomata: number(v, "stomataMps", 0., 0.1)?,
        wilting: number(v, "wilting", 0., 0.9 * soil.field)?,
        morning: match v.get("morning") {
            Some(text) => Some(
                text.as_str()
                    .and_then(climate::words)
                    .ok_or("InvalidValue at morning: expected Base64")?,
            ),
            None => None,
        },
    };
    let per = set.cell_m / cell_m;
    let layers = set.top_m / set.cell_m;
    let fits = cells
        .iter()
        .all(|c| (c / per).fract() == 0. && c / per >= 4.);
    if per < 1.
        || per.fract() != 0.
        || layers.fract() != 0.
        || layers < 4.
        || !fits
        || cells[0] != cells[1]
    {
        return Err(
            "InvalidValue at airCellM: expected cells that fill a square forest and its air".into(),
        );
    }
    let air = (cells[0] * cells[1] / per / per) as usize;
    if let Some(words) = &set.morning
        && words.len() != Climate::words(air, layers as usize)
    {
        return Err("InvalidValue at morning: it belongs to other cells".into());
    }
    Ok(set)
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
    fn read(text: &str) -> Result<(Self, Option<Setting>), String> {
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
                "banks",
                "crownsMm",
                "climate",
            ],
        )?;
        let Some(name) = NAMES.into_iter().find(|n| v["universe"] == *n) else {
            let names = NAMES.join(" or ");
            return Err(format!("UnsupportedVersion at universe: expected {names}"));
        };
        if (name == NAMES[0]) == v.get("climate").is_some() {
            return Err(format!(
                "InvalidValue at climate: every forest but {} has one",
                NAMES[0]
            ));
        }
        let [columns, rows] = pair(&v, "cells", 16., 600.)?;
        if columns.fract() != 0. || rows.fract() != 0. {
            return Err("InvalidValue at cells: expected whole numbers".into());
        }
        let cell_m = number(&v, "cellM", 0.25, 16.)?;
        let land = &v["land"];
        let known = [
            "seed",
            "fall",
            "riverWidthM",
            "riverDepthM",
            "floodplainM",
            "reliefM",
            "soilM",
            "boulders",
            "stones",
            "trees",
            "wood",
        ];
        let lies = name == NAMES[2];
        fields(land, "land", &known[..known.len() - usize::from(!lies)])?;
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
        fields(
            above,
            "upstream",
            &["areaKm2", "runoffShare", "lagS", "soilKgPerM3"],
        )?;
        let sides = &v["banks"];
        fields(
            sides,
            "banks",
            &["holdsPa", "givesM3PerNs", "cohesionPa", "friction"],
        )?;
        let solid = GRAINS_KG_M3 * (1. - soil.porosity);
        let gravity = number(&v, "gravityMps2", 0.1, 100.)?;
        let bank = Bank {
            holds_pa: number(sides, "holdsPa", 0.01, 1000.)?,
            gives: number(sides, "givesM3PerNs", 0., 1e-3)?,
            cohesion_pa: number(sides, "cohesionPa", 1., 1e6)?,
            friction: number(sides, "friction", 0.05, 2.)?,
            weight: (solid + 1000. * soil.field) * gravity,
        };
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
            trees: number(land, "trees", 0., 10_000.)? as usize,
            wood: if lies {
                number(land, "wood", 0., 4000.)? as usize
            } else {
                0
            },
            size_m: [columns * cell_m, rows * cell_m],
        };
        let set = match v.get("climate") {
            Some(climate) => Some(setting(climate, &soil, cell_m, [columns, rows])?),
            None => None,
        };
        let digest = |h: u64, b: u8| (h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3);
        let plan = Self {
            name,
            print: v.to_string().bytes().fold(0xcbf2_9ce4_8422_2325, digest),
            columns: columns as usize,
            rows: rows as usize,
            cell_m,
            gravity,
            shape,
            soil,
            river: number(rough, "river", 0.005, 1.)?,
            floor: number(rough, "floor", 0.005, 1.)?,
            bank,
            muddy: number(above, "soilKgPerM3", 0., 100.)?,
            crowns_m: number(&v, "crownsMm", 0., 50.)? / 1000.,
            rain: record(&v, "rainMmPerH", MOST_RAIN)?,
            inflow: record(&v, "inflowM3ps", MOST_INFLOW)?,
            upstream: [
                // One mm/h on one km² is 1/3.6 m³/s.
                number(above, "areaKm2", 0., 100.)? * number(above, "runoffShare", 0., 1.)? / 3.6,
                number(above, "lagS", 1., 1e6)?,
            ],
        };
        Ok((plan, set))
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
    trees: Vec<Tree>,
    /// Where each tree grew.
    homes: Vec<[f64; 2]>,
    /// Wood that lies on the land, then the trees that came down, and which those are.
    wood: Vec<Log>,
    felled: Vec<usize>,
    /// Scratch: what drifting wood takes from the water of each cell in this tick, N s, and
    /// the speed of that wood. Empty but for the cells in the list.
    takes: Vec<[f64; 4]>,
    taken: Vec<usize>,
    /// From the trees that stand: cohesion of their roots, Pa, and share of each cell
    /// under a crown.
    roots: Vec<f64>,
    cover: Vec<f64>,
    /// Stems and limbs in the river: cell, height of the lower side, height, width of the
    /// face, and whether they fold in a fast stream.
    stems: Vec<(usize, [f64; 3], bool)>,
    /// Water on the crowns, m. One store, or one under each column of air.
    wet_crowns: Vec<f64>,
    climate: Option<Climate>,
    /// Wind in the trees, from `forest@0.3` on.
    wind: Option<Wind>,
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
    lift: Vec<f64>,
    /// Soil that lies loose on the ground, and soil in the water, m.
    loose: Vec<f64>,
    silt: Vec<f64>,
    cloud: Vec<f64>,
    /// Soil that slid or was taken since the forest opened, and that left it, m³.
    moved_m3: f64,
    gone_m3: f64,
    film: Vec<f64>,
    top: Vec<f64>,
    sub: Vec<f64>,
    along: Vec<f64>,
    across: Vec<f64>,
    surface: Surface,
    supply: Vec<f64>,
    /// Rain since the last turn of each row, m.
    fallen: Vec<f64>,
    /// The same under the crowns, for each store in the row.
    dripped: Vec<f64>,
    /// Speed at which water struck the ground of a hole dug since the last tick, m/s.
    /// Only `spray` reads it, so it is not in a save.
    struck: Vec<f64>,
    /// Foam and eddies, which only a picture reads. After a load they start anew.
    froth: Froth,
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
    warm: f64,
    /// Tick, books and state every `apart` ticks, and every act since the beginning.
    saves: Vec<(u64, [f64; 6], Vec<u8>)>,
    apart: u64,
    acts: Vec<(u64, String, Vec<f64>)>,
    /// Digest of the whole state after each tick. The first is that of the beginning.
    pub digests: Vec<u64>,
    /// Seconds on the clock and events of each law of `LAWS`.
    pub laws: [(f64, u64); 6],
}

/// What the debug build times, with the event that it counts: cells that took their
/// turn, wet cells, stones under way, passes over the banks, trees falling, breaths.
#[cfg(feature = "instruments")]
pub const LAWS: [&str; 6] = ["ground", "water", "stones", "banks", "trees", "air"];

/// WebAssembly has no clock of its own, so the debug build times nothing there.
#[cfg(feature = "instruments")]
fn clock() -> Option<std::time::Instant> {
    (!cfg!(target_arch = "wasm32")).then(std::time::Instant::now)
}

impl Forest {
    fn begin((plan, set): (Plan, Option<Setting>)) -> Self {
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
            trees: plan.shape.trees(|x, z| lie(&ground, w, dx, x, z)[0]),
            homes: Vec::new(),
            wood: Vec::new(),
            felled: Vec::new(),
            takes: vec![[0.; 4]; n],
            taken: Vec::new(),
            roots: vec![0.; n],
            cover: vec![0.; n],
            stems: Vec::new(),
            wet_crowns: vec![0.],
            climate: None,
            wind: None,
            lift: vec![0.; n],
            loose: vec![0.; n],
            silt: vec![0.; n],
            cloud: Vec::new(),
            moved_m3: 0.,
            gone_m3: 0.,
            dripped: vec![0.; rows],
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
            struck: vec![0.; n],
            froth: Froth::default(),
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
        let off: Vec<f64> = spots.iter().map(|s| s.off.abs()).collect();
        forest.fill(&off);
        // The land settles until every slope stands. Stones and trees come after.
        for _ in 0..400 {
            let before = forest.moved_m3;
            forest.slide();
            if forest.moved_m3 == before {
                break;
            }
        }
        forest.loose.fill(0.);
        forest.moved_m3 = 0.;
        let land = std::mem::take(&mut forest.ground);
        let on = |x: f64, z: f64| lie(&land, w, dx, x, z)[0];
        forest.stones = forest.plan.shape.stones(on);
        forest.trees = forest.plan.shape.trees(on);
        forest.homes = forest.trees.iter().map(|t| t.at).collect();
        forest.wood = (forest.plan.shape).wood(on, &forest.trees, &forest.stones);
        forest.climate = set.map(|set| {
            let land = climate::Land {
                wide: w,
                dx,
                height: &land,
                gravity: forest.plan.gravity,
                fall: forest.plan.shape.fall,
            };
            Climate::begin(set, &land)
        });
        if let Some(c) = &forest.climate {
            forest.wet_crowns = vec![0.; c.w * c.rows];
            forest.dripped = vec![0.; c.w * rows];
            if forest.plan.name == NAMES[2] {
                forest.wind = Some(Wind::new(&forest.trees, c));
            }
        }
        forest.ground = land;
        forest.lay(0..n);
        // Wood finds its place before there is water.
        for tick in 0..200 {
            forest.roll(tick);
        }
        for log in &mut forest.wood {
            log.still();
        }
        forest.shade();
        forest.fill(&off);
        #[cfg(feature = "instruments")]
        forest.start_books();
        forest
    }

    /// Put the water where it stands and runs at the beginning. `off` is the distance
    /// from the middle of the river in half widths.
    fn fill(&mut self, off: &[f64]) {
        let Plan {
            columns: w,
            rows,
            cell_m: dx,
            ..
        } = self.plan;
        let (soil, inflow) = (self.plan.soil, self.plan.inflow[0][1]);
        let wide = |i: usize| self.manning[i] == self.plan.river;
        self.film.fill(0.);
        self.across.fill(0.);
        // The river starts at the depth that carries its inflow in each row.
        let speed = self.plan.shape.fall.sqrt() / self.plan.river;
        let carried = |level: f64, r: usize| -> f64 {
            (r * w..r * w + w)
                .filter(|&i| wide(i))
                .map(|i| (level - self.bed[i]).max(0.))
                .filter(|&h| h > 0.)
                .map(|h| h * cbrt(h) * cbrt(h) * speed * dx)
                .sum()
        };
        for r in 0..rows {
            let river = (r * w..r * w + w).filter(|&i| wide(i));
            let mut low = river.map(|i| self.bed[i]).fold(f64::INFINITY, f64::min);
            if low == f64::INFINITY {
                low = self.bed[r * w..r * w + w]
                    .iter()
                    .copied()
                    .fold(low, f64::min);
            }
            let mut high = low + 10.;
            for _ in 0..50 {
                let level = 0.5 * (low + high);
                if carried(level, r) < inflow {
                    low = level
                } else {
                    high = level
                }
            }
            for (i, off) in (r * w..).zip(&off[r * w..r * w + w]) {
                let deep = self.soil[i];
                let under = deep - soil.top_m;
                let h = low - self.bed[i];
                if wide(i) && h > 0. {
                    self.film[i] = h;
                    self.across[i] = h * cbrt(h) * cbrt(h) * speed;
                    self.top[i] = soil.porosity * soil.top_m;
                    self.sub[i] = soil.porosity * under;
                    continue;
                }
                // Ground water rises slowly away from the river.
                let away = (off - 1.).max(0.) * 0.5 * self.plan.shape.width_m;
                let stands = (low + 0.02 * away - self.bed[i] + deep).clamp(0., 0.9 * under);
                self.top[i] = soil.field * soil.top_m;
                self.sub[i] = soil.field * under + (soil.porosity - soil.field) * stands;
            }
        }
    }

    /// Raise the cells of `at` by the stones that lie on them.
    /// shortcut: soil that washes away later leaves the lift as it was until a stone
    /// there moves. Lay those cells anew when banks move more than stones stand high.
    fn lay(&mut self, at: impl Iterator<Item = usize>) {
        let (w, dx) = (self.plan.columns, self.plan.cell_m);
        let large: Vec<_> = self
            .stones
            .iter()
            .filter(|s| shapes(s, dx))
            .copied()
            .collect();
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
            self.lift[i] = lift;
            self.heap(i, 0.);
        }
    }
    /// Add soil to a cell, or take it away.
    fn heap(&mut self, i: usize, more: f64) {
        self.ground[i] += more;
        self.earth[i] += more;
        self.bed[i] = self.ground[i] + self.lift[i];
        self.soil[i] = self.earth[i] + self.lift[i];
    }
    /// Soil that may leave a cell. Rock and a little ground above it stay.
    fn spare(&self, i: usize) -> f64 {
        (self.earth[i] - 1.2 * self.plan.soil.top_m).max(0.)
    }

    /// Take stock of what the trees hold, shade and block, from the trees alone.
    fn shade(&mut self) {
        let Plan {
            columns: w,
            rows,
            cell_m: dx,
            ..
        } = self.plan;
        let n = self.ground.len();
        let was = std::mem::replace(&mut self.cover, vec![0.; n]);
        self.roots.fill(0.);
        let cell = |v: f64, most: usize| ((v / dx).max(0.) as usize).min(most - 1);
        for t in &self.trees {
            let [x, z] = t.at;
            if t.holds {
                let near = |radius: f64, row: &mut [f64], most: f64| {
                    for r in cell(z - radius, rows)..=cell(z + radius, rows) {
                        for c in cell(x - radius, w)..=cell(x + radius, w) {
                            let at = |k: usize| (k as f64 + 0.5) * dx;
                            let (a, b) = (at(c) - x, at(r) - z);
                            let far = (a * a + b * b) / (radius * radius);
                            let i = r * w + c;
                            row[i] = f64::max(row[i], most * (1. - far * far).max(0.));
                        }
                    }
                };
                near(
                    1.5 * t.plate(),
                    &mut self.roots,
                    ROOTS_PA * (t.width / 0.4).min(1.),
                );
                near(t.crown, &mut self.cover, 0.9);
            }
        }
        // Rain on the crowns that are gone falls to the ground.
        for (i, was) in was.into_iter().enumerate() {
            let less = was - self.cover[i];
            let (crown, strip) = self.over(i);
            self.film[i] +=
                less * (self.wet_crowns[crown] + self.dripped[strip] - self.fallen[i / w]);
        }
        if let Some(climate) = &mut self.climate {
            climate.grow(&self.trees, &self.cover);
        }
        self.block();
    }
    /// Stems in the river stand or lie in its way.
    fn block(&mut self) {
        let Plan {
            columns: w,
            rows,
            cell_m: dx,
            river,
            ..
        } = self.plan;
        self.stems.clear();
        let size = self.plan.shape.size_m;
        let spot = |x: f64, z: f64| {
            let inside = (0. ..size[0]).contains(&x) && (0. ..size[1]).contains(&z);
            inside.then(|| {
                let cell = |v: f64, most: usize| ((v / dx) as usize).min(most - 1);
                cell(z, rows) * w + cell(x, w)
            })
        };
        // Wood that drifts pushes the water in `roll`.
        for log in self.wood.iter().filter(|l| l.rests() && !l.left()) {
            for ([x, y, z], radius, part) in log.parts() {
                if let Some(i) = spot(x, z).filter(|&i| self.manning[i] == river) {
                    self.stems.push((i, [y - radius, 2. * radius, part], false));
                }
            }
            for l in log.limbs() {
                let [x, y, z] = l.at;
                if let Some(i) = spot(x, z).filter(|&i| self.manning[i] == river) {
                    let tall = 2. * l.half;
                    self.stems
                        .push((i, [y - l.half, tall, l.area / tall], true));
                }
            }
        }
        for (k, t) in self.trees.iter().enumerate() {
            if self.felled.contains(&k) {
                continue;
            }
            let [x, z] = t.at;
            let steps = if t.holds {
                1
            } else {
                (2. * t.height / dx) as usize + 1
            };
            let part = t.height / steps as f64;
            for k in 0..steps {
                let out = (k as f64 + 0.5) * part;
                let (x, z) = if t.holds {
                    (x, z)
                } else {
                    (
                        x + out * t.lean[0] * t.way[0],
                        z + out * t.lean[0] * t.way[1],
                    )
                };
                if let Some(i) = spot(x, z).filter(|&i| self.manning[i] == river) {
                    let low = t.foot + out * t.lean[1];
                    // Standing, it blocks its width at every depth.
                    self.stems.push((
                        i,
                        if t.holds {
                            [f64::NEG_INFINITY, t.height, t.width]
                        } else {
                            [low - 0.5 * t.width, t.width, part]
                        },
                        false,
                    ));
                }
            }
        }
    }
    /// The store of the crowns over a cell, and that of what dripped from it.
    fn over(&self, i: usize) -> (usize, usize) {
        let (r, c) = (i / self.plan.columns, i % self.plan.columns);
        match &self.climate {
            Some(a) => (r / a.per * a.w + c / a.per, r * a.w + c / a.per),
            None => (0, r),
        }
    }

    /// Roughness of the river with the stems in it, at the water of this moment.
    fn rough(&self) -> Vec<(usize, f64)> {
        let (dx, g) = (self.plan.cell_m, self.plan.gravity);
        self.faces()
            .map(|(i, face)| {
                let h = self.film[i];
                // Drag of a round stem as a friction slope, added to that of the bed.
                (i, face / (dx * dx * h) * h * cbrt(h) / (2. * g))
            })
            .collect()
    }
    /// Cells with stems or limbs in the water and their wet face there, m².
    fn faces(&self) -> impl Iterator<Item = (usize, f64)> + '_ {
        let stream = self.stream();
        self.stems.iter().filter(|s| self.film[s.0] > 0.).map(
            move |&(i, [low, tall, long], limbs)| {
                let h = self.film[i];
                let wet = (self.bed[i] + h - low.max(self.bed[i])).clamp(0., tall);
                let folds = if limbs && wet > 0. {
                    wood::folds(stream.speed(i))
                } else {
                    1.
                };
                (i, wet * long * folds)
            },
        )
    }

    /// Water takes soil from the faces of the banks and carries it.
    fn wash(&mut self, seconds: f64) {
        let Plan {
            columns: w,
            cell_m: dx,
            bank,
            soil,
            muddy,
            ..
        } = self.plan;
        let n = self.ground.len();
        for i in 0..n {
            let h = self.film[i];
            if h < CARRIES_M {
                if self.silt[i] > 0. {
                    let left = std::mem::take(&mut self.silt[i]);
                    self.loose[i] += left;
                    self.heap(i, left);
                }
                continue;
            }
            let mean = |row: &[f64], before: Option<usize>| {
                0.5 * (row[i] + before.map_or(row[i], |j| row[j]))
            };
            let u = mean(&self.along, (i % w > 0).then(|| i - 1));
            let v = mean(&self.across, (i >= w).then(|| i - w));
            let river = self.manning[i] == self.plan.river;
            let drag = banks::drag(h, (u * u + v * v).sqrt(), self.plan.river);
            let up = bank.stir(
                drag,
                self.loose[i].min(self.spare(i)),
                self.silt[i],
                h,
                seconds,
            );
            if up != 0. {
                self.loose[i] -= up;
                self.silt[i] += up;
                self.heap(i, -up);
            }
            if 0.75 * drag <= bank.holds_pa {
                continue;
            }
            let level = self.bed[i] + h;
            for j in [
                (i % w > 0).then(|| i - 1),
                (i % w + 1 < w).then_some(i + 1),
                (i >= w).then(|| i - w),
                (i + w < n).then_some(i + w),
            ]
            .into_iter()
            .flatten()
            {
                let rise = self.ground[j] - self.ground[i];
                // Cobbles armour the bed. Litter covers what is flat.
                if self.manning[j] == self.plan.river
                    || rise < dx * if river { 0.5 * BARE } else { BARE }
                {
                    continue;
                }
                let wet = level.min(self.ground[j]) - self.ground[i];
                let cut = bank
                    .cut(drag, wet, self.roots[j], dx, seconds)
                    .min(self.spare(j));
                if cut > 0. {
                    self.loose[j] = (self.loose[j] - cut).max(0.);
                    self.heap(j, -cut);
                    self.put(j, self.column(j));
                    self.silt[i] += cut;
                    self.moved_m3 += cut * dx * dx;
                }
            }
        }
        let inflow = self.inflow_m3ps + self.runoff_m3ps;
        let solid = GRAINS_KG_M3 * (1. - soil.porosity);
        let share = if inflow > 0. {
            (inflow - self.plan.inflow[0][1]).max(0.) / inflow
        } else {
            0.
        };
        let enters: Vec<f64> = self
            .supply
            .iter()
            .map(|q| q * share * muddy / solid / dx)
            .collect();
        self.gone_m3 -= enters.iter().sum::<f64>() * seconds * dx * dx;
        self.gone_m3 += dx
            * dx
            * banks::carry(
                w,
                dx,
                [&self.film, &self.along, &self.across],
                &mut self.silt,
                &mut self.cloud,
                &enters,
                seconds,
            );
    }

    /// Soil that stands too steep slides one cell down.
    fn slide(&mut self) {
        let Plan {
            columns: w,
            cell_m: dx,
            bank,
            soil,
            ..
        } = self.plan;
        let n = self.ground.len();
        for i in 0..n {
            for j in [
                (i % w + 1 < w).then_some(i + 1),
                (i + w < n).then_some(i + w),
            ]
            .into_iter()
            .flatten()
            {
                let drop = self.ground[i] - self.ground[j];
                if drop.abs() < BARE * dx {
                    continue;
                }
                let (high, low) = if drop > 0. { (i, j) } else { (j, i) };
                // Cobbles lock into one another.
                if self.manning[high] == self.plan.river {
                    continue;
                }
                let drop = drop.abs();
                let table = self.bed[high] - self.soil[high]
                    + ground::table(&soil, self.soil[high], &self.column(high));
                // Water that stands outside presses back on the face.
                let outside = self.ground[low]
                    + if self.film[low] > CARRIES_M {
                        self.film[low]
                    } else {
                        0.
                    };
                let wet = ((table.min(self.ground[high]) - outside) / drop).clamp(0., 1.);
                let fell = bank
                    .slide(drop, self.earth[high], wet, self.roots[high], dx)
                    .min(self.spare(high));
                if fell > 1e-4 {
                    self.loose[high] = (self.loose[high] - fell).max(0.);
                    self.loose[low] += fell;
                    self.heap(high, -fell);
                    self.heap(low, fell);
                    self.put(high, self.column(high));
                    self.put(low, self.column(low));
                    self.moved_m3 += fell * dx * dx;
                }
            }
        }
    }

    /// Trees lose their hold, fall and come to lie. Every second those that stand and
    /// those that lie look at their ground again.
    fn sway(&mut self) {
        let Plan {
            columns: w,
            rows,
            cell_m: dx,
            gravity,
            ..
        } = self.plan;
        let all = self.tick.is_multiple_of(10);
        if let (Some(wind), Some(climate)) = (&mut self.wind, &self.climate) {
            wind.pass(&self.trees, climate, TICK_S);
        }
        let (ground, bed, film) = (&self.ground, &self.bed, &self.film);
        let cell = |v: f64, most: usize| ((v / dx).max(0.) as usize).min(most - 1);
        let mut changed = false;
        let mut thrown = Vec::new();
        let mut falls = Vec::new();
        for (k, t) in self.trees.iter_mut().enumerate() {
            if t.holds {
                if !all {
                    continue;
                }
                let i = cell(t.at[1], rows) * w + cell(t.at[0], w);
                let h = film[i];
                let water = if h > 0.05 {
                    [h, self.along[i] / h, self.across[i] / h]
                } else {
                    [0.; 3]
                };
                let blows = (self.wind.as_ref())
                    .map_or([0.; 2], |v| t.strain(&v.bends[k], v.at(k), gravity));
                t.check(|x, z| lie(ground, w, dx, x, z)[0], water, blows, gravity);
                changed |= !t.holds;
            } else if (t.rate != 0. || all) && !self.felled.contains(&k) {
                let from = (t.lean[0], t.foot);
                let before = (t.lean, t.rate);
                if t.rate == 0. {
                    t.foot = t.foot.min(lie(ground, w, dx, t.at[0], t.at[1])[0]);
                }
                let fell = t.fall(|x, z| lie(bed, w, dx, x, z)[0], gravity, TICK_S);
                changed |= t.rate == 0. && (t.lean[0], t.foot) != from;
                if self.wind.is_some() {
                    // What stops it takes the blow as that of a body that is free.
                    let stops = t.rate == 0.;
                    if stops {
                        t.rate = before.1;
                    }
                    falls.push((k, before.0, stops));
                }
                if self.wind.is_some() && fell && before.1 > 0. {
                    let size = self.plan.shape.size_m;
                    let level = |x: f64, z: f64| {
                        let i = cell(z, rows) * w + cell(x, w);
                        let inside = (0. ..size[0]).contains(&x) && (0. ..size[1]).contains(&z);
                        (inside && film[i] > SPRAYS_M).then(|| [bed[i] + film[i], film[i]])
                    };
                    // The water leaves to both sides of the stem.
                    let aside = Some([t.way[1], t.way[0]]);
                    t.strike(before, 0.5 * dx, level, |at, speed, kg| {
                        thrown.push((at, speed, kg, aside));
                    });
                }
            }
        }
        for (at, speed, kg, aside) in thrown {
            self.throw(at, speed, kg, aside);
        }
        for (k, from, mut stops) in falls {
            let mut t = self.trees[k];
            for i in 0..self.trees.len() {
                let other = &mut self.trees[i];
                let Some(met) = (other.holds).then(|| t.meets(from, other)).flatten() else {
                    continue;
                };
                match t.knock(other, met) {
                    None => changed = true,
                    Some(speed) => {
                        if let Some(wind) = &mut self.wind {
                            wind.bends[i][2] += speed * t.way[0];
                            wind.bends[i][3] += speed * t.way[1];
                        }
                        stops |= met[2] == 1.;
                    }
                }
            }
            self.trees[k] = t;
            if stops {
                self.wood.push(Log::felled(&t));
                self.felled.push(k);
                changed = true;
            }
        }
        if changed {
            self.shade();
        }
    }
    /// Wood lies, rolls and drifts. It meets the ground, stones, stems and other wood.
    fn roll(&mut self, tick: u64) {
        let Plan {
            columns: w,
            rows,
            cell_m: dx,
            gravity,
            ..
        } = self.plan;
        if self.wood.is_empty() {
            return;
        }
        let (ground, bed, film) = (&self.ground, &self.bed, &self.film);
        let (along, across) = (&self.along, &self.across);
        let (stones, trees) = (&self.stones, &self.trees);
        let cell = |v: f64, most: usize| ((v / dx).max(0.) as usize).min(most - 1);
        let world = World {
            ground: |x: f64, z: f64| lie(ground, w, dx, x, z),
            water: |x: f64, z: f64| {
                let i = cell(z, rows) * w + cell(x, w);
                let h = film[i];
                (h > SPRAYS_M).then(|| [bed[i] + h, h, along[i] / h, across[i] / h])
            },
            size: self.plan.shape.size_m,
            gravity,
        };
        let firm = |log: &Log, more: f64| {
            let reach = log.length + more;
            let near = |x: f64, z: f64, wide: f64| {
                (x - log.at[0]).abs() < reach + wide && (z - log.at[2]).abs() < reach + wide
            };
            let balls = (stones.iter().enumerate())
                .filter(|(_, s)| near(s.at[0], s.at[2], s.radius))
                .map(|(k, s)| {
                    let (at, radius) = (s.at, s.radius);
                    (k, Firm::Ball { at, radius })
                });
            let posts = (trees.iter().enumerate())
                .filter(|(_, t)| t.holds && near(t.at[0], t.at[1], t.width))
                .map(|(k, t)| {
                    let at = [t.at[0], t.foot, t.at[1]];
                    let (radius, height) = (0.5 * t.width, t.height);
                    (stones.len() + k, Firm::Post { at, radius, height })
                });
            balls.chain(posts).collect()
        };
        let mut blows: Vec<(usize, [f64; 3])> = Vec::new();
        let mut thrown = Vec::new();
        let (takes, taken) = (&mut self.takes, &mut self.taken);
        let changed = wood::step(
            &mut self.wood,
            &world,
            firm,
            tick,
            TICK_S,
            |blow| match blow {
                Blow::Enters(at, speed, kg) => thrown.push((at, speed, kg)),
                Blow::Drags([x, z], [a, b], [u, v]) => {
                    let i = cell(z, rows) * w + cell(x, w);
                    if takes[i] == [0.; 4] {
                        taken.push(i);
                    }
                    takes[i] = [takes[i][0] + a, takes[i][1] + b, u, v];
                }
                Blow::Hits(k, size) => match blows.iter_mut().find(|b| b.0 == k) {
                    Some(b) => (0..3).for_each(|a| b.1[a] += size[a]),
                    None => blows.push((k, size)),
                },
            },
        );
        for i in std::mem::take(&mut self.taken) {
            let [a, b, u, v] = std::mem::take(&mut self.takes[i]);
            if i % w == 0 || i < w || i % w + 1 == w || i + w >= self.film.len() {
                continue;
            }
            for (row, before, size, speed) in [
                (&mut self.along, i - 1, a, u),
                (&mut self.across, i - w, b, v),
            ] {
                // Half to each side of the cell, and no further than the wood itself goes.
                let more = 0.5 * size / (WATER_KG_M3 * dx * dx);
                let most = speed * self.film[i];
                for j in [i, before] {
                    row[j] = if more > 0. {
                        (row[j] + more).min(most.max(row[j]))
                    } else {
                        (row[j] + more).max(most.min(row[j]))
                    };
                }
            }
        }
        for (k, [x, _, z]) in blows {
            if let Some(s) = self.stones.get_mut(k) {
                // A blow that hardly moves a stone leaves it in its pit.
                let most = 0.3 * s.mass_kg();
                if x * x + z * z > most * most {
                    s.kick(lie(&self.ground, w, dx, s.at[0], s.at[2])[0], [x, z]);
                }
            }
        }
        for (at, speed, kg) in thrown {
            self.throw(at, speed, kg, None);
        }
        let lies = self.wood.len() - self.felled.len();
        for (log, &k) in self.wood[lies..].iter().zip(&self.felled) {
            log.pose(&mut self.trees[k]);
        }
        if changed {
            self.block();
        }
    }
    /// Something drives `kg` of water at a place aside at `speed`: to both sides along a
    /// line, or to all four. What it cannot push away flies up. Volume stays.
    fn throw(&mut self, [x, z]: [f64; 2], speed: f64, kg: f64, aside: Option<[f64; 2]>) {
        let (w, dx) = (self.plan.columns, self.plan.cell_m);
        let (r, c) = ((z / dx) as usize, (x / dx) as usize);
        let i = r * w + c;
        if c == 0 || r == 0 || c + 1 >= w || r + 1 >= self.plan.rows {
            return;
        }
        self.struck[i] = self.struck[i].max(speed);
        let ways = aside.map_or([0.5; 2], |v| v.map(f64::abs));
        // Half of the momentum to each side, spread over a cell of water.
        let q = 0.5 * kg * speed / (WATER_KG_M3 * dx * dx);
        for (k, before) in [(0, i - 1), (1, i - w)] {
            let row = if k == 0 {
                &mut self.along
            } else {
                &mut self.across
            };
            // No water moves faster than what struck it.
            let most = |j: usize| speed * self.film[j];
            row[i] += (q * ways[k]).min(most(i));
            row[before] -= (q * ways[k]).min(most(before));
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
        if self.wind.is_some() {
            for &i in &moved {
                let s = self.stones[i];
                let at = |v: f64, most: usize| ((v / dx).max(0.) as usize).min(most - 1);
                let k = at(s.at[2], rows) * w + at(s.at[0], w);
                let top = self.bed[k] + self.film[k];
                if self.film[k] > SPRAYS_M && before[i][1] > top && s.at[1] <= top {
                    let (speed, kg) = s.strikes();
                    self.throw([s.at[0], s.at[2]], speed, kg, None);
                }
            }
        }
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

    /// Speed at which water breaks in a cell: what struck its ground, or half of that at
    /// which two streams close.
    fn breaks(&self, i: usize) -> f64 {
        let w = self.plan.columns;
        let pace = |j: usize, q: f64| q / self.film[j].max(SPRAYS_M);
        let mut speed = self.struck[i];
        // Water leaves over the last row, so nothing closes there.
        if self.film[i] > SPRAYS_M && !i.is_multiple_of(w) && i >= w && i + w < self.film.len() {
            let x = pace(i - 1, self.along[i - 1]) - pace(i, self.along[i]);
            let z = pace(i - w, self.across[i - w]) - pace(i, self.across[i]);
            speed = speed.max(0.5 * x.max(z));
        }
        speed
    }
    fn stream(&self) -> Stream<'_> {
        Stream {
            columns: self.plan.columns,
            cell_m: self.plan.cell_m,
            depth: &self.film,
            along: &self.along,
            across: &self.across,
        }
    }
    /// Water that breaks turns white, and what stands in the river leaves eddies.
    fn foam(&mut self) {
        if self.wind.is_none() {
            return;
        }
        let (w, dx, g) = (self.plan.columns, self.plan.cell_m, self.plan.gravity);
        let mut froth = std::mem::take(&mut self.froth);
        let cell = |v: f64, most: usize| ((v / dx).max(0.) as usize).min(most - 1);
        let stones = self.stones.iter().filter_map(|s| {
            let i = cell(s.at[2], self.plan.rows) * w + cell(s.at[0], w);
            // The face of a sphere between the ground and the surface, as a square.
            let low = (s.at[1] - s.radius).max(self.ground[i]);
            let high = (s.at[1] + s.radius).min(self.bed[i] + self.film[i]);
            (self.film[i] > 0. && high > low).then_some((i, 1.6 * s.radius * (high - low)))
        });
        // Water that stays whole makes no foam.
        let breaks = |i| {
            let speed = self.breaks(i);
            if splash::leap(speed, g)[0] > 0. {
                speed
            } else {
                0.
            }
        };
        froth.step(&self.stream(), breaks, stones.chain(self.faces()), TICK_S);
        self.froth = froth;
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
        let open = std::mem::take(&mut self.fallen[r]);
        let stores = self.dripped.len() / self.plan.rows;
        let under = self.dripped[r * stores..(r + 1) * stores].to_vec();
        self.dripped[r * stores..(r + 1) * stores].fill(0.);
        for i in r * w..r * w + w {
            let under = under[self.over(i).1 - r * stores];
            let rain = open + (under - open) * self.cover[i];
            let mut column = self.column(i);
            ground::soak(&soil, self.soil[i], &mut column, rain, TURN_S);
            self.put(i, column);
        }
        if let Some(mut climate) = self.climate.take() {
            let mut water: Vec<_> = (r * w..r * w + w).map(|i| self.column(i)).collect();
            let rows = self.plan.rows;
            climate.ground(r, &soil, &mut water, |c| {
                let lean = |a: usize, b: usize, cells: usize| {
                    (self.ground[b] - self.ground[a]) / (cells.max(1) as f64 * dx)
                };
                let (west, east) = (c.saturating_sub(1), (c + 1).min(w - 1));
                let (north, south) = (r.saturating_sub(1), (r + 1).min(rows - 1));
                [
                    lean(r * w + west, r * w + east, east - west),
                    lean(north * w + c, south * w + c, south - north),
                ]
            });
            for (i, column) in (r * w..).zip(water) {
                self.put(i, column);
            }
            self.climate = Some(climate);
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
        self.struck.fill(0.);
        #[cfg(feature = "instruments")]
        let (from, mut turned) = (clock(), 0);
        let rain = self.rain_mm_h / 1000. / 3600. * TICK_S;
        #[cfg(feature = "instruments")]
        {
            self.books.rain += rain * dx * dx * (w * rows) as f64;
        }
        // Crowns fill first. What is more than they hold drips off after a while.
        let mut drips = std::mem::take(&mut self.wet_crowns);
        for wet in &mut drips {
            *wet += rain;
            let drip = (*wet - self.plan.crowns_m).max(0.) * (TICK_S / DRIP_S);
            self.wet_crowns.push(*wet - drip);
            *wet = drip;
        }
        if self.tick.is_multiple_of(TURN)
            && let Some(climate) = &mut self.climate
        {
            climate.look(self.tick / TURN);
            climate.thirst(&self.plan.soil, &self.top);
        }
        let stores = self.dripped.len() / rows;
        for r in 0..rows {
            self.fallen[r] += rain;
            for c in 0..stores {
                self.dripped[r * stores + c] += drips[self.over(r * w + c * (w / stores)).0];
            }
            if r as u64 * TURN / rows as u64 == self.tick % TURN {
                self.turn(r);
                #[cfg(feature = "instruments")]
                {
                    turned += w as u64;
                }
            }
        }
        #[cfg(feature = "instruments")]
        let from = self.time(0, from, turned);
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
        let stems = self.rough();
        let bare: Vec<f64> = stems.iter().map(|s| self.manning[s.0]).collect();
        for &(i, more) in &stems {
            let n = self.manning[i];
            self.manning[i] = (n * n + more).sqrt();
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
        for (&(i, _), &n) in stems.iter().zip(&bare).rev() {
            self.manning[i] = n;
        }
        let Some(left) = left else {
            self.fault = true;
            return Err(format!("SolverFailure at tick {}", self.tick + 1));
        };
        self.outflow_m3ps = left / TICK_S;
        #[cfg(feature = "instruments")]
        let from = self.time(
            1,
            from,
            self.film.iter().filter(|&&h| h > 0.).count() as u64,
        );
        self.tumble();
        #[cfg(feature = "instruments")]
        let from = self.time(2, from, self.moving as u64);
        if self.tick.is_multiple_of(2) {
            self.wash(2. * TICK_S);
        }
        if self.tick.is_multiple_of(10) {
            self.slide();
        }
        #[cfg(feature = "instruments")]
        let from = self.time(3, from, u64::from(self.tick.is_multiple_of(2)));
        self.sway();
        self.roll(self.tick);
        #[cfg(feature = "instruments")]
        let from = self.time(4, from, self.read("treesFalling").unwrap_or(0.) as u64);
        if self.tick.is_multiple_of(climate::BREATH)
            && let Some(climate) = &mut self.climate
        {
            let (wet, most) = (&mut self.wet_crowns, self.plan.crowns_m);
            climate.breathe(
                self.tick,
                self.rain_mm_h > 0.,
                wet,
                most,
                self.wind.is_none(),
            );
            if let Some(wind) = &mut self.wind {
                wind.steps = climate.gather(self.tick, wind.tall);
            }
        }
        if let (Some(wind), Some(climate)) = (&mut self.wind, &mut self.climate)
            && climate.drift(self.tick, wind.steps)
        {
            wind.hear(&self.trees, climate);
        }
        #[cfg(feature = "instruments")]
        self.time(
            5,
            from,
            u64::from(self.tick.is_multiple_of(climate::BREATH)),
        );
        self.foam();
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
        let w = self.plan.columns;
        let above = |i: usize| {
            let (crown, strip) = self.over(i);
            let (open, under) = (self.fallen[i / w], self.dripped[strip]);
            open + (self.wet_crowns[crown] + under - open) * self.cover[i]
        };
        let above = (0..self.film.len()).map(above).sum::<f64>() * area;
        let air = self.climate.as_ref().map_or(0., |c| c.stock(self.tick)[0]);
        sum(&self.film) + sum(&self.top) + sum(&self.sub) + above + air
    }
    /// Every number that decides what comes next, in the order of a save.
    fn numbers(&self, mut take: impl FnMut(f64)) {
        [
            self.rain_mm_h,
            self.inflow_m3ps,
            self.outflow_m3ps,
            self.runoff_m3ps,
        ]
        .into_iter()
        .chain(self.wet_crowns.iter().copied())
        .chain([self.moved_m3, self.gone_m3])
        .for_each(&mut take);
        for row in [&self.supply, &self.fallen, &self.dripped] {
            row.iter().copied().for_each(&mut take);
        }
        for row in self.state() {
            row.iter().copied().for_each(&mut take);
        }
        let stones = self.stones.iter().flat_map(Stone::numbers);
        let trees = self.trees.iter().flat_map(Tree::numbers);
        stones.chain(trees).for_each(&mut take);
        if let Some(wind) = &self.wind {
            wind.numbers().for_each(&mut take);
            let lies = self.wood.len() - self.felled.len();
            self.wood[..lies]
                .iter()
                .flat_map(Log::numbers)
                .for_each(&mut take);
        }
        if let Some(climate) = &self.climate {
            climate
                .state()
                .iter()
                .flat_map(|r| r.0)
                .copied()
                .for_each(&mut take);
            climate.singles().into_iter().for_each(&mut take);
        }
        if self.wind.is_some() {
            let lies = self.wood.len() - self.felled.len();
            for (log, &k) in self.wood[lies..].iter().zip(&self.felled) {
                take(k as f64);
                log.numbers().into_iter().for_each(&mut take);
            }
            take(self.felled.len() as f64);
        }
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
            &self.loose,
            &self.silt,
            &self.lift,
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
                        let cut = (depth * (1. - far * far)).min(self.spare(i));
                        if self.film[i] > SPRAYS_M {
                            // The water above falls after the ground.
                            let fell = (2. * self.plan.gravity * cut).sqrt();
                            self.struck[i] = self.struck[i].max(fell);
                        }
                        self.loose[i] = (self.loose[i] - cut).max(0.);
                        self.heap(i, -cut);
                        self.gone_m3 += cut * dx * dx;
                        self.lay(std::iter::once(i));
                        self.put(i, self.column(i));
                    }
                }
            }
            // The nearest stone or wood within reach takes an impulse. A buried stone
            // keeps still.
            ("push", &[x, z, east, south])
                if values.iter().all(|v| v.is_finite()) && east * east + south * south <= 1e12 =>
            {
                let far = |s: &Stone| {
                    let (a, b) = (s.at[0] - x, s.at[2] - z);
                    (a * a + b * b).sqrt() - s.radius
                };
                let near = (0..self.stones.len())
                    .min_by(|&a, &b| far(&self.stones[a]).total_cmp(&far(&self.stones[b])))
                    .filter(|&i| far(&self.stones[i]) < 0.5);
                let gap = near.map_or(0.5, |i| far(&self.stones[i]));
                let (w, dx) = (self.plan.columns, self.plan.cell_m);
                // At the height of the wood there, as if seen from above.
                let away = |l: &Log| l.far([x, l.above(x, z), z]);
                let wood = (0..self.wood.len())
                    .filter(|&i| !self.wood[i].left() && away(&self.wood[i]) < gap)
                    .min_by(|&a, &b| away(&self.wood[a]).total_cmp(&away(&self.wood[b])));
                if let Some(i) = wood {
                    let log = &mut self.wood[i];
                    log.push([x, log.above(x, z), z], [east, south]);
                    self.block();
                    #[cfg(feature = "instruments")]
                    self.books
                        .acts
                        .push((self.tick, name.into(), values.to_vec()));
                    return Ok(());
                }
                let near = near.ok_or_else(wrong)?;
                let at = self.stones[near].at;
                let under = lie(&self.ground, w, dx, at[0], at[2])[0];
                self.stones[near].kick(under, [east, south]);
            }
            // A hand presses the plants at a place aside: sine of the angle along x and z.
            ("brush", &[x, z, east, south])
                if x.is_finite() && z.is_finite() && east * east + south * south <= 1. =>
            {
                let wind = self.wind.as_mut().ok_or_else(wrong)?;
                wind.press([x, z], [east, south]);
            }
            // Wind over the forest, m/s along x and z, until another act.
            ("wind", &[east, south])
                if self.climate.is_some()
                    && (east * east + south * south).sqrt()
                        <= if self.wind.is_some() {
                            climate::STORM
                        } else {
                            climate::MOST_WIND
                        } =>
            {
                if let Some(climate) = &mut self.climate {
                    climate.blow(east, south);
                }
            }
            // A stone of `kg` thrown into the water at `speed`, m/s. It is not kept.
            ("toss", &[x, z, kg, speed])
                if self.wind.is_some()
                    && (0. ..self.plan.shape.size_m[0]).contains(&x)
                    && (0. ..self.plan.shape.size_m[1]).contains(&z)
                    && (0. ..=100.).contains(&kg)
                    && (0. ..=30.).contains(&speed) =>
            {
                let dx = self.plan.cell_m;
                let i = (z / dx) as usize * self.plan.columns + (x / dx) as usize;
                if self.film[i] <= SPRAYS_M {
                    return Err(wrong());
                }
                let (speed, water) = stones::strikes(kg, speed);
                self.throw([x, z], speed, water, None);
            }
            // Cut the nearest standing tree within reach. It falls to that side.
            ("fell", &[x, z, east, south])
                if values.iter().all(|v| v.is_finite()) && (east != 0. || south != 0.) =>
            {
                let far = |t: &Tree| {
                    let (a, b) = (t.at[0] - x, t.at[1] - z);
                    a * a + b * b
                };
                let near = self.trees.iter_mut().filter(|t| t.holds && far(t) < 1.);
                let tree = near
                    .min_by(|a, b| far(a).total_cmp(&far(b)))
                    .ok_or_else(wrong)?;
                let long = (east * east + south * south).sqrt();
                tree.fell([east / long, south / long]);
                self.shade();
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
            "splashes" => landings(self.rain_mm_h, SPLASH_MM)?,
            "inflow" => self.inflow_m3ps + self.runoff_m3ps,
            "runoff" => self.runoff_m3ps,
            "outflow" => self.outflow_m3ps,
            "surfaceWater" => self.film.iter().sum::<f64>() * area,
            "drip" => {
                let drips = |wet: &f64| (wet - self.plan.crowns_m).max(0.) / DRIP_S;
                let sum: f64 = self.wet_crowns.iter().map(drips).sum();
                sum / self.wet_crowns.len() as f64 * 1000. * 3600.
            }
            "hour" => {
                let c = self.climate.as_ref()?;
                (c.start() + self.tick as f64 * TICK_S / 3600.).rem_euclid(24.)
            }
            "cloud" => self.climate.as_ref()?.cloud(),
            "sunUp" => self.climate.as_ref()?.sun[1],
            "sunEast" => self.climate.as_ref()?.sun[0],
            "sunSouth" => self.climate.as_ref()?.sun[2],
            "sunlight" => self.climate.as_ref()?.light()[0],
            "skylight" => self.climate.as_ref()?.light()[1],
            "mist" => self.climate.as_ref()?.mist_kg(),
            "treesStanding" => self.trees.iter().filter(|t| t.holds).count() as f64,
            "treesFalling" => self
                .trees
                .iter()
                .filter(|t| !t.holds && t.rate != 0.)
                .count() as f64,
            "soilMoved" => self.moved_m3,
            "soilGone" => self.gone_m3,
            "woodMoving" => {
                self.wind.as_ref()?;
                self.wood.iter().filter(|l| !l.rests()).count() as f64
            }
            "stonesMoving" => self.moving as f64,
            "groundWater" => (self.top.iter().sum::<f64>() + self.sub.iter().sum::<f64>()) * area,
            _ => return self.seen(name),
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
            "spray" => (0..n)
                .flat_map(|i| splash::leap(self.breaks(i), self.plan.gravity))
                .map(|v| v as f32)
                .collect(),
            "foam" => {
                self.wind.as_ref()?;
                let stream = self.stream();
                let air = |i: usize| self.froth.air.get(i).copied().unwrap_or(0.);
                (0..n)
                    .flat_map(|i| [air(i), self.froth.unrest(&stream, i)])
                    .map(|v| v as f32)
                    .collect()
            }
            "table" => (0..n)
                .map(|i| {
                    let deep = self.soil[i];
                    (self.bed[i] - deep + ground::table(soil, deep, &self.column(i))) as f32
                })
                .collect(),
            "ground" => self.ground.iter().map(|&v| v as f32).collect(),
            "silt" => {
                let solid = GRAINS_KG_M3 * (1. - soil.porosity);
                (0..n)
                    .map(|i| {
                        let h = self.film[i];
                        if h < CARRIES_M {
                            0.
                        } else {
                            (self.silt[i] * solid / h) as f32
                        }
                    })
                    .collect()
            }
            "trees" => self
                .trees
                .iter()
                .flat_map(|t| {
                    let holds = f64::from(t.holds);
                    let size = [t.at[0], t.foot, t.at[1], t.height, t.width];
                    size.into_iter().chain(t.lean).chain(t.way).chain([holds])
                })
                .map(|v| v as f32)
                .collect(),
            "wood" => {
                self.wind.as_ref()?;
                self.wood[..self.wood.len() - self.felled.len()]
                    .iter()
                    .flat_map(|l| l.at.into_iter().chain(l.along).chain([l.length, l.width]))
                    .map(|v| v as f32)
                    .collect()
            }
            "sway" => self.wind.as_ref()?.sway(&self.trees),
            "grass" => self.wind.as_ref()?.grass(self.climate.as_ref()?),
            "pressed" => self.wind.as_ref()?.pressed(),
            "wind" => self.wind.as_ref()?.between(self.climate.as_ref()?),
            "cover" => {
                self.wind.as_ref()?;
                self.cover.iter().map(|&v| v as f32).collect()
            }
            "drops" => {
                let mut all = shower(self.rain_mm_h, SIZES)?;
                all.splice(2..2, self.drips()?);
                all.into_iter().map(|v| v as f32).collect()
            }
            "stones" => self
                .stones
                .iter()
                .flat_map(|s| {
                    let rest = [s.radius, s.mass_kg()];
                    s.at.into_iter().chain(rest).chain(s.turn)
                })
                .map(|v| v as f32)
                .collect(),
            "air" => {
                let c = self.climate.as_ref()?;
                (0..c.w * c.rows * c.layers)
                    .flat_map(|i| {
                        let [u, v, up] = c.air.speed(&c.room(), i);
                        let mist = c.air.parts[5][i] * physz_core::light::AIR * 1000.;
                        [u, up, v, c.celsius(i), c.humidity(i), mist]
                    })
                    .map(|v| v as f32)
                    .collect()
            }
            "shade" => {
                let c = self.climate.as_ref()?;
                c.beam
                    .iter()
                    .zip(&c.open)
                    .flat_map(|(b, o)| [*b as f32, *o as f32])
                    .collect()
            }
            "warmth" => {
                let c = self.climate.as_ref()?;
                c.warm
                    .iter()
                    .map(|k| (k - physz_core::light::ZERO_C) as f32)
                    .collect()
            }
            _ => return self.sight(name),
        })
    }
    /// Drips from the crowns: number in a cubic metre, width, mm, and speed, m/s.
    fn drips(&self) -> Option<[f64; 3]> {
        let high = DRIPS_FROM * self.wind.as_ref()?.tall;
        let falls = dripped(DRIP_MM, high, self.plan.gravity)?;
        // As many a cubic metre as carry down what the crowns lose.
        let litres = self.read("drip")? / 3600.;
        let drop = std::f64::consts::PI / 6. * DRIP_MM * DRIP_MM * DRIP_MM * 1e-6;
        Some([litres / drop / falls, DRIP_MM, falls])
    }

    /// What this universe holds, its laws, and what it leaves out.
    pub fn about(&self) -> String {
        let field = |name: &str, unit: &str, holds: &str| json!({ "name": name, "unit": unit, "holds": holds });
        let mut all = json!({
            "universe": self.plan.name,
            "matter": ["water on the ground", "water in topsoil and subsoil", "soil", "stones", "trees"],
            "space": {
                "cells": [self.plan.columns, self.plan.rows],
                "cellM": self.plan.cell_m,
                "seed": self.plan.shape.seed,
                "axes": "x east, z downstream, y up, metres",
            },
            "time": { "tickS": TICK_S, "surfaceWaterS": TICK_S, "groundS": TURN_S },
            "laws": [
                { "law": "Shallow water with Manning friction", "source": "Stelling and Duinmeijer 2003", "limits": "One speed per depth. No waves below two cells or turbulence. At most 64 steps per tick. Spray is read from the flow and from holes dug in it, and takes no water. Stones and trees that fall in throw none up." },
                { "law": "Infiltration", "source": "Green and Ampt 1911", "limits": "One front in the topsoil. With steps of a minute the first nine minutes take in about 6% too little." },
                { "law": "Drainage of the topsoil", "source": "Clapp and Hornberger 1978", "limits": "One kind of soil. No roots, cracks or burrows." },
                { "law": "Runoff from the catchment above", "source": "Rational method with one linear store", "limits": "A fixed share of the rain runs off, wet or dry before. No flood wave." },
                { "law": "Ground water", "source": "Darcy 1856, Dupuit 1863", "limits": "Flat flow above tight rock. Water that passes the topsoil joins it at once." },
                { "law": "Stones that water, slope and pushes move", "source": "Forces of Costa 1983, contacts of rolling spheres", "limits": "Forces and contacts of spheres. Water loses no momentum to a moving stone. A stone narrower than half a cell gives the bed no shape. Pebbles below 16 cm are part of the bed." },
                { "law": "Banks that water cuts and that slide", "source": "Excess shear, after Partheniades 1965. Limit of a slope with pore water and cohesion", "limits": "One kind of soil. The cobbles of the river bed never move. Slides go from cell to cell at once. The cloud of soil does not make the water heavier." },
                { "law": "Trees that stand and fall", "source": "Turning moment against stem mass", "limits": "Stiff stems on round plates of roots. No wind. A falling tree passes through others. Water does not lift or carry stems." },
                { "law": "Rain on the crowns", "source": "One store that drips when it is full", "limits": "Without sun and air the crowns never dry." },
            ],
            "outside": ["rain", "river inflow without rain"],
            "reads": [
                field("time", "s", "since the beginning"),
                field("rain", "mm/h", ""),
                field("splashes", "1/m2/s", "drops over 2 mm that land on open ground"),
                field("inflow", "m3/s", "over the first row, with the runoff"),
                field("runoff", "m3/s", "from the catchment above the first row"),
                field("outflow", "m3/s", "over the last row"),
                field("surfaceWater", "m3", ""),
                field("stonesMoving", "1", "in the last tick"),
                field("treesStanding", "1", ""),
                field("treesFalling", "1", ""),
                field("drip", "mm/h", "from the crowns"),
                field("soilMoved", "m3", "that slid or that water took from banks"),
                field("soilGone", "m3", "that left the forest, less what came in"),
                field("groundWater", "m3", ""),
            ],
            "fields": [
                field("bed", "m", "height of the ground with the mean height of the stones on it"),
                field("ground", "m", "height of the ground without stones"),
                field("flow", "m, m/s, m/s, 1", "depth, speed along x, speed along z, saturation of the topsoil"),
                field("spray", "m, s", "height that the fastest drops reach where water breaks in this tick, and their time in the air"),
                field("table", "m", "height of the ground water"),
                field("silt", "kg/m3", "soil in the water"),
                field("trees", "m, 1", "foot x, y, z, height, width of the stem, sine and cosine of its lean, way it leans along x and z, 1 while its roots hold"),
                field("stones", "m, kg, 1", "middle x, y, z, radius, mass, and turn as a quaternion x, y, z, w of each"),
            ],
            "acts": { "rain": ["mm/h"], "inflow": ["m3/s"], "dig": ["x m", "z m", "radius m", "depth m"], "push": ["x m", "z m", "along x N s", "along z N s"], "fell": ["x m", "z m", "towards x", "towards z"] },
            "notModelled": ["sun, air and evaporation", "growth, animals and soil life", "wind", "snow, ice and fire"],
        });
        if let Some(c) = &self.climate {
            all["sight"] = self.optics();
            let law = |law: &str, source: &str, limits: &str| json!({ "law": law, "source": source, "limits": limits });
            let more = |all: &mut Value, key: &str, rows: Vec<Value>| {
                if let Some(list) = all[key].as_array_mut() {
                    list.extend(rows);
                }
            };
            all["matter"] = json!([
                "water on the ground",
                "water in topsoil and subsoil",
                "soil",
                "stones",
                "trees",
                "leaves",
                "air",
                "vapour",
                "mist"
            ]);
            all["space"]["air"] = json!([c.w, c.layers, c.rows]);
            all["space"]["airCellM"] = json!(c.room().cell_m);
            all["time"]["airS"] = json!(climate::BREATH as f64 * TICK_S);
            all["laws"][8]["limits"] =
                json!("They dry into the air. Mist that drifts through leaves does not wet them.");
            more(
                &mut all,
                "laws",
                vec![
                    law(
                        "Sun, sky and shade of crowns and hills",
                        "Beer's law in upright spheroids. Liu and Jordan 1960, Kasten and Czeplak 1980, Brunt 1932",
                        "Looked at once a minute. Shadows of trees fall on level ground, hills are as wide as a cell of air. A sun lower than 6 degrees shines like the sky. Light that a leaf throws back leaves the forest. Fallen crowns give no shade.",
                    ),
                    law(
                        "Air that flows, mixes and rises",
                        "Incompressible flow with buoyancy. Eddies after Smagorinsky 1963 and Lilly 1962, drag of leaves",
                        "Eddies smaller than a cell are a mean. The sides wrap around, so the land beyond is the same forest. The fall of the valley drives no wind. The air above the lid is given.",
                    ),
                    law(
                        "Balance of leaves and ground",
                        "Penman 1948 with one resistance of leaves and one of litter. Ground after Bhumralkar 1975",
                        "One warmth for all leaves in a cell of air. Warm radiation goes straight up and down, and clear air takes none of it. The river keeps the warmth it came with. Rain has no warmth.",
                    ),
                    law(
                        "Mist",
                        "Vapour beyond what air can hold, after Magnus. Drops sink after Stokes",
                        "One number of drops everywhere. All of a cell is in mist or none. Mist scatters sunlight but does not take it in.",
                    ),
                ],
            );
            all["outside"] = json!([
                "rain",
                "river inflow without rain",
                "sun",
                "warmth, vapour, wind and cloud above the lid",
                "warmth of the river"
            ]);
            more(
                &mut all,
                "reads",
                vec![
                    field("hour", "h", "solar time"),
                    field(
                        "sunUp",
                        "1",
                        "height of the sun as a sine, with sunEast and sunSouth",
                    ),
                    field("sunEast", "1", ""),
                    field("sunSouth", "1", ""),
                    field("sunlight", "W/m2", "beam on flat open ground"),
                    field("skylight", "W/m2", "from the sky on flat open ground"),
                    field("cloud", "1", "share of the sky"),
                    field("mist", "kg", "water in the air as drops"),
                    field("warmthUnder", "C", "mean of the lowest air"),
                    field("warmthOver", "C", "mean of the air 48 m up"),
                    field(
                        "breezeEast",
                        "m/s",
                        "mean of the lowest air, with breezeSouth",
                    ),
                    field("breezeSouth", "m/s", ""),
                    field("haze", "1/m", "loss of sight in air without mist"),
                    field("pelt", "1", "rain against a downpour of 80 mm/h, at most 1"),
                ],
            );
            more(
                &mut all,
                "fields",
                vec![
                    field(
                        "air",
                        "m/s, C, 1, g/m3",
                        "speed along x, up and along z, warmth, share of the vapour it can hold, mist. Columns, then rows, then layers from the ground up",
                    ),
                    field(
                        "shade",
                        "1",
                        "share of the beam and of the light of the sky that reaches the ground",
                    ),
                    field("warmth", "C", "of the ground"),
                    field(
                        "light",
                        "W/m2, 1",
                        "beam above the mist and below it, facing the sun. Light from everywhere above and below. Red, green and blue of the beam",
                    ),
                    field(
                        "veil",
                        "1/m, 1",
                        "of each cell of air: light that a metre of its mist takes, and how much mist lies between its middle and the sun",
                    ),
                    field("damp", "1", "how wet the ground looks"),
                ],
            );
            if self.wind.is_some() {
                all["laws"][0]["limits"] = json!(
                    "One speed per depth. No waves below two cells or turbulence. At most 64 steps per tick. Spray takes no water. A stone that a visitor throws leaves its push and is gone."
                );
                all["laws"][7]["limits"] = json!(
                    "Stiff stems on round plates of roots. A falling stem that strikes another tears it out or stops at it, and brushes crowns aside. No stem breaks."
                );
                more(
                    &mut all,
                    "laws",
                    vec![
                        law(
                            "Trees and grass that bend in the wind",
                            "Uniform cantilever in its first mode, stiffness after Jackson 2019, crown drag after Rudnicki 2004",
                            "One way to bend per stem. Limbs and grass follow the wind of the moment. The crown takes nothing from the wind beyond what the leaves of the air do.",
                        ),
                        law(
                            "Gusts",
                            "Eddies over plants after Raupach 1996, carried as a frozen pattern",
                            "Eight waves. How strong they are is chosen: half of the mean wind along it and 0.4 across. A wind that somebody sets arrives in the time that it needs to cross the forest.",
                        ),
                        law(
                            "Water that something falls into",
                            "Momentum shared with the water driven aside, von Karman 1929",
                            "The stem and three rows of limbs in parts of half a cell. Drops fly as high as their energy lets them, without drag.",
                        ),
                        law(
                            "Wood that lies, rolls, floats and drifts",
                            "Stiff straight rods with weight, buoyancy, drag across and along, and contacts with friction",
                            "Logs, branches and trees that came down. They do not break, bend, rot or soak, nor spin about their own axis. Water that drags wood or its limbs along gives up as much momentum, and flows around and through what rests. Limbs fold in it and do not break. Stones and standing trees stop it. A hard blow moves a stone but fells no tree.",
                        ),
                        law(
                            "Foam and eddies",
                            "Carried by the flow. Eddies made by drag and lost as in the k-epsilon model",
                            "For pictures only: they act on nothing and are not in a save. Foam lasts two seconds and is full where water meets at 2.2 m/s, both by eye.",
                        ),
                    ],
                );
                more(
                    &mut all,
                    "fields",
                    vec![
                        field(
                            "sway",
                            "m, 1",
                            "of each tree: how far its top is from upright along x and z, and how far the tips of its limbs bend as a share of their length",
                        ),
                        field(
                            "wood",
                            "m, 1",
                            "of each log and branch: middle x, y, z, way to its thin end x, y, z, length, width. Trees that came down are in trees",
                        ),
                        field(
                            "foam",
                            "1",
                            "share of the water that is white, and speed of its eddies against the two together",
                        ),
                        field(
                            "grass",
                            "1",
                            "sine of the angle at which grass leans along x and z, for each column of air",
                        ),
                        field(
                            "pressed",
                            "m, 1",
                            "x, z of each place where a hand pressed the plants, and how far they still lean there as a sine along x and z",
                        ),
                        field(
                            "wind",
                            "m/s",
                            "along x and z with its gusts, between the crowns, for each column of air",
                        ),
                        field("cover", "1", "share of the rain that crowns catch"),
                        field(
                            "through",
                            "1",
                            "share of the drops over 1 mm that pass the crowns",
                        ),
                        field(
                            "sheets",
                            "1",
                            "how gusts crowd the rain over each column of air",
                        ),
                        field(
                            "slants",
                            "1",
                            "way along x and z of the middle drop for each metre it falls. Then of drips and the 16 drops: slant against that one, and size of the splash",
                        ),
                        field(
                            "broken",
                            "1",
                            "how far fast water and eddies break the surface, up to 1.3",
                        ),
                        field(
                            "drops",
                            "1/m3, 1/m, mm, m/s",
                            "rain drops over 1 mm in open air, light that a metre of rain takes, then drips from crowns: number, width, speed. Then width and speed of 16 rain drops of equal number",
                        ),
                    ],
                );
                more(
                    &mut all,
                    "reads",
                    vec![field(
                        "woodMoving",
                        "1",
                        "logs, branches and fallen trees under way",
                    )],
                );
                all["acts"]["toss"] = json!(["x m", "z m", "kg", "m/s"]);
                all["acts"]["brush"] = json!(["x m", "z m", "sine along x", "sine along z"]);
            }
            all["acts"]["wind"] = json!(["along x m/s", "along z m/s"]);
            all["notModelled"] = json!([
                "growth, animals and soil life",
                if self.wind.is_some() {
                    "drops with drag"
                } else {
                    "wind that bends or fells trees"
                },
                "snow, ice and fire",
                "weather made inside the forest"
            ]);
        }
        all.to_string()
    }

    /// The air of this moment as the `morning` of a description.
    pub fn morning(&self) -> Option<String> {
        self.climate.as_ref().map(Climate::morning)
    }

    /// The whole state at this tick. `load` continues to the same history.
    pub fn save(&self) -> Result<Vec<u8>, String> {
        if self.fault {
            return Err("SolverFailure: there is no whole state to save".into());
        }
        let mut out = self.plan.name.as_bytes().to_vec();
        out.extend(self.plan.print.to_le_bytes());
        out.extend(self.tick.to_le_bytes());
        self.numbers(|v| out.extend(v.to_le_bytes()));
        Ok(out)
    }

    /// Continue from a state saved from the same description. A state that does
    /// not fit changes nothing.
    pub fn load(&mut self, state: &[u8]) -> Result<(), String> {
        let wrong = "InvalidState";
        let body = state.strip_prefix(self.plan.name.as_bytes()).ok_or(wrong)?;
        let (words, rest) = body.as_chunks::<8>();
        let (w, n) = (self.plan.columns, self.bed.len());
        let wet = 4 + self.wet_crowns.len();
        let head = wet + 2 + w + self.plan.rows + self.dripped.len();
        let climate = self.climate.as_ref().map_or(0, |c| {
            climate::SINGLES + c.state().iter().map(|r| r.0.len()).sum::<usize>()
        });
        let lies = self.wood.len() - self.felled.len();
        let windy = (self.wind.as_ref()).map_or(0, |v| {
            wind::SINGLES + wind::NUMBERS * v.bends.len() + wood::NUMBERS * lies
        });
        // Trees that came down follow at the end, and last their count.
        let down = match (&self.wind, words.last()) {
            (Some(_), Some(b)) => f64::from_le_bytes(*b),
            _ => 0.,
        };
        if !(0. ..=self.trees.len() as f64).contains(&down) || down.fract() != 0. {
            return Err(wrong.into());
        }
        let fallen = (1 + wood::NUMBERS) * down as usize;
        let tail = fallen + usize::from(self.wind.is_some());
        if !rest.is_empty()
            || words.len()
                != 2 + head
                    + ROWS * n
                    + stones::NUMBERS * self.stones.len()
                    + trees::NUMBERS * self.trees.len()
                    + windy
                    + climate
                    + tail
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
            || numbers[2..=wet]
                .iter()
                .chain(&numbers[wet + 2..head])
                .any(|&v| v < 0.)
            || rows[n..2 * n].iter().any(|&v| v <= top)
            || rows[2 * n..5 * n]
                .iter()
                .chain(&rows[7 * n..])
                .any(|&v| v < 0.)
        {
            return Err(wrong.into());
        }
        let (stones, trees) = stones.split_at(stones::NUMBERS * self.stones.len());
        let (trees, sky) = trees.split_at(trees::NUMBERS * self.trees.len());
        let (blown, sky) = sky.split_at(windy);
        let (sky, last) = sky.split_at(climate);
        let (blown, laid) =
            blown.split_at(windy - if windy > 0 { wood::NUMBERS * lies } else { 0 });
        let mut grown = self.trees.clone();
        for (k, row) in trees.chunks_exact(trees::NUMBERS).enumerate() {
            grown[k].at = self.homes[k];
            grown[k].load(row).ok_or(wrong)?;
        }
        let mut logs = self.wood[..lies].to_vec();
        for (log, row) in logs.iter_mut().zip(laid.chunks_exact(wood::NUMBERS)) {
            log.load(row).ok_or(wrong)?;
        }
        let mut felled = Vec::new();
        for row in last[..fallen].chunks_exact(1 + wood::NUMBERS) {
            let k = row[0] as usize;
            let tree = grown.get_mut(k).filter(|t| !t.holds).ok_or(wrong)?;
            if row[0] != k as f64 || felled.contains(&k) {
                return Err(wrong.into());
            }
            let mut log = Log::felled(tree);
            log.load(&row[1..]).ok_or(wrong)?;
            log.pose(tree);
            felled.push(k);
            logs.push(log);
        }
        let size = self.plan.shape.size_m;
        let stones: Option<Vec<Stone>> = stones
            .chunks_exact(stones::NUMBERS)
            .zip(&self.stones)
            .map(|(row, s)| Stone::from(s.radius, row, size))
            .collect();
        let stones = stones.ok_or(wrong)?;
        let blown = (self.wind.as_ref())
            .map(|wind| wind.read(blown).ok_or(wrong))
            .transpose()?;
        if let Some(climate) = &mut self.climate {
            climate.load(sky).ok_or(wrong)?;
            climate.minute = tick.saturating_sub(1) / TURN;
        }
        self.stones = stones;
        self.trees = grown;
        (self.wood, self.felled) = (logs, felled);
        self.tick = tick;
        [
            self.rain_mm_h,
            self.inflow_m3ps,
            self.outflow_m3ps,
            self.runoff_m3ps,
        ] = [numbers[0], numbers[1], numbers[2], numbers[3]];
        self.wet_crowns.copy_from_slice(&numbers[4..wet]);
        [self.moved_m3, self.gone_m3] = [numbers[wet], numbers[wet + 1]];
        self.supply.copy_from_slice(&numbers[wet + 2..wet + 2 + w]);
        let (fallen, dripped) = numbers[wet + 2 + w..head].split_at(self.plan.rows);
        self.fallen.copy_from_slice(fallen);
        self.dripped.copy_from_slice(dripped);
        for (to, from) in [
            &mut self.ground,
            &mut self.earth,
            &mut self.film,
            &mut self.top,
            &mut self.sub,
            &mut self.along,
            &mut self.across,
            &mut self.loose,
            &mut self.silt,
            &mut self.lift,
        ]
        .into_iter()
        .zip(rows.chunks_exact(n))
        {
            to.copy_from_slice(from);
        }
        (0..n).for_each(|i| self.heap(i, 0.));
        // The cover is known anew, so nothing falls from crowns that are gone.
        let film = self.film.clone();
        self.shade();
        self.film = film;
        if let (Some(wind), Some(blown), Some(climate)) = (&mut self.wind, blown, &self.climate) {
            wind.load(blown, climate);
        }
        self.moving = self.stones.iter().filter(|s| !s.rests()).count();
        self.fault = false;
        self.froth.clear();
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
        let tick = self.tick;
        let warm = self.climate.as_mut().map_or(0., |c| {
            (c.came, c.rose) = (0., 0.);
            c.stock(tick)[1]
        });
        self.books = Books {
            begun: self.water(),
            warm,
            digests: vec![self.digest()],
            saves: vec![(self.tick, [0.; 6], state)],
            apart: TURN,
            ..Books::default()
        };
    }

    /// FNV over the numbers of the state.
    fn digest(&self) -> u64 {
        let mut hash = 0xcbf2_9ce4_8422_2325;
        self.numbers(|v| hash = (hash ^ v.to_bits()).wrapping_mul(0x100_0000_01b3));
        hash
    }

    /// Book what a law took since `from`, and start the clock of the next one.
    fn time(
        &mut self,
        law: usize,
        from: Option<std::time::Instant>,
        events: u64,
    ) -> Option<std::time::Instant> {
        let (seconds, count) = &mut self.books.laws[law];
        *seconds += from.map_or(0., |t| t.elapsed().as_secs_f64());
        *count += events;
        clock()
    }

    fn keep(&mut self) {
        self.books.digests.push(self.digest());
        if !self.tick.is_multiple_of(self.books.apart) {
            return;
        }
        let Ok(state) = self.save() else { return };
        let b = &self.books;
        let [came, rose] = self.climate.as_ref().map_or([0.; 2], |c| [c.came, c.rose]);
        let sums = [b.rain, b.inflow, b.outflow, b.seepage, came, rose];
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
        let rose = self.climate.as_ref().map_or(0., |c| c.rose);
        self.water() - b.begun - b.rain - b.inflow + b.outflow + b.seepage + rose
    }

    /// Warmth that the books cannot explain, and warmth that came over the edge, J.
    pub fn warmth(&self) -> Option<[f64; 2]> {
        let c = self.climate.as_ref()?;
        Some([c.stock(self.tick)[1] - self.books.warm - c.came, c.came])
    }
    /// J/m² of light and warm radiation that ground under crowns kept and that the forest
    /// kept, and m³ of vapour from the ground and the river and m³ of water that left
    /// through the lid, since the forest was opened.
    pub fn kept(&self) -> Option<[f64; 4]> {
        let c = self.climate.as_ref()?;
        Some([c.kept[0], c.kept[1], c.kept[2], c.rose])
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
        (self.books.begun, self.books.warm) = (kept.begun, kept.warm);
        if let Some(c) = &mut self.climate {
            (c.came, c.rose) = (sums[4], sums[5]);
        }
        [
            self.books.rain,
            self.books.inflow,
            self.books.outflow,
            self.books.seepage,
        ] = [sums[0], sums[1], sums[2], sums[3]];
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
        // Time spent stays spent. The digests end at the tick that is now.
        let first = kept.saves[0].0;
        kept.digests.truncate((to - first) as usize + 1);
        self.books.digests = kept.digests;
        self.books.laws = kept.laws;
        self.books.saves = kept.saves;
        self.books.acts = kept.acts;
        self.books.apart = kept.apart;
        Ok(())
    }
}
