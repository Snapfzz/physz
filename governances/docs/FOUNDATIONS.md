# PhysZ · Foundations implementation checklist

**Active · 0.0.1 · baseline 649762c.** The first end-to-end result is a host that can create two worlds, supply different contact providers, advance the same clock, inspect committed temperatures and replay either run without a renderer.

[Feature plan](PLAN.md#engineering-acceptance-gates) · [Requirements](SRS.md) · [Architecture](ARCHITECTURE.md) · [Validation runbook](../runbooks/RB-001-check.md)

Next, connect F07 wire validation to F08 construction. The F09 clock can already drive typed inputs. Close construction before accepting execution. Keep new scenes, additional engines and release work behind F15.

## 1. Construct a world

### F07 · DATA-1–3 · SDK and Rust input boundary

Owner: Codex. Commit 50deb91 checks matching link rejection categories and field suffixes in SDK and Rust tests. They still use separate inputs.

- [x] Validate typed thermal inputs and decode a single thermal module in the SDK. See [Rust cases](../../packages/thermal/tests/preset.rs) and [SDK cases](../../benchmarks/preset.test.ts) at ec8e844.
- [ ] Give the SDK and Rust the same valid preset and malformed variants. Assert the normalized units, schema version, Hz, axis, world-local IDs and module configuration.
- [ ] Reject unknown schemas, unsupported capabilities, duplicate IDs, missing fields, invalid links, shared endpoints and invalid quantities. Assert stable error category and field path. Count constructor calls and require zero on failure.
- [ ] Decode serialized input directly in Rust even when the SDK is bypassed. Register supported module schemas and test a multi-module preset with an invalid second module.

### F08 · MOD-1–3 · Rust core

- [x] Resolve providers before initialization. Reject missing, duplicate and cyclic bindings. See [resolver tests](../../packages/core/src/modules.rs) at ec8e844.
- [x] Substitute providers between simultaneous worlds and roll back failed startup in reverse order. See [public API tests](../../packages/core/tests/world.rs) at 649762c.
- [ ] Connect validated presets to the registry. Run two thermal worlds with identical IDs and distinct contact providers. Changing one must leave the other unchanged. Verify normal drop order as well as rollback.

## 2. Execute a tick

### F09 · CLK-1–3 · Rust core after F01 and F08

Owner: Codex. Commit 50deb91 adds a [value-based clock](../../packages/core/src/clock.rs). [Clock tests](../../packages/core/tests/clock.rs) and [thermal schedules](../../packages/thermal/tests/schedules.rs) passed on gumpbox-dev with Rust 1.99.1 and Bun 1.4.5. All 12 trace/schedule combinations met the fixture below. The test harness supplies contact changes directly. Production world dispatch and per-tick commit remain open.

- [x] Write clock tests first. Start at tick 0, execute tick 1 after one interval, preserve fractional time across two half intervals and leave zero elapsed time unchanged.
- [x] Implement fixed stepping and elapsed-time accumulation per world. Reject mixed modes, invalid rates, negative and nonfinite durations without advancing either world.
- [x] Exercise catch-up limits, report skipped time and resume without pause debt. Run five seconds at 30, 60 and 120 FPS with no dropped time and require 300 ticks at 60 Hz.

### F10 · CMD-1–2 · Rust core after F09

- [ ] Apply commands before their target tick. Submit two valid writes to one property and then an invalid write. Preserve the second valid value.
- [ ] Reject late input, bad targets, reentrant steps and same-tick writes from handlers. Accept future commands. Require a new world for axis, frequency or solver changes.

### F11 · HEAT-1–3 · Thermal module after F10

- [ ] Bind contact through F08. Read one common start state and stage a single write per output. Verify equal temperatures, zero conductance, unequal capacities and zero initial energy.
- [ ] Run all three traces below with direct ticks and each render schedule. Record contact changes as replay inputs. Check the last connected tick, first separated tick, restart and final temperatures.

### F12 · STATE-1–2 · Rust core after F11

- [ ] Validate staged results before committing. Publish immutable snapshots and ordered events with tick, kind and IDs. Mutating a consumer copy must leave the next step unchanged.
- [ ] Inject a nonfinite result at tick 120. Keep tick 119 visible, emit no success event and suspend stepping. Report tick, module and affected body. Distinguish warnings from failures and require host resynchronization before retry.

## Shared acceptance fixture

Use two 100 J/K bodies at 350 K and 250 K, conductance 10 W/K and 60 Hz. For each trace compute the independent expected temperatures as 300 ± 50 exp(−n/300) K, where n counts conducting ticks. At tick 300 require absolute error ≤ 0.01 K per body and relative energy drift ≤ 1e-5.

| Trace | Commands applied before computation | Conducting ticks at 300 |
|---|---|---:|
| Control | Always connected | 300 |
| Separation | Disconnect at 120, hold tick 119 temperatures through 300 | 119 |
| Reconnection | Disconnect at 120, reconnect at 180 from the held state | 240 |

The reconnect tick is a test input. Keep the [independent reference](../../benchmarks/thermal.mjs) separate from production calculations. Compare each schedule to the analytical result and to direct stepping.

## 3. Replay and expose the SDK

### F13 · STATE-3, DATA-4 · Runtime after F12

- [ ] Record versions, configuration, units, frequency, initial state, seed if used, contacts and ordered commands. Reset to tick zero with empty queues and replay the same trace. Compare snapshots and events.
- [ ] Dispose twice, reject further steps and verify that cancelled initialization releases resources without callbacks.

### F14 · WEB-1–3, PORT-1–2 · SDK after F06 and F13

- [ ] Build an offline TypeScript consumer from packaged ESM, declarations and matching WASM without Rust. Create, command, advance, read, observe, reset and dispose through public APIs.
- [ ] Retry a missing or mismatched artifact without duplicating loops. Cancel on unload. Grow WASM memory and verify refreshed batched views and callback cleanup.
- [ ] Run the shared fixture through native Rust, browser WASM and the JS reference. Report expected and observed values, units, tick, tolerance and verdict per target. Missing traces must yield incomplete.

## 4. Drive the Playground

### F15 · HOST-1, PERF-1–3 · Three.js after F14

- [ ] Render SDK snapshots with a single host clock. Compare against headless replay. Change interpolation without changing solver results. Test axis round trips, rotated parents, displaced pivots and 90° yaw.
- [ ] Verify Fire and Water controls at 375 and 1280 px per the runbook. Check pause, reset, scene switching and teardown. Keep procedural visuals separate from measured thermal quantities.
- [ ] Record startup, solver, rendering, memory and compressed size separately under [benchmarks](../../benchmarks/README.md). Review absent baselines or gzip growth above 15%. Reserve mobile performance claims for hardware measurements.

## Completion record

For each open feature, add its owner and design change when work starts. Attach the accepted commit, test path, workload, environment, result and evidence link before checking it off. Reopen failed checks. F01–F06 remain regression coverage.

Run the [validation runbook](../runbooks/RB-001-check.md) in the isolated environment. Include the missing-browser negative case for replay changes and restore a passing report. Existing pair parity and the marketing demo alone cannot establish F14 or F15. Keep estimates open under the [evidence policy](../ESTIMATES.md).
