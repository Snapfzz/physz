#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub struct SuspendedBag(physz_core::bag::Bag, f64);

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl SuspendedBag {
    /// Missing coefficients come from the leather@1 profile.
    pub fn create(mass: f64, spring: Option<f64>, damping: Option<f64>) -> Result<Self, String> {
        let &[k, c] = physz_core::material(b"leather@1").ok_or("Missing profile")? else {
            return Err("Invalid profile".into());
        };
        Ok(Self(
            physz_core::bag::Bag::new(mass, spring.unwrap_or(k), damping.unwrap_or(c))?,
            0.,
        ))
    }

    pub fn strike(&mut self, impulse: f64, height: f64, offset: f64) -> Result<(), String> {
        Ok(self.0.strike(impulse, height, offset)?)
    }

    pub fn displacement(&self, x: f64, y: f64, z: f64) -> Result<f64, String> {
        self.0
            .displacement(x, y, z)
            .ok_or_else(|| "Invalid coordinates".into())
    }

    /// Whole 240 Hz ticks inside up to one second. The rest waits for the next call.
    pub fn elapse(&mut self, seconds: f64) -> Result<Vec<f64>, String> {
        let [ticks, fraction, _] =
            physz_core::clock::plan(240, 240, self.1, seconds).ok_or("Invalid duration")?;
        self.1 = fraction;
        self.advance(ticks as u32)
    }

    pub fn advance(&mut self, ticks: u32) -> Result<Vec<f64>, String> {
        self.0
            .advance(ticks)
            .map(Vec::from)
            .ok_or_else(|| "Invalid tick count".into())
    }
}
