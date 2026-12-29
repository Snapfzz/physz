# The first whole universe: a forest

Plan for [ADR-011](../adrs/ADR-011-whole-before-rich.md) and [ADR-012](../adrs/ADR-012-two-builds.md). Written 2026-12-24 against 8eeda2d. The owner approved this plan the same day. F110 and F111 are built. See what [F110](#what-f110-measured) and [F111](#what-f111-measured) measured. The rest is a plan.

## What the code has today

| | Description | What lives in it | Runs without JavaScript |
|---|---|---|---|
| [Thermal world v1](../../packages/replay/src/world.rs) | JSON read in Rust | Pairs of warm bodies | Yes. `physz_v1_create`, `step`, `read`, `destroy` |
| [World v2](../../packages/sdk/world.ts) | JSON read in TypeScript | Spheres, heat, water parcels, trees, sun | No |
| [Application](../../packages/sdk/application.ts) | None. Its laws are closures of the page | Everything in the Valley | No |

- **The oldest one has the right shape.** A host hands over a text, gets a handle and never learns the order of the laws. We grow this seam. The C interface has 160 functions today, and the order in which to call them only exists in a page.
- **Water and ground are half there.** [Soil, runoff and erosion](../../packages/core/src/storage.rs), [sun and terrain shade](../../packages/core/src/solar.rs), [rain on crowns and swaying stems](../../packages/core/src/canopy.rs) exist as separate laws.
- **Life is missing.** Nothing in Rust grows, eats, breeds, dies or rots. No law covers nutrients or carbon.
- **The Valley already draws thousands of trees from scans.** That drawing can read a forest.

## The universe

`forest`, 256 × 256 m, 6.5 hectares, with a river through it.

| Part of ADR-010 | In `forest` |
|---|---|
| Matter | Water, soil, air, dead matter, nutrients, plants and animals |
| Laws | See the four loops below |
| Space | Ground in 1 m cells. Air in 8 m cells up to 128 m. Each tree and each larger animal is an individual with its own place |
| Time | Each law has a fixed pace that belongs to the universe: river and animals 0.1 s, air 1 s, soil and plants 1 min, trees 10 min |
| Beginning | A grown forest on a spring morning. It is authored, not grown |
| Identity | `forest@0.1` and up. `forest@1` when it is whole |

Four loops make it one system. Each has a book that must balance.

- **Water:** rain, crowns, soil, river, roots, leaves, vapour, fog.
- **Energy:** sun, shade, ground, air, evaporation, night.
- **Carbon:** air, leaves, wood, animals, dead matter, soil life, air.
- **Nitrogen:** soil, plants, animals, dead matter, soil life, soil.

**The rule that makes it a universe:** a law reads and changes the place it is in, and books every exchange on both sides. No law names another phenomenon. A deer does not know the river. It finds water where there is water.

**What comes from outside.** A forest of this size does not make its own weather, and its river has a source further up. Sun, regional weather and the dry flow of the river enter at the edge as recorded inputs. Rain also reaches a catchment above the first row, which the description gives as an area, a share that runs off and a lag. Cool shade, damp air, fog and wind between the trees have to arise inside.

**What the host sees:** open a description, act on it, let time pass, read a named quantity with its unit, save, close. The forest can list what it holds, its laws and what it does not model.

**Where it lives:** laws in `packages/core`, the description and the handle in `packages/replay`, which already links to WASM and C. No new dependency.

## The picture

The forest should pass for a photograph from far away, in motion and up close. Until now no picture of ours has. The latest AI review named all eight rendered frames among eight photographs ([seventh comparison](RESEARCH.md#2026-12-23--f102f104--wet-cloth-wear-and-soot-and-the-seventh-comparison)).

| View | What it needs from the universe | What is only drawn |
|---|---|---|
| **Photorealistic**, a wide still | Leaf mass and season per tree, wet and dry ground, depth and murk of the river, fog, sun and shade | Bark, leaves and stones from scans, the land beyond the edge |
| **Cinematic**, a moving shot | Wind at each crown, water speed, animals that go somewhere for a reason, changing weather and light | Camera, lens, exposure |
| **Hyperrealistic**, a close-up | Water on this leaf, damp in this soil, dead leaves that fell here, tracks | Droplets, veins, fur, ripples smaller than a cell |

- One page grows with the forest. Every step ends with frames of all three views, next to a named photograph.
- Drawn detail takes its seed and strength from the universe. Remove the drawing and the history stays the same, bit for bit.
- Close-ups are the largest risk. The water is known per square metre. Everything finer is invention that has to agree with it.
- Animals that hold up in a close-up need models, fur and gaits we do not have. Their source and cost need the owner's approval.

## Steps

Every step leaves a forest that runs from its file in Rust, the browser and C with the same bits, in both builds, can be saved and continued, and balances its books.

| Step | Universe | What is new in it | What proves it |
|---|---|---|---|
| F110 | `forest@0.1` | Ground, soil, rain and the river | Rain soaks in, runs off, reaches the river and leaves. Flow against a measured or analytic case at three cell sizes. A dug pond fills by itself |
| F111 | `forest@0.2` | Sun, air and local climate | It is cooler and damper under the trees than in the clearing, and nobody typed that in. Fog comes from the water that left the ground |
| F116 | `forest@0.3` | Gusts, wood that floats, and a touch for everything in sight. The owner put it before growth on 2026-12-27 | A stone, a stem, a log, the ground and the water each answer a push by the same laws |
| F112 | `forest@0.4` | Grass, shrubs and trees that compete for light, water and nitrogen | Fell a tree and the ground there gets light, dries differently and grows over. Growth against published plots |
| F113 | `forest@0.5` | Soil life, grazers, predators, fish and insects | All four books close. Take the predators out and follow the change through grazers, grass and soil to the river, with no law edited |
| F114 | `forest@1` | Nothing. It is handed over | Someone who has never seen our pages runs, changes and reads it from the file. Unity or Godot opens the same file |
| F115 | `forest@1` | The finished picture | Wide, moving and close views against named photographs, judged by people. The owner decides |

The chain in F113 shows that things are connected. It does not predict a real forest, where the size of this effect is disputed.

Before each step [RB-003](../runbooks/RB-003-scientific-review.md) asks for a review of methods and for limits fixed before tuning. Ecology is new to this project and needs its sources from scratch.

## What F110 measured

`forest@0.1` lives in [packages/replay/src/forest](../../packages/replay/src/forest/mod.rs) and opens from [forest-0.1.json](../../packages/replay/universes/forest-0.1.json). Methods and sources are in the [register](RESEARCH.md#2026-12-24--f110--ground-soil-rain-and-river). Measured on 2026-12-24 on a 4-core cloud machine without a graphics card.

| Asked by the step | Result |
|---|---|
| Same bits in Rust, WASM and C, in both builds | Rust, WASM in Node and C end with [one digest](../../benchmarks/fixtures/forest-v0.1.txt), on Linux x86-64 only. The debug build exists for Rust alone. It keeps books of water, the past, a digest per tick, and time and events per law, as [ADR-012](../adrs/ADR-012-two-builds.md) asks. The digests name the first tick at which two histories part |
| Books balance | 1.0e-9 m³ missing of 2,941 m³ that moved |
| Save and continue | The same bytes |
| Flow against an analytic case at three cell sizes | Within 3% of Manning at 4, 2 and 1 m. A dam break converges at 2, 1 and 0.5 m |
| Depth against measured rivers | Ten rivers that the USGS surveyed in flood, 8 to 131 m wide. With friction from the size of their stones alone the depth is 17% too low to 22% too high, the same at 4, 2 and 1 m cells ([register](RESEARCH.md#measured-rivers)). The forest's own river, its hillside and its soil are still compared with no measurement |
| Rain soaks in, runs off, reaches the river and leaves | Four hours of 25 mm/h lift the outflow from 1.88 to 1.93 m³/s at 1 m cells. 4 m and 2 m cells agree on the peak within 5%. **8 m cells fail**: a river 9 m wide is then one cell and hardly flows |
| A storm swells the river | 100 mm/h lifts it from 1.8 to 6 m³/s within half an hour, most of it from the catchment above. Mean depth in the middle rows goes from 0.38 to 0.59 m and speed from 0.85 to 1.24 m/s |
| Stones are bodies | 887 stones wider than 16 cm have a weight, a place and a pit that holds them. In a flood of 40 m³/s over five minutes 134 of 465 small ones and 41 of 340 middle ones moved more than a metre, and none of 82 boulders. Dig under one and it falls. The storm of 100 mm/h moves almost none, as speeds seen in floods predict |
| Banks and trees | In an hour of 40 m³/s with rain the water and slides move 66 m³ and the lowest cell loses 0.28 m. The flood carries about 1 kg/m³ of soil and turns brown. 2,400 trees stand until their ground is gone or somebody cuts them, then fall in seconds and lie in the river as roughness. Soil adds up to 0.05 m³ of 903,293 |
| A dug pond fills by itself | 0.43 m after digging, 0.94 m an hour later |
| Under 20 ms for one second, in the owner's browser | **Not measured there.** WASM in Node on this machine: 11 to 17 ms dry, 15 ms in a storm of 100 mm/h, and 54 ms with the river raised to 40 m³/s. The last was about 120 ms before the loop of the water was laid out anew. The details of the page now show both numbers that decide: what one second costs and how many pictures it draws |
| Where the time goes | Debug build in Rust, dry: water 57%, banks 22%, trees 11%, stones 10%, ground 1% of 10 ms. In a flood of 40 m³/s with 100 mm/h: water 62%, stones 24%, banks 10% of 37 ms |

**The picture on 2026-12-24.** Frames of the river, the bank and the valley were laid beside [Monbachtal Riverbank](https://polyhaven.com/a/monbachtal_riverbank) from Poly Haven. This is the builder's own reading, not a blind test.

- The water, the bed under it and the light on the bank come close.
- The wide view does not. Its trees are flat cards that repeat from 17 m on, and the ground between them is smooth.
- The photograph has moss with depth, broken rock and litter at every scale. Ours has none of that beyond a few metres.
- Ferns and dead wood are only drawn. Trees within 17 m of the camera grow limbs with scanned twigs in place of their picture. The limbs are placed by a rule, not scanned.

**Since then.** Rain lands as many drops as its rate holds and their rings cross. Water that is dug, or that meets other water, throws drops and foam. Water moves in every frame. A frame costs about a third of what it did in software. After several rounds of corrections the owner accepted the rain and its rings on 2026-12-25. The wide view, moss, broken rock and litter close by are as described above, and the owner's verdict on the whole picture is open.

**The wide view on 2026-12-26.** Trees seen from above were half black along a straight edge, because the picture of a tree that the sun sees shaded the one that the camera sees. That is gone and crowns are lit as round bodies. The 26 nearest trees within 40 m have limbs, so a view from above the wood has them too. Ferns grow in all of the wood, and ground seen from afar has dark gaps. A frame of 960 by 540 pixels in software took 2 to 5% longer along the river and close by, and 15% longer from above. Triangles rose by 15 to 40%. Still open: trees beyond the near ones are pictures of seventeen scans, and from above the river looks like a brown path, not like water.

### Things that push back

The owner asked on 2026-12-24 that what one sees also has weight and answers, and that only what a view needs is drawn. This comes before sun and air.

| Order | What becomes a body or a load | What it meets |
|---|---|---|
| 1 | Stones wider than 16 cm. **Done** | Water, slope, digging, a push, each other |
| 2 | Banks. **Done** | Water that cuts their foot, water in their pores, roots. The soil they lose makes the flood brown |
| 3 | Trees, without growth. **Done**, except that they do not float | Water at the trunk, rain in the crown, the bank that holds them. A tree that loses its ground falls into the river |

- **Draw by view, compute by event.** Copies near the camera are drawn in full and the others from a coarse copy. A frame along the river went from 62 to 11 million triangles. A law never asks where the camera is. Stones and water that are at rest sleep instead.
- **Below a size things are counted by cell.** Pebbles under 16 cm, needles and leaves are drawn from the state of their square metre.

## What F111 measured

`forest@0.2` opens from [forest-0.2.json](../../packages/replay/universes/forest-0.2.json) and adds sun, shade, air in 8 m cells up to 128 m, vapour, mist, and warmth of ground and leaves. Limits, sources and every result are in the [register](RESEARCH.md#2026-12-26--f111--sun-air-and-local-climate).

| Asked by the step | Result |
|---|---|
| Fog from the water that left the ground, and no law for it | Holds. A clear night leaves a layer of about 0.4 g/m³. It clears by half past eight. With no water from ground and leaves there is none |
| Cooler and damper under the trees than in the clearing | **Too weak.** 0.1 to 0.3 °C and up to 1% damper on a clear afternoon in 8 m air. Studies report about 4 °C near the ground, against open land. In 16 m air the clearing is cooler until noon |
| Same bits in Rust, WASM and C | One [digest](../../benchmarks/fixtures/forest-v0.2.txt), on Linux x86-64 only |
| Books of water and warmth | Under 1e-9 of what moved |
| Cost | 20.5 ms for one second in WASM on this machine, 14.5 ms without the climate. The limit of 20 ms holds in the owner's browser, where it is not measured |

How much mist a night leaves depends sharply on the damp of the afternoon: at 72% almost none, at 75% four times that of 73.5%. The description carries a morning that was computed once with the same laws, so nobody waits through a night.

**The picture.** Sun, its colour, shadows, fog and exposure now follow the forest. Mist is drawn from the published grid. Wisps inside a cell are drawn. The sky and its clouds are still one photograph. With mist a frame in software takes about 40% longer. The owner has not seen it yet.

## What F116 measured

`forest@0.3` opens from [forest-0.3.json](../../packages/replay/universes/forest-0.3.json) and adds gusts, stems that sway, splashes, foam and 460 dead logs and branches. Laws, sources, cases and limits are in the [register](RESEARCH.md#2026-12-27--f116--wind-in-the-trees-wood-in-the-water).

| Asked by the step | Result |
|---|---|
| A stone, a stem, a log, the ground and the water answer a push | Holds. The page sends the push and the core answers. Ferns, herbs and shrubs lean away from a hand and spring back. Grass around them leans too. They do not feel stones, wood or water |
| A stem that falls into the river throws water up | Holds, and no water is lost |
| Wood floats, drifts and catches | Holds in the tests and once by eye with a tree of 20 m. Not compared with a measured flood |
| Same bits in Rust, WASM and C | One [digest](../../benchmarks/fixtures/forest-v0.3.txt), on Linux x86-64 only |
| Cost | 39.4 ms for one calm second in WASM on this machine, against 30.6 ms for `forest@0.2` in the same run. A flood of 40 m³/s with a wind of 10 m/s costs 140.3 ms. The machine changes speed from day to day: an earlier build gave 34.7 against 24.1 ms. That is over the 20 ms that we want in the owner's browser, where it is not measured |

**Since then.** On 2026-12-29 rain came to the whole view, not only to the river. Drops have the widths and speeds of measured rain, the wind of the forest tilts them, crowns catch them and drip, and they splash on ground, stones and logs. [Laws and what is set by eye](RESEARCH.md#rain-that-swells-the-river). The same day the page gave up its last laws: light in mist and water, rings, thrown drops and flutter [come from Rust](RESEARCH.md#light-and-small-water-for-the-picture), so an engine can draw the forest without copying a formula.

Rain also moves the leaves of bushes, ferns and flowers near the camera. Each drop that strikes one passes its momentum on, and water that stays weighs the leaf down, more in heavier rain. What it cannot keep drips from its tip onto the next leaf. [Law, sources and limits](RESEARCH.md#2026-12-29--f116--leaves-that-rain-strikes).

**Not built.** Stems do not snap, as the roots of this forest give way first. No stump or hole is left where a tree floated away.

## What we measured

Throwaway probe, one thread, Node in the `solo-engineer-dev` VM on an M3 Max. Laws of a plausible size on real loops. It measures cost, and the ecology in it was not checked. Medians of three runs, in milliseconds.

| One pass | 256 m, 4,000 trees, 1,000 animals | 512 m, 16,000 trees, 4,000 animals |
|---|---|---|
| River, every cell | 0.37 to 0.57 | 1.41 to 1.83 |
| River, only tiles near water | 0.14 to 0.16 | 0.35 to 0.39 |
| The same with full bookkeeping | 1.15 to 1.34 | 4.30 to 4.60 |
| Soil, air near the ground, grass | 1.18 to 1.33 | 5.34 to 6.25 |
| The same with SIMD | 0.65 to 0.69 | 2.57 to 3.14 |
| Trees | 0.12 to 0.18 | 0.62 to 0.82 |
| Animals | 0.03 to 0.04 | 0.21 to 0.25 |

- **A forest at metre scale is cheap in real time.** At the paces above one second of the 256 m forest costs about 2 ms. Air in 8 m cells adds about 3 ms, scaled from another probe with 49,152 cells. A second has 1,000 ms.
- **Fast time has a limit.** At 5 ms per second a day takes 7 minutes of one thread and a year about 44 hours. Seasons cannot pass while someone watches. They have to be computed ahead and saved. Decades cannot be computed this way at all, which is why the beginning is authored.
- **The same history is possible, bit for bit.** Native, WASM, WASM with SIMD and the build with bookkeeping ended with identical bits. This holds only with + − × ÷ √. `exp` differed between macOS and WASM in 19,425 of 200,000 inputs and `powf` in 23,645. Laws of the forest use functions that we own. Tested on arm64 with V8 only.

Real laws will cost more than the probe. By how much is unknown until F110.

## Performance

In order of what they bring. The first three are decided by the design of the universe and are hard to add later.

| | Idea | Evidence |
|---|---|---|
| 1 | **Every law at its own pace.** Soil once a minute, not 60 times a second. Work due at the same time is spread over ticks in a fixed order | Soil costs eight times as much as a river step and is due 600 times less often |
| 2 | **Still places sleep.** Work only where something happens | River 2.5 times faster at 256 m, 4 times at 512 m |
| 3 | **No instruments in production** ([ADR-012](../adrs/ADR-012-two-builds.md)) | River step 8 to 12 times faster than with full bookkeeping |
| 4 | **State stays inside the engine.** One call lets time pass. The page looks at the memory and copies nothing | In the Valley 12.5% of the tick is JavaScript around the kernels, plus 14.9% for records |
| 5 | **Plain rows of 32-bit numbers** | About 1.4 times faster than 64-bit on soil at 256 m, half the memory. Needs a check that slow sums do not drift |
| 6 | **SIMD** | Soil twice as fast. No gain for river, trees and animals |
| 7 | **The forest runs in a worker.** The page only draws, and glides between two states of the forest | Not measured. Should remove stutter, not work |
| 8 | **Drawing: crowns in groups, flat images far away, nothing behind a hill, quality that follows the measured frame time** | Not measured. Probably the largest cost on the owner's screen |
| 9 | **Several threads** with a fixed split, so the bits stay the same | Not measured. The site needs two extra headers. Only if 1 to 8 are not enough |

Three things we will not do:

- **Compute less where nobody looks.** The camera would then change history ([ADR-004](../adrs/ADR-004-observed-phenomena.md)). A law may be coarser by the kind of thing it treats, never by the view.
- **Laws on the GPU** ([ADR-014](../adrs/ADR-014-webgpu-default.md)). Graphics cards round differently, so two machines would live two histories. The GPU draws and adds detail that never flows back.
- **Compiler settings as a cure.** Link-time optimisation and SIMD left the present Valley at about 5 ms per tick in three alternating runs. The loops have to be laid out for it first.

## Time, taken from the commits

Observed: from 2026-12-22 15:19 to 2026-12-24 00:13 nine commits added or changed a physical law. The time since the commit before each was 14, 40, 40, 59, 62, 63, 68, 168 and 343 minutes. The median is 62. The two longest are the fire and the hose of First Due, which came with new scenes. The whole project went from its first commit to 8eeda2d in 3 days and 23 hours.

Applied to this plan: F110 to F113 hold about 14 laws (water and ground 4, climate 3, plants 3, soil life and animals 4). That count is ours.

| If the laws of the forest go like | F110 to F113 |
|---|---|
| The median commit, 62 min | about 14 hours |
| The two longest, 168 to 343 min | about 39 to 80 hours |

We expect the second row to be closer, because these laws depend on each other and come with pictures. F114 and F115 have no comparable finished work, so they get no number. Gaps between commits include waiting and exclude review by people. By [our estimate policy](../ESTIMATES.md) this is an observation carried over, not a forecast. Replace it with the real time of F110 as soon as that exists.

## When to stop and think again

- **After F110:** if one second of the forest costs more than 20 ms in the owner's browser, cut the forest before adding life.
- **After F110:** if the pictures of ground and river do not hold up next to a photograph, more life will not save them.
- **After F111:** if fog or cool shade needs a rule of its own, the air is too coarse.
- **After F113:** if animals die out or explode in every run, the loops are wrong. We do not hide that with a cap on their number.

## Left out

Fire, snow and ice, sound, disease, evolution, people, weather made inside the forest, a second universe, an editor. A general description language too: the file describes this kind of universe until a second one shows what they share.
