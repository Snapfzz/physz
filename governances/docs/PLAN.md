# PhysZ · Framework vision and engineering plan

Workspace 0.0.1 · [Foundations implementation checklist](FOUNDATIONS.md) · [Requirements](SRS.md) · [Architecture and proposed API](ARCHITECTURE.md) · [Estimation policy](../ESTIMATES.md)

## Vision

The visual ambition is photorealistic materials and motion, cinematic composition and light, and hyperrealistic close-ups that reveal effects such as evaporation or surface deformation. A renderer should preserve scale and continuity across frames. Changing the camera, exposure or level of detail must preserve the underlying simulation and replay. Headless use remains a first-class path.

PhysZ aims to make the physical rules of a world portable, programmable and testable. An application should be able to describe a world once, run it interactively or headlessly, and explain why a physical outcome followed from its inputs. A game, a science lesson, a simulation service and a novel can share the same definitions of materials, units and laws.

A world evolves from its initial conditions, laws and physical inputs. Observers may describe the result at different scales without changing that evolution. [ADR-004](../adrs/ADR-004-observed-phenomena.md) defines the boundary.

World size is independent of the number of objects visible or resident on one device. Preserve physical identity across representations and partitions. One million is a workload parameter. Capacity claims require measured execution within declared accuracy and resource budgets.

Scientific improvement continues throughout each model’s lifetime. Review every active model quarterly, including unchanged solvers. Turn reproducible gaps into benchmark cases and prioritize revisions by measured error within the supported regime. Agents track primary research worldwide, test proposed changes against independent evidence and preserve the reasoning behind both adoption and rejection.

### What the framework owns

The NestJS analogy is inversion of control. The application chooses the rules and provides observations. PhysZ connects the modules, manages their lifetimes, schedules computation, validates results and publishes consistent state. A developer should be able to add a module or replace a provider without rewriting the host loop or editing framework internals. A library consumer can embed the runtime directly without a project generator, network service or required renderer.

**Integration checkpoint (open).** Alpine Valley advances independent domains through one SDK application step. The [Three.js viewer](../../packages/playground/viewer.ts) and headless runner share the same [simulation](../../packages/playground/world.ts). Verify a single framework tick with Rust-owned contact and thermal models. Swap a provider without editing the host loop. Force the downstream provider to fail and verify that neither model commits state or emits events. Replay the same inputs headlessly and in Three.js at 30, 60 and 120 render frames per second and compare state at identical simulation ticks. Record cross-target results for Rust, WASM and C separately.

- **Define a world.** Compose parameterized modules and versioned material profiles. Declare units, boundary conditions, model limits and any fictional laws. Changing a law creates a distinct, reproducible profile.
- **Run a world.** Advance in real time, step through an experiment, or replay a recorded workload in a headless process. Independent worlds can use different clocks, providers and laws without sharing mutable state.
- **Connect physical systems.** Wind can move cloth, rain can change its mass, and heat can dry it. Each interaction has an explicit source, units and state owner. A renderer can change the appearance without changing the physical result.
- **Assess incomplete scenes.** A caller can ask whether winter wind could rustle leaves without simulating an entire season. Separate source motion from audibility. Report assumptions, missing evidence and unsupported mechanisms. The book retains its narrative and historical authority.
- **Move between hosts.** Reuse the same physical definitions and fixtures across Rust, browser WASM, Three.js and Unity, Godot and future Unreal adapters. Compare observable results within declared tolerances. Expose unsupported capabilities at the boundary.
- **Explain and verify.** Trace a result to inputs, model revision, solver settings and events. A failing replay should identify the first divergent tick or claim. Report numerical accuracy, performance and visual quality separately.

A practical test of this vision is whether a host can exchange a contact provider, replay the same contact history without graphics, and recover the same thermal state within tolerance. A separate test is whether an assessment can state exactly which evidence is missing. Neither depends on the visual realism of a demo.

## Current engineering scope

F07–F15 establish the [thermal reference](FOUNDATIONS.md#completion-record). F16–F24 exercise host boundaries through Godot. F25 requires a packaged Unreal player. F26 and F27 provide connectivity and direct scene assessment. The shared application runtime now drives both mechanics demos. F65–F70 implement the [portable world subset](WORLD-ENTITY.md#portable-description-v2). F71–F73 run storage and passive observations through the application runtime. The portable decoder currently accepts free flight and thermal pairs. Assessment remains clock-free.

## Framework hardening

Owner: PhysZ maintainers. Implementation bdd6a13 and lifecycle checks d77e36a. See [framework tests](../../benchmarks/framework.ts) and the [current boundaries](FOUNDATIONS.md#cross-domain-evidence). Stable IDs extend the FDD without renumbering domain work. The SDK orchestrates host extensions and delegates existing numerical solvers to their current owners. No generator or network transport is required.

| ID | Feature | Needs | SRS | Exit evidence |
|---|---|---|---|---|
| F55 | Compose isolated physics applications | F08,F13 | APP-1 | Two worlds, malformed factory results, failed construction, [reset subscriptions, nested disposal and aggregated teardown errors](../../benchmarks/framework.ts) |
| F56 | Inject replaceable providers | F55 | APP-2 | [Dependency snapshot on reset](../../benchmarks/framework.ts) · missing, duplicate and cyclic dependency rejection · [Rust scheduler](../../packages/core/src/modules.rs) · 256-provider chain and cycle in [WASM](../../benchmarks/framework.ts) and [C](../../benchmarks/native.c) |
| F57 | Resolve versioned material profiles | F56 | APP-3 | [Sand and padding limits](../../benchmarks/fixtures/material-v1.txt) across Rust, WASM and C · [custom resolver isolation](../../benchmarks/framework.ts) |
| F58 | Schedule a physics pipeline | F55,F56 | APP-4 | [Command routing, replay and invalid data rollback](../../benchmarks/framework.ts), loads, contacts, deformation, committed events |
| F59 | Register independent plugins | F58 | APP-5 | External consumer composes thermal and mechanics providers · [Dependency isolation and nested event rejection](../../benchmarks/framework.ts) |
| F60 | Run without graphics | F59 | APP-6 | [Headless and interactive equivalence](../../benchmarks/framework.ts) at 30, 60 and 120 fps and equal commit boundaries on mid-batch failure |
| F61 | Replay inputs across domains | F58 | APP-7 | [Bounded replay](../../benchmarks/fixtures/replay-driver-v1.txt), [tick-zero recording and migration](GETTING-STARTED.md#application-recordings), first divergent tick and [observer mutation, injected commands and cleanup failures](../../benchmarks/framework.ts) |
| F62 | Observe state and failures | F61 | APP-8 | Energy, [routing, provider, commit and listener failures](../../benchmarks/framework.ts), tick timing, committed command and event counts |
| F63 | Connect breakable supports to the SDK | F26,F59 | APP-9 | [Alternate paths and repeated hits](../../benchmarks/fixtures/supports-v1.txt) through Rust, WASM and [native C](../../benchmarks/native.c) · [Graph snapshot and reset](../../benchmarks/framework.ts) |
| F64 | Verify material and mechanics responses | F57,F62 | APP-10 | [WebGL surface checks](../../benchmarks/README.md#webgl-surface-checks), [shared shot snapshots](../../benchmarks/fixtures/shot-v1.txt), [browser trajectories](../../benchmarks/results/browser-shot-50e3f92.json), [offline trajectories](../../benchmarks/results/browser-shot-off-50e3f92.json) and [sand imprint checks](../../benchmarks/README.md#shot-snapshots--f64), [repeated bag impacts](../../packages/core/tests/bag.rs), [browser strikes](../../benchmarks/results/browser-hit-1670cbb.json) and [offline strikes](../../benchmarks/results/browser-hit-off-1670cbb.json), independent checks and timing. Verify [impact, rebound, sliding and rolling](../../packages/core/tests/projectile.rs) before material calibration. |

The clock-free model track uses F28 and F29 independently of the simulation tick. F30 consumes annotated references. F31 measures decisions separately from solver performance. F25 remains an independent host gate.

## World and entity contract

The [input specification](WORLD-ENTITY.md) lists the supported v2 subset. The [TypeScript decoder](../../packages/sdk/world.ts) is additive. Keep the v1 thermal decoder strict. The [world tests](../../benchmarks/world.ts) cover the following boundaries.

| ID | Feature | Needs | SRS | Status and exit evidence |
|---|---|---|---|---|
| F65 | Identify the smallest executable world and body | F07,F14 | WORLD-1 | Thermal v1 verified with [one body](../../benchmarks/fixtures/single-body.json), 300 ticks and seven missing-field rejections in [SDK checks](../../benchmarks/sdk.ts) |
| F66 | Resolve the portable world description | F55,F65 | WORLD-2, WORLD-3 | [Rust profile resolution across WASM and C](../../benchmarks/fixtures/world-profile-v1.txt), provider validation and [required fields and assessment error paths](../../benchmarks/world.ts) |
| F67 | Validate a capability-specific entity | F66 | ENTITY-1, ENTITY-2 | [Shared role matrix](../../benchmarks/fixtures/entity-providers-v1.txt) and [moving thermal pair replay](../../benchmarks/world.ts) |
| F68 | Derive mass, inertia and thermal properties | F57,F67 | ENTITY-3 | [Solid](../../benchmarks/fixtures/mass-v1.txt) and [thermal](../../benchmarks/fixtures/thermal-entity-v1.txt) properties · [source conflicts and provenance](../../benchmarks/world.ts) |
| F69 | Commit entity lifecycle changes | F10,F12,F67 | ENTITY-4 | [Rust, WASM and native transaction cases](../../benchmarks/fixtures/registry-v1.txt), [SDK indexed edits, malformed recorded batches, bound generations, handle ownership and reset](../../benchmarks/world.ts) |
| F70 | Replay and assess the same resolved scene | F27,F29,F61,F68,F69 | WORLD-4, SOUND-1 | [Profile-bound replay, indexed traces, first divergence and read-only assessment](../../benchmarks/world.ts) |


## Domain model

A host supplies a loop, a finite replay or a single structured claim. Only simulations require a clock. A world owns its tick, configuration and command queue. A module declares inputs and outputs. An entity owns state required by its capabilities. A thermal link exchanges energy between two thermal endpoints. An adapter supplies contacts or time. An evaluation checks physical invariants and a benchmark records a workload against a revision.

Run `node benchmarks/requirements.ts` from the repository root to verify requirement coverage, dependency order and local document targets and linked sections. This checks the structure of the plan. Runtime verification is separate.

The tables decompose each feature set into independently reviewable outcomes. IDs are stable. Each row names its prerequisites, requirement group and exit evidence. Done means implemented within the stated boundary. Planned means no completion claim. The workspace version identifies the repository snapshot. Establish package availability independently under LAB-11 and release readiness under REL-1.

## Foundation and measurement

| ID | Feature | Needs | SRS | Status and evidence |
|---|---|---|---|---|
| F01 | Convert a nonzero clock rate to seconds | — | CLK-1 | Done · [core](../../packages/core/src/lib.rs) |
| F02 | Advance one isolated thermal pair in Rust | F01 | HEAT-1 | Done · [thermal](../../packages/thermal/src/lib.rs) · [Unequal capacities](RESEARCH.md#2026-12-21--f02--isolated-pair-relaxation) |
| F03 | Check analytical temperature and energy | F02 | HEAT-3 | Done · Rust tests and [reference suite](../../benchmarks/thermal.test.ts) run separately |
| F04 | Describe a thermal link in TypeScript | — | DATA-1, DATA-2 | Done · [types only](../../packages/sdk/index.ts) |
| F05 | Identify each reference measurement by revision | F03 | PERF-1 | Done · [clean 0.0.1 sample](../../benchmarks/results/js-reference-v0.0.1-p1-1f7b354.json) |
| F06 | Compare one fixture across Rust, browser WASM and TypeScript | F02,F03,F04,F05 | PORT-1 | Done · [pair-v1 replay](../../benchmarks/parity.ts) |

## World and modules

| ID | Feature | Needs | SRS | Status and exit evidence |
|---|---|---|---|---|
| F07 | Reject invalid world presets before allocation | F04 | DATA-1, DATA-2, DATA-3 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Thermal and optional contact schemas |
| F08 | Resolve module providers per world | F07 | MOD-1, MOD-2, MOD-3 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Provider injection and reverse cleanup · [Named cycle and phase diagnostics](../../benchmarks/framework.ts) in the TypeScript application over WASM · [Native index paths](../../benchmarks/native.c) via [physz_v1_schedule_diagnose](../../packages/native/include/physz.h) |
| F09 | Advance an isolated world by ticks or elapsed time | F01,F08 | CLK-1, CLK-2, CLK-3 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Fixed and elapsed world dispatch |
| F10 | Apply ordered commands at tick boundaries | F09 | CMD-1, CMD-2 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Two commands on one tick and rejection of late input |
| F11 | Transfer heat while contact exists | F02,F10 | HEAT-1, HEAT-2 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Disconnect and reconnect trace, no heat on separation |
| F12 | Publish snapshots and events after commit | F11 | STATE-1, STATE-2 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Fault injection preserves last valid state |
| F13 | Reset, replay and dispose worlds | F12 | STATE-3, DATA-4 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Same-seed replay, repeated disposal and cancellation |

## Web, integration and release

| ID | Feature | Needs | SRS | Status and exit evidence |
|---|---|---|---|---|
| F14 | Load the typed WASM package in a clean web app | F06,F13 | WEB-1, WEB-2, WEB-3 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Clean offline ESM consumer creates, steps, reads and disposes a world. [Offline retry](../../benchmarks/results/sdk-browser-offline-v1-781c2f6.json) passed both initializers on three engines after module preload. Cold navigation and WebGL remain separate. |
| F15 | Render thermal state in Three.js | F14 | HOST-1 | Implemented · [verification](FOUNDATIONS.md#completion-record) · Playground renders SDK snapshots. Verify parent transforms, axis round trips and headless replay equivalence |
| F16 | Compare the Basic Science scene with theory | F15 | HOST-2 | [Locally verified](../runbooks/RB-002-candidate.md) · Static, paused and live modes, chart and cleanup |
| F17 | Feed Orbit cargo contacts into PhysZ | F14 | HOST-3 | [Locally verified](../runbooks/RB-002-candidate.md) · Existing Cannon motion tests and heat-on-contact trace |
| F18 | Enforce runtime and distribution budgets | F16,F17 | PERF-1, PERF-2, PERF-3 | [Delivery review open](../runbooks/RB-002-candidate.md#thermal-initialization-at-115a63c) · [Bag WASM split](../runbooks/RB-002-candidate.md#bag-wasm-at-7616be1) reduces full initialization to 116727 gzip bytes. Distribution approval remains open. Full tick samples, memory, five-file thermal budget and [browser delivery](../../benchmarks/results/sdk-browser-load-v1-472f117.json). [Distribution inventory](../../benchmarks/results/sdk-distribution-v1-115a63c.json) awaits baseline review |
| F19 | Validate a candidate distribution offline | F18 | REL-1, REL-2, REL-3, REL-4 | [Locally verified](../runbooks/RB-002-candidate.md) · Locked build, dependency notices, migration and rollback rehearsal. [Offline install and reinstall](../../benchmarks/candidate.ts) exercise thermal, World v2 and gauge-independent storage at e060f77 |

## Native hosts and mechanics

| ID | Feature | Needs | SRS | Status and exit evidence |
|---|---|---|---|---|
| F20 | Apply gravity, buoyancy and impulses through a solver adapter | F17 | MECH-1 | Implemented · [Rust loads](../../packages/core/src/mechanics.rs) and [Cannon fixtures](../../benchmarks/cannon.ts) cover free fall, neutral buoyancy and collision momentum |
| F21 | Compare a shared preset on Cannon and Rapier | F20 | PORT-2 | Implemented · [shared preset and per-observable tolerance report](../../benchmarks/README.md#solver-parity--f21) |
| F22 | Expose a versioned native boundary | F19 | ABI-1 | Implemented · [ABI v1](../../packages/native/include/physz.h) and [native consumer checks](../../benchmarks/native.c). Player validation belongs to F23–F25. |
| F23 | Drive Unity from C# | F22 | ABI-1, ABI-2 | Verified on macOS arm64 · [Provider diagnostics](../../packages/unity/ProviderSchedule.cs) · [C# binding](../../packages/unity/ThermalWorld.cs) and [Player fixture](../../benchmarks/unity/PlayerCheck.cs) |
| F24 | Drive Godot through GDExtension | F22 | ABI-1, ABI-2 | Verified on macOS arm64 · [Thermal and provider bindings](../../packages/godot/thermal.cpp) and [exported game with unload check](../../benchmarks/godot/check.gd) |
| F25 | Drive Unreal through a runtime plugin | F22 | ABI-1, ABI-2 | Partial · [Player procedure](../../benchmarks/README.md#unreal-packaged-player-gate) · [Standalone C++ checks](../../benchmarks/unreal.cpp) passed including [provider diagnostics](../../packages/unreal/Source/PhysZ/Public/PhysZSchedule.h). Unreal build and packaged game remain unverified. |
| F26 | Disconnect a breakable link once | F20 | MECH-2 | Implemented in Rust · [threshold, event and alternate anchor tests](../../packages/core/tests/supports.rs) · [Indexed traversal](RESEARCH.md#2026-12-21--f26--mech-2--support-reachability) |

Future research includes full fluid dynamics, soft bodies, optics, electromagnetism and waves. Each needs an approved model, validity domain, reference case and performance budget before scheduling. Hosted services and billing stay outside this plan.

## Physical world models · independent of the web prototype

| ID | Feature | Needs | SRS | Status and exit evidence |
|---|---|---|---|---|
| F27 | Evaluate a structured claim against a partial scene | — | SCENE-1, SCENE-2 | Implemented · [direct assessment](../../packages/sdk/scene.ts) and [bank overtopping checks](../../benchmarks/scene.ts) |
| F28 | Resolve evidence in a world branch at a story time | F27 | EVID-1 | [Scoped synthetic branches](../../benchmarks/evidence.ts) |
| F29 | Separate rustle generation from audibility | F27 | SOUND-1 | [Conditional sound rules](../../benchmarks/evidence.ts) |
| F30 | Adapt HRLWM references to physical assessments | F28,F29,F31 | EVID-2 | [Synthetic branch parity, missing datum and report field checks](../../benchmarks/evidence.ts) |
| F31 | Evaluate decisions and abstentions in batches | F27 | ASSESS-1 | [Mixed batches and sound-dev-v2 metrics, independent labels pending](../../benchmarks/evidence.ts) |

## Environment · shared by simulation and scene assessment

| ID | Feature | Needs | SRS | Status and exit evidence |
|---|---|---|---|---|
| F32 | Balance water over a bounded area | F27 | WATER-1 | [Single interval](../../benchmarks/environment.ts) |
| F33 | Compare water surface and bank elevation at one point | F32 | WATER-2 | [Constant-area basin](../../benchmarks/environment.ts) |
| F34 | Track snow and ice transitions | F32,F02 | WATER-3 | [Melting point only](../../benchmarks/environment.ts) |
| F35 | Resolve local weather | F28 | WEATHER-1 | [Partial coverage, gaps and overlap conflicts](../../benchmarks/environment.ts) |
| F36 | Integrate precipitation | F35,F32 | WEATHER-2 | [Disjoint intervals](../../benchmarks/environment.ts) |
| F37 | Assess visibility in fog | F35 | WEATHER-3 | [Supplied range](../../benchmarks/environment.ts) |
| F38 | Select a regional climate baseline | F28 | CLIMATE-1 | [Empirical quantiles, coverage and source selection](../../benchmarks/environment.ts) · [30 Boston winters](../../benchmarks/README.md#observed-temperature-reference) |
| F39 | Compare weather with seasonal ranges | F38,F35 | CLIMATE-2 | [Range anomaly](../../benchmarks/environment.ts) |
| F40 | Separate historical and authored climates | F38 | CLIMATE-3 | [Explicit profile switch](../../benchmarks/environment.ts) |


## State evolution and observation

| ID | Feature | Needs | SRS | Exit evidence |
|---|---|---|---|---|
| F71 | Integrate regional water storage over successive intervals | F32,F36,F58 | OBS-1, WEATHER-2 | [Rust, WASM and C interval balance](../../benchmarks/fixtures/storage-v1.txt), [SDK gauge coverage, rollback and replay](../../benchmarks/environment.ts) |
| F72 | Detect transitions between committed measurements | F12,F55 | OBS-2, OBS-3 | [Shared transition cases](../../benchmarks/fixtures/observation-v1.txt) and [observer independence](../../benchmarks/environment.ts) |
| F73 | Compare elevations across the same recorded world | F33,F61,F71,F72 | OBS-4 | [Rust elevation classification](../../packages/core/src/observation.rs), [intervention provenance, replay, reset and datum checks](../../benchmarks/environment.ts) |

Further models need separate physical evidence. Spatial routing requires terrain and fluxes between cells. Slope deformation requires a constitutive model, forces and material state. Deposition changes geometry for subsequent flow steps. Keep these mechanisms distinct from the names a host gives their outcomes.

## Scale and coupled domains

| ID | Feature | Needs | SRS | Exit evidence |
|---|---|---|---|---|
| F74 | Batch motion and index thermal endpoints | F68,F69 | SCALE-1 | [World profile](../../benchmarks/world-profile.ts), [4,096-body runs](../../benchmarks/results/world-v2-step-v2-d71bfac.json), scalar agreement and [late pair rejection before partition transfer](../../benchmarks/fixtures/thermal-abort-v1.txt) across Rust, WASM and C |
| F75 | Separate bodies, particles, mesh elements and field cells | F74 | SCALE-2 | [Rust parcel conversions](WORLD-ENTITY.md#representation-ownership-in-rust) and [exact representation counts](../../benchmarks/fixtures/ledger-counts-v1.txt) tested. [Shared conversion fixture](../../benchmarks/fixtures/ledger-v1.txt) passes Rust, WASM and C. [World v2](WORLD-ENTITY.md#world-v2-conversion-transaction) publishes fixed-step transfers with entity edits. The static basin solver proposes overflow exports. Dynamic exchanges remain open. |
| F76 | Partition active regions recursively and exchange boundary data | F75 | SCALE-3 | [Dense lattice](RESEARCH.md#f76-dense-contact-projection) verified through 16,384 equal masses. [Mixed Cartesian controls](RESEARCH.md#f76-mixed-contact-regression) retain 23 baseline successes and resolve 17 more. Check oblique contacts next. [Resident sphere migration](../../packages/core/src/spatial/exchange/normal.rs) checks contact before reassignment. [Grouped staging](../../packages/core/src/spatial/boundary.rs) matches resident contacts on generated pages. [Disk profile](../../benchmarks/disk-profile.rs) verifies staged publication and abort on independent pairs. [Chain profile](../../benchmarks/chain-profile.rs) covers a single connected x-axis line in sorted, reversed and shuffled storage order. Dense groups and workloads larger than physical memory remain open. [Indexed seed, membership and handoff retry checks](../../benchmarks/world.ts) · [Resident sphere wake plans](WORLD-ENTITY.md#resident-region-wake-plans), [one-tick free-flight candidates](../../benchmarks/fixtures/motion-wake-v1.txt), [shared graph cases](../../benchmarks/fixtures/wake-v1.txt) and exhaustive four-region checks. [Ownership and routing checks](WORLD-ENTITY.md#streamed-sphere-boundaries) cover one million interleaved generations across 256 pages. [Directory scans](WORLD-ENTITY.md#streamed-sphere-boundaries) validate incoming sphere bounds and optionally check ordered generation and geometry fingerprints before publishing worker contacts. Motion pages can also check the original velocities and acceleration before refinement. [Resident ownership handoff](WORLD-ENTITY.md#resident-contact-handoff) covers adjacent commits with stable membership. The Rust test `exhaustive_three_body_handoff` checks all 46,656 combinations of old and new assignments, current contacts and seed flags for three bodies across three regions. [Exact rest](WORLD-ENTITY.md#exact-rest-in-free-flight) skips stationary flight rows in sparse batches. [Rust regional worker transfer](WORLD-ENTITY.md#regional-worker-transfer) covers ledger and provider state. [Native motion handoff](WORLD-ENTITY.md#native-motion-handoff) moves committed flight and isolated thermal buffers together. [Partial motion migration](WORLD-ENTITY.md#splitting-motion-buffers) keeps declared isolated thermal pairs together. [Browser motion transfer](WORLD-ENTITY.md#browser-motion-handoff) covers committed flight and thermal rows. [SDK thermal dependencies](../../benchmarks/world.ts) propagate unequal thermal inputs and observed temperature changes through Rust connectivity. [Rust boundary scans](WORLD-ENTITY.md#streamed-sphere-boundaries) query one neighboring region by page. Rust discovers candidate pairs from a complete snapshot directory. [One-tick motion pages](WORLD-ENTITY.md#one-tick-motion-pages) cover free flight in Rust. [Rust worker exchange](WORLD-ENTITY.md#worker-contact-exchange) combines solver contributions across declared seams in one frame. [Experimental normal projection](WORLD-ENTITY.md#normal-projection-v1) couples local and cross-worker frictionless sphere contacts in a complete resident snapshot or across explicitly declared seams. Native Rust can schedule independent sphere contact groups on bounded threads. [Island profile v1](../../benchmarks/results/island-profile-v1-f074f2f.json) measures solver cost on 12,288 spheres. [Exact zero projection](../../benchmarks/results/island-zero-v1-719710f.json) skips iterations for stationary groups. [Dynamic dispatch](RESEARCH.md#2026-12-21--f76--f78--uneven-island-scheduling) distributes uneven contact work across native workers. [Native contact step](WORLD-ENTITY.md#resident-contact-step-v1) applies impulses and translates all resident spheres atomically. [Serial contact rows](../../benchmarks/fixtures/contact-step-v1.txt) exercise Rust, WASM and C. [World revision 15](WORLD-ENTITY.md#world-sphere-contact) combines sphere contacts, spin and thermal pairs. [Revision 16](RESEARCH.md#2026-12-21--f76--common-acceleration-during-contact) adds uniform gravity. General constraints and persistent contact-island sleep remain open. |
| F77 | Couple rigid bodies, fluid and bed | F76,F71 | SCALE-4 | [Offset crossings and co-falling spheres](RESEARCH.md#f77--offset-vertical-crossings) · [Static displacement and reactions](../../benchmarks/fixtures/hydrostatic-v1.txt) under review. [Rust vertical buoyancy](WORLD-ENTITY.md#vertical-buoyancy-v1) checks interface impulses under a flat surface. [Closed channel](WORLD-ENTITY.md#closed-channel-v1) advances horizontal water momentum separately. [Horizontal drag](WORLD-ENTITY.md#horizontal-drag-v1) exchanges momentum with immersed point masses. [Guided spheres](WORLD-ENTITY.md#guided-spheres-v1) couple displacement to channel flow. [Rigid bed](WORLD-ENTITY.md#guided-bed-v1) supports guided inelastic contact and release. [Shared v1 cases](../../benchmarks/fixtures/guided-bed-v1.txt) cover Rust, native C and SDK WASM. [Three.js transforms](../../benchmarks/environment.ts) match the Bun reference across [three browsers](../../benchmarks/browser-motion.ts) for 240 steps. Chromium [WebGL readback](../../benchmarks/guided-scene.ts) checks two silhouettes at four ticks. [Hydrostatic entry work](RESEARCH.md#2026-12-21--f77-scale-4--hydrostatic-entry-work) converges for one isolated sphere. [Measured entry comparison](RESEARCH.md#2026-12-21--f77-scale-4--sphere-entry-discrepancy) shows excessive penetration. [Cavity pressure experiment](RESEARCH.md#2026-12-21--f77-scale-4--cavity-pressure-comparison) remains test-only after an [independent trajectory check](RESEARCH.md#2026-12-21--f77-scale-4--independent-small-sphere-check) found time-dependent errors. Impact pressure, deformable bed settling and measured free-surface response remain open. |
| F78 | Verify execution across resource limits | F77 | SCALE-5 | [Routing profile](../../benchmarks/README.md#routing-profile-v1) compares uniform and skewed assignments across 256 pages. [Single-thread sphere queries](RESEARCH.md#2026-12-21--f76--f78--spatial-profile) up to 1.2 million. [Guided CPU steps](../../benchmarks/results/channel-profile-v1-053e9c6.json) exercise up to 1.2 million spheres for five ticks plus replay. [Small column overlap checks](RESEARCH.md#f78--small-column-overlap-checks) · [Allocation repeats](RESEARCH.md#f78--column-allocation-repeats) · [Column level reuse](RESEARCH.md#f78--reuse-validated-column-levels) · [Native parallel traces](../../benchmarks/results/channel-profile-v1-03d7678.json) cover 1, 4 and 8 threads. [World v3](../../benchmarks/results/world-v2-step-v3-50d29b7.json) at 4096 bodies matches final replay in all six runs. The original flight p95 at 120 Hz exceeded 8.33 ms (9.23 ms). [SDK snapshot optimization](RESEARCH.md#2026-12-21--f78--frame-capture) met the budget in four of five repeats. [Ten-second profiles](RESEARCH.md#2026-12-21--f78--ten-second-world-profiles) pass p95 at all three rates. Flight exceeds the individual 120 Hz step budget 25 times in 1200 steps. [Staggered contacts](RESEARCH.md#2026-12-21--f78--staggered-contacts) initially passed p95 only at 30 Hz for 4096 spheres. [Isolated pair allocation](RESEARCH.md#2026-12-21--f78--isolated-pair-allocation) passed 30 Hz and three 60 Hz runs. The 120 Hz budget still fails. [Four-sphere chains](RESEARCH.md#2026-12-21--f78--four-sphere-chains) meet the axial error bounds and pass p95 at 30 and 60 Hz only. Unconstrained entry, paced execution and other backends remain open. |

Use adaptive subdivision where it reduces candidate work. Stop at the configured occupancy, depth or minimum cell width. A tree can be traversed iteratively. No physical self-similarity is assumed. The scheduler owns cross-region dependencies. Coupled solvers may iterate within a tick and must agree on exchanged quantities before publication.

Start with a submerged sphere and a rectangular basin. Solve the displaced volume and hydrostatic reactions before integrating dynamic entry. Reject unresolved contacts and retain a separate overflow ledger. Add simultaneous entries, rock contacts and bed settling, then moving surfaces and open boundaries. Compare against independent measurements at each step. A separate droplet study must establish a collision, breakup and coalescence model. A fluid particle count alone cannot verify a count of resolved droplets.

## Regional worlds and feedback

The reference scene follows a mountain catchment through daylight, wind, rain and the following night. Build it first with prescribed forcing and a single basin. Replace one forcing at a time with a validated provider. An observed or authored storm does not establish predictive weather capability. Use the [API guide](WORLD-ENTITY.md#regional-world-api) to distinguish executable calls from planned contracts.

| ID | Feature | Needs | SRS | Exit evidence |
|---|---|---|---|---|
| F79 | Synchronize fast and slow providers | F58,F75 | REGION-1 | [Rust exchange scheduling](WORLD-ENTITY.md#regional-exchange-clock) compared against a common fine step and [fresh-process restart](../../packages/core/tests/region.rs). [World v2](WORLD-ENTITY.md#world-v2-regional-exchanges) accepts prescribed exchanges through WASM. [Native hosts](../../benchmarks/native.c) can request plans and propose transfers. Rust bundles provider state at restart. Production solver validation remains open. |
| F80 | Resolve terrain exposure and solar heating | F79,F35 | REGION-2 | [Release checks](../../benchmarks/solar-release.ts) recompute bias and MAE from the original station rows and modeled minute fluxes. [Rust facet budgets](../../packages/core/tests/solar.rs) cover flat, shaded and night intervals with [shared Rust, WASM and C controls](../../benchmarks/fixtures/solar-tick-v1.txt). Terrain columns cast beam shadows. [Projected sky visibility](WORLD-ENTITY.md#terrain-sky-visibility) supports diffuse shading. [World v2](WORLD-ENTITY.md#world-solar-heating) supports multiple fixed targets and consecutive radiation intervals. Automatic midpoint sun directions support short UTC intervals. [Timing sensitivity](RESEARCH.md#2026-12-21--f80--solar-timing-sensitivity) leaves three station cases outside tolerance. [Paired bias and single omissions](RESEARCH.md#2026-12-21--f80--paired-solar-bias) identify sensitivity at Goodwin Creek. [Minute sampling](RESEARCH.md#2026-12-21--f80--sampling-cadence) reproduces both Desert Rock failures. Field validation remains open. [Full-minute closure and paired timing checks](../../benchmarks/world.ts) run at release. [Release verification](../../benchmarks/solar-release.ts) checks each original window and paired timing record. [Replay evidence](RESEARCH.md#f80--timing-sensitivity-in-the-bd94c1b-replay) retains all three failures at each tested offset. |
| F81 | Exchange wind momentum and canopy water | F80,F76 | REGION-3 | [Rust fixed canopy](WORLD-ENTITY.md#fixed-canopy) covers water balance and air reaction. [World v2](WORLD-ENTITY.md#world-canopy-exchanges) commits rain and drag together with [shared native controls](../../benchmarks/fixtures/canopy-exchange-v1.txt). [Per-tree reports](WORLD-ENTITY.md#stand-detail) conserve [signed totals across Rust, WASM and C](../../benchmarks/fixtures/canopy-shares-v1.txt). [Static bending](WORLD-ENTITY.md#stem-loads) reports overload. [First-mode sway](WORLD-ENTITY.md#crown-sway) persists between loads with [cross-runtime reversal controls](../../benchmarks/fixtures/stem-v1.txt). [Wind feedback](WORLD-ENTITY.md#wind-feedback) requires one update per anchor per tick and uses stand velocity with [ten-cycle refinement](RESEARCH.md#2026-12-21--f81--coupled-wind-refinement). Dynamic fracture remains open. |
| F82 | Route rainfall through soil and connected basins | F81,F71 | REGION-4 | [Paired static storage](WORLD-ENTITY.md#paired-static-storage) verified. [World catchment](WORLD-ENTITY.md#catchment-routing) includes finite soil storage and a delayed reach. [Confluences](WORLD-ENTITY.md#connected-reaches) span owners in one World with [native proposal and commit checks](../../benchmarks/native.c). [Manning routing](WORLD-ENTITY.md#rectangular-channel) with a [shared Rust, WASM and C fixture](../../benchmarks/fixtures/manning-v1.txt) distinguishes unstable steps and unresolved mass transfers. [Recession control](../../packages/core/tests/channel.rs) misses at 40 cells and passes at 80. Measured hydrographs and distributed trials remain open. |
| F83 | Couple slope stability to rocks, vegetation and water | F82,F77 | REGION-5 | [Infinite-slope controls](WORLD-ENTITY.md#slope-balance) cover dry, wet and reinforced slopes through [Rust, WASM and C](../../benchmarks/fixtures/slope-v1.txt). [Aquifer coupling](WORLD-ENTITY.md#groundwater-pressure) uses committed storage with [ground-level controls](../../benchmarks/fixtures/groundwater-v1.txt). [Cell handoff](WORLD-ENTITY.md#slope-detachment) preserves inventory. [Planar block motion](WORLD-ENTITY.md#planar-block-motion) tracks displacement increments across [Rust, WASM and C](../../benchmarks/fixtures/slide-v1.txt). [Reach elevation](WORLD-ENTITY.md#reach-elevation) has [cross-runtime removal checks](../../benchmarks/fixtures/bed-removal-v1.txt) and feeds subsequent routing with [both endpoint and command orders tested](../../benchmarks/world.ts). [Sphere support](WORLD-ENTITY.md#sphere-support) with [native staging](../../benchmarks/fixtures/bed-contact-v1.txt) checks clearance at initialization and radius precision before lowering. Finite contact geometry, deposition and measured failure remain open. |
| F84 | Evaluate the regional world across scales | F83,F78,F30 | REGION-6 | [Prescribed day](RESEARCH.md#2026-12-21--f84--region-6--prescribed-day-control) at 1 and 2 Hz with observer removal and replay. [Concurrent inventory control](RESEARCH.md#2026-12-21--f84--region-6--concurrent-inventory-control) covers two owners with canopy and motion. [JSON replay](RESEARCH.md#f84--regional-recording-size) · [Regional scale](RESEARCH.md#2026-12-21--f84--regional-scale) covers three host views. [Compressed replay and axis selection](RESEARCH.md#f76-and-f84--constant-coordinates-and-compressed-replay) extend both inventories to 16,384. [Opposing stands](RESEARCH.md#2026-12-21--f84--opposing-stands) verify feedback isolation. [Ridge refinement](RESEARCH.md#2026-12-21--f84--region-6--ridge-refinement) covers direct shadows. [NOAA holdout](RESEARCH.md#2026-12-21--f84--region-2-region-6--table-mountain-holdout) checks horizontal radiation. [Cross-site validation](RESEARCH.md#2026-12-21--f84--cross-site-radiation) failed three June bias limits after [replication](RESEARCH.md#2026-12-21--f84--summer-replication-and-data-lineage). [Release evidence](../../benchmarks/results/surfrad-closure-v1-55fad36.json) blocks acceptance. Distributed seams remain open. |

Atmospheric circulation, cloud microphysics and climate evolution require separate model review. A prescribed sun direction, wind field or rainfall series remains a boundary condition. Emit flood, slope failure and audible impact descriptions only when supported by measurements. Never schedule those outcomes as physical inputs.

## Continuous scientific review

These recurring tasks apply across all simulation features, including existing models. Start at design, repeat on algorithm changes and review the full active inventory before release. A completed review applies to its recorded model revision and validity domain.

| ID | Feature | Needs | SRS | Exit evidence |
|---|---|---|---|---|
| F85 | Refresh primary research and identify model gaps | — | SCI-1 | Dated [research register](RESEARCH.md) entry with sources, applicability and conflicts |
| F86 | Reproduce and compare candidate methods | F85 | SCI-2 | [Matched sphere entry traces](../../benchmarks/results/entry-v1-d441b2d.txt) and [failure analysis](RESEARCH.md#2026-12-21--f86--matched-entry-traces). Independent acceptance remains open. |
| F87 | Review adoption and reopen affected decisions | F86 | SCI-3 | [Quarterly inventory](MODELS.md), current-quarter decisions and source revision checks, independent verdict, rollback, release inventory and next trigger per [RB-003](../runbooks/RB-003-scientific-review.md) |

## Playground · reference before runtime integration

### F41 · Compatibility and property acceptance

The fixed replay contract and LAB-1 currently disagree. The [saturation fixture](../../benchmarks/fixtures/water-nist5078-v1.txt) gives (419.17 − 335.01) × 1000 / 20 = 4208 J/(kg·K) from 80 to 100 °C. A ±0.5% interval admits 4186.96 through 4229.04 J/(kg·K). The historical coefficient 4184 lies below that range. Finer timesteps cannot change this coefficient. The [three-path check](RESEARCH.md#2026-12-21--f41--strict-sdk-water-check) reproduces the discrepancy.

The thermal maintainer owns the comparison. Retain the legacy regression and strict failure as separate evidence. Compare the variable-capacity candidate on the same intervals, phase boundaries, held-out data and runtime budgets. Before a default change, require independent scientific review, an approved compatibility decision, versioned preset migration and replay of historical fixtures under their original profile. Re-run LAB-1, LAB-4 and REL-1 on the selected revision. An unresolved conflict blocks acceptance. Do not reinterpret old traces, tune against the acceptance interval or promote a candidate on parity alone.


| ID | Feature | Needs | SRS | Status and evidence |
|---|---|---|---|---|
| F41 | Heat, cool and evaporate water | F03 | LAB-1 | TypeScript reference · [analytical checks and water@2 midpoint pulse measurements](../../benchmarks/campfire.test.ts) · [Water properties](RESEARCH.md#2026-12-21--f41--lab-1--water-property-check) fail for water@1 at 80–100 °C · [SDK heating and cooling measurements](../../benchmarks/sdk-water.ts) · [Variable capacity candidate](../../benchmarks/README.md#variable-water-heat-capacity) · [Full SDK interval energy](RESEARCH.md#2026-12-21--f41--sdk-interval-energy) · [Rust interval energy, vaporization, boiling and depletion](../../packages/thermal/tests/schedules.rs) · [Independent scoring of SDK heat capacity and vaporization](../../benchmarks/water-release.ts) · [26 directed SDK energy measurements](../../benchmarks/results/sdk-interval-v1-d5e466a.jsonl) |
| F42 | Interact with a campfire offline | F41 | LAB-2 | [Playground](../../packages/playground) · [Net power across Rust, WASM and C](../../benchmarks/fixtures/water-power-v1.txt) · [Dry trace and reset checks](../../benchmarks/visual.ts) at 375 and 1280 px · [Synchronized water comparison](../../benchmarks/README.md#variable-water-heat-capacity) |
| F43 | Gate timing on correctness | F41,F05 | LAB-3 | [Combined suite](../../benchmarks/README.md) · separate protocol per workload · [Paired SDK measurements](../../benchmarks/README.md#paired-water-sdk-timing) |
| F44 | Replay Campfire in Rust and browser WASM | F06,F41,F43 | LAB-4 | [Independent controls for both profiles](../../benchmarks/water-reference.ts) · [campfire-v1 replay](../../packages/replay/src/lib.rs) through heating, boiling, cooling and dry state |
| F45 | Inspect Fire and Water separately | F41,F42 | LAB-5 | [Three.js scenes](../../packages/playground/elements.ts) · [Default and variable heat capacity checkpoints and independent scene resets](../../benchmarks/visual.ts) at 375 and 1280 CSS pixels |
| F46 | Compare visual changes with fixed inputs | F45 | LAB-6 | [Repeat captures on a VM](../../benchmarks/visual.ts) · [Matched visual-v2 inputs and traces](../../benchmarks/README.md#matched-visual-captures) · [Waterline comparison](../../benchmarks/results/visual-v2-d057eea-eb15afa.json) on virtual Metal. Hardware timing and realism review remain open. |
| F88 | Inspect one live Three.js world | F15,F46 | LAB-7 | [Alpine Valley](../../packages/playground/world.ts) and [browser replay](../../benchmarks/valley.ts). Shared presentation with separate contact domains. Physical GPU measurements remain open. |
| F89 | Audit browser SDK calls in Monaco | F88 | LAB-8 | [Read-only viewer](../../packages/playground/audit.ts) and [source allowlist](../../packages/playground/build.ts). Check source equality and every call-site target on each build. |
| F90 | Download the models and complete offline playground | F88,F89 | LAB-9 | [Archive builder](../../packages/playground/build.ts). Verify GLBs and source after extraction. Check the published ZIP against the build independently of the SDK registry. |
| F91 | Resolve birch geometry and material detail | F88 | LAB-10 | [Mesh separation and two-sided leaf shader](../../packages/playground/birch.ts). Render-only prototype. [Attachment checks](../../benchmarks/birch.test.ts) cover disconnected fragments and UV seams. Physical response and independent visual acceptance remain open. |
| F92 | Install the experimental SDK as a consumer | F14,F19 | LAB-11 | [Package manifest](../../packages/playground/package.json). [Registry installation, removal and reinstall](GETTING-STARTED.md#registry-verification) verified for 0.0.1. Stable release approval remains open. |
| F93 | Resolve wind forcing and sampled drop impacts | F88,F81 | RAIN-1 | Experimental linear propagation and prescribed pressure controls. Single impulse misses observed troughs. The [measured transfer diagnostic](RESEARCH.md#f93-transfer-diagnostic) improves nominal slope RMSE. Bound timing and tracing errors before qualifying propagation. Validate the source independently. Wind growth and short ripples are unvalidated. Compare calm, reversal, single impact and decay with [research controls](RESEARCH.md#2026-12-21--alpine-valley-rain-and-surface-response). |
| F94 | Track soil wetting, surface storage and drying | F82,F88 | RAIN-2 | [Bare soil controls](../../benchmarks/fixtures/soil-v1.txt) and [SDK water budget](../../benchmarks/environment.ts). Spatial material calibration remains open. |
| F95 | Route excess water across terrain to the lake | F94 | RAIN-3 | [Rust, WASM and C controls](../../benchmarks/fixtures/runoff-v1.txt) and [grid refinement](RESEARCH.md#2026-12-21--f95--rain-3--hillside-v1). Outlet calibration open. |
| F96 | Resolve detachment, transport and deposition | F95 | RAIN-4 | Experimental. Six shared fixtures and 100-step open and closed budgets pass. Verify persistent incision, convergence and calibration before acceptance. |
| F97 | Render and replay a coupled storm | F93,F96 | RAIN-5 | Runoff plot binds bed and film at cell centres. Verify spatial alignment, dry-down, offline replay and rain impacts before acceptance. |

### Shared physical processes

Track [open work and verified controls](FOUNDATIONS.md). PhysZ owns shared
state transitions. Each engine adapter submits inputs and reads committed
state. A renderer may filter subpixel detail but cannot write forces back.
Qualify field statistics, mechanical work and thermal entropy independently.

| ID | Feature | Dependencies | Requirements | Evidence |
| --- | --- | --- | --- | --- |
| F98 | Sample correlated forcing in physical space and time | F65,F61 | PROCESS-1 | Single Fourier component in [Rust](../../packages/core/src/field.rs) and [shared fixture](../../benchmarks/fixtures/field-v1.txt). Multi-band covariance, convergence and lake pressure calibration open. |
| F99 | Balance supplied work, stored energy and dissipation | F62,F93 | PROCESS-2 | Single-mode pressure control in [Rust](../../packages/core/src/waves.rs). Cross-provider accounting remains open. |
| F100 | Audit entropy for supported thermal processes | F02,F03,F99 | PROCESS-3 | Isolated pair control in [thermal](../../packages/thermal/src/lib.rs). Open-system fluxes and phase changes remain open. |
| F101 | Replay stochastic fields across adapters | F98,F61 | PROCESS-4 | [Field replay](../../benchmarks/environment.ts) passes at 30/60/120 Hz with checkpoint compatibility checks and recovery in a fresh SDK application. Fixed-step recovery replays the application log, including pending commands. SDK field tiles survive eviction and reload. Direct world snapshots and packaged engine checks remain open. |

### Alpine Valley verification

The playground maintainer owns F88–F91. Run the browser checks against the built page and against an extracted archive with networking disabled. Keep the model inputs, SDK version, browser and capture settings with the results. The SDK maintainer owns F92. Verify the exact published artifact from outside the workspace. Record distribution failures separately from model validation failures. Repeat the affected checks after changes to the SDK, assets, packaging or host.


Keep the TypeScript reference independent. F44 covers fixed traces. F13 and F14 require a general world lifecycle and public API. Each new scene must document units, limits, replay inputs, an independent expected result and a timing workload.

## Cloth and clothing · experimental

Start with a hanging fabric panel. Use the same physics for a sewn garment on a moving body. Keep the [acceptance cases](../../benchmarks/README.md#cloth-and-clothing) independent of visual quality.

| ID | Feature | Needs | SRS | Exit evidence |
|---|---|---|---|---|
| F47 | Validate mesh and fabric presets | F07 | CLOTH-1 | [Illustrative profiles](../../benchmarks/cloth.ts) · [Canonical face order](RESEARCH.md#2026-12-21--f47--canonical-face-order) · [Shared sheet mass](RESEARCH.md#2026-12-21--f47--shared-sheet-mass) |
| F48 | Simulate gravity, stretch, shear, bending and folds | F47,F09 | CLOTH-2 | [Rust reach and velocity checks](../../benchmarks/fixtures/cloth-correct-v1.txt) · [Particle constraints](../../benchmarks/cloth.ts) · [Resolution study](../../benchmarks/results/cloth-panel-v1-70e5106.json) shows excessive strain. [Gravity-only regression](../../benchmarks/cloth-gravity.ts) improved in revision 4. [Joint time and mesh refinement](../../benchmarks/README.md#gravity-only-panel-regression) reduces peak strain. Convergence remains open. [Rust distance pass](RESEARCH.md#2026-12-21--f48--rust-distance-pass) |
| F49 | Apply steady wind and gusts | F48,F10 | CLOTH-3 | [Shared Rust wind and gravity prediction](../../packages/core/src/fabric.rs), [binding cases](../../benchmarks/fixtures/cloth-predict-v1.txt), [uniform translation and reversing gust replay](../../benchmarks/cloth.ts) and [pinned workload](../../benchmarks/results/cloth-panel-v1-062a9d6.json) |
| F50 | Resolve body contact and self-contact | F48 | CLOTH-4 | [Secondary pinned contacts](../../benchmarks/README.md#secondary-pinned-contacts) · [Paired contact planes](../../benchmarks/README.md#paired-contact-planes) · [Initial boundary overlap](../../benchmarks/README.md#initial-boundary-overlap) · [Finite edges and corners](../../benchmarks/README.md#rounded-pinned-faces) · [Translating pinned faces](../../benchmarks/README.md#translating-pinned-faces) · [Opt-in vertex-to-face residuals](../../benchmarks/README.md#cloth-surface-residuals) · [Rust sphere sweep, grid boundary contact and separate overlap durations](../../benchmarks/cloth.ts) and [distant crossings](RESEARCH.md#2026-12-21--f50--cloth-4--distant-sphere-crossings) and [linear radius changes](RESEARCH.md#2026-12-21--f50--linear-radius-changes) · [Relative friction](RESEARCH.md#2026-12-21--f50--relative-friction) · [Surface depth](RESEARCH.md#2026-12-21--f50--surface-depth) · [Interior sweep](RESEARCH.md#2026-12-21--f50--interior-sweep) · [Shared edge](RESEARCH.md#2026-12-21--f50--shared-edge) |
| F51 | Add a standalone Cloth scene beside Fire and Water | F49,F50,F45 | CLOTH-5 | [Browser cadence and catch-up replay](../../benchmarks/README.md#browser-cape-cadence) · [Standalone scene](../../benchmarks/visual.ts) · [Matched revisions](../../benchmarks/README.md#matched-visual-captures) |
| F52 | Simulate a sewn garment on a moving body | F50,F51,F13 | CLOTH-6 | [Cape pose replay](../../benchmarks/README.md#cape-pose-replay) shows residual triangle clipping at all three substep counts by default. [Revision 22](../../benchmarks/README.md#cape-sphere-surface-projection) clears this fixture with a walking seam tradeoff. [Moving anchors, sphere and folded seam controls](../../benchmarks/cloth.ts) |
| F53 | Couple moisture and heat to fabric | F52,F32,F36 | CLOTH-7 | [Rust thermal balance · simultaneous loads, dry interval and replay](../../benchmarks/cloth.ts) |
| F54 | Evaluate fire exposure and material damage | F53 | CLOTH-8 | [Incident exposure](RESEARCH.md#2026-12-21--f54--incident-exposure) · [Rust, C and WASM controls, calibrated transition data missing](../../benchmarks/cloth.ts) |

F49 accepts a prescribed wind vector before a weather provider exists. F53 requires a reviewed evaporation model. F54 requires material-specific evidence before any ignition claim.


## Shared runtime migration

Apply [ADR-005](../adrs/ADR-005-rust-ownership.md) to every shared capability. Existing SDK tests establish host behavior only. Migrate in dependency order and retain the public entry points.

1. F66–F68. Move mass, inertia and thermal derivations into Rust. Exercise identical valid and invalid inputs through Rust, WASM and C.
2. F55–F62 and F69–F70. Reuse Rust clock and module resolution. Move authoritative state, transactions, scheduling and replay behind the bindings.
3. F27–F40, F47–F54 and F71–F73. Move shared rules and solvers into Rust by domain. Preserve independent reference cases and host-owned evidence selection.
4. F14–F25 and F41–F46. Verify each advertised host against the migrated paths. Remove duplicate production calculations only after matching results and error behavior.

## Remaining acceptance work

PhysZ maintainers own the engineering checks below. Each row extends the existing feature and its SRS conditions. Record independent review separately from the implementing commit. A missing input keeps the affected claim incomplete.

Run each procedure on the revision under review after the [locked setup](../runbooks/RB-001-check.md). Build the SDK before loading its generated modules. Commands are starting points. Record any additional host runs and manual comparisons required by the SRS. A passing command alone cannot close a row. A shared procedure requires a separate verdict for each feature and target.

| Verification scope | Features | Acceptance procedure |
|---|---|---|
| Thermal reference | F01–F06 | Run `bun run test`, `bun run eval` and `bun run parity`. Compare the same initial pair, clock and sample ticks with analytical energy and temperature. Preserve the versioned measurement record and evaluate browser WASM separately on each claimed browser. |
| Module construction and lifecycle | F07–F14 | After `bun run sdk`, run [sdk.ts](../../benchmarks/sdk.ts) and [framework.ts](../../benchmarks/framework.ts). Exercise the construction, execution and lifecycle gates below. Repeat with a clean consumer, a missing dependency and a throwing provider. Compare state before and after rejection. |
| Host integration | F15–F17 | Replay identical contacts with and without presentation. Compare world and local poses under transformed parents, paused and live charts, and the Orbit motion trace before and after thermal integration. Use the [integration review](../runbooks/RB-002-candidate.md) to identify separate host revisions and repeat cleanup checks on each. |
| Consumer review and distribution size limit | F18–F19 | Follow the [distribution review](../runbooks/RB-002-candidate.md#distribution-review-at-e060f77). Compare matching inventories and record the approved byte ceiling, reviewer and revision before enforcing it. |
| Mechanics and solver portability | F20–F21 | Run `bun run parity:solvers` for the same declared preset. Save the force owner, axis conversion, timestep, trajectory, contact times and tolerances per solver. Reject double gravity or a second impulse. |
| Native lifecycle and engine adapters | F22–F24 | Run `bun run native`, `bun run unity` and `bun run godot` on their supported targets. Exercise invalid handles, buffers, coordinate conversions and unload. Collect separate editor and packaged player results for each engine. |
| Unreal engine build and packaged player | F25 | Start with `bun run unreal:adapter`. Build the plugin against the declared engine version, package the fixture and run it outside the editor. Record coordinate round trips, lifecycle, error handling and unload results against ABI-1 and ABI-2. |
| Support failure | F26 | In `bun run test` exercise below, equal and above threshold impulses. Compare exactly one disconnection per failed link, surviving alternate paths and replay after a second impulse. |
| Physical claims and branch evidence | F27–F29 | Run [scene.ts](../../benchmarks/scene.ts) and [evidence.ts](../../benchmarks/evidence.ts) after the SDK build. Hold the claim fixed while changing branch, observation time or missing facts. Check both sound generation and audibility, including reasons for abstention. |
| Independent labels and integration evidence | F30–F31 | Freeze licensed cases, expected verdicts and missing conditions before running the assessor. Compare direct and branch-resolved inputs on identical claims. Attribute mismatches to reference resolution or physical evaluation. Publish ASSESS-1 counts separately for development and held-out cases. |
| Local environment | F32–F40 | Run [environment.ts](../../benchmarks/environment.ts) against the built SDK. Reconcile phases and storage across an interval. Test incompatible vertical datums, missing precipitation coverage and visibility bounds. Compare identical observations under historical and authored profiles and verify that changing the baseline only changes the applicable comparison. |
| Water property acceptance | F41 | Run `bun run water:check`. Require Rust, standalone TypeScript and SDK/WASM NIST checks to pass. Preserve the [80–100 °C miss](RESEARCH.md#2026-12-21--f41--lab-1--water-property-check) for the default profile. A passing opt-in profile cannot clear it. |
| Offline thermal scenes | F42–F45 | Run `bun run benchmark:water` and `bun run playground`. Compare offline Fire and Water readouts and the trace against the same Rust and WASM ticks. Exercise reset and replay. Inject a failed evaluation in an isolated copy and confirm no timings are published for it. |
| Physical GPU timing and independent review | F46 | Run `bun run visual` on both revisions with identical scene inputs and camera. Record hardware, renderer, frame timing and independent review of the same frames. Keep numerical checks separate. |
| Fabric input | F47 | Run [cloth.ts](../../benchmarks/cloth.ts) after building the SDK. Compare valid geometry with invalid indices, degenerate faces and invalid material data. Require rejection before live allocation and preserve the previous world. |
| Mesh convergence, contact and interaction | F48–F52 | Run both [gravity controls](../../benchmarks/README.md#gravity-only-panel-regression) before the [wind refinement workload](../../benchmarks/README.md#wind-refinement). Record both adjacent-grid trajectory differences for each schedule. The [path comparison](../../benchmarks/results/cloth-refinement-v2-a028194.jsonl) shows growing corner discrepancies during reversal. The matched midpoint control still shows disagreement. Repeat the [ordered face sweep measurements](../../benchmarks/README.md#ordered-face-sweeps) on target hardware before changing defaults. Investigate any increase before claiming convergence. Compare peak and spatial strain, pins, seam separation and penetration at fixed physical times. Verify the proposed settings in the moving garment and measure their cost before changing defaults. |
| Reviewed material and thermal evidence | F53–F54 | Reconcile mass and energy per interval. Require material revision, sample conditions, uncertainty and independent measurements of ignition and damage. Check boundaries and out-of-domain rejection before enabling each transition. |
| Application composition | F55–F59 | Use [framework.ts](../../benchmarks/framework.ts) to compare two applications with distinct provider bindings and material revisions. Inject missing, duplicate and cyclic dependencies, then fail a step. Inspect stage order, isolation and cleanup. |
| Headless execution and mechanics | F60–F64 | Run [framework.ts](../../benchmarks/framework.ts) and `bun run native`. Compare the first divergent tick, committed event counts and recovery under a failed command. Reconcile support graphs, shot trajectories and bag deformation against APP-9 and APP-10 cases. |
| Portable world and entity lifecycle | F65–F70 | Use the [parameter matrix](WORLD-ENTITY.md) and [world.ts](../../benchmarks/world.ts). Start with each minimum description. Omit one required field at a time, introduce conflicting property authorities and reject invalid edits atomically. Replay the resolved scene and compare its assessable facts and source revisions. |
| Derived observations | F71–F73 | Use the [world controls](../../benchmarks/world.ts) with identical interval inputs. Add, reorder and remove observers. Compare state and storage independently of notifications. Exercise all nine endpoint pairs, threshold equality and incompatible datums. Require an observed crossing to follow a committed state change. |
| Scale and coupling | F74–F78 | Compare serial and parallel traces, memory, conservation and latency under uneven load. Require physical validation of impact and bed response separately from numerical convergence. |
| Regional feedback | F79–F84 | Exercise coupled providers over the same forcing interval. Reconcile water, energy and momentum across region boundaries and compare refined runs with independent observations. Report prescribed inputs separately from feedback. |
| Scientific review | F85–F87 | Archive matched baseline and candidate runs with the frozen evaluation inputs. Review per-case failures before promotion. Record independent verdicts, rollback conditions and next review in the research register. |
| World, source audit and offline delivery | F88–F92 | Build the playground from a clean SDK consumer. Run [valley.ts](../../benchmarks/valley.ts) with PLAYWRIGHT_HOST set to the Playwright project, first against the build and then with PHYSZ_OFFLINE_DIR pointing at the extracted archive. Compare replay, audited Three.js sources, GLB inventory and birch close-ups. Test removal and reinstall separately. Software rendering cannot qualify hardware performance. |
| Water surface and impact | F93 | Run the [transfer regression](../../benchmarks/ring-transfer.rs) through `bun run test`. Archive the full profile comparison, trace calibration and timing bounds. Require independent impact generation and wind evidence under RAIN-1 before connecting the provider. |
| Hillslope, channel and bed | F94–F96 | Run [environment.ts](../../benchmarks/environment.ts) after the SDK build. Compare the same catchment before rain, at outlet activation, after drainage and after drying. Record water and sediment closure, refinement and independently observed wetting fronts, outlet discharge and bed change. |
| Storm presentation | F97 | Replay identical forcing and commands in the headless runtime, browser and extracted ZIP. Compare committed ticks and fixed-camera captures under RAIN-5. Reject visual changes that alter any physical inventory. |
| Stochastic forcing and replay | F98, F101 | Measure field statistics independently of presentation. Evict and restore a tile with pending commands, then compare samples and world snapshots at common ticks across adapters. Require both statistical and replay evidence. |
| Energy and entropy | F99–F100 | Trace each transfer to one producer and one receipt. Exercise equilibrium, forced, dissipative and open boundaries. Reconcile work and heat before scoring entropy production. Record missing fluxes as unresolved. |

## Engineering acceptance gates

Apply the [target criteria](SRS.md#14-target-acceptance-and-unresolved-evidence) to each claimed platform. The feature table identifies implementation evidence. Release approval also requires the applicable target verdicts.

1. **Construction · F07–F08.** Validate configuration before creating live state. Resolve dependencies separately for each world. Exercise a failed initialization and verify reverse cleanup.
2. **Execution · F09–F12.** Use the existing thermal pair with a replaceable contact provider. Disconnect at tick 120 and compare the state at tick 300 across 30, 60 and 120 FPS. Inject a nonfinite result and verify that observers see only the last committed state.
3. **Lifecycle and SDK · F13–F14.** Replay after reset, cancel during initialization and dispose twice. Run the same fixture from a clean TypeScript consumer. The fixed replay harness alone cannot satisfy this gate.
4. **First integration · F15.** Drive the Playground from the SDK with Three.js reading snapshots. Retain the independent TypeScript reference for comparisons. Measure initialization, step cost and rendering separately before expanding the scene catalog.
5. **Subsequent work.** Review F16–F19 against real integrations and release criteria. Reassess the dependencies of F20–F40 and F47–F54 after the framework gates pass. Gate the optional F30 adapter on direct assessment tests. Repeat F46 when the rendering path or simulated scene changes.

For each feature, record its owner, requirement, design change, test and workload. Link the accepted commit and evidence before marking it done. Reopen failed gates. Follow the [runbook](../runbooks/RB-001-check.md).

**Forecast status:** unestimated for all open features. The [evidence ledger](../ESTIMATES.md) has no comparable completed agent sessions with measured effort. Dependencies establish order only.
