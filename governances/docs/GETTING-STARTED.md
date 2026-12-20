# Try PhysZ

## Fire and Water

Run `bun install --frozen-lockfile` and `bun run playground`. Open `dist/elements.html` locally in a WebGL 2 browser. Select Fire or Water. Each scene keeps its controls and readings while inactive. Pause, reset or change the thermal time scale independently.

Fire integrates prescribed power in joules. Water uses the [thermal model](../../packages/playground/model.mjs). The [Three.js shader](../../packages/playground/elements.glsl) illustrates power, water level and heat with procedural flames, embers, waves and reflections. The ocean view is a visual metaphor for a small sample. Surface motion runs on a separate presentation clock. These effects do not predict combustion or fluid dynamics.

## Campfire playground

Open `dist/playground.html` in a browser. The single file works offline. Start with 1 kg at 2,400 W. Advance six 30-second steps, watch the remaining mass fall, then set power to zero and step again. Try doubling the initial mass.

The [JavaScript reference](../../packages/playground/model.mjs) models heating, cooling and boiling at fixed pressure. The fire illustrates delivered power. It does not simulate fuel chemistry. See [assumptions and checks](../../benchmarks/README.md#campfire-and-water).

## Run the thermal model

With stable Rust supporting edition 2024 and Cargo, run the model from the repository root. No browser, GPU or service account is required.

```sh
git clone https://github.com/Snapfzz/physz.git
cd physz
cargo test --locked -p physz-thermal isolated_pair
```

Two bodies start at **350 K** and **250 K**. Each has a heat capacity of 100 J/K. With a contact conductance of 10 W/K, they approach 300 K while conserving energy.

| Elapsed time | Hot body | Cold body |
|---|---:|---:|
| Start | 350 K | 250 K |
| 5 seconds at 60 Hz | 318.394 K | 281.606 K |
| Equilibrium limit | 300 K | 300 K |

To reproduce the five-second result in Rust, add the local crate to a consumer project.

```toml
[dependencies]
physz-thermal = { path = "../physz/packages/thermal" }
```

```rust
use physz_thermal::step_pair;
use std::num::NonZeroU32;

fn main() {
    let hz = NonZeroU32::new(60).unwrap();
    let mut temperatures = [350.0, 250.0];
    for _ in 0..300 {
        temperatures = step_pair(temperatures, [100.0, 100.0], 10.0, hz)
            .expect("valid thermal inputs");
    }
    assert!((temperatures[0] - 318.394).abs() < 0.001);
    assert!((temperatures[1] - 281.606).abs() < 0.001);
}
```

The model assumes constant heat capacities, constant conductance within a tick and an isolated pair. It does not simulate phase changes or a network of contacts.
