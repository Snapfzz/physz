# ADR-009 · What PhysZ owns when an application shows a person

Accepted 2026-12-22. The owner asked to bring Google GNM into PhysZ and to keep PhysZ a physics framework. Applies [ADR-005](ADR-005-rust-ownership.md) and [ADR-007](ADR-007-photorealistic-applications.md).

## Context

[GNM](https://github.com/google/GNM) is a parametric model of human shape and pose with Apache-2.0 code and weights. It returns a mesh and a skeleton. It has no mass, force, contact, cloth, hair, skin texture or motion of its own. A body model inside PhysZ would tie every user to one vendor, a 79 MB file and a skeleton that engines already provide.

## Decision

PhysZ is the physics layer between an application and its renderer. It owns state that obeys a physical law, plus the outputs a photorealistic image needs from that state.

| Question | Owner |
|---|---|
| Mass, momentum, heat, water, contact, cloth, waves, splashes, imprints | PhysZ core in Rust |
| Moving that state to a host without changing it | PhysZ adapters |
| Body shape, skeleton, animation, face, hair, skin, textures | Application content |
| Light, camera, shaders and detail below the simulated resolution | Renderer |

A new capability belongs in PhysZ only if all three hold.

1. It predicts something by a physical law and can be checked against a measurement or a closed form.
2. It is useful without the asset or vendor that prompted it.
3. It has one Rust owner and reaches every host through the same ABI.

For people this means:

- **PhysZ gains limbs.** Cloth accepts up to 64 tapered capsules with moving ends. Any rig can supply them: GNM, a game skeleton, motion capture or a robot arm.
- **GNM stays content.** A build script may bake one GNM pose or rig into a playground asset with its source, revision, licence and digest recorded. The SDK, core and adapters never import it or its Python packages.
- **The pose is host input.** PhysZ records it like wind. It does not balance, walk or animate a body.
- **It is shown as a mannequin.** GNM Body has no skin, hair or clothing, and its preview covers a narrow population. The playground does not present it as a real person.

The same test applies to splashes. The cavity, jet and rings follow a published energy balance and wave theory, so they live in Rust. The number of visible beads and their gloss are the renderer's choice.

## Consequences

Applications can dress any character without waiting for PhysZ to support its format. They also have to fit capsules to their own rig, and capsules are coarser than skin, so close contact needs a margin. A muscle, soft tissue or balance model would pass the three questions and needs its own review under [ADR-006](ADR-006-scientific-review.md).
