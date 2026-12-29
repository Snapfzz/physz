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

## 2026-12-22 · Every kernel was in Rust and the environment was not

The owner asked whether environment logic was slipping into the adapters. It
was. The gate was green because no line computed a named quantity, yet
`packages/playground/world.ts` converted the rain rate, timed the gust and
built the wave spectrum. `packages/sdk/environment.ts` decided which rain
lands on the lake. `valley.ts` let rain fall at an invented 8.4 m/s inside a
shader. Unity, Godot and Unreal had the kernels and no way to join them
without copying that TypeScript.

We had checked kernels one at a time. The missing check is the scene: can a C
program run it by passing outputs to inputs? `forcing`, `landscape` and
`breeze` in [environment.rs](../../packages/core/src/environment.rs) and
[waves.rs](../../packages/core/src/waves.rs) now answer that. 131 rows recorded
from the old TypeScript replay in Rust, WASM and C. The gate also rejects
`3600`, arithmetic on `previous`, and applies the SDK rules to pages that
compose a world. It still cannot read shaders, so read those by eye.

The owner then saw the silk, the fire and the water blown in different
directions. Wind crossed the boundary as a bare speed, so each reader chose its
own axis: silk z, waves, smoke and rain x, grass the random turn of its clump.
The silk also followed a scripted sine and an invisible sphere left from the
cloth demo. A quantity with a direction crosses the boundary as a vector, and a
motion no input explains is a defect. `waves_follow_the_heading` and the silk
check in [valley-rain.ts](../../benchmarks/valley-rain.ts) guard this. Flames,
smoke, rain and grass turn in shaders, so look at a calm and a windy frame.
The first version of this fix broke the grass on the cloth and shot pages, which
still passed a number through an untyped uniform. Only the valley's own check had
run. Type shared uniforms and run the check of every page that imports the module.

Flame, smoke and steam moved with F105: [plume.rs](../../packages/core/src/plume.rs).
The first drawing of it fired a flame across the camp in wind, because gas on the
bed has no speed and the shader divided by it. Numbers were right and every check
passed. Look at a calm, a windy and a wet frame after each change to a shader.

## 2026-12-22 · A new kernel brought new glue with it

The owner asked again whether physics was being written outside Rust. It was.
Rain on the campfire had its kernel, `hearth`, and the page still computed the
heat into the pot, the area of the bed, the heat of the embers and the wetness of
the cloth. `pot.ts` turned kilograms into a depth. `rain.ts` was new and held
free fall, a ring growing with the root of time and the slant of the drops in
GLSL. The gate was green, because pages passed when only one operand had a unit
and shaders were not read at all.

Cause: the kernel was designed from its law, not from what the scene needs. The
missing numbers appeared while writing the page. Now `hearth` takes and returns
what the pot, the coals and the steam use, and `patter`, `gloss`, `haze`,
`incandescence` and `pour` own the rest. The gate rejects a quantity scaled in a
page and the laws above in a shader, with each slip as a test case.

Prevention: before writing a page or a shader, list every number it shows or
draws and name the kernel output it comes from. Then read the shader diff.

The Godot yard was a third copy of the same slip: Wien's law in `fire.gdshader`,
the stove and smoke numbers of `campfire@1` typed into `scene.gd`, and a cloudburst
of 65 m/h poured into the soil while the weather said it was dry. The gate had
never read `benchmarks/godot/scene`. It does now. A demo scene for a new engine
starts from the packed rows in `physz.h`, never from another scene's shader.

A silent slip passed all of this: `rainKg: now.rainKgM2` handed a cloth the rain
of one level square metre, in the browser and in Godot, and a benchmark repeated
the assumption as its expected value. `drench` now takes shape, wind and fall
speed. The gate compares the units of both names. An expected value that needs an
"equivalent area" is a missing kernel.

## 2026-12-23 · Engine vectors round the inputs of a kernel

The Unity yard and the Godot yard ran the same schedule and differed by 3e-7 in
cloth strain. Rust was not the cause. `scene.gd` kept the wind and its heading in
a `Vector2`, which holds 32-bit floats, and handed them back to the solver. With
`forcing[1]` and a plain array both yards print the same 15 decimals at tick 3,900.

Prevention: a value that goes from one kernel into the next stays in the packed
array of doubles. Copy it into an engine vector only to draw. RB-001 lists the
comparison of both yards.

Still in a shader: the flame test in `fire.ts` compares the solved gas
temperature with a fixed excess to decide where fire is drawn, and the profile
across a plume is a Gaussian drawn around the solved radius.

## 2026-12-29 · A gate that knows names does not know laws

The owner asked a third time for all physics in PhysZ. `ownership.ts` was green while the forest page
computed light through mist, ring waves, thrown arcs and water colour. It looked for names with units and
for pages that import `application.js`, and the forest does neither. Of nine snippets modelled on real code it
missed eight.

The owner then chose that laws which only draw belong in Rust too. `lawsInPage` now looks for the shape
of a law: decay, an arc, a beat in time, roots, in every page. A page gets its numbers by name from `law` in
`packages/core/src/laws.rs`. Add a name there with a row in `benchmarks/fixtures/laws-v1.txt` instead of a
number in a page. A shader may evaluate `exp(-rate * path)` for a pixel if Rust gave the rate. A drawn shape,
such as a fold or a burnt patch, keeps its numbers under a `host input` note that says so.

Thresholds in `smoothstep` still pass. Read those by eye.

A refactor that only regroups a product changes the last bit. `VEILS * (mist * AIR * cell)` broke the forest
digest where `VEILS * mist * AIR * cell` kept it. Run the digest test after moving a formula.
