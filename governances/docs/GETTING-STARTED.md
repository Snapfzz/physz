# Try PhysZ

## Build from source

Use a checkout of the repository and run commands from its root. The web build requires Bun 1.4.5, Node.js 22.18 or later with native TypeScript support, Rust with edition 2024 support, the wasm32-unknown-unknown target and wasm-bindgen-cli 0.2.130. The resulting HTML files run offline. A consumer of the built SDK does not need Rust.

## Fire and Water

Run `bun install --frozen-lockfile` and `bun run playground`. Open `dist/elements.html` locally in a WebGL 2 browser. Select Fire or Water. Each scene keeps its controls and readings while inactive. Pause, reset or change the thermal time scale independently.

Fire integrates prescribed power in joules. Water uses the [thermal model](../../packages/thermal/src/lib.rs). The [Three.js shader](../../packages/playground/elements.glsl) illustrates power, water level and heat with procedural flames, embers, waves and reflections. The ocean view is a visual metaphor for a small sample. Surface motion runs on a separate presentation clock. These effects do not predict combustion or fluid dynamics.

## Campfire playground

Open `dist/playground.html` in a browser. The single file works offline. Start with 1 kg at 2,400 W. Advance six 30-second steps, watch the remaining mass fall, then set power to zero and step again. Try doubling the initial mass.

The [TypeScript reference](../../packages/playground/model.ts) models heating, cooling and boiling at fixed pressure. The fire illustrates delivered power. It does not simulate fuel chemistry. See [assumptions and checks](../../benchmarks/README.md#campfire-and-water).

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

## Offline SDK

Run `bun run sdk` after installing workspace dependencies. The generated package in `dist/sdk` contains ESM, declarations and matching embedded WASM. Use the local build in a consumer. The package is unpublished.

```ts
import { initialize } from "./dist/sdk/runtime.js"
import { readFileSync } from "node:fs"

const sdk = await initialize()
const world = sdk.create(readFileSync("benchmarks/fixtures/world.json", "utf8"))
try {
  world.enqueue({ tick: 120, link: "ab", kind: "contact", value: false })
  for (let i = 0; i < 300; i++) world.step()
  console.log(world.readState())
} finally {
  world.dispose()
}
```

A positive second argument to create selects elapsed time and limits catch-up ticks. Use advance(seconds) exclusively in that mode. Pass an AbortSignal to initialize for cancellation. See [lifecycle tests](../../benchmarks/sdk.ts) for replay and failure handling.

## Source checks

Use Node 22.18+ with native TypeScript support and the workspace Bun version. Run `bun run check` to generate bridge declarations, build the SDK and Playground, and type-check the maintained TypeScript sources. Generated browser JavaScript and WASM glue stay in dist. The TypeScript development tools include Bun and Three.js declarations and the Cannon contract for the solver fixtures.

For the [native API](ARCHITECTURE.md#native-boundary--f22-review-proposal), run `bun run native` with a POSIX C compiler and pthreads. The combined candidate check includes this test.

## Stone Throw

Open dist/throw.html after building the Playground. Set the angle and hold the button or Space to charge. Release in green for a strong throw. Entering red costs one attempt. Three attempts make a match. Escape cancels a charge.

PhysZ supplies the initial impulse and gravity to a 2 kg Cannon body at 120 Hz. Three.js plays back the computed path. The scoring plane represents first contact, with 1.6 m of vertical travel from release. The game interpolates the crossing and compares range with the continuous projectile equation. The orange ring, spin and turf are visual. The model excludes drag, wind and bounce.
