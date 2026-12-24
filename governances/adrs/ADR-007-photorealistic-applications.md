# ADR-007 · Physics for photorealistic applications

Accepted 2026-12-22 by the owner. The purpose is amended by [ADR-010](ADR-010-vision-and-output.md). Extends [ADR-004](ADR-004-observed-phenomena.md) and [ADR-005](ADR-005-rust-ownership.md).

## Context

The first playground proved replay and state ownership but looked like a low-polygon game. Flat flames, faceted trees and untextured cloth hid the physics. Visual realism was described as an ambition and had no owner between the core and the screen.

## Decision

PhysZ is a physics framework for building photorealistic applications, including cinematic and hyperrealistic work. Every layer serves that goal.

1. **Core.** Rust providers expose the state a realistic image needs, such as surface shape, wetness, temperature, deformation, flow and contact detail, with units, resolution and validity limits.
2. **Adapters.** Web, Unity, Godot and Unreal bindings carry that state to the renderer without losing precision, timing or identity.
3. **Playground.** The reference scenes must look photorealistic. They use scanned or measured materials, image-based light and physically based shading.

Photorealistic means that materials, light and motion hold up against a photograph of a comparable scene. Cinematic adds framing, lens and light in motion. Hyperrealistic adds close-ups that reveal small changes, such as steam, wet soil or an imprint in sand.

PhysZ still does not own a renderer. A renderer may add detail below the simulated resolution, but it never writes physical state back. A beautiful frame is no evidence that a model is accurate, and an accurate model does not excuse a poor frame. Record both.

## Alternatives and consequences

Leaving appearance to each host keeps the core smaller, but a missing output then shows up only when an application is already being built. Owning a renderer would duplicate engines that already do this well.

New provider work states which visible effect it supports. Visual assets need a recorded source and a license that allows redistribution. Asset size and frame time count against the playground budget. Headless and scientific use remains supported with the same results.

## Verification

Capture every reference scene from fixed cameras, wide and close, and compare each with a named photograph under similar light as required by [LAB-6](../docs/SRS.md#lab--f41f46-f88f92). Replay the same inputs with different visual settings and require identical committed frames. Keep acceptance open until someone other than the implementer has reviewed the frames.
