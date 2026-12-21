# Snapfzz PhysZ

**A modular framework for physical simulation and plausibility checks.**

[Playground](https://snapfzz.com/playground.html) · [Getting started](governances/docs/GETTING-STARTED.md) · [Roadmap](governances/docs/PLAN.md) · [Benchmarks and evaluations](benchmarks/README.md)

PhysZ helps developers describe a physical world, run it over time and check the results against its rules. A game might need to know when two objects stop exchanging heat. A science tool might replay the same experiment and compare it with theory. Both should be able to use the same model.

## Vision

Our visual goal is photorealistic motion and materials, cinematic lighting and framing, and hyperrealistic detail that reveals subtle physical changes. A close-up and a headless experiment should tell the same physical story.

Define the physics once and use it across applications. The host supplies observations and decides what to display. PhysZ coordinates the models, their dependencies and the order in which the world changes.

We also want PhysZ to help authors reason about fictional worlds. Could a character hear leaves rustling in winter? The season alone leaves that question open. A useful assessment would identify the missing evidence, such as wind conditions and whether the trees still carry leaves.

[Framework design](governances/docs/ARCHITECTURE.md) · [Physical world models](governances/docs/WORLD-MODELS.md)

## Progress

PhysZ is experimental. Thermal simulation is the first working example. We use it to check whether the framework can reproduce an experiment across different hosts and rendering speeds.

| Phase | Progress |
| --- | --- |
| Physical models and measurement | Working thermal models and independent reference checks |
| Framework foundations | Working prototype with world execution, replay, an offline web SDK and a Three.js Playground |
| Wider applications | Experimental mechanics, fabric simulation, native thermal adapters and scene assessment |

The [Foundations checklist](governances/docs/FOUNDATIONS.md) tracks implementation and test evidence. The [engineering plan](governances/docs/PLAN.md) describes what comes next.

## Contributing

Start with the [contribution guide](governances/README.md) and [validation runbook](governances/runbooks/RB-001-check.md).

Licensed under the [Apache License 2.0](LICENSE).
