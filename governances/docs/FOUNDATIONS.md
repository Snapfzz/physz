# PhysZ · Foundations implementation checklist

**Thermal prototype implemented · 0.0.1 · baseline 649762c.** The first end-to-end result is a host that can create two worlds, supply different contact providers, advance the same clock, inspect committed temperatures and replay either run without a renderer.

[Feature plan](PLAN.md#engineering-acceptance-gates) · [Requirements](SRS.md) · [Architecture](ARCHITECTURE.md) · [Validation runbook](../runbooks/RB-001-check.md)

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
| F07–F08 | [Shared fixture](../../benchmarks/fixtures/world.json), [wire rejections](../../benchmarks/fixtures/rejections.json), [SDK checks](../../benchmarks/preset.test.ts) and [provider lifecycle](../../packages/core/tests/world.rs). Rust validation precedes the provider factory. |
| F09–F12 | [World tests](../../packages/replay/tests/world.rs) exercise two independent providers, 12 trace/schedule combinations, rollback and ordered writes. A failed frame retains the last committed tick. Recovery requires resetting and replaying host inputs. Numeric tolerance failures are evaluated separately by the parity runner. |
| F13–F14 | [Lifecycle checks](../../benchmarks/sdk.ts) cover cancellation, retry, memory growth, replay and event delivery. A clean ESM consumer compiled from declarations and ran offline. [Parity](../../benchmarks/parity.ts) passed 7,200 scalar comparisons after an intentional missing-browser run returned incomplete. |
| F15 | [Three.js consumer](../../packages/playground/elements.ts), [pose conversion](../../packages/playground/pose.ts) and [measurements](../../benchmarks/README.md#foundation-sdk-measurements). Chromium checked both offline pages at 375 and 1280 px, including pause, boiling, dry state, reset and per-scene state. Pose interpolation is tested independently of the full-screen shader. |

Keep release estimates open under the [evidence policy](../ESTIMATES.md). Repeat the [runbook](../runbooks/RB-001-check.md) on changes and reopen failed checks.
