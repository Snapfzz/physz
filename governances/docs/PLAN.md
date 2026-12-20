# PhysZ · Feature-driven delivery plan

Workspace 0.0.1 · [Requirements](SRS.md) · [Architecture and proposed API](ARCHITECTURE.md) · [Estimation policy](../ESTIMATES.md)

## Domain model

A host supplies a loop, a finite replay or a single structured claim. Only simulations require a clock. A world owns its tick, configuration and command queue. A module declares inputs and outputs. A body owns thermal state. A link exchanges energy between bodies. An adapter supplies contacts or time. An evaluation checks physical invariants and a benchmark records a workload against a revision.

The tables decompose each feature set into independently reviewable outcomes. IDs are stable. Each row names its prerequisites, requirement group and exit evidence. Done means implemented within the stated boundary. Planned means no completion claim. Version 0.0.1 identifies the repository snapshot, not a published SDK.

## Foundation and measurement

| ID | Feature | Needs | SRS | Status and evidence |
|---|---|---|---|---|
| F01 | Convert a nonzero clock rate to seconds | — | CLK | Done · [core](../../packages/core/src/lib.rs) |
| F02 | Advance one isolated thermal pair in Rust | F01 | HEAT | Done · [thermal](../../packages/thermal/src/lib.rs) |
| F03 | Check analytical temperature and energy | F02 | HEAT | Done · Rust tests and [reference suite](../../benchmarks/thermal.test.mjs) run separately |
| F04 | Describe a thermal link in TypeScript | — | DATA | Done · [types only](../../packages/sdk/index.ts) |
| F05 | Identify each reference measurement by revision | F03 | PERF | Done · [clean 0.0.1 sample](../../benchmarks/results/js-reference-v0.0.1-p1-1f7b354.json) |
| F06 | Compare one fixture across Rust, browser WASM and JS | F02–F05 | PORT | Done · [pair-v1 replay](../../benchmarks/parity.mjs) |

## World and modules

| ID | Feature | Needs | SRS | Status and exit evidence |
|---|---|---|---|---|
| F07 | Reject invalid world presets before allocation | F04 | DATA | Partial · [typed Rust thermal presets](../../packages/thermal/src/preset.rs) and [negative fixtures](../../packages/thermal/tests/preset.rs). Dynamic module and wire input validation pending |
| F08 | Resolve module providers per world | F07 | MOD | Missing, duplicate and cyclic providers rejected |
| F09 | Advance an isolated world by ticks or elapsed time | F01,F08 | CLK | Two independent worlds and equivalent render schedules |
| F10 | Apply ordered commands at tick boundaries | F09 | CMD | Two commands on one tick and rejection of late input |
| F11 | Transfer heat while contact exists | F02,F10 | HEAT | Disconnect and reconnect trace, no heat on separation |
| F12 | Publish snapshots and events after commit | F11 | STATE | Fault injection preserves last valid state |
| F13 | Reset, replay and dispose worlds | F12 | STATE | Same-seed replay, repeated disposal and cancellation |

## Web, integration and release

| ID | Feature | Needs | SRS | Exit evidence · all planned |
|---|---|---|---|---|
| F14 | Load the typed WASM package in a clean web app | F06,F13 | WEB | Production ESM import and example type check without Rust installed |
| F15 | Render thermal state in Three.js | F14 | HOST | Parent transform and axis round-trip tests |
| F16 | Compare the Basic Science scene with theory | F15 | HOST | Static, paused and live modes, chart and cleanup |
| F17 | Feed Orbit cargo contacts into PhysZ | F14 | HOST | Existing Cannon motion tests and heat-on-contact trace |
| F18 | Enforce runtime and distribution budgets | F16,F17 | PERF | Full tick samples, memory and compressed size report |
| F19 | Validate a candidate distribution offline | F18 | REL | Locked build, dependency notices, migration and rollback rehearsal |

## Later feature sets

| ID | Feature | Needs | SRS | Exit evidence · all planned |
|---|---|---|---|---|
| F20 | Apply gravity, buoyancy and impulses through a solver adapter | F17 | MECH | Free fall, equilibrium and momentum fixtures |
| F21 | Compare a shared preset on Cannon and Rapier | F20 | PORT | Per-observable tolerance report |
| F22 | Expose a versioned native boundary | F19 | ABI | Invalid handles and buffer length tests |
| F23 | Drive Unity from C# | F22 | ABI | Player build and coordinate fixture |
| F24 | Drive Godot through GDExtension | F22 | ABI | Exported game and unload test |
| F25 | Drive Unreal through a runtime plugin | F22 | ABI | Packaged game, centimeter and axis tests |
| F26 | Disconnect a breakable link once | F20 | MECH | Threshold, duplicate event and alternate anchor tests |

Future research includes full fluid dynamics, soft bodies, optics, electromagnetism and waves. Each needs an approved model, validity domain, reference case and performance budget before scheduling. Hosted services and billing stay outside this plan.

## Physical world models · independent of the web prototype

| ID | Feature | Needs | SRS | Exit evidence · all planned |
|---|---|---|---|---|
| F27 | Evaluate a structured claim against a partial scene | — | SCENE | Clock-free request, explicit unknowns and model provenance |
| F28 | Resolve evidence in a world branch at a story time | F27 | EVID | No future facts, sibling branch leakage or invented units |
| F29 | Separate rustle generation from audibility | F27 | SOUND | Winter cases and counterfactuals in the [assessment contract](WORLD-MODELS.md) |
| F30 | Adapt HRLWM references to physical assessments | F28,F29,F31 | EVID | Synthetic book fixture, unchanged source and traceable result |
| F31 | Evaluate decisions and abstentions in batches | F27 | ASSESS | Independent labels, error counts and latency per workload |

## Environment · shared by simulation and scene assessment

| ID | Feature | Needs | SRS | Exit evidence · all planned |
|---|---|---|---|---|
| F32 | Balance water over a bounded area | F27 | WATER | Rainfall volume and storage residual |
| F33 | Assess river flooding | F32 | WATER | Upstream inflow and bank elevation cases |
| F34 | Track snow and ice transitions | F32,F02 | WATER | Mass and energy checks |
| F35 | Resolve local weather | F28 | WEATHER | Spatial and temporal coverage checks |
| F36 | Integrate precipitation | F35,F32 | WEATHER | Rate and accumulation agree |
| F37 | Assess visibility in fog | F35 | WEATHER | Known and missing visibility ranges |
| F38 | Select a regional climate baseline | F28 | CLIMATE | Period and location match |
| F39 | Compare weather with seasonal ranges | F38,F35 | CLIMATE | Rare event remains possible |
| F40 | Separate historical and authored climates | F38 | CLIMATE | Reproducible profile switch |


## Playground · reference before runtime integration

| ID | Feature | Needs | SRS | Status and evidence |
|---|---|---|---|---|
| F41 | Heat, cool and evaporate water | F03 | LAB | JS reference · [analytical checks](../../benchmarks/campfire.test.mjs) |
| F42 | Interact with a campfire offline | F41 | LAB | [Playground](../../packages/playground) · browser checks at 375 and 1280 px |
| F43 | Gate timing on correctness | F41,F05 | LAB | [Combined suite](../../benchmarks/README.md) · separate protocol per workload |
| F44 | Replay Campfire in Rust and browser WASM | F06,F41,F43 | LAB | Done · [campfire-v1 replay](../../packages/replay/src/lib.rs) through heating, boiling, cooling and dry state |
| F45 | Inspect Fire and Water separately | F41,F42 | LAB | [Three.js scenes](../../packages/playground/elements.mjs) · power integration, independent controls and WebGL 2 smoke check |
| F46 | Compare visual changes with fixed inputs | F45 | LAB | Planned · fixed-time captures, hardware frame timings and reviewed visual references |

Keep the JS reference independent. Finish F07 before expanding the runtime. Use F44 to decide whether a shared phase-change API is justified. Each new scene must document units, limits, replay inputs, an independent expected result and a timing workload.

## Cloth and clothing · planned

Start with a hanging fabric panel. Use the same physics for a sewn garment on a moving body. Keep the [acceptance cases](../../benchmarks/README.md#cloth-and-clothing) independent of visual quality.

| ID | Feature | Needs | SRS | Exit evidence |
|---|---|---|---|---|
| F47 | Validate mesh and fabric presets | F07 | CLOTH | Four versioned presets, invalid topology and unit fixtures |
| F48 | Simulate gravity, stretch, shear, bending and folds | F47,F09 | CLOTH | Free fall, pinned corners and bending recovery |
| F49 | Apply steady wind and gusts | F48,F10 | CLOTH | Zero wind baseline and reversed gust replay |
| F50 | Resolve body contact and self-contact | F48 | CLOTH | Drape over a sphere and fold without persistent overlap |
| F51 | Add a standalone Cloth scene beside Fire and Water | F49,F50,F45 | CLOTH | Interactive hanging panel, reset, trace and frame measurements |
| F52 | Simulate a sewn garment on a moving body | F50,F51,F13 | CLOTH | Cape on moving shoulders, seam and collision checks |
| F53 | Couple moisture and heat to fabric | F52,F32,F36 | CLOTH | Rain, drying, mass and energy balances |
| F54 | Evaluate fire exposure and material damage | F53 | CLOTH | Calibrated exposure cases and explicit unsupported outcomes |

F49 accepts a prescribed wind vector before a weather provider exists. F53 requires a reviewed evaporation model. F54 requires material-specific evidence before any ignition claim.


## Foundation follow-up

1. Complete F07 with explicit unit conversions at the boundary. Reject dimension mismatches and separate temperature differences from absolute temperatures. Add versioned material records when a second material needs shared properties.
2. Use F08–F13 for module composition and full world replay. Keep fixed conformance scenarios separate from portable saved worlds.
3. Expand the playground catalog when a second interactive scene ships. Require one analytical case, an adverse input and a replay trace per scene. Compare F18 performance against matching workload versions and hardware.

## Delivery gates

1. Start F27 alongside the simulation track. Run F28, F29 and F31 independently. Gate the optional F30 book adapter on F28, F29 and a passing F31 comparison with direct PhysZ requests. Establish cross-target evidence with F06. F07 can proceed independently. Do not expand the solver list until the reference path works.
2. Complete F07–F13 in dependency order, then F14. Keep engine dependencies outside Rust models.
3. Validate F15–F17 against real integrations. Complete F18–F19 before requesting release approval. F20–F26 are separate follow-up tracks.
4. For each feature, record its owner, requirement, design delta, test and workload before implementation. Review the diff and evidence, then link the accepted commit and update the row. Reopen failed gates. Use the [runbook](../runbooks/RB-001-check.md).

**Forecast status:** unestimated for all open features. The [evidence ledger](../ESTIMATES.md) has no comparable completed agent sessions with measured effort. Dependencies establish order only.
