#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
pub struct SuspendedBag(physz_core::bag::Bag);

#[cfg_attr(target_arch = "wasm32", wasm_bindgen::prelude::wasm_bindgen)]
impl SuspendedBag {
    pub fn create(mass: f64, spring: f64, damping: f64) -> Result<Self, String> {
        Ok(Self(physz_core::bag::Bag::new(mass, spring, damping)?))
    }

    pub fn strike(&mut self, impulse: f64, height: f64, offset: f64) -> Result<(), String> {
        Ok(self.0.strike(impulse, height, offset)?)
    }

    pub fn displacement(&self, x: f64, y: f64, z: f64) -> Result<f64, String> {
        self.0
            .displacement(x, y, z)
            .ok_or_else(|| "Invalid coordinates".into())
    }

    pub fn advance(&mut self, ticks: u32) -> Result<Vec<f64>, String> {
        self.0
            .advance(ticks)
            .map(Vec::from)
            .ok_or_else(|| "Invalid tick count".into())
    }
}
