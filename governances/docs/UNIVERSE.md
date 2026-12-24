# The first whole universe

Plan for [ADR-011](../adrs/ADR-011-whole-before-rich.md). Written 2026-12-24 against 8eeda2d. Status: proposed, nothing below is built.

## What the code has today

Three things are called a world. None passes the test of ADR-010.

| | Description | What lives in it | Runs without JavaScript |
|---|---|---|---|
| [Thermal world v1](../../packages/replay/src/world.rs) | JSON read in Rust | Pairs of warm bodies | Yes. `physz_v1_create`, `step`, `read`, `destroy` |
| [World v2](../../packages/sdk/world.ts) | JSON read in TypeScript | Spheres, heat, water parcels, trees, sun | No |
| [Application](../../packages/sdk/application.ts) | None. Its laws are closures of the page | Everything in the Valley | No |

- **The oldest one has the right shape.** A host hands over a text, receives a handle and never learns the order of the laws. We grow this seam.
- **The C interface has 160 functions.** An engine that wants the Valley must call the kernels itself, in the right order, and pass each result on. That order is part of the universe and only exists in a page.
- **Reusable as it is:** clock, command timeline, tick transaction, dependency order, JSON reader and handles.
- **Not reusable inside a universe:** `plume.rs`, `hearth`, `blaze` and `jet.rs` as causes. They become judges.
- **`Water` in [thermal](../../packages/thermal/src/lib.rs)** loses heat at a fixed 5 W/K to an air temperature that the host supplies. In a universe the air around the kettle decides that.

## What we measured first

A throwaway probe: air that moves, rises when warm and stays incompressible, carrying heat and vapour, with 2,000 to 5,000 drops exchanging momentum, heat and water with their cell. Release build, one thread, Node in the `solo-engineer-dev` VM on an M3 Max. It measures cost. Its physics was not checked.

| Box | Cell | Cells | Time per tick, median of 60 |
|---|---|---|---|
| 1.0 × 1.6 × 1.0 m | 4 cm | 25,000 | 2.5 to 5.7 ms |
| 1.0 × 1.6 × 1.0 m | 2.5 cm | 102,400 | 10 to 23 ms |
| 1.6 × 2.4 × 1.6 m | 5 cm | 49,152 | 8 to 11 ms |
| 1.6 × 2.4 × 1.6 m | 2.5 cm | 393,216 | 46 to 61 ms |

Ranges cover repeated runs. Other load on the machine moved the same run by a factor of two. A tick at 60 Hz lasts 16.7 ms.

- **A kettle-sized box fits in a browser at 4 cm.** At 2.5 cm it fits at best with the air at 30 Hz. A garden does not fit on one CPU thread.
- **4 cm is coarse for a kettle fire.** The characteristic diameter of an 8 kW fire is about 0.14 m, so 3.5 cells. FDS users quote at least 4. Kevin McGrattan, who worked on the study behind that number, [writes](https://groups.google.com/g/fds-smv/c/e66yfvAn6CU) that it is no rule and came without a grid study. We have to test refinement ourselves.
- **The same history is possible, bit for bit.** With only + − × ÷ in its laws, the probe ended 600 ticks with identical bits natively and in WASM, with and without SIMD. With one `exp` in the drop law it did not. `exp` differed in 19,425 and `powf` in 23,645 of 200,000 inputs. Moving air amplifies the last bit, so a tolerance will not save us. Laws inside a universe use + − × ÷ √ and functions that we own. Tested on arm64 with V8 only.

## The universe: `kettle`

A kettle over a small wood fire in a box of air. A person can pour water, move the kettle and add wood.

It is the smallest thing we found in which fire, water and air all have to be there. It is also the case that showed the gap: water that falls through a flame.

| Part of ADR-010 | In `kettle` |
|---|---|
| Matter | Air with heat, water vapour, oxygen and wood gas in every cell. Wood. A metal kettle. Liquid water, in the kettle and as drops |
| Laws | Warm air rises. Wood gives off gas when hot. Gas burns where it finds oxygen and heat. Water takes heat, boils and leaves as vapour. Drops fall, drag air along and cool it |
| Space and time | 1.0 × 1.6 × 1.0 m, floor closed, open elsewhere. 4 cm cells, 60 ticks per second. Both are part of the description |
| Beginning | Everything at 20 °C, one patch of wood lit |
| Identity | `kettle@0.1` and up. `kettle@1` when it is whole |

**The one rule that makes it a universe:** a law reads and changes only the cell it is in, and every exchange is booked on both sides. No law names another phenomenon. Radiation is the exception, because it acts at a distance. It needs its own booked path.

**What the host sees:** open a description, act on it, let a tick pass, read a named quantity with its unit, save and close. The universe can list what it holds, which laws it follows and what it does not model. These are new functions beside the old ones.

**Where it lives:** the air and its exchanges in `packages/core`, the description and the handle in `packages/replay`, which already links to WASM and C. No new dependency.

## Steps

Every step leaves a universe that runs from its file in Rust, the browser and C with the same bits, can be saved and continued, and accounts for its heat and water. That is the entry ticket of each step, not a last step.

| Step | Universe | What is new in it | What proves it |
|---|---|---|---|
| F110 | `kettle@0.1` | Air over a hot plate | The description alone runs in a C program and a browser. Heat in equals heat held plus heat gone. Centreline speed and temperature against McCaffrey (1979) at three cell sizes |
| F111 | `kettle@0.2` | A kettle with water | The water warms only because hot air passes. Slide the kettle aside and it stops, with no rule for that. Steam is water missing from the kettle |
| F112 | `kettle@0.3` | Water you can pour | Drops cool the column, push it down and turn to vapour where it is hot. Without the plate they land cold. No line of code names water and plume together |
| F113 | `kettle@0.4` | Fire that needs wood, heat and air | A flame height nobody typed in, against measured flames. A lid puts it out. Water puts it out, against Rasbash and Noaki |
| F114 | `kettle@1` | Nothing. It is handed over | Someone who has never seen our pages runs, changes and reads it from the file and its own description. Unity or Godot opens the same file |
| F115 | `kettle@1` | A picture of it | A page that only reads cells and drops. The owner judges whether water and fire meet |

F113 is the hard one. Burning at this cell size may come out too weak, too tall or unsteady. F110 to F112 stand without it.

Fire enters at F113 on purpose. A hot plate shows whether air, heat and water meet before we argue about combustion.

Before F110 and again before F113, [RB-003](../runbooks/RB-003-scientific-review.md) asks for a review of methods and for limits fixed before tuning. The limits for the comparisons above are set there, not here.

## When to stop and think again

- **After F110:** if the air alone takes more than 8 ms per tick at 4 cm in the owner's browser, the GPU question of ADR-011 has to be decided before going on.
- **After F110:** if the plume at 4 cm does not come closer to the measurements at 2.5 cm, the method is wrong, not the cell size.
- **After F112:** if pouring water needs a rule that names the plume, the shared state is missing something.
- **After F113:** if the flame only holds with a hidden source of heat, we say so and `kettle@1` keeps the hot plate.

## Left out

Sound, cloth in the box, wind from outside, soot, ash, splashing inside the kettle, a second universe, an editor and a store of universes. A general description language too: the file describes this kind of universe until a second one shows what they share.

No duration is given. [Our estimate policy](../ESTIMATES.md) wants three comparable finished features, and nothing here is comparable.
