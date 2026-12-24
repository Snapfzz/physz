# ADR-011 · Whole before rich

Accepted 2026-12-24 by the owner. Puts [ADR-010](ADR-010-vision-and-output.md) into an order of work. Extends [ADR-005](ADR-005-rust-ownership.md) and [ADR-009](ADR-009-framework-boundary.md).

## Context

ADR-010 says that PhysZ makes universes. We then compared the code at 8eeda2d with that sentence.

| Right | Evidence |
|---|---|
| Laws have sources, stated limits and one owner | Rust kernels, [research register](../docs/RESEARCH.md) |
| A run can be repeated | Clock, recording and replay in the [application runtime](../../packages/sdk/application.ts) |
| Cloth reacts by itself, because every point of it has a state | [cloth.rs](../../packages/thermal/src/cloth.rs) |

| Wrong | Evidence |
|---|---|
| The universe was split in two. World v2 has identity and almost nothing living in it. Alpine Valley has rain, wind, cloth, fire and a lake that affect one another, and no identity | 102 commits touch [world.ts](../../packages/sdk/world.ts). Only tests call `createWorld`. The Valley is [application code](../../packages/playground/world.ts) |
| Results are used as causes | The flame is a time-averaged column, the hose an arc. They exchange numbers and cannot meet |
| The application owns the universe | First Due keeps its fires and their strength in [brigade.ts](../../packages/playground/brigade.ts). Nobody decided this |
| Progress was counted in phenomena and pages | After the last change to `world.ts` the playground grew by 18,577 lines |

## Decision

**Make one small universe whole before making any universe rich.**

1. **PhysZ owns the universe.** It holds the state, the laws and the order in which they act. An application opens a universe, acts on it, lets time pass and reads it. An application that must know which law runs first is holding part of the universe.
2. **Life and identity grow together.** Every step ends with something that has a name, a version and more happening in it than before. Work on one side alone is how the split arose.
3. **Things meet in a shared state.** Two things interact because they are in the same place at the same time and both sides of the exchange are booked. A rule written for one pair of phenomena does not count as a meeting.
4. **Measured averages judge.** A law fitted to an averaged observation checks a universe from outside. Inside it, the average has to come out of what happens. Existing kernels of that kind stay available and are described as estimates.
5. **The first whole universe comes before new phenomena, pages and game levels.**
6. **It is a forest with its whole ecosystem:** water, soil, climate, a river, plants and animals. The owner chose it on 2026-12-24. Small means a few hectares, not few kinds of things.
7. **It is meant to be photorealistic, cinematic and hyperrealistic.** What the eye sees is read from the universe. Detail finer than its cells is drawn and never flows back into it.

## Alternatives and consequences

- **Give the Valley a name and version now.** Quicker, and it would show more. Its parts still exchange numbers and its order of work lives in a page, so the split would only be hidden.
- **Extend World v2 with fire and cloth.** Its decoder and state handling are in TypeScript. An engine without JavaScript could not run the result.
- **A kettle over a wood fire.** Our first proposal. Smaller, and it would show water meeting fire. The owner preferred a living system. Its air also costs more to compute than a forest at metre scale.
- **Keep adding measured kernels.** Each is correct on its own. The number of kernels does not bring them into one place.

Nothing is removed. World v2, the application runtime, the kernels, the Valley and First Due keep working and receive repairs. They stop growing until the first universe is whole. The owner still approves any break in a public interface.

The forest will look poorer than the Valley at first. That is the price of this order. Fire is not part of the first version, so water meeting a flame has to wait for a later one.

## Not decided

- Rules that every universe must obey whatever its laws are.
- Whether a law may run on a GPU.
- How universes are branched and compared.
- When the Valley and First Due move into universes of their own.

## Verification

Use the five checks of ADR-010. Then remove one thing from the universe and run it again. What depended on it must change without any edit to a law. If a rule about the pair has to be edited, the two never met.

This direction is wrong if a small whole universe gives its users nothing that the separate formulas did not. Look at that when the first one is finished. The [plan](../docs/UNIVERSE.md) names the universe and the steps.
