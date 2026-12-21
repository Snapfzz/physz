# PhysZ software requirements specification

Baseline 0.0.1 · 2026-12-20 · Scope: simulation, physical scene assessment and host integrations

## 1. Purpose, audience and boundaries

This specification defines observable behavior for framework maintainers, application integrators, literary world model maintainers and evaluation authors. “Shall” denotes an acceptance condition for the linked feature. The [FDD plan](PLAN.md) is the delivery status register. Fixed replay fixtures and reference scenes demonstrate individual behaviors. The plan tracks their status separately from the general runtime. [Architecture](ARCHITECTURE.md) describes proposed implementation and API examples.

Under [ADR-005](../adrs/ADR-005-rust-ownership.md), each shared physics capability shall identify its authoritative Rust implementation and demonstrate matching observables and errors with the same versioned fixture in Rust, WASM and the native ABI. Record units and tolerances. Each advertised engine requires a separate integration check.

PhysZ runs embedded or headlessly for interactive, batch and evidence-based workloads. A host supplies time only for simulations. A world owns simulation data. A module contributes physical behavior. A provider supplies a declared capability. An adapter translates host data. A tick is one fixed interval. A snapshot represents a completed tick. A fixture combines input, expected observables and tolerances.

The simulation track covers thermal, mechanical and cloth providers, browser and native hosts, and the portable world description. The assessment track covers partial evidence and scoped environmental models. Network transport, hosted accounts, rendering engines, authoring tools, industrial certification and unrestricted multiphysics are out of scope. No use-case narratives or user stories are required.

## 2. Interfaces and data requirements

Apply the [input matrix](WORLD-ENTITY.md#what-works-today) by entry point. The workspace release, schema, model and provider revisions are independent.

| Entry point | Applicable contract |
|---|---|
| Thermal preset v1 | DATA-1–3 define the Rust input. Trial settings must be supplied explicitly. CLK-1 specifies the core clock representation. |
| Application scheduler | APP-1–10 govern composition. CLK-2 governs elapsed dispatch. Each provider validates its command payload and declares how simultaneous inputs combine. |
| Portable world v2 | WORLD-2–4 and ENTITY-1–4 define the [supported inputs](WORLD-ENTITY.md#portable-description-v2). The simulation clock uses the scheduler limits. The profile supplies the coordinate basis. |
| Direct or world-scoped assessment | SCENE, EVID and SOUND apply by model. Assessment does not inherit simulation clock or body requirements. |
| Replay | DATA-4 describes the complete persisted workload. A host retaining a command recording must also retain its matching configuration and build. |

### DATA · F04, F07, F13

- DATA-1. A preset shall carry a schema version, positive integer frequency in Hz, axis convention, module configuration and world-local IDs. Unknown versions and unsupported modules shall fail before the first tick. Default trial frequency is 60 Hz, up axis Y. External adapters may select Z at creation.
- DATA-2. A thermal body shall have a unique nonempty string ID, finite temperature in K ≥ 0 and finite heat capacity in J/K > 0. A link shall have a unique ID, two distinct existing endpoints and finite conductance in W/K ≥ 0. Reject shared endpoints across links in the isolated-pair release. Bulk conductivity in W/(m·K) is a separate quantity.
- DATA-3. Validate every external field at the Rust boundary before state mutation. Return a stable error category and field path for invalid input. Never coerce missing quantities to zero. Reject duplicate IDs, invalid references and unsupported solver capabilities. An invalid configuration shall leave no allocated live world.
- DATA-4. Replays shall record schema and runtime versions, backend configuration, frequency, units, initial state, seed when applicable and ordered input per tick. Record external contacts needed to reproduce host input. Persistence belongs to the caller. Internal solver memory is not a portable format.

### WEB · F14

- WEB-1. A consumer shall be able to load the ESM package with typed declarations and its matching WASM artifact, offline and without a Rust toolchain. Initialization shall resolve before use. Missing or incompatible artifacts shall produce a recoverable error.
- WEB-2. The public surface shall support creation, command submission, elapsed-time or single-step advance, read-only state, event delivery, reset and disposal. Test a clean consumer build and a failed load followed by retry. No implicit network access or additional render loop.
- WEB-3. Host adapters shall batch state transfer, refresh stale memory views after WASM growth and release callbacks on teardown. A frame shall not require per-body JSON serialization.

## 3. Functional behavior

### MOD · F08

- MOD-1. Resolve exactly one provider per required capability in each world. Reject missing dependencies, duplicate writers and same-tick cycles with the affected module IDs. Prior-tick feedback is permitted.
- MOD-2. Initialize in dependency order and release in reverse order on failure. Modules shall read a common start-of-step state. Each output has one final writer. Independent world instances shall share no mutable simulation state.
- MOD-3. A consumer shall be able to register a custom module through the public module contract and substitute a compatible provider per world without changing the scheduler, host loop or framework source. Verify with two simultaneous worlds, different provider instances and matching recorded inputs.

### CLK · F01, F09

- CLK-1. A nonzero u32 frequency defines h = 1/Hz seconds. A world begins at tick 0 and its first update executes tick 1. Each step advances exactly h. Reject invalid rates and negative or nonfinite elapsed time.
- CLK-2. A world shall use either host fixed steps or accumulated elapsed seconds. Reject mixed modes. Zero elapsed time shall not advance state. Preserve fractional remainder. A configured catch-up limit shall report skipped duration. Pausing shall prevent time debt on resume.
- CLK-3. Replay the same tick-indexed inputs at 30, 60 and 120 render FPS without dropped time. Compare state at tick 300 under the applicable model tolerance. Rendering interpolation shall never feed back into the solver.

### CMD · F10

- CMD-1. Apply commands before computing their target tick, preserving submission order for ties. For repeated scalar assignments the final valid write wins. Additive loads accumulate once per input. Reject duplicate interval budgets under OBS-1 and conflicting entity edits under ENTITY-4. Reject late commands, invalid targets and invalid values without corrupting earlier accepted commands.
- CMD-2. Conductance and contact changes shall take effect at a tick boundary. Axis, clock frequency and solver replacement require a new world. Event handlers may schedule future ticks only. Reject reentrant stepping.

### HEAT · F02, F03, F11

- HEAT-1. For a closed pair at constant capacities, conserve E = C₁T₁ + C₂T₂ and decay the temperature difference by exp(−Gh(1/C₁ + 1/C₂)) per tick. Equilibrium is E/(C₁+C₂). No external heat, phase transition or internal gradient is modeled.
- HEAT-2. Zero G, separation or equal temperatures shall cause zero transfer. A contact change at tick 120 applies after 119 conducting ticks. Reconnection shall resume from current state. Never invert hot and cold ordering through passive exchange. Verify both input orders for strongly unequal capacities and preserve rejection of nonfinite rate intermediates even at equilibrium.
- HEAT-3. For capacities 100 J/K each, temperatures 350 and 250 K and G = 10 W/K at 60 Hz, tick 300 shall be within 0.01 K of 318.394 and 281.606 K. Relative energy drift shall stay ≤ 1e-5 of positive initial energy. At zero initial energy require zero final energy. Also test unequal capacities, nonfinite values, zero capacity and negative conductance. Use the [reference cases](../../benchmarks/README.md).

### STATE · F12, F13

- STATE-1. Publish state only after successful validation. Events shall include tick, kind and affected IDs in stable order. Reject access to partially updated data. Caller writes to a snapshot shall not affect future simulation.
- STATE-2. On nonfinite computation or failure, preserve the last valid internal snapshot, suspend stepping and report tick, module and affected body when known. Outside solver state cannot be rolled back. Require host resynchronization before retry. Tolerance warnings shall be distinct from fatal errors.
- STATE-3. Reset shall restore initial configuration and tick zero, clearing pending commands and events. Replaying the same trace on a matching build shall meet model tolerances. Disposal shall be idempotent, reject later steps and prevent callbacks after cancellation, including scene unload during async initialization.

## 4. Integration contracts

### HOST · F15–F17

- HOST-1. Three.js shall render interpolated local poses derived from world poses, accounting for parent transform and pivot. Test a rotated parent, a displaced pivot and a 90° yaw. The renderer stays outside core.
- HOST-2. Basic Science shall load WASM only for participating scenes, await readiness before synchronous mount, support static updates, and chart analytical and computed temperatures. Navigating away shall release the world.
- HOST-3. Orbit shall retain its Cannon clock and motion authority. Capture contacts after each solver step for the next tick. Require passing cargo regression tests and zero heat flow after separation. Do not apply gravity twice.

### PORT · F06, F21

- PORT-1. Native Rust, browser WASM and the independent TypeScript reference shall consume equivalent fixtures. Report target, tick, expected value, measured value, unit, tolerance and verdict. Missing inputs shall produce an explicit incomplete verdict.
- PORT-2. Compare like observables across engines using absolute plus relative tolerance and defined event windows. Preserve solver settings. Bit-identical results across different solvers are outside the guarantee.

### MECH · F20, F26

- MECH-1. Use meters, kilograms, seconds, radians and newtons. Require finite positive dynamic mass. Give each body one motion authority. Test constant acceleration against the analytical trajectory with separately documented integration error, buoyancy at equilibrium and momentum in isolated collisions.
- MECH-2. Break a link once when impulse magnitude reaches its positive threshold in N·s. Test below, at and above threshold. Preserve alternate support paths and suppress duplicate break events. This is a gameplay model for connectivity. Verify all ordered body and anchor pairs across all simple undirected four-node graphs against transitive closure. Connectivity alone shall not imply load capacity.

### ABI · F22–F25

- ABI-1. Provide version negotiation, opaque handles, fixed-width fields, buffer lengths and explicit errors. Reject stale handles and short buffers. Never propagate a Rust panic across the ABI. Verify repeated world creation and destruction in each exported player.
- ABI-2. Support Unity C#, Godot GDExtension and Unreal C++ through separate adapters. Map right-handed Y-up meters to the host basis. Verify unit scale, angular direction and round trips including Unreal centimeters. Each adapter requires its own build and fixture evidence before support is advertised.

## 5. Quality, operations and verification

### PERF · F05, F18

- PERF-1. Report version, Git SHA, tree status, workload protocol, report schema, target, runtime, timestamp and sample counts. Preserve historical results. Exclude dirty or unverifiable runs from approved baselines. A TypeScript reference batch average cannot certify runtime tick latency.
- PERF-2. Measure 20, 100 and 500 independent pairs after warm-up. The initial desktop target is p95 below 2 ms per full tick for 100 pairs. Include commands and state reads. Record load time, memory, compressed size, solver time and rendering separately. Mobile results require separate hardware evidence.
- PERF-3. Report the full package inventory and the SDK modules loaded through the first thermal, bag and empty World v2 steps in fresh processes. The standalone thermal path shall load no shared mechanics bindings and match the full SDK through contact changes. Verify both initializers in fresh Chromium, Firefox and WebKit contexts over HTTP. Record requested SDK modules, compressed response body bytes and first-step temperature parity. Keep these measurements separate from the historical five-file thermal metric. Compare compressed size against the last approved equivalent build. Growth above 15% requires investigation before acceptance. Set absolute ceilings only after reviewing the first consumer build. Missing baselines require manual review. See [measurement policy](../../benchmarks/README.md).

### REL · F19 and all release candidates

- REL-1. Run the [locked validation workflow](../runbooks/RB-001-check.md) from a clean checkout. Ship only after all mandatory feature tests pass, artifacts match version metadata and rollback to the previous approved build has been rehearsed. Block a first release until removal and clean reinstall have been tested. For releases including World radiation, require a successful `bun run release:check` and retain the versioned station report even when acceptance fails.
- REL-2. Keep the runtime offline and telemetry-free. Validate external configuration, bounded buffer sizes and IDs. Do not store secrets, user identifiers or private traces in shared reports. Handle security disclosures privately under [governance](../README.md).
- REL-3. Retain Apache-2.0 notices and review transitive licenses per target. Version presets independently. Document migration and deprecation before breaking public contracts. Require explicit owner approval to publish.
- REL-4. Each new model requires validity limits, units, independent reference, edge cases, tolerance and benchmark workload. Each change shall cite the FDD row, requirement IDs and acceptance evidence. Track unresolved failures and superseding decisions in the engineering record.

## 6. Physical scene assessment

### SCENE · F27

- SCENE-1. Accept one structured physical claim, scene facts, declared assumptions and model version without a renderer, solver clock or network. Unknowns shall remain distinct from false and zero. Invalid inputs return validation errors.
- SCENE-2. Emit a scoped verdict, reason, rule version, evidence references, missing inputs and assumptions according to the [assessment contract](WORLD-MODELS.md). Never equate plausibility with occurrence.

### EVID · F28, F30

- EVID-1. Bind each assertion to world, branch, checkpoint, time and source. Exclude invalid references and later observations. Distinguish physical conditions from observer knowledge. Preserve competing readings without averaging them.
- EVID-2. An optional adapter shall consume validated HRLWM references and explicit typed annotations. Return a separate report. Never mutate canon, assign historical truth or label numerical output as a proof. Verify direct and adapted results on both branches of a synthetic fixture. A missing observation datum cannot supply an elevation. Return only declared coordinate and provenance fields. Hosts must keep manuscript text out of identifiers and paths.

### SOUND · F29, F70

- SOUND-1. Distinguish source excitation, propagation and perception. Test the same physical inputs with contrasting seasons, a missing listener path and an explicitly blocked airborne path. Report separate outcomes for each scoped claim. Accept sound claims through clock-free World v2 and live read-only assessment. Preserve assumption IDs and reject dangling evidence references. The same supplied claim shall give the same verdict in both modes without advancing the simulation.

### ASSESS · F31

- ASSESS-1. Batch results shall match single-query results by claim ID regardless of input order. Reject duplicate claim IDs across model families. Define coverage as plausible plus contradicted decisions divided by all claims. Report unsupported and insufficient evidence separately as abstentions. For each verdict report expected and predicted totals, missed cases and false positives. Identify evidence gaps by claim and reason. Measure first-call, warm single-query and batch latency separately from simulation ticks. Follow the [evaluation protocol](../../benchmarks/README.md).

## 7. Environmental conditions

### WATER · F32–F34

- WATER-1. Account for storage change, precipitation, upstream inflow, runoff leaving the area, infiltration and evaporation over one interval. Report residuals in cubic metres and distinguish unknown fluxes from zero.
- WATER-2. Compare water level and bank elevation in a common vertical datum. Deriving level from volume requires basin geometry or a calibrated relation. Local rain alone cannot establish flooding or current speed.
- WATER-3. Conserve water mass across liquid, snow and ice. Require initial state and an energy budget including latent heat to predict melt or freezing. A single air temperature cannot establish ice thickness.

### WEATHER · F35–F37, F71

- WEATHER-1. Bind wind speed and direction, temperature, humidity and precipitation to location, height, interval, units and provenance. Use half-open intervals. Retain clipped observations and uncovered intervals per measurement. Different simultaneous values conflict. Changes in adjacent intervals are valid. Return a scalar only for complete, constant coverage. Treat 360° and 0° as the same wind heading while retaining the reported angles.
- WEATHER-2. Integrate rates over covered intervals. Reject double counting overlapping totals and rates. Reject a partially covered accumulation. An uncovered interval leaves the total unknown even if all known rates are zero. Pass liquid precipitation to the water balance once. In gauge mode bind location, height and start time to the storage configuration. For tick n at frequency f, integrate only the interval [start + (n−1)/f, start + n/f). Reject missing coverage or simultaneous manual totals before committing the tick. Preserve observations and their sources in the recording.
- WEATHER-3. Compare sight distance with a supplied visibility range under the same viewing conditions. Fog alone leaves visibility at a specified distance unresolved.

### CLIMATE · F38–F40

- CLIMATE-1. Select distributions by region, elevation, calendar, season, reference period and source. Report uncertainty and missing coverage. For the range model, preserve the supplied bounds and all matching profiles. Match an explicit source exactly. If omitted, compare only when one baseline matches. Distinguish absent profiles, ambiguous profiles and missing observations. Do not infer a probability from the supplied bounds. For equally weighted samples use linear interpolation at zero-based rank (n−1)p among n observed temperatures. Require 0 ≤ lower < upper ≤ 1. Report source, revision, method, observed and expected counts, coverage and zero-based missing indices. Preserve zero readings. All-null input produces no profile.
- CLIMATE-2. Report anomalies separately from verdicts. Never substitute seasonal averages for observations or reject a scene solely because a value is rare.
- CLIMATE-3. Version authored climate profiles independently. Switching profiles shall preserve observations and invalidate dependent comparisons without rewriting historical evidence.

## 8. Playground

### LAB · F41–F46

- LAB-1. The reference shall use the [campfire assumptions](../../benchmarks/README.md#campfire-and-water), clamp remaining mass at zero and allow cooling after boiling. Reject invalid inputs before advancing. For property acceptance compare effective specific heat with each 20 K saturation enthalpy interval from 20 to 100 °C within 0.5% and latent heat at 100 °C within 0.05%. Preserve the constant-property reference separately. Select water@2 explicitly. Integrate band crossings in the direction of travel and apply only post-boiling surplus to evaporation. Preserve water@1 by default.
- LAB-2. The offline UI shall show temperature, mass, net heat and a five-minute trace. Read instantaneous net power in watts from the Rust water model through the SDK. Dry samples have no reading. Verify positive, negative, zero and rejected inputs across Rust, WASM and C. Support pause, reset, 30-second stepping and accelerated playback. Reset retains controls and clears elapsed time and history. Start paused for reduced motion. In the offline campfire comparison, feed both versions identical inputs, show both readings and switch traces without resetting the shared clock. Stop when both are dry.
- LAB-3. Failed evaluations shall stop the benchmark command. Record model timings separately from rendering, with versioned workloads and revision metadata.
- LAB-4. Before switching the playground to production solvers, compare identical input events at one-second boundaries against the reference and report the first divergent checkpoint. Document target precision before accepting a backend.
- LAB-5. Fire integrates supplied power over simulated seconds. Water advances the thermal reference. The inactive scene shall retain its state. Reset clears only the selected scene. Appearance changes must leave the physical inputs unchanged. Under the [motion protocol](../../benchmarks/README.md#matched-visual-captures), apply 5,000 W for 120 simulated seconds. Require 600 kJ delivered in Fire, a boiling sample with partial water loss in Water and reproducible changed frames after reset at both viewport widths.
- LAB-6. Record scene, settings, time, viewport, renderer and device for visual comparisons. Separate numerical error, frame time and human review of realism. For photorealistic scenes, review material response and scale against a named reference. Review cinematic framing and lighting in motion and hyperrealistic detail at close range. Record clipping, flicker and contact artifacts. Replaying identical inputs with different presentation settings shall preserve the physical trace.

## 9. Cloth and clothing

### CLOTH · F47–F54

- CLOTH-1. Validate metre-scale rest positions, nondegenerate triangles, index bounds, pins and seams. Compute dry mass from rest area and areal density in kg/m². Reject nonfinite inputs and nonpositive density. Version cotton, silk, denim and leather presets with units, source and calibration status for stretch, shear, bending, damping and friction. Label illustrative settings explicitly.
- CLOTH-2. Advance at fixed simulation steps with recorded substeps and solver settings. Preserve pin targets. Publish vertex positions and strain independently of render rate. Revision 4 uses unilateral reach constraints along rest mesh edges from animated pins. Exclude seams and bend shortcuts from path construction. Leave disconnected unpinned components free. Report peak absolute edge strain and its tick during gravity-only refinement tests separately from wind response. Compare fixed substeps with proportional temporal refinement on the same spatial meshes. Preserve the host frequency, load schedule, material and pin locations across both runs. Reject nonfinite results before committing state.
- CLOTH-3. Accept time-stamped air velocity in m/s. Account for relative surface velocity and orientation. Record wind inputs for replay. From provider revision 3 onward, compute all face loads from a shared pre-load velocity field. For a free flat sheet at rest under uniform normal wind, one gravity-free substep shall preserve shape at different mesh resolutions. Compare each vertex with the analytical displacement in the [cloth checks](../../benchmarks/cloth.ts). A missing weather observation must remain distinguishable from explicitly still air.
- CLOTH-4. Support static and moving colliders, friction, thickness and self-contact. Exclude adjacent mesh elements from self-contact. Record penetration depth and duration. From provider revision 5, interpolate consecutive sphere centers and radii at each substep. Count consecutive committed ticks with residual penetration above 1e-6 m separately for sphere and self-contact. Report durations in seconds and clear each independently. Revision 6 projects a free vertex crossing a constant-radius moving sphere onto the entry tangent plane using relative linear motion. Check both directions in one substep and a clear miss. Resolve initial penetration and changing radii with endpoint checks. Triangle interiors and curved trajectories need separate evidence. Check straight relative sphere crossings at long range against analytic chord corrections within 1e-12 m. Include exact tangencies in overlap sets and apply no sweep correction on grazing paths.
- CLOTH-5. Provide an independent Three.js Cloth scene with fabric, wind, gravity and pin controls. Allow pause, step, reset and replay. Preserve inactive scene state. Show mesh resolution and strain. Rendering controls shall never change physical state.
- CLOTH-6. Support seam constraints and animated attachment points. Replay a cape through stationary, walking and turning poses. Report seam separation, pin error and clipping separately.
- CLOTH-7. Track absorbed water, runoff and evaporation separately. Update wet mass and thermal state without counting rainfall or latent heat twice. Bound retained water by material capacity. From cloth provider revision 2 onward, validate each prescribed input before summing rain (kg) and heat (J) for a tick. Apply rain at panel temperature before heating the wet panel once. Report absorption, runoff, evaporation and unused energy for that tick only. With no new load, preserve temperature and wet mass and clear all four interval totals. Reject replay under a different provider revision. The illustrative model assumes one atmosphere and excludes evaporation below boiling.
- CLOTH-8. Separate heat exposure, ignition and damage. Require a validated model and applicable material data for each transition. Return unsupported for uncovered conditions. Never infer damage from visible flame overlap alone.


## 10. Shared application runtime

### APP · F55–F64

- APP-1. Construct isolated applications from versioned module descriptions. Validate the complete dependency graph before running factories. Release owned resources in reverse order on failure and shutdown. Repeated disposal is safe. During reset, reject reentrant application calls from factories before they can read prior state or advance a partially built graph. If reconstruction fails, dispose the new resources once and leave the application closed.
- APP-2. Bind a capability to exactly one provider per world. Resolve dependencies before consumers. Reject missing or ambiguous providers, cycles and dependencies on later phases. Preserve registration order for equal priority. The packed scheduler accepts 1–256 providers and exactly N × (N + 1) bytes. Reject fractional and out-of-range counts before WASM conversion. At capacity, a reverse dependency chain starts at index 255. Closing the chain must fail without writing native output.
- APP-3. Select explicit material IDs and revisions. Validate dimensionless contact coefficients, stopping acceleration in m/s² and spring and damping rates in s⁻² and s⁻¹. Use the Rust solver limits at registration. Sand restitution is in [0, 1), with positive friction, rolling resistance and stopping acceleration. Padding spring and damping coefficients are positive and at most 10,000 s⁻² and 200 s⁻¹ respectively. Require finite inputs and snapshot coefficients before validation. Keep illustrative data distinguishable from measured data. Reject missing profiles before starting a model.
- APP-4. Apply ordered commands before loads, integration, contact, deformation and observation. Route the Rust timeline’s due indices in one pass. Deliver an immutable list to each provider in enqueue order. At 65,536 interleaved commands across 256 providers, reject the next command and replay the accepted batch exactly. Include routing in step timing. A solver may own several stages atomically. Publish finite snapshots and events only after all systems succeed. Suspend a failed world at its last committed tick.
- APP-5. Register typed synchronous factories without global mutation or core edits. Give systems read access only to declared current dependencies and immutable prior state. Freeze the validated provider description and dependency list before factory invocation. Reject input reads and event emission outside the originating synchronous update, including after failure or reset. Systems use structured cloning by default. With `System.shareUnchanged`, reuse only identical references from the previous immutable snapshot and validate and freeze new branches. Existing direct SDK consumers remain supported.
- APP-6. Run bounded headless workloads in process with the same providers as interactive applications. Leave transport, persistence and identity to the embedding service.
- APP-7. Record configuration identity, provider revisions, tick rate, material choices and ordered commands. Bound each application replay to 1,000,000 ticks and 65,536 commands. Capture the tick count, identity, command data and any expected frames before constructing providers. Require tick zero and an empty input log at replay start. Stop at the first divergent frame or callback failure. At 1,000,001 requested ticks, reject before the first callback and preserve native output. Dispose an allocated replay application once. If both replay and disposal fail, preserve both errors in that order. Reject nonfinite command data before allocation. External edits during construction or observation shall not change the captured workload. Replay from fresh state and reject mismatches. Compare traces by tick and identify the first difference. Determinism claims require matching builds and deterministic providers.
- APP-8. Expose committed tick, command and event counts, per-system fault context and step duration. Keep timing outside replay state. Report energy only where the model supplies a defined observable.
- APP-9. Expose Rust support connectivity to TypeScript. Emit one break per link at or above its impulse threshold. Preserve alternate support paths.
- APP-10. Compare each material response to explicit reference cases. For a shot on a horizontal plane, preserve the first contact range through rest. Test impacts on and between tick boundaries against analytic rebound, sliding and rolling references. Check horizontal distance, clearance, linear velocity, spin and rotation within 1e-9 in SI units for the [F64 synthetic fixtures](../../packages/core/tests/projectile.rs). For the suspended bag at 240 Hz verify swing, twist, indentation, recovery and displacement. A centered strike shall produce no twist from rest. Mirroring the offset shall reverse twist and preserve swing. Native calls shall reject foreign-thread and expired handles. Keep delivery measurements, numerical checks and visual quality separate. Require measured data before advertising calibrated materials.

## 11. World and entity contract

The [parameter tables and dependency matrix](WORLD-ENTITY.md) describe the physical requirements. The supported v2 subset in that document defines the current decoder boundary. Unsupported profiles and fields must fail explicitly.

### WORLD · F65, F66, F70

- WORLD-1. The existing thermal decoder shall accept one body with ID, temperature and heat capacity in a v1 world with hz, upAxis and a thermal module containing an empty links array. After 300 ticks its temperature shall remain unchanged. Reject omitted required fields. Do not require geometry, gravity or contacts.
- WORLD-2. The common decoder shall require schema version, world ID, operation mode, exact profile revision and an entity list. Resolve the capability graph before invoking any factory. A simulation requires a clock and providers. An assessment requires a claim and can omit the clock. Reject a mismatched mode with a field path.
- WORLD-3. Resolve units, axes, laws, boundaries, medium, solver and seed only where consumed. Convert external coordinates once. Reject missing required simulation inputs and duplicate owners. An explicit zero vector is a valid gravity field. Missing wind evidence is distinct from calm air.
- WORLD-4. Persist an immutable record of resolved inputs, source revisions, unit conversions and derivations. Replay shall reject incompatible profiles before stepping. Trace verification shall require one committed frame per recorded tick and report the first differing tick even if later frames converge. When the same scope is assessed, leave the simulation and source evidence unchanged. Record an unresolved condition rather than deriving a measurement from an absent value.

### ENTITY · F67–F69

- ENTITY-1. Within one world, require a nonblank ID, role and nonempty capabilities. Require dense entity and capability arrays and unique evidence references within each entity. Enforce uniqueness and resolve all references before creation. Reject duplicate motion owners. Static, thermal and evidence-only entities shall not require dynamic mass.
- ENTITY-2. Apply the capability matrix to pose, geometry, motion, material, medium and constraints. Require a finite pose for spatial bodies, a trajectory authority for kinematic motion and explicit initial motion or rest for dynamic motion. Reject unsupported shapes and incompatible roles.
- ENTITY-3. Accept one authority for each property. For a uniform sphere derive volume as 4πr³/3 and principal inertia as 2mr²/5. Derive mass from density times valid volume or use explicit mass. Derive heat capacity from mass times specific heat or use explicit capacity. Reject nonfinite or nonpositive required properties. The 7.26 kg, 0.06 m reference shall yield 0.0104544 kg·m² per principal axis within 1e-12 kg·m².
- ENTITY-4. Commit creation, permitted updates and removal as one tick-boundary transaction. A failed edit preserves prior entities, links and generation numbers. Reject dangling links and stale handles. Reset restores the initial entities and invalidates prior handles.

## 12. Physical state and observations

### OBS · F71–F73

- OBS-1. A constant-area storage provider shall consume a complete water budget per interval, derive elevation from bed height and stored volume, and retain the committed volume for the next interval. Reject missing, duplicate or invalid interval budgets before publishing the affected tick. Reject direct commands to cause a named outcome.
- OBS-2. Passive observers shall read immutable, adjacent committed frames. Installation, removal, count and evaluation order shall leave physics, commands, configuration identity and replay unchanged. A failing observer shall not roll back a committed tick or suppress an independent observer.
- OBS-3. Emit enter or exit once per known change. An unknown endpoint cannot establish a transition. Compare the actual initial frame after construction or reset. Include the rule ID, revision, scope and tick. Disposing the application shall detach observers.
- OBS-4. Compare water elevation and a supplied threshold only in a common vertical datum. Respect a nonnegative tolerance. Changing an observer threshold must not change storage. For an observation-driven intervention, record the host-supplied transition (rule ID, revision, scope, tick and enter/exit kind) alongside the physical command. Require a positive observation tick earlier than the command tick. Reject malformed metadata before queueing or replay. Replay the command once without requiring an observer. Assign no geographic extent, damage or soil stability from a point comparison.

## 13. Scale and coupled domains

### SCALE · F74–F78

- SCALE-1. Preserve entity order and identity across batches. Compare free flight against the scalar reference within 1e-12 absolute per SI component. A failure in any batch shall leave the published frame unchanged. Resolve isolated thermal links in a single indexing pass per tick. Measure creation, median and p95 step latency and peak process memory separately from solver-only timings.
- SCALE-2. Give each physical quantity one owner per interval. Record representation, resolution, units, precision, model revision and uncertainty. Track bodies, droplets, numerical particles, mesh elements and cells separately. Reject representation changes outside the declared error budget. Verify mass, energy and momentum before and after conversion including external fluxes. Reject duplicate parcel changes, stale boundaries and mismatched owners atomically. Preserve prior and next records, external fluxes and signed component residuals in replayable receipts. Verify rollback on the last change of a batch. World v2 shall publish entity edits and conversion events in the same frame, preserve 64-bit words through JSON replay and restore initial inventories on reset.
- SCALE-3. Compare spatial candidates against exhaustive small scenes. Miss no intersecting pair and apply each interaction once, including across boundaries. Bound recursion for clustered and coincident inputs. Preserve causal effects while sleeping, streaming or migrating regions. Visibility alone shall never deactivate physical interactions.
- SCALE-4. For a hydrostatic reference, solve retained volume plus submerged sphere volume against basin area times water depth. Check dry, half and full displacement and equal opposite buoyancy reactions before coupling dynamic motion. For stationary reference-temperature cells, derive overflow from committed mass and supplied geometry, export it once and debit quantization uncertainty against the mass budget. Reject unsupported momentum and heat inventories. For simultaneous rock entry, apply equal and opposite interface impulses once per substep. Track displaced volume, fluid mass, gravity, wall and bed reactions, dissipation and outflow. Reject nonconvergence atomically. Check dry, partial and full immersion, neutral buoyancy, asymmetric contacts and overflow. Report entry time, rebound, wave height and settled positions only for supported models with independent references and declared tolerances.
- SCALE-5. Parameterize entity count, active fraction, interaction density, fluid resolution, timestep and backend. Record total, resident, active and visible counts separately. Exercise counts below and above one million where resources permit. Report hardware, build, sample count, latency distribution, memory, replay and residuals. Reject unsupported budgets explicitly. Require matched physical traces across claimed CPU, GPU and distributed paths before accepting acceleration claims. Separate query timing from full simulation steps. Verify returned IDs in every timed run and identify whether peak memory covers the entire process.

### REGION · F79–F84

- REGION-1. Declare each provider’s update interval, stability limit, inputs, outputs and exchange units. Advance fast systems in recorded substeps up to the same synchronization time. Bind substeps to their clock frequency, provider revision and directed endpoints. Commit exchanges once. Net simultaneous transfers before checking mass and reject a negative intermediate inventory even if the final balance would be nonnegative. Reject stale fluxes, missing intervals or nonconvergence without publishing a partial region. Compare restart and uninterrupted runs at every synchronization boundary. Restore a versioned regional exchange checkpoint in a fresh process and verify byte-identical continuation. Reject incompatible layouts, revisions, clocks, unexpected ticks, truncation, trailing data, negative mass and imbalanced totals without modifying the live region. A region-enabled World shall accept exactly one complete batch of stamped samples per fixed tick. Reject conflicting parcel operations atomically. Replay shall reproduce every published frame and the next schedule. Stateful providers shall resume at the same boundary as the ledger. Reject incomplete or invalid provider state before publication.
- REGION-2. Bind time, location, terrain orientation, shading and surface properties to a versioned radiation source. Report incident, reflected, stored and outgoing energy in joules per interval. Direct solar input shall vanish at night and under complete occlusion. Track diffuse light separately. Reject missing source coverage. Each thermal target shall receive exactly one interval contribution per tick. Reject gaps, overlaps and mismatched coverage across targets. Replay shall preserve interval transitions and the energy balance of linked targets.
- REGION-3. Resolve canopy drag and wind reaction with a shared impulse ledger. Report intercepted rain, retained water, drainage and evaporation separately. Verify zero wind, bare ground and saturated canopy controls. Preserve tree identities when a stand is refined. Require material and load evidence for bending or breakage. Commit rainfall and drag together. Preserve all inventories on source exhaustion, ownership mismatch or conflicting writes. Route throughfall and drainage once to the ground. Switching reporting detail shall preserve tree IDs, committed inventories and the exact sum of signed impulse and water shares. Report lateral moment, elastic displacement and overload separately from fracture. Reject missing material references and loads outside the valid deformation range. When sway is enabled, preserve lateral displacement and velocity between ticks and continue free motion without wind. Verify decay, replay and reset. With wind feedback enabled, compute drag from relative velocity at the previous boundary. Verify zero relative motion, reversal and equal opposing impulses.
- REGION-4. Route throughfall into infiltration, soil storage, groundwater, runoff and channel flow on a common elevation datum. Match exported and imported volumes at region seams. For an explicitly paired static basin transfer at common density, commit equal and opposite mass fluxes at one boundary. Reject self-routing, unresolved storage, conflicting ownership or insufficient receiving capacity without publishing either change. Repeating unchanged geometry shall produce zero additional transfer. Check water mass closure and downstream arrival against an independent hydrograph. Never count rainfall twice. Treat missing observations as unresolved. For the discrete storage model, bound recharge by available soil water above field storage and remaining aquifer capacity. Export only previously committed channel water. Within a routing batch, sum all tributaries from the same committed snapshot. Require consistent elevations at shared reaches and at most one export authority per reach. Reordering commands shall preserve inventories. A fixed-clock rectangular reach shall accept either an interval export cap or a Manning channel definition. Reject unstable channel steps before publication.
- REGION-5. Compute stability from terrain, material strength, pore pressure and loads under a declared model. Transfer detached mass and momentum to moving bodies once. Feed changed terrain into subsequent flow and contact steps. Compare matched wet and dry slopes and include a wet stable control. Rain alone shall never trigger a prescribed slide. For infinite-slope@1 report effective normal stress, driving shear, shear resistance and their resistance-to-demand ratio. Reject loss of compressive contact without publishing a partial step. Select exactly one pressure source. Equilibrium groundwater pressure shall read committed drainable storage without consuming it. Reject unresolved cells and above-ground water tables. At a whole-cell handoff, preserve parcel ID and inventory, advance revision and reject duplicate or stale transfers. A factor at or above unity leaves the parcel attached. For a planar sliding block, integrate only to the stopping time, preserve mass and record external impulse and net kinetic work. Reject incompatible off-plane momentum. For a mapped whole-cell removal, validate mass against horizontal area, bulk density and vertical thickness. Commit elevation with the handoff. Both channel endpoints shall use the previous committed elevations throughout a tick. Reject inconsistent or unrepresentable removal atomically. For bound spheres on a horizontal frictionless bed, use the same committed elevation as routing. Prevent penetration, cancel incoming normal velocity at plastic impact and preserve tangential velocity and spin. Replacing or removing a bound generation shall fail atomically.
- REGION-6. Replay a day and night with versioned prescribed or simulated inputs. Report source and validity for each output. Compare synchronized traces with observers enabled and removed. Before each evaluation register independent reference data, spatial and temporal resolutions, residual limits, event windows and validity domain. Report unsupported or insufficient evidence for missing mechanisms. Sweep tree and rock counts independently of visibility and include concurrent activity across partition seams. In the prescribed 24-hour control, require exact agreement with the analytical heat balance at both rates and no further observer notifications after unsubscribe. Cross tree and rock counts independently during bidirectional owner exchanges. Require exact frame parity with and without spatial queries and verify the net transfer at each commit. For terrain shading hold the continuous ridge and prescribed directions fixed across grid spacings. Check energy against the raster geometry and report first-light bias against continuous geometry separately. For measured solar closure, withhold global irradiance from forcing, preserve original quality flags and report exclusions, signed bias and mean absolute error against the registered limits. Require each site and date to pass independently before claiming cross-site closure. A passing regression suite cannot waive a measured failure. Mark references derived from the same forcing as processing diagnostics only.

### SCI · F85–F87

- SCI-1. For each simulation algorithm design or revision, agents shall refresh the scientific review using authoritative primary literature and independent evidence where available. Record the search date, query, sources, publication status, stable references, assumptions, validity domain, conflicting findings and unresolved gaps in the [register](RESEARCH.md). Check corrections and withdrawals. Label preliminary evidence explicitly.
- SCI-2. Before tuning, specify independent references, separate calibration and evaluation cases, acceptance thresholds, units, convergence, stability, conservation and resource budgets. Compare candidate and baseline on identical inputs and declared hardware. Preserve versioned fixtures, commands, raw measurements and failures. Distinguish published results from local measurements and binding parity from physical validity.
- SCI-3. Record adopt, retain, reject or defer with rationale, reviewer status, model revision, affected requirements, rollback and next review trigger. Require demonstrated improvement and all applicable gates before adopting an algorithm. Agents shall review every active model at least once per calendar quarter and before each release. Record the model revision, review date, evidence and next due quarter even when retaining the implementation. Flag missing or overdue reviews in the register. Review new findings as they arise and reopen affected claims on contradictory measurements, source corrections or regressions. Missing evidence keeps a claim unresolved. Assign every Rust source under package src trees and every SDK TypeScript source to exactly one inventory group. Check open and overdue reviews separately at release.

## 14. Target acceptance and unresolved evidence

The [plan](PLAN.md) assigns features to requirements. PhysZ maintainers record a verdict per target and revision. A failed assertion fails the target. Missing prerequisites, unmatched baselines and absent reviews leave it incomplete. A passing result applies only to the tested scope. Retain the command, fixture revision, environment and raw report with the verdict.

| Scope | Required decision and evidence |
|---|---|
| WEB-1–3, HOST-1 | Record browser build, OS, architecture and graphics backend. Run offline initialization, failure recovery, parity and Playground lifecycle checks for each claimed combination. A headless WASM pass alone cannot establish WebGL support. |
| ABI-1–2 | Record engine, adapter, compiler, OS and CPU versions. Run ABI checks and the packaged player lifecycle and coordinate fixtures on each advertised combination. Track editor and exported builds separately. |
| PERF-1–3 | Compare like file sets and protocols using the [budget configuration](../../benchmarks/budgets.json). Review the absolute compressed byte limit for each distribution with its consumer before approval. Record the limit and reference revision. A relative pass alone cannot establish an absolute limit. |
| CLK-2 | In the [TypeScript application](../../packages/sdk/application.ts), accept 0–1 elapsed seconds per call. Limit catch-up to an integer 1–3600 ticks, defaulting to the tick frequency. Drop excess whole ticks, accumulate skipped seconds, preserve fractional ticks, ignore paused elapsed time and clear both counters on reset. Hosts select a smaller cap against their measured frame budget. |
| PORT-2, REL-4 | Before evaluating each nonthermal model, record observable, unit, reference, domain, absolute and relative tolerances and event window where applicable. Accept a scalar only if absolute error is at most the absolute tolerance plus the relative tolerance times the absolute reference value. Evaluate event timing separately. A missing reference or tolerance prevents a pass. |

Use the [candidate review](../runbooks/RB-002-candidate.md) and [evidence register](FOUNDATIONS.md#cross-domain-evidence) for measured scope and remaining work. No delivery dates are implied by dependency order.
