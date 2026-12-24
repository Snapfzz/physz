# ADR-010 · PhysZ makes universes

Accepted 2026-12-24 by the owner. Amends the purpose stated in [ADR-007](ADR-007-photorealistic-applications.md). Builds on [ADR-003](ADR-003-physical-worlds.md) and [ADR-004](ADR-004-observed-phenomena.md).

## Context

ADR-007 named photorealistic applications as the purpose of PhysZ. Work then went to both ends of the chain: measured laws in the core, and pages that draw them. In the firefighting game the owner saw no collision between water and fire. The core holds the flame as a time-averaged column and the hose stream as an arc with one point of contact. They exchange an amount of water, and nothing exists where they would meet.

Discussing the cause, we mixed two questions: why PhysZ exists, and what it makes. A research cycle was proposed as if it were the product. The owner rejected that and asked for the two to be kept apart.

## Decision

**Vision.** People can create and study simulated universes. The vision gives direction. It is never finished and it is not a deliverable.

**Output.** PhysZ makes a universe that runs. Each universe is one model with one version, in the sense in which a machine learning framework makes a model with a version. It is a single object that holds:

1. **Matter.** What exists in it.
2. **Laws.** How those things act on one another.
3. **Space and time.** How far it reaches and how finely it is resolved.
4. **Beginning.** The state it starts from.
5. **Identity.** Its name and version. Changing a law makes a new version.

Whoever receives a universe can run it, act on it and read it. The test is to hand it to a stranger without further explanation and see it live there as it does here.

The chain has four links, and each has its own name.

| Link | What it is | Not to be confused with |
|---|---|---|
| Formulas and measurements | Material | A universe |
| PhysZ | The workshop, a framework | A universe or a collection of formulas |
| **A universe** | **The output** | The vision, or a picture of it |
| Images, games, research | What others take from a universe | The output of PhysZ |

A universe can be small. A kettle qualifies if it states what it contains and which laws it follows.

## Alternatives and consequences

- **Photorealistic applications as the purpose.** They stay a goal and the layer rules of ADR-007 stay in force. They are now one use of a universe. A universe that nobody draws is still complete.
- **A library of formulas.** Formulas remain necessary. Adding one does not bring a universe closer unless it acts on what the universe holds.
- **Gaussian splatting, JEPA or a video model in place of explicit physics.** Not adopted. In the papers read on 2026-12-24 splatting supplied appearance while a separate solver supplied the change over time, and JEPA predicted a compressed state that is not read directly as heat or force. They may serve beside a universe. This was a selected set of papers, several of them preprints, and no survey of the field.

Report progress against the output. Name the universe and version that a piece of work produces or improves. Work that only adds a formula or a page is described as such.

**Gap on the day of this decision.** World v2 already carries identity, a versioned law profile, entities, a clock and a replayable beginning. Its profiles are `earth-vacuum@1` and `zero-gravity@1`. No universe exists in which fire, water and air act on one shared state.

## Not decided

These came up in the same discussion and need their own record before anyone builds on them.

- Which rules every universe must obey whatever its laws are.
- Whether fire, water and air become one shared state, at what resolution and at what cost in a browser.
- Whether a law may run on a GPU while [ADR-005](ADR-005-rust-ownership.md) keeps its single owner in Rust.
- How universes are branched and compared.

This record renames nothing in the API. The code keeps `world` and `profile`.

## Verification

For a claimed universe, check that its five parts are declared, that it runs from its description alone on a machine without the author's application, and that the same beginning and inputs give the same history. Then read what it does not model from its own declaration. A page, an image or a passing formula test does not show that a universe exists.
