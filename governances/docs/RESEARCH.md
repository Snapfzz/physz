# Simulation research register

Append decisions by date and feature. Follow [RB-003](../runbooks/RB-003-scientific-review.md). A literature entry is a lead until the local evidence is recorded.

## 2026-12-20 · F77 · Rigid bodies and water

**Scope.** [SCALE-4](SRS.md#scale--f74f78), [coupling plan](PLAN.md#scale-and-coupled-domains). Baseline 3ff0092 has sphere queries and basin storage. A dynamic rigid-fluid solver, calibration and independent experimental trace are absent.

**Discovery.** Searched University of Freiburg and RWTH Aachen publication archives for “versatile rigid fluid coupling”, “volume maps SPH” and “consistent SPH boundary handling”. These are conference papers hosted by research groups. This initial screen has no independent replication or correction audit yet.

| Primary work | Question to test locally |
|---|---|
| Akinci, Ihmsen, Akinci, Solenthaler and Teschner, [Versatile Rigid-Fluid Coupling for Incompressible SPH](https://cg.informatik.uni-freiburg.de/publications/2012_SIGGRAPH_rigidFluidCoupling.pdf), SIGGRAPH 2012, boundary sampling | How sensitive is the reaction impulse to boundary particle spacing at fixed fluid resolution? |
| Bender, Kugelstadt, Weiler and Koschier, [Volume Maps](https://doi.org/10.1145/3359566.3360077), MIG 2019, implicit boundary representation | Does a precomputed volume map reduce boundary cost at matched displacement error? Include preprocessing and memory. |
| Bender, Westhofen and Jeske, [Consistent SPH Rigid-Fluid Coupling](https://animation.rwth-aachen.de/media/papers/84/2023-VMV-SPH_ConsistentBoundaryHandling.pdf), VMV 2023, sections 3.4.2–3.5 | How do static and moving boundaries affect density error, stability and impulse balance at matched step size? |

**Decision.** Defer solver selection. No published timing or accuracy is claimed for PhysZ. First compare dry, half and full sphere immersion against analytic displacement, then measure interface impulse residuals, water loss and step refinement during simultaneous entry. Before tuning, register independent data, numerical thresholds and a matched resource budget. Keep a separate held-out entry case. No third-party implementation or dataset was imported.

**Next review.** The F77 implementer refreshes sources and checks corrections before selecting a dynamic boundary method. Revisit at release or on contradictory measurements. No runtime change to roll back.
