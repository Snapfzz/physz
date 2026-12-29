# PhysZ · Foundations implementation checklist

**Thermal prototype implemented · 0.0.1 · baseline 649762c.** The first end-to-end result is a host that can create two worlds, supply different contact providers, advance the same clock, inspect committed temperatures and replay either run without a renderer.

[Feature plan](PLAN.md#engineering-acceptance-gates) · [Requirements](SRS.md) · [Architecture](ARCHITECTURE.md) · [Validation runbook](../runbooks/RB-001-check.md)

## Current priorities · F93–F108

Follow the [feature dependencies](PLAN.md#shared-physical-processes) and
[acceptance criteria](SRS.md). A checked control establishes only the
named result. This list covers selected work. Read the [verdict table](PLAN.md#verdicts-at-72bbbfd)
for the state of every feature. Revisit [model evidence](RESEARCH.md) before tuning.

### Photorealistic scenes

- [x] F104 / PHOTO-3 · Alpine Valley uses [CC0 scans with digests](../../packages/playground/assets/SOURCES.json) and light from one captured sky.
- [x] F104 / PHOTO-3 · Cloth, Throw and Boxing use the same scans. Boxing takes its light from one captured gym.
- [ ] F104 / PHOTO-3 · Record texel density per surface.
- [x] F104 / PHOTO-3 · Campfire and Elements show the scanned valley. The generated backdrops `embers.png` and `alpine.png` are removed.
- [x] F102 / PHOTO-1 · [List every visible effect](../../docs/GETTING-STARTED.md#alpine-valley-preview) in Alpine Valley with its committed state or mark it decorative.
- [x] F105 / PHOTO-4 · [Select a flame, smoke and steam model](RESEARCH.md#fire-and-steam-plumes) driven by supplied heat, committed evaporation and wind.
- [x] F105 / PHOTO-4 · Weaken and quench the campfire in rain, and check it in [valley-rain](../../benchmarks/valley-rain.ts).
- [ ] F105 / PHOTO-4 · Check the wind tilt and a campfire against measurements, and obtain an independent review.
- [x] F48 / F52 · [Take smaller steps](RESEARCH.md#2026-12-22--f48f52--smaller-steps-for-cloth): the peak thread strain of a turning silk skirt falls from 67% to 14%, its 95th percentile from 14% to 3%.
- [ ] F48 / F52 · Compare thread strain and drape with measured silk. Remove the remaining peak below the waist.
- [x] F48 / F102 · [Draw the wrinkles below the cloth mesh](RESEARCH.md#2026-12-23--f48f102--wrinkles-below-the-cloth-mesh) from the length its cells lost, on the silk sheet and the gown.
- [x] F48 / F102 · [Solve the silk sheet at 25 mm](RESEARCH.md#2026-12-23--f48f102--a-finer-silk-sheet) at 1.6 times the old cost, with a sweep that gives the same bits in less time
- [ ] F48 / F102 · Derive their wavelength from measured silk and draw them in the Godot and Unity yards.
- [x] F103 / PHOTO-2 · A packaged [Godot yard](../../benchmarks/godot/scene/scene.gd) draws cloth, waves, wet soil, sand and fire under one wind from Rust.
- [x] F103 / PHOTO-2 · Rain falls on that yard: streaks, splashes, rings, puddles, wet cloth and timber, haze and a quenched fire, each from a Rust kernel.
- [x] F103 / PHOTO-2 · A packaged [Unity yard](../../benchmarks/unity/scene/Yard.cs) draws the same day, rain and quenched fire. Cloth strain and water match the Godot yard to 15 decimals at twelve ticks up to 3,900.
- [ ] F103 / PHOTO-2 · Draw limbs in both yards.
- [x] F48 / PHOTO-1 · [Take the rain that a cloth catches](RESEARCH.md#2026-12-22--f48f93--rain-that-a-cloth-catches) from its shape and the slant of the rain.
- [ ] F48 / PHOTO-1 · Compare it with measured catch ratios.
- [x] F93 / PHOTO-1 · [Splash rain on wet ground](RESEARCH.md#2026-12-22--f93f105--rain-on-the-fire), wood, stone and the kettle.
- [ ] F93 / PHOTO-1 · Compare the ring and bead heights on a film with measured drops.
- [x] F106 / PHOTO-5 · Focus [the lens](../../packages/playground/film.ts) on the subject and blur the rest by its distance.
- [ ] F106–F107 / PHOTO-5–6 · Add cinematic presentation and close cameras. Require identical committed frames with presentation on and off.
- [x] F103 / PHOTO-2 · Cloth, water, soil and sand surfaces run through [Unity](../../packages/unity/ClothWorld.cs) and [Godot](../../packages/godot/thermal.cpp) in packaged macOS arm64 players. The Unreal headers pass standalone C++.
- [ ] F103 / PHOTO-2 · Run the Unreal adapter in a packaged player and compare its ticks with the two yards.
- [ ] F108 / PHOTO-7 · Obtain an independent review against named photographs and physical GPU timing.

### Thermal replay

- [x] F43 / LAB-3 · [Failure injection](../../benchmarks/timing.test.ts) in the evaluation suite rejects a stuck SDK sample at tick one and preserves all three prior timing files.

- [x] F44 / LAB-4 · [Profile comparison](RESEARCH.md#campfire-profile-impact) records phase ticks and peak differences for both targets.
- [ ] F41 / LAB-1 · Resolve the default property conflict through the [compatibility review](PLAN.md#f41--compatibility-and-property-acceptance). Preserve historical traces.

### Radiation release evidence

- [x] F80 / REGION-2 · Recompute all three timing biases from 342 observations in [release verification](../../benchmarks/solar-release.ts).
- [x] F80 / REGION-2 · Reject drift in any of the seven original station files before accepting recomputed scores.
- [ ] F80 / REGION-2 · Obtain independent instrument evidence for dra173, dra180 and gwn173. Retain the original quality mask and acceptance threshold.

### Next work in dependency order

- [x] F93 / RAIN-1 · Trace the 720 and 840 ms observations and [compare propagation with stationary slopes](RESEARCH.md#f93-transfer-diagnostic).
- [x] F93 / RAIN-1 · Sweep 81 timing probes and test both sampled crossings of stationary error in ring-transfer.
- [x] F93 / RAIN-1 · Compare measured freshwater tension on both grids. The 3 mm trough discrepancy persists.
- [x] F93 / RAIN-1 · Check [salt water propagation](RESEARCH.md#f93-salt-water-transfer-control) separately on both grids. Source validation stays open.
- [x] F93 / RAIN-1 · Check four observed troughs via [raster extraction](RESEARCH.md#f93-raster-trough-check) at three thresholds.
- [ ] F93 / RAIN-1 · Obtain independent centreline picks and frame timing bounds. Check another event before adopting a source model. The Gaussian source misses both observed troughs. Keep it out of the shipped lake.
- [x] F98 / PROCESS-1 · Combine ordered independent components and verify two-band spatial and temporal covariance over 16,384 seeds.
- [ ] F98 / PROCESS-1 · Compare measured wind histories, pressure covariance and short-wave resolution before changing the lake provider.
- [x] F101 · Verify [SDK tile reload after application recovery](../../benchmarks/environment.ts) with pending water and wind commands. Reject invalid field metadata before sampling.
- [x] F101 · Unity 6000.3.29f1 macOS arm64 batch player on gumpbox-dev passed [field-v1](../../benchmarks/fixtures/field-v1.txt) with replaced sample arrays, rejected nonfinite coordinates and reversed reads. Run `bun run unity` with UNITY_EDITOR set. The reload marker requires a cleared weak reference and matching current and next samples. This covers one frame, without whole-world persistence.
- [x] F101 · Godot 4.4.1 exported macOS arm64 player on gumpbox-dev passed [field-v1 reload](../../benchmarks/godot/check.gd), invalid input and extension unload via `bun run godot`. The player also confirms frame destruction via a weak reference and byte-exact sample recovery from a saved input header, followed by next-tick parity.
- [x] F101 · Run `bun run unreal:adapter` against [field-v1](../../benchmarks/fixtures/field-v1.txt). Standalone C++17 passed on macOS arm64 including frame destruction, reconstruction and next-tick comparison. Require the [Development player marker](../../benchmarks/README.md) separately.
- [x] F101 · Recover a live World v2 by replay. Compare pending removal, handle generations and parcel counts with uninterrupted execution. Reject configuration changes, divergent frames and elapsed dispatch.
- [x] F101 / PROCESS-4 · [World recovery](../../benchmarks/world.ts) consumes saved wind feedback once, rejects duplicate batches without changing the log and clears queued ticks on reset.
- [x] F101 / PROCESS-4 · Compare single and split coordinate batches across three ticks in the two-band SDK provider. Restore two pending ticks and reject changed variance and incomplete coordinate pairs.
- [x] F101 / PROCESS-4 · Restore the Valley simulation after tick one and again on rebound. Compare all providers through rest at tick 100 in this fixture, including a positive dent, failed input recovery, gust expiry and rolling. Reject reversed rebound velocity. Compare each sand vertex with the SDK imprint after rebound recovery and verify a flat reset in [Valley](../../benchmarks/valley-rain.ts).
- [ ] F101 / PROCESS-4 · Exercise actual tile eviction and reload across engine adapters and compare whole-world restoration, including pending commands.
- [x] F97 / RAIN-5 · Run `node benchmarks/valley-rain.ts` after building the SDK. Verify each receiver, nonzero outlet export, changed waves under wind and full-frame recovery from rejected rain.
- [x] F93 / RAIN-1 · Check [arrival weights and time offsets](../../benchmarks/fixtures/arrivals-v1.txt) through Rust, WASM and C. Verify native short buffers preserve output.
- [x] F93 · Compare [hillside snapshots](../../benchmarks/environment.ts) with sampling enabled and omitted. Exclude upstream water, preserve the prior frame on failure and clear samples on a dry tick after restore.
- [x] F93 · Compare the [bound WebGL positions](../../benchmarks/valley.ts) in Lakeshore → Contact against the headless frame on the browser and extracted ZIP. Confirm no sample draw in Cinematic or after a dry tick. Check the 64 sample positions, tick and represented volume on wet frames. Keep the overlay out of Cinematic.
- [x] F97 / RAIN-5 · Check the [splash samples](../../benchmarks/valley-rain.ts) against 0.4 s of lake receipts. Check quarter-tick times, expiry and unchanged receipts. Retain the separate Contact overlay. Browser and extracted ZIP matched 12 headless frames at 30, 60 and 120 Hz.
- [x] F93 / RAIN-1 · Compare reference terminal speeds at 11 diameters in Rust, check incoming quantities in C and verify SDK independence from the arrival budget and runoff.
- [x] F93 / RAIN-1 · Verify equal counts at 1 and 2 mm split direct volume 1:8 and preserve storage across budgets 0, 2 and 64. Check the sum of class energies in Rust and WASM and the native short-buffer contract.
- [x] F97 / RAIN-5 · Check headless Three.js contact positions against all committed arrivals at three frame rates and two phase offsets.
- [x] F97 / RAIN-5 · Chrome matched 12 headless frames per rate at 30, 60 and 120 Hz for both world.html and the extracted ZIP with networking disabled. Simulated display cadence does not measure throughput.
- [x] F94 / RAIN-2 · [Valley drainage](../../benchmarks/valley-rain.ts) balances 1,800 ticks. At 5 s after cutoff the film averages 0.095 mm. At 20 s it is gone and pore saturation rounds to 30%.
- [x] F94 / RAIN-2 · After tick 1,800 the isolated Valley hillside empties in 878 s at 1 Hz and 877.5 s at 2 Hz. This checks prescribed constant losses, without field calibration.
- [ ] F97 / RAIN-5 · Inspect rendering after complete soil drying and the straight shoreline edge. Chrome dry and 600-tick captures at 90 mm/h show darker wet soil and blended sides at 0.147 mm mean film depth. The optical response remains uncalibrated.
- [ ] F93 / RAIN-1 · Schedule visible drop arrivals from committed impacts. Verify that enabling surface response changes neither precipitation volume nor the time of first contact.
- [x] F96 / RAIN-4 · Check the sediment balance of 160 Valley cells over 1,800 ticks. Cells 152–159 retain outlet lowering after surface depletion and both dry continuations. See [measurement limits](RESEARCH.md#valley-outlet-lowering).
- [x] F96 / RAIN-4 · [Outlet gradient control](RESEARCH.md#outlet-gradient-control) isolates distance at a fixed head on six grids.
- [x] F96 / RAIN-4 · [Release checks](../../benchmarks/release.ts) archive six Valley runs and reject nonshrinking spatial differences. All three observables currently fail at both rates on the default outlet.
- [ ] F96 / RAIN-4 · Peak lowering still fails refinement. The fixed footprint check locates all net loss in the outlet strip. Verify against independent spatial observations before claiming interior incision.
- [ ] F94–F96 / RAIN-2–4 · Calibrate soil and outlet parameters, refine terrain and time steps, check drainage, drying and persistent incision against independent observations.
- [x] F99 / PROCESS-2 · [World v2 regional replay](../../benchmarks/world.ts) checks two opposing providers over 30 ticks, zero energy residuals, duplicate and stale windows, and recovery after rejection.
- [x] F99 / PROCESS-2 · [C ABI regional control](../../benchmarks/native.c) rejects duplicate windows and repeated commits, preserves receipts and checks ±875,000 µJ per tick for 30 ticks.
- [x] F99 / PROCESS-2 · Compare pressureWaveBudget with separate work and loss integrals and check native short buffers.
- [x] F99 / PROCESS-2 · Restore pressureWaves with pending reversal, verify free decay and preserve state and pending commands on invalid input.
- [x] F99 · Check 60 signed periodic pressure transfers, fractional carry, zero net ledger change and replay in [World](../../benchmarks/world.ts).
- [x] F99 / PROCESS-2 · [Seeded pressure](../../benchmarks/world.ts) compares 12 ticks against explicit Rust samples and resumes after a rejected override. Atmospheric feedback and calibration remain open.
- [x] F99 / PROCESS-2 · Compare automatic pressure ownership against 60 manual transfers, restore at tick 17 and reject a second writer without changing state or recording.
- [x] F99 · Restore pending pressure reversal, free decay and default forcing. Verify late overflow preserves the exported recording and recovery matches uninterrupted execution.
- [x] F98–F99 · Compare spectral pressure with direct per-mode budgets, changed mean, point sampling and restored application frames. One-way forcing only.
- [x] F99 / PROCESS-2 · Verify [pressure work](RESEARCH.md#f99-pressure-work) and viscous loss on two WASM modes through reversal and free decay.
- [ ] F99 / PROCESS-2 · Reconcile work and dissipation across air, water and terrain. Test duplicate transfer rejection and one force owner per engine adapter.
- [x] F100 / PROCESS-3 · Check supplied boundary heat, mass flow, equilibrium phase change and missing inputs in Rust (`control_volume_entropy`).
- [x] F100 / PROCESS-3 · Read cumulative isolated-world production from committed Rust state. Check disconnected contacts, failed steps, replay, reset and zero kelvin in [Rust](../../packages/replay/tests/world.rs) and the [SDK](../../benchmarks/sdk.ts).
- [ ] F100 / PROCESS-3 · Collect synchronized provider transfers, check entropy references and reconcile each transfer once. Keep production unknown for incomplete intervals.
- [ ] F97 / RAIN-5 · Compare committed coordinates, normals and bed changes in fixed-camera captures. Recheck the offline ZIP, headless parity, failed ticks and hardware performance. Keep visual acceptance open while bands and plot seams remain.

- [x] F76 · Verify [dense-profile](../../benchmarks/dense-profile.rs) with sorted, reversed and shuffled IDs at 2,048, 6,912 and 16,384 bodies.
- [x] F76 · Compare ordinary and late relaxation on 40 perforated grids with mixed masses and opening layers at identical budgets.
- [x] F76 / SCALE-3 · Verify [mixed Cartesian and oblique networks](RESEARCH.md#f76-mixed-contact-regression) against known velocities in Rust.
- [x] F76 / SCALE-3 · Compare all 80 mixed networks through Rust, WASM and C with `bun run native --mixed` after building the SDK.
- [x] F76 / SCALE-3 · Unity 6000.3.29f1 macOS arm64 packaged player verified 80 mixed networks after zero-budget rejection using [SphereContacts.Step](../../packages/unity/SphereContacts.cs).
- [x] F76 / SCALE-3 · [Godot 4.4.1 player](../../benchmarks/godot/check.gd) and [standalone C++](../../benchmarks/PhysZPlayerCheck.h) passed 80 mixed networks including rejected steps and retry.
- [ ] F76 / SCALE-3 · Verify mixed networks inside a packaged Unreal player.
- [x] F76 / SCALE-3 · [Disk publication](RESEARCH.md#2026-12-22--f76-disk-publication-control) survived last-row rejection and an OS flush error before retry at 64 and 1,048,576 rows.
- [x] F76 / SCALE-3 · [Dense disk inputs](../../benchmarks/dense-profile.rs) match resident output through 16,384 spheres and reject a one-body shortfall before page reads.
- [x] F76 / SCALE-3 · [Range staging](RESEARCH.md#2026-12-22--f76-disk-publication-control) removes the global body directory for consecutive page IDs and retains grouped rollback.
- [x] F76 / SCALE-3 · Verify storage exhaustion and retry with 196,608 rows on an isolated 32 MiB volume.
- [ ] F76 · Test a working set larger than physical RAM and device failures. Measure allocator, solver and directory costs separately.

### Verified controls

- [x] F65–F66 · Exercise explicit thermal axes and frequency boundaries, fractional catch-up and pause through both SDK initializers. Check the narrower simulation clock limits and reject simulation fields on a standalone assessment in [World v2](../../benchmarks/world.ts).

- [x] Check that each planned feature maps to one [primary acceptance procedure](PLAN.md#remaining-acceptance-work). Run `node benchmarks/requirements.ts` after changing a feature, procedure or script. Record actual target verdicts separately under the [SRS evidence rules](SRS.md#verification-record).

- [x] F76 · Check one connected 1,048,576-body ordered chain and 81 unequal-mass short cases. Verify reversed and shuffled rows against the same analytical result. Dense 3D contacts remain open.

- [x] F76 · Read back every disk row after last-row abort and after publication at 4,096 and 1,048,576 bodies. Record process peak RSS and scope in [RESEARCH](RESEARCH.md).

- [x] F76 · Compare 256 generated single-body pages with resident stepping under a two-body group cap. Reject an over-budget group before loading and a changed final geometry before publication.
- [x] F76 · Transfer two touching spheres between resident workers after a collision. Check missing pages, failed routing, stale ownership and the next tick.

- [x] F93 · Test dispersion, pressure response, impact causality and quadrature refinement. Record the failed observation comparison separately.
- [x] F94–F97 · Check soil storage, runoff and sediment fixtures. Capture the 10 s dry and 90 mm/h runoff views. No calibrated erosion claim.
- [x] F98 · Check one harmonic across 16,384 seeds and [one shared vector](../../benchmarks/fixtures/field-v1.txt) on Rust, WASM and C.
- [x] F99–F100 · Check single-mode work balance and isolated-pair entropy in Rust.
- [x] F101 · Evict and regenerate a negative-index tile in a two-entry SDK cache. Compare every sample with the committed field and verify clock isolation.
- [x] F101 · Restore a fixed-step SDK application with storage and field providers from JSON. Compare pending commands received out of order, the next two commits and a rejected frame mismatch. Verify Playground recovery after a late fault.
- [x] F101 · Check reordered point queries and restored field input in WASM. Replay one field through the SDK application at 30/60/120 Hz, restart from the last committed field after a late fault and reject incompatible checkpoints.

## Runtime and playground · APP-4 and LAB-7

- [x] Review decisions on resumption and before delivery. Record the [runtime ownership lesson](../memory/physics-ownership.md) and apply the AGENTS.md drift check.
- [x] Route lake storage, guided bed, pot, cloth, shot and bag through one application step. Check the displayed values after 15 ticks, replay and camera changes in Chrome with `benchmarks/valley.ts`.
- [x] Reject negative rain without changing displayed values or extending the replay. Repeat on the extracted offline ZIP in Chrome.
- [x] Inject a publication failure at tick 16 after a replacement throw and strike. Recreate WASM handles from committed commands and compare the next serialized SDK frame with replay in Chrome and offline. Recovery cost grows with elapsed ticks.
- [x] F74 · Reject an invalid second thermal pair after staging motion. Verify the previous boundary remains available for partition transfer in Rust, WASM and C with the shared thermal-abort-v1 fixture.
- [x] F58 / F61 · Fail an observation provider after the thermal step succeeds. The published frame, events and recording stay at tick 2 while the private thermal handle reaches tick 3. The application refuses to continue. `restoreApplication` builds a new handle at tick 2, and all remaining frames match an uninterrupted run in [framework.ts](../../benchmarks/framework.ts).
- [x] F58 / F61 · Repeat the late failure at tick 3 after a support breaks and after wet cloth moves under wind. Ticks 3–5 on the rebuilt application match an uninterrupted run, including the single break event. See [framework.ts](../../benchmarks/framework.ts).
- [x] F58 / F69 · Reject the commit after World v2 stages its motion. The published frame survives, the next step is refused and `restoreWorld` matches three uninterrupted steps in [world.ts](../../benchmarks/world.ts).
- [x] F58 / F64 · Before 2026-12-22 `displacement` and `imprint` returned uncommitted geometry after a failed commit. Both now report the fault until reset. Recovery still rebuilds from tick zero. Private handles do not roll back in place.
- [x] LAB-7 · Compare all 12 frames over 200 ms with headless execution at controlled 30, 60 and 120 Hz render timestamps. Chrome passed the built page and extracted offline archive with both workspace and npm 0.0.1 SDKs. This measures correctness only. Physical GPU throughput remains open.
- [x] F48–F49 · Move wind and gravity prediction to Rust. Compare dry, wet, pinned, missing air, still air and rejected indices across WASM and C.
- [x] F48 · Apply unilateral reach limits before distance constraints and reconstruct damped velocity in Rust. Compare nine shared cases across Rust, WASM and C.
- [x] F56 / F58 · Run [contact-heat-v1](../../benchmarks/fixtures/contact-heat-v1.txt) through [Rust](../../packages/replay/tests/world.rs), [SDK/WASM](../../benchmarks/framework.ts) and the [C functions](../../benchmarks/native.c). Swap the SDK provider and compare every frame. Force a thermal overflow on reconnection and verify the failed tick publishes nothing, including on the underlying thermal handle.
- [x] F58 · Match all six frames and events at controlled 30, 60 and 120 Hz in [Chromium with Three.js](../../benchmarks/browser-motion.ts). This is a separate two-sphere scene. Draw calls establish renderer execution only.
- [x] F56 / F58 · Run the six ticks in a [native C host](../../benchmarks/native.c) using the Rust pipeline. Swap geometry for recorded contacts and compare every frame. Reject nonfinite conductance and a late provider failure, check the frame is unchanged, then retry the same tick.
- [x] F55–F58 · Move the tick transaction into a [Rust pipeline](../../packages/core/src/pipeline.rs) used by the SDK and the C host. [pipeline-v1](../../benchmarks/fixtures/pipeline-v1.txt) covers 35 calls through Rust, WASM and C. In three runs of each build the median step time for 7 and 256 idle providers stayed within run-to-run variation.
- [ ] Move the elapsed-time accumulator, pause state and recording limits out of the SDK, then the remaining cloth physics. Expose the pipeline in the Unity, Godot and Unreal adapters and run the contact and heat scenario in packaged players.
- [x] F87 / REL-1 · Verify [release report rejection](../../benchmarks/review-release.test.ts) on stale, malformed, incomplete and duplicate evidence. Run the F93 transfer regression in the default workspace test suite.
- [ ] F27–F40 / ADR-005 · Move the scene, evidence, sound, phase change, rainfall, weather, visibility and climate rules to Rust and run shared fixtures through WASM and C. Only the water balance and elevation classification have a Rust owner today.
- [ ] F18 / PERF-3 · Bring the five thermal files back under 15% gzip growth or record an approved baseline. `node benchmarks/budget.ts` rejects the current build.
- [ ] Recheck water and radiation gates, outstanding scientific reviews, packaged engine hosts and physical GPU evidence before release sign-off. Verify npm packaging and deployment provenance separately.

## Thermal baseline

The checks below cover the thermal implementation. A checked item records local engineering verification. Publication, baseline approval and independent review remain separate.

## 1. Construct a world

### F07 · DATA-1–3 · SDK and Rust input boundary

Owner: Codex. Commit 50deb91 checks matching link rejection categories and field suffixes in SDK and Rust tests. The shared JSON cases arrived in 554b855.

- [x] Validate typed thermal inputs and decode a single thermal module in the SDK. See [Rust cases](../../packages/thermal/tests/preset.rs) and [SDK cases](../../benchmarks/preset.test.ts) at ec8e844.
- [x] Give the SDK and Rust the same valid preset and malformed variants. Assert the normalized units, schema version, Hz, axis, world-local IDs and module configuration.
- [x] Reject unknown schemas, unsupported capabilities, duplicate IDs, missing fields, invalid links, shared endpoints and invalid quantities. Assert stable error category and field path. Count constructor calls and require zero on failure.
- [x] Decode serialized input directly in Rust even when the SDK is bypassed. Register supported module schemas and test a multi-module preset with an invalid second module.

### F08 · MOD-1–3 · Rust core

- [x] Resolve providers before initialization. Reject missing, duplicate and cyclic bindings. See [resolver tests](../../packages/core/src/modules.rs) at ec8e844.
- [x] Substitute providers between simultaneous worlds and roll back failed startup in reverse order. See [public API tests](../../packages/core/tests/world.rs) at 649762c.
- [x] Connect validated presets to the registry. Run two thermal worlds with identical IDs and distinct contact providers. Changing one must leave the other unchanged. Verify normal drop order as well as rollback.

## 2. Execute a tick

### F09 · CLK-1–3 · Rust core after F01 and F08

Owner: Codex. Commit 50deb91 adds a [value-based clock](../../packages/core/src/clock.rs). [Clock tests](../../packages/core/tests/clock.rs) and [thermal schedules](../../packages/thermal/tests/schedules.rs) passed on gumpbox-dev with Rust 1.99.1 and Bun 1.4.5. All 12 trace/schedule combinations met the fixture below. The test harness supplies contact changes directly. The runtime tests now exercise the same schedules through per-tick commits.

- [x] Write clock tests first. Start at tick 0, execute tick 1 after one interval, preserve fractional time across two half intervals and leave zero elapsed time unchanged.
- [x] Implement fixed stepping and elapsed-time accumulation per world. Reject mixed modes, invalid rates, negative and nonfinite durations without advancing either world.
- [x] Exercise catch-up limits, report skipped time and resume without pause debt. Run five seconds at 30, 60 and 120 FPS with no dropped time and require 300 ticks at 60 Hz.

### F10 · CMD-1–2 · Rust core after F09

- [x] Apply commands before their target tick. Submit two valid writes to one property and then an invalid write. Preserve the second valid value.
- [x] Reject late input, bad targets, reentrant steps and same-tick writes from handlers. Accept future commands. Require a new world for axis, frequency or solver changes.

### F11 · HEAT-1–3 · Thermal module after F10

- [x] Bind contact through F08. Read one common start state and stage a single write per output. Verify equal temperatures, zero conductance, unequal capacities and zero initial energy.
- [x] Run all three traces below with direct ticks and each render schedule. Record contact changes as replay inputs. Check the last connected tick, first separated tick, restart and final temperatures.

### F12 · STATE-1–2 · Rust core after F11

- [x] [Thermal SDK dispatch](../../benchmarks/sdk.ts) checks single and multiple callback failures, continued delivery, unchanged recording and a failed second solver tick.

- [x] Validate staged results before committing. Publish immutable snapshots and ordered events with tick, kind and IDs. Mutating a consumer copy must leave the next step unchanged.
- [x] Inject a nonfinite result at tick 120. Keep tick 119 visible, emit no success event and suspend stepping. Report tick, module and affected body. Distinguish warnings from failures and require host resynchronization before retry.

## Shared acceptance fixture

Use two 100 J/K bodies at 350 K and 250 K, conductance 10 W/K and 60 Hz. For each trace compute the independent expected temperatures as 300 ± 50 exp(−n/300) K, where n counts conducting ticks. At tick 300 require absolute error ≤ 0.01 K per body and relative energy drift ≤ 1e-5.

| Trace | Commands applied before computation | Conducting ticks at 300 |
|---|---|---:|
| Control | Always connected | 300 |
| Separation | Disconnect at 120, hold tick 119 temperatures through 300 | 119 |
| Reconnection | Disconnect at 120, reconnect at 180 from the held state | 240 |

The reconnect tick is a test input. Keep the [independent reference](../../benchmarks/thermal.ts) separate from production calculations. Compare each schedule to the analytical result and to direct stepping.

## 3. Replay and expose the SDK

### F13 · STATE-3, DATA-4 · Runtime after F12

- [x] F13 / DATA-4 · [Both SDK initializers](../../benchmarks/sdk.ts) replay getter-backed contact and conductance inputs across JSON serialization, including two commands for tick two and rejection of an unknown link.
- [x] Record versions, configuration, units, frequency, initial state, seed if used, contacts and ordered commands. Reset to tick zero with empty queues and replay the same trace. Compare snapshots and events.
- [x] Dispose twice, reject further steps and verify that cancelled initialization releases resources without callbacks.

### F14 · WEB-1–3, PORT-1–2 · SDK after F06 and F13

- [x] Build an offline TypeScript consumer from packaged ESM, declarations and matching WASM without Rust. Create, command, advance, read, observe, reset and dispose through public APIs.
- [x] Retry a missing or mismatched artifact without duplicating loops. Cancel on unload. Grow WASM memory and verify refreshed batched views and callback cleanup.
- [x] Run the shared fixture through native Rust, browser WASM and the TypeScript reference. Report expected and observed values, units, tick, tolerance and verdict per target. Missing traces must yield incomplete.

## 4. Drive the Playground

### F15 · HOST-1, PERF-1–3 · Three.js after F14

- [x] Render SDK snapshots with a single host clock. Compare against headless replay. Change interpolation without changing solver results. Test axis round trips, rotated parents, displaced pivots and 90° yaw.
- [x] Verify Fire and Water controls at 375 and 1280 px per the runbook. Check pause, reset, scene switching and teardown. Keep procedural visuals separate from measured thermal quantities.
- [x] Record startup, solver, rendering, memory and compressed size separately under [benchmarks](../../benchmarks/README.md). Review absent baselines or gzip growth above 15%. Reserve mobile performance claims for hardware measurements.

## Completion record

Implementation owner: Codex. Runtime revision 554b855, measurement revision f8bcf31 and browser lifecycle revision 5839023. Validation used an isolated macOS arm64 VM with Rust 1.99.1, wasm-bindgen 0.2.130, Bun 1.4.5 and Node 26.14.0.

| Scope | Evidence |
| --- | --- |
| F07–F08 | [Shared fixture](../../benchmarks/fixtures/world.json), [wire rejections](../../benchmarks/fixtures/rejections.json), [SDK checks](../../benchmarks/preset.test.ts) and [provider lifecycle](../../packages/core/tests/world.rs). The [Rust wire test](../../packages/replay/tests/world.rs) checks rejection before provider creation. [Both SDK entry points](../../benchmarks/sdk.ts) preserve nonblank IDs in commands. |
| F09–F12 | [World tests](../../packages/replay/tests/world.rs) exercise two independent providers, 12 trace/schedule combinations, rollback and ordered writes. A failed frame retains the last committed tick. Recovery requires resetting and replaying host inputs. Numeric tolerance failures are evaluated separately by the parity runner. |
| F13–F14 | [Lifecycle checks](../../benchmarks/sdk.ts) cover cancellation, retry, memory growth, replay and event delivery. A clean ESM consumer compiled from declarations and ran offline. [Parity](../../benchmarks/parity.ts) passed 7,200 scalar comparisons after an intentional missing-browser run returned incomplete. |
| F15 | [Three.js consumer](../../packages/playground/elements.ts), [pose conversion](../../packages/playground/pose.ts) and [measurements](../../benchmarks/README.md#foundation-sdk-measurements). Chromium checked both offline pages at 375 and 1280 px, including pause, boiling, dry state, reset and per-scene state. Pose interpolation is tested independently of the full-screen shader. |

Keep release estimates open under the [evidence policy](../ESTIMATES.md). Repeat the [runbook](../runbooks/RB-001-check.md) on changes and reopen failed checks.

## Cross-domain evidence

The original checklist above covers the thermal path. This register separates executable checks from remaining acceptance work. Consult the [plan](PLAN.md) for dependencies and the [input contract](../../docs/WORLD-ENTITY.md) for the minimum per mode.

| Scope | Evidence | Boundary |
|---|---|---|
| F16–F22 | [Consumer runbook](../runbooks/RB-002-candidate.md), [solver checks](../../benchmarks/solver-parity.ts), [native lifecycle](../../benchmarks/native.c) | Consumer and external solver runs are separate from the default candidate. |
| F23–F25 | [Unity](../../benchmarks/unity/PlayerCheck.cs), [Godot](../../benchmarks/godot/check.gd), [Unreal adapter](../../benchmarks/unreal.cpp) | Packaged Unity 6000.3.29f1 and Godot 4.4.1 players cover thermal worlds and [suspended bags](RESEARCH.md#2026-12-21--f64--packaged-players) on macOS arm64 without graphics. The [C++ bag adapter](../../packages/unreal/Source/PhysZ/Public/PhysZBag.h) passed standalone tests. [Packaged Unreal verification](../../benchmarks/README.md) remains open. |
| F26–F31 | [Links](../../packages/core/tests/supports.rs), [direct claims](../../benchmarks/scene.ts), [branch and sound fixtures](../../benchmarks/evidence.ts) | Synthetic book annotations and development labels only. No independent accuracy claim. |
| F32–F40 | [Environment checks](../../benchmarks/environment.ts) at a6c0ecf and later | Supplied observations and explicit assumptions. No historical data ingestion or hydrodynamic solver. |
| F41–F46 | [Campfire](../../benchmarks/campfire.test.ts), [repeat captures](../../benchmarks/visual.ts) | [Six matched comparisons](../../benchmarks/results/visual-v1-062a9d6-2f4a6b0.json) across revisions on a virtual GPU. Physical hardware and independent review remain open. |
| F47–F54 | [Cloth fixture](../../benchmarks/cloth.ts) at 9104678 and d77e36a | Rust prediction, reach projection and velocity reconstruction. Attachment paths, contact order and water now run in the [Rust cloth world](../../packages/thermal/src/cloth.rs). [One recorded cape](../../benchmarks/fixtures/cloth-world-v1.txt) passes Rust, WASM, C and three adapters. No certified textile properties or calibrated ignition data. |
| APP-7, WORLD-4 | [Replay driver](../../benchmarks/fixtures/replay-driver-v1.txt) across Rust, WASM and C. | Rust requests ticks in sequence and stops at first mismatch or callback fault. Hosts initialize providers, compare observables and own frame storage. SDK verification snapshots the expected JSON before factories run, using memory proportional to the serialized trace. This is exact same-build verification. Cross-platform numerical tolerances need their own comparator. |
| CMD-1, CMD-2, APP-4, APP-7 | [Tick pipeline](../../benchmarks/fixtures/pipeline-v1.txt) and its [command timeline](../../benchmarks/fixtures/timeline-v1.txt) in Rust, WASM and C with [application replay and reset](../../benchmarks/framework.ts). | Rust orders submission indices by tick and consumes only an acknowledged batch. The SDK retains immutable payloads and performs target validation and frame publication. The pipeline also owns the phase, event count and commit decision. Its lifetime matches one application run. |
| APP-2, CLK-2 | [Phase graph](../../benchmarks/fixtures/schedule-v1.txt) and [elapsed dispatch](../../benchmarks/fixtures/dispatch-v1.txt) in Rust, WASM and C. | Compare registration indices and whole ticks exactly, fractional ticks and skipped seconds within 1e-13. Rust orders indexed dependencies and plans elapsed batches. The SDK binds names, runs factories, enforces pause and mode, and publishes committed frames. A solver fault preserves prior committed ticks without charging the failed batch for dropped time. A listener error after commit retains elapsed accounting. |
| F63, APP-9 | [Shared hits](../../benchmarks/fixtures/supports-v1.txt) in [Rust](../../packages/core/tests/supports.rs), [WASM](../../benchmarks/framework.ts) and [C](../../benchmarks/native.c). | Each row gives link index, impulse vector in N·s, first-break flag and remaining connectivity of body 1 to anchors 2 and 4. Links 1–2, 1–3 and 3–4 have thresholds 5, 5 and 6 N·s. Connectivity alone establishes no load capacity. |
| F55–F64 | [Application fixture](../../benchmarks/framework.ts) at bdd6a13 and d77e36a | Scheduling and tick transactions have since moved to Rust. Thermal and mechanical replay, optional support graph. Illustrative coefficients. |
| ENTITY-3 | [Solid properties](../../benchmarks/fixtures/mass-v1.txt) and [thermal properties](../../benchmarks/fixtures/thermal-entity-v1.txt) run in Rust, [World v2 via WASM](../../benchmarks/world.ts) and [C](../../benchmarks/native.c). | Compare SI properties within 1e-12 and temperatures after one second within 1e-10 K against a 250 K body of 100 J/K at 10 W/K. Zero expected volume or capacity marks rejection. The pair solver rejects unrepresentable nonzero exchange rates. Native world orchestration remains separate. |
| ENTITY-2 | [Free flight](../../benchmarks/fixtures/flight-v1.txt) runs through Rust, WASM, World v2 and C. | One tick of constant Y acceleration and world angular velocity. Compare position (m), velocity (m/s) and XYZW components within 1e-12 absolute. Reject zero frequency, zero quaternion and overflow. No contact or tumbling rigid body claim. |
| SCALE-3 | [Partial transfer fixture](../../benchmarks/fixtures/motion-split-v1.txt) | Rust, WASM and C check the same partition plans. WASM runs locally. C moves three noncontiguous rows to a second thread and compares both groups with a single buffer for 16 ticks. |
| SCALE-3 | [Independent islands](../../packages/core/src/spatial/exchange/normal.rs) | Compare four disconnected chains across thread limits, reject partial results when a chain fails. Native Rust only. |
| SCALE-5 | [Threaded CPU traces](../../benchmarks/results/channel-profile-v1-03d7678.json) | 60 matched tick checksums plus 120 steps on uneven partitions with empty columns and bed support. No GPU or distributed execution. |
| SCALE-5 | [Guided channel profile](../../benchmarks/channel-profile.rs) and [results](../../benchmarks/results/channel-profile-v1-053e9c6.json) | Six native CPU cases from 12,000 to 1.2M guided spheres. Five coupled ticks plus replay. No rendering or inter-sphere collision response. |
| SCALE-4 | [Guided browser parity](../../benchmarks/browser-motion.ts) | Chromium 161.0.8219.4, Firefox 162.0.1 and WebKit 27.2 matched Bun over 240 ticks. Nine cells, two vertically guided spheres. Chromium WebGL sampled the third cell at ticks 1, 40, 60 and 240. Water tops were 400, 404, 403 and 401 px. Sphere tops were 540, 431, 309 and 80 px. Flat diagnostic materials only. |
| SCALE-4 | [Guided bed v1](../../benchmarks/fixtures/guided-bed-v1.txt) | Rust, native C and SDK WASM share equilibrium, unbalanced flow, falling and supported spheres, malformed rows and rejection. No engine host claim. |
| SCALE-4 | [Guided spheres](../../packages/core/src/channel.rs) | Rust displacement, neighboring rise, feedback, isolated controls and rejection. Optional inelastic support and release. No impact pressure or deformable bed. |
| REGION-5 | [Groundwater v1](../../benchmarks/fixtures/groundwater-v1.txt) | Parcel 8, owner 7. Rows contain mass mg, queried owner, area m², specific yield, reference and slip depths m, gravity m/s² and expected pressure Pa (−1 means rejection). Rust, WASM and C read the same inventory. |
| REGION-5 | [Slide v1](../../benchmarks/fixtures/slide-v1.txt) | Rust, WASM and C. After detaching a 1 kg cell at rest with 321 µJ, use rise 3 m, run 4 m, gravity 10 m/s² at 1 Hz. Columns are friction × 100, dx and dy in µm, energy in µJ and X/Y momentum in 10⁻⁶ kg·m/s. Require exact integers. |
| REGION-5 | [Bed removal v1](../../benchmarks/fixtures/bed-removal-v1.txt) | Rust, WASM and C query a resolved 2,000 kg cell. Columns are initial bed mm, area m², density kg/m³, vertical depth m and exact final mm or rejection. |
| REGION-5 | [Bed contact v1](../../benchmarks/fixtures/bed-contact-v1.txt) | Rust, WASM and C. Sphere radius 0.125 m, initial Y 2.125 m, X speed 2 m/s, gravity 10 m/s². Rows give Hz and bed mm then exact X, Y and vertical speed in SI. Missing outputs mean rejection with no commit. |
| REGION-5 | [Slope v1](../../benchmarks/fixtures/slope-v1.txt) | Rust slope::balance, WASM slopeBalance and C physz_v1_slope_balance. Ten inputs in [header order](../../packages/native/include/physz.h), followed by three stresses within 1e-9 Pa and factor within 1e-12. No outputs means rejection. Synthetic controls only. |
| REGION-2 | [Solar tick v1](../../benchmarks/fixtures/solar-tick-v1.txt) | Rust solar::tick, WASM solarTick and C physz_v1_solar_tick. Inputs are Hz, automatic flag, east, up, diffuse W/m² and east column height m. Six expected joule values in header order or rejection. Tolerance 1e-9 J. |
| REGION-3 | [Canopy shares v1](../../benchmarks/fixtures/canopy-shares-v1.txt) | Three ID, capacity and drag triples, four stand totals, then one ID and four exact integer shares per tree. Retained water in mg and signed XYZ impulse in µN·s. Includes the minimum signed 64-bit impulse. |
| REGION-3 | [Stem v1](../../benchmarks/fixtures/stem-v1.txt) | Rust, WASM and C. Height 2 m, diameter 0.1 m, modulus 1 GPa, strength 1 MPa. A 1 Hz undamped mode initially at rest advances at 4 Hz. Each row gives XYZ impulse in µN·s, five stem outputs and four sway outputs in header order. At each quarter period the next displacement is target + velocity / ω, next velocity is ω × (target − displacement). |
| REGION-3 | [Canopy exchange v1](../../benchmarks/fixtures/canopy-exchange-v1.txt) | Two 150 mg rainfall steps at 1 Hz. First eight words follow the native canopy output layout, then cumulative ground and vapor mg and residual air X momentum in µN·s. Exact integer comparisons across Rust, WASM and C. |
| REGION-4 | [Confluence v1](../../benchmarks/fixtures/confluence-v1.txt) | Three 18-word routes then outlet inventories in mg for IDs 4, 8, 12 and 13 over four ticks. Rust, World WASM and native ledger proposal plus commit. |
| REGION-4 | [Manning v1](../../benchmarks/fixtures/manning-v1.txt) | Rust PackedLedger::manning, WASM and native physz_v1_ledger_manning. Rows give mass mg, drop mm, SI roughness, Hz and expected export mg (−1 means rejection). Length 100 m, width 4 m. Engine adapters remain unverified. |
| SCALE-4 | [Closed channel](../../packages/core/src/channel.rs) | Standing mode refinement, still water and asymmetric horizontal loads. Rust only. |
| SCALE-3 | [Resident projection](../../packages/core/src/spatial/exchange/normal.rs) | Compare per-generation impulse bits for all 27 worker assignments. Check disconnected local and remote contacts plus an isolated body. Rust coordinator only. |
| SCALE-3 | [Rust contact exchange](../../packages/core/src/spatial/exchange.rs) | Two threads send prescribed impulses. A three-page directory feeds concurrent scans and a single frame commit. Check ownership, retry, opposing totals and overflow. Host solver and binding integration remain open. |
| SCALE-3 | [Native motion handoff](../../benchmarks/native.c) and [Rust boundary](../../packages/thermal/src/lib.rs) | Two receivers contend for one token. The winner advances 16 steps before returning the buffer. [Browser workers](../../benchmarks/browser-motion.ts) separately check committed flight and thermal rows through tick 18. |
| SCALE-1 | [World step v2](../../benchmarks/results/world-v2-step-v2-d71bfac.json) | Separate 4,096-body flight and thermal runs. All final rows checked. No collisions, rendering or mixed workload. |
| WORLD-4, ENTITY-4 | [Persistent motion](../../packages/core/src/flight.rs) using [flight inputs](../../benchmarks/fixtures/flight-v1.txt) in Rust, WASM and C. | Each instance stages moving bodies separately and swaps buffers after a successful tick. Commands reload the ordered rows. Reset and disposal release both buffers. World v2 shares unchanged immutable branches. [Step measurements](../../benchmarks/results/world-v2-step-v1-35b7842.json) compare f03e9a7 and 35b7842 on gumpbox-dev, virtual Apple M3 Max, Node 26.14.0. Run `node benchmarks/world-profile.ts flight 4096` and repeat with `thermal`. One run per case with 3 warmups and 30 measured ticks limits conclusions to these workloads. |
| APP-4, ENTITY-4 | [Shared publication](../../packages/thermal/src/lib.rs) with [thermal pairs](../../benchmarks/fixtures/thermal-entity-v1.txt) across Rust, WASM and C. | Motion and linked temperatures stay in Rust between edits. The existing isolated-pair equation is unchanged. Rebuild on edits, including disconnecting the final link. Check rollback on an unrepresentable second exchange after a valid motion step. Separate domains still have no heat-to-motion feedback. |
| ENTITY-4 | [Registry transactions](../../benchmarks/fixtures/registry-v1.txt) in Rust, WASM and C. | Compare the serial, ordered source rows and generations exactly. An empty expected suffix means rejection. Entity revision 4 records target generations and rejects earlier recordings. Rust validates the registry at edit boundaries. The SDK owns source records, unlinked temperatures, handle provenance, command delivery and publication. |
| F65–F70 | [Single-body input](../../benchmarks/fixtures/single-body.json) | The [v2 checks](../../benchmarks/world.ts) cover the supported profile subset, transactions and replay. |
| F71 | [Interval balance](../../benchmarks/fixtures/storage-v1.txt) | Ten rows through Rust, WASM and C. Gauge selection, interval coverage, elevation and residual reporting remain SDK-only. |
| F72–F73 | [Observation cases](../../benchmarks/fixtures/observation-v1.txt) | Rust, WASM and C classify elevations and endpoint pairs. Hosts match datums and supply adjacent commits. Subscription delivery and intervention recording are tested in the SDK. |
| F71–F73 | [Passive observation checks](../../benchmarks/environment.ts) | One constant-area basin, six intervals, two elevation thresholds, no spatial routing. |
