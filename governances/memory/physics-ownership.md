# When a working SDK demo hides a missing physics core

Read before estimating progress on shared PhysZ capabilities or reviewing a binding.

A passing browser demo, replay and large parity count led us to overstate framework progress. The parity workload exercised different code from the new TypeScript solvers. The revealing question was whether an engine without JavaScript could run the same operation.

For each claim, trace one input from the public call to the exact Rust symbol and back to a measured observable. Check which fixtures actually invoke that symbol. A passing test on an unrelated thermal pair says nothing about cloth. Record the missing boundary explicitly when the trace stops.

[Ownership decision](../adrs/ADR-005-rust-ownership.md) · [Evidence register](../docs/FOUNDATIONS.md#cross-domain-evidence)

## 2026-12-21 · Check who advances the world

Commits b0d2739 through 4af5516 improved thermal evidence while the Three.js
host still advanced the lake, pot, bag and shot separately from the cloth
application. We treated more evidence about one domain as progress on shared
runtime ownership. Keep those measurements, then trace each system from its
input through APP-4 to the frame displayed by LAB-7.

Before claiming a unified world, inject a downstream failure. Check that no
earlier result, event or scene update escapes the failed tick. Verify replay
at different render rates and trace the same operation through Rust, WASM
and native hosts. A single SDK step alone proves neither native parity nor
physical coupling between independent systems.

## 2026-12-21 · Check the boundary after a rejected stage

A failed thermal pair blocked commit but left motion staged. The native wrapper
already discarded failed stages, masking the Rust and WASM checkpoint failure.
WorldState now discards the candidate at the shared boundary. After injection,
check that the previous tick can be exported or split immediately. Starting a
new motion step first would clear the fault and hide this regression.

## 2026-12-21 · Check tick timing as well as frame contents

The viewer produced 11 ticks in 200 ms at 60 Hz. Repeated subtraction of
floating-point seconds left the last tick just below the threshold. Quantize
absolute timestamps, carry the signed remainder and account for endpoint
rounding. Compare tick counts at each callback, including callbacks without
a simulation step. Replay alone cannot detect a late tick.

A matching committed frame cannot prove that pending inputs survived recovery.
Compare the next frame and recording with uninterrupted execution, including
a tick with required wind feedback. Check that reset releases the same tick.

World v2 submits inline edits through an application queue. A failed step
can preserve the frame while the queue retains the rejected input. Compare
the exported log too, then restore it and advance with corrected input.

When a viewer control affects future inputs, include its remaining duration
in committed state. A restored active gust must match the reference through
the first tick after expiry, even when the base wind equals the gust at save time.

For bag recovery, probe the struck face at negative local x and negative
strike height. The opposite face always returns zero. Require a positive
control before accepting equality between two deformation histories.

## Timing publication after correctness checks

At 4d12de9 the paired SDK benchmark could overwrite two timing reports
before checking the SDK workload. A failed command could therefore leave
mixed revisions. Defer publication until the last requested correctness
check. Run the [failure injection](../../benchmarks/timing.test.ts) and
check the process exit before consuming any previous report. A successful
timing run still leaves the physical property checks separate.

## Preset IDs across the wire

At 4137db7 TypeScript accepted an all-U+0085 link ID and Rust started
a provider for an all-U+FEFF ID. The two standard trim functions use
different character sets. Check both decoders with the same rejection
fixtures, then verify valid IDs survive lookup and recording unchanged.

## Thermal event delivery after commit

At c22ca8b the Rust event queue was already drained when a throwing SDK
listener stopped the dispatch loop. Later callbacks lost those events and
a solver error from the same elapsed call could be hidden. Check the
second subscriber, committed tick, recording and reported errors together
in [sdk.ts](../../benchmarks/sdk.ts). A callback exception alone does not
mean the step is safe to retry.

## Capture accepted inputs once

At 948b33e the thermal SDK read a live getter again after Rust accepted
the command. A disconnected pair stayed at 350 and 250 K while replay
advanced it as connected. Record the validated primitive values after
successful enqueue. Exercise changing getters and compare the first
replayed tick in both SDK builds.

## 2026-12-22 · Fail after the solver has already advanced

The first contact and heat check failed inside the thermal solver, so its
private handle never moved. That result said nothing about a later provider
failing. In that case the published frame stays at tick 2 and the private
handle reaches tick 3. Inject the fault downstream of the solver, read the
private tick, then rebuild from the recording. Compare the frames after
recovery as well as the frame before the fault.

Injecting `commit() => false` through the pipeline prototype reaches every
application, including World v2. The first run exposed bag displacement
from an uncommitted tick. Check live queries on a stopped world as well as
its frame.

## 2026-12-22 · Run browser comparisons under Node

`bun benchmarks/valley.ts` failed at tick 1 while `node` matched all 36
frames. Bun uses JavaScriptCore and Chromium uses V8. Both the old and new
revisions failed alike, so the change under review was not the cause. Run
the previous revision before blaming a diff. Give that checkout its own
cargo target, because a shared one served a stale WASM module.

## 2026-12-22 · The glue around a Rust kernel stayed in TypeScript

The owner had to repeat that all physics belongs in Rust. ADR-005 was
accepted on 2026-12-20. A day later 3345f1b and 9c04c03 added soil and
hillside models whose kernels were Rust while the SDK still computed rain
volume, lake stage, saturation, film and totals. Cloth moved in 13 pieces
before the solver followed. Three causes repeated: the rule was prose with no
check, the ADR called SDK code "migration work" without a limit, and tests
entered through the SDK, so they passed either way.

`benchmarks/ownership.ts` now fails lint, and 304 rows recorded from the old
SDK replay in Rust, WASM and C. Ask whether a C program can get the number
without copying a formula. Procedure:
[physz-rust-ownership](../../.claude/skills/physz-rust-ownership/SKILL.md).
