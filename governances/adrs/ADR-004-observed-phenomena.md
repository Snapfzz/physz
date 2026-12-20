# ADR-004 · Physical state and observed phenomena

Accepted 2026-12-20. Extends [ADR-003](ADR-003-physical-worlds.md).

## Context

Two observers can examine the same water surface. One checks a low riverbank and the other checks a higher doorway. They can report different crossings even though both read the same world. Using a flood flag as the source of water would make the physics depend on which observer the host installed.

## Decision

Define the laws, initialize the state and let phenomena emerge within the limits of the selected models.

1. Fundamentals describe space, time, matter, energy and fields. Models declare the subset they consume.
2. Physics providers apply laws, interactions and constraints. Each physical quantity has one writer. A physical response that changes the next step belongs here.
3. The world commits entities, material properties, geometry and fields together. Terrain changes, displaced mass and stored water persist until a physical process changes them or the host restores a checkpoint.
4. Observers classify committed measurements under an explicit scope and rule revision. A host can call an outcome a flood or landslide. Those labels never select a solver, inject mass or trigger a force implicitly.

An imposed scenario supplies a physical input such as upstream flow, ground acceleration or a changed boundary. A host responding to an observation submits an explicit future command, which must be recorded for replay. Physical feedback between systems uses typed state or fluxes even when no observer is attached. A thermal link opening or a support breaking can be a solver state change. Its notification describes the change.

## Alternatives and consequences

A catalog of scenario triggers is convenient for authored stories but cannot distinguish an observed outcome from its assumed cause. A general-purpose solver for every scale is also impractical. Allow specialized reduced models with declared validity limits, units, calibration status and independent tests.

A crossing at a single gauge does not establish inundation extent or damage. Rain alone cannot establish slope failure. Without a supported soil model and applicable inputs, leave that claim unresolved or unsupported. Preserve the difference between a missing observation and a known negative result.

## Verification

Run the same recorded forcing with zero, one and several observers. Compare every committed physical snapshot and the recording. Verify transition counts, a gap in evidence, reset, disposal and observer errors. Reject any implementation that requires an outcome label to advance the physical state.
