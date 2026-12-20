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
