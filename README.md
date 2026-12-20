# Snapfzz PhysZ

**Simulate physical processes. Check what a world permits.**

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)
[![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](governances/docs/PLAN.md)

PhysZ is an experimental framework for physical simulation and plausibility checks across applications. A game can advance a scene in real time, a science tool can replay an experiment, and a literary world model can ask whether a described event fits the known conditions.

[Try it](#fire-and-water) · [FDD plan](governances/docs/PLAN.md) · [Requirements](governances/docs/SRS.md) · [Architecture](governances/docs/ARCHITECTURE.md) · [Benchmarks and evaluations](benchmarks/README.md) · [Contributing](#contributing)

## Fire and Water

A separate [Cloth scene](governances/docs/PLAN.md#cloth-and-clothing--planned) is planned, starting with a wind-driven fabric panel and progressing to garments on moving bodies.

Run `bun install --frozen-lockfile` and `bun run playground`. Open `dist/elements.html` locally in a WebGL 2 browser. Select Fire or Water. Each scene keeps its controls and readings while inactive. Pause, reset or change the thermal time scale independently.

Fire integrates prescribed power in joules. Water uses the [thermal model](packages/playground/model.mjs). The [Three.js shader](packages/playground/elements.glsl) illustrates power, water level and heat with procedural flames, embers, waves and reflections. The ocean view is a visual metaphor for a small sample. Surface motion runs on a separate presentation clock. These effects do not predict combustion or fluid dynamics.

## Campfire playground

Open `dist/playground.html` in a browser. The single file works offline. Start with 1 kg at 2,400 W. Advance six 30-second steps, watch the remaining mass fall, then set power to zero and step again. Try doubling the initial mass.

The [JavaScript reference](packages/playground/model.mjs) models heating, cooling and boiling at fixed pressure. The fire illustrates delivered power. It does not simulate fuel chemistry. See [assumptions and checks](benchmarks/README.md#campfire-and-water).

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

## Framework direction

The [framework vision](governances/docs/PLAN.md#vision) is to let applications declare physical rules while PhysZ manages dependencies, time, validation and lifecycle. The current engineering priority is F07–F14. The Playground will be the first Three.js consumer of the public SDK.

## Project status

Rust supports an isolated thermal pair and the fixed-pressure water model. [Hydrology, weather, climate, scene assessment and the optional HRLWM bridge](governances/docs/WORLD-MODELS.md) are proposed extensions. For example, winter alone cannot establish whether a character heard leaves rustle.

| Component | Available today |
|---|---|
| [Core](packages/core) | Fixed tick duration, per-world provider binding and reverse teardown |
| [Thermal](packages/thermal) | Rust solver for one pair, conservation checks and typed thermal preset validation |
| [Replay](packages/replay) | Native and browser WASM conformance checks for two fixed scenarios |
| [Web SDK](packages/sdk) | Configuration types and a single-module JSON decoder |
| [Reference suite](benchmarks) | Independent JavaScript checks and a [timing baseline](benchmarks/results/js-reference-v0.0.1-p1-1f7b354.json) |

The world scheduler, production WebAssembly SDK and Three.js integration are planned. Native engine adapters follow the web prototype. Packages are unpublished.

## Cross-runtime checks

Run `bun run parity` for [native and browser comparisons](benchmarks/README.md#cross-runtime-replay). This separate check needs Chrome, the wasm32-unknown-unknown Rust target and wasm-bindgen-cli 0.2.130. The offline playground still runs the JavaScript reference.

## Contributing

Read the [contribution guidelines](governances/README.md) and [validation runbook](governances/runbooks/RB-001-check.md). For the full workspace, add rustfmt, Clippy, Bun 1.4.5 and Node.js 20 or newer.

```sh
bun install --frozen-lockfile
bun run check
```

The checks build the Rust crates, type-check the SDK, run linters and execute both test suites. The same command measures the two JavaScript workloads and builds the offline playground. See [how to interpret the results](benchmarks/README.md) before comparing runs.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
