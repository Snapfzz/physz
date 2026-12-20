# Snapfzz PhysZ implementation plan

20 December 2026 · [Current implementation](../README.md) · [Acceptance criteria](../benchmarks/README.md)

## Scope and ownership

Snapfzz maintains PhysZ under [Apache-2.0](../LICENSE). The framework includes the core, public interfaces, shared adapters, example presets, benchmarks and offline evaluations. Goozz UI is an optional consumer. Keep proprietary game code out of fixtures.

Snapfzz services can consume a released version of PhysZ. After v0.1, a candidate experiment is to submit a core version, seed and preset for headless batch simulation and return results with an error report. Local and hosted runs must meet the same tolerances. Authentication, quotas, billing, storage and worker orchestration belong in the service. Evaluate replay and latency before pursuing multiplayer.

Use the full name Snapfzz PhysZ to distinguish the project from [Fusion Engine Labs](https://github.com/Fusion-Engine-Labs/physZ), [another PhysZ repository](https://github.com/egorusakov373-design/PhysZ) and [ZXEngine](https://github.com/AshenvaleZX/ZXEngine). The proposed npm name is `@snapfzz/physz`. Registry reservation and trademark clearance remain unconfirmed.

## Design principles

Games declare the laws that apply. PhysZ schedules the systems, validates their results and publishes events. A world runs inside the game process or headlessly, without a network service, account, generator or CLI.

- **Inversion of control.** The host supplies time, input and engine data. PhysZ owns the order of force calculations, energy exchange and validation.
- **Explicit dependencies.** Modules declare inputs, services and parameters. At creation, bind each requirement to exactly one provider. For example, thermal contacts can come from declared links or a Cannon adapter. Prefer typed constructors over runtime reflection.
- **Composition.** Systems read the same starting snapshot and contribute changes. One owner commits each result. Distinguish previous-tick reads from same-tick dependencies. Reject missing providers, duplicate writers and same-tick cycles before execution.
- **Portability.** Keep physics independent of meshes and cameras. Each model declares units, domain limits, test cases, tolerances and workload. Adding a second module should leave the game loop unchanged.

## Proposed interfaces

| Surface | Language | Responsibility |
|---|---|---|
| Web | TypeScript with ESM and declarations | Configure worlds, submit commands and read state from Three.js or plain JavaScript |
| Core | Rust | Shared formulas, scheduling, validation and conservation rules |
| Web bridge | Rust with wasm-bindgen | Initialize WASM asynchronously and transfer state in batches |
| Native bridge | Versioned C ABI | Support Unity C#, Godot GDScript via C++ GDExtension and Unreal C++ or Blueprint |

Use typed configuration objects with a shared preset and fixture schema. Keep engine-specific input, contact and display logic in adapters. The example below is a design proposal. The current SDK exports types only.

```ts
import { PhysZ, thermal } from '@snapfzz/physz'

const world = await PhysZ.create({
  hz: 60,
  modules: [thermal({
    bodies: [
      { id: 'a', temperatureK: 350, heatCapacityJPerK: 100 },
      { id: 'b', temperatureK: 250, heatCapacityJPerK: 100 }
    ],
    links: [{ id: 'ab', from: 'a', to: 'b', conductanceWPerK: 10 }]
  })]
})

world.enqueue({ tick: 120, type: 'thermal.setConductance',
                link: 'ab', conductanceWPerK: 5 })

// Called by the existing game loop with elapsed seconds.
function update(dtSeconds: number) {
  world.advance(dtSeconds)
  return world.readState()
}

function dispose() {
  world.dispose()
}
```

The example changes conductance at tick 120. Compare against a piecewise solution. Omit the command for the constant-conductance reference. Reject overlapping pairs until a network solver is available.

## World lifecycle

1. **Create.** Validate inputs at the Rust boundary, resolve providers, allocate buffers and initialize in dependency order. On failure release initialized resources and return an error code and parameter path.
2. **Advance.** Use advance(seconds) for variable frame deltas or step() once per matching host tick. Reject mixed clocks. Reuse the host accumulator and render loop where present.
3. **Tick.** Number ticks from one. Apply queued commands in insertion order before computing the next state. Reject past commands. Collect contributions, run any owned solver and validate before committing. On nonfinite output stop at the last valid state and report module, body and tick. An external solver cannot be rewound by PhysZ.
4. **Publish.** Expose committed state through readState(). Emit events in stable ID order. Callbacks can only enqueue future commands. Batch WASM transfers, avoid frame-by-frame JSON and distinguish tolerance warnings from invalid inputs.
5. **Dispose.** Release resources in reverse order, clear listeners and pending commands, allow repeated disposal and reject later steps. Worlds must remain independent.

## Runtime boundaries

- Start with core and thermal Rust crates. Consider glam for vectors and Serde for presets when needed. Use a fixed 60 Hz trial with interpolated rendering.
- Mechanics is optional. Consider Rapier for new web games and keep Cannon in Orbit. If the host owns the solver, submit contributions before its step and read contacts afterward for the next tick. Otherwise advance the owned solver once. Apply gravity once.
- Use SI units and a right-handed Y-up frame internally. Set the adapter up axis to Y or Z at creation. Gravity is an independent vector. For Unreal default positions in centimeters use 100 × (−z, x, y). Test rotations separately. Mesh scale does not determine physical units.
- Version environment, material and body presets. Validate live changes at tick boundaries. Recreate the world when changing solver or axes. Distinguish conductivity in W/(m·K) from link conductance in W/K. Reject nonfinite values, nonpositive mass or heat capacity, negative conductance, unknown IDs and conflicting solvers.

## Web prototype milestones

Every milestone adds [evaluation cases](../evals/README.md) and [measurements](../benchmarks/README.md). The JavaScript reference is the starting point. Native adapters need their own baselines.

| Milestone | Work and acceptance criteria | Person-days |
|---|---|---:|
| 0 | Settle units, schema and dependency licenses. Lock dependencies and run a shared fixture on native Rust and browser WASM. Resolve toolchain failures before expanding the model set. | 1–2 |
| 1 | Implement world creation, scheduling, thermal contacts, reset and snapshots. Reject invalid dependency graphs and isolate two worlds. | 3–4 |
| 2 | Ship a trial ESM build with types and presets to a clean Three.js consumer. Verify the example, tick-specific changes and recreation without a Rust install in the game. | 3–5 |
| 3 | Add a Basic Science scene. Plot temperature and error. Verify static mode, pause, navigation and cleanup without loading PhysZ for unrelated lessons. | 2–3 |
| 4 | Use cannon-es contacts between two Orbit cargo boxes. Stop heat transfer on separation. Preserve motion and existing cargo tests. Keep camera and mesh dependencies outside core. | 2–4 |
| 5 | Review performance, licensing, embedding docs, package contents, known limits and rollback before an internal trial. | 2–3 |

The 13–21 person-day estimate covers one developer on the web prototype. It excludes hardware delays, CI automation, services and public release.

## Reference and integration checks

For two isolated bodies with heat capacities of 100 J/K, initial temperatures of 350 K and 250 K and conductance of 10 W/K, the temperature gap after t seconds is 100 exp(−0.2t) K. At five seconds expect 318.394 K and 281.606 K. The equilibrium limit is 300 K. Transfer equal and opposite energy. Zero conductance or separation must stop exchange.

- Target 0.01 K absolute error at five seconds and relative energy drift at most 10⁻⁵ against positive initial total energy. Test unequal capacities, equilibrium and a change on tick 120. Temperatures must never cross.
- Compare tick 300 under identical commands at 30, 60 and 120 render FPS. Test teardown during loading and repeated disposal. Avoid duplicate animation loops and per-body buffer allocation each tick.
- Basic Science calls mount synchronously after import in scene-runner.js. Await WASM before mounting and support update(0, STATIC_T). In Orbit, read contacts after world.step in cargo.js. Validate Orbit before changing Space Inhabitats.
- After warm-up compare scenes with PhysZ enabled and disabled for 20, 100 and 500 pairs. Record p50 and p95, memory, load time, compressed size and separate mobile results. The 100-pair desktop goal of 2 ms p95 covers PhysZ alone. Measure full-frame performance separately.

## Beyond the prototype

Add fields, buoyancy and Rapier, then try one preset across two solvers. Prioritize breakable links, fluids, optics and electromagnetism by game needs. Introduce a C ABI with handles, batched buffers and error codes when a native project needs it. Each Unity, Godot or Unreal integration must pass the fixtures, axis conversions and an exported player build.

Follow the [validation runbook](../governances/runbooks/RB-001-check.md) and [workspace rules](../AGENTS.md). Before distributing, review target-specific Cargo and npm dependencies, generated code, WASM, fonts and assets. Prefer MIT, BSD and Apache-2.0. Retain applicable copyright, license, NOTICE and modification notices. Block distribution where rights remain unclear.
