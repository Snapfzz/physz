// Receive JS numbers before WASM can truncate or wrap them. Pass invalid
// rates through the zero-Hz rejection path so staging discards pending work.
fn motion_rate(hz: f64) -> u32 {
    let rate = hz as u32;
    if f64::from(rate) == hz { rate } else { 0 }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[derive(Default)]
pub struct SupportGraph(physz_core::mechanics::Supports);

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl SupportGraph {
    pub fn empty() -> Self {
        Self::default()
    }

    pub fn connect(&mut self, a: u32, b: u32, limit: f64) -> Result<usize, String> {
        self.0
            .connect(a, b, limit)
            .map_err(|_| "Invalid link".into())
    }

    pub fn hit(&mut self, id: usize, x: f64, y: f64, z: f64) -> Result<bool, String> {
        self.0
            .apply_impulse(id, [x, y, z])
            .map(|event| event.is_some())
            .map_err(|_| "Invalid impulse".into())
    }

    pub fn supported(&self, body: u32, anchors: &[u32]) -> bool {
        self.0.supported(body, anchors)
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn mass_properties(
    shape: u32,
    x: f64,
    y: f64,
    z: f64,
    source: u32,
    value: f64,
    spin: bool,
) -> Result<Vec<f64>, String> {
    Ok(physz_core::mass::properties(shape, [x, y, z], source, value, spin)?.to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn thermal_properties(
    unit: u32,
    t: f64,
    source: u32,
    value: f64,
    mass: f64,
) -> Result<Vec<f64>, String> {
    Ok(physz_thermal::properties(unit, t, source, value, mass)?.to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn thermal_pair(a: f64, b: f64, ca: f64, cb: f64, g: f64, hz: f64) -> Result<Vec<f64>, String> {
    let hz = std::num::NonZeroU32::new(motion_rate(hz)).ok_or("Invalid frequency")?;
    Ok(physz_thermal::step_pair([a, b], [ca, cb], g, hz)
        .ok_or("Invalid thermal pair")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn flight_step(state: &mut [f64], acceleration: f64, hz: f64) -> Result<(), String> {
    let input = state
        .as_ref()
        .try_into()
        .map_err(|_| "Invalid flight state length")?;
    let next = physz_core::flight::step(input, acceleration, motion_rate(hz))
        .ok_or("Invalid flight step")?;
    state.copy_from_slice(&next);
    Ok(())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn dispatch(hz: u32, limit: u32, fraction: f64, seconds: f64) -> Result<Vec<f64>, String> {
    Ok(physz_core::clock::plan(hz, limit, fraction, seconds)
        .ok_or("Invalid clock")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn schedule(count: u32, graph: &[u8]) -> Result<Vec<u32>, String> {
    physz_core::modules::try_schedule(count as usize, graph)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn registry_edit(serial: u32, words: &[u32]) -> Result<Vec<u32>, String> {
    physz_core::registry::transact(serial, words)
        .ok_or_else(|| "Invalid registry transaction".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn contact_step(data: &mut [f64], hz: f64, limit: f64) -> Result<(), String> {
    contact_step_accelerated(data, hz, limit, 0.)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn contact_step_accelerated(
    data: &mut [f64],
    hz: f64,
    limit: f64,
    acceleration_y: f64,
) -> Result<(), String> {
    if f64::from(motion_rate(limit)) != limit {
        return Err("Invalid contact limit".into());
    }
    physz_core::spatial::ContactExchange::step_rows_accelerated(
        data,
        motion_rate(hz),
        limit as u32,
        acceleration_y,
    )
    .ok_or_else(|| "Invalid contact step".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn flight_batch(data: &mut [f64], hz: f64) -> Result<(), String> {
    physz_core::flight::batch(data, motion_rate(hz)).ok_or_else(|| "Invalid flight batch".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn route_regions(words: &[u32]) -> Result<Vec<u32>, String> {
    physz_core::spatial::route_regions(words).ok_or_else(|| "Invalid region handoff".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_faces(words: &[u32]) -> Result<Vec<u32>, String> {
    physz_core::spatial::cloth_faces(words).ok_or_else(|| "Invalid cloth faces".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn wake_regions(words: &[u32]) -> Result<Vec<u32>, String> {
    physz_core::spatial::wake_regions(words).ok_or_else(|| "Invalid region graph".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn motion_pairs(data: &[f64], hz: f64, limit: u32) -> Result<Vec<u32>, String> {
    physz_core::spatial::motion_pairs(data, motion_rate(hz), limit)
        .ok_or_else(|| "Invalid motion envelope or pair budget exceeded".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn sphere_pairs(data: &[f64], limit: u32) -> Result<Vec<u32>, String> {
    physz_core::spatial::overlaps(data, limit)
        .ok_or_else(|| "Invalid sphere geometry or pair budget exceeded".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn sweep_sphere(
    x: f64,
    y: f64,
    z: f64,
    u: f64,
    v: f64,
    w: f64,
    r: f64,
) -> Result<Vec<f64>, String> {
    Ok(physz_core::spatial::sweep([x, y, z], [u, v, w], r)
        .ok_or("Invalid sweep")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn observed_elevation(surface: f64, level: f64, tolerance: f64) -> i32 {
    physz_core::observation::elevation(surface, level, tolerance)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn observed_transition(before: i32, after: i32) -> i32 {
    physz_core::observation::transition(before, after)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn storage_balance(input: &[f64]) -> Result<Vec<f64>, String> {
    input
        .try_into()
        .ok()
        .and_then(physz_core::storage::balance)
        .map(|v| v.to_vec())
        .ok_or_else(|| "Invalid water balance".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn soil_step(input: &[f64]) -> Result<Vec<f64>, String> {
    input
        .try_into()
        .ok()
        .and_then(physz_core::storage::soil)
        .map(|v| v.to_vec())
        .ok_or_else(|| "Invalid soil input".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn basin(input: &[f64]) -> Result<Vec<f64>, String> {
    input
        .try_into()
        .ok()
        .and_then(physz_core::storage::basin)
        .map(Vec::from)
        .ok_or_else(|| "Invalid water balance".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn melt(input: &[f64]) -> Result<Vec<f64>, String> {
    input
        .try_into()
        .ok()
        .and_then(physz_core::storage::melt)
        .map(Vec::from)
        .ok_or_else(|| "Invalid phase change".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn patch(input: &[f64]) -> Result<Vec<f64>, String> {
    input
        .try_into()
        .ok()
        .and_then(physz_core::storage::patch)
        .map(Vec::from)
        .ok_or_else(|| "Invalid soil input".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn hillside(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::storage::hillside(input).ok_or_else(|| "Invalid hillside".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn landscape(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::environment::landscape(input).ok_or_else(|| "Invalid landscape".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn forcing(input: &[f64]) -> Result<Vec<f64>, String> {
    input
        .try_into()
        .ok()
        .and_then(physz_core::environment::forcing)
        .map(Vec::from)
        .ok_or_else(|| "Invalid weather forcing".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn wind_waves(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::waves::wind_waves(input).ok_or_else(|| "Invalid wave input".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn breeze(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::waves::breeze(input).ok_or_else(|| "Invalid wave modes".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn flame(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::plume::flame(input).ok_or_else(|| "Invalid flame".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn steam(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::plume::steam(input).ok_or_else(|| "Invalid steam".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn hearth(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::plume::hearth(input)
        .map(Vec::from)
        .ok_or_else(|| "Invalid hearth".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn blaze(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::blaze::blaze(input).ok_or_else(|| "Invalid blaze".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn jet(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::jet::jet(input).ok_or_else(|| "Invalid hose stream".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn rinse(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::jet::rinse(input).ok_or_else(|| "Invalid water sheet".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn patter(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::splash::patter(input).ok_or_else(|| "Invalid raindrop".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn haze(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::look::haze(input).ok_or_else(|| "Invalid rain".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn gloss(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::look::gloss(input).ok_or_else(|| "Invalid wet surface".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn incandescence(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::look::incandescence(input).ok_or_else(|| "Invalid temperature".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn pour(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::storage::pour(input)
        .map(Vec::from)
        .ok_or_else(|| "Invalid vessel".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn drench(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::environment::drench(input)
        .map(Vec::from)
        .ok_or_else(|| "Invalid sheet in the rain".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn wrinkles(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::fabric::wrinkles(input).ok_or_else(|| "Invalid wrinkled sheet".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn wetness(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::storage::wetness(input).ok_or_else(|| "Invalid wetness".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn splash(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::splash::splash(input).ok_or_else(|| "Invalid splash".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn plunge(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::splash::plunge(input).ok_or_else(|| "Invalid plunge".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn rainfall(input: &[f64]) -> Result<Vec<f64>, String> {
    Ok(physz_core::weather::rainfall(input)?)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn resolve_weather(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::weather::resolve(input).ok_or_else(|| "Invalid weather measurement".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn quantiles(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::weather::quantiles(input).ok_or_else(|| "Invalid quantiles".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn measurement(kind: u32, value: f64) -> bool {
    physz_core::weather::measurement(kind, value)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn within(value: f64, low: f64, high: f64) -> Option<bool> {
    physz_core::weather::within(value, low, high)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn overtopping(input: &[f64]) -> Option<Vec<u32>> {
    physz_core::assess::overtopping(input).map(Vec::from)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn sound_conditions(model: u32) -> u32 {
    physz_core::assess::sound_conditions(model)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn sound(model: u32, yes: u32, no: u32) -> Option<Vec<u32>> {
    physz_core::assess::sound(model, yes, no).map(Vec::from)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn material(profile: &[u8]) -> Option<Vec<f64>> {
    physz_core::material(profile).map(<[f64]>::to_vec)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn law(name: &[u8], input: &[f64]) -> Option<Vec<f64>> {
    physz_core::laws::law(name, input)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_fabric(index: u32) -> Option<Vec<f64>> {
    physz_thermal::cloth::FABRICS
        .get(index as usize)
        .map(|fabric| fabric.to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn hydrostatic(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::hydrostatic::solve(input)
        .ok_or_else(|| "Invalid or unresolved hydrostatic basin".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[derive(Default)]
pub struct CommandTimeline(physz_core::timeline::Timeline);

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl CommandTimeline {
    pub fn empty() -> Self {
        Self::default()
    }
    pub fn enqueue(&mut self, tick: f64) -> bool {
        tick.fract() == 0.0 && self.0.enqueue(tick as u64)
    }
    pub fn due(&self) -> Vec<u32> {
        self.0.due().to_vec()
    }
    pub fn commit(&mut self, tick: f64, count: u32) -> bool {
        tick.fract() == 0.0 && self.0.commit(tick as u64, count)
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub struct ProviderPipeline(physz_core::pipeline::Pipeline);

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl ProviderPipeline {
    pub fn create(count: u32, graph: &[u8]) -> Result<ProviderPipeline, String> {
        physz_core::pipeline::Pipeline::new(count as usize, graph).map(Self)
    }
    pub fn enqueue(&mut self, tick: f64) -> bool {
        tick.fract() == 0.0 && self.0.enqueue(tick as u64)
    }
    /// Due command indices, or undefined when the world cannot start a tick.
    pub fn begin(&mut self) -> Option<Vec<u32>> {
        self.0.begin().then(|| self.0.due().to_vec())
    }
    pub fn emit(&mut self) -> bool {
        self.0.emit()
    }
    pub fn complete(&mut self, provider: u32) -> bool {
        self.0.complete(provider)
    }
    pub fn commit(&mut self) -> bool {
        self.0.commit()
    }
    pub fn abort(&mut self, retry: bool) -> bool {
        self.0.abort(retry)
    }
    pub fn status(&self) -> Vec<f64> {
        self.0.status().map(|x| x as f64).to_vec()
    }
}

#[cfg(target_arch = "wasm32")]
mod replay_driver {
    use wasm_bindgen::prelude::*;
    #[wasm_bindgen]
    extern "C" {
        #[wasm_bindgen(typescript_type = "ReplayHost")]
        pub type Host;
        #[wasm_bindgen(method, structural, catch)]
        fn frame(this: &Host, tick: u32) -> Result<bool, JsValue>;
    }
    #[wasm_bindgen(typescript_custom_section)]
    const HOST: &str = "export interface ReplayHost { frame(tick: number): boolean; }";
    #[wasm_bindgen]
    pub fn replay_frames(ticks: u32, host: &Host) -> Result<u32, JsValue> {
        physz_core::timeline::replay_bounded(
            ticks,
            || JsValue::from_str("Invalid workload"),
            |tick| host.frame(tick),
        )
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
#[derive(Default)]
pub struct MotionBuffer(physz_thermal::WorldState);

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl MotionBuffer {
    pub fn empty() -> Self {
        Self::default()
    }
    pub fn checkpoint(&self, tick: f64) -> Result<Vec<f64>, String> {
        if tick != (tick as u64) as f64 {
            return Err("Invalid tick".into());
        }
        self.0
            .checkpoint(tick as u64)
            .ok_or_else(|| "Invalid transfer boundary".into())
    }

    pub fn restore(tick: f64, words: &[f64]) -> Result<MotionBuffer, String> {
        if tick != (tick as u64) as f64 {
            return Err("Invalid tick".into());
        }
        physz_thermal::WorldState::restore(tick as u64, words)
            .map(MotionBuffer)
            .ok_or_else(|| "Invalid motion snapshot".into())
    }

    pub fn split(&mut self, tick: f64, words: &[u32]) -> Result<MotionBuffer, String> {
        if !(0.0..=9007199254740991.0).contains(&tick) || tick.fract() != 0. {
            return Err("Invalid tick".into());
        }
        self.0
            .split(tick as u64, words)
            .map(MotionBuffer)
            .ok_or_else(|| "Invalid motion split".into())
    }
    pub fn stage(&mut self, rows: Option<Vec<f64>>, hz: f64) -> Result<Vec<f64>, String> {
        Ok(self
            .0
            .stage(rows.as_deref(), motion_rate(hz))
            .ok_or("Invalid motion batch")?
            .to_vec())
    }
    pub fn stage_beds(
        &mut self,
        rows: Option<Vec<f64>>,
        hz: f64,
        beds: &[f64],
    ) -> Result<Vec<f64>, String> {
        Ok(self
            .0
            .stage_beds(rows.as_deref(), motion_rate(hz), beds)
            .ok_or("Invalid bed contact")?
            .to_vec())
    }
    pub fn pairs(&mut self, rows: Option<Vec<f64>>) -> Result<Vec<f64>, String> {
        Ok(self
            .0
            .stage_pairs(rows.as_deref())
            .ok_or("Invalid thermal batch")?
            .to_vec())
    }
    pub fn commit(&mut self) -> bool {
        self.0.commit()
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub use physz_bag::SuspendedBag;

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub struct ClothWorld(physz_thermal::cloth::Cloth);

/// Packed rows follow `Cloth::decode`, `Cloth::stage` and `Cloth::summary`.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl ClothWorld {
    pub fn create(pattern: &[f64]) -> Result<Self, String> {
        physz_thermal::cloth::Cloth::decode(pattern)
            .map(Self)
            .ok_or_else(|| "Invalid fabric input".into())
    }
    pub fn stage(&mut self, pose: &[f64]) -> Result<(), String> {
        self.0
            .stage(pose)
            .ok_or_else(|| "Invalid fabric input".into())
    }
    pub fn limbs(&mut self, rows: &[f64]) -> Result<(), String> {
        self.0
            .limbs(rows)
            .ok_or_else(|| "Invalid fabric input".into())
    }
    pub fn step(&mut self, seconds: f64) -> Result<(), String> {
        self.0
            .step(seconds)
            .ok_or_else(|| "Unresolved fabric step".into())
    }
    pub fn positions(&self) -> Vec<f64> {
        self.0.positions().to_vec()
    }
    pub fn triangles(&self) -> Vec<u32> {
        self.0.triangles().collect()
    }
    pub fn wet_kg(&self) -> f64 {
        self.0.wet_kg()
    }
    pub fn summary(&self) -> Vec<f64> {
        self.0.summary().to_vec()
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub struct ParcelLedger(physz_core::ledger::PackedLedger);

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl ParcelLedger {
    pub fn create(words: &[i64]) -> Result<Self, String> {
        physz_core::ledger::PackedLedger::new(words)
            .map(Self)
            .ok_or_else(|| "Invalid inventory".into())
    }
    pub fn counts(&self) -> Vec<u64> {
        self.0.counts().to_vec()
    }
    pub fn read(&self, parcel: i64) -> Result<Vec<i64>, String> {
        self.0
            .read(parcel)
            .map(Vec::from)
            .ok_or_else(|| "Unknown parcel".into())
    }
    pub fn slide(&self, ids: &[i64], plane: &[f64], hz: u32) -> Result<Vec<i64>, String> {
        self.0
            .slide(ids, plane, hz)
            .ok_or_else(|| "Unresolved slope motion".into())
    }

    pub fn detach(&self, ids: &[i64], factor: f64) -> Result<Vec<i64>, String> {
        self.0
            .detach(ids, factor)
            .ok_or_else(|| "Invalid slope detachment".into())
    }

    pub fn lowered_bed(
        &self,
        parcel: i64,
        bed: i64,
        area: f64,
        density: f64,
        depth: f64,
    ) -> Result<i64, String> {
        self.0
            .lowered_bed(parcel, bed, area, density, depth)
            .ok_or_else(|| "Unresolved terrain removal".into())
    }

    pub fn pore_pressure(&self, ids: &[i64], params: &[f64]) -> Result<f64, String> {
        self.0
            .pore_pressure(ids, params)
            .ok_or_else(|| "Unresolved groundwater pressure".into())
    }

    pub fn manning(&self, ids: &[i64], geometry: &[f64], hz: u32) -> Result<i64, String> {
        self.0
            .manning_checked(ids, geometry, hz)
            .map_err(String::from)
    }

    pub fn catchment(&self, words: &[i64]) -> Result<Vec<i64>, String> {
        self.0
            .catchment(words)
            .ok_or_else(|| "Invalid catchment".into())
    }

    pub fn canopy(
        &self,
        words: &[i64],
        hz: u32,
        density: f64,
        area: f64,
        crowns: &[f64],
    ) -> Result<Vec<i64>, String> {
        self.0
            .moving_canopy(words, hz, density, area, crowns)
            .ok_or_else(|| "Invalid canopy exchange".into())
    }

    pub fn regional(&self, config: &[i64], samples: Option<Vec<i64>>) -> Result<Vec<i64>, String> {
        self.0
            .regional(config, samples.as_deref())
            .ok_or_else(|| "Unresolved regional exchange".into())
    }

    pub fn route(&self, ids: &[i64], geometry: &[f64]) -> Result<Vec<i64>, String> {
        self.0
            .route(ids, geometry)
            .map(Vec::from)
            .ok_or_else(|| "Unresolved basin route".into())
    }

    pub fn basin(&self, parcel: i64, owner: i64, input: &[f64]) -> Result<Vec<i64>, String> {
        self.0
            .basin(parcel, owner, input)
            .map(Vec::from)
            .ok_or_else(|| "Unresolved basin transfer".into())
    }

    pub fn commit(&mut self, words: &[i64]) -> Result<Vec<i64>, String> {
        self.0
            .commit(words)
            .ok_or_else(|| "Rejected conversion".into())
    }
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn solar_tick(
    input: &[f64],
    heights: &[f64],
    hz: u32,
    automatic: bool,
) -> Result<Vec<f64>, String> {
    physz_core::solar::tick(input, heights, hz, automatic)
        .map(Vec::from)
        .map_err(String::from)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn apply_energy(k: f64, capacity: f64, joules: f64) -> Result<f64, String> {
    physz_thermal::apply_energy(k, capacity, joules)
        .ok_or_else(|| "Invalid solar temperature".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn canopy_shares(trees: &[i64], totals: &[i64]) -> Result<Vec<i64>, String> {
    physz_core::canopy::refine(trees, totals).ok_or_else(|| "Invalid canopy shares".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn canopy_stem(material: &[f64], impulse: &[i64], hz: u32) -> Result<Vec<f64>, String> {
    physz_core::canopy::stem(
        material,
        impulse,
        std::num::NonZeroU32::new(hz).ok_or("Invalid frequency")?,
    )
    .map(Vec::from)
    .ok_or_else(|| "Unresolved stem load".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn canopy_sway(
    state: &[f64],
    equilibrium: &[f64],
    height: f64,
    frequency: f64,
    damping: f64,
    hz: u32,
) -> Result<Vec<f64>, String> {
    physz_core::canopy::sway(
        state,
        equilibrium,
        height,
        frequency,
        damping,
        std::num::NonZeroU32::new(hz).ok_or("Invalid frequency")?,
    )
    .map(Vec::from)
    .ok_or_else(|| "Unresolved stem sway".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn slope_balance(values: &[f64]) -> Result<Vec<f64>, String> {
    let input = values.try_into().map_err(|_| "Invalid slope layout")?;
    physz_core::slope::balance(input)
        .map(Vec::from)
        .ok_or_else(|| "Unresolved slope".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn valid_sand(restitution: f64, friction: f64, rolling: f64, stopping: f64) -> bool {
    physz_core::projectile::valid_sand(restitution, friction, rolling, stopping)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn valid_padding(spring: f64, damping: f64) -> bool {
    physz_core::bag::valid_padding(spring, damping)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn bed_floor(mm: f64, radius: f64) -> Option<f64> {
    physz_core::flight::bed_floor(mm, radius)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn profile_gravity(profile: &[u8]) -> Option<f64> {
    physz_core::profile_gravity(profile)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn entity_providers(role: u32, capabilities: u32) -> Option<u32> {
    physz_core::registry::entity_providers(role, capabilities)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_project(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::spatial::cloth_project(input).ok_or_else(|| "Invalid cloth projection".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_predict(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::fabric::predict(input).ok_or_else(|| "Invalid cloth prediction".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_reach(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::spatial::cloth_reach(input).ok_or_else(|| "Invalid cloth reach".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn runoff(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::storage::runoff(input).ok_or_else(|| "Invalid runoff".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn erosion(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::storage::erosion(input).ok_or_else(|| "Invalid erosion".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn waves(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::waves::waves(input).ok_or_else(|| "Invalid waves".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn pressure(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::waves::pressure(input).ok_or_else(|| "Invalid pressure".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn pressure_budget(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::waves::pressure_budget(input).ok_or_else(|| "Invalid pressure_budget".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn spectral_pressure(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::waves::spectral_pressure(input).ok_or_else(|| "Invalid spectral_pressure".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn periodic_pressure(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::waves::periodic_pressure(input).ok_or_else(|| "Invalid periodic_pressure".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn rain_spectrum(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::arrivals::rain_spectrum(input).ok_or_else(|| "Invalid rain spectrum".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn still_rain(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::arrivals::still_rain(input).ok_or_else(|| "Invalid still-air rain".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn arrivals(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::arrivals::arrivals(input).ok_or_else(|| "Invalid rain receipt".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn ripple(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::waves::ripple(input).ok_or_else(|| "Invalid ripple".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn field(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::field::field(input).ok_or_else(|| "Invalid field".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn field_spectrum(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::field::spectrum(input).ok_or_else(|| "Invalid field".into())
}
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn field_sample(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::field::sample(input).ok_or_else(|| "Invalid field".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_velocity(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::fabric::velocity(input).ok_or_else(|| "Invalid cloth velocity".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_mass(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::mass::cloth_mass(input).ok_or_else(|| "Invalid cloth mass".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn guided_bed(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::channel::guided_bed_v1(input).ok_or_else(|| "Invalid guided channel".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn sweep_radius(row: &[f64]) -> Result<Vec<f64>, String> {
    let input = row.try_into().map_err(|_| "Invalid sweep row")?;
    Ok(physz_core::spatial::sweep_radius(input)
        .ok_or("Invalid sweep")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn friction(row: &[f64]) -> Result<Vec<f64>, String> {
    let input = row.try_into().map_err(|_| "Invalid friction row")?;
    Ok(physz_core::spatial::friction(input)
        .ok_or("Invalid friction")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn surface_depth(row: &[f64]) -> Result<f64, String> {
    physz_core::spatial::surface_depth(row).ok_or_else(|| "Invalid surface".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn face_sweep(row: &[f64]) -> Result<Vec<f64>, String> {
    let input = row.try_into().map_err(|_| "Invalid face_sweep row")?;
    Ok(physz_core::spatial::face_sweep(input)
        .ok_or("Invalid face_sweep")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_moisture(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_thermal::cloth_moisture(input.try_into().map_err(|_| "Expected six values")?)
        .map(Vec::from)
        .ok_or_else(|| "Invalid cloth moisture".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_exposure(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_thermal::cloth_exposure(input).ok_or_else(|| "Invalid cloth exposure".into())
}

/// Ordered face sweeps. Header: vertex count, two radii, final sphere center.
/// Then inverse masses, previous relative positions, current world positions,
/// and triangle index triples. Only publish world positions after all sweeps.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_face_batch(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::spatial::cloth_face_batch(input).ok_or_else(|| "Invalid cloth face batch".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn cloth_endpoint_batch(input: &[f64]) -> Result<Vec<f64>, String> {
    physz_core::spatial::cloth_endpoint_batch(input)
        .ok_or_else(|| "Invalid cloth face batch".into())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn translating_face(row: &[f64]) -> Result<Vec<f64>, String> {
    let input = row.try_into().map_err(|_| "Invalid translating face row")?;
    Ok(physz_core::spatial::translating_face(input)
        .ok_or("Invalid translating face")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn translating_triangle(row: &[f64]) -> Result<Vec<f64>, String> {
    let input = row
        .try_into()
        .map_err(|_| "Invalid translating triangle row")?;
    Ok(physz_core::spatial::translating_triangle(input)
        .ok_or("Invalid translating triangle")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn contact_planes(input: &[f64]) -> Result<Vec<f64>, String> {
    Ok(physz_core::spatial::contact_planes(input)
        .ok_or("Invalid or unresolved contact planes")?
        .to_vec())
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub fn shifted_contact_planes(input: &[f64]) -> Result<Vec<f64>, String> {
    Ok(physz_core::spatial::shifted_contact_planes(input)
        .ok_or("Invalid or unresolved shifted contact planes")?
        .to_vec())
}
