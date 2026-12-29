---
name: physz-rust-ownership
description: Keep every physical calculation of PhysZ in Rust. Use before adding or editing a solver, material constant, unit conversion, running total, threshold or verdict in packages/sdk, packages/playground, packages/unity, packages/godot or packages/unreal, when porting host code to packages/core, when benchmarks/ownership.ts reports "Physics outside Rust", or when reviewing such a change.
---

# Physics belongs in Rust, including the glue

ADR-005 decides this. The rule kept breaking because each slip looked too small
to count: the kernel was in Rust, and the lines around it were not.

## What counts as physics

Everything that decides a physical number or a verdict about one:

- the law and its solver
- glue around a solver: mm to m³, lake stage from volume and area, saturation,
  film sums, cumulative totals, tick remainder
- constants and profiles: gravity, density, fusion heat, sand, leather, shot
- launch direction from an angle, sphere centre from its imprint
- the coupling between models: which water reaches the lake surface, which wind
  the waves and the cloth both read, when a gust ends, the wave spectrum a scene
  starts from
- validity ranges, thresholds, quantiles, interval coverage, evidence verdicts

A host may pack inputs, choose a scenario, hold handles, select evidence by
name, format text and draw. A law that only draws belongs in Rust too (owner, 2026-12-29):
light in mist or water, waves, arcs, flutter. A shader may take `exp(-rate * path)` for
a pixel, but the rate comes from Rust. Noise, textures and shapes are drawing.

## Steps

1. Search `packages/core/src` and `packages/thermal/src` for the owner. Extend
   it. If there is none, create one there first and list it in
   `governances/docs/MODELS.md`.
2. When porting, record a fixture from the **old** host code before deleting
   it: `kernel inputs = outputs`, one row per call, nothing after `=` for a
   rejected row. Include boundaries, NaN where allowed, and invalid input.
   See `benchmarks/fixtures/storage-world-v1.txt`.
3. Write the Rust function over a packed row, output included totals and
   derived values, so no caller has to finish the calculation.
4. Replay the fixture in a Rust unit test, then expose the same function:
   - WASM: `packages/supports`, `packages/replay` or `packages/bag`, then
     `packages/sdk/shared.ts`. Row in `benchmarks/kernels.ts`.
   - C: `packages/native/src/lib.rs` and `include/physz.h`. Row in
     `check_rows` of `benchmarks/native.c`.
   - Engines that need it: `packages/unity`, `packages/godot`,
     `packages/unreal`. They call C and convert axes, nothing else.
5. Delete the host calculation. Keep no fallback.
6. Run the targeted checks in RB-001 and `node benchmarks/ownership.ts`.

An identical port needs no new scientific review. A changed result does
(ADR-006), and it never goes into a commit called a port.

## The gate

`benchmarks/ownership.ts` runs in `bun run lint`. It flags arithmetic on names
with a unit suffix, transcendental `Math` in the SDK and in pages that compose a
world, known constants, `3600`, arithmetic on `previous`, and math calls in
engine adapters. A page may only combine lengths and format labels. In shader
strings it finds free fall, `age*age`, gravity and radiation from a temperature.
`lawsInPage` finds decay, arcs, beats in time and roots by their shape. A page
gets such numbers by name from `packages/core/src/laws.rs`. Thresholds in `smoothstep` still pass,
so name quantities with units and read the diff yourself, shaders first.

`// host input: <reason>` directly above a line admits that one line. Use it
only for an authored input or a declaration check. If the line computes a
result, move it. Do not rename a variable to get past the gate.

## Slips so far

| Commit | What looked fine | What stayed in the host |
|---|---|---|
| 3345f1b `soilPatch` | soil kernel in Rust | rain volume, saturation, three totals |
| 9c04c03 `hillside` | "through a Rust grid" | lake stage, direct rain, film sum, sediment totals |
| cloth, 13 commits | one operation moved at a time | constraint order, wet mass, fabric table |
| `wetGround` in valley.ts | drawing code, no unit in any name | film depth and saturation per cell, missed by the gate |
| `world.ts` and `hillside` | every kernel in Rust, gate green | rain rate to depth, gust timer, wave spectrum, rain on the lake, drop fall speed in GLSL |
| rain on the camp | new `hearth` kernel in Rust, gate green | heat into the pot, bed area, ember heat, cloth wetness, pot depth, wet thresholds, and the splash arcs, ring and slant in GLSL |
| forest page | reads fields only, gate green | light through mist, ring waves, thrown arcs, slant of drops, water colour, flutter |
| Godot scene draft | adapter call for the flight | cos and sin of the launch, ball height |

A new kernel is where this starts. Its first caller needs one more number and
computes it. Before writing the caller, list every number the page will show or
draw and make each one an output or an input of a kernel.

Tests passed each time because they called the SDK. Passing SDK tests says
nothing about who computed the number.

## Before saying it is done

- [ ] Could a C program get this number without copying a formula?
- [ ] Could a C program run the whole scene by passing one output to the next
      input? If it must know an order, a rate or a rule, that is still glue.
- [ ] Same fixture passes in Rust, WASM and C.
- [ ] A new kernel in `environment-v1.txt` is also listed, and counted, in
      `benchmarks/{kernels.ts,native.c,unreal.sh,PhysZPlayerCheck.h}`,
      `benchmarks/unity/PlayerCheck.cs` and `benchmarks/godot/check.gd`.
- [ ] Gate passes and every new `host input` line is justified.
- [ ] The report names engine players that were not run.
