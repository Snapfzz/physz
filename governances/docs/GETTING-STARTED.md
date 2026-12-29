# Try PhysZ

## Build from source

Use a checkout of the repository and run commands from its root. The web build requires Bun 1.4.5, Node.js 22.18 or later with native TypeScript support, Rust with edition 2024 support, the wasm32-unknown-unknown target and wasm-bindgen-cli 0.2.130. The resulting HTML files run offline. A consumer of the built SDK does not need Rust.

## Fire and Water

Run `bun install --frozen-lockfile` and `bun run playground`. Open `dist/forest.html` locally in a WebGL 2 browser. The forest is the default sample. Click a stone, a tree, the ground or the water. The other pages are mini playgrounds, one topic each.

In `dist/elements.html`, select Fire or Water. Each scene keeps its controls and readings while inactive. Pause, reset or change the thermal time scale independently.

Fire integrates prescribed power in joules. Water uses the [thermal model](../../packages/thermal/src/lib.rs). Both pages show the campfire of the Alpine Valley with [renderer.ts](../../packages/playground/renderer.ts). PhysZ returns the flame, smoke and steam from the power and the wind, and the water level from its mass and temperature. Tongues, bubbles and ripples are drawn. Power is heat into the pot, or all released heat on the Fire scene. Wind does not cool the water. The pages load the valley scans, about 21 MB instead of 4 MB.

## Campfire playground

Open `dist/playground.html` in a browser. The single file works offline. Start with 1 kg at 2,400 W. Advance six 30-second steps, watch the remaining mass fall, then set power to zero and step again. Try doubling the initial mass.

The [TypeScript reference](../../benchmarks/water-reference.ts) models heating, cooling and boiling at fixed pressure. The fire illustrates delivered power. It does not simulate fuel chemistry. See [assumptions and checks](../../benchmarks/README.md#campfire-and-water).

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

Run `bun run sdk` after installing workspace dependencies. The generated package in `dist/sdk` contains ESM, declarations and matching embedded WASM. Use the local build in a consumer. The package is unpublished. Use `initializeThermal()` for `create` and `sample` alone. Use `initialize()` for the full SDK including mechanical loads, shots and boxing. Importing other modules such as World v2 can still load the shared mechanics WASM.

```ts
import { initializeThermal } from "./dist/sdk/runtime.js"
import { readFileSync } from "node:fs"

const sdk = await initializeThermal()
const world = sdk.create(readFileSync("benchmarks/fixtures/world.json", "utf8"))
try {
  world.enqueue({ tick: 120, link: "ab", kind: "contact", value: false })
  for (let i = 0; i < 300; i++) world.step()
  console.log(world.readState())
  // All bodies in this isolated thermal world, from reset to the last committed tick.
  // The result is undefined if either endpoint includes zero kelvin.
  console.log(world.entropyProductionJPerK())
} finally {
  world.dispose()
}
```

A positive second argument to create selects elapsed time and limits catch-up ticks. Use advance(seconds) exclusively in that mode. Pass an AbortSignal to initialize for cancellation. See [lifecycle tests](../../benchmarks/sdk.ts) for replay and failure handling.

## Source checks

Use Node 22.18+ with native TypeScript support and the workspace Bun version. Run `bun run check` to generate bridge declarations, build the SDK and Playground, and type-check the maintained TypeScript sources. Generated browser JavaScript and WASM glue stay in dist. The TypeScript development tools include Bun and Three.js declarations and the Cannon contract for the solver fixtures.

For the [native API](ARCHITECTURE.md#native-boundary--f22-review-proposal), run `bun run native` with a POSIX C compiler and pthreads. The combined candidate check includes this test.

## Shot Put

Open dist/throw.html after building the Playground. Set the angle and hold the button or Space to charge. Release in green for a strong throw. Entering red costs one attempt. Three attempts make a match. Escape cancels a charge.

PhysZ advances a uniform steel sphere at 120 Hz through flight, impact, sliding and rolling until rest. Three.js displays the SDK pose. The orange ring marks the first contact used for scoring. The solver excludes wind and drag.

## Material demos

Open the standalone files after `bun run playground`. Bob 0.1.10 sources and scene exports are in `packages/playground/models`. Rebuild each asset with `bob eval --scene --out name.glb name.pipe`. Exported lights and cameras are discarded at load time.

- **Shot Put** in `dist/throw.html` uses a 7.26 kg, 120 mm diameter shot. Select loose or packed sand before release. Switch between follow, impact and overview cameras. The SDK uses different restitution, sliding friction and rolling resistance for each bed. First impact leaves a persistent depression estimated from normal kinetic energy and constant stopping resistance. The profile offsets the rendered center while the contact solver assumes a flat plane. Subsequent rolls do not displace grains.
- **Heavy Bag** in `dist/boxing.html` uses a 35 or 55 kg uniform cylinder suspended at a swivel. Adjust impulse, height and lateral offset, then press Space. The SDK integrates swing, torsion and localized damped compression at 240 Hz. The glove visualizes the prescribed strike. The suspension moves as a rigid assembly. Repeated strikes reuse one compression mode at the latest contact.

Both demos support quarter speed. Material values are illustrative. These examples do not predict certified sports performance, individual sand grains, fabric failure or glove collisions.

## Headless physics application

After `bun run sdk`, run the following TypeScript from the repository root.

```ts
import { initialize } from "./dist/sdk/runtime.js";
import { mechanics, replay } from "./dist/sdk/systems.js";

const sports = mechanics(await initialize());
const create = () => sports.bag(35);
const bag = create();
try {
  bag.strike(36, 1.2, 0.04);
  const pose = bag.advance(0.25);
  const frame = replay(() => create().app, bag.app.recording());
  console.log(pose.dent, frame.tick, bag.app.metrics());
} finally {
  bag.dispose();
}
```

Use `sports.shot(42, 98, "loose@1")` for a 42 degree launch at 98 N·s. The two sand profiles and leather padding are illustrative. Supply your own versioned registry as the second argument to mechanics. The [framework checks](../../benchmarks/framework.ts) show a custom energy observer, thermal commands, alternate supports and deterministic replay.

After a failed step, read `app.metrics().faultContext`. Its tick identifies
the failed attempt. The top-level tick and counts describe committed work.
The stage distinguishes command routing (`routing`), provider execution (`update`), snapshot validation (`snapshot`) and publication (`commit`). Routing and commit faults have null provider and phase.
A listener error alone leaves the world runnable. If a later tick fails in
the same advance, inspect `AggregateError.errors` in chronological order.

## Drive heat transfer from contact

After building the SDK, run this TypeScript example from the workspace root. Two spheres of radius 0.5 m touch at a centre distance of 1 m. Each command supplies both centres and radii. The thermal link uses the current tick’s observation.

```ts
import { readFileSync } from "node:fs";
import { initialize } from "./dist/sdk/runtime.js";
import { createApplication, sphereContact, thermal } from "./dist/sdk/systems.js";

const json = readFileSync("benchmarks/fixtures/world.json", "utf8");
const app = createApplication(60, [
  sphereContact("pair"),
  thermal(await initialize(), json, { provider: "pair", link: "ab" }),
]);
try {
  for (const [i, x] of [2, 1, 0.9, 1.1, 1, 2].entries()) {
    app.enqueue({ tick: i + 1, target: "pair", value: [0, 0, 0, 0.5, x, 0, 0, 0.5] });
    const { tick, state } = app.step();
    console.log(tick, state.pair, state.thermal);
  }
} finally {
  app.dispose();
}
```

The hot body stays at 350 K on tick one, cools on ticks two and three, holds on tick four and cools again on tick five. The queries sample prescribed positions. They do not resolve impulses or detect motion between samples. Supply a boolean provider in the loads phase under the same ID to use observations instead. Change its revision to distinguish recordings. Omit the third argument to `thermal` to control contact manually.

## Observe an elevation crossing

Use the same physical state for several questions. The storage provider consumes one interval total per tick. With no command or incomplete forcing it faults at the last valid tick. Use the clock-free assessment API for incomplete historical evidence.

```ts
import { createApplication, observe } from "./dist/sdk/application.js";
import { storage, aboveElevation } from "./dist/sdk/environment.js";

const basin = storage({
  id: "reach", datum: "local", areaM2: 100, bedM: 0, initialM3: 99
});
const world = createApplication(1, [basin]);
const detach = observe(world, aboveElevation("bank", "reach", "local", 1),
  event => console.log(event.kind, event.tick));
world.enqueue({
  target: "reach", tick: 1,
  value: { source: "gauge", upstreamM3: 2, runoffM3: 0, rainMm: 0,
    infiltrationM3: 0, evaporationM3: 0 }
});
world.step();
detach();
world.dispose();
```

For native integration, check that both samples use the threshold’s vertical datum. Call `physz_v1_observed_elevation(surface, level, tolerance)` in metres for each compatible sample. Use −1 for a missing or incompatible sample. The result is 1 above the upper bound, 0 at or below the lower bound and −1 within the remaining uncertainty band. Pass adjacent committed results to `physz_v1_observed_transition(before, after)`. It returns 1 for entry, −1 for exit and 0 otherwise. Never skip an unknown sample to connect two known endpoints. After reset, start from the restored initial frame.

The level rises from 0.99 m to 1.01 m. The observer reports one entry. A threshold of 1.02 m sees no crossing. The constant-area model has no spatial routing. An observer cannot remove water or determine the area inundated. Pass any measured outflow once via the next interval budget. If the host responds to a crossing, pass the transition as the optional `cause` on the future interval command. The recording preserves this attribution without passing it to the solver. It does not certify that an external observation was true. Replay the physical inputs and attach the same versioned rules to reproduce notifications.

## Portable world and entity inputs

Use the [v2 example and capability matrix](WORLD-ENTITY.md) to choose a provider, resolve initial properties and submit atomic edits.

### Drive storage from a rain gauge

Use the imports above. Configure one gauge whose liquid rainfall is representative of the whole basin. Supply the raw observations covering each tick in `rain`. Omit `rainMm`. The other water fluxes remain per-tick totals in cubic metres.

```ts
const gauge = { location: "crossing", heightM: 2, startS: 10 };
const reach = storage({
  id: "reach", datum: "local", areaM2: 100, bedM: 0, initialM3: 99,
  rainGauge: gauge
});
const simulation = createApplication(2, [reach]);
const reading = {
  ...gauge, endS: 11, kind: "rateMmPerHour", value: 7.2, source: "station"
};
for (const tick of [1, 2]) {
  simulation.enqueue({
    target: "reach", tick,
    value: { source: "budget", rain: [reading], upstreamM3: 0,
      runoffM3: 0, infiltrationM3: 0, evaporationM3: 0 }
  });
  simulation.step();
}
console.log(simulation.readState().state.reach);
simulation.dispose();
```

The SDK selects the station and integrates rainfall for each interval. Rust computes the final volume and signed change. Native callers can use `physz_v1_storage_balance` with seven doubles in order — area (m²), initial volume (m³), rain (mm), upstream inflow, runoff, infiltration and evaporation (all m³). Supply positive loss magnitudes. On success the two outputs are final volume and signed change in m³. A rejected interval leaves both outputs untouched.

Each half-second uses only its share of the rate. The final volume is 99.0002 m³. A `totalMm` reading must fit wholly within one tick because its timing inside the accumulation period is unknown. For coarse historical totals use `rainfall` and `waterBalance` over the full measurement interval.

### Compare a temperature with an empirical climate range

Use one slot per expected observation from the same location, season, period and source. Mark gaps explicitly. The host selects equally spaced observations and checks their provenance.

```ts
import { climateRange, climate } from "./dist/sdk/environment.js";

const scope = {
  region: "valley", elevationM: 12, season: "winter", calendar: "gregorian",
  period: "example", source: "synthetic", kind: "historical", revision: 1
} as const;
const range = climateRange(scope, [20, null, 0, 10, 30], 0.25, 0.75);
if (range.profile) {
  console.log(range.coverage, climate(scope, [range.profile], 23).anomaly);
}
```

Four of five slots are observed. The middle half of this synthetic sample spans 7.5 to 22.5 °C by linear interpolation. A reading of 23 °C falls outside that range. This comparison alone cannot establish a physical contradiction. Retain the coverage report alongside the comparison.

### Assess a winter scene without a simulation clock

```ts
import { assessWorld } from "./dist/sdk/world.js";

const scene = assessWorld({
  schemaVersion: 2, id: "book", profile: "earth-vacuum@1", mode: "assessment",
  entities: [{ id: "grove", role: "evidence", capabilities: ["evidence"], evidence: ["wind"] }],
  claim: {
    claimId: "rustle", scope: "grove/chapter-2", season: "winter",
    model: "excitation", version: 1,
    evidence: [{ id: "wind", condition: "movingAir", value: true }]
  }
});
console.log(scene.result.missing);
```

The host supplies local observations independently of the simulation profile. The source rule still needs loose leaves and agitation. Even when both are present, hearing requires separate evidence about the path and listener. TypeScript callers reading rule-specific fields should narrow the result by model or scope.

### Application recordings

Persist the complete result of `app.recording()` together with the matching
build and provider configuration. Identity schema 2 includes the public
tick-zero state. A reset captures a fresh initial state. The SDK retains
the initial snapshot until the first recording, then caches the serialized
identity. Allow storage for that snapshot in addition to the command log.

Replay uses fresh factories and compares the initial JSON state before
submitting commands. A mismatch reports `Divergence at tick 0`. Provide
seeds and other hidden inputs through versioned provider configurations.
Keep JSON key order stable. Private solver memory is outside the recording.

Schema 1 recordings can still replay against an exact configuration match
but lack tick-zero evidence. To migrate, use the original initial conditions
and build to recover a reference trace. Recreate the world with the current
SDK, compare initial state and subsequent frames, then save a new recording.
Retain the original if the starting conditions cannot be recovered.

### Alpine Valley preview

Select **Sand impact** and run a throw through first contact. The track samples `shot.imprint()` every 25 mm. The dent persists until reset or the next throw. Sand grains and subsequent impacts are unresolved.

Open `dist/world.html` after `bun run playground`. Orbit with the pointer,
choose a camera and switch the view while paused. The rain input feeds a
100 m² lake budget and a separate 1 m² cloth exposure. Drop rocks
releases two stones above the lake, independently of the lake budget. Cinematic draws the splash of a 2 mm drop at each lake sample
of the last 0.4 s. Contact shows only the latest tick. Airborne drops, splashes
on wet ground and the effect of rain on wind waves remain unresolved.
The counter reports renderer work in all passes, including shadows,
reflections and repeated instances.

| Visible effect | Committed state behind it | Decorative part |
|---|---|---|
| Lake ripples and caustics | Wave slopes, 128² samples on a 6 m patch, 60 Hz | The patch repeats and is sampled at a second scale. Reflection, absorption and colour |
| Wet ground and puddles | Film depth and pore saturation of 160 cells, 0.5 m | Puddle outlines inside a cell. Ground outside the plot repeats the plot mean |
| Runoff bed | Bed height of the same cells | Stones, plants and terrain |
| Sand dent and shot | Imprint sampled every 25 mm, shot pose | Grain texture |
| Silk sheet | 3,315 cloth vertices, 25 mm apart, and nine moving ties. Slope and direction of the wrinkles between vertices from `wrinkles`. [Limits](RESEARCH.md#2026-12-23--f48f102--wrinkles-below-the-cloth-mesh) | Length and place of each wrinkle. Creases that the cords pull into the hem. Smooth interpolation, sheen, hem and cords |
| Heavy bag | Angle, twist and surface displacement | Leather grain |
| Rain on the lake | Rain receipts and drop count of the last 0.4 s. Rings, jet and spray path from the Rust splash table | Samples repeat every 3.3 m and stop at 576 splashes per tick. Bead size and count. Overcast light follows the rain input |
| Falling rocks | Height and speed of two spheres, lake elevation at 256 radii and spray path, solved once in Rust. The bed is the drawn ground | Stone shape and spin, foam, lumps on broken water, drop count and size. [Limits](RESEARCH.md#2026-12-22--f77--stone-into-the-lake) |
| Rain in the air | Fall speed, drift with the wind, ring, bead distance and height from `patter`. Drops end on the drawn surface below them | Number, place, length and brightness of drops, about one in twenty-five. Lens blur. Bead size and count |
| Wet surfaces | How wet each surface looks and its puddle share from `gloss`, for soil cells, silk, stone and timber | Runs, stains and where on the silk the wet patches start. Rain that all timber and stone take into their outer tenth of a millimetre comes from one soil column |
| Distance in rain | Extinction and veil from `haze` | Cloud colour and dimmed sun |
| Fire in rain | Heat, embers, wetness and steam from `hearth`. [Limits](RESEARCH.md#2026-12-22--f93f105--rain-on-the-fire) | Glow pattern of the coals |
| Steam | Mass lost by the pot per tick, wind. Rust returns speed, width, drift and extinction every 29 mm | Eddies |
| Flame, smoke | Pot heat, wind. Rust returns height, puffs per second and the same column every 48 mm | Tongues and eddies. Soot colours come from `incandescence`. [Limits](RESEARCH.md#fire-and-steam-plumes) |
| Sparks | Speed and drift of the gas | Number, size and path across the plume |
| Sky, light, trees, rocks, grass | None | Scans listed in [SOURCES.json](../../packages/playground/assets/SOURCES.json) |

Rebuild the scanned assets with `PLAYWRIGHT_HOST=/path/to/host bun
packages/playground/bake.ts <cache directory>`. It downloads CC0 files from
Poly Haven, checks each MD5 digest and writes `assets/`.

Export `models/alpine.pipe` from the playground directory with Bob
`fbf9854ed4dabd3878961c0d22536ad9e3d58404` using
`bob eval --scene --out models/alpine.glb models/alpine.pipe`.
Bob supplies the props. Unused parts were removed from the GLB and its recipe
on 2026-12-22 without a new Bob export. Three.js shapes the terrain, places
the scans and binds both cloth sheets to PhysZ.
Run `PLAYWRIGHT_HOST=/path/to/host node benchmarks/valley.ts` after
building to capture the cameras and compare displayed metrics on replay.

For the [hosted experimental build](https://snapfzz.com/world), choose **PhysZ SDK · Three.js** to inspect the integration or **Models · GLB** to save individual source meshes. Extract the [offline ZIP](https://snapfzz.com/physz-playground.zip) in full and open `index.html`. Keep the `vs/` folder beside the page for Monaco. The SDK examples are for inspection. The bundled HTML runs without a compiler.

The base checkout uses Bob vegetation. To reproduce the optional Tripo3D birch in 0.0.1, copy `models/birch.glb` from the archive into `dist/birch.glb` before building. Check its SHA-256 against `b585ace9c9527f8f7b1b0e74723058c6d026639c09e6ba53a64164e7b009b5d5`. The [leaf renderer](../../packages/playground/birch.ts) uses this asset's UVs and bark colors. The original GLB contains fused clusters. Only the running scene shows the separated blades, veins and matte undersides. No leaf contact or bending is simulated.

For an offline regression test, set `PHYSZ_OFFLINE_DIR` to the extracted folder and rerun the browser command above from the same checkout with matching model inputs. The test disables networking and checks replay, model downloads, editor contents and SDK navigation targets.

To try the experimental SDK from an empty project, run `npm install https://snapfzz.com/snapfzz-physz-0.0.7.tgz`. Import `initialize` from `@snapfzz/physz`. This direct archive is separate from the npm registry and holds the build that runs on the site, which can be newer than the registry copy of the same version. [version.json](https://snapfzz.com/version.json) names its commit. Water v1 and solar validation remain open.

### Registry verification

For the experimental release, pin the version with `npm install --save-exact @snapfzz/physz@0.0.6`. Both `latest` and `experimental` resolved to this version on 2026-12-28. A registry tag does not indicate scientific acceptance.

The F92 check used a fresh directory with an empty package manifest. Install with scripts disabled, run the following TypeScript module, uninstall, verify that the package directory is absent, then reinstall and repeat. Both trials returned 0.09286237309170656 m. The npm distribution integrity was `sha512-lMAtDxZAu6Ysg6T+MONvefWydmCceSE4N8RfLeVA1xf1KO6LRWtNw0qcgOn7EnAuLWunAY/0TtVv9zCtAy7DSQ==`.

```ts
import { initialize } from "@snapfzz/physz";
import { createApplication } from "@snapfzz/physz/application.js";

const physz = await initialize();
const shot = physz.launchOnSand(36, 50, true);
console.log(shot.advance(1 / 60).x, typeof createApplication);
```

### Recover a fixed-step application

Save the recording and committed frame together between steps. Use a fresh
factory with identical providers, configuration and initial state.

```ts
import { restoreApplication } from "@snapfzz/physz/application.js";

const saved = JSON.stringify({ log: app.recording(), frame: app.readState() });
const { log, frame } = JSON.parse(saved);
const resumed = restoreApplication(create, log, frame);
try {
  resumed.step();
} finally {
  resumed.dispose();
}
```

Recovery replays from tick zero and verifies the last committed frame.
Cost grows with recorded ticks. Pending commands remain queued, so avoid
submitting them again. A rejected input that remains in the log can fail
again. The Playground explicitly removes the rejected next tick before
retrying. Reattach host listeners after recovery. Render pacing, pause
state and fractional elapsed time are outside this fixed-step contract.

### Read a field without stepping the application

Import `fieldTiles` from `@snapfzz/physz/environment.js`. Pass the checkpoint
of a committed correlated field, pitch in metres, tile side in samples and
resident tile limit. For example, `fieldTiles(checkpoint, 0.5, 32, 8)`
caches up to eight 16 m squares. `read(-1, 0)` returns a copy with x varying
fastest, starting at x = −16 m and z = 0 m. Replace the view when the
checkpoint changes. Eviction removes cached samples only. The application
retains ownership of the field coefficients and outstanding commands.

### Incoming rain in still air

For a reference calculation, add `stillAir: { diameterMm: 2, liquidKgM3: 1000 }`
inside the `hillside` provider's `arrivals` configuration. The committed
lake state then includes `incomingRain`. Its `speedMps` describes terminal
fall at reference air density. The interval totals `equivalentDrops`,
`downwardKgMps` and `energyJ` cover direct rainfall only. Equivalent count
can be fractional. Each diameter must be between 1 and 3 mm. For multiple classes replace
`diameterMm` in `stillAir` with the following array.

```ts
const bins = [
  { diameterMm: 1, relativeCount: 1 },
  { diameterMm: 2, relativeCount: 1 },
]
```

Use increasing diameters and positive relative counts measured at the
surface. Equal counts here allocate eight ninths of the water to the
larger class. Read `energyJ` directly. Squaring the mass-weighted
`speedMps` would underestimate the energy of a mixture.
Omit this option for turbulent conditions. The diagnostic applies no force.

### Multiple correlated field components

Call `fieldSpectrum` from the SDK environment module with a Float64Array.
Start with seed, tick, substep, interval seconds, mean and band count.
Append one row per strictly increasing stream ID containing that ID,
decay seconds, x and z wavenumbers in rad/m, standard deviation and the
two previous normalized coefficients. Finish with x,z pairs in metres.
At tick and substep zero supply zero coefficients. The result starts with
one updated coefficient pair per band, followed by one scalar per point.
Use identical prior coefficients for every tile and commit once per step.
The native equivalent is `physz_v1_field_spectrum`.

For managed stepping, register `spectralField` from the same module.

```ts
const pressure = spectralField({
  id: "pressure", unit: "Pa", seed: 613, mean: 2,
  bands: [
    { stream: 1, tauS: 1, kxRadM: 1, kzRadM: 0, sd: 0.6 },
    { stream: 2, tauS: 0.5, kxRadM: 0, kzRadM: 1, sd: 0.8 },
  ],
})
const app = createApplication(60, [pressure])
try {
  app.enqueue({ tick: 1, target: "pressure", value: [0, 0, 1, 2] })
  console.log(app.step().state.pressure)
} finally {
  app.dispose()
}
```

Each tick advances all bands once even with no queries. The frame contains
`coefficients` in band order and `values` in query order. Use
`restoreApplication` with the same configuration, recording and committed
frame. These illustrative pressures have no calibrated wind conversion.

### Resume an Alpine Valley simulation

In the playground example, serialize `valley.checkpoint()` with JSON.stringify.
Pass the parsed result as the second argument to `createValley(surface, saved)`
using the same cloth setting. Dispose each instance when finished. Recovery
replays committed inputs from tick zero and verifies the frame before use.
The example accepts next-step inputs only. Camera, display history and UI
controls are outside this checkpoint. Motion revision 2 saves the full SDK shot result, including velocity,
spin, first contact and sand depth. Earlier Valley recordings have a
different application identity and require their original build.

### Pressure wave budget

Use `pressureWaveBudget` from `@snapfzz/physz/bindings.js` in place of
`pressureWaveStep` when the caller needs energy diagnostics. Pass a
Float64Array starting with seconds and kinematic viscosity (m²/s),
followed by one or more groups of wavenumber (rad/m), constant pressure
(Pa), height (m) and vertical speed (m/s).

Each six-value result contains updated height and speed, initial and
final stored energy, pressure work and work minus the change in storage.
The last four entries are in J/m² averaged over a full cosine wavelength.
The signed remainder includes numerical error. Sum only orthogonal modes
over a common domain and multiply by its area for joules. The C equivalent
is `physz_v1_pressure_budget` with capacity in doubles.

To keep the latest budget in a committed application frame, register
`pressureWaves` in the integration phase. This provider starts at rest.
One optional command supplies a constant pressure in Pa for each mode
for one tick. Omit the command to let the modes evolve freely.

```ts
import { createApplication } from "@snapfzz/physz/application.js";
import { pressureWaves } from "@snapfzz/physz/environment.js";

const app = createApplication(60, [
  pressureWaves({ id: "lake", viscosityM2s: 1e-6, wavenumbersRadM: [100, 200] }),
]);
try {
  app.enqueue({ tick: 1, target: "lake", value: [1, -2] });
  console.log(app.step().state.lake);
} finally {
  app.dispose();
}
```

The flat array uses the same six entries per mode as the direct call.
Pressure is prescribed externally. The provider does not debit an air parcel.

### Spectral pressure forcing

Set `waveViscosityM2s` on a `spectralField` with `unit: "Pa"` to advance
deep-water waves from its current pressure coefficients. For example,
use `waveViscosityM2s: 1e-6` for a prescribed freshwater control. Each
band needs a nonzero wavevector unique up to sign. Its two real
coefficients drive cosine and sine modes separately. The spatially
uniform mean affects pressure samples only.

The frame adds `waves` with two six-value budget rows per band, cosine
first. The surface starts at rest. Point queries do not apply forces.
Use this state directly instead of applying the same field again via
`pressureWaves`. This one-way forcing does not remove work from an
atmospheric reservoir. Omitting the option preserves field-only replay.

### Periodic pressure work

Use `periodicPressure` from `@snapfzz/physz/bindings.js` for a rectangular
periodic domain. Pass a Float64Array with width and length in metres,
fractional carry in µJ (initially zero), step seconds and viscosity in m²/s.
Append nine values per band. Supply signed integer x and z harmonic indices,
pressure scale in Pa, normalized cosine and sine coefficients, then the
cosine height and speed followed by the sine height and speed in SI units.

After the two budget rows per band, read the last two values as signed
whole µJ into water and next fractional carry. Submit the whole amount
once in the energy slot of a matching regional window. Only advance
the heights, velocities and carry after the ledger commits. For manual transfers, persist them
alongside the recording to resume forcing. World replay reuses recorded
transfers. It does not reconstruct the external field or its energy supply.

For automatic transfers and recovery, use [World revision 17](WORLD-ENTITY.md#periodic-pressure-ownership).
