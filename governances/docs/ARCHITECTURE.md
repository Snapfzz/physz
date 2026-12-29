# PhysZ architecture and proposed API

## Scope and ownership

Snapfzz maintains PhysZ under [Apache-2.0](../../LICENSE). The framework includes the core, public interfaces, shared adapters, example presets, benchmarks and offline evaluations. Goozz UI is an optional consumer. Keep proprietary game code out of fixtures.

A service can embed the same headless world as a local application. Transport, identity and storage belong to the host. Compare matching inputs and model versions using the same tolerances across hosts.

Use the full name Snapfzz PhysZ to distinguish the project from [Fusion Engine Labs](https://github.com/Fusion-Engine-Labs/physZ), [another PhysZ repository](https://github.com/egorusakov373-design/PhysZ) and [ZXEngine](https://github.com/AshenvaleZX/ZXEngine). The proposed npm name is `@snapfzz/physz`. Registry reservation and trademark clearance remain unconfirmed.

## Design principles

Three execution modes share model definitions, units and validity limits. Streaming hosts supply ticks. Batch hosts replay finite workloads. [Scene assessment](WORLD-MODELS.md) evaluates partial evidence on demand without a clock or renderer. Only time-dependent claims with sufficient initial conditions invoke a solver. Preserve missing values when moving between modes.

Applications declare the laws that apply. PhysZ schedules the systems, validates their results and publishes events. A world runs inside the host process or headlessly, without a network service, account, generator or CLI.

- **Inversion of control.** The host supplies observations, input and any required clock. PhysZ owns the order of force calculations, energy exchange and validation.
- **Explicit dependencies.** Modules declare inputs, services and parameters. At creation, bind each requirement to exactly one provider. For example, thermal contacts can come from declared links or a Cannon adapter. Prefer typed constructors over runtime reflection.
- **Composition.** Systems read the same starting snapshot and contribute changes. One owner commits each result. Distinguish previous-tick reads from same-tick dependencies. Reject missing providers, duplicate writers and same-tick cycles before execution.
- **Portability.** Keep physics independent of meshes and cameras. Each model declares units, domain limits, test cases, tolerances and workload. Adding a second module should leave the host loop unchanged.

## Physical state and passive observers

[ADR-004](../adrs/ADR-004-observed-phenomena.md) distinguishes model outputs from passive observation. The application observation phase computes declared in-graph outputs such as energy. These participate in validation and replay. Passive observers run after commit and cannot supply same-tick dependencies. A downstream solver reads a physical quantity such as water pressure directly from its provider. It must continue operating when no observer is installed.

## Proposed interfaces

| Surface | Language | Responsibility |
|---|---|---|
| Web | TypeScript with ESM and declarations | Configure worlds, submit commands and read state from Three.js or plain JavaScript |
| Core | Rust | Shared formulas, scheduling, validation and conservation rules |
| Web bridge | Rust with wasm-bindgen | Initialize WASM asynchronously and transfer state in batches |
| Native bridge | Versioned C ABI | Support Unity C#, Godot GDScript via C++ GDExtension and Unreal C++ or Blueprint |

The [offline SDK example](../../docs/GETTING-STARTED.md#offline-sdk) uses the current ESM surface. A fixed world takes one step per host tick. An elapsed world receives seconds and returns skipped time. Both expose copied temperature arrays in preset order. Command events retain submission order within a tick and are delivered after a host call. Event handlers may enqueue commands strictly beyond the committed tick.

## Functional state transitions

Keep clock and solver calculations independent of host time, rendering and I/O. The [clock](../../packages/core/src/clock.rs) takes a value and returns a candidate clock. The host runs ticks from the previous tick plus one through the candidate tick, inclusive. Publish each validated tick in order. If a tick fails, retain the last successful snapshot and suspend the world. The candidate alone is never proof of successful execution.

In the TypeScript SDK, prefer typed transformations over shared mutable state. Keep temporary sets local to a decoder call. Consider a utility library when repeated pipelines justify its runtime and packaging cost. Keep the Rust tick loop independent of JavaScript.

## World lifecycle

1. **Create.** Validate inputs at the Rust boundary, resolve providers, allocate buffers and initialize in dependency order. On failure release initialized resources and return an error code and parameter path.
2. **Advance.** Use advance(seconds) for variable frame deltas or step() once per matching host tick. Reject mixed clocks. Reuse the host accumulator and render loop where present.
3. **Tick.** Number ticks from one. Apply queued commands in insertion order before computing the next state. Reject past commands. Collect contributions, run any owned solver and validate before committing. On nonfinite output stop at the last valid state and report module, body and tick. An external solver cannot be rewound by PhysZ.
4. **Publish.** Expose committed state through readState(). Emit events in tick and submission order. Callbacks can only enqueue future commands. Batch WASM transfers, avoid frame-by-frame JSON and distinguish tolerance warnings from invalid inputs.
5. **Dispose.** Release resources in reverse order, clear listeners and pending commands, allow repeated disposal and reject later steps. Worlds must remain independent.

## Runtime boundaries

- Start with core and thermal Rust crates. Consider glam for vectors and Serde for presets when needed. Use a fixed 60 Hz trial with interpolated rendering.
- Mechanics is optional. Consider Rapier for new web games and keep Cannon in Orbit. If the host owns the solver, submit contributions before its step and read contacts afterward for the next tick. Otherwise advance the owned solver once. Apply gravity once.
- Use SI units and a right-handed Y-up frame internally. Set the adapter up axis to Y or Z at creation. Gravity is an independent vector. For Unreal default positions in centimeters use 100 × (−z, x, y). Test rotations separately. Mesh scale does not determine physical units.
- Version environment, material and body presets. Validate live changes at tick boundaries. Recreate the world when changing solver or axes. Distinguish conductivity in W/(m·K) from link conductance in W/K. Reject nonfinite values, nonpositive mass or heat capacity, negative conductance, unknown IDs and conflicting solvers.

## Reference and integration checks

For two isolated bodies with heat capacities of 100 J/K, initial temperatures of 350 K and 250 K and conductance of 10 W/K, the temperature gap after t seconds is 100 exp(−0.2t) K. At five seconds expect 318.394 K and 281.606 K. The equilibrium limit is 300 K. Transfer equal and opposite energy. Zero conductance or separation must stop exchange.

- Target 0.01 K absolute error at five seconds and relative energy drift at most 10⁻⁵ against positive initial total energy. Test unequal capacities, equilibrium and a change on tick 120. Temperatures must never cross.
- Compare tick 300 under identical commands at 30, 60 and 120 render FPS. Test teardown during loading and repeated disposal. Avoid duplicate animation loops and per-body buffer allocation each tick.
- Basic Science calls mount synchronously after import in scene-runner.js. Await WASM before mounting and support update(0, STATIC_T). In Orbit, read contacts after world.step in cargo.js. Validate Orbit before changing Space Inhabitats.
- After warm-up compare scenes with PhysZ enabled and disabled for 20, 100 and 500 pairs. Record p50 and p95, memory, load time, compressed size and separate mobile results. The 100-pair desktop goal of 2 ms p95 covers PhysZ alone. Measure full-frame performance separately.

## Beyond the prototype

Add fields, buoyancy and Rapier, then try one preset across two solvers. Prioritize breakable links, fluids, optics and electromagnetism by application requirements. Introduce a C ABI with handles, batched buffers and error codes when a native project needs it. Each Unity, Godot or Unreal integration must pass the fixtures, axis conversions and an exported player build.

Follow the [validation runbook](../runbooks/RB-001-check.md) and [workspace rules](../../AGENTS.md). Before distributing, review target-specific Cargo and npm dependencies, generated code, WASM, fonts and assets. Prefer MIT, BSD and Apache-2.0. Retain applicable copyright, license, NOTICE and modification notices. Block distribution where rights remain unclear.

## Environmental inputs · planned

Keep units, time conversion, spatial scope, uncertainty and conservation checks in PhysZ. A climate profile supplies seasonal context. Weather supplies local conditions over intervals. Water models consume precipitation and boundary flows, carrying storage between intervals. Split updates at observation boundaries so a render loop cannot apply a daily total once per frame.

The book application joins HRLWM references with physical inputs and calls the same models as other hosts. Keep manuscript parsing, historical calendars and canon outside the physics core. A direct request and its adapted equivalent must agree before enabling the adapter.

## Regional contract · proposed

The [regional requirements](SRS.md#region--f79f84) describe future providers. Keep the same application lifecycle. Pass terrain, forcing series and material references through provider configuration. The following design sketch is intentionally outside the current [Simulation type](../../docs/WORLD-ENTITY.md#regional-world-api).

```ts
const modules = [
  { provider: "solar@1", config: { terrain, irradiance, sunDirection } },
  { provider: "canopy@1", config: { stands, wind, rainfall } },
  { provider: "catchment@1", config: { terrain, soils, outlets } },
  { provider: "slope@1", config: { terrain, strength, porePressure } },
  { provider: "rock-water@1", config: { basin, bed, materials } }
];
```

Each forcing carries timestamps, units, coordinates and source revision. Missing coverage must surface explicitly. Swap prescribed inputs for validated simulated providers only when ownership is unambiguous. Keep flood and slope failure labels in passive observers. Checkpoint exchanges at synchronized boundaries. Read the [delivery plan](PLAN.md#regional-worlds-and-feedback) before using this sketch.

## Cloth module · proposed

Rust owns fabric topology, material parameters, constraints and dynamic state. Hosts provide collider transforms, attachment poses and environmental inputs at tick boundaries. Publish topology once per revision and batch vertex updates for rendering. Three.js consumes the same snapshots as replay clients. Keep garment seams and body attachments outside the renderer. Select the solver after comparing the [cloth fixtures](../../benchmarks/README.md#cloth-and-clothing) across resolutions.

## Construction primitives · F07 and F08

The [SDK decoder](../../packages/sdk/preset.ts) accepts a JSON string representing one thermal module followed by an optional contacts module with a boolean connected field. It returns the existing flat ThermalPreset. Input follows JSON.parse semantics, including last value wins for repeated keys. Each body supplies exactly one absolute temperature. Celsius is converted to kelvin. Temperature differences and bulk conductivity are rejected in place of absolute temperature and link conductance. PresetError exposes kind and path.

```json
{
  "schemaVersion": 1, "hz": 60, "upAxis": "Y",
  "modules": [{
    "type": "thermal",
    "bodies": [
      {"id":"a","temperatureC":20,"heatCapacityJPerK":100},
      {"id":"b","temperatureK":250,"heatCapacityJPerK":100}
    ],
    "links": [{"id":"ab","from":"a","to":"b","conductanceWPerK":10}]
  }]
}
```

The [Rust resolver](../../packages/core/src/modules.rs) takes module declarations for one world and returns registration indices in initialization order. A provider must precede its same-tick consumers. Registration order breaks ties between ready modules. Previous-tick observations come from snapshots and introduce no edge. The resolver reports the actual cycle separately from blocked consumers.

`WorldModules::start` validates the entire graph before invoking the host factory. Each call receives the module declaration and its providers in `requires` order. The factory chooses the application type and can clone service handles for use after construction. Use fresh mutable state per world. The framework cannot prevent a factory from sharing external handles. Dropping the world or returning an initialization error drops stored instances in reverse order. The failing constructor owns cleanup of its partial state.

The [integration example](../../packages/core/tests/world.rs) uses synthetic wind and drag functions to test binding. It does not simulate cloth. The [thermal runtime](../../packages/replay/src/world.rs) validates serialized inputs, stages each pair from the same committed temperatures and swaps buffers only after all pairs succeed. The Playground uses the SDK sample function for its open thermal system. It does not model a pot as an isolated pair.

## Review proposal · JSON and the browser boundary

Use serde_json at the Rust adapter boundary to parse configuration once, then reuse typed thermal validation. This keeps the core and solver independent of the serialization library. A JavaScript-only validator would leave direct Rust callers unchecked. A custom parser would require maintaining number, escape and nesting rules. The tradeoffs are additional WASM size and parser dependencies. Reject invalid inputs before running any factory and retain shared rejection fixtures as the compatibility gate.

The adapter crate also contains the native replay runner. Its benchmark entry point embeds the conformance fixture. Before publishing a general-purpose SDK, review that coupling, the initial size measurement and third-party notices. Cargo.lock pins serde_json 1.0.157, itoa 1.0.19, memchr 2.8.4, serde_core 1.0.230 and zmij 1.0.23. The lock also resolves serde and serde_derive 1.0.230. All offer MIT terms. Use the dependency tree for the actual target when assembling notices.

## F20 · Centre-of-mass loads

The [Rust adapter](../../packages/core/src/mechanics.rs) accepts a dynamic body's mass in kg, gravity vector in m/s², fluid density in kg/m³, displaced volume in m³ and impulse in N·s. The [web SDK](../../packages/sdk/runtime.ts) exposes the same calculation through submitLoads. Submit once before each solver tick and pass a zero impulse after the tick that receives a kick. Use the solver's coordinate frame consistently.

With solver gravity enabled, supply its actual acceleration and select solver ownership. PhysZ sends only the buoyant force −ρVg. With framework ownership disable the solver's gravity for that body. PhysZ sends (m − ρV)g. The host computes displaced volume and applies the resulting force and impulse at the centre of mass. The solver alone integrates motion and resolves collisions. This model excludes drag, torque and free-surface geometry. See [Cannon fixtures](../../benchmarks/README.md#mechanics--f20).

## Native boundary · F22 review proposal

The [C header](../../packages/native/include/physz.h) exposes a versioned, fixed-step thermal world. Call physz_negotiate with an inclusive version range before using v1. Pass the same UTF-8 preset as the SDK, without a trailing NUL. Query the required number of doubles, allocate the output once and reuse it. Read committed temperatures in preset order and the integer tick. A short buffer leaves the tick and temperatures untouched. A failed step preserves the last commit. Destroy the world before unloading the library.

Handles use a monotonic process-local counter for the lifetime of the loaded library. Each world belongs to the thread that created it. Calling from a worker thread requires that thread to create its own world. Never persist handles across library reloads. A shared registry would require thread-safe providers. Thread-local ownership preserves the existing single-threaded provider contract.

The dedicated native crate denies unsafe code outside the FFI module. The shared crates retain the workspace prohibition. Rust checks nulls, alignment, declared capacity and stale IDs. The caller must guarantee allocation size, pointer lifetime and non-overlap. A panic caught during unwinding maps to PHYSZ_INTERNAL. Discard that world. This cannot recover from invalid host memory or process aborts. No allocation crosses the ownership boundary.

The native consumer test uses a POSIX C compiler with pthreads. Engine bindings, coordinate conversion and exported-player checks remain separate milestones.

## Application runtime · F55–F64

The optional ESM entry `dist/sdk/systems.js` exports createApplication, thermal, mechanics, materials, replay and verifyReplay. A plugin supplies a unique ID, revision, phase, declared dependencies, replay configuration and synchronous factory. Its ID is the provided capability. Register another factory with that ID and a distinct revision to replace it. Factories must allocate fresh state and capture immutable settings. Treat plugins as trusted code. Only finite data may cross the snapshot boundary.

The application schedules loads, integration, contact, deformation and observation in that order. Ties preserve registration order. A system can read its declared current inputs and the previous committed frame. Each system consumes its ordered commands at the start of its update. Atomic solvers retain ownership of internal contact substeps. Observers receive every successful tick via onCommit, including intermediate ticks in a long frame. Callback exceptions are reported after the batch. A solver failure suspends the application. Recreate it from the recording to recover.

The Rust [pipeline](../../packages/core/src/pipeline.rs) decides when a tick starts, which provider may finish next, how many events it may stage and when the tick commits. It also holds the committed counters and the stopped state. The SDK and native hosts keep payloads and staged outputs, and publish them only after a successful commit. After a failure the SDK always stops, because private solvers may already have advanced. A native host may retry the same tick only if no provider changed private state. Disposal releases providers in reverse construction order.

A recording identifies the schedule and configuration within a matching build. Persist the build revision alongside it. Tick traces exclude diagnostic timings. The command log permits 65,536 commands, an elapsed call accepts at most one second, and a single replay is limited to one million ticks. Hosts own backpressure and long-term storage. Headless consumers run the same application in process. No network listener is installed.

The optional `supports.js` entry initializes a second embedded WASM module for the Rust support graph. It accepts node IDs, anchor IDs and edges with thresholds in N·s. A command is [edge index, x, y, z] in N·s. A break reports lost connectivity only. It does not solve moving ropes.
