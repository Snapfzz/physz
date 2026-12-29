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

## 2026-12-20 · F77 · Hydrostatic reference v1

Baseline 85cc8aa has no coupled immersion solution. Candidate owner is physz_core::hydrostatic. Queries on arXiv and MathWorld covered Archimedes bottom contact, errata and spherical cap volume. F. M. S. Lima, [arXiv manuscript (2011), sections 2.2 and 3](https://arxiv.org/pdf/1110.5264), motivates excluding sealed contact and treating the surrounding medium explicitly. Eric Weisstein, [Spherical Cap, equation 6](https://mathworld.wolfram.com/SphericalCap.html), supplies the analytic geometry. No imported code or calibration. Independent experimental validation and a publisher correction audit remain open.

Predeclared checks for a rectangular tank under uniform gravity with negligible air density and surface tension. Compare dry, hemisphere and full sphere against 0, 2πr³/3 and 4πr³/3. Hold out two separated spheres and overflow. Compare absolute height and volume within 1e-10 m and m³, loads within 1e-7 N and mass within 1e-8 kg across Rust, WASM and C. Require opposite interface forces and volume closure. Reject invalid dimensions, contact, overlap and unresolved balance. Use f64 and at most 96 bisections. This static reference has no time step, mesh, random seed or fitted constants. No latency or scale claim until a matched benchmark is available. Defer production adoption pending independent review. Revisit before dynamic entry and on inconsistent measurements. Rollback removes the experimental entry point.

## 2026-12-20 · F85–F87 · Quarterly coverage inventory

Source revision c671427. The register contains two F77 entries. Missing means no algorithm review is recorded here, even if the implementation has tests or citations elsewhere. The responsible agent is the maintainer of the listed source area. Independent reviewers remain unassigned. Missing reviews are due in 2026 Q4 or before the next release, whichever comes first. Recheck every row in 2027 Q1 and on the triggers in SCI-3.

| Source area under packages | Starting evidence under benchmarks | Review status and next independent check |
| --- | --- | --- |
| core/src/flight.rs and mass.rs | fixtures/flight-v1.txt and mass-v1.txt | Missing. Compare long-run pose and inertia with analytic rotations and asymmetric mass distributions. |
| core/src/mechanics.rs | fixtures/mechanics.json | Missing. Check force balance and alternate load paths against solved structures. |
| core/src/projectile.rs | No independent trace identified | Missing. Separate first-impact range from bounce and rolling distance. Require measured restitution and spin traces for each claimed surface. |
| core/src/spatial.rs | fixtures/spatial-v1.txt and sweep-v1.txt | Missing. Compare candidate pairs and contact times against exhaustive small scenes including grazing contact. |
| thermal/src/lib.rs and preset.rs | thermal.test.ts and fixtures/thermal-entity-v1.txt | Missing. Check isolated-pair relaxation separately from measured water properties and preset calibration. |
| core/src/hydrostatic.rs | fixtures/hydrostatic-v1.txt | F77 static reference above awaits independent review. Repeat volume and load checks before coupling to motion. |
| Rigid body entry into water | F77 literature entry above | Deferred. Obtain independent transient force and free-surface traces before claiming dynamic entry. |
| sdk/environment.ts | environment.ts | Missing. Review storage, runoff, phase changes, weather and climate aggregation separately. Test inundation as an observed outcome against held-out water levels. |
| sdk/cloth.ts | cloth-gravity.ts and cloth.ts | Missing. Compare drape, contact, moisture and heat responses with independent fabric measurements. |
| sdk/evidence.ts and scene.ts | evidence.ts and scene.ts | Missing. Validate crossing and sound judgments on independently labeled cases including insufficient evidence. |

SDK rows identify the orchestration or model under review. Verify Rust ownership per operation before extending any result to native engines. Record each completed review separately with its exact revision and evidence. Grouped rows remain open while any listed operation lacks a verdict.

## 2026-12-20 · Flight · Analytic regression baseline

At bc80b16 run `cargo test -p physz-core --test flight -- --nocapture` on gumpbox-dev. The [test](../../packages/core/tests/flight.rs) compares every tick against elapsed-time kinematics and an independently rotated local Y axis for 60 simulated seconds. The four columns below report peak Euclidean position error (m), vertical velocity error (m/s), unit-vector distance and absolute squared quaternion norm error.

| Hz | Position | Velocity | Direction | Norm |
| --- | --- | --- | --- | --- |
| 30 | 8.844e-11 | 2.956e-12 | 4.140e-14 | 4.441e-16 |
| 60 | 8.767e-11 | 3.070e-12 | 4.322e-14 | 4.441e-16 |
| 120 | 8.376e-11 | 4.457e-11 | 6.609e-14 | 4.441e-16 |
| 240 | 3.640e-9 | 2.225e-10 | 8.087e-14 | 4.441e-16 |

Retain the regression thresholds of 1e-7 m, 1e-8 m/s, 1e-10 and 1e-12 respectively. More ticks increased peak position error at 240 Hz in this run. This Rust f64 case covers constant vertical acceleration and prescribed angular velocity without drag or contact. A single tracked axis cannot detect twist around itself. Literature review, full attitude validation, inertia and cross-binding long-run checks remain open under the quarterly inventory.

## 2026-12-21 · Flight · Two-axis validation across bindings

Revision 627efba extends the preceding case to local X and Y. Two nonparallel unit axes determine a proper rotation, including twist about either axis. The reference uses Rodrigues rotation about (3,4,0)/5 applied to the initial world directions (1,0,0) and (0,0,1). This checks attitude independently of quaternion sign.

On gumpbox-dev, `bun run candidate` passed the [Rust test](../../packages/core/tests/flight.rs), [WASM SDK](../../benchmarks/world.ts) and [C ABI](../../benchmarks/native.c) at 30, 60, 120 and 240 Hz. Each path checked 27,000 ticks against the preceding thresholds with the direction limit applied separately to both axes. This validates the prescribed-spin case only. Keep variable angular velocity, inertia, contact, literature review and engine-specific adapters open.

## 2026-12-21 · ENTITY-3 · Centroidal moments of uniform solids

Search query `Mirtich fast accurate computation polyhedral mass properties paper volume integrals Berkeley pdf`. The [1996 journal abstract](https://doi.org/10.1080/10867651.1996.10487458) and [author's Berkeley implementation history](https://people.eecs.berkeley.edu/~jfc/mirtich/massProps.html) informed coverage. The author records fixes for non-unit density and translated products of inertia. Only the first issue applies to these centered primitives. The publication covers polyhedra. The disk reference below is independently derived. Full text and publication withdrawal status remain unverified.

At a83e1f0, [Rust quadrature](../../packages/core/tests/mass.rs) integrates squared distance from each centroidal axis at eight Gauss points for a uniform rectangular solid. Three disk slices with Gauss weights integrate a sphere's quartic axial moment. On gumpbox-dev, `bun run candidate` passed all twelve combinations of geometry and mass authority at relative error below 1e-12 for volume, mass and moments. [Shared fixtures](../../benchmarks/fixtures/mass-v1.txt) additionally permute three unequal box dimensions across Rust, WASM World and C at absolute tolerance 1e-12 in SI units.

Retain the analytic implementation. Reopen before adding off-center, composite or nonuniform bodies. Independent review remains pending. World reports body-frame moments. Its prescribed angular velocity does not model torque-driven evolution.

## 2026-12-21 · F64 · APP-10 · Projectile contact baseline

At b4a162d, [two Rust tests](../../packages/core/tests/projectile.rs) passed on gumpbox-dev at 29, 60, 119 and 240 Hz under `bun run candidate`. A 2 kg uniform sphere of radius 0.5 m travels horizontally at 7 m/s from 1 m clearance under 8 m/s² gravity. The first strike occurs at 0.5 s and 3.5 m, with downward speed 4 m/s. Odd rates force a split tick.

- At zero restitution and friction coefficient 0.25 the impact removes 1 m/s horizontally. Sliding ends at 1 s with speed 5 m/s at 6.25 m. Rolling deceleration of 1 m/s² adds 12.5 m. The final position is 18.75 m while the scored range remains 3.5 m.
- At restitution 0.5 and friction coefficient 0.5 the first rebound starts at 2 m/s vertically. The no-slip impulse leaves 5 m/s horizontally and 10 rad/s spin. Compare the trajectory until just before the second impact.

Retain as equation-level regression evidence. The synthetic coefficients do not calibrate sand. Revisit with measured spin and surface response before claiming material accuracy. The sub-tick rebound cutoff, other bindings and independent review remain open.

## 2026-12-21 · F57/F64 · Sand imprint ownership

Compared e7ecc58 and dbc59b3. The illustrative stopping-distance and radial surface profile now run in Rust through SphereFlight. No fitted constants changed. [Framework checks](../../benchmarks/framework.ts) on gumpbox-dev passed for loose and packed settings at 120 Hz, 42 degrees and 98 N·s. First contact agrees with ballistic range within 1e-9 m and remains behind the final position. The sampled profile agrees with the prior expression within 1e-12 m. Invalid coordinates now fail explicitly. The offset affects displayed height only. There is no feedback into the planar contact solver.

Literature check for “depth” in [Katsuragi and Durian, arXiv manuscript, Eq. 1, Fig. 3 and Methods](https://arxiv.org/pdf/cond-mat/0703072). Vertical impacts into prepared glass beads show speed and depth dependence. Their geometry and medium differ from the oblique shot and sand here. Defer transferring coefficients or claiming calibrated penetration. Reopen with held-out trajectories and crater profiles for both sand states. Publication corrections and independent review remain unchecked. Revert dbc59b3 to restore SDK ownership if needed.

## 2026-12-21 · F64 · Suspended bag ownership

The [Rust owner](../../packages/core/src/bag.rs) preserves the 68c3151 SDK equations, 240 Hz velocity-first update, local Gaussian dent and 0.078 m compression ceiling. The host passes elapsed ticks and strike inputs. [Core checks](../../packages/core/tests/bag.rs) cover first-step angular response, zero centered torsion, fixed swivel radius, displacement and rejected inputs. SDK checks cover mirrored strikes, reset, replay, custom padding, decay and disposal. Direct SDK users should call bag.dispose() after use. The application releases its own instance.

Retain the illustrative model pending measured swing, torsion and indentation traces. No material calibration, native C bag binding or visual acceptance is claimed. The thermal package size gate measures its historical file set and excludes the separate supports WASM artifact. Compare full package sizes before release.

## 2026-12-21 · F64 · APP-10 · Native bag verification

At f7fbc32, `bun run candidate` on gumpbox-dev exercised the [C ABI](../../packages/native/include/physz.h) through [check_bag](../../benchmarks/native.c). Create with 35 kg, 900 s⁻² and 46 s⁻¹. Apply 36 N·s at 1.2 m below the pivot and 0.04 m off center. After one 240 Hz tick, all eight outputs and local displacement at the strike agree with the discrete reference within 1e-12 in SI units. After another 20 s, swing magnitude is below 0.01 rad and dent magnitude below 0.0001 m. Separate instances remain isolated. Tests reject invalid arguments, cross-thread access and repeated destruction.

The C entry points extend the existing Rust and WASM evidence. Unity, Godot and Unreal integration, measured calibration and visual review remain open.

## 2026-12-21 · F64 · Packaged players

- Godot 4.4.1, e302fbc, `bash benchmarks/godot/run.sh` with GODOT_EDITOR, GODOT_CPP and GODOT_TEMPLATE. The exported macOS arm64 player reported `PHYSZ_BAG_PASS mirrored strikes and recovery` and `PHYSZ_GODOT_PASS 100 worlds 30000 steps unloaded`. Both classes unloaded. The GDExtension rejects negative and oversized tick counts before conversion to uint32.
- Unity 6000.3.29f1, 9d3c55a, `bun benchmarks/unity.ts` with UNITY_EDITOR. The macOS arm64 player reported `PHYSZ_PLAYER_PASS 100 worlds 30000 steps 2 bags`. The C# adapter checked out-of-range advancement and disposal.

Each player exercised both signs of a 0.04 m strike offset with the preceding C fixture. Swing stayed positive and twist followed the offset at tick one. Dent and displacement at the strike matched the first-step reference within 1e-12 m. Each bag met the preceding decay thresholds after 20 additional simulated seconds. Inputs and results use PhysZ local axes. These headless checks on gumpbox-dev leave visual deformation, host mesh conversion, Unreal and calibration open.

## 2026-12-21 · F25/F64 · Unreal C++ adapter

At 8bdaeb2, `bun run unreal:adapter` on gumpbox-dev built the standalone C++17 [fixture](../../benchmarks/PhysZPlayerCheck.h) against the Rust static library. Both strikes at ±4 cm along host X and 120 cm below the pivot passed. Host Y carries the surface displacement, swing rotates about X and local twist about Z. The check uses 1e-10 cm for displacement and 1e-12 rad for twist. It also rejects oversized signed tick counts before narrowing. No Unreal Editor was found on this VM. The packaged Development player, plugin loading and rendered mesh remain unverified.

## 2026-12-21 · F75/F77 · Static mass export

The existing hydrostatic reference v1 supplies retained mass without changing the immersion law. At a45c201 the [Rust](../../packages/core/tests/ledger.rs), [WASM World](../../benchmarks/world.ts) and [native C](../../benchmarks/native.c) checks used two separated spheres of radius 0.5 m in a full 4 × 4 × 3 m basin. The analytic displaced mass is 1000π/3 kg. The signed external flux is −1047197551 mg and the retained inventory is 46952802449 mg. The binding tests repeated the geometry and exported zero additional mass. Replay and wrong-owner rejection were checked in World. This checks accounting at fixed resolution only. Dynamic coupling, measured overflow traces and independent review remain pending.

## 2026-12-21 · F75/F82 · Paired storage accounting

At 6a105ab on gumpbox-dev, the existing hydrostatic solver supplied the static outflow and checked receiver capacity. The source held 48000 kg and the unobstructed 2 m³ receiver held 100 kg at 1000 kg/m³. [Rust](../../packages/core/tests/ledger.rs), [C](../../benchmarks/native.c) and [World via WASM](../../benchmarks/world.ts) checked equal opposite transfers of 1047197551 mg and zero repeat flux. Total inventory remained 48100000000 mg. Reducing capacity to 1 m³ rejected the proposal. World retained its previous frame and replayed the successful pair after reset. This is an accounting check under the F77 static assumptions. Downstream travel and measured hydrographs remain unverified.

## 2026-12-21 · F79 · Regional exchange clock

At 99b2feb, `cargo test -p physz-core --test region` passed on gumpbox-dev. The prescribed transfer case compared two 120 Hz links against 120 Hz and 30 Hz links over 300 synchronization intervals of four base ticks. Five exchange windows replaced eight per interval. All three parcel inventories and receipts matched exactly at each boundary, including restart from the previous in-memory clone. A separate case rejected temporary mass deficits despite sufficient later inflow. This test establishes accounting equivalence for constant rates. It provides no convergence evidence for state-dependent solvers.

## 2026-12-21 · F79 · Regional restart

At cea0eea on gumpbox-dev, `cargo test -p physz-core --test region` passed six tests. The [restart fixture](../../packages/core/tests/region.rs) restored serialized state at all 300 boundaries and compared receipts to the fine-grid run. A separate process read a file at tick 600 and produced byte-identical checkpoint output at tick 1200 relative to uninterrupted execution. Rejection tests covered every truncated prefix, toggling the low bit at each byte position, trailing data, changed period and wrong tick. Evidence covers the prescribed exchange model on macOS arm64. External solver state and cross-platform portability remain open.

## 2026-12-21 · F79 · World integration

At 382bbca on gumpbox-dev, `bun run candidate` passed the
[World fixture](../../benchmarks/world.ts). Across 30 ticks and 150 windows,
four prescribed 3 mg transfers forward and one 2 mg transfer back per tick
moved 300 mg net. Both parcel balances matched at every tick. Replay matched
all frames. Stale, absent, incomplete, duplicate and unconverged batches left
the published state unchanged. This tests scheduling and accounting only.
State-dependent fluid fluxes and external solver recovery remain unverified.

## 2026-12-21 · F79 · Provider restart

At d35bab9 on gumpbox-dev all seven regional tests and the candidate suite passed.
The [restart test](../../packages/core/tests/region.rs) uses two synthetic cyclic
rates. A child process resumed both at tick 600 and produced the same bytes at
tick 1200 as uninterrupted execution. Every truncated prefix failed. Invalid
provider IDs, lengths and out-of-range rates also failed. Production solver
payload validation and numerical convergence remain open.

## 2026-12-21 · F80 · Facet radiation

Searched Sandia for “isotropic sky diffuse tilted beam irradiance cosine”
and “Lave evaluation GHI plane array 2015 correction retraction”. No notice
surfaced in this search. Independent replication remains open. Review 2027 Q1.

[Sandia PVPMC](https://pvpmc.sandia.gov/modeling-guide/1-weather-design-inputs/plane-of-array-poa-irradiance/calculating-poa-irradiance/poa-sky-diffuse/simple-sandia-sky-diffuse-model/)
identifies the isotropic sky term used here. [Lave et al. (2015), journal study](https://www.sandia.gov/research/publications/details/evaluation-of-global-horizontal-irradiance-to-plane-of-array-irradiance-mod-2015-03-01/)
found lower bias with Hay/Davies in many GHI-only comparisons. This baseline
requires separate direct normal and diffuse horizontal inputs. Anisotropy,
ground reflection and measured site validation remain open.

At 1d27c54 the [Rust test](../../packages/core/tests/solar.rs) passed on
gumpbox-dev. A 2 m² horizontal surface over 10 s receives 10,000 J, reflects
2,500 J and loses 1,000 J, leaving 6,500 J. Beam obstruction leaves 500 J
net. The host supplies direction, visibility, albedo and losses, constant over
the requested interval. Split at horizon crossings. No temperature is inferred.

## 2026-12-21 · F80 · Direct beam terrain shadows

Searched “terrain horizon shadow solar radiation Dozier Frew correction” and
“Amanatides Woo fast voxel traversal erratum”. No correction appeared in the
results reviewed. Revisit 2027 Q1. [Dozier and Frew, 1990](https://ntrs.nasa.gov/citations/19910030222)
describe terrain horizons and sky view factors. The [Eurographics traversal
paper](https://doi.org/10.2312/egtp.19871000) motivates stepping across grid
boundaries. PhysZ compares projected heights at column entry for a rising ray.
Validation against measured terrain remains open.

The local grid ends at an open boundary. Each receiver samples a point sun
from its cell center. Cells touched only at a corner contribute no obstruction.
A 4 m rise at 3 m horizontal distance initially leaked 8000 J through a tangent
due to rounding. The comparison now includes one representable step above the
projected column height. A 3.99 m rise remains clear. The host still supplies
diffuse sky visibility and partial beam transmission. This model excludes
penumbra, Earth curvature and subcell geometry.

## 2026-12-21 · F80 · Diffuse sky obstruction

Searched “sky view factor inclined terrain horizon integral HORAYZON corrigendum”.
No correction surfaced in results reviewed. Revisit 2027 Q1.
[Steger et al., 2022, section 3.3](https://gmd.copernicus.org/articles/15/6817/2022/)
and [MeteoSwiss HelioMont, section 9.5](https://www.meteosvizzera.admin.ch/dam/jcr%3A1285aa41-b298-4ba7-bd00-c4300560042e/heliomont_scientific_report.pdf#page=57)
inform the tilted horizon calculation. Integrate the positive cosine projection
over elevation analytically above both terrain and facet horizons. Approximate
azimuth by midpoint sectors and normalize by the open tilted sky integral.

At 7668b9e on gumpbox-dev the horizontal receiver centered one metre below
a two-metre square opening matched 4 atan(1/√2)/(π√2) within 1e-5 at 512
sectors and improved over 64. Narrow ridges can fall between sampled directions.
This bound applies only to that geometry. Independent measured validation,
anisotropic radiance and ground bounce remain open.

## 2026-12-21 · F80 · World heat input

Searched “EnergyPlus exterior surface heat balance absorbed solar radiation”.
The [EnergyPlus Engineering Reference](https://energyplus.net/assets/nrel_custom/pdfs/pdfs_v25.1.0/EngineeringReference.pdf#page=389)
separates absorbed radiation and other surface terms. Here the host prescribes
outgoing losses. The constant-capacity energy balance applies a uniform input
after pair conduction. Coupled timestep convergence, independent field data
and review of errata remain open for 2027 Q1.

At 5556376 on gumpbox-dev the World test applied 400 J per half second to
100 J/K, reaching 366 K from 350 K after four steps. Replay matched all four
frames. A fifth step faulted and preserved the last frame. This isolated
test exercises the Rust to WASM path with fixed source geometry.

## 2026-12-21 · F80 · Geometric sun

Reviewed [USNO approximate solar coordinates](https://aa.usno.navy.mil/faq/sun_approx)
and searched “Reda Andreas solar position algorithm Table A5 corrigendum”.
Used the [revised NREL report, Appendix A](https://www.redrok.com/solar_position_algorithm.pdf#page=37)
as a separate reference calculation. Recheck corrections in 2027 Q1.
At 8fe37b1 the Rust example at 2003-10-17 19:30:30 UTC matched the report
within 0.03 degrees azimuth and 0.05 degrees zenith. The report includes
refraction. PhysZ omits refraction, parallax and UT1 corrections. This
single comparison provides no global error bound. The 60-second cap is a
sampling choice. Horizon crossings still require shorter intervals.

## 2026-12-21 · F81 · Fixed canopy

Searched “canopy interception bucket rainfall Rutter correction” and “canopy
drag leaf area density forest wind tunnel LES corrigendum”. No correction
surfaced in this screen. Recheck 2027 Q1. The [1983 interception study](https://www.sciencedirect.com/science/article/pii/0002157183900316)
supports a running water balance and reports limitations of drainage laws.
Immediate overflow is a simplified capacity control. It cannot predict drip
timing. The [KIT wind tunnel study](https://publikationen.bibliothek.kit.edu/1000127876)
uses a vegetation momentum sink. Here a stationary obstacle with constant
drag area acts on a well-mixed air mass. Integrating quadratic drag gives
a transferred fraction r/(1+r), with r = density × drag area × initial speed
× duration / (2 × air mass). Coefficients require separate calibration.

At c547c17 on gumpbox-dev the [controls](../../packages/core/tests/canopy.rs)
closed water mass across four wet and dry intervals. A 1 kg air parcel at
2 m/s transferred 1 N·s for a 1 m² drag area, 1 kg/m³ density and 1 s duration.
Tripling area transferred 1.5 N·s. Reversed flow reversed impulse. Zero area
and calm air transferred none. Field validation and stand refinement remain open.

## 2026-12-21 · F81 · World integration

At dcf7861 on gumpbox-dev the candidate suite passed. The [World fixture](../../benchmarks/world.ts)
applied two 150 mg rain inputs. The resulting 90 mg on foliage, 190 mg on
the ground and 20 mg of vapor sum to 300 mg. Air retained 666667 of the
initial 2000000 micro N·s and the support received the balance. Replay
matched both frames. A third demand exceeded supply and a duplicate edit
after reset failed without advancing the clock. This verifies accounting
for a fixed canopy under synthetic forcing.

## 2026-12-21 · F81 · Tree reporting

Searched “tree drag force frontal area sheltering forest stands wind tunnel
individual trees corrigendum”. The [2021 tree drag study](https://doi.org/10.1016/j.agrformet.2021.108603)
discusses empirical drag calibration. No correction surfaced in this screen.
Review in 2027 Q1. Relative effective drag weights assume common exposure.
Sheltering and species-specific calibration remain open.

At 30f146d on gumpbox-dev, three Rust canopy tests and the candidate suite
passed. The [World test](../../benchmarks/world.ts) compared two fixed trees
with reporting on, off and on. IDs persisted, the shares summed exactly,
state matched the coarse run each tick and replay matched all frames.
This verifies allocation only. Individual tree measurements remain open.

## 2026-12-21 · F81 · Static stem bending

Searched “tree stem breakage bending moment ForestGALES corrigendum” and
“static pulling tests cantilever tree deflection”. Reviewed the
[ForestGALES appendix](https://cdn.forestresearch.gov.uk/2022/02/forestgales_2.5_user_manual.pdf#page=59),
[Gardiner et al. model comparison](https://uef.cris.fi/en/publications/UEF-40858)
and [pulling test review](https://www.mdpi.com/1999-4907/9/8/467).
No correction surfaced in this screen. Revisit 2027 Q1. Static loads can
differ from wind-induced loads. Use effective strength including defects.
For diameter d and height L, the limit is strength × πd³/32. Linear tip
compliance is L³/(3EI) with I = πd⁴/64. The 10% cutoff is an engineering
guard pending calibration.

At 7014318 on gumpbox-dev four canopy tests and the candidate suite passed.
The synthetic World case yielded 0.5 and 1.5 N·m against a shared 0.982 N·m
limit. Only the second exceeded it. Replay matched. The Rust controls cover
direction, equal forces across two tick rates and invalid stiffness.
Species calibration and measured dynamic failure remain open.

## 2026-12-21 · F81 · First-mode sway

Searched “tree sway damped harmonic oscillator Jackson correction”.
[Jackson et al. (2019)](https://pmc.ncbi.nlm.nih.gov/articles/PMC6597771/)
describe dominant frequencies in slender trees and the influence of crown
architecture and foliage. No correction surfaced in the search. Review in
2027 Q1. A single measured mode cannot capture complex branch interactions.
For each horizontal axis solve the linear damped oscillator about the held
equilibrium by its closed form, including the critical damping limit.

At 2c98ccc on gumpbox-dev the [Rust checks](../../packages/core/tests/canopy.rs)
matched quarter-period and critically damped responses. The synthetic
60 and 240 Hz runs agreed within 1e-13 after 0.25 s. The World fixture
applied one gust then 120 unforced ticks. Motion continued, changed sign,
decayed, replayed and reset. Field calibration and feedback remain open.

## 2026-12-21 · F81 · Stand velocity feedback

Searched “Dupont modelling waving crops turbulent wind canopies two way
coupling corrigendum”. [Dupont et al.](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/abs/modelling-waving-crops-using-largeeddy-simulation-comparison-with-experiments-and-a-linear-stability-analysis/5362233D71E2866819F611F9C14607CE)
study vegetation motion coupled through drag. This crop study motivates
the interaction. It does not validate a forest represented by one mean
velocity. No correction surfaced in this screen. Recheck 2027 Q1.

At 32de2df on gumpbox-dev the 2 m/s air control transferred zero impulse
at equal speed and reversed at 4 m/s crown speed. The two World runs
agreed at rest. With feedback the air retained more momentum on tick two.
Air and support totals stayed at 2000000 micro N·s and replay matched.
Individual wake effects, long-run stability and field data remain open.

## 2026-12-21 · F82 · Discrete catchment storage

Searched “Horton infiltration hydrologic cycle 1933 corrigendum” and
“HEC soil moisture accounting tension storage percolation”. [Horton (1933)](https://doi.org/10.1029/TR014i001p00446)
motivates separating infiltration from surface excess. The [HEC-HMS manual](https://www.hec.usace.army.mil/confluence/hmsdocs/hmstrm/canopy-surface-infiltration-and-runoff-volume/infiltration/soil-moisture-accounting-loss-model)
describes multiple storage layers. PhysZ uses supplied interval caps and a
single aquifer. No correction surfaced in this screen. Recheck 2027 Q1.

At 0373c1a on gumpbox-dev the synthetic World test conserved 300 mg over
two canopy updates and four routing steps. Soil retained 50 mg, aquifer
30 mg, canopy 90 mg and vapor 20 mg. The outlet gained 0, 60, 50 and 0 mg.
Replay matched. Invalid owner, repeated ID, inverted slope and excess field
storage preserved the previous frame. No observed hydrograph was used.
Calibration, seam timing and physical travel times remain unresolved.

## 2026-12-21 · F82 · Connected reaches

Searched “HEC HMS junction routing inflow sum lag channel reach”.
The [HEC-HMS manual, Table 9](https://www.hec.usace.army.mil/SOFTWARE/hec-hms/documentation/HEC-HMS_Users_Manual_4.2.pdf#page=54)
describes multiple upstream inputs. This change composes the existing
storage rule using one ledger. Review routing assumptions in 2027 Q1.

At e848e4b on gumpbox-dev, two tributaries with 90 and 60 mg fed a common
reach. The outlet held 0, 50, 100 and 150 mg over four ticks. The total
remained 150 mg. Reversing commands preserved each state. Replay matched.
Duplicate export and inconsistent bed elevations rejected the batch.
These are synthetic single-World owner boundaries. Independent process
transport and comparison with observed discharge remain unverified.

## 2026-12-21 · F82 · Rectangular channel

Searched “Lighthill Whitham kinematic waves flood long rivers corrigendum”
and “HEC Manning hydraulic radius kinematic wave routing”.
[Lighthill and Whitham](https://courses.physics.ucsd.edu/2018/Fall/physics218a/Whitham_Lighthill_Kinematic%20Waves%201.pdf)
develop the kinematic approximation. The [HEC-1 manual §3.4.1](https://www.hec.usace.army.mil/publications/ComputerProgramDocumentation/HEC-1_UsersManual_%28CPD-1a%29.pdf#page=41)
describes its slope assumption. Use the SI form. No correction surfaced
in this screen. Revisit 2027 Q1.

At 47902ff on gumpbox-dev the [analytic check](../../packages/core/tests/channel.rs)
used a 4 m wide, 100 m long, 2 m deep reach with n = 0.05. Initial flow
was 16 m³/s at 1% slope and 8 m³/s at 0.25%. In World the accumulated
outlet crossed 40 m³ after 3 and 6 one-second steps respectively. Replay,
mass balance and rejection of an unstable step passed. These synthetic
checks leave independent hydrograph validation and mesh convergence open.

## 2026-12-21 · F83 · Infinite slope

Searched “TRIGRS infinite slope pressure head cohesion depth corrections”
and “Iverson 2000 landslide triggering rain infiltration corrigendum”.
[Iverson (2000)](https://pubs.usgs.gov/publication/70022499) distinguishes
transient pressure transmission from rainfall. [USGS TRIGRS v2](https://pubs.usgs.gov/of/2008/1159/downloads/pdf/OF08-1159.pdf)
describes cell-scale stability. No correction surfaced in this screen.
Revisit 2027 Q1. PhysZ takes pressure directly. Root reinforcement is an
additive prescribed strength. No species or site calibration is claimed.

At 31cee55 on gumpbox-dev the [Rust control](../../packages/core/tests/slope.rs)
used gravity 10 m/s², rise/run 3/4, vertical depth 1 m, density 2000 kg/m³
and friction angle 45°. Dry, 8 kPa pore pressure and 8 kPa with 6 kPa root
cohesion yielded factors 4/3, 0.5 and 1.125. World used its 9.81 m/s² profile
and matched the three threshold classifications. Replay and rejection of
lost contact passed. No observed failure data or predictive validation yet.

## 2026-12-21 · F83 · Groundwater storage

Searched “USGS water table fluctuation specific yield” and “Healy Cook 2002
groundwater recharge correction”. [USGS](https://water.usgs.gov/ogw/gwrp/methods/wtf/)
and [Healy and Cook (2002)](https://pubs.usgs.gov/publication/70025073)
describe the specific-yield relation and uncertainty. PhysZ inverts the
storage relation for a uniform unconfined column at hydrostatic equilibrium.
No correction surfaced in this screen. Recheck 2027 Q1.

At 99749d6 on gumpbox-dev the World fixture transferred 150 kg to a 1 m²
aquifer with yield 0.2. At a 1 m slip depth the pressure increased from
zero to 7357.5 Pa on the next tick. The reinforced wet control remained
above unity. Replay, invalid owner rollback and uncertain storage rejection
passed. No site validation or transient pressure measurements were used.

## 2026-12-21 · F83 · Whole-cell handoff

At 05a810d on gumpbox-dev the [World test](../../benchmarks/world.ts) kept
one synthetic 2000 kg cell attached in the dry and reinforced wet cases.
The unreinforced wet case emitted one transfer. Replay matched, and duplicate
and stale requests failed without changing published state. The Rust check
also preserved signed momentum and energy and kept equality attached.
This tests the ledger transition under the existing infinite-slope criterion.
Failure volume estimation, motion and terrain feedback remain open.

## 2026-12-21 · F83 · Planar sliding block

Searched “landslide sliding block Coulomb friction USGS Newmark Jibson
corrigendum”. The [USGS discussion](https://pubs.usgs.gov/sim/3077/downloads/3077_pamphlet_508.pdf#page=7)
describes the rigid friction block and limits of seismic displacement indices.
PhysZ integrates gravity and Coulomb friction on a straight plane without
seismic forcing. No correction surfaced in this screen. Recheck 2027 Q1.

At bc0a3d8 on gumpbox-dev the Rust control used 1 kg and gravity 10 m/s².
A 3:4 grade and friction 0.25 gave 4 m/s after one second. Friction 1.75
stopped the block half a second later after one additional metre. Kinetic
energy rose to 8 J then returned to zero. The World test replayed recharge,
handoff and two motion steps at 9.81 m/s². No field runout data were used.

## 2026-12-21 · F83 / REGION-5 · Source elevation and routing

Baseline 70d4b01 leaves channel grades external after handoff. Searched
Copernicus for landslide source volume, DEM differences and repeat lidar,
then screened the paper title for corrections and retractions. None surfaced.
Bernard, Lague and Steer (2021), [Earth Surface Dynamics, introduction](https://doi.org/10.5194/esurf-9-1013-2021),
discuss errors from vertical differencing on steep surfaces. Their 3D
measurements motivate limiting this calculation to known vertical prisms.
No survey reconstruction, code or field data are imported.

Candidate 4323b38, World revision 13. In benchmarks/world.ts a 2,000 kg
cell at 2,000 kg/m³ over 1 m² removes 1 m. With 800 m³ stored, a 100 m
rectangular reach of width 4 m has hydraulic radius 1 m. At Manning n=0.05
the one-second exports must equal 16√2 and 16 m³ at grades 2% and 1%,
respectively, rounded to the nearest mg at 1,000 kg/m³. Both matched on
gumpbox-dev with replay. An inconsistent footprint left state unchanged.
The first error assertion checked the outer message and was corrected to
check the wrapped cause. Rust slope tests also cover signed underflow.

Keep opt-in pending independent measurements, refinement, latency and memory
evidence. Terrain maintainers revisit in 2027 Q1 or before contact coupling.
Omitting the mapping restores the external grade contract.

## 2026-12-21 · F83 / REGION-5 · Horizontal support after removal

Baseline 1c91063 changes flow while spheres remain in free flight. Searched
Lehigh for Stewart Trinkle implicit stepping inelastic collisions and
corrigenda. Text extraction of the 1996 paper failed. Reviewed the
[Stewart and Trinkle ICRA 2000 paper](https://www.cse.lehigh.edu/~trink/Papers/STicra00.pdf),
abstract and introduction, for impulse stepping as an alternative.
No correction was identified in this limited search. Revision 14 instead
uses the analytic endpoint for one fixed frictionless support with zero
restitution under constant downward acceleration. Multiple constraints
and moving boundaries would invalidate this reduction.

Candidate bca1cc9 on gumpbox-dev passed cargo test -p physz-core --lib
bed_contact and bun run candidate. At 4 Hz and 10 m/s² downward the first
quarter second after removal gives 0.3125 m of fall and 2.5 m/s downward.
The next tick ends at rest vertically after 1 m total fall. Horizontal
speed stays 2 m/s. Exact binary fixture checks include rejected penetration.
World replay at 1 Hz gives centre heights 2.06, 2.06, 1.06 and 1.06 m.
The precision control initially specified an uphill outlet and then checked
the outer error. With a downhill outlet the nested range failure leaves the
previous state intact. Omit contactSpheres to restore free flight.
Keep experimental pending independent review, measured contacts and cost
at scale. Terrain maintainers revisit before finite beds or in 2027 Q1.

## 2026-12-21 · F84 / REGION-6 · Prescribed day control

Before evaluation, fix one flat 1 m² cell at 300 K with capacity 409600 J/K.
Use direct normal incidence 200 W/m² for 43200 s then darkness for 43200 s,
constant loss 100 W/m² and zero reflection. The independent energy balance
gives 300 + min(t,86400−t)/4096 K. Require exact binary agreement at every
tick at 1 and 2 Hz with and without observers, including replay. The 305 K
threshold enters at 20480 s and exits one tick after 65920 s. This synthetic
forcing isolates clock and observer behavior. No weather prediction is tested.

At 01775ae on gumpbox-dev, bun run candidate passed. All 259200 sampled
temperatures with observation matched the analytic balance exactly. After
unsubscribe and reset, every unobserved frame matched replay of the recorded
run and the same temperature reference. Both transition windows passed.
This establishes thermal trace agreement only. No measured site data,
spatial refinement or concurrent cross-partition loads were evaluated.

## 2026-12-21 · F84 / REGION-6 · Concurrent inventory control

At f8dced3 preregister 1, 16 and 128 equal tree weights crossed with
1, 16 and 128 freely falling spheres spaced 1 m apart. For six 30 Hz
commits require identical frames with and without spatial queries, exact
50 mg rain withdrawals and 10 mg net transfer per tick between owners 7
and 8 (four 3 mg forward samples and one 2 mg reverse sample). Require
zero overlaps and vertical position within 1e-12 m of vacuum flight.
This tests prescribed transfers alongside canopy and motion, without
inferring hydrodynamic forces or a distributed execution topology.

On gumpbox-dev at 1d9e3e4, bun run candidate passed all nine combinations
in benchmarks/world.ts. The 54 paired frames matched, including events,
and replay passed for each configuration. Each owner pair transferred 60 mg
net over six ticks. Visibility here means issuing sphere overlap queries.
Tree counts represent canopy shares. No renderer, distributed worker,
million-body throughput or field calibration claim follows.

## 2026-12-21 · F84 / REGION-6 · Ridge refinement

Baseline 91f542f. Before running, fix an eastward transect with a 3 m
step at 4 m, a horizontal 1 m² receiver at zero and direct irradiance
500 W/m². At 1 Hz sweep 33 prescribed slopes from 80/128 to 112/128
inclusive in steps of 1/128. The continuous ridge blocks through 96/128.
Centre sampling moves the first high cell face half a spacing west.
At 1, 0.5, 0.25 and 0.125 m spacing the analytic raster cutoff is
3/(4 − spacing/2). Require first light on ticks 31, 24, 21 and 19
respectively versus continuous tick 18. Require direct energy within
1e-10 J of the raster reference and strictly decreasing classification
error. Exclude diffuse light, atmosphere and finite solar disk effects.

At b759238 on gumpbox-dev, bun run candidate passed all 132 direct
energy checks and four replays. False shadows fell from 13 to 6 to 3
to 1 out of 33 directions. The finest grid still delayed first light
by one prescribed sample. This is a geometry test, not a measured
sunrise prediction. The sweep does not establish convergence for other
ridge orientations, grid offsets or coupled catchments.

## 2026-12-21 · F84 / REGION-2, REGION-6 · Table Mountain holdout

Baseline 4cc7276. After inspecting June 21 only, reserve June 22 2023,
14:00–22:00 UTC, Table Mountain, Colorado (40.125, −105.237 per the June 22 file header). Sample every
tenth minute including endpoints. From NOAA GML [SURFRAD](https://gml.noaa.gov/aftp/data/radiation/surfrad/Boulder_CO/2023/tbl23173.dat)
retain UTC hour and minute, global, direct normal and diffuse irradiances
with flags (columns 5,6,9,10,13–16). Follow the [station guide](https://gml.noaa.gov/aftp/data/radiation/surfrad/Boulder_CO/README_SURFRAD.txt).
Use only zero flags and nonnegative readings. Require at least 40 of 49
samples. Predict global on an unobstructed horizontal 1 m² surface from
the two components at 1 Hz with USNO midpoint geometry for the preceding
minute. Hold out global pyranometer readings. Before scoring set engineering
limits of 35 W/m² mean absolute error and 20 W/m² absolute bias. No tuning.
This measures component closure including instrument differences, without
validating atmospheric forecasts or independent sites.

At 7430f5e on gumpbox-dev, bun run candidate passed. The
[fixture](../../benchmarks/fixtures/surfrad-tbl23173.txt) preserves all 49
rows. The 21:10 reading had direct normal irradiance −0.4 W/m² and was
excluded under the input rule despite its zero flag. Over 48 valid samples
the predicted minus measured bias was −6.990 W/m² and MAE was 10.907 W/m².
The one-second incident energy per square metre is numerically equal to
the modelled mean flux because interval forcing is constant. These limits
are project checks and do not express NOAA instrument uncertainty.

## 2026-12-21 · F84 · Cross-site radiation

Before fetching, extend the Table Mountain protocol to NOAA SURFRAD
[Desert Rock](https://gml.noaa.gov/aftp/data/radiation/surfrad/dra/2023/)
and [Goodwin Creek](https://gml.noaa.gov/aftp/data/radiation/surfrad/gwn/2023/)
on 2023 days 173 and 356. Use station header coordinates and sample every
five minutes from 16:00 through 20:00 UTC to cover daylight in both
seasons. Keep all four strata separate. Require the same flags, at least
40 of 49 usable samples, MAE ≤35 W/m² and absolute bias ≤20 W/m² per
stratum. Mark insufficient coverage explicitly. No pooling or retuning.

At f094998 all four new strata retained 49 samples each. Bias and MAE in W/m² follow.

| Station | Day | Bias | MAE | Acceptance |
|---|---:|---:|---:|---|
| Desert Rock | 173 | −22.710 | 22.710 | Failed |
| Desert Rock | 356 | 1.133 | 1.215 | Passed |
| Goodwin Creek | 173 | −20.353 | 20.379 | Failed |
| Goodwin Creek | 356 | 3.697 | 3.949 | Passed |

The initial evaluation stopped at Desert Rock. Repeating both June projections
with NOAA's computed zenith (column 8, same rows) changed individual predictions
by at most 0.173 and 0.089 W/m² respectively. Geometry alone cannot explain
the bias. Do not fit offsets. Review sensor calibration histories and additional
held-out dates before changing the projection. The first line of each station
fixture now contains latitude and longitude.

Run `node benchmarks/world.ts --require-solar-closure` after building for
acceptance. The regression suite reports both misses and rejects additional
failed strata. It retains the MAE check and checks projection agreement to
within 1 W/m² for both affected dates. Cross-site acceptance remains failed.

## 2026-12-21 · F84 · Summer replication and data lineage

Baseline 5d6fd0c. Reserve 2023 day 180 (one week later) at dra and gwn,
same 16:00–20:00 UTC five-minute protocol and thresholds as day 173.
Compare both dates against NOAA net shortwave plus measured upwelling
(columns 33 and 11 with zero flags). Require at least 40 pairs and
maximum absolute discrepancy ≤1 W/m² for this processing diagnostic.
The [NOAA format notes](https://gml.noaa.gov/aftp/data/radiation/surfrad/dra/README_SURFRAD.txt)
describe forming net shortwave from the component sum where available.
That diagnostic shares inputs and must never replace global measurements.
NOAA station descriptions and the format guide did not establish dated
sensor calibration coefficients for these records.

At 436253b, day 180 yielded 49 valid observations per site. Desert Rock
bias was −21.593 W/m² (MAE 21.593), repeating the failure. Goodwin Creek
bias was −16.639 W/m² (MAE 17.120), within limits. The first extraction
mistakenly read net infrared column 35. Correcting to column 33 gave a
maximum absolute discrepancy below 0.249 W/m² across 196 paired records.
The discrepancy against the separate global instrument remains unexplained.

On gumpbox-dev the strict run failed dra173, dra180 and gwn173. The
candidate regression check passed after recording all three absolute
bias baselines rounded upward to 0.001 W/m² as drift ceilings. These
ceilings replace the previous two-site exception list for regression only.
No solver changes or fitted offsets. Retain the 20 W/m² acceptance limit.

## 2026-12-21 · F84 / REL-1 · Release decision

At 624fb2b on gumpbox-dev, `bun run release:check` completed candidate
regression checks and exited 1 on strict solar acceptance. Both passes
emitted the same [station report](../../benchmarks/results/surfrad-closure-v1-624fb2b.json).
Defer cross-site acceptance. The three summer failures persist. No model
change, independent sign-off or release approval. Radiation maintainers
review by 2027 Q1 or earlier on revised NOAA observations.

## 2026-12-21 · F87 · Inventory refresh

At 9d852e8 the [source inventory](MODELS.md) supersedes the December 20
coverage snapshot. The check at c5bfc74 found 39 sources, 13 unresolved
model groups and no past-due quarter. Six groups lack a dedicated review
and are due this quarter. Seven have partial or failed evidence. No
independent adoption verdict is inferred. Reopen at each source change
and audit infrastructure classifications before release.

## 2026-12-21 · F50 / CLOTH-4 · Distant sphere crossings

At 05000f6 searched for ray sphere intersection precision, k-d trees and
corrections. Haines, Günther and Akenine-Möller, [Ray Tracing Gems,
chapter 7](https://doi.org/10.1007/978-1-4842-4427-2_7), discriminant
discussion, motivate computing closest approach before subtracting
squared distances. No independent correction audit yet. Use the nearer
endpoint to recover the entry normal for a straight relative segment.
No imported code. This does not apply to curved or changing-radius paths.

Before changes require absolute correction error below 1e-12 m across
Rust, WASM and C for a 1 m radius axial crossing from 1e9 m and a
3-4-5 offset chord. Tangent and short segments must stay uncorrected.
Compare median-tree results to exhaustive integer squared distances in
small, repeated-coordinate scenes, including one-below-budget rejection.

At d0f6145 the original discriminant failed sweep_v1. At 12d5617 the
chord repair passed but integer enumeration exposed a second failure
in nested distance rounding. Compare squared lengths for normal squared
radii and retain hypot for extreme scales. At e584cbe on gumpbox-dev,
bun run candidate passed shared Rust, WASM and C sweeps, including
the fractional correction (−6.4, 4.8, 0) m. The WASM comparison now
uses the same 1e-12 m absolute tolerance as Rust and C. All 65 scene
sizes from 0 to 64 matched exhaustive integer pairs and budget checks.

Keep pending independent review and performance measurements. The
fixtures check endpoint correction, not a reported time of impact.
Near-grazing oblique paths with two very distant endpoints still risk
cancellation. Spatial maintainers revisit in 2027 Q1 or on a new
counterexample. Revert the spatial changes to recover 05000f6 behavior
only with the known distant and tangency failures disclosed.

## 2026-12-21 · F76 / F78 · Spatial profile

Before measurement at a616106, fix a 4 m cubic lattice of paired spheres
(radius 0.5 m) spaced 1 m within touching pairs and 2 m otherwise.
Expect precisely the consecutive IDs from 0 to twice the pair count
exclusive in sorted order, with atomic rejection one pair below capacity.
Use 100000, 1000000 and 1200000 resident active bodies, no rendering.
Compare empty and half-a-million-pair output at one million. One warmup
and five timed rebuilds per case. Include indexing, traversal and sorting.
Exclude scene construction and result verification. Report raw samples
and process peak RSS. No timestep, fluids or acceleration claim.

At 5350dbb, [raw measurements](../../benchmarks/results/spatial-profile-v1-5350dbb.json)
include peak RSS for the whole process from Darwin time -l. Reproduce
with `cargo build --locked -p physz-core --release --example spatial-profile`
then `/usr/bin/time -l target/release/examples/spatial-profile 1000000 500000 5`
substituting total, pair count and sample count per case. All exact
checks passed. Five samples make nearest-rank p95 the maximum, inadequate
for a tail guarantee. The 273.258 ms median for one million spheres with
500000 contacts exceeds a 60 Hz frame even before response or integration.
This is a regular lattice with bounded neighbors. No dense swarm, water
entry, streaming or cross-backend performance claim follows.

## 2026-12-21 · F02 · Isolated pair relaxation

Baseline fd160a8. Searched for finite heat capacity relaxation and transient
contact of two dissimilar bodies. The [Michigan-hosted QJMAM paper](https://websites.umich.edu/~jbarber/QJMAM91.pdf)
on short-time transient conduction (1991, summary and introduction)
resolves local gradients near partial contact. Its half-space regime cannot
validate uniform finite nodes. Correction history and independent laboratory
data remain open. Use the HEAT-1 invariant and a prescribed half-life as
analytic references. No material calibration.

Require no passive inversion in either order at a 1:1e20 capacity ratio,
G=100 W/K, 1 Hz, 1000 K against 0 K. Check 1e-17 K equilibrium within
1e-30 K. For capacities 1 and 3 J/K choose G=0.75 ln(2) W/K and check
ten successive half-lives at 1, 30, 60 and 240 Hz. Require temperature
error below 1e-9 K and absolute energy drift below 1e-8 J.

At b9ef31d the hot node fell below the cold one. For decay exponents
below −1 the candidate advances the higher-capacity node first and
reconstructs its partner using the signed residual temperature difference.
Shallow steps retain expm1. The preliminary equal-temperature shortcut
bypassed the rate overflow check in replay at tick 120 and was removed.

At 494bf46 on gumpbox-dev, bun run candidate passed the 3310 Rust ticks
and the large-ratio checks through Rust, WASM and C. This synthetic limit
tests floating-point arithmetic only. No material behavior near absolute
zero is claimed. Pending independent review. Thermal maintainers retain
the 2026 Q4 deadline for water and presets. Reverting to fd160a8 restores
the known inversion. Recheck extreme ratios before accepting a revision.

## 2026-12-21 · F41 / LAB-1 · Water property check

At d62cd80 searched NISTIR 5078 saturation tables for water enthalpy
and vaporization. [Harvey, NISTIR 5078, Table 1](https://nvlpubs.nist.gov/nistpubs/Legacy/IR/nistir5078.pdf#page=10)
tabulates IAPWS-95. The fixture columns are Celsius, saturated liquid
enthalpy and vaporization enthalpy in kJ/kg. Saturation pressure varies
with temperature (0.10142 MPa at 100 °C). This is a property approximation
check, not a constant-pressure experiment or independent flame measurement.

Before scoring require ≤0.5% relative discrepancy in effective specific heat
over each adjacent 20 K interval from 20 to 100 °C. Infer it from the
temperature after 100 s of zero-power cooling into 0 °C air at 1 kg
and the prescribed 5 W/K conductance. For vaporization require ≤0.05%
relative discrepancy at 100 °C from 400 W surplus for 564 s. Run both
Rust and TypeScript paths. No changes to constants or fitted parameters.

At fde8e7f the regression run reproduced 4184 J/(kg·K). Compared with
the four tabulated secant values, relative discrepancies from low to high
temperature were +0.0718%, +0.0359%, −0.1789% and −0.5703%. The last
interval implies 4208 J/(kg·K). Both strict paths failed that interval.
Latent heat passed at −0.0177%. Retain the historical reference only.
Thermal maintainers should evaluate a separate temperature-dependent
enthalpy model against fixed-pressure held-out data this quarter.
The 100 s probe infers a constant coefficient and does not measure
cooling across a complete interval. A variable-property candidate needs
a full enthalpy difference check. Independent review remains open.

## 2026-12-21 · F41 · Water with temperature bands

Baseline 372e4ed. NIST Chemistry WebBook, water isobaric fluid properties,
1 bar, 5 through 95 °C by 10 K, Cp column, seven digits. Use midpoint
values in ten 10 K bands. Unlike the Shomate fit starting at 298 K,
this covers cold liquid. Exact constant-band Newton cooling with the
existing 5 W/K loss crosses at most ten bands. Keep the 100 °C phase
boundary and 2256000 J/kg latent approximation. No pressure solver.

Reserve [1.01325 bar enthalpy increments](https://webbook.nist.gov/cgi/fluid.cgi?Action=Data&Wide=on&ID=C7732185&Type=IsoBar&Digits=7&P=1.01325&THigh=92&TLow=2&TInc=10&RefState=DEF&TUnit=C&PUnit=bar&DUnit=kg%2Fm3&HUnit=kJ%2Fkg&WUnit=m%2Fs&VisUnit=uPa*s&STUnit=N%2Fm)
at 2 through 92 °C by 10 K. Require ≤0.5% error in every increment,
the four existing saturation intervals and ≤0.05% latent error.
Require full heating and cooling across all bands to compose within
1e-9 K and 1e-12 kg. The NIST tables share thermodynamic foundations,
so this holdout checks interpolation, not independent laboratory evidence.

At 6058e14 on gumpbox-dev, the candidate passed 10800 comparisons
including the 900-step campfire-v2 trace. SDK one-second composition
matched longer steps on heating, cooling and approach to a band boundary.
At 4afc6ef the four saturation errors in percent were −0.0170, −0.0227,
−0.0295 and −0.0603. The nine fixed-pressure absolute errors were at most
0.0107%. The SDK latent check passed. Source Cp values come from the
[NIST isobar query](https://webbook.nist.gov/cgi/fluid.cgi?Action=Data&Wide=on&ID=C7732185&Type=IsoBar&Digits=7&P=1&TLow=5&THigh=95&TInc=10&RefState=DEF&TUnit=C&PUnit=bar&DUnit=kg%2Fm3&HUnit=kJ%2Fkg).

Initial SDK growth exceeded 15%. Separate size profiles and LTO did
not resolve it. Restored normal release flags, shared the sample bridge
and compacted generated glue with Bun. Final growth was 14.443%.
Keep v2 opt-in pending independent review and apparatus calibration.
Select v1 for historical traces. Its strict upper-interval failure remains.
The Playground still defaults to v1. Revisit before default adoption.

## 2026-12-21 · F26 / MECH-2 · Support reachability

At 294feb8 the iterative search scans every link per visited node.
Compare adjacency indexing with this baseline. Keep thresholds unchanged.
Before measuring, require exact equality to Boolean transitive closure
on all 64 undirected four-node graphs, single events at threshold, and
a 10000-link chain with a broken midpoint and a new sparse anchor.
Time five release queries excluding setup on gumpbox-dev. Require a lower
median. No runtime threshold in CI. This is graph traversal only.

At 493e9db and 2d78fc5 run
`cargo test --release -p physz-core --test supports -- --nocapture`.
[Raw timings](../../benchmarks/results/support-query-v1-2d78fc5.json)
show median 54193 versus 838 µs on this chain. Both passed all 1024
ordered queries, post-break checks and insertion after failure. The
candidate also passed bun run candidate. Each endpoint stores a link
index, including broken links. Expected traversal work scales with
visited vertices, incident edges and supplied anchors. Peak memory and
construction costs remain unmeasured. No generalized speedup claim.

Searched CMU for Shun, Dhulipala and Blelloch on parallel connectivity.
The paper was inaccessible. The implementation retains sequential search.
Keep the mechanics review open for force allocation and physical break
criteria. No structural failure prediction follows from this graph.

## 2026-12-21 · F84 · Station zenith substitution

At 34855e3 on gumpbox-dev, repeat the day 173 projection diagnostic
on day 180. Extract column 8 in degrees from NOAA
[Desert Rock](https://gml.noaa.gov/aftp/data/radiation/surfrad/dra/2023/dra23180.dat)
and [Goodwin Creek](https://gml.noaa.gov/aftp/data/radiation/surfrad/gwn/2023/gwn23180.dat)
at five-minute intervals from 16:00 through 20:00 UTC. Columns 5, 6, 9,
10 and 13–16 matched all 98 stored rows before substitution.

Hold direct normal, diffuse horizontal and global irradiance fixed. Replace
only the projection with the cosine of the station angle. In the
[paired report](../../benchmarks/results/surfrad-closure-v1-34855e3.json),
the largest pointwise change was 0.244 W/m². The station-angle mean biases
were −22.662 (dra173), −21.524 (dra180), −20.340 (gwn173) and −16.624
(gwn180) W/m². The same three cases exceed 20 W/m². Replacing the angle
alone cannot resolve these failures. These shared-input comparisons cannot
identify instrument error. Keep the measured global reference and original
thresholds pending independent calibration and timing evidence.

## 2026-12-21 · F71 · Interval balance ownership

Retain the existing constant-area arithmetic and operation order from d0784b6.
This migration changes the implementation owner only. No calibration or new
physical model was introduced. The [ten reference rows](../../benchmarks/fixtures/storage-v1.txt)
passed the TypeScript baseline at 662ca2e and the shared Rust implementation
at 3ad17e0 via Rust, WASM and C on gumpbox-dev. Compare final and signed
change in m³ within 1e-12. Rejections cover overdraw, negative rain, zero
area and intermediate or final overflow. Reproduce with `bun run candidate`.
These are arithmetic checks. Field validation, gauge representativeness and
independent scientific review remain open under Environment in [MODELS](MODELS.md).

## 2026-12-21 · F76 · Resident contact connectivity

At 4040f62, overlap pairs were available without a region activation query.
Reviewed the Box2D engineering article [Simulation Islands](https://box2d.org/posts/2023/10/simulation-islands/)
(2023, “What are islands?”). Its body and constraint graph excludes static
bodies. Here the vertices are resident regions, and all sphere contacts
including static ones connect regions. This conservative choice may overactivate.
No solver is skipped. No external code or data was imported.

At 90f812a the iterative union-by-size implementation with path compression
matched three synchronous propagation rounds for every four-region graph
and seed mask (1,024 exact comparisons). A 65,536-region chain reached
every vertex. The [fixture](../../benchmarks/fixtures/wake-v1.txt) checks
Rust, WASM and C. Reproduce with `bun run candidate`. These are connectivity
checks only. Defer automatic sleep until independent review, dynamic boundary
and migration tests, noncontact dependencies and timing evidence. Spatial
maintainers revisit in 2027 Q1 or on a missed dependency.

## 2026-12-21 · F76 · Experimental one-tick motion bounds

At f9b294c a pair exchanging positions during one tick could be absent
from both endpoint snapshots. Searched for continuous collision detection,
conservative broad phase and curved motion bounds. Reviewed Tang et al.,
[Local Advancement](https://gamma-web.iacs.umd.edu/papers/documents/articles/2010/tang10.pdf),
2010, motion formulation and approach. Their interpolated feature tests
address a different trajectory. A straight chord misses the apex of a
ballistic arc. No external code or data imported. Independent replication
and correction review remain open.

For constant vertical acceleration, the triangle inequality bounds travel
in metres by the sum of absolute velocity components times dt plus half
the absolute acceleration times dt squared. Expand both radii, rounding
positive terms outward. Reuse the existing overlap index. Require zero
misses on the [fixture](../../benchmarks/fixtures/motion-wake-v1.txt)
including position exchange and an interior apex. Include a deliberate
false positive for separating spheres. Compare against integer samples
at 17 times for each of 2,079 trajectories in spatial::motion_sample_oracle.
Run bun run candidate. Sample checks cannot establish continuous numerical
robustness. Keep experimental pending independent review, large-coordinate
tests, pair inflation and memory measurements. Spatial maintainers revisit
in 2027 Q1. Use the full active simulation regardless of query results.

## 2026-12-21 · F76 · Exact rest in persistent flight buffers

Retain the scalar flight law. Unlike the connected-component scheduling
discussed in the resident contact review above, this optimization reuses
only a fixed point of the unforced translation and rotation step. Every
nonzero velocity, spin or acceleration stays active. No contact sleep
threshold or new physical approximation is introduced. The 25% dispatch
cutoff is a provisional performance choice, not a physical parameter.

[Protocol](../../benchmarks/rest-profile.rs) at b9772d4, candidate 565c52d,
[raw samples](../../benchmarks/results/rest-v1-565c52d.json) on gumpbox-dev.
Build with `cargo build --locked -p physz-core --release --example rest-profile`.
Run `/usr/bin/time -l target/release/examples/rest-profile 16`, also with
0 (all resting) and 1 (all active). Use 65,536 rows, 60 Hz, one initialization,
five warmups and 30 stage/commit samples. Check all final components bitwise
against 37 scalar steps outside timing. Peak RSS includes verification.
The mixed median fell from 792729 to 196520.5 ns. The fully active median
was 1407041.5 then 1397646 ns. Fully resting samples hit clock resolution,
so no speedup ratio is supported. Excludes WASM copies, frame construction,
bed contacts and rendering. Single-process runs do not establish a general
latency guarantee. The [shared rows](../../benchmarks/fixtures/rest-v1.txt)
check Rust, WASM and C. Revisit with independent review in 2027 Q1 or before
adding any new motion input. Revert to full stepping if parity fails.

## 2026-12-21 · F76 · Streamed sphere boundaries

The Rust scan reuses the resident median tree, bounds and touching predicate.
Only the input schedule and cross-set pair selection change. Compare every
opposite-parity pair on a 7 by 7 by 7 integer lattice with radii 1 through 3
against squared integer distances, with pages of 1, 17 and 171 rows.
Require identical sorted output at exact capacity. Reproduce with
`cargo test -p physz-core streamed_`. Spatial maintainers retain pending
review for floating-point extremes, independent replication and host parity.

## 2026-12-21 · F76 · Experimental sphere page discovery

At 72c4935 hosts selected neighboring pages manually. Reviewed Hubbard,
[Approximating Polyhedra with Spheres for Time-Critical Collision Detection](https://fab.cba.mit.edu/classes/865.18/design/optimization/spheres.pdf),
1996, for hierarchical bounding spheres. Here one enclosing sphere per
page filters I/O. Always refine candidates with the original geometry.
No code or data imported. The midpoint of the center ranges anchors a
bound in metres. Add each radius to the L1 center offset, rounding nonzero
terms outward. Reject unrepresentable bounds. Long or sparse pages can
overfetch. This bound covers only the committed instant.

Run `cargo test -p physz-core page_directory`. Require exact cross-page
contacts against squared integer distances on 432 spheres in 216 pages,
including tangent pairs, and reject stale ticks and budget overflow.
Spatial maintainers retain pending review for numerical extremes,
corrections, independent replication and host parity in 2027 Q1.

## 2026-12-21 · F76 · One-tick motion pages

At 599367e page selection covered only the committed instant. Compose
the existing experimental one-tick bounds with the same sphere directory
and boundary scan. No change to trajectory or contact laws. Run
`cargo test -p physz-core motion_`. Reuse motion-wake-v1 and require each
integer-sampled hit in motion_sample_oracle to survive both filters.
A mixed four-body case must retain only the crossing pair. Full page
loading, possible false positives, independent review and native ABI
and WASM coverage remain limitations. Spatial maintainers revisit in 2027 Q1.

## 2026-12-21 · F76 SCALE-3 · Experimental normal impulse projection v1

Baseline 3de5ee7 routes prescribed responses only. Before tuning require
three touching 1 kg spheres at 3, 0, 0 m/s to reach 1 m/s each within
1e-10 m/s and conserve momentum within 1e-10 kg m/s. One sweep must fail
without publication. Retry with 64 sweeps and residual at most 1e-12 m/s.
Hold out a 1 kg and 3 kg pair moving at 4 and 0 m/s, tangent velocity
and separating motion. Test no kinetic energy gain.

[Catto, Solver2D, Box2D 2024](https://box2d.org/posts/2024/02/solver2d/)
describes accumulated projection. [Poulsen, Niebe and Erleben, 2010](https://dspace.zcu.cz/items/651086ff-5db4-4189-bf80-4b1750f6d08b)
investigate convergence heuristics for frictional contact. Use sorted
generation order and check the residual explicitly. A single independent
pair pass misses coupling. No friction, warm starting, bias, restitution
or time-of-impact model. No external code imported. Independent replication,
correction screening, timing, memory and binding parity remain pending.

At 7d78dc1 the Rust analytic cases passed on gumpbox-dev. One sweep
failed the chain as expected. Reproduce with
`cargo test -p physz-core normal_projection`. Retain as experimental
until independent review by mechanics maintainers in 2027 Q1 or earlier
on a conservation failure. Revert to explicit solver submissions if needed.

At 56c8ea9 the resident coordinator retained the same normal projection
and expanded the constraint set to include local contacts. All 27 worker
assignments of the analytic chain produced identical per-generation
impulse bits. Reproduce with `cargo test -p physz-core resident_partition`.
This checks routing invariance under fixed generation IDs, without
establishing permutation invariance or parallel solver performance.

## 2026-12-21 · F76 SCALE-3 · Independent contact groups

Revisited [Catto, Simulation Islands, Box2D 2023](https://box2d.org/posts/2023/10/simulation-islands/).
Relative to e53b412, reuse resident union-find on dynamic sphere contacts
and the existing projection per connected component. Include all touching
pairs, even at rest. No cached connectivity, sleep policy or new force law.
At 1e47672, `cargo test -p physz-core independent_islands` matched the
central output for four three-body chains with one quiet chain and
three identical impacts at limits 1, 2, 4 and usize::MAX. One sweep
rejected the frame. Unequal convergence rates can change rounding relative
to global projection. Retain as experimental pending independent review,
latency and memory measurements by spatial maintainers in 2027 Q1.
Use solve_resident to disable parallel scheduling.

## 2026-12-21 · F76 · Island profile v1

Before timing at fca838c, fix 12,288 dynamic 1 kg spheres in identical
chains of 3 or 12, four worker IDs, radius 1 m, tangent along X, 4 m
between chains. The first body moves at the chain length in m/s.
Require 1 m/s within 1e-8 m/s for every output and exact zero transverse
impulses. Limit to 512 sweeps at 1e-9 m/s residual. Compare central,
one-lane and four-lane projection. One warmup and seven measured calls
per process including indexing, scheduling and inbox assembly. Exclude
scene setup and validation. Report median, nearest-rank p95 and peak RSS.

[Raw results](../../benchmarks/results/island-profile-v1-f074f2f.json)
compare 6fceafc with f074f2f. Build each revision using
`cargo build --locked --release -p physz-core --example island-profile`.
Run `/usr/bin/time -l target/release/examples/island-profile WIDTH LANES`
for widths 3 and 12, lanes 0 (central), 1 and 4. RSS covers the entire
process. Seven samples make nearest-rank p95 the observed maximum.

| Chain | Central median ms | One lane median ms | Four lanes median ms |
| --- | --- | --- | --- |
| 3 before | 60.300 | 27.049 | 13.264 |
| 3 indexed | 14.656 | 14.203 | 9.713 |
| 12 before | 1086.757 | 343.063 | 93.754 |
| 12 indexed | 65.248 | 50.433 | 17.500 |

Resolve indices and reciprocal mass sums before the sweep loop. The largest
velocity error remained below 4.26e-9 m/s. Peak RSS for the four-lane
12-body case rose from 6258688 to 6684672 bytes. Retain as experimental.
These synthetic independent chains exclude integration, rendering and
transport. Even the optimized 12-body case exceeds 16.67 ms. No claim
about a single large pile, release acceptance or hardware outside this VM.

## 2026-12-21 · F76 · Exact zero contact profile v1

Baseline 8b44c6a. Repeat island profile v1 for chains of 12 on four
lanes with all quiet, every sixteenth chain active and all active.
Require exactly zero impulse for every quiet row, unchanged routing and
the existing error bound on active rows. Include indexing and reporting
in both revisions. Reject degenerate normals even at rest. Review
all-active cost before enabling any shortcut by default.

[Raw measurements](../../benchmarks/results/island-zero-v1-719710f.json)
use the island profile build above and `island-profile 12 4 STRIDE`
under Darwin time -l. Compare 83a3adf against 719710f. Median microseconds
fell from 6187 to 4927 at stride 0 (quiet), 8997 to 7679 at 16 and
16855 to 16443 at 1 (all active). Treat small differences as noise.
The current zero-bias, zero-restitution normal equation has an exact
zero solution at zero velocity. Recheck geometry and all velocities
on every call. This experimental shortcut never suspends integration.
Revisit before adding bias, cached impulses, moving surfaces or other
constraints. Keep persistent sleep deferred pending independent review.

## 2026-12-21 · F77 SCALE-4 · Experimental vertical buoyancy v1

At 715fd1e only prescribed geometry produced hydrostatic reactions.
Compare a velocity Verlet step using the same basin at both endpoints
against constant acceleration in dry and fully submerged cases. Require
1e-10 m and m/s agreement, 1e-8 N·s impulse closure and unchanged water
mass within 1e-8 kg. Hold out partially submerged motion at 30, 60 and
120 Hz against a 960 Hz numerical reference over 0.5 s. Require decreasing
position error. Reject spill, possible sphere collisions and bed crossings.

[Kramer et al., Energies 14 (2021), 269](https://doi.org/10.3390/en14010269)
provide free-decay experiments and numerical comparisons. The horizontal
equilibrium surface excludes wave radiation, added mass and drag.
Use this only for internal force accounting. Physical decay validation
and independent review remain open. No external code or data imported.

At 3e83872 position errors were 0.00024316835, 0.00006035956 and
0.00001487962 m respectively. Dry acceleration, neutral buoyancy and
two-body impulse closure passed. Run `cargo test -p physz-core hydrostatic
--lib -- --nocapture`. Keep experimental. Revisit with the hydrostatics
maintainers in 2027 Q1 before claiming dynamic water response. Use the
static solve alone for prescribed positions.

## 2026-12-21 · F77 SCALE-4 · Closed channel v1

At 468ed75 vertical heave assumes a horizontal surface. Compare a separate
fully wet, flat channel against the linear standing mode of length 16 m,
depth 1 m, amplitude 1e-5 m and gravity 4 m/s². With speed 2 m/s the
surface must invert at 8 s. Require decreasing maximum depth error on
32, 64 and 128 cells at one quarter nominal Courant number and final
error below 4e-7 m. Require exact lake rest, volume error below 1e-10 m³
and horizontal impulse residual below 1e-8 N·s. Hold out asymmetric loads.

[Delestre et al., FullSWOF, 2014](https://arxiv.org/pdf/1401.4125)
compare finite volume methods for shallow flows. Use first-order local
Lax-Friedrichs flux for simplicity, accepting greater numerical diffusion
than higher-order reconstruction. Check characteristic speeds against
[Ketcheson, LeVeque and del Razo](https://www.clawpack.org/riemann_book/html/Shallow_water.html).
No external source code imported. Defer wetting fronts, bed slopes,
vertical momentum and impact waves. Independent review, corrections and
laboratory comparison remain open.

At ca17d15, maximum errors were 1.09103e-6, 5.61744e-7 and 2.84991e-7 m
respectively. The finest error is 2.85% of initial amplitude. Run
`cargo test -p physz-core channel:: --lib -- --nocapture`. Still water,
volume and impulse checks passed. Retain as experimental until independent
review by the channel maintainer in 2027 Q1. Disable the optional channel
if the conservation checks regress.

## 2026-12-21 · F77 SCALE-4 · Horizontal linear drag v1

At ad1bca7 channel loads were prescribed. Test simultaneous backward
Euler exchange before the channel flux. For water mass 2 kg initially
at rest, particles of 1 and 2 kg at 4 and -1 m/s, drag 10 and 20 kg/s
and dt 0.1 s, require post-drag water speed 2/7 m/s within 1e-12 m/s.
Check reversed input order, zero drag, equal velocities, wall impulse
closure to 1e-8 N·s, no kinetic gain and rejection of invalid steps.
Hold out refinement of equal-mass relative velocity versus exponential
decay. Compare 10, 20 and 40 Hz.

[Benítez-Llambay et al., 2019](https://pbllambay.github.io/papers/multifluid-drag-2019/index.html)
and [Krapp and Benítez-Llambay, RNAAS 2020](https://doi.org/10.3847/2515-5172/abc7be)
describe implicit momentum exchange in astrophysical mixtures. Only the
linear star system transfers here. Independently eliminate particle
velocities to weight each slip by m k dt / (m + k dt). Explicit updates
can overshoot at high drag. No code or calibration data imported.
Neither reference validates coefficients for rocks in water.

At 2d907d5 the energy check exposed a sign error in the particle kinetic
correction. At 24a5ef3 energy and momentum checks passed. Isolated slip
errors after one second were 0.0261703, 0.0133083 and 0.0067104 m/s.
Run `cargo test -p physz-core channel:: --lib -- --nocapture`.
Keep experimental pending independent review and physical validation
in 2027 Q1 by channel maintainers. Revert to prescribed loads on failure.

## 2026-12-21 · F77 SCALE-4 · Vertical channel coupling v1

At 75d6e23 the heave and channel solvers evolve independently.
[Chentanez and Müller, SCA 2010](https://matthias-research.github.io/pages/publications/hfFluid.pdf)
use shallow water with separate solid and detail stages. Here test a
simpler one-dimensional operator split. Use local hydrostatic heave,
transport over displaced levels and restore actual water inventory by
applying only flux increments. Recompute the final level by volume closure.
No code or calibration data imported. This approximation ignores lateral
blockage, slamming, drag and jets. It cannot predict impact wave heights.

Require 1e-10 m³ volume closure, 1e-8 N·s vertical impulse balance and
symmetric neighboring elevation during centered immersion over 60 ticks.
Compare one cell with isolated heave and the empty channel with advance.
Reject contact, overtopping and unstable steps before publication.

At 7adc08b the nine-column fixture retained 18 m³ over 60 ticks at
120 Hz. The computed neighboring rise was 0.01204337 m and summed
vertical reaction was -199.52266 N·s. These are regression observations,
not measured data. Reproduce via `cargo test -p physz-core guided_
--lib -- --nocapture`. Keep experimental. Channel maintainers revisit
in 2027 Q1 after independent review and physical data comparison.
Use the separate heave and channel solvers to disable coupling.

## 2026-12-21 · F77 SCALE-4 · Guided inelastic bed v1

Baseline 905af33 rejects bed contact. Stewart and Trinkle (1996),
[International Journal for Numerical Methods in Engineering](https://onlinelibrary.wiley.com/doi/abs/10.1002/%28SICI%291097-0207%2819960815%2939%3A15%3C2673%3A%3AAID-NME972%3E3.0.CO%3B2-I),
address general nonpenetration with inelastic contact. Here restrict to a
single vertical unilateral constraint per sphere. Project a descending
endpoint to the bed and cancel closing velocity after buoyancy and gravity.
Reject unresolved interior turnarounds. No friction, bounce, exact impact
time or deforming bed. No external code imported.

Require a fully submerged body of twice displaced mass to stay supported
for 120 ticks with zero motion and support equal to weight minus buoyancy
within 1e-8 N·s per tick. Check first contact momentum, release with rising
water and unchanged rejection through the original API.

At f195520 `cargo test -p physz-core guided_bed_support --lib`
passed first contact, sustained support and release controls. Retain the
opt-in projection as experimental. Use guided to reject contact instead.
Hydrostatics maintainers revisit in 2027 Q1 pending independent review,
measured trajectories, timestep sensitivity and correction screening.

## 2026-12-21 · F78 SCALE-5 · Guided channel profile v1

At 912c1a2 freeze five consecutive guided bed steps without warmup,
then reconstruct and replay all five. Radius 0.2 m, wet depth 2 m,
column length 1 m, width 1 m per sphere, 4 m rim. Moving rows enter
at -1 m/s from 3 mm above water. Others rest on the bed. Require
unique mass tags and fixed guide coordinates in order, matching replay
checksums, volume error <= 1e-10 m³ and vertical balance error <= 1e-9 N·s
per resident sphere on aggregate. Time calls only, including allocation,
excluding verification. Measure whole-process peak RSS including replay.

[Raw guided runs](../../benchmarks/results/channel-profile-v1-053e9c6.json)
at 053e9c6 passed the six cases on one native CPU thread. Build with
`cargo build --release --locked -p physz-core --example channel-profile`.
Run `/usr/bin/time -l target/release/examples/channel-profile rust-cpu N COLUMNS STRIDE HZ`.
All resident spheres are active in the solver. Moving counts exclude
resting spheres. Each column contains N/COLUMNS spheres. Every STRIDE-th
sphere starts in motion. Each mass serves as a unique input tag verified
at the original output slot. Five replay checksums matched per case.
The five samples include the first step. Nearest-rank p95 is the maximum.
The harness rejected 1200001 spheres before scene allocation.

At 120 Hz simulated time the all-moving million case took 673720 µs
median, with 163151872 bytes peak process RSS. The all-moving 1.2M
case took 818227 µs median with 196476928 bytes peak. Identical columns
in these cases generate no lateral gradient. The 1.2M stride-3 case
exercises nonuniform displacement. These are guided entries in separate
columns, without body collisions, visible geometry or device transfers.
Five ticks do not establish sustained rates or settling. No real-time,
GPU or distributed speedup claim. Revisit on backend or coupling changes.

## 2026-12-21 · F78 SCALE-5 · Parallel guided channel

[Matched traces](../../benchmarks/results/channel-profile-v1-03d7678.json)
use the channel-profile-v1 command with a final thread limit of 1, 4 or 8.
At 03d7678 all 60 tick checksums matched the corresponding serial cases
at 053e9c6 and fresh replay. Per-column vertical motion and volume closure
run in independent contiguous chunks. Reaction sums and lateral transport
retain their original order. No change to the physical model.

| Total | Moving | Median µs at 1 | At 4 | At 8 |
| --- | --- | --- | --- | --- |
| 12000 | 4000 | 8736 | 3750 | 3461 |
| 1000000 | 1000000 | 702959 | 203833 | 111007 |
| 1200000 | 400000 | 867794 | 240637 | 131043 |
| 1200000 | 1200000 | 878017 | 249899 | 131045 |

The new serial path also stages column outputs and its million-body
median exceeds the prior 673720 µs. Compare thread counts within the
same build. Whole-process RSS varies between runs. Five samples cannot
establish sustained throughput. Retain opt-in pending wider replication.

## 2026-12-21 · F77 SCALE-4 · Hydrostatic entry work

Run `cargo test -p physz-core guided_entry_energy --lib -- --nocapture`.
A closed 1 m² column starts with 2 m water depth. An 80 kg sphere of
radius 0.2 m falls from rest at center height 2.5 m. At 0.5 s it is
fully submerged and clear of the bed. For volume V, area A, initial
depth H and final center y, integrate the water first moment over the
raised prism and subtract the submerged sphere. The potential gain is
ρgV(H + V/(2A) − y). Compare that gain plus sphere kinetic energy
with lost sphere potential, without using solver impulses or levels.

At cf51981 the absolute residuals at 30, 60, 120 and 240 Hz were
0.382976, 0.070448, 0.013957 and 0.003807 J respectively. The 0.1%
relative limit is a numerical regression budget for this case. The
reference assumes instantaneous hydrostatic adjustment and omits water
kinetic energy, impact and drag. Physical entry validation remains open.

## 2026-12-21 · F77 SCALE-4 · Sphere entry discrepancy

[Aristoff et al., Physics of Fluids 22, 032102 (2010), Figs. 3–4](https://thales.mit.edu/bush/wp-content/uploads/2012/04/Aristoff-PoF.pdf#page=4)
report mean center trajectories for cavity-forming spheres. Read the
markers near 60 ms against the axes, ignoring fitted lines. These are
approximate manual readings, without raw samples or uncertainty bounds.
No figures or source code are redistributed.

Run `cargo test -p physz-core guided_aristoff --lib -- --nocapture`.
Start at first touch with radius 12.7 mm and speed 2.17 m/s. Interpolate
both the center crossing of the undisturbed surface and the observation
60 ms later. Assume 0.4 m fill in a 0.3 × 0.5 m closed column, water
density 1000 kg/m³ and gravity 9.81 m/s². Fill is a modeling assumption.

| Density ratio | Approximate depth (cm) | Guided v1 at 2 kHz (cm) |
| --- | --- | --- |
| 0.86 | 7.3 | 13.07 |
| 1.14 | 8.4 | 13.57 |
| 2.30 | 10.8 | 14.36 |
| 7.86 | 14.2 | 14.90 |

At 1f2883 doubling 1 kHz changed each depth by less than 0.00002 cm.
All central estimates overshoot. The regression guard permits 0.01 cm
rounding margin on baseline absolute errors. This is numerical bookkeeping,
not experimental precision. Hydrostatics omit fluid inertia, drag and
cavitation or air entrainment. This comparison cannot isolate their effects.
Keep physical acceptance open. Channel maintainers should compare added
mass and drag models on independent trajectories before promotion in the
next review (2027 Q1). No solver change.

## 2026-12-21 · F77 SCALE-4 · Cavity pressure comparison

At 97e6127 rerun the preceding Rust test. Following
[Aristoff et al., equations 2–4 and Fig. 4](https://thales.mit.edu/bush/wp-content/uploads/2012/04/Aristoff-PoF.pdf#page=5),
assume an air cavity attached at the equator and constant coefficients
during descent. Integrate the depth-dependent pressure and signed
quadratic resistance by explicit midpoint. Use the paper's plotted
coefficients as switches. This comparison uses an alternative initial
condition at center crossing, conserving downward momentum when a
stationary fluid mass is picked up instantly, v = 2.17 D/(D + Cm).
That assumption differs from their equation 8. The added-mass switch
changes both crossing speed and subsequent inertia. The comparison
does not identify those effects separately. The early force sensitivity
reported in [The water entry of a sphere in a jet](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/abs/water-entry-of-a-sphere-in-a-jet/B0B55BB4F28679B93BDB2952188B741C)
motivates testing entry conditions separately. Its jet configuration
provides no validation for these coefficients in still water.

Depth in cm at 60 ms, 2 kHz. All four alternatives include cavity pressure.
The 1 kHz and 2 kHz estimates differ by less than 0.01 cm per case.

| D | Approx. measured | Guided | Pressure only | + Cm 0.25 | + Cd 0.07 | Both |
| --- | --- | --- | --- | --- | --- | --- |
| 0.86 | 7.3 | 13.07 | 8.961 | 7.701 | 7.939 | 7.125 |
| 1.14 | 8.4 | 13.57 | 10.247 | 8.918 | 9.303 | 8.330 |
| 2.30 | 10.8 | 14.36 | 12.420 | 11.371 | 11.772 | 10.878 |
| 7.86 | 14.2 | 14.90 | 14.069 | 13.653 | 13.829 | 13.434 |

Keep test-only. Both terms reduce absolute error for three central
estimates and increase it for steel by about 0.07 cm relative to guided.
Plot resolution limits this comparison. The source trajectories informed
the coefficients. No independent validation, cavity closure, reaction
transfer or post-pinch model. No imported code. Channel maintainers
revisit in 2027 Q1 with independent crossing velocities and trajectories.

## 2026-12-21 · F77 SCALE-4 · Independent small sphere check

[Billa, Tropea and Mahapatra, arXiv:2509.03928v1, Table I and Fig. 15(f)](https://arxiv.org/pdf/2509.03928v1#page=29)
show repeated superhydrophobic sphere entries. Read approximate downward
depths near three early marker clusters from the plot. No raw coordinates,
figure assets or code imported. With diameter D = 10 mm, density ratio
1.12, Re = 31500 and kinematic viscosity 0.89 mm²/s, infer impact speed
U = 2.8035 m/s. Keep Cm = 0.25 and Cd = 0.07 from the prior comparison.
Run the same guided_aristoff_entry test at 57f064b. Time units are D/U,
depth units are D. Assume the plot origin coincides with center crossing
and perturb elapsed time by half a unit either way as a sensitivity check.

| Time | Approx. plot | Earlier | Nominal | Later |
| --- | --- | --- | --- | --- |
| 3 | 2.7 | 1.957 | 2.321 | 2.674 |
| 6 | 3.8 | 3.953 | 4.236 | 4.503 |
| 9 | 4.9 | 5.402 | 5.581 | 5.742 |

The early underestimate becomes an overestimate. Even the earlier sample
at time 9 overshoots by about half a diameter. Doubling midpoint steps
from 120 to 240 changes each depth by less than 0.001 D. The 0.7 D
regression ceiling rounds up the largest nominal discrepancy. It is not
a physical tolerance. The offset sweep is not a confidence interval.
Pinch-off timing for each repeat and measurement errors remain unresolved.
Keep test-only pending raw trajectory and cavity timing review by channel
maintainers in 2027 Q1.

## 2026-12-21 · F86 · Matched entry traces

[Raw test output and guest build](../../benchmarks/results/entry-v1-d441b2d.txt)
at d441b2d. Reproduce with `cargo test -p physz-core guided_aristoff_entry --lib -- --nocapture`.
The versioned Rust test fixes both datasets described above. For Billa
the guided solver uses the same assumed basin as the Aristoff run.
It starts at first touch and interpolates center crossing. The alternative
starts at that crossing with the assumed impulse. Both use the same
incident speed, radius, density ratio, elapsed times and coordinate sign.
Guided depth changes by less than 0.001 D between 2 and 4 kHz.

| Time | Plot estimate | Guided at 4 kHz | Cavity at 240 steps | Smaller nominal absolute error |
| --- | --- | --- | --- | --- |
| 3 | 2.7 | 3.025 | 2.321 | Guided |
| 6 | 3.8 | 6.061 | 4.236 | Cavity |
| 9 | 4.9 | 9.110 | 5.581 | Cavity |

All depths use sphere diameters. The first ranking differs by only
0.054 D in absolute error and is sensitive to plot reading and timing.
Keep the existing runtime. Uncertainty, independent review, coupled
reaction accounting and matched resource measurements remain open.

## 2026-12-21 · F41 · SDK interval energy

[Raw relative errors](../../benchmarks/results/sdk-water-intervals-v1-38e5697.txt)
at 38e5697 on gumpbox-dev. Run `node benchmarks/sdk.ts` after the SDK
build. The log labels give heater watts then whether the table is the
1.01325 bar holdout. False denotes the NIST saturation fixture. Traverse
in cooling order at zero watts and heating order at 1000 W with 1 kg
liquid and 0 °C air. Locate first arrival by bisection from the liquid
side. Integrate reported net power by trapezoids over the complete
interval and compare with tabulated enthalpy differences. Refining
256 to 512 panels changes each integral by less than 0.001%.
Maximum absolute discrepancies were 0.01074% for nine fixed-pressure
intervals and 0.06035% for four saturation intervals across both directions.
These are property checks. Apparatus validation and independent review
remain open. The default water@1 strict release failure remains in force.

## 2026-12-21 · F84 · Complete station diagnostics

At 55fad36 run `node benchmarks/world.ts --require-solar-closure`.
Extend the previous paired protocol to NOAA SURFRAD
[Table Mountain](https://gml.noaa.gov/aftp/data/radiation/surfrad/Boulder_CO/2023/tbl23173.dat),
[Desert Rock](https://gml.noaa.gov/aftp/data/radiation/surfrad/dra/2023/dra23356.dat)
and [Goodwin Creek](https://gml.noaa.gov/aftp/data/radiation/surfrad/gwn/2023/gwn23356.dat).
Match columns 5, 6, 9, 10 and 13–16 against all 147 existing rows,
then retain column 8 and columns 5, 6, 11, 12, 33 and 34 separately.
The [seven-case report](../../benchmarks/results/surfrad-closure-v1-55fad36.json)
bounds angle substitution below 0.452 W/m² and net reconstruction error
below 0.461 W/m². The June bias failures persist with station angles.
No calibration correction is justified from these shared inputs.

## 2026-12-21 · F50 · Linear radius changes

Baseline 5eee14c skips the sweep on radius changes. A sphere moving
from −0.2 to +0.2 m across a stationary free vertex while growing from
0.08 to 0.12 m misses both endpoints even with 0.01 m thickness.
[Bridson et al. (2002)](https://graphics.stanford.edu/papers/cloth-sig02/)
motivate continuous cloth collision checks. The following reduction
is derived here for a single point. No external code was imported.

For positive linear radius r(t) and linear relative position p(t),
scale the path by r(1)/r(t). This maps contact to a fixed sphere of
radius r(1). The transformed segment starts at p(0)r(1)/r(0) and ends
at p(1). Its parameter t r(1)/r(t) increases strictly. Entry normals
and the final tangent-plane correction are preserved. Keep the original
fixed-radius call for equal radii. Reject unrepresentable scale factors.

At 8fcb84e Rust, C and WASM ran the [nine cases](../../benchmarks/fixtures/sweep-radius-v1.txt)
with 1e-12 m absolute tolerance and rejection controls. The oblique case
has entry normal (−0.8, 0.6, 0) and final normal deficit 4.48 m.
The SDK exercises both directions in one substep. Replay revision 6
with the baseline checkout. Keep revision 7 experimental pending
independent review and timing by fabric maintainers in 2027 Q1.
Initial overlap remains discrete. No triangle, curved-path or friction
validation follows from these controls.

## 2026-12-21 · F50 · Relative friction

At e9a75ef cloth revision 7 multiplied all contact velocity components
by 1 − μ. That attenuates normal motion and cannot transport a resting
vertex with a moving surface. For revision 8 use the relative position
projection approach in [Macklin et al., Unified Particle Physics for
Real-Time Applications](https://mmacklin.com/uppfrta_preprint.pdf#page=7).
Use one illustrative coefficient for sticking and sliding. No code imported.

In each contact projection subtract prescribed sphere translation from
free vertex displacement, project the result into the tangent plane and
oppose slip up to μ times the normal correction magnitude. For a newly
introduced sphere assume zero translation. Fabric damping remains separate.
The [eight controls](../../benchmarks/fixtures/friction-v1.txt) use metres,
including a 3–4–5 tangential slide limited to one metre. Require 1e-12 m
absolute agreement through Rust, WASM and C. At d43109b these checks and
both directions of SDK transport passed. Replay old scenes at e9a75ef.
Keep experimental pending independent review by fabric maintainers in
2027 Q1. No rotating collider, reciprocal sphere impulse, measured fabric
coefficients or iteration-independent friction claim.

## 2026-12-21 · F50 · Surface depth

Revision 8 at 6b0ee2d reports only vertex depth. Revision 9 adds
`surfacePenetrationM` and `surfaceOverlapSeconds`. The Playground
uses surface depth. The aggregate overlap clock includes both metrics.
For each triangle relative to the sphere, test the projected origin
against all three oriented half-planes and minimize over its three
closed segments. Include plane distance only for an interior projection
on a nondegenerate face. Clamp effective radius minus minimum distance
at zero. Compare the [point-triangle distance problem](https://github.com/davideberly/GeometricTools/blob/master/GTE/Mathematics/DistPointTriangle.h).
Independent implementation, no third-party code imported.

At 56d70f0 the [eight geometry controls](../../benchmarks/fixtures/surface-depth-v1.txt)
passed Rust, C and WASM within 1e-12 m for valid rows. A pinned
0.6 m grid with effective radius 0.06 m and center offset 0.04 m
registers 0.02 m for two ticks while vertex depth stays zero. Removing
the sphere clears the clock. This measures endpoint penetration only.
No change to response, swept face detection or self-contact. Revisit
cost and independent geometry checks with fabric maintainers in 2027 Q1.

## 2026-12-21 · F50 · Interior sweep

Revision 9 (73ed81b) only observes endpoint depth. A 0.06 m effective
sphere crossing a free 0.6 m grid from −0.1 m to +0.1 m through a face
centroid misses all vertices and both endpoints. Revision 10 tracks the
initial interior projection using fixed barycentric weights b. Distribute
its swept correction by inverse mass w using wᵢbᵢ / Σ(wⱼbⱼ²), following
the constraint gradient approach in [Müller et al., Position Based Dynamics](https://www.sciencedirect.com/science/article/pii/S1047320307000065).
No code imported. The sphere remains prescribed.

At d8220a6 the deformed plane left 0.00119 m penetration. Recompute
endpoint projection up to four times after a nonzero sweep. Unconditional
refinement at 31218ac broke the vertex crossing control. Restricting
it to active interior sweeps at 64252bb restored the suite. Check the
[five rows](../../benchmarks/fixtures/face-sweep-v1.txt) across Rust, C and
WASM to 1e-12 m, plus SDK travel in both directions. Inputs are radii,
three inverse masses and two sphere-relative XYZ vertex triples in metres.
Keep experimental. An initially exterior projection, edge crossing or
a changing nearest point can still miss. No claim of complete continuous
collision detection. Replay revision 9 at 73ed81b. Fabric maintainers
revisit mesh refinement, timing and independent validation in 2027 Q1.

The stricter surface test at 1cda7d7 exposed 3.3143e-6 m remaining
after the tracked material point cleared the sphere. At 15cf19b retain
endpoint contact when both projections are interior even if that point
has separated. Both free patch directions now meet the 1e-6 m bound.
Rust also checks one fixed vertex and a 0.2 m lateral component during
a 4 m normal crossing. General oblique sliding across faces remains open.

## 2026-12-21 · F50 · Shared edge

Baseline a541da9 rejected every nonpositive barycentric weight, so
both faces could discard a shared edge. Following the contact coverage
concern in [Bridson et al.](https://visionsystems.stanford.edu/papers/cloth-sig02/),
extend the preceding material-point control to the common diagonal.
Snap dimensionless weights within 32 machine epsilons of zero and
renormalize. Leave a single positive weight to the vertex sweep.
The second triangle sees the first correction in its endpoint positions.
No external code imported.

At d0835f0 the [expanded geometry rows](../../benchmarks/fixtures/face-sweep-v1.txt)
passed Rust, C and WASM. Run `node benchmarks/cloth.ts` after SDK build.
On the 0.6 m patch with 0.06 m effective radius, signed midpoint travel
was 0.16435553575439676 m in both directions and 0.16440614063315145 m
with reversed triangle order. All four endpoint residuals were zero.
The 0.1 mm spread limit is a regression ceiling selected after observing
the 0.0506 mm difference. Sequential constraints remain order dependent.
This control does not cover exterior approaches, changing closest points
or near-degenerate geometry. Replay revision 10 at a541da9. Fabric
maintainers revisit order sensitivity and timing in 2027 Q1.

## 2026-12-21 · F47 · Canonical face order

At a8ffe4e reversing the triangle list changed shared edge travel by
0.0506 mm. Sequential constraint updates can depend on traversal order
(see [Bender et al., position based dynamics survey](https://mmacklin.com/2017-EG-CourseNotes.pdf)).
Freeze one traversal before assembling masses, constraints and adjacency.
Rotate each oriented triangle to its lowest vertex ID and sort triples
lexicographically. Keep winding and caller arrays intact. No imported code.

At 6cd1064 [seven rows](../../benchmarks/fixtures/cloth-faces-v1.txt)
passed Rust, native C and SDK WASM. Input words are vertex count then
oriented index triples. Output omits the count. C checks short buffers
and unchanged output on rejection. SDK revision 12 uses the result in
recording identity. Reversing the list and cyclically rotating every
triangle reproduced four complete 60-tick traces with wind, still air
and a moving cape. Edge travel matched exactly under reversal in each
direction. Run `node benchmarks/cloth.ts` after SDK build and `bun run native`.

This fixes input order for a sequential solver. Reindexing vertices,
reversing winding and reordering seams are outside the equivalence.
SDK mass and constraint assembly remain migration work. Replay revision
11 with a8ffe4e. Fabric maintainers revisit cost and independent mesh
checks in 2027 Q1.

## 2026-12-21 · F47 · Shared sheet mass

At 7d30b43 only the SDK accumulated triangle masses. Revision 13 retains
the area-density law and equal vertex shares described by
[Baraff and Witkin, Large Steps in Cloth Simulation](https://viterbi-web.usc.edu/~jbarbic/cs599-s10/cloth/baraff-witkin98.pdf#page=3).
Rust now owns assembly and rejection. No code imported. The Rust norm
may round differently from Math.hypot. Replay revision 12 at 7d30b43.

At 2b23c12 [eight controls](../../benchmarks/fixtures/cloth-mass-v1.txt)
passed Rust, native C and SDK WASM. The unit square at 6 kg/m²
assigns 1, 2, 2 and 1 kg. The translated vertical triangle at 1 kg/m²
has area 6 m² and assigns 2 kg per vertex. The native short-buffer
control preserves caller output. Run the candidate suite. These checks
do not establish measured material properties. Fabric maintainers revisit
calibration, timing and constraint assembly in 2027 Q1.

## 2026-12-21 · F48 · Rust distance pass

Revision 14 (1f7b91c) moves the ordered projection from SDK revision 13
(8732d49) into Rust. The method follows [Müller et al., Position Based
Dynamics](https://www.sciencedirect.com/science/article/pii/S1047320307000065).
The coincident-point +Z fallback is a local convention. The SDK still
assembles constraints, searches for contacts and advances the simulation.

Ten [shared cases](../../benchmarks/fixtures/cloth-project-v1.txt) require
exact outputs or rejection, including unequal masses, pins, seams and
an invalid second row. Rust and Math.hypot can round differently on
general trajectories. These checks establish neither convergence nor
fabric calibration. Fabric maintainers should revisit mesh refinement
in Q1 2027. For a regression, restore the matching SDK and core at 8732d49.

## 2026-12-21 · F80 · Solar timing sensitivity

Run `node benchmarks/world.ts --solar-timing` after the SDK build.
At 737f1e8 on gumpbox-dev, the [paired results](../../benchmarks/results/solar-timing-v1-737f1e8.jsonl)
cover 342 accepted samples across seven site-days. Shift only the solar
geometry window by −60 or +60 seconds. Preserve its duration, the station
components, measured global irradiance and quality mask. Each 1 m² surface
receives a one-second step, so incident joules are numerically equal to
mean W/m². Bias is predicted minus measured global irradiance.

Even the smaller absolute bias among the two shifts and the original
exceeds 20 W/m² for dra173 (21.757), dra180 (20.361) and gwn173 (20.323).
Retain the original window and failed verdict. The test cannot identify
sensor synchronization or calibration errors. Reopen with independently
documented instrument timing and calibration before changing the model.

## 2026-12-21 · F53 · Shared thermal balance

At 3a76519 the thermal crate takes over the existing SDK equations
from 8a65b88. Keep the same arithmetic and replay revision. With 1 kg
dry fabric, 0.25 kg retained at 20 °C, capacity 0.5 kg/kg and 1 kg rain,
0.25 kg enters and 0.75 kg runs off. Of 835360 J, heating consumes
271360 J and evaporation consumes 564000 J. Expect 0.25 kg retained
at 100 °C and no unused energy. Check this exact case in Rust, native C
and WASM. Retain illustrative coefficients pending material measurements.
This control supplies no ignition or damage evidence. Revisit at the
next fabric review and restore the previous SDK with its bindings if
replay changes.

## 2026-12-21 · F54 · Incident exposure

Search of NIST publications for cotton fabric cone calorimetry, ignition
delay and areal density located [Figure 28 and Table 5](https://tsapps.nist.gov/publication/get_pdf.cfm?pub_id=100978#page=41).
The tested cotton was 0.41 kg/m². The report distinguishes rear heat
loss conditions and piloted ignition. The illustrative SDK cotton is
0.18 kg/m². Defer transferring ignition parameters. Require matched
construction, conditioning, backing, pilot and exposure history plus
independent validation before adopting a transition. Damage needs its
own observable and evidence. Revisit when matching measurements arrive.

At 17fb4e3 the Rust integral replaces the single product in d3bceff.
The control applies 1500 W/m² for 10 s, zero for 5 s and 3000 W/m² for
10 s. Require cumulative 15000, 15000 and 45000 J/m². Constant 1500 W/m²
for 30 s gives the same final exposure with different timing. Neither
case determines absorbed energy or ignition. Preserve the input pairs
for replay. Revert bindings and core together if scalar results change.

## 2026-12-21 · F64 · Peak at repeated impact

At 70087f0 a second impulse of 1 N·s after 12 ticks of recovery from
36 N·s reported a peak of zero despite 0.038906520242109104 m residual
compression. Both strikes use the same location on the 35 kg bag.
Include the initial sample in the new maximum. This changes the reported
observable and bag replay revision only. The integrator, calibration
and trajectories are unchanged. The model has one indentation coordinate
and cannot resolve simultaneous dents at distinct locations.

## 2026-12-21 · F82 and F83 · Simultaneous routing and detachment

REGION-4 and REGION-5 use a synthetic rectangular reach with 800 m³ of
fresh water, 100 m length, 4 m width and Manning n of 0.05. At 1 Hz,
lower one endpoint by 1 m during the first flow step. Run both command
orders. A prescribed grade control and a separate 50-digit decimal
calculation give the same integer outlet masses. For remaining mass M
in mg, use A = M / 10¹¹, R = A / (4 + A/2) and transfer
round(M R^(2/3) sqrt(drop / 100) / 5) mg. Subtract the rounded transfer
before recomputing the next section. A 2 m drop transfers 22,627,416,998 mg.
Lowering the inlet gives a 1 m drop and another 15,398,408,381 mg.
Lowering the outlet gives a 3 m drop and another 26,670,825,672 mg.
Require exact conservation, cumulative outlet mass and replay in all four
runs. This checks coupling order under prescribed geometry. Field
validation of channel hydraulics and slope failure remains open.

## 2026-12-21 · F82 · Recession convergence

Before running, prescribe a uniform 80 m reach, width 4 m, initial depth
2 m, grade 0.01 and n = 0.05. Shut off inflow at t = 0. No lateral flux.
Compare 5, 10, 20 and 40 cells at 1, 2, 4 and 8 Hz respectively.
Require exact mg closure every tick, decreasing maximum absolute cumulative
outflow error at 40, 50 and 60 s and under 3% of initial storage on the
finest grid. This numerical criterion does not establish field accuracy.

Use the [scalar rarefaction construction](https://www.clawpack.org/riemann_book/html/Nonconvex_scalar.html)
with the rectangular discharge Q(A) above. The leading characteristic
reaches the outlet at 80/Q'(8) = 30 s. Thereafter solve t Q'(A) = 80
by bisection on [0,8]. Integrating the fan gives remaining storage
80 A − t Q(A). A separate 40-digit decimal calculation gives cumulative
outflows 560.196536491, 588.310863396 and 602.690648395 m³.
The [compound flume](https://doi.org/10.57745/RMMZY7) includes floodplain
exchange. The [Bari experiment](https://www.iahr.org/library/infor?pid=10828)
describes discharge estimation from stage. Neither abstract establishes a
matched pair of measured boundary fluxes for this case.

The original four-grid run missed the 19.2 m³ limit at 40 cells
(20.003811 m³). Keep that failure and extend to 80 cells at 16 Hz
with the same bound and checkpoints. This is a follow-up resolution
study, not a pass for the original 40-cell target.

On gumpbox-dev the [Rust ledger test](../../packages/core/tests/channel.rs)
measured maximum absolute errors of 77.031341, 50.642184, 32.296168,
20.003811 and 12.061318 m³ respectively. All 1,860 ticks conserved
640,000,000,000 mg. Only 80 cells passed the volume threshold among
tested grids. Retain the solver and rerun after changes to discharge,
rounding or reach scheduling. A measured hydrograph remains required.

## 2026-12-21 · F81 · Coupled wind refinement

Baseline af8868e. Extend the two-tick stand velocity control to ten
one-second periods with no additional rain. Keep the same two 2 m stems,
1 Hz mode, damping ratio 0.08 and initial 2 m/s wind. Sample both X
deflections and air momentum at 60 Hz from 60, 120 and 240 Hz fixed runs.
Require exact total X momentum 2,000,000 µN·s every tick, finite deflections
within the existing 10% height domain and identical trajectories with tree
reporting toggled at 60 Hz. Require decreasing adjacent-grid maximum absolute
differences for both displacement and air momentum, with the finer pair
below 0.1 mm and 10,000 µN·s respectively. These numerical thresholds
resolve 0.005% of height and 0.5% of initial momentum. No material fitting.

On gumpbox-dev, maximum displacement differences were 8.636e-8 m
(60/120 Hz) and 7.013e-8 m (120/240 Hz). Air momentum differences
were 20 and 10 µN·s. All 4,800 updates preserved the signed total.
The 600 matched samples at 60 Hz agreed exactly with and without detailed
reporting. Retain the model for this synthetic domain. A ten-cycle test
does not establish asymptotic convergence, gust response or field accuracy.
Repeat after changes to the drag law, sway integration or ledger resolution.

## 2026-12-21 · F84 · Opposing stands

At dc62182 prescribe two isolated copies of the F81 two-tree stand with
initial air velocities +2 and −2 m/s along X. Use disjoint parcels and
owners, a 60 Hz clock, zero rain and one 1 Hz sway period. Before running,
require exact state agreement at each tick under reversed submission,
equal and opposite X displacement and velocity within 1e-12 SI, nonzero
first response and separate signed momentum totals of ±2,000,000 µN·s.
Reject a missing second stand or duplicate first stand before publication.
Replay each ordering separately. This symmetry check excludes transport
between stands and does not estimate wake interactions.

On gumpbox-dev, all 60 paired states agreed and both recordings replayed.
Both invalid batches left the initial frame and recording intact. Retain
the existing scheduling order and repeat when stand membership or
per-anchor feedback changes.

## 2026-12-21 · F84 · Regional scale

At b02dce1 extend the concurrent inventory control with 4096 on each
axis. Keep its six ticks, reference limits, owner transfers and replay.
Cycle a host view through zero, ceil(rocks/2) and all spheres twice by
clipping at x < count metres. Require exact counts, unchanged frames
against an unread world and unchanged replay. Report six-step elapsed
time for the unread world, separate overlap query time and cumulative
process peak RSS. These single-run diagnostics exclude rendering and
carry no throughput threshold.

On gumpbox-dev with Node 26.14.0, run
`node benchmarks/world.ts --regional-scale` after building the workspace.
All 16 combinations passed 96 paired frames and replay. Regional rows
give tree shares, spheres, step ms, query ms and peak KiB respectively.

| Tree shares | Spheres | Six steps (ms) | Six queries (ms) | Peak (KiB) |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 4096 | 66.04 | 61.16 | 381120 |
| 4096 | 1 | 13.46 | 0.04 | 709904 |
| 4096 | 4096 | 90.32 | 60.29 | 731552 |

Peak includes prior cases and replay. The host filters already published
positions. This does not measure renderer culling, tree rigid bodies,
dense collisions, distributed processing or sustained real-time capacity.

## 2026-12-21 · F78 · Frame capture

[Five runs per revision](../../benchmarks/results/world-v2-step-v3-1533b7c.json)
on gumpbox-dev with Node 26.14.0, baseline first. Run
`node benchmarks/world-profile.ts flight 4096 120` in fresh processes.
The CPU profile implicated frame capture. The SDK now preallocates the
snapshot array and copies finite numbers directly. The Rust flight solver
is unchanged. The framework regression checks later mutation, signed zero,
nonfinite rejection, rollback and reset.

Median of the five process p95 values fell from 10.54 ms at be4bbc4
(range 9.81–10.83) to 7.47 ms at 1533b7c (6.81–8.55). All ten final
replays matched with zero measured vertical residual. One candidate
run exceeded 8.33 ms. Thirty measured steps per process cannot establish
sustained 120 Hz. This excludes rendering, contacts and native hosts.

## 2026-12-21 · F78 · Ten-second World profiles

[Measurements](../../benchmarks/results/world-v2-step-v3-1f288f5.json)
at 1f288f5 on gumpbox-dev, Node 26.14.0. Run the [World step profile](../../benchmarks/README.md#f74--world-step-v3)
with 4096 bodies and `--sustained`. One fresh process per row, in order.

| Mode | Hz | Steps | p95 ms | p99 ms | Worst ms | Over budget |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Flight | 120 | 1200 | 7.22 | 10.29 | 17.82 | 25 |
| Flight | 60 | 600 | 6.74 | 10.20 | 12.20 | 0 |
| Flight | 30 | 300 | 8.23 | 9.04 | 13.49 | 0 |
| Thermal | 120 | 1200 | 3.44 | 3.92 | 6.17 | 0 |
| Thermal | 60 | 600 | 4.11 | 5.04 | 7.65 | 0 |
| Thermal | 30 | 300 | 4.13 | 4.74 | 5.74 | 0 |

All final replays matched. Maximum final residuals were below 2.22e-12 m
and 8.53e-13 K. The 120 Hz flight run passed p95 but exceeded the step
budget in 2.08% of samples. These isolated back-to-back steps exclude
rendering, scheduling delays between steps and interaction between bodies
in flight. Overruns do not count dropped presentation frames.

## 2026-12-21 · F76 / F78 · Uneven island scheduling

At 52f26ff static striping assigns every active chain to the same lane
when the activation stride is a multiple of four. Compare dynamic dispatch
with the same Rust normal equations, input ordering and output sort.
Repeat island profile v1 at width 12 with four lanes and strides 0, 1,
4 and 16. Require the original 1e-8 m/s bound, complete unique ownership,
and exact inbox equality with one lane on mixed chains. Report the
all-active and quiet controls alongside both skewed cases. Reject any
partial publication on solver failure.

[Raw times and process RSS](../../benchmarks/results/island-dispatch-v1-54039ef.json)
on gumpbox-dev, Darwin arm64, 8 virtual CPUs, rustc 1.99.1 release.
Use the island profile v1 command with one warmup and seven measurements
per process. Round one ran all baseline cases before the candidate.
Round two ran the candidate first immediately before each baseline.

| Activation stride | Baseline median µs (rounds 1 / 2) | Candidate median µs (rounds 1 / 2) |
| --- | ---: | ---: |
| 0 (quiet) | 11302 / 5748 | 5351 / 5564 |
| 1 (all) | 21655 / 17509 | 17755 / 17272 |
| 4 | 17716 / 16672 | 8164 / 8313 |
| 16 | 8125 / 8269 | 5779 / 6194 |

At 54039ef the stride-four median roughly halved in both rounds.
The quiet baseline varied substantially. Avoid inferring a uniform
speedup. Maximum speed error stayed below 4.26e-9 m/s. The separate
independent_islands test compares all ordered impulses on 64 chains
against the central solve at thread limits 1, 2, 4 and usize::MAX.
This measures native projection of an existing snapshot. It excludes
integration, the browser runtime, rendering and network exchange.

## 2026-12-21 · F76 · Resident contact step v1

At 3b799ea the host consumes projected impulses. Rechecked the
[Stewart and Trinkle ICRA paper](https://www.cse.lehigh.edu/~trink/Papers/STicra00.pdf)
for impulse stepping. Its frictional formulation is broader than this
experiment. Compose existing frictionless projection and force-free
translation in Rust. No continuous detection, friction or overlap repair.
Before running, require a 1 kg sphere moving at 4 m/s into a touching
3 kg sphere to leave both moving at 1 m/s. At 2 Hz, a stationary 4 kg
sphere initially 0.5 m beyond contact joins on tick two. Require 0.5 m/s
within 1e-9 m/s for all three, conserved momentum within 1e-9 kg m/s,
identical one- and four-thread snapshots and unchanged input on rejection.

On gumpbox-dev, `cargo test --locked -p physz-core --lib resident_contact_step`
passed the registered two-impact sequence and rejected zero frequency,
pair overflow and a late out-of-range center. The thread limits agree
on this single connected group. Keep experimental pending independent
review. Use solve_islands alone to revert to host integration. Recheck
before introducing swept contact or external loads, or in 2027 Q1.

The [serial boundary fixture](../../benchmarks/fixtures/contact-step-v1.txt)
uses hz, pair limit, success flag and input rows. Successful cases append
an equal number of expected output rows. Rust, WASM and C exercise the
same nine cases including unsorted generations and isolated translation.
The JS boundary additionally rejects fractional, negative, overflowing
and NaN limits. The physics and review status are unchanged.

At e059e64 the serial step was separate from World. Revision 15 uses
that same WASM call for translation. On gumpbox-dev the World test
reproduced the two impacts within 1e-8 m/s with the serial 1e-9 m/s
solver tolerance. It also checked independent rotation at 1 rad/s,
thermal exchange, rollback, reset, removal replay and elapsed dispatch.
The validation covers Node with WASM. Browser pacing, continuous collision
detection and field calibration remain open.

## 2026-12-21 · F76 · Common acceleration during contact

At ede0c72 contact requires zero gravity. Rechecked [NASA Glenn ballistic
flight equations](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/ballistic-flight-equations/)
for uniform vertical acceleration in vacuum. A shared acceleration cancels
in relative motion. Project the existing beginning-of-tick contacts and
use the existing flight step once per center. Repeat contact-step-v1 with
a = -2 hz² m/s². Require exact differences of -1 m and -2 hz m/s in y
and vy on successful rows and unchanged input on failure. Compare two
World ticks at 2 Hz against zero gravity shifted by -4.905 t² m and
-9.81 t m/s within 1e-12, retaining the same horizontal motion and replay.
No ground, drag, differing accelerations or continuous impacts.

At 06c511f on gumpbox-dev, `bun run candidate` passed all nine shared
rows in both modes on Rust, C and WASM, plus the World two-tick control
and replay in Node. The first build flagged a test-only Clippy violation,
corrected before the full run. Retain as experimental pending independent
review. Select zero-gravity@1 to restore revision 15. Revisit before
nonuniform loads or terrain coupling, or in 2027 Q1.

## 2026-12-21 · F78 · Staggered contacts

[Measurements](../../benchmarks/results/world-v2-contact-20385e3.json)
on gumpbox-dev at 20385e3. Follow the [contact workload](../../benchmarks/README.md#f74--world-step-v3)
with 4096 spheres, 2048 independent impacts and ten simulated seconds per
rate. Node 26.14.0 used serial WASM in one fresh process per row.

| Hz | Median ms | p95 ms | p99 ms | Worst ms | Over budget |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 30 | 14.05 | 18.54 | 19.96 | 29.53 | 0 / 300 |
| 60 | 13.94 | 18.94 | 21.32 | 29.72 | 119 / 600 |
| 120 | 13.25 | 17.03 | 18.08 | 23.68 | 1196 / 1200 |

All 2109 replay ticks including warmups matched the analytical axial
trajectory. Final snapshots matched and the maximum vertical residual
was below 2.22e-12 m. The 60 and 120 Hz p95 limits failed even before
rendering. Avoid extrapolating to connected piles or between-tick hits.

## 2026-12-21 · F78 · Isolated pair allocation

At 5113187 each independent pair allocates the general seam and reduction
maps. Test fixed storage for one constraint using the same projection and
residual checks, with the general solver handling additional iterations.
Compare ordered worker outputs against solve_resident for mixed masses,
oblique velocities and separating contacts. Retain rejection of degenerate
normals. Repeat the staggered contact protocol against 20385e3 at all
three rates with unchanged trajectory and replay requirements.

[Five candidate runs](../../benchmarks/results/world-v2-contact-88033ea.json)
at 88033ea on gumpbox-dev with Node 26.14.0, using the same 4096 spheres
and serial WASM as the [baseline](#2026-12-21--f78--staggered-contacts).
The first three runs used 30, 60 and 120 Hz in that order. Two further
60 Hz runs checked sensitivity near the threshold.

| Hz | Baseline p95 ms | Candidate p95 ms | Overruns per run |
| ---: | ---: | ---: | --- |
| 30 | 18.54 | 16.33 | 0 / 300 |
| 60 | 18.94 | 16.44, 15.70, 16.30 | 25, 9, 20 of 600 |
| 120 | 17.03 | 16.61 | 1171 / 1200 |

All replay and analytical controls passed. The isolated pair test matched
the general solve. The candidate meets 60 Hz p95 here but missed 54 of
1800 individual deadlines. Retain the allocation change for the experimental
provider. These results do not establish performance for connected piles,
rendering or a paced host. Recheck before changing contact equations.

## 2026-12-21 · F78 · Four-sphere chains

[Recorded runs](../../benchmarks/results/world-v2-chain-f5d1b00.json)
at f5d1b00 on gumpbox-dev, Node 26.14.0 with serial WASM. Follow the
[chain protocol](../../benchmarks/README.md#f74--world-step-v3) with
4096 bodies for ten simulated seconds per rate. Each of the 1024
chains starts with zero axial momentum. Three adjacent contacts form
simultaneously in each chain. The groups arrive at staggered times.

| Hz | Median ms | p95 ms | Worst ms | Over budget |
| ---: | ---: | ---: | ---: | ---: |
| 30 | 12.11 | 15.64 | 17.22 | 0 / 300 |
| 60 | 12.04 | 15.39 | 17.14 | 4 / 600 |
| 120 | 11.88 | 15.51 | 26.16 | 1152 / 1200 |

Across 2109 replay ticks including warmups, the largest measured axial
position and speed errors were below 3.64e-11 m and 5.46e-10 m/s.
Measured axial momentum drift was zero. All final snapshots matched.
The 120 Hz step budget failed. Each rate has one sample process.
The groups are collinear and independent, so these results cannot
establish performance for piles, oblique impacts or rendering.

## 2026-12-21 · F50 · Translating pinned faces

The [Bridson et al. cloth collision study](https://graphics.stanford.edu/papers/cloth-sig02/) motivates testing contacts between discrete samples. At e45c1fa the endpoint diagnostic cannot distinguish a complete passage from a clear miss when both final distances exceed the clearance. The following restricted derivation uses no imported code.

Subtract the translating anchor from both vertex samples. For a fixed unit normal, signed distance varies linearly. Orient the normal toward the starting side. With initial distance d0 at least the clearance r and final oriented distance d1 below r, the clearance plane is reached at (d0 − r)/(d0 − d1). Check barycentric inclusion there. Add (r − d1) along the oriented normal to the predicted endpoint, leaving tangential motion intact. For initial overlap use endpoint inclusion. At zero starting distance choose the outgoing side. Skip degenerate faces.

The correction is a unilateral projection without a friction or restitution model. It does not cover edge cylinders, rotating or deforming obstacles, moving free faces or global resolution of simultaneous contacts. Keep the option disabled by default. Recheck the two-sided crossing, clear miss, invalid pose and replay controls after contact ordering changes. Disable the option on any regression pending review.

## 2026-12-21 · F50 · Finite translating boundaries

The 6cbc627 face projection misses a vertex 30 mm outside the triangle at a 50 mm clearance. Extend the preceding relative-motion derivation for initially separated points. For each segment, remove the axial component of both endpoint samples. The existing Rust sphere chord calculation on the resulting radial vectors returns the entry fraction and normal projection. Accept that fraction only if the axial coordinate lies within the finite segment. Test the three endpoint balls separately and select the earliest entry among the face, cylinder and ball candidates. A tangent has no inward motion and needs no correction.

The [boundary controls](../../benchmarks/README.md#rounded-pinned-faces) exercise analytical geometry. They do not establish physical material response. Initial boundary overlap, edge-edge sweeps, deforming obstacles and simultaneous contacts across faces remain open. Keep revision 17 for prior replays and disable rounded sweeps if the entry ordering or tangency checks regress.

## 2026-12-21 · F50 · Initial boundary overlap

At 012b2ed the new parallel edge control failed because the sphere sweep skips initial penetration. For a closest point Q on a closed segment and initial vertex P, the segment endpoints lie behind the plane through Q normal to P − Q. Test the opposite corner against that same plane. If it also lies behind, convexity makes Q a closest point on the entire triangle. For positive distance below clearance, project the predicted endpoint along the initial unit normal only as far as needed to reach the offset supporting plane.

This conservative projection can restrict lateral escape around a corner. It does not infer a unique normal at zero separation. Keep the existing face fallback there. The [controls](../../benchmarks/README.md#initial-boundary-overlap) are geometric checks, with no claim of measured material behavior. Revisit after contact ordering changes and revert to 012b2ed for revision 18 replay.

## 2026-12-21 · F50 · Shared contact endpoint

At 4d2bc16, sequential projection left the stationary wedge tip at (10.4, 32.8, 0) mm. The second correction lost 9.6 mm of clearance on the first plane. For each nonzero correction c computed from the same endpoint, set d = ‖c‖ and n = c/d. Minimize half the squared displacement subject to n·x ≥ d for every collected plane. Following the dual coordinate approach of [Hildreth (1957)](https://doi.org/10.1002/nav.3800040113), update each multiplier to max(0, λ + d − n·x) and add its change times n to x. This implementation uses no imported code.

Require maximum multiplier change and maximum violation at most 1e-12 m after a pass. Reject after 128 passes, including feasible but slowly converging systems. The [wedge controls](../../benchmarks/README.md#paired-contact-planes) cover one free vertex against translating pinned faces. A correction may create a contact outside the original set. This is not a global cloth solve. Revisit when adding deforming faces or changing ordering. Revert to 4d2bc16 for revision 19 replay.

## 2026-12-21 · F50 · Secondary pinned contacts

At 1e03f65 the [secondary control](../../benchmarks/README.md#secondary-pinned-contacts) stopped at (20, 35, 0) mm, leaving a 4 mm deficit. Extend the shared endpoint calculation above. For a correction of magnitude d along n detected after displacement s, impose n·x ≥ d + n·s relative to the original prediction. The right side may be negative. In the control it is −2 mm. Dropping that plane would reproduce the miss. Retain earlier planes and rescan the original start to the corrected endpoint.

Allow 16 projection rounds and at most 8192 accumulated planes per vertex, with the existing 128-pass inner limit. These are computational guards. Failure to converge does not prove geometric infeasibility. Retaining tangent planes can overconstrain curved contacts. The controls cover translating pinned faces only. Revisit for deforming obstacles and roll back to 1e03f65 to reproduce revision 20.

## F78 · Reuse validated column levels

Vertical integration already solves the hydrostatic equilibrium at the final sphere positions and rejects overflow. When the subsequent channel step leaves stored depth exactly unchanged, all equilibrium inputs are identical. Reuse that level only in this case. The guided feedback test compares levels against fresh solves with both equal and unequal starting depths. Revert to 31cfb52 if checksums or mass and impulse residuals change.

Run the release channel-profile example with arguments `rust-cpu 1000000 125000 1 120 T` for T = 1 and 8. The VM used an Apple M3 Max virtual CPU, 8 vCPUs, 16 GiB and rustc 1.99.1. Each process measured five steps without warmup and replayed all five. All one million guided spheres were resident, moving and active, with none rendered. Peak RSS from /usr/bin/time -l includes replay.

| Build | Threads | Step samples (µs) | Median (µs) | Peak RSS (bytes) |
|---|---:|---|---:|---:|
| 31cfb52 | 1 | 719387, 700604, 709468, 710055, 709417 | 709468 | 169164800 |
| Reuse | 1 | 543752, 533341, 517002, 516219, 517259 | 517259 | 169181184 |
| 31cfb52 | 8 | 123786, 114665, 115906, 113583, 111532 | 114665 | 122077184 |
| Reuse | 8 | 105238, 106490, 93705, 100709, 95075 | 100709 | 170852352 |

All four runs reported zero volume drift and peak aggregate impulse residual 1.3242015484138392e-8 N·s. Ordered checksums were 1685993558006484255, 9905500302668873258, 3591116124348527826, 15554606109468676322 and 4526708834362210748. Eight-thread peak memory rose in this sample. Repeat before attributing that difference to the change. Every step exceeded 8.33 ms. This guided workload does not establish real-time or unconstrained impact performance.

## F78 · Column allocation repeats

Repeat the preceding million-sphere profile with eight threads, alternating separate release processes in ABBA ABBA order. Each row stores build, process peak RSS in bytes including replay, then five timed steps in microseconds. All 16 processes reproduced the five checksums and residuals above.

The [first comparison](../../benchmarks/results/channel-reserve-rows.txt) reproduced the higher memory peak twice in four d211985 runs. All four 31cfb52 processes peaked near 122 MB. The [second comparison](../../benchmarks/results/channel-reserve-rows2.txt) pairs d211985 with reserved, which allocates the known lengths of the equilibrium output, basin input and motion paths up front. No physical operations changed.

| Second comparison | Median step ms | p95 ms | Worst ms | Peak RSS range MB |
|---|---:|---:|---:|---:|
| d211985 | 77.608 | 87.873 | 88.205 | 121.90–171.00 |
| Reserved | 69.722 | 81.468 | 95.117 | 170.12–170.30 |

Each summary pools 20 steps without warmup. Median averages ranks 10 and 11, p95 uses rank 19. Retain preallocation for the observed median reduction. The slowest step regressed and the high RSS persists. Do not claim memory savings or 120 Hz. Recheck allocator behavior before changing storage ownership.

## F78 · Small column overlap checks

For a zero pair budget, one touching pair rejects the entire input. After validation, scan unordered pairs directly through 16 spheres (the channel profile density limit, at most 120 comparisons). Reuse the existing tangent predicate. Larger groups and requests returning pairs still use the tree. The Rust zero-budget control compares both paths for separated, tangent and intersecting cases across sizes 1–17.

[Paired samples](../../benchmarks/results/channel-direct.txt) follow the preceding eight-thread allocation protocol. Reserved is 4f7560f. Direct uses the small column scan. Across 20 measured ticks each, median latency changed from 91.721 to 63.364 ms, p95 from 96.390 to 75.077 ms and worst from 100.884 to 79.976 ms. All runs matched the five million-sphere control checksums above. Peak process RSS ranged from 121.14 to 170.15 MB for reserved and 170.02 to 170.15 MB for direct. Retain for latency only. The 120 Hz deadline remains unmet.

A separate parity run used 1,200,000 resident spheres in 75,000 columns with stride 7 (171,429 initially moving) at 120 Hz. Both builds matched at 1, 4 and 8 threads including fresh replay. Maximum volume error was 1.1511e-12 m³ and aggregate vertical impulse residual was 2.7987e-7 N·s. Recheck before increasing the cutoff and revert to 4f7560f if parity fails.

## F77 · Offset vertical crossings

At 80db803 two 0.5 m radius spheres at heights 4 and 2 m moving at −12 and +12 m/s in a dry basin at 5 Hz were rejected even at 1.25 m horizontal separation. Their start-centred bounds intersect. With fixed X and Z, squared centre distance equals constant horizontal distance squared plus nonnegative vertical separation squared. Disjoint horizontal disks therefore certify separation throughout the step.

Run `cargo test --locked -p physz-core --lib`. Require both final states to equal isolated runs at 1.25 m and reject at 0 and 1 m. Reject lateral velocity and invalid motion envelopes before relying on the footprint test. The generic motion query is unchanged. At 622d99b a third stationary sphere at height 12 m above the first triggered a false rejection. Its footprint overlapped the first sphere while only the moving pair shared motion bounds. Apply both tests to the same pair in direct and tree queries. Require isolated trajectory agreement with and without the third sphere. The million-sphere profile at 1 and 8 threads retained the five reference checksums. Overlapping bounds for the same pair may still be conservative. Revisit before allowing lateral motion. Revert to 80db803 if a crossing is missed.

### 2026-12-21 · F77 · Co-falling spheres

At e5da2cf the 5 Hz dry test rejected radii 0.5 m at 4 and 6 m falling together at 12 m/s. For constant acceleration the ordered vertical gap is g₀ + Δv t + Δa t²/2. For nonnegative upper-minus-lower velocity and acceleration differences, initial distance is minimal. Expect gaps of 2 and 2.4 m after 0.2 s for upper velocities −12 and −10 m/s. Both pairs matched isolated Rust states exactly. Direct and tree tests preserve initial tangency and conservative rejection when free flight is disabled. Any bed clamp disables the shortcut for the batch. Closing paths may still be over-rejected.

NYU archive search “continuous collision detection trajectory minimum separation Brochu Wang benchmark corrections CCD” revisited [Wang et al., ACM TOG 2021, pp. 3–4](https://cims.nyu.edu/gcl/papers/2021-CCD.pdf#page=3). Their linear trajectory limitation precludes direct use for unequal accelerations. The gap proof is local. No external code or data imported. Independent curved-path validation and performance remain open for the core team in Q1 2027. Revert this exclusion on missed contact.

### 2026-12-21 · F41 · Native interval energy

At 7a5119a the SDK exercised the interval protocol through WASM. The native
thermal suite lacked the same full-interval control. On gumpbox-dev the
direct Rust water@2 run passed all 26 directed intervals with unchanged
fixtures and LAB-1 tolerances. This checks another execution path of the
same solver. It adds no independent physical measurements. The water@1
80–100 °C failure remains a release blocker.

## 2026-12-21 · F80 · Paired solar bias

Baseline 82a86aa. Search NOAA GML for “SURFRAD Desert Rock 2023 calibration global pyranometer component sum errors Goodwin Creek 2023 corrections”. The [network notices](https://gml.noaa.gov/grad/surfrad/) describe a 2017 Desert Rock correction. No applicable 2023 calibration was established. The [processing guide](https://gml.noaa.gov/aftp/data/radiation/surfrad/dra/README_SURFRAD.txt) explains net solar construction in lines 268–277. Net solar plus upwelling (R) can share direct and diffuse inputs with PhysZ (P). Retain measured global (G) as the acceptance reference.

Run `node benchmarks/world.ts` after the SDK build. For the intersection of valid observations compare mean(P − G) with mean(P − R) plus mean(R − G) within 1e-9 W/m². The [paired results](../../benchmarks/results/surfrad-paired-82a86aa.json) cover all 342 retained observations. Signed means and the smallest absolute bias after omitting any one sample are in W/m².

| Case | P − G | P − R | R − G | Minimum after one omission |
|---|---:|---:|---:|---:|
| dra173 | −22.710 | −0.053 | −22.657 | 22.441 |
| dra180 | −21.593 | −0.058 | −21.535 | 21.431 |
| gwn173 | −20.353 | −0.010 | −20.343 | 19.971 |

Only gwn173 changes bias verdict on a single omission, at 17:55, 18:15, 18:20 or 19:35 UTC. Preserve all four readings. Check adjacent minutes and instrument records before attributing a cause. The shared inputs prevent treating P − R as independent validation. No correction or threshold change follows from this diagnostic.

## 2026-12-21 · F80 · Sampling cadence

At a915469 check whether the three June bias failures persist between
fixture timestamps. Obtain NOAA GML daily files from the 2023 directories
for [Table Mountain](https://gml.noaa.gov/aftp/data/radiation/surfrad/Boulder_CO/2023/),
[Desert Rock](https://gml.noaa.gov/aftp/data/radiation/surfrad/dra/2023/)
and [Goodwin Creek](https://gml.noaa.gov/aftp/data/radiation/surfrad/gwn/2023/).
Use tbl23173.dat and both dra and gwn prefixes with 23173.dat, 23180.dat
and 23356.dat. Keep all seven in one directory. After the SDK build run
`SURFRAD_DIR=/path/to/files node benchmarks/world.ts`. Compare the seven
surfrad-minute-v1 records with the [recorded hashes and results](../../benchmarks/results/surfrad-minute-a915469.jsonl).
Verify the surfrad-closure-v1 line still matches the [original report](../../benchmarks/results/surfrad-paired-82a86aa.json)
byte for byte. No network access is required for the standard candidate.

Require matching coordinates, day, timestamps and all 343 sampled input
rows before interpreting the combined report. Apply the existing flags,
nonnegative input rule and preceding-minute integration to the intervening
records too. At 1 Hz on gumpbox-dev, 1,578 additional valid minutes and
342 original minutes gave the following signed biases in W/m².

| Case | Original | Additional only | All valid minutes |
|---|---:|---:|---:|
| dra173 | −22.710 | −23.453 | −23.302 |
| dra180 | −21.593 | −21.732 | −21.703 |
| gwn173 | −20.353 | −19.697 | −19.831 |

Only gwn173 changes sides of the 20 W/m² threshold. Both Desert Rock
failures persist between fixture timestamps. The additional observations
share instruments and weather with the originals. This retrospective
diagnostic cannot change acceptance or establish calibration error.

## F84 · Regional recording size

With schema 2 from 0607b85, run `node benchmarks/world.ts --regional-scale`
after building the SDK. For each independent combination of 1, 16, 128
and 4096 canopy entries and moving rocks, serialize the visible world's
recording, parse it and verify six committed frames. All 16 cases passed
on gumpbox-dev. Keep the matching world definition available to replay.

| Trees | 1 rock | 16 rocks | 128 rocks | 4096 rocks |
|---:|---:|---:|---:|---:|
| 1 | 9077 | 33348 | 215688 | 6748460 |
| 16 | 9377 | 33648 | 215988 | 6748760 |
| 128 | 11617 | 35888 | 218228 | 6751000 |
| 4096 | 94173 | 118444 | 300784 | 6833556 |

Values are uncompressed UTF-8 bytes including configuration, initial
public state and commands. They exclude expected frames and runtime
memory. Trees use canopy shares, rocks have individual motion state.
These measurements do not establish capacity for larger worlds.

## F76 and F84 · Constant coordinates and compressed replay

On 2026-12-21 a University of Maryland search for kd-tree splitting and
degenerate data located [Mount, CMSC 754, lecture 14, p. 5](https://www.cs.umd.edu/class/fall2023/cmsc754/Lects/lect14-kd-tree.pdf#page=5).
These lecture notes describe spread-based splitting. Here we only skip
globally constant coordinates when cycling through median axes. All equal
centres fall back to X. Every node retains the full 3D distance test.
For local and boundary queries, build and traversal use the same axis
sequence. Require exact agreement with brute force for all eight axis
masks and sizes 0 through 64, including insufficient pair budgets.

Run the SDK build then `node benchmarks/world.ts --regional-scale` on
gumpbox-dev with Node 26.14.0. Compare the [9329410 solver with the expanded harness](../../benchmarks/results/regional-recording-v1-9329410.jsonl)
and [axis change](../../benchmarks/results/regional-recording-v1-axes.jsonl).
The 25 combinations matched in raw and gzip byte counts. Each run verified
byte equality after decompression and all six replay frames. At 16,384
trees and 16,384 aligned rocks, level 6 gzip reduced 27,437,612 bytes to
673,704. Six overlap queries totaled 614.15 ms before and 53.07 ms after.
The separate six simulation steps took 380.66 ms after the change.
Peak RSS for the cumulative process rose from 1,365,712 to 1,417,120 KiB.
Single runs on repetitive data cannot establish latency guarantees,
memory improvements or gains for arbitrary 3D scenes. Revert the axis
selection on a missed pair. Compression belongs to the benchmark host.

## 2026-12-21 · F41 · Strict SDK water check

At 837c418 on gumpbox-dev, `bun run water:check` exited 1.
The [four SDK traces and release summary](../../benchmarks/results/water-strict-837c418.jsonl)
show the same failing 80–100 °C interval in both SDK directions
(−0.57034% against ±0.5%). Rust and the standalone TypeScript reference
also rejected water@1. All three paths passed water@2, including the SDK
full-interval control. The candidate passed with the legacy regression
expectation. Rust and WASM share a solver, so these checks add integration
coverage only. Default property acceptance remains open.

## 2026-12-21 · F80 · Station score replay

At 3867abe on gumpbox-dev, `bun run release:check` preserved the paired
closure report byte for byte. The [archived minute fluxes](../../benchmarks/results/solar-release-3867abe.jsonl)
cover all 342 retained station observations. Run
`bun test ./benchmarks/solar-release.test.ts` to rescore them against
the seven fixtures without a simulation. All seven bias and MAE values
reproduced exactly. The three bias failures remain dra173, dra180 and
gwn173. This checks scoring and alignment on the existing sample.
It adds no calibration data or independent model.

## 2026-12-21 · F19, F41, F80, F87 · Release replay

On gumpbox-dev, a clean checkout of bd94c1b with a frozen Bun install passed the candidate stage of `bun run release:check`. The command exited 1. The [unique machine-readable records](../../benchmarks/results/gates-bd94c1b.jsonl) retain the four SDK water traces, station scores, seven timing records, model inventory and final verdict. The 80–100 °C constant-capacity discrepancy persisted across three paths. The variable profile passed. Solar bias still failed dra173, dra180 and gwn173. The inventory covered 49 sources with 15 review groups open and none overdue. This rerun adds no independent observations or scientific approvals. Retain the existing release blocks and repeat after the next model or evidence change.

### F80 · Timing sensitivity in the bd94c1b replay

The first committed extract omitted timing rows. Recovering them from the original release log restored the seven UTC series. The automatic archive reproduced all 14 records after sorting lines. The [score test](../../benchmarks/solar-release.test.ts) independently recomputed zero-offset bias and MAE from 342 observations for both archived builds. The ±60 s columns below are producer diagnostics, in W/m².

| Site-day | −60 s | Original | +60 s |
|---|---:|---:|---:|
| dra173 | −23.674 | −22.710 | −21.757 |
| dra180 | −22.836 | −21.593 | −20.361 |
| gwn173 | −20.323 | −20.353 | −20.388 |

No tested offset brings any of the three failures within ±20 W/m². This does not identify the source of bias. Keep the original timestamps and quality mask. Radiation maintainers should obtain independent instrument evidence before attributing the discrepancy or applying any correction.

## 2026-12-21 · F19, F41, F80, F87 · Combined release replay

The [de2e959 archive](../../benchmarks/results/gates-de2e959.jsonl) contains
42 records from one clean release check. Run
`bun test ./benchmarks/water-release.test.ts ./benchmarks/solar-release.test.ts`
from the repository root to rescore the SDK and station measurements.
Both boiling endpoints and all 26 directed energy intervals passed.
Water@1 still failed the final liquid interval. Station bias still failed
dra173, dra180 and gwn173. All 15 independent review groups remain open.
Replaying the recorded outputs checks scoring consistency only.

### 2026-12-21 · F48–F49 · CLOTH-2 and CLOTH-3 · cloth-predict-v1

Retain the existing free prediction law and move its owner to
[physz-core](../../packages/core/src/fabric.rs). The predictor now participates
in provider configuration identity. Recordings without this key require
the prior build for identity-checked replay.

Source check on 2026-12-21 reviewed NASA Glenn's [Drag Equation](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/drag-equation/),
section “Drag Coefficient”, equation for D. This reference supports the
quadratic scaling check. It supplies no calibration for porous fabric.
For a uniform sheet the existing normal-only law implies a pressure of
0.6 times signed squared relative normal speed in SI units. The cross
product has twice the area and each vertex receives one third of the load.
Treat the effective coefficient as an assumption. No lift, shielding,
turbulence or two-way air coupling is resolved.

On an arm64 VirtualMac2,1 guest, run `bun run sdk` and
`node benchmarks/cloth.ts`. Compare [b38a891](../../benchmarks/results/cloth-b38a.jsonl)
with [the candidate](../../benchmarks/results/cloth-predict-v1.jsonl).
The cape trace digest and both pose records match. At 60 Hz the free cotton
sheet check covered 3, 17, 33 and 65 vertices per side with normal speed
2 m/s and displacement error below 1e-12 m. The
[shared cases](../../benchmarks/fixtures/cloth-predict-v1.txt) compare exact
positions and rejected indices through Rust, WASM and native C.

One run per build gave p95 step times of 5.71 and 7.03 ms respectively.
Defer performance acceptance and calibration. The fabric owner must repeat
paired latency and memory measurements before release and revisit on trace
divergence or new textile data. Independent review remains open. Restore the
baseline build if required for earlier recordings.

### 2026-12-21 · F48 · CLOTH-2 · cloth-correct-v1

Retain the existing unilateral limit and damped reconstruction in the
[Rust fabric module](../../packages/core/src/fabric.rs). The SDK supplies
one pin and an edge-path bound per attached free vertex. It still constructs
paths in traversal order. This gives an upper bound, with no shortest-path
or continuum convergence claim.

The source review searched for “Long Range Attachments” and “Position Based
Dynamics”. [Kim, Chentanez and Müller-Fischer, SCA 2012](https://diglib.eg.org/items/909412a2-8791-41ce-acba-f084965a2633)
describes the unilateral attachment principle in the authors' abstract.
[Müller et al., Position Based Dynamics](https://matthias-research.github.io/pages/publications/posBasedDyn.pdf)
provides the projected displacement velocity update in its simulation loop.
PhysZ additionally multiplies by exponential decay using the profile rate.
This damping remains uncalibrated. The secondary survey PDF was unavailable.

Run `cargo test -p physz-core --lib correction_v1`, `bun run sdk`,
`node benchmarks/cloth.ts` and `bun run native`. The [nine cases](../../benchmarks/fixtures/cloth-correct-v1.txt)
check a taut and a slack attachment, disconnected motion, invalid limits and
anchors, damped and undamped velocities and invalid time and damping. Match
the prescribed results within 1e-12 m or m/s and leave C output untouched
on rejection. Test inputs use f64 with no random sampling.

The [arm64 VM candidate](../../benchmarks/results/cloth-correct-v1.jsonl)
matched the [c46fdc3 baseline](../../benchmarks/results/cloth-predict-v1.jsonl)
cape digest and both pose records. One p95 observation was 4.81 ms versus
7.03 ms. Repeat paired measurements with memory profiling before any speed
claim. Fabric maintainers retain the independent review and textile data
gates. Revisit when topology or contact ordering changes. Restore c46fdc3
for recordings predating the correction identity.

### 2026-12-21 · Alpine Valley rain and surface response

**Decision before implementation.** Defer adoption. At aa8dbca, the lake receives
direct precipitation over 100 m². The SDK records wet fabric separately.
The renderer scrolls normals and draws streaks. Neither operation measures
surface slope or exports runoff. The existing Rust catchment ledger bounds
intake by available water and pore storage. It does not resolve a local wetting
front or evolving topography. Discard the unshipped four-mode draft with fixed
ring speed, amplitude and arbitrary decay. Its sampled impacts had no shared
arrival time with rendered drops.

**Lake.** [Craeye et al., IEEE Journal of Oceanic Engineering, 1999](https://pure.tue.nl/ws/files/1414355/Metis133016.pdf),
conclusions and slope reconstruction, measured individual impacts at three
release heights on initially still surfaces. Displacements were of order
0.1 mm at 0.8 s in those experiments. Small slopes alter reflections.
Use measured slope profiles to test a single impact before superposition.
This observation supplies neither a universal decay constant nor a conversion
from rainfall rate to drop count. Preserve integrated rain volume when
sampling fewer representative impacts. [MIT, progressive waves §3.2](https://web.mit.edu/fluids-modules/waves/www/material/chap-3.pdf)
gives the dispersion reference. For linear modes use angular frequency
squared equal to (g k + surface tension × k³ / density) × tanh(k depth).
This predicts propagation for prescribed waves, not generation by wind.
[Paquier, Moisy and Rabaud, 2015](https://arxiv.org/abs/1509.05467),
author abstract only, describes wind response on a viscous liquid. Full text
was inaccessible. Defer freshwater growth coefficients pending fetch,
depth, wind height and independent freshwater observations.

**Soil and flow.** [FullSWOF, §§II.2, III.1, IV.1](https://arxiv.org/pdf/1204.3210)
describes a modified Green–Ampt wetting front, finite-volume routing and
a 4 × 10 m sandy plot with 1% slopes. Compare the existing capacity bucket
with a front model only for soils with measured conductivity, suction and
moisture deficit. At dry start cap uptake by available water. Resolve
ponding and wet/dry interfaces with positive depths and a well-balanced
flux. A stationary free surface over uneven terrain must stay stationary.
The Thiès experiment provides a target layout. Its raw gauge records have
not been reproduced. [USDA WEPP chapter 5, equations 5.2.8–9](https://www.ars.usda.gov/ARSUserFiles/50201000/WEPP/chap5.pdf)
separates soil evaporation and plant demand. Use prescribed interval demand
until meteorological inputs exist. Never apply daily rates per render tick.

**Sediment.** [USDA WEPP chapter 11, equations 11.2.2–4](https://www.ars.usda.gov/ARSUserFiles/50201000/WEPP/chap11.pdf)
distinguishes interrill delivery from flow detachment and deposition.
For positive capacity, compare detachment against erodibility times positive
excess shear times the unsatisfied fraction of transport capacity. Handle
zero flow and zero capacity separately. Limit removal by erodible inventory.
The hillslope model uses effective steady conditions. A transient local
adaptation requires independent validation against measured bed change.
Do not manufacture channels to match a visual expectation.

**Review record.** Searches covered raindrop ring waves, wind onset and fetch,
FullSWOF infiltration, critical shear and transport capacity through Eindhoven,
arXiv, MIT and USDA. No third-party code or data imported. No measured validation,
freshwater calibration, independent reproduction or correction audit completed.
Environment and terrain maintainers must revisit before implementation sign-off.
Retain the current build until closed water and sediment budgets, refinement,
binding parity, timing, memory and visual evidence are recorded separately.

#### F94 · Bare soil control volume v1

Baseline e8aa530 had no local soil state in Alpine Valley. Evaluate the
capacity bucket first. The Rust storage module takes direct rain once over
a bare footprint. It limits infiltration by supply, intake and free pores,
then consumes prescribed evaporation from surface and pores in order,
then exports bounded drainage. This ignores suction and lateral gradients.
The visual 40 m² patch assumes a 2 mm skin, porosity 0.4, intake 10 µm/s,
drainage 0.2 µm/s and evaporation demand 0.1 µm/s. These illustrative
values and shading response are uncalibrated. No canopy overlaps the patch
in the budget. The surface film stays local until routing is implemented.

Compare [seven controls](../../benchmarks/fixtures/soil-v1.txt) on Rust,
WASM and C within 1e-12 for valid outputs. Run the SDK at 60 Hz for one
minute at 60 mm/h then one dry minute. Include recharge and evaporation
in the 0.04 m³ balance with maximum residual 1e-9 m³. Defer adoption
pending measured infiltration, spatial routing and independent review.

#### 2026-12-21 · F95 · RAIN-3 · hillside-v1

Compare [3345f1b bare storage](../../packages/core/src/storage.rs) with
downhill transfer after vertical exchange. [USACE HEC-RAS, Diffusive Wave Equation](https://www.hec.usace.army.mil/confluence/rasdocs/hecras/latest/technical-reference/hydraulic-equations/diffusive-wave-equation)
describes Manning velocity under gravity and friction balance. This candidate
uses independent face slopes, a shallow sheet hydraulic radius approximation
and a one-way lake outlet at the previous water level. It omits inertia and
backwater inflow. A local limiter caps each export depth at one quarter of
the face head difference. Reject a summed velocity Courant number over 0.6.
This guard alone does not establish diffusion stability.

On the synthetic 4 × 10 m plot, the [SDK test](../../benchmarks/environment.ts)
used 60 mm/h over 60 seconds, roughness 0.035 SI and a 1% longitudinal and
transverse fall toward the central drain line. The final row receives rain
directly, hence first discharge is at the first step. It does not measure
travel time from the upstream edge.

| Pitch (m) | Step and first export (s) | Final L/s | Export (L) | Absolute residual (m³) |
|---|---|---|---|---|
| 0.2 | 0.1 | 0.03306 | 0.837 | 5.25e-16 |
| 0.1 | 0.05 | 0.03290 | 0.755 | 3.11e-17 |
| 0.05 | 0.025 | 0.03212 | 0.705 | 4.04e-16 |

Defer calibrated use. The environment owner must revisit outlet sensitivity
and temporal convergence separately before adoption. The viewer uses a
coarser 0.5 m prescribed grid and mean shading. It does not sample the
rendered terrain. Retain the isolated soil provider for comparison.

### F96 sediment transport experiment (2026-12-21)

Against the fixed bed in 9c04c03, test the excess shear and capacity
feedback described in [USDA WEPP chapter 11](https://www.ars.usda.gov/ARSUserFiles/50201000/WEPP/chap11.pdf),
equations 11.2.2–11.2.4. PhysZ approximates shear from depth and the
outflow-weighted water surface gradient. It caps removal by remaining
soil and available concentration capacity, deposits excess immediately
and moves suspended mass with outgoing water. New arrivals wait one step.
Bulk density converts net bed mass change to elevation for the next step.

Six shared Rust, WASM and C cases exercise the local update. Two-cell
Rust runs track 10 kg over 100 steps with open and closed outlets to
within 1e-9 kg. This checks accounting only. The environment owner must
compare resolution, time step, settling rates and measured soil parameters
before calibrated use. The viewer uses illustrative coefficients and a
static mesh. Persistent incision remains unverified.

### 2026-12-21 · F97 observability review

At 2022c4c, isolate the hillside configured in world.ts in a 60 Hz SDK
application. Enqueue 90 / 216000 mm each tick for 10800 steps. At 60 s
mean saturation reached 73.5% and surface storage reached 0.032218 m³.
At 180 s cumulative detachment was 0.376067 kg and outlet export was
0.287383 kg. These are simulated sensitivity checks for one prescribed
slope. They do not establish a measured erosion rate or spatial match.
The [browser check](../../benchmarks/valley.ts) separately verifies the
short storm film readout. See [rain observability](../memory/rain-observability.md).

### 2026-12-21 · F93 wind wave review

**Experimental only. Reject the demo gain and single 1.2 s response time
as a calibrated wind model.** The baseline at 0a0067f scrolls a normal map.
The candidate advances linear modes in Rust and samples surface slopes.
The [MIT dispersion reference](https://web.mit.edu/fluids-modules/waves/www/material/chap-3.pdf)
constrains phase speed for prescribed modes. It cannot predict the forcing.
The [water refractive index](https://www.pbr-book.org/3ed-2018/Reflection_Models/Specular_Reflection_and_Transmission)
constrains reflectance separately. Neither proves a slope spectrum.

[Phillips 1957, abstract](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/abs/on-the-generation-of-waves-by-turbulent-wind/CB23DA6C399125ADB83A6625380420CB)
identifies a minimum phase speed scale during initial generation. At
9.81 m/s², 0.072 N/m and 1000 kg/m³ the benchmark computes 17.02 mm,
0.23055 m/s and 73.83 ms. A 6 m tile with 128 samples per side has
46.875 mm spacing. An axial mode near 352 cycles aliases and must be
rejected. The [SDK control](../../benchmarks/environment.ts) checks
quarter phases over ten periods on a separate 16-wavelength domain.
This is an analytical control. The viewer lacks that short-wave band.

[Uz et al. 2003, §§2–3](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1029/2000JC000643)
measured slopes at 13 m fetch and wind at 0.1 m height at 14 m fetch.
Only three of the demo's 30 positive-x modes (seed 613, 3.78–57.17 rad/m)
enter their 50–800 rad/m measurement band. Their 4.5 m/s fan ramp differs
from a step command. Do not transfer the observed onset delay as a constant.

The environment owner should compare pressure-driven growth with measured
directional slope spectra under matched wind histories. Resolve short waves
on a finer patch, filter scales below pixel resolution and prevent overlap
with the long-wave band. Require independent onset, peak shift, decay and
resolution checks before adoption. Rain impulses remain separate. Retain
the baseline build for rollback and exclude this experiment from release.

### 2026-12-21 · F93 imposed pressure control

Against 16e0eeb, isolate the transfer from pressure to surface elevation.
[Perrard et al., equations 3.20–3.22](https://arxiv.org/pdf/1809.07387#page=11)
give a linear spectral response below onset. Use the deep-water limit,
zero tangential stress and weak bulk viscosity. For each real coefficient,
solve h'' + 4νk² h' + (gk + σk³/ρ)h = −kp/ρ with constant pressure per step.
The zero mode is excluded. The operator requires prescribed pressure in Pa.
It neither estimates the pressure spectrum from wind nor injects rain volume.

[Half-period controls](../../benchmarks/fixtures/pressure-v1.txt) compare
a loaded and free mode in Rust, WASM and C. For the 17.02 mm control,
a sinusoidal pressure replaces viscous losses over one second. The peak
norm of the displacement and velocity errors scaled by A and Aω was
1.978%, 0.503%, 0.126% and 0.032% at 60, 120, 240 and 480 Hz respectively
with midpoint forcing. This is a manufactured solution, not field validation.

Defer viewer adoption. Matched camera captures at 3 s still show coherent
bands in the old gain model. The environment owner must qualify pressure
inputs and repeat spatial and temporal convergence with measured spectra
before replacing that baseline. Treat the visible rectangular soil boundary
at 10 s as the extent of the numerical plot, not an observed wetting front.

### 2026-12-21 · F93 single pressure impulse

**Reject the current Gaussian source as a calibrated rain model.** Extend
the pressure control at d58d0f8 with an instantaneous axisymmetric pressure
impulse. The assumed spatial Gaussian gives initial vertical velocity
−k I exp(−σ²k²/2)/ρ in Fourier space. Integrate the radial inverse transform
with k dk/(2π) weights and angular averages. Omit the mean mode. The solver
does not credit water or schedule drops. Before impact the response is zero.

[Craeye et al., Fig. 3(a,c), pp. 325–326](https://pure.tue.nl/ws/files/1414355/Metis133016.pdf#page=4)
show observed radial slopes. Read the deepest negative trough over 60–200 mm
at approximately 102 and 127 mm at 720 and 840 ms. These are visual estimates.
The paper reports 40 ms timing uncertainty. Do not use panel (b) as data.

[The control](../../benchmarks/environment.ts) assumes 10 µN s, σ = 4 mm
and ν = 10⁻⁶ m²/s. It places troughs at 140 and 169 mm. Sampling ±40 ms
gives 131/150 and 159/178 mm. Halving dk from 4 to 2 rad/m and increasing
angular samples from 96 to 128 changes slopes by less than 1e-9 at these
nominal times with cutoff fixed at 1200 rad/m. Numerical agreement does
not resolve the physical discrepancy. Compare a measured initial profile,
surface tension and film damping before superposing impacts in the viewer.
Do not mask this discrepancy with random phase jitter.

### 2026-12-21 · F98–F101 process boundaries

Separate a field's statistics, mechanical work and thermodynamic entropy.
[The exact Ornstein–Uhlenbeck update](https://doi.org/10.1103/PhysRevE.54.2084)
is a candidate for temporal correlation. It does not prescribe spatial
covariance or the pressure spectrum of a lake. Defer field adoption.

For the [pressure control](../../packages/core/src/waves.rs), spatially
average one cosine wavelength. Multiply the pressure equation by ρv/(2k).
The resulting work is −p Δh/2 for constant pressure. Independently
integrate 2ρνkv² with the trapezoid rule. The 0.1 s test at k = 100 rad/m
checks the residual below 1e-12 J/m² for zero and positive viscosity.
This control does not transfer lost energy into a thermal body.

For [constant-capacity pairs](../../packages/thermal/src/lib.rs) integrate
the [reversible heat identity, MIT §1.B.5](https://live.ocw.mit.edu/courses/16-050-thermal-energy-fall-2002/0d600615983322e758cd9d75fa3b6758_04_part1b.pdf)
along a reference path. Two bodies of 2 J/K at 300 K and 500 K reach
400 K in the equilibrium limit. Expected production is 2 ln(16/15) J/K.
The signed diagnostic also detects reversal. Defer phase change, mass
exchange and cross-provider certification pending boundary data.

### 2026-12-21 · F98 and F101 single-component control

At 034cf69 the viewer initializes phases once. Test a time-dependent
alternative separately. Use [Gillespie's exact OU transition](https://doi.org/10.1103/PhysRevE.54.2084)
for independent sine and cosine coefficients. The resulting spatial
covariance follows the [Fourier representation, §2.3.1](https://jmlr.csail.mit.edu/papers/volume18/16-579/16-579.pdf).
A single frequency gives a periodic covariance with no spatial decay.
The benchmark is a deterministic regression sample, not a confidence
interval or proof of independence.

Version field-v1 keys the Gaussian pair by seed, stream, tick and substep.
Keep a distinct stream per independent component. A query returns the
updated coefficients and point samples without mutating the prior pair.
Rust moment controls, the cross-runtime vector and WASM input restoration
pass. Defer integration until the environment owner verifies a broadband
spectrum, confidence limits, retries and checkpoint continuity. The viewer
still uses its original forcing.

### F101 · Single-field replay

The SDK provider reuses the F98 transition unchanged. A 60 Hz application
produces identical committed frames across 30, 60 and 120 Hz elapsed-time
schedules. After a fault at tick three a fresh application restores only
the field coefficients and field tick from the previous commit. The local
application clock restarts. Skipping point requests still advances the
coefficients. This does not test spatial eviction or engine scheduling.

### F76 · Resident migration after contact

Reuse the normal projection and force-free integration of 4303ed3.
Two touching 1 kg spheres initially move at 4 and 0 m/s on the same axis.
The perfectly inelastic solution gives 2 m/s each. Starting at −1 and 1 m,
the first one-second step ends at 1 and 3 m on the same worker. The next
step ends at 3 and 5 m. Failed routing preserves the source snapshot.
This Rust control requires all bodies in memory and an independent owner
directory. It does not test streaming, continuous collision or engine hosts.

### F76 · Connected page staging

Against fe2649c compare identical initial states, generation IDs and tick
with the same contact solver. Only the loading order and partition change.
The [Rust test](../../packages/core/src/spatial/boundary.rs) generates
128 independent touching pairs on demand. All 256 outputs match resident
stepping with at most two distinct input bodies per group. A one-body
limit rejects before loading. Corrupting the last geometry leaves 254 rows
in private staging that the host must discard. The geometry fingerprint
does not validate mass or velocity. The host must supply an immutable
snapshot. Page metadata, candidate edges and ownership remain resident.
One connected world can still exceed the cap. No disk throughput claim.

### 2026-12-22 · F76 disk publication control

Use the unchanged ef29944 solver and the [disk profile](../../benchmarks/disk-profile.rs).
Build with `cargo build --locked --release -p physz-core --example disk-profile`.
Run `/usr/bin/time -l target/release/examples/disk-profile 1048576` on macOS.
Each 32-row page contacts exactly one other page. Directory and bounds
stay resident. Two pages contain 64 input spheres with 32 equal-mass
inelastic contacts. Each row stores eight little-endian doubles. The
generation is the one-based row position for this ordered fixture only.

The original timing runs first rejected the final staged row and rechecked every old row.
The current profile adds a second abort before publication. After writing
all but the last row it reopens the staged file read-only at EOF. The
solver accepts every row. Flushing the last 64 bytes then fails with
EBADF on macOS. At 64 and 1,048,576 rows the profile checked the partial
file length, removed it and verified every live row after both aborts.
It then retries, flushes and syncs a separate file, renames it over the
published file and checks all rows against the analytical 2 m/s solution.
The timer covers staging through abort cleanup or publication, excluding
fixture setup and verification. Peak RSS covers the whole process.

| Bodies | Abort ms | Publish ms | Peak RSS bytes |
| ---: | ---: | ---: | ---: |
| 4096 | 3.05 | 21.23 | 2457600 |
| 1048576 | 654.87 | 802.83 | 30736384 |
| 1048576 | 628.69 | 639.45 | 30736384 |
| 1048576 | 612.37 | 624.79 | 30769152 |

For the capacity control, set TMPDIR to a fresh disposable 32 MiB HFS+
volume inside the guest and run `target/release/examples/disk-profile 196608 --full`.
The 12 MiB live snapshot and 12 MiB reserve leave insufficient space for
the replacement. On gumpbox-dev the staging writer reported ENOSPC after
118,272 buffered rows. The profile removed the partial file and reserve,
verified every original row, then retried and checked every replacement.
The failure position depends on filesystem overhead.

For consecutive IDs, Rust `SpherePage::stage_ranges` uses the first ID
as each page key and its committed row count as the range length. A
loader receives that key. Ranges may have gaps but must be disjoint and
ordered. Discard all staged rows on failure as with `stage_groups`, which
remains available for arbitrary ownership. Both paths keep group-local
body and owner maps. The disk profile now uses the range path.

With 1,048,576 bodies, 32 rows per page and the same three publication
attempts, macOS `/usr/bin/time -l` reported 30,801,920 bytes peak RSS
at e357812 and 8,110,080 bytes with range staging on gumpbox-dev.
These are single whole-process measurements. They do not isolate
allocator or solver costs and do not establish a throughput improvement.

The guest had 16 GiB RAM. One million-row file occupied 64 MiB.
Filesystem caching may affect timings. No cache flush, actual device
fault, power-loss recovery, real-time performance, dense contact
network or larger-than-RAM workload was demonstrated.

### 2026-12-22 · F76 one-dimensional simultaneous contacts

An increasing x chain of equal-radius touching spheres has constraints
v[i] ≤ v[i+1] on its normal velocities. Minimize the mass-weighted squared
velocity change by merging adjacent violating blocks at their shared
momentum-conserving velocity. See [weighted isotonic regression](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.isotonic_regression.html)
and [Natile and Savaré](https://doi.org/10.1137/090750809) for the related
one-dimensional projection formulation. Only the instantaneous frictionless
projection is used. Separating bodies remain free.

Compare with the 8d416d1 iterative path by reversing the input order on 81
four-body cases with unequal masses. Output differences stayed below 1e-8.
The shared contact-step fixture covers a weighted chain and budget rejection
on Rust, WASM and C. The specialized path requires exact ordering and spacing.
Reordered long chains may still exhaust the iterative budget. Keep engine
acceptance open until permutation and dense network tests pass.

Build with `cargo build --release --locked -p physz-core --example chain-profile`.
Three invocations of `/usr/bin/time -l target/release/examples/chain-profile`
on the guest took 37.68, 31.99 and 31.28 ms inside the single step, with
156876800 bytes process peak RSS each. This starts 1048576 equal 1 kg bodies
in one chain at 1 Hz, first velocity 4 m/s, others zero. Every final speed
matched 4/1048576 m/s within 1e-15. Excludes fixture setup, output checks,
disk I/O and rendering. This sparse chain has no branching contacts.

### 2026-12-22 · F76 chain order

The cddd3fa dispatch depended on input order. Sort indices by x for
collinear equal-radius candidates and scatter only validated results.
The projection law is unchanged. Keep the iterative solver as a direct
reference in the 81 short-chain cases. A reordered weighted fixture runs
through Rust, WASM and C. The large native profile checks all generation
IDs in place, speeds within 1e-15 m/s and positions within 1e-12 m.

Pass sorted, reverse or shuffle to chain-profile, one release process each.
For 1,048,576 bodies, single steps took 37.42, 38.44 and 131.60 ms,
respectively. Process peak RSS was 173735936, 173735936 and 173752320
bytes including saved benchmark IDs. The shuffle uses seed 613. No timing
distribution or real-time claim. The specialization still requires exact
x-axis contact spacing. Branched networks use the general solver.

### F76 dense contact projection

At d66811e, 512 sweeps accepted lattice sides 4, 8 and 12 but rejected
16 and 24 without changing input. Use the [projected successive
over-relaxation update](https://personal.math.vt.edu/daymv/class_homepages/5726/BSPDEbk.pdf#page=85)
for the unilateral impulse constraint. This source describes an iterative
method in another domain. It does not validate sphere impacts or establish
convergence for redundant constraints. Keep the first 128 ordinary sweeps,
then use max(0, lambda - 1.75 * normalSpeed / inverseMassSum). These two
tuning choices are empirical. Keep the residual checks and budget unchanged.

Run cargo run --release --locked -p physz-core --example dense-profile -- 32 shuffle
with sides 16, 24, 32 and orders sorted, reverse, shuffle. The finite FCC
lattice has unit masses. Each edge contributes opposite inward velocities
along its displacement. A positive impulse of magnitude sqrt(2) on each
edge cancels these contributions, leaving common drift and zero relative
normal speed. Compare velocities rather than potentially nonunique impulses.

All nine cases passed on gumpbox-dev. A separate sorted run at side 32
(16,384 bodies, 92,256 pairs) took 880.8 ms for one step with maximum
component error 3.91e-9 m/s. This is a correctness check. It establishes
neither frame rate nor performance on irregular, mixed-mass networks.

The dense profile also stores each x slab as one disk page in ID order.
With a budget one body below the connected group size, both loader and
staging callbacks stayed idle. At exact capacity the profile read each slab
and compared every staged sphere, mass and velocity by ID against the
resident result. Shuffled resident inputs at sides 16, 24 and 32 matched
2,048, 6,912 and 16,384 staged rows respectively. The last case includes
92,256 contacts across 32 slabs. The timer above covers the resident solve
only. The comparison keeps the reference in memory and loads the entire
connected group together. It does not establish out-of-core capacity.

### F76 mixed contact regression

The [mixed projection test](../../packages/core/src/spatial/exchange/mixed.rs)
uses 40 seeds on perforated Cartesian grids with 5–18 columns and masses
of 1–8 kg. Layers separate at 1 m/s relative speed. Within each layer,
subtract the response to positive normal impulses from the target drift.
This constructs a known solution even when individual impulses are ambiguous.
With 512 sweeps and 1e-9 m/s residual tolerance, ordinary projection accepted
23 cases. Late relaxation preserved those 23 and accepted the remaining 17.
Every accepted component was within 1e-7 m/s of the target. This isolates
the iteration kernel.

The oblique control uses the same seeds and mass draws. Adjacent centres
are 13 m apart along (13, 0, 0), (0, 13, 0) and (5, 0, 12) m for spheres
of radius 6.5 m. The first and third directions couple through their shared
x component. Each fixture requires a contact with both x and z components.
At the same tolerances ordinary projection accepted 22 cases and late
relaxation accepted all 40.

Run `bun run sdk` then `bun run native --mixed`. The Rust test exports all
80 inputs and full reference rows after a 60 Hz step across three owners.
The WASM SDK and native C ABI matched every field within 1e-10 absolute
error on gumpbox-dev. These checks exercise the packed contact boundary.
With UNITY_EDITOR set, `bun run unity` stages the same rows in a player.
Unity 6000.3.29f1 on macOS arm64 rejected a zero pair budget without
mutating any input, then matched all 80 references on retry. Godot 4.4.1
on macOS arm64 passed the same cases via `bun run godot`. The returned
rows contain the new state and the caller retains the original buffer.
`bun run unreal:adapter` passed the shared player check in standalone C++17.
Execution inside packaged Unreal remains open.

### F93 measured propagation protocol

[Craeye et al., section III and Fig. 3](https://pure.tue.nl/ws/files/1414355/Metis133016.pdf#page=4)
compare a measured radial slope profile with a later observation. Use panel
(a) as input, panel (c) as the comparison and exclude the prediction in (b).
Both trough locations have already been inspected. Reserve a separate event
for independent validation if any parameters are tuned on this pair.

Archive axis calibration, trace uncertainty, missing spans and sample spacing.
Use the outgoing radial wave assumption explicitly. One instantaneous slope
profile alone does not determine the initial velocity. Propagate over the
120 ms interval, recording the transform conventions, radial window, spectral
cutoff, damping and edge treatment. Freeze inputs before scoring. Compare
the signed profile against a stationary copy of (a) on the common support.
Report sensitivity to timing and discretization separately. Even a successful
transfer only checks propagation after the impact transient. Retain the
failed Gaussian impulse as a separate source-generation control.

#### F93 transfer diagnostic

Run `cargo run --locked -p physz-core --example ring-transfer` and
`cargo test --locked -p physz-core --example ring-transfer`. The
[reference calculation](../../benchmarks/ring-transfer.rs) uses manual
centreline estimates from the linked Fig. 3, PDF page 4, in a 632 × 780
pixel crop. The 60–200 mm horizontal spans are x = 69–505 and 69–504.
Zero slope runs from y = 181 to 182 and 427 to 428 respectively. A 0.05
slope increment spans about 39 pixels upwards. One pixel represents about
0.32 mm or 0.00128 slope. Resolution alone cannot bound tracing error.
Interpolate linearly between picks, including nearly flat tails. No missing
interior spans were identified. These are estimates, not instrument samples.

Use the outgoing far-field approximation motivated by Appendix III.
Transform sqrt(r) times slope on 60–200 mm with a rectangular window,
zero outside. Advance positive spatial frequencies by exp(−iωΔt − 2νk²Δt)
and reconstruct the conjugate half by symmetry before dividing by sqrt(r).
Use deep-water ω² = 9.81k + 0.072k³/1000 in SI units with ν = 1e-6 m²/s.
The approximation is weak at small kr. No claim of exact Hankel inversion.

[Section III](https://pure.tue.nl/ws/files/1414355/Metis133016.pdf#page=3)
reports 70 dyn/cm (0.070 N/m) for tap water. At fixed 120 ms and
1200 rad/m cutoff, substituting that measurement alone yields signed
slope RMSE 0.0062264 and 0.0062279 on the coarse and fine grids.
Both troughs remain at 131 mm versus 128 mm traced. The reported
[40 ms uncertainty](https://pure.tue.nl/ws/files/1414355/Metis133016.pdf#page=5)
concerns absolute impact timing at 25 frames/s. Three frame periods give
120 ms nominally. Their jitter is not established by that uncertainty.

The following results retain the original 0.072 N/m control.
At 141 points spaced 1 mm apart the stationary RMSE was 0.0089803.
For 120 ms, midpoint quadrature at 0.5 mm and 4 rad/m gave 0.0064725.
Halving both steps gave 0.0064739. Lowering the cutoff from 1200 to
800 rad/m gave 0.0064610. All three placed the trough at 131 mm against
128 mm from the traced curve. The earlier 127 mm was a visual estimate.
At 80 and 160 ms the trough moved to 121 and 140 mm with RMSE 0.0130553
and 0.0146303. On the fine grid with cutoff 1200 rad/m, only 35 of 81 integer
intervals from 80 to 160 ms beat the stationary reference, spanning
92–126 ms. At 126 and 127 ms RMSE rose from 0.0086498 to 0.0089896
while the trough stayed at 132 mm. Thus a 7 ms increase over the fixed
120 ms interval reverses the comparison on this trace. These probes
neither estimate camera timing uncertainty nor change the scored interval. A shared impact-time offset
can cancel in a frame difference. The interframe uncertainty, trace error
and surface film properties remain unresolved. The numerical regression
does not establish physical acceptance or change the browser simulation.

#### F93 salt water transfer control

[Craeye et al., Fig. 4](https://pure.tue.nl/ws/files/1414355/Metis133016.pdf#page=4)
provides another event from the same study. Use only observations (a)
at 760 ms and (c) at 880 ms. The printed prediction was visible during
manual tracing but supplied no points. On the 1250 × 1617 page raster
crop 500 × 360 from x=640, y=600. Both panels span 60–200 mm across
x=68–481. Approximate zero slope by y=59 and y=290–291 respectively,
using 36 pixels per 0.05 slope. Endpoint picks anchor the zero lines.
Interpolate between picks as for fresh water.

Use the reported salt water tension 60 dyn/cm (0.060 N/m). Retain the
assumed density 1000 kg/m³, viscosity, window and 1200 rad/m cutoff from
the control. Stationary signed slope RMSE was 0.0142528 versus 0.0040183
and 0.0040221 on the coarse and fine grids. Both predicted minima and
the traced minimum fell at 139 mm on the 1 mm grid. This separate event
tests propagation only. Tracing uncertainty, density, damping and timing
remain unresolved. No independent lab replication or source fit is claimed.

#### F93 raster trough check

Use the same [page 325](https://pure.tue.nl/ws/files/1414355/Metis133016.pdf#page=4)
at 1250 × 1617 pixels. The reference PNG SHA-256 is
`803772d9681568f2be7410c9462d070417f8f8d6b2c479c5d63b4ae930ca1a8c`.
Convert with `sips -s format bmp ringpage.png --out ringpage.bmp` and run
`node benchmarks/ring-pixels.ts ringpage.bmp`. The script reads the
top-down 32-bit raster, scans 207 columns per observed panel from about
85 to 155 mm and finds the deepest ink-weighted column centre. Each
horizontal span covers 140 mm in 413 pixels. At darkness thresholds
16, 32 and 64, panels 3a, 3c and 4c gave 101.02, 127.46 and 138.98 mm.
Panel 4a ranged from 110.17 to 110.51 mm. These decimals identify
columns. The one-column regression tolerance does not bound physical
error. In particular the fresh prediction at 131 mm remains displaced.
This second extraction shares the published raster and manually chosen
axis windows. It supplies neither a blind trace nor new camera data.

### 2026-12-22 · F93 uniform surface receipt sampling

Query "Shima 2009 super droplet method multiplicity liquid water volume".
[Shima et al., QJRMS (2009)](https://doi.org/10.1002/qj.441) describe a
particle representation for precipitation microphysics. This review used
the abstract for context. No collision model, drop distribution or fall
speed is inferred from that work. The [measured wave comparison](#f93-transfer-diagnostic)
still leaves impact-source calibration open.

At 7cbd113 the valley accepts interval depths and has no physical arrival
records. The experimental [Rust sampler](../../packages/core/src/arrivals.rs)
partitions an existing direct surface receipt V into N equal weights V/N.
For uniform arrival rate, time stratum i has centroid (i + 0.5) dt/N.
Sample horizontal coordinates in the declared rectangle using the existing
field mixer addressed by seed, receiver, tick and index. Vertical position
is the supplied planar surface. No sampling of lateral runoff is permitted.
Never send a weight back to storage. Samples are quadrature points. They
cannot identify a physical drop diameter or prescribe an impact impulse.

In [arrivals-v1](../../benchmarks/fixtures/arrivals-v1.txt) a 20 ms
interval with 40 mL yields 20 mL at 5 ms and 20 mL at 15 ms. Compare the
position fingerprint across Rust, WASM and native C within 1e-14 m.
The total and time centroids follow independently from uniform integration.
Reject unrepresentable positive weights. Preserve the full receipt as
unsampled at budget zero. Prioritize replay and conservation over visual
density. Defer coupling until committed publication, rollback, trajectory
alignment and source calibration have independent evidence. Rollback removes
the optional sampler from consumers without changing water balance.

#### F93 hillside integration

At ad2e561 the sampler was standalone. The optional hillside receiver now
uses Rust storage balance with zero upstream input to isolate precipitation.
At 60 Hz a 1 mm interval on 2 m² produces two 1 L weights despite positive
plot inflow. Compare the complete remaining snapshot with sampling omitted.
The planar end elevation is a reporting convention. It does not reconstruct
the instantaneous wave height at contact. Retain the calibration limits above.

### F100 · Control-volume entropy audit v1 · 2026-12-22

Thermal owner, revisit 2027-Q1. Searched university archives for control-volume
entropy balances and equilibrium latent heat. Reviewed [Purdue ME 300, slide
16](https://engineering.purdue.edu/CFDLAB/class/me300/filesSpring06/me300_notes_week1.pdf#page=16)
and [Harvard Lecture 9, p. 6](https://schwartz.scholars.harvard.edu/sites/g/files/omnuum7046/files/schwartz/files/9-phases.pdf#page=6).
These teaching references support analytical controls only.

Retain the isolated pair. Test the integrated balance as a separate Rust
diagnostic. At 300 K, 600 J of equilibrium melting stores 2 J/K and the
matching boundary heat supplies 2 J/K, leaving zero production. At steady
state, 2 kg entering at 3 and leaving at 4 J/(kg K) require 2 J/K production
with no heat transfer. Preserve negative residuals. Missing fluxes invalidate
the inference. Defer certification until providers share references and
timing and an independent review checks closure under varying conditions.
Removing the diagnostic leaves evolution unchanged.

The isolated thermal runtime uses the constant-capacity reference above
for every body once, including disconnected bodies. Contact changes only
switch internal conduction. The SDK control compares the two-body result
with 100 ln(Ta Tb / (350 × 250)) to 1e-12 J/K. Read committed temperatures
on demand to avoid accumulating per-step rounding errors. Revisit this
boundary before adding external heat, mass exchange or variable capacities.

### F80 · Independent timing score replay · 2026-12-22

Rechecked [NOAA calibration guidance](https://www.gml.noaa.gov/grad/surfrad/overview.html)
for 2023 Desert Rock and Goodwin Creek pyranometer corrections. Network
accuracy guidance does not establish a correction for these instruments.
Keep the physical model and acceptance limits unchanged.

On gumpbox-dev, `node benchmarks/world.ts --solar-timing` emitted seven
solar-timing-v2 series. The release verifier recomputed 21 signed means
from 342 station measurements and 1,026 modeled fluxes. All three failing
rows reproduced the bd94c1b timing table to 0.001 W/m². This checks score
arithmetic only. The same simulation supplies all three modeled series.

### F93 · Still-air rain v1 · 2026-12-22

Environment owner, revisit 2027-Q1. Searched AMS, Korean Meteorological
Society and AMT for Gunn–Kinzer terminal speeds, Atlas density corrections
and subterminal observations. Used [Table 1](https://j-komes.or.kr/_common/do.php?a=full&aidx=19213&b=22&bidx=1508)
for the reproduced [1949 data](https://doi.org/10.1175/1520-0469(1949)006%3C0243:TTVOFF%3E2.0.CO;2).
The [AMT retrieval, §3.2](https://amt.copernicus.org/articles/7/409/2014/amt-7-409-2014.pdf#page=4)
gives the density-dependent fit. Set the density ratio to unity. With
diameter D in mm, v = 9.65 − 10.3 exp(−0.6 D) m/s. For direct volume V
and liquid density ρ, count = 6V/(π(D/1000)³), downward momentum = ρVv
and incident kinetic energy = ρVv²/2. These are interval totals before
splash, reflection or dissipation.

Retain as an opt-in diagnostic. All 11 tabulated speeds from 1 to 3 mm
agree within 2%. These measurements informed the fit, so this tests
implementation only. [Bringi et al. (2018)](https://amt.copernicus.org/articles/11/1377/2018/)
report broader, skewed distributions in strong gusts. Defer application
to the windy valley pending independent size and speed records, density
correction and a qualified impact source. Omit the option to recover
the existing provider output. No water, impulse or wave work is applied.

### F93 · Rain spectrum v1 · 2026-12-22

Environment owner, revisit 2027-Q1. Searched HESS and AMT for disdrometer
kinetic energy by diameter class. [HESS 24, 5407 (2020)](https://hess.copernicus.org/articles/24/5407/2020/)
sums incident energy over drops. Retain the previous speed law and use
relative arrival counts per surface interval. The count-weighted cubic
diameter gives each class its share of the direct receipt. Exclude runoff.
Compute momentum and energy with the first and second mass-weighted speed
moments respectively. No inferred airborne concentration or impact force.

Against 5fb9214, compare a 9 L mixture with separate 1 L and 8 L calls
at 1 and 2 mm. The Rust f64 control checks relative error below 1e-12
for count, momentum and energy with weights 0.5, 1 and 256 per class.
SDK storage is identical at three sampling budgets. This is an analytical
check. Defer turbulent exposure pending measured joint size and speed
records. Omit bins and use the original diameter to restore the prior path.

### F98 · Field spectrum v1 · 2026-12-22

Environment owner, next review 2027-Q1. Reuse field-v1 for each independent
stream. Following the [sum rule in GPML §4.2.4](https://gaussianprocess.org/gpml/chapters/RW4.pdf),
add component covariances. The Rust regression uses 16,384 seeds, mean 2,
orthogonal 4 m wavelengths, standard deviations 0.6 and 0.8, and decay
times 1 and 0.5 s. At 1 m along x expect covariance 0.64. At 0.25 s
expect 0.36 exp(−0.25) + 0.64 exp(−0.5). Both and the centered first
two moments passed within 0.05 absolute on gumpbox-dev. This deterministic
regression bound is not a confidence interval. Keep field-v1 available.
Defer empirical wind and pressure claims pending measured spectra.

### F99 pressure work

Run `node benchmarks/environment.ts` after the SDK build. Two cosine
modes at 100 and 200 rad/m share a strip 2π/100 m long and 1 m wide.
Each starts with nonzero velocity and elevation. Apply 1 and −0.5 Pa
for 40 ms, reverse for 40 ms, then release for 40 ms. Integrate mean
power −pv/2 and loss rate 2ρνkv² by Simpson quadrature using start,
half-step and end velocities. Compare against the change in stored
energy ρ(v² + ω²h²)/(4k) per unit area every 0.1 ms.

Across 1,200 steps per viscosity each residual stayed below 1e-12 J/m².
Loss was zero without viscosity. At 1e-6 m²/s the two losses were
1.772e-7 and 8.005e-7 J/m². The integration uses the same Rust
trajectory through WASM. Pressure is prescribed, so the check leaves
atmospheric and bed energy accounting open.

### F80 · Station window identity · 2026-12-22

The World producer and release verifier read the same seven station
files. Recomputing scores alone cannot detect a shared change in those
inputs. The files match 0bb8e3c. Pin their SHA-256 values for closure v1
and retain the strict release gate independently of the regression run.

Searched NOAA GML station records and [problem notices](https://gml.noaa.gov/grad/surfrad/problems.html)
for Desert Rock and Goodwin Creek instrument corrections in June 2023.
The 2017 Desert Rock notice covers a different period. A PANGAEA search
for June 2023 yielded a [December 2022 Desert Rock archive](https://doi.pangaea.de/10.1594/PANGAEA.956707)
outside the window. Neither establishes a correction for the failed days.
Keep the bias limits and measured references unchanged.

### Valley outlet lowering

2026-12-22 · F96 / RAIN-4. With the 8bcafb4 Valley provider, run the
RAIN-2 storm at 60 Hz. Subtract each current bed elevation from its own
starting elevation. At tick 600 the maximum loss was 0.426 µm in cell
155. At tick 1,800 it was 0.213 µm in cell 152. Cumulative export was
0.622 g. The deepest cell changed during drainage.

All eight lowered cells at cutoff belonged to the outlet row. Bed
elevations and masses then stayed fixed during both dry continuations
from tick 1,800. The starting bed already slopes toward the middle.
Outlet loss alone cannot establish spontaneous channel formation. Keep
the original vertical scale and require independent spatial evidence
before interpreting a visible channel as erosion.

### Valley erosion refinement

2026-12-22 · F96 / RAIN-4 · e2d49d1 solver. After the SDK build run
`node benchmarks/valley-rain.ts --refine`. Sample the 4 × 10 m Valley
bed at cell centres, keeping 15 kg/m² available. Rain at 90 mm/h for
10 s, then stop for 20 s. Each run balances 10 L of plot input, 25 L
of direct lake input and the sediment budget within 1e-10 m³ or kg.

| Cell (m) | Hz | Outlet (mL) | Export (g) | Maximum lowering (µm) |
|---|---:|---:|---:|---:|
| 0.5 | 60 | 155.920 | 0.62243 | 0.21324 |
| 0.25 | 60 | 121.183 | 0.52301 | 0.36392 |
| 0.125 | 60 | 84.459 | 0.37665 | 0.61925 |
| 0.5 | 120 | 155.895 | 0.62160 | 0.21293 |
| 0.25 | 120 | 121.166 | 0.52201 | 0.36331 |
| 0.125 | 120 | 84.460 | 0.37548 | 0.61770 |

At both rates the second spatial difference exceeds the first in
absolute value for all three observables. The spatial check fails.
The acceptance screen was added after seeing these results. A passing
process exit checks accounting only.

In [route](../../packages/core/src/storage.rs) the last face uses lake
head and divides the head difference by cell width for shear. Refining
the grid also shortens that distance. Isolate this effect with a fixed
outlet reach and preserve the original bed and lake forcing. These runs
alone cannot attribute the discrepancy to that boundary.

### Outlet gradient control

2026-12-22 · F96 / RAIN-4 · Environment. Run
`cargo test --release -p physz-core valley_outlet_reach -- --nocapture`.
The [Rust test](../../packages/core/src/storage.rs) repeats the Valley storm
with the receiving head fixed at −0.25 m in both arms. Only the outlet
gradient denominator changes for velocity and shear. The cell width
still determines storage and transport across a face. Public APIs retain
the one-cell distance.

Reviewed the [USACE hydraulic reference, diffusion wave approximation](https://www.hec.usace.army.mil/software/hec-ras/documentation/HEC-RAS_6.0_Reference_Manual.pdf#page=92)
for the role of surface gradient in friction-limited flow. The 0.5 m
distance is the original coarse spacing chosen for sensitivity analysis.
It has no site calibration.

Values below pair the one-cell result with the fixed-distance result.
Both arms close plot water to 1e-10 m³ and sediment to 1e-8 kg.

| Cell (m) | Hz | Outlet (mL) | Export (g) | Peak lowering (µm) |
|---|---:|---:|---:|---:|
| 0.5 | 60 | 155.949 / 155.949 | .622645 / .622645 | .213307 / .213307 |
| 0.25 | 60 | 121.194 / 111.488 | .523099 / .405395 | .363979 / .294936 |
| 0.125 | 60 | 84.463 / 78.576 | .376684 / .246024 | .619292 / .468130 |
| 0.5 | 120 | 155.924 / 155.924 | .621820 / .621820 | .213001 / .213001 |
| 0.25 | 120 | 121.178 / 111.473 | .522103 / .404745 | .363372 / .294535 |
| 0.125 | 120 | 84.463 / 78.574 | .375520 / .245569 | .617741 / .467516 |

At both rates the fixed distance gives shrinking differences for water
and export. Peak lowering still fails. Each maximum samples a different
cell area. Average lowering over eight fixed 0.5 × 0.5 m outlet squares before
taking the maximum. At 60 Hz, the fixed-distance peaks become 0.213307,
0.139665 and 0.088617 µm. At 120 Hz they become 0.213001, 0.139459 and
0.088469 µm. Outside the final 0.5 m strip no net bed change remained
in any run. Integrated strip loss matches export within 1e-10 kg.
Shrinking footprint differences do not qualify the unresolved cell peak.

### Campfire profile impact

2026-12-22 · F41 and F44. On the 1c6a21e solver, run `bun run parity`
with the [900-step schedule](../../benchmarks/parity.ts). Native Rust and
Chrome WASM each reproduced their corresponding TypeScript reference.
Both profiles first boiled at tick 153, cooled below boiling at 211,
returned to boiling at 276 and ran dry at 741. One-second observations
cannot resolve subsecond timing differences.

On each backend water@2 minus water@1 reached −0.100669474 °C at tick
152 and +0.000193506 kg at tick 276 by maximum absolute difference.
Replaying old traces with the candidate would change their values.
Keep explicit profile selection and the existing LAB-1 failure.

## 2026-12-22 · F47–F53/F103 · Cloth world in Rust

The complete solver moved from TypeScript to
[cloth.rs](../../packages/thermal/src/cloth.rs) with the same operation order.
No equation, constant or revision number changed. On gumpbox-dev the WASM build
and the TypeScript solver at 806761e gave byte-equal JSON for 28 scenarios:
four fabrics as cape and panel, with default, surface-projected and
self-measured contacts, a free drop, a crumpled sheet and both pinned sweeps.
Inputs included wind, rain, heat, moving pins, a growing sphere and replaced
commands. That comparison was a one-time migration check. The repository keeps
[90 ticks of a wet denim cape](../../benchmarks/fixtures/cloth-world-v1.txt).
WASM must match it exactly. Native hosts allow 1e-9 because the macOS libm
rounds `hypot` differently from WASM. After 90 ticks positions differed by
about 1e-15 m.

This entry records ownership and parity. It adds no physical validation.
Stretch, drape and contact still lack independent fabric measurements.

## 2026-12-22 · F93 · Drop splash

Question: what surface does one raindrop leave on calm deep water, so that a
renderer can show rings, jet and spray without inventing them? Owner:
[splash.rs](../../packages/core/src/splash.rs). Status: experimental.

Source read: Lherm and Deguen 2023, Velocity field and cavity dynamics in drop
impact experiments, J. Fluid Mech. 962, A21,
[doi:10.1017/jfm.2023.297](https://doi.org/10.1017/jfm.2023.297), equations
3.1 and 3.2. The energy balance opens a hemispherical cavity with
Φ = Fr^−0.156 and ξ = 0.34, which the paper takes from Lherm et al. 2022. That
original was not read. Froude and Weber numbers use the drop radius. The
search was not exhaustive, and no replication or correction search was made.

| Part | Basis | Limit |
|---|---|---|
| Opening | Published balance plus a surface energy term | Tank data cover Fr 100–1000. A 2 mm raindrop has Fr 4370, so this extrapolates |
| Swell outside the cavity | Closure: r⁻⁴, conserves displaced water | Not measured |
| Collapse, jet and rings | Linear gravity-capillary waves with viscous damping | Collapse is nonlinear. Pinch-off, trapped bubbles and jet breakup are absent |
| Spray launch | Closure: rim speed when the cavity is twice the drop width | No air drag, no size or count |

Checks: with surface tension off, widest radius and opening time return the
published closed forms at Fr 103, 444, 706 and 979 within 1e-3. Bessel values
match Abramowitz and Stegun. The water moved balances within 12% of the cavity
volume while opening. For 2 mm at 9.81 m/s²: 6.55 m/s, widest cavity 6.57 mm at
17.1 ms, highest rebound 6.06 mm at 42.3 ms, spray 1.65 m/s outward and
1.10 m/s upward. [Fixture](../../benchmarks/fixtures/splash-v1.txt) agrees in
Rust, WASM, C and the C++ adapter. No measured raindrop profile has been
compared.

Decision: retain as an optional output. It takes no part in lake storage or
wave forcing. Next: compare with measured cavity depth and ring profiles for
drops at terminal speed, then thin water on ground, which this model excludes.
Rollback: remove the call. No other state depends on it.

## 2026-12-22 · F50/F52 · Cloth against limbs

Question: how does cloth rest on a posed body? Owner:
[cloth.rs](../../packages/thermal/src/cloth.rs). Each limb is a capsule with a
radius at each end. A vertex takes its nearest axis point, interpolates the
radius, is pushed along the axis normal, and gets the same friction as the
sphere. Ends move linearly over the substeps. This is the existing sphere
contact applied to a segment, not a new law. No literature search was made for
it.

Limits: only vertices touch, there is no sweep, and the normal ignores the
taper. With 9 cm cells a limb thinner than one cell can poke through a face.
The host should enlarge radii. Fabric stiffness on a body has no measurement.
Checks: a sheet settles on a limb,
[90 ticks over two moving limbs](../../benchmarks/fixtures/cloth-limbs-v1.txt)
replay in Rust, WASM, C and the C++ adapter, and the earlier fixture without
limbs is unchanged. Status: experimental, independent review open.

## 2026-12-22 · F47–F50 · Length in cloth kernels

Question: can a finer cloth grid run at 60 Hz in a browser? A 41 × 32 silk
sheet with nine ties, a sphere and wind took 18.6 ms per tick in WASM. Two
thirds of that was the `hypot` library call. The kernels in
[spatial.rs](../../packages/core/src/spatial.rs) now take one square root and
keep `hypot` for squares that overflow or vanish. The self-contact grid uses a
cheaper hash, and constraints are checked once when the cloth is created. A
stretch, shear or bend stiffness outside 0–1 is now rejected at creation
instead of at the first step.

The same sheet takes 6.2 to 6.5 ms per tick, and 55 × 43 vertices take 11.3 to
11.8 instead of 35.0. Each figure is the mean of one 240-tick run on a shared
VM. No equation or parameter changed, only rounding. After 90 ticks the largest
position change was 1.6e-13 m, the sum of the two recorded steps. The two cloth
world fixtures were recorded again. All other kernel fixtures passed unchanged.

Decision: adopt as an optimization. It adds no physical validation. Rollback:
restore `hypot` and the previous fixtures.

## 2026-12-22 · F48/F52 · Threads on a curved garment

Question: why did a silk skirt on a body stretch far more than a flat panel?
Owner: [cloth.rs](../../packages/thermal/src/cloth.rs). The solver called an
edge diagonal when its rest vector had more than one nonzero coordinate. That
holds for a flat panel cut along the axes. On a skirt, almost every edge failed
the test and received the shear stiffness, 0.42 instead of 0.72 for silk. An
edge now counts as a thread unless it is the longest side of every face it
borders. Flat panels and the cape keep the same classes: all recorded positions
in the two cloth fixtures are identical.

The reported peak strain also covered the spans that resist folding. A sharp
fold shortens such a span without straining the fabric, so the reading reached
63% to 88% while threads stretched far less. It now covers threads only.

Workload: a half-circle skirt of 2,016 vertices on the limbs of a mannequin,
wind 1.5 m/s, three substeps. At rest after 150 ticks the median thread strain
is 0.6%, the 95th percentile 4.9% and the peak 11%. During a turn of 2.4 rad/s
at its fastest the 95th percentile reaches 8% to 13% and the peak 32%, just
below the waist seam. Real silk does not stretch that far, so this remains a
gap.

Rejected: Macklin and others, [Small Steps in Physics Simulation](https://doi.org/10.1145/3309486.3340247),
2019, trade iterations for substeps. One iteration in 12 substeps and two in 6
or 8 did not lower the old reading enough to justify 12 to 14 ms per tick
against 8.6. Alternating the sweep direction did not help either. Those trials
used the old reading, which folds dominated. The
[repeat](#2026-12-22--f48f52--smaller-steps-for-cloth) reversed this decision. Timings are single runs on a shared VM.

Checks: a tilted sheet keeps its thread stiffness, both fixtures in Rust, the
WASM kernels and the cloth suite. Status: experimental, independent review open.

## 2026-12-22 · F93/F103 · Weather of one tick in Rust

**Change.** `forcing` turns a rain rate and a wind into the depth, the gust and
the drop speed that every model reads. `landscape` joins the hillside, the lake
and its surface samples. `breeze` holds the prescribed wave gains. The first and
last two are ports. The 131 port rows were recorded from the TypeScript at
af7f22f and agree within 1e-12. Five closed-form rows cover the heading.

**One wind.** The silk was blown along z while waves, flames, smoke and rain
moved along x. `forcing` now returns one horizontal vector and every model and
drawing reads it. The wave modes turn with the heading. The silk's ties and a
hidden sphere no longer slide on a scripted sine. Over ticks 241 to 480 the mean
silk position moves less than 1 cm in still air, and 0.21 m and 0.43 m along x
and z at 3 m/s with heading 0.6, 0.8.

**New output.** Rain streaks used a fixed 8.4 m/s fall and 0.55 of the wind.
They now use the still-air speed from Atlas et al. (1973), already reviewed under
F93, which gives 6.55 m/s for the 2 mm drop, and drift at the wind speed.
In a steady uniform wind drag vanishes only when the drop moves with the air.
The lag time is about v/g = 0.67 s for this drop, so a drop follows a gust
within roughly 4 m of fall.

**Limits.** No literature search was needed for a port, and none was run. Gust
lag, wind shear near the ground, drop spectra in the visible streaks and rain
fog are not modelled. The wave gains stay prescribed until F93 is calibrated.

## Fire and steam plumes

2026-12-22 · F105. Owner: [plume.rs](../../packages/core/src/plume.rs). Question:
how tall, how hot, how fast and how opaque is the gas over a campfire and a
kettle, given only the heat into the pot, the water it lost and the wind?

**Selected.** Measured centreline laws of a buoyant fire, McCaffrey,
[NBSIR 79-1910](https://nvlpubs.nist.gov/nistpubs/Legacy/IR/nbsir79-1910.pdf),
1979: speed in three regions, temperature rise from the speed, top of the
continuous and of the visible flame. The plume width follows from the heat that
was not radiated. Smoke is delivered heat times a measured emission factor.
Steam uses the plume region with the buoyancy of water vapour at 100 °C. Vapour
above saturation condenses and sets the extinction. Saturation follows Alduchov
and Eskridge, [1996](https://www.osti.gov/biblio/548871). Wind carries the gas
for the time since its release.

**Rejected.** A flow solver with combustion: far beyond a browser frame, and it
would need fuel data we lack. Heskestad's
[flame height](https://publications.iafss.org/publications/fss/5/427/view/fss_5-427.pdf)
gives a lower mean height on a wide bed and no speed or temperature column.

**Checks outside the fit.** A 252 kW fire gives 1.90 m against 1.90 m reported
for Thomas. McCaffrey's film of a 33 kW fire shows 0.3 m, 0.8 m and about 3 puffs
per second, matched within 0.03 m and 0.3 Hz. The gas at the visible tip is
320 °C above the room within 10 °C. The drawn profiles carry the heat that was
not radiated within 1e-4. Cloud height grows with the 2/5 power of the steam flow
and with cold and damp air. That is a consistency check, not a measurement.

**Scene inputs, not results.** A three-stone fire passes 14 to 15% of its heat to
the pot and emits 700 to 1400 mg of particles per MJ delivered, Jetter and others,
[2012](https://doi.org/10.1021/es301693f). The valley uses 14.5% and 1000. Smoke
blocks 8.7 ± 1.1 m²/g in well-ventilated flames, from an
[abstract](https://firedoc.nist.gov/article/JHcyXYQBWEcjUZEY8eM6) by Mulholland and
Johnsson, 1999. Their data were not read. The radiated share of 20%, the 0.24 m bed, 5 µm drops and the
humidity of 55 or 95% are assumed. At 3200 W into the pot the fire releases 22 kW,
its flames reach 0.69 m above the fuel and it puffs twice a second.

**Limits.**

- The fits come from a 0.3 m square gas burner at 14 to 58 kW in still air. This
  bed gives less heat per area than any of those fires.
- Wind only carries the gas. It does not cool, shorten or feed the flame. At
  3 m/s the 22 kW flame leans about 50° from the vertical. One published tilt fit would
  give about 71°, so the lean is probably too small.
- The puffing law 1.5/√D is Cetegen and Ahmed, read in a
  [later paper](https://shepherd.caltech.edu/EDL/publications/reprints/AM_JFM_PuffingFlames_August_2013.pdf).
  The original was not read.
- Fire and steam plumes ignore each other and the pot. Wind that blows the flame
  off the pot does not reduce its prescribed heat.
- Rust returns the time average. Tongues, eddies and sparks are drawn noise around
  it: always lit in the measured continuous flame, almost never past its tip.
- No comparison with a photograph or a measured campfire was made.

Checks run: core, 454 kernel rows in WASM, the C program, a packaged Unity player,
the Unreal headers in plain C++, the four browser checks in Chrome and the
packaged Godot 4.4 player. Four alternating Chrome runs in the VM gave 50 to
71 frames per second uncapped at 3 m/s, against 40 to 73 for the former drawing.

Status: experimental, independent review open. Rollback: remove `flame` and
`steam` and restore the decorative volume at 786c837.

## 2026-12-22 · F48/F52 · Smaller steps for cloth

Question: why do threads below the waist of a turning silk skirt stretch by half?
Owner: [cloth.rs](../../packages/thermal/src/cloth.rs).

**Cause.** The solver had not converged. One hundred iterations instead of four
gave 8% along the skirt and 10% around it. Each substep starts from no tension,
so with load T, vertex mass m and n sweeps of stiffness k the threads keep a
stretch near T h² (2/m) / (n k). A waist vertex carries about 68 times its own
mass. Below the waist the thread bends over the hip, where the straight-line
reach limit has no effect.

**Change.** A substep now takes four steps, each with gravity, wind, one sweep
and body contact, in place of four sweeps after one step. A quarter of h leaves a
sixteenth of the stretch per sweep. Fold stiffness is divided by four, so folds
keep their force. Self-contact and pinned faces act once per substep, and their
push sets a speed over the whole substep. The method is Macklin and others,
[Small Steps in Physics Simulation](https://doi.org/10.1145/3309486.3340247),
2019. Its abstract reports lower constraint error than the same number of
iterations. The abstract was read, not the full paper. Shear is not divided, so
it now resists four times harder per second.

| Peak thread strain | Before | After |
|---|---:|---:|
| Skirt turning at up to 2.4 rad/s, along / around | 29% / 67% | 14% / 10% |
| The same, 95th percentile along / around | 14% / 11% | 3% / 3% |
| Skirt at rest | 12% | 4% |
| Cotton panel under gravity, 17 / 33 / 65 vertices a side | 4.5 / 16 / 74% | 1.8 / 7.0 / 26% |
| Same panel, wind reversal, 65 a side, refined steps | 25% | 11% |
| Trajectory gap 33 to 65 in that wind | 22 to 29 mm | 17 to 19 mm |

The skirt runs six substeps instead of four. Its median tick was 8.6 to 8.7 ms
against 8.2 in the two quiet pairs of four alternating runs in Bun. Two pairs
were disturbed by other work on the host. Chrome readings swung by more than the
difference. The cost was held by searching self-contact in larger cells and by
advancing the cloth in place instead of packing it for every step.

**Rejected.**

- Pulling only the lower vertex of a stretched edge, over-relaxation above one
  and starting from the last tension: the first and last threw the skirt into
  the air, the second raised the peak at the waist.
- Applying the whole fold stiffness once per substep. Strain was as low, but a
  denim sheet on two limbs then moved at 5 mm/s forever. A test now requires a
  settled sheet to stay still.
- Limits between vertices 1, 2, 4 and more edges apart. They allowed a softer
  shear at the same strain but were not needed. They also resemble the subject
  of [US 8,996,337](https://patents.google.com/patent/US8996337), a hierarchical
  solver listed there as active until 2033. No legal review was made.

**Limits.**

- Peaks vary by a few percent between runs that differ by rounding. A 1e-17 m
  change of input grows to 6e-7 m in 90 ticks of a loose swinging sheet. The
  Unreal check, which passes centimetres, now allows 1e-6 m. Metre hosts still
  agree within 1e-9 m.
- Grids do not converge in wind: the gap between 17 and 33 vertices is about the
  same as between 33 and 65.
- What silk allows is not known here. Two articles with fabric tests could not be
  opened. The weight of the skirt is far below the loads such tests use, so a
  real thread should stretch less than any figure above.
- Drape was judged by eye against the former solver, not against a photograph.
  The skirt now forms fewer and broader folds.

Checks: core and thermal tests, 454 kernel rows, cloth, world, valley-rain and
framework suites, the cape in Chrome, the C program, packaged Unity and Godot
players and the Unreal headers in plain C++. Both cloth fixtures were recorded
again. Cloth provider revisions 23 to 27 replace 15, 16, 17, 21 and 22, so old
recordings are refused. Use 0878074 to replay them.

Status: experimental, independent review open. Rollback: revert to 0878074.
Next review: measured silk extension, or a grid that converges.

## 2026-12-22 · F77 · Stone into the lake

Question: what happens when a stone falls from the air into a lake a metre
deep? The owner pressed Drop rocks and saw no fall, no contact and no waves.
Owner: `plunge` in [splash.rs](../../packages/core/src/splash.rs). It replaces
guided columns on the valley page. Status: experimental.

Sources read:

- Aristoff, Truscott, Techet and Bush 2010, The water entry of decelerating
  spheres, Phys. Fluids 22, 032102,
  [doi:10.1063/1.3309454](https://doi.org/10.1063/1.3309454), equations 2 and
  12 to 14 and the trajectories of one-inch spheres. The authors' copy was read.
- Billa and others 2025, [arXiv 2509.03928](https://arxiv.org/abs/2509.03928),
  for added mass and drag after the cavity closes. Only a summary of their
  equation 16 was seen.

Duclaux and others 2007, the origin of the cavity model, was not read. No
search for corrections was made.

| Part | Basis | Limit |
|---|---|---|
| Fall | Gravity only | No air drag or spin |
| Sinking with open cavity | Added mass 0.25 and drag 0.07 from Aristoff | A smooth sphere, not a rough stone |
| Cavity walls and pinch | Their closed forms. The pinch is the first depth to close | No splash crown sealing the top |
| Sinking after the pinch | Added mass 0.5, drag 0.5 | Constant drag |
| Bed | Inelastic stop at the given depth | No bounce, roll or silt |
| Energy left to the surface | Closure: work done on the water above the pinch, put into a hemispherical cavity | Not measured |
| Collapse, rebound, rings | Linear waves in water of finite depth | Real collapse is nonlinear. No breaking, shoaling or reflection |
| Spray launch | Closure: rim speed at 1.25 radii | No drag, size or count |

Centre depth of a 25.4 mm sphere 60 ms after it enters at 2.17 m/s, against the
paper. The pinch column is the model alone:

| Density ratio | Model | Seen | Error | Pinch |
|---:|---:|---:|---:|---:|
| 7.86 | 141.1 mm | 142 mm | 1% | 69.0 ms |
| 2.30 | 120.6 mm | 108 mm | 12% | 67.3 ms |
| 1.14 | 99.3 mm | 84 mm | 18% | 65.3 ms |

Light spheres sink too deep. Stone, at 2.65, lies between the first two rows.
Nothing was tuned to close the gap. The kernel refuses densities below
1200 kg/m³ and water shallow enough for the cavity to reach the bed.

For a 0.12 m stone dropped 2.4 m into 1.2 m of water: 6.86 m/s at contact after
0.70 s, on the bed at 0.88 s, 187 J to the surface, a cavity of 0.39 m and a
rebound of 0.44 m at 1.31 s. No measured wave from a stone this large has been
compared.

Checks: six splash tests in Rust. The same
[173 values](../../benchmarks/fixtures/plunge-v1.txt) in WASM and C.
[valley-rain.ts](../../benchmarks/valley-rain.ts) follows both stones from the
air to the drawn ground. The Unity and Godot players and the plain C++ build of
the Unreal header compile with the new call. Its values were not compared there.

Decision: retain as an optional output. It takes no part in lake storage: the
rise of the lake from the stones' volume is ignored. Rollback: remove the call.
Next: a measured wave record from a large stone, and the depth error of light
spheres.

## 2026-12-22 · F93/F105 · Rain on the fire

Question: what should rain do to the camp? The owner saw drops that never landed,
a fire that ignored a downpour and dry surroundings. Owners: `hearth` in
[plume.rs](../../packages/core/src/plume.rs), `patter` in
[splash.rs](../../packages/core/src/splash.rs), `gloss`, `haze` and `incandescence`
in [look.rs](../../packages/core/src/look.rs), `pour` in
[storage.rs](../../packages/core/src/storage.rs). Status: experimental. No
independent review.

Sources read:

- Rasbash 1986, [The extinction of fire with plain water](https://publications.iafss.org/publications/fss/1/1145),
  for crib times and critical flows.
- Takahashi 1986, [IAFSS paper 1197](https://publications.iafss.org/publications/fss/1/1197),
  critical flows of 1.2 to 3.8 g/m² s.
- Hansen 2012, [a review of water on solid fires](https://www.diva-portal.org/smash/get/diva2:588138/FULLTEXT01.pdf).
- [arXiv 2310.02526](https://arxiv.org/pdf/2310.02526) and
  [arXiv 2111.15572](https://arxiv.org/pdf/2111.15572) for splashing on films.

Known from abstracts or citations only: Noaki and others 2018,
[doi:10.1016/j.firesaf.2017.10.002](https://doi.org/10.1016/j.firesaf.2017.10.002),
12 kJ of heat release lost per gram; Cossali and others 1997, the splash threshold;
Yarin and Weiss 1995, the ring; Kell 1975, water density, checked here against
IAPWS values; Carbonneau's rain law 1.076 R^0.67 dB/km, as listed by
[a review of optical links](https://arxiv.org/pdf/1506.04836). The text of ITU-R
P.1814 was not read. No search for corrections was made.

| Part | Basis | Limit |
|---|---|---|
| Heat lost | 12 kJ per gram that reaches the bed | Wind, shelter by the kettle and drops lost in the flames are left out |
| Flames out | First-order wetting, 111 s, from a crib that went out in 60 s at 6 g/m² s with 2.5 as the least | One crib fire sets the time |
| Embers | Need four times the flow of the flames | Ratio from one review |
| Relighting | By command only | Embers do not rekindle a fire |
| Visible steam | Hot gas keeps steam above its dew point until its heat falls under 0.46 of the latent heat | Air saturated at 20 °C, a linear share below the limit |
| Ring on a film | Energy of the drop kept, front at half the speed of the film | No friction. It overstates late rings, which are drawn faded |
| Beads | Launch as in the drop splash, above the Cossali threshold | An estimate, not a measured crown |
| Wet look | 20 µm hides the dry colour, 1 mm drowns the grain | Chosen by eye |
| Extinction in rain | Carbonneau's law at 1.55 µm, near neutral for millimetre drops | One rain climate. Tropical rain departs from it |

At 90 mm/h the 22 kW campfire goes out in 58 s, at 60 mm/h in about 104 s, and
below 36.6 mm/h it only weakens. [valley-rain](../../benchmarks/valley-rain.ts)
checks light rain, quenching, embers, steam, relighting and recovery.

Negative results: a dense crib in O'Dogherty's tests took about 10 minutes at
4 g/m² s where this model gives about 109 s. The first version showed steam in
proportion to the wetness of the wood. It filled the view with fog under a fire
that was still hot. The dew point rule replaced it.

## 2026-12-22 · F48/F93 · Rain that a cloth catches

Question: how much rain reaches a hanging cloth? The scenes passed it the rain on
one square metre of level ground whatever its size, shape and the wind. Owner:
`drench` in [environment.rs](../../packages/core/src/environment.rs). Status:
experimental. No independent review.

Model: every drop moves with the open wind sideways and with its fall speed
downward. The rain caught is the level rain times the shadow of the cloth along
that path, counted on 128 by 128 cells. Overlapping layers count once. For a flat
upright sheet it gives rain times wind over fall speed, times the cosine to the
wind.

Building science splits slanted rain the same way, into a part through level
ground and a part through a wall:
[Blocken and Carmeliet 2004](https://researchportal.hw.ac.uk/en/publications/a-review-of-wind-driven-rain-research-in-building-science/).
Only search extracts of that review were read. Its full text refused the request,
so its measured catch ratios are not compared here.

Limits: air that turns around the cloth, drops of other sizes, shelter by other
objects, and water that runs from one layer to the next.

Result: denim of 1.36 m² in 1.2 m/s wind and 90 mm/h holds 0.21 kg after a
minute. Before, it was full at 0.46 kg within 20 s. In calm air the silk of the
valley takes less than a fifth of what it takes at 2 m/s, checked in
[valley-rain](../../benchmarks/valley-rain.ts). Next: compare with measured catch
ratios.

## 2026-12-22 · F108 · First blind comparison with photographs

Question: can a reader tell our frames from photographs? An AI agent that had not
worked on the pages received unlabelled frames mixed with photographs of the same
subjects. It is not a human reviewer, so this does not satisfy PHOTO-7.

Result: it named all ten rendered frames. **The goal is not met.** It pointed at
hatched and stepped shadows, speckled silk, a lawn like a carpet, stones hanging
over a slope, a glove without thickness, and guide lines over the scene.

Photographs, from Wikimedia Commons and not stored here: Campfires burning wood
pits (public domain), Feu de camp 20150802 10722 (CC BY-SA 4.0), Charles James
red velvet and satin evening gown 1955 (CC0), Punchingbag (CC BY-SA 4.0), Washing
line 6053908942 and Monday is washing day, geograph 1058444 (CC BY-SA 2.0), GER
Grainau Eibsee 018 and 033 (CC BY 4.0).

Changed since: shadows widen with distance from the caster and average over a
pixel, direct light fades at grazing angles on silk, grass is drawn blade by
blade near the camera, stones rest on the lowest side of a slope, the glove and
bag were modelled again, and guide lines start off. These are presentation only.
Chrome in the VM took 9.3 to 10.4 ms a frame on the valley page against 7.8 to
8.7 before, and about the same on the other three.

Still visible: the straight neckline of the gown, regular sand. The generated
backdrops on the Campfire and Elements pages are gone. It was repeated on
2026-12-23, see below. Next: a person.

## 2026-12-23 · F105/F108 · Second and third blind comparison

Question: do frames of the playground, the Godot yard and the Unity yard pass for
photographs? Two AI agents, each new to the project, received our frames mixed with
the eight photographs of the first comparison, all cropped to 900 by 600 pixels
under random numbers. Neither is a human reviewer, so PHOTO-7 stays open.

| Set | Our frames named | Photographs named |
| --- | --- | --- |
| Before the changes below | 15 of 15 | 8 of 8 |
| After the first half of them | 14 of 14, confidence 82 to 99 | 8 of 8 |

**The goal is not met.** Four browser frames of the first set were captures from
the day before, made before the glove and the bag were modelled again. Its remarks
on the glove describe an old page.

Changed, all in presentation: flames start as separate tongues between the logs,
hide behind solid things and bend around the vessel. Char is black and glows on the
faces turned to other coals. Crowns are dark inside and light at the rim. Standing
water fills the lowest ground up to the share that PhysZ returns. Turf ends in
ragged tufts. After the second set: the lamp of the fire was cut to about a quarter,
the exposure rises under cloud, and wet stone lost its metal shine. A 3 kW fire
lights the ground at one metre with far less than a hundredth of full sun, so the
warm stain in daylight was wrong. That last step has not been judged again.

Cost: the valley page takes 11.7 ms a frame against 11.6 before, and 13.4 to 13.5
against 13.0 to 13.3 beside the fire, in Chrome in the VM. Both yards print the same
twelve state lines.

Still named: cloth without small wrinkles at its ties, repeated tree cards, the cut
neckline of the gown, rain of even brightness, embers with flat faces. Next: the
gown and the wrinkles, then a fourth set, then a person.

## 2026-12-23 · F48/F102 · Wrinkles below the cloth mesh

`wrinkles` in [fabric.rs](../../packages/core/src/fabric.rs). Status: provisional,
not calibrated, no independent review.

Question: the silk sheet has cells of 40 mm, so it cannot fold into the small
wrinkles that a camera sees at its ties. Can the solved mesh say where they are,
which way they run and how steep they stand?

Rule: a thin sheet buckles instead of taking compression. If the smallest stretch
of a triangle is μ < 1, the lost length lies in waves across that direction. For a
sine wave the excess length e = 1/μ − 1 gives the steepest slope √(4e + 3e²), a
series that holds within 0.3% up to a slope of 1, where the kernel stops.
Compression alike in every direction has no crests and gives zero.

Sources:

- Panaitescu, Xin, Davidovitch, Chopin and Kudrolli, "Birth and decay of tensional
  wrinkles in hyperelastic sheets", [arXiv:1906.10054v1](https://arxiv.org/abs/1906.10054),
  2019, read in full. Its equation 4 ties amplitude to wavelength through the excess
  width, A = CλΦ with C = 1/π for a sine wave. That is the same slope at small e.
  Its equation 2 needs thickness and tension for the wavelength.
- Cerda and Mahadevan, "Geometry and Physics of Wrinkling",
  [doi 10.1103/PhysRevLett.90.074302](https://doi.org/10.1103/PhysRevLett.90.074302),
  2003, abstract only: wavelength and amplitude scale with the stiffness of the sheet.
- Chen, Chen, Kaufman, Skouras and Vouga, "Fine Wrinkling on Coarsely-Meshed Thin
  Shells", ACM TOG, 2021, abstract only: a coarse mesh by tension field theory and
  wrinkles as amplitude and phase on top of it. PhysZ takes the amplitude only.

Checks: the arc length of the drawn sine at five slopes, the crest direction for
squeeze along each thread and for shear of both signs, any cell size, a sheet turned
in space, rejected rows. Rust, WASM and C replay three fixture rows, and so do the
packaged Unity and Godot checks and the Unreal headers in plain C++. No yard draws
the wrinkles yet, and no packaged Unreal player was run.

Limits:

- The kernel does not know the wavelength. The page draws 30 mm on the sheet and
  50 mm on the gown. These are chosen by eye. No measured bending stiffness of this
  silk was found.
- Threads can turn and slide where they cross, so a sheared weave takes some of the
  length without a wave. The slope is an upper bound.
- The wrinkles do not act back on the cloth, on its shadow or on the caught rain.
- The bodice is not solved. Its silk is cut 6% longer than the bones, a chosen
  gather, and `wrinkles` turns that surplus into folds.

Rejected: a finer mesh of 20 mm, which passes the 4,225 vertices the solver accepts.
[Later](#2026-12-23--f48f102--a-finer-silk-sheet) a mesh of 25 mm was taken.

Presentation only, in the same change: the neckline follows the chest, conifers
taper, bow and lose twigs per tree, rain streaks differ in brightness, and a closed
cloud deck removes the sun, the blue of the distance and most of the glow of the lake.

Cost: 10.3 to 10.4 ms a frame on the valley page against 9.9 before, 10.9 to 11.1
against 10.5 to 10.6 beside the fire, in Chrome in the VM. The physical GPU time is
not measured. Next: compare with photographs of silk at known shear.

## 2026-12-23 · F102/F108 · Fourth blind comparison

A new AI agent received eight browser frames, all captured in one run after the
change above, among the same eight photographs, cropped and numbered as before. It
is not a human reviewer, so PHOTO-7 stays open.

It named 8 of 8 frames, confidence 86 to 98, and 8 of 8 photographs. **The goal is
not met.** The boxing page scored lowest at 86: its room is a photograph.

Its reasons, most telling first: cloth in broad inflated folds with a rubber gloss
and no fine creases; flames of one to three smooth opaque tongues that do not wrap
the logs; rain streaks alike in depth, and puddles like a mask; conifers at even
spacing with bare trunks; hearth stones that lie on the soil without ash or a
scorched ring; a kettle without soot. The neckline of the gown is no longer named.

The wrinkles of this change are therefore present and too weak to be seen at that
distance. Tried after the review and rejected by eye: the drawn relief 2.6 and 3.4
times stronger, with a tighter highlight. Its pressed folds turned into a grid and
the silk into leather. The broad folds come from the 40 mm cells, so the next step
is the cloth itself, then the flames.

Changed since, presentation only and not judged again: flames are thin folded sheets
that part into tongues and fade at the kettle wall, the march takes short steps only
inside the flames, hearth stones are dug in, charcoal and ash lie between them, and
soot climbs the kettle. The gas column still comes from `flame`. Frame times were
taken while other work loaded the host and differ by less than their spread.

## 2026-12-23 · F48/F102 · A finer silk sheet

`Mesh::interleave` in [cloth.rs](../../packages/thermal/src/cloth.rs) and the sheet of
the valley page. The solver method, its order and its constants did not change.
Status: provisional, not calibrated, no independent review.

Question: the broad inflated folds were the first reason in the fourth blind
comparison. Do they come from the cells of 40 mm, and what do smaller cells cost?

Compared by eye in the same calm and at 3 m/s: 41 × 32 vertices at 40 mm, 49 × 39,
57 × 45, and 65 × 51 at 25 mm, plus the first and last with bending 0.004 instead of
0.035. The mesh decides: folds start at the ties and break the highlight at 25 mm. Lower
bending adds little at 40 mm and makes the hem untidy at 25 mm, so it stays.

Thread strain after 6 s, 95th percentile and largest: 1.6% and 2.9% in calm air,
3.7% and 13.1% at 3 m/s. At 40 mm it was 0.5% and 1.5%, then 2.5% and 7.0%. The finer
sheet is stretchier, because twelve steps carry the load over more rows. **This is a
loss of accuracy for a gain in shape.** The solver would need more steps to undo it.

Cost: one tick took 6.6 ms against 2.4. Every row of the sweep waited for the row
before it, as both share a vertex. The rows are now sorted into waves without a
common vertex. Rows that share one keep their order, so the result is the same to
the last bit: equal hashes of the whole cloth state after 360 ticks on both meshes,
and unchanged fixtures. Self contact chains its cells instead of allocating them, and
the SDK copies the cloth state once instead of cloning and checking it. A tick now
takes 3.9 ms, and 1.4 ms on the old mesh.

One tick with one drawing of the valley page takes 12.1 to 14.8 ms against 10.8 to
13.2 for the live page, three alternating runs in Chrome in a VM that other work
loaded. A phone was not measured. Link-time optimization and 128-bit SIMD gave no speed.

Presentation only, in the same change: cloth steps four times further off its own
shadow and always filters it. Before, a fold shaded itself where the sun grazes it,
which swallowed the satin highlight and left sparks.

Limits: the pattern of the silk is still a chosen preset. Next: compare fold
spacing with photographs of measured silk, and judge the frames blind again.

## 2026-12-23 · F102/F105 · Fifth blind comparison and the flame lattice

A new AI agent received eight browser frames taken after the finer silk, among the
same eight photographs. It named 8 of 8 frames, confidence 91 to 99, and 8 of 8
photographs. **The goal is not met.** It is not a human reviewer, and it says that
project notes in its context named an earlier review, so it was not fully blind.

Its most certain call, 99, was a defect of ours: a dotted lattice in the flames,
shipped with the thin soot sheets. A sheet is about 8 mm thick, as long as a step of
the march, so neighbouring pixels hit or missed it. Each step now takes the mean of
the sheet along its length, and the film averages three by three pixels of the gas.
Below the kettle the cooling factor jumped at one height and cut the tongues flat.
It now grows with the turn of the gas. Presentation only: the gas column from `flame`
did not change. The kettle is drawn from the curve of its profile, and shiny metal
uses the shadow filter of the cloth.

Remaining reasons, in order: no light through the silk against the sun, pale crease
lines, alike conifers in one row, rain streaks of one size and dry looking objects
in rain, the mannequin and the bag lit unlike their photographs, a staged layout.

Frame times on a quieter host, three alternating runs in the VM: 13.8 to 14.2 ms wide
and 16.0 to 16.5 beside the fire, against 13.6 to 14.2 and 15.7 to 16.7 for the page
before this change. The page before the finer silk took 14.4 to 14.8 and 17.1 to 17.3
earlier the same day, so the finer sheet did not make the page slower there.

## 2026-12-23 · F102/F104/F106 · Light through silk, a lens, and the sixth comparison

Presentation only. No solver, kernel or committed state changed.

- Silk takes sun and sky light from its far side, with the shadow of what stands in
  front of it. A worn, closed garment takes no sky light from inside. Folds are shaded
  by how far a point lies behind the mean of the 24 cm of cloth around it.
- [The lens](../../packages/playground/film.ts) focuses on the subject. Its blur is the
  thin-lens circle of an 18 mm aperture, a 50 mm lens at f/2.8, from the drawn depth.
  Blur stops at 12 pixels, and a sharp outline keeps its own pixel.
- Far conifers use their filtered outline as coverage. Young trees close the edge of the
  wood, and height follows a slow noise.
- Rain streaks vary in length, light and lens blur, and one drop in 25 is drawn instead
  of one in 50. Fixed on the way: a negative alpha outlined every streak in black.
- Puddles mirrored the sky twice, from the lake's mirror and from the environment map,
  and looked like ice. The second one is removed.

Checks: valley at 30, 60 and 120 fps matched the headless frames with the lens on,
valley-rain, surface and visual passed. Frame time in the VM, alternating with the page
before this change on a loaded host: 18.1 to 19.4 ms wide and 19.4 to 21.3 beside the
fire, against 17.3 to 21.3 and 19.5 to 20.6.

A sixth AI review of eight fresh frames among the same eight photographs named 8 of 8
frames, confidence 90 to 99, and 8 of 8 photographs. **The goal is not met.** It was not
blind: the reviewer reports that project notes in its context led it to expect these
subjects. It is not a human reviewer. Its reasons, in order: surfaces hardly respond to
the rain, broad cloth folds without creases and pull lines, soft flames and a smooth
smoke column, objects without soot, dust or dents, props lit unlike their photograph,
tidy repeated scenery, and weak contact with the ground. Closest to passing were the
bag in the gym and the campfire of Elements.

## 2026-12-23 · F102/F104 · Wet cloth, wear and soot, and the seventh comparison

Presentation only. No solver, kernel or committed state changed. The wetness comes from
the committed `gloss`. The places of patches, creases and wear are drawn.

- Wet silk darkens in patches that spread and run down, then reflects a grey sky from a
  water film. The first version mirrored the sunny sky picture under rain and showed
  orange bands. It now takes the brightness of that picture without its colour.
- Cords pull drawn creases into the hem. The solved mesh is too coarse for them.
- Reflection fades where cloth turns edge-on. Before, every fold had a pale outline.
- Splash rings are drawn only on surfaces that are close to level. The solved ring needs
  a level film, and on hanging silk it looked like white writing.
- The kettle has soot, runs and ash, logs differ in size, and the bag has scuffs, cracks
  and dirt. Damp ground shines in patches. Smoke and steam have a second, finer noise.

A seventh AI review of eight fresh frames among eight photographs, before the last three
corrections above, named 8 of 8 frames, confidence 84 to 97, and 8 of 8 photographs.
**The goal is not met.** It still saw the folder name and a list of skills, so it was not
fully blind, and it is not a human reviewer. Its reasons, in order: cloth like a stiff
sheet with smooth parallel folds and pale lines along them, fire weakly tied to its wood
and little warm light on the stones, uniform rain that barely changes the scene, uniform
surfaces, subjects lit unlike their background, and repeated plants. Closest to passing
were the bag in the gym (84) and the campfire of Elements (87).

## 2026-12-23 · F102/F104 · Shadows as fine as the folds, and firewood that burns down

Presentation only. No solver, kernel or committed state changed.

- Question: is the stiff look of the silk its physics or its picture? The same solved
  sheet was drawn with shadow texels of 8 mm and of 2 mm. At 8 mm the shadow of a fold
  broke into dots and its edge blurred. At 2 mm the same folds read as thin cloth. The
  camp now has its own map of 2 mm, and the wide one is drawn every other frame.
- The silk is drawn three times finer than it is solved, through the solved points,
  instead of twice. Its folds no longer throw dashed shadows.
- Drawn wrinkles no longer mirror a sun that stands behind the cloth.
- Logs were cones with sawn ends. They are now bent, knotted and burnt to a point, with
  thin sticks between them and burnt stubs in the bed. Their shapes are drawn.
- The lamp of the fire stands for flames 20 cm wide. As a point it burnt out the log
  tips beside it. It was not made brighter: scaling a candle, about 12 lm from 80 W, to
  this fire gives a few thousand lux on the stones, against about 100,000 from the sun.

Cost: the fastest of eight runs, each the 20th percentile of 300 frames in the VM, went
from 19.3 to 21.0 ms in the wide view and from 20.0 to 27.5 ms beside the fire. **That is
37% slower beside the fire, and its cause is not found.** A later run that removed one
part at a time was useless, because the host was busy: one build gave 31 to 102 ms.

No blind review has judged these changes. **The goal is not met.**

## 2026-12-23 · F105/F109 · Fire spread and hose streams

Two kernels for the application First Due. Every host can call them.
[blaze.rs](../../packages/core/src/blaze.rs) spreads fire between up to 64 separate
pieces of fuel and puts water on them. [jet.rs](../../packages/core/src/jet.rs) solves a
fire hose from the pump to the target. Both are deterministic pure functions. The host
carries their state.

**Fire.** Release grows with the square of time up to a supplied peak. Flame height, gas
speed, temperature and width come from the existing [plume laws](#fire-and-steam-plumes).
A fixed share of the heat radiates evenly along the leaning flame axis. Far away that sum
is the point source of [NIST SP 1026](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.1026r1.pdf),
eq. 3.83. Hot gas adds 31 W/(m² K). Wood ignites after the time measured by
[Tran and White, 1992](https://webharvest.gov/peth04/20041015071914/http://www.fpl.fs.fed.us/documnts/pdf1992/tran92b.pdf).
Water that boils off takes heat by the same law as rain on the campfire.

| Southern pine | Measured | Model |
|---|---|---|
| 15 kW/m² | 570 to 909 s | 548 s |
| 22 kW/m² | 84 to 85 s | 94 s |
| 34 kW/m² | 26 to 35 s | 25 s |
| 51 kW/m² | 5 s | 9 s |

The authors left 51 kW/m² out of their fit. The table checks the implementation against
the data behind its law. It is not an independent validation.

**Hose.** Friction follows Darcy with one factor, 0.0145, from the 2 Q² psi per 100 ft of
the [San Diego drill manual](https://www.sandiego.gov/sites/default/files/2025-03/fire-rescue-drill-manual-chapter-15.pdf).
It matches that handbook within 3% at 2½ and 1½ inches. Doull and Huynh (17th
Australasian Fluid Mechanics Conference, 2010) measured about 0.05 in small canvas hose,
so an unlined line loses more than this model says. The stream slows down in
proportion to its speed through the air, which has the closed form of
[Hou et al., 2021](https://techscience.com/fdmp/v17n5/43059/html). Its one constant was
first set by a reach rule read only in a search summary. Measured reaches replaced it on
the same day, see [Hose water on walls and ground](#2026-12-23--f109--hose-water-on-walls-and-ground).

**Checks.** Fifteen Rust tests cover the two kernels and the changed plume: growth, burnt
heat, near and far flux, climbing against crossing, wind, extinction, wet neighbours,
shared water, flow, friction, reach, arcs in wind, tank and refused input. A shared
fixture compares Rust, WASM and the C ABI. The Unity, Godot and Unreal wrappers have
matching checks that were not run for this change.

**Limits.** No fire test with several burning items has been compared with this model.
Rooms, ventilation, flashover, burning drops, soot blocking and walls between two fires
are missing. Embers are missing, although they carry real wildfires. The film that a wall
keeps, 0.2 kg/m², is an assumption. The kernels must not support training or planning.

**Application rules, outside PhysZ.** Peak release, growth and heat content of windows,
roofs and trees are authored. Because rooms and embers are missing, the game lights the
nearest dry opening at a set pace while anything burns. Its page says so. Difficulty was
set with a scripted player, not with people.

## 2026-12-23 · F109 · Hose water on walls and ground

The first stream of First Due ended at its target and touched nothing else.
[jet.rs](../../packages/core/src/jet.rs) now follows it to the first triangle it meets
and splits the water there. `rinse` in the same file runs what stays.

**Reach.** The maker's sheet
[Flow & Reach Data, Turbojet Nozzles Rated at 100 Psi](https://media.idexcorp.com/m/1f213f936c5c73c9/original/Flow-Reach-Data-for-Turbojet-Nozzles-Rated-at-100-Psi.pdf)
(Akron Brass) lists flow, pressure and effective reach of straight streams at 32 degrees
in still air. The speed follows from the pressure and an equal bore from the flow. In 41
rows a free fit gives a drag time of 2.65 s times the bore in inches to the power 1.03.
The model uses the power 1. The fit misses the rows by 8.6% rms, at worst by -13% and
+26%. One row (125 psi, 140 gpm, 100 ft) breaks the order of its table and was left out
as a likely misprint. The former constant, 1 s, made streams fall 47 to 65% short.
Limits: the nozzles are adjustable ones, not smooth bores. The height of the nozzle is
not given and 1 m was assumed. The sheet counts the reach where most drops fall. The rule
of Freeman (1/2 p + 26 ft at 3/4 inch, quoted in the FSRI report below) gives about half
of that, because it ends where the stream begins to break apart.

**Splatter.** [Bhunia and Lienhard, 1994](https://web.mit.edu/lienhard/www/splattering_during_turbulent_liquid_jet_impingement.pdf)
measured the share of a turbulent jet that a wall throws back. The kernel reads the
plateaus of their figure 5: 2, 14, 30, 37 and 75% at Weber numbers of 1450, 3000, 5500,
7300 and 31 000. Below 25 bores of distance the share rises in a line, which is rough. A
fire hose has a Weber number near 200 000. The authors stop at 31 000 and call use above
a Reynolds number of 100 000 doubtful, so the held 75% is an extrapolation. For slanting
hits the speed along the normal is used, which is an assumption. The
[FSRI water mapping report](https://fsri.org/sites/default/files/2021-07/DHS2013_Part_I_Water_Mapping.pdf)
of real hose streams measured where water lands in rooms, not this share.

**Spread and film.** The radius of the wetted patch follows equation 4 of
[Aouad et al., 2016](https://arxiv.org/pdf/2407.14555), measured only from 0.5 to 4 L/min
and 2.6 to 21 m/s. The film runs down as a laminar Nusselt film. Real films of this flow
are turbulent. How much timber and soil take up, how fast, and the depth that level
ground keeps are authored.

**Not modelled.** Where the stream breaks up, how wide it gets and the size of its drops
have no source here. Those looks are drawn. So are the splash on a wall, the foam on the
lake, the drops of a roof edge and how far a flame sinks as its fuel gets wet.

**Checks.** Twelve Rust tests cover reach against 11 of the rows, friction, wind, first
contact, the split, mass on the sheets, uptake and refused input. The shared fixture
compares Rust and WASM, and the native check passes. Unity, Godot and Unreal have
matching checks that were not run for this change.

## 2026-12-24 · F110 · Ground, soil, rain and river

First laws of [`forest@0.1`](UNIVERSE.md#what-f110-measured): water on the ground in
[surface.rs](../../packages/core/src/surface.rs), water in the ground in
[ground.rs](../../packages/core/src/ground.rs). Searched for well-balanced shallow water
schemes, thin overland flow on steep cells, analytic test cases, Manning values of
streams, and hydraulic values of loam.

**Surface water.** The first attempt followed the hydrostatic reconstruction of
[Chen and Noelle](https://www.igpm.rwth-aachen.de/forschung/preprints/440) with
an HLL flux and depths in the cells. A film of a few millimetres on a slope of 0.2 came out
60% too thin at 4 m cells. [Delestre et al., 2012](https://arxiv.org/abs/1206.4986) describe
this limit of reconstruction when the step between cells exceeds the depth. We dropped it.
The model now keeps depths in cells and discharge on faces, after
[Stelling and Duinmeijer, 2003](https://doi.org/10.1002/fld.537). Only the abstract and
later descriptions were open to us, so the discretisation is ours to defend and not a
checked copy of theirs. Friction is Manning, implicit.

| Case | Limit | Result |
|---|---|---|
| Lake over uneven ground, 500 steps | 1e-12 m | passes |
| Dam break on wet ground, exact solution of Stoker, 2, 1 and 0.5 m | mean depth error under 0.03 m and 0.015 m, falling 1.3 times per halving | passes |
| Stream, slope 0.01, against Manning at 4, 2 and 1 m | 3% | passes |
| Film of 3 mm, slope 0.2, against Manning at 4, 2 and 1 m | 3% | passes |

[SWASHES](https://arxiv.org/abs/1110.0288) collects more analytic cases. We did not run them.

**Ground water.** A topsoil takes in water by Green and Ampt and drains with the power law
of Clapp and Hornberger. Below it, free water flows sideways by Darcy and Dupuit. Against
the exact Green and Ampt curve, steps of a minute take in 6% too little in the first
nine minutes. Steps of 1 s stay within 0.3%. A mound between two ditches is within 1% of the
Dupuit solution at 4, 2 and 1 m.

**Values.** Porosity 0.435, exponent 2b + 3 near 13 and conductivity 3.47e-5 m/s are those of
sandy loam in Clapp and Hornberger, 1978. Suction 0.11 m is that of Rawls et al., 1983, for
sandy loam. The river takes Manning 0.045, inside the range of natural streams with stones in
[Barnes, 1967](https://pubs.usgs.gov/publication/wsp1849). Three values are assumptions with
no source: 3e-4 m/s sideways, field capacity 0.25, and Manning 0.4 for the forest floor. No
value belongs to a real place.

**Rain on the whole forest.** Four hours of 25 mm/h after ten dry minutes, inflow 1.8 m³/s:

| Cell | Outflow before, m³/s | Peak, m³/s | Soaked in, m³ |
|---|---|---|---|
| 8 m | 0.001 | not run on | |
| 4 m | 1.734 | 1.840 | 6,223 |
| 2 m | 1.810 | 1.861 | 6,204 |
| 1 m | 1.880 | 1.927 | 5,974 |

At 8 m the river is one cell wide and does not flow. The other three have not converged:
the flow before the rain still grows as cells shrink. The test in the repository runs 4 and
2 m only, because 1 m takes minutes.

**Rain between turns.** Each row of ground takes its turn once a minute. The first version gave
it a full minute of the rate at that moment, so 0.1 s of 500 mm/h added 2.13 m³ instead of
0.91 m³. An independent review of the code found it. Each row now collects the rain that fell
since its last turn. The books match the prescribed rain within 1e-6 m³ after 15 minutes.

**Not covered.** A measured hillside, evaporation, roots, burrows, more
than one soil, erosion, and an independent review of the method.

### Measured rivers

Question: does the water run as deep as in a real river of stones? Reviewed on 2026-12-25.

**Chosen.** [Barnes, 1967](https://pubs.usgs.gov/wsp/wsp_1849/pdf/wsp_1849.pdf) gives discharge, sections
and fall of the water for rivers in flood, and for eleven of them the size of the stones. Friction
comes from those stones by [Limerinos, 1970](https://pubs.usgs.gov/wsp/1898b/report.pdf), n = 0.0926 R^(1/6) /
(1.16 + 2 log10(R/d84)) in feet, with the depth in place of R. He fitted it to other rivers. The Merced is
in his fit, so it is left out. The slope is that of the energy line between the first and last section. Each
river runs through the forest's own water law as a straight channel of its mean width until it is steady, at
4, 2 and 1 m cells. All three sizes agree within 1%. Nothing was tuned.

| River | Width, m | Measured depth, m | Friction from stones | Barnes | Depth here over measured |
|---|---|---|---|---|---|
| Clark Fork at St. Regis | 130.8 | 4.98 | 0.037 | 0.028 | 1.16 |
| Clark Fork above Missoula | 88.2 | 3.88 | 0.042 | 0.030 | 1.16 |
| Blackfoot near Ovando | 59.1 | 1.86 | 0.043 | 0.031 | 1.22 |
| Spokane at Spokane | 90.0 | 4.42 | 0.043 | 0.038 | 1.07 |
| Middle Fork Flathead | 55.4 | 2.68 | 0.043 | 0.041 | 1.03 |
| Grande Ronde at La Grande | 34.7 | 1.66 | 0.039 | 0.043 | 0.92 |
| South Fork Clearwater | 46.2 | 2.68 | 0.049 | 0.051 | 0.96 |
| Rock Creek Canal | 7.6 | 0.40 | 0.075 | 0.060 | 1.13 |
| Boundary Creek | 25.5 | 1.29 | 0.055 | 0.073 | 0.83 |
| Rock Creek near Darby | 15.0 | 1.13 | 0.059 | 0.075 | 0.86 |

The limit of 25% in the test was set after a first estimate by hand, so it guards against change and
is no blind forecast. The error is that of the friction. It is too smooth for the two steep creeks, where
boulders break the surface, and too rough for the large rivers. For the forest's river, 0.38 m deep
in the middle, stones of 16 cm would give 0.050 by the same formula. Its file says 0.045.

**Limits.** One mean depth per river. Bends, pools, banks with trees and the spread of speed across
the channel are not compared, and neither is a flood that rises and falls.

### Rain that swells the river

Question: why did heavy rain leave the river as it was? The owner asked. In 100 mm/h for
50 minutes the outflow stayed near 1.9 m³/s, because the soil takes in 125 mm/h and only the
valley itself caught rain. The river also comes from further up, where it rains too.

**Catchment above.** Runoff is the rational method, share × rain × area, through one linear
store. All three values are assumptions about no real place: 0.5 km²; a share of 0.3, as a
[town code](https://codelibrary.amlegal.com/codes/winchester/latest/winchester_in/0-0-0-1962)
lists for steep woodland on sand; a lag of 350 s, which is 0.6 of the time of concentration
that [Kirpich's equation](https://www.txdot.gov/manuals/des/hyd/chapter-4--hydrology/section-11--time-of-concentration/the-kirpich-method.html)
gives for 1 km of channel at a slope of 0.1. Kirpich belongs to farm land. Real forest soil
sheds little until it is wet, which a fixed share leaves out.

**A river that moved.** After 55 minutes of that rain the inflow jumped 109 m sideways. It was
shared among all cells of the first row by depth, and a hollow at the edge had filled. The
river lost up to 70% of its water for some minutes. Inflow now enters only through the bed.

**Needless steps.** The time step took the discharge over the depth of a cell. Where water falls
off a stone that depth is a film, so the solver saw 60 m/s and took nine steps. It now takes
the depth over the face, which is what carries the momentum. A minute of flood costs a
fifth to a sixth of before. Peaks at 4 and 2 m are the same to 1e-3 m³/s.

**Rings.** Waves near 3 cm follow Craeye et al., 1999, who measured 2.2 and 2.8 mm drops.
Read in a search summary, not in the paper. They are drawn, not solved.

**Next to films of rain.** The page was laid beside free clips from Mixkit:
[rain on a river](https://mixkit.co/free-stock-video/rain-drops-on-river-water-45571/),
[on a lake](https://mixkit.co/free-stock-video/rain-falling-on-the-water-of-a-lake-seen-up-18312/),
[a river after rain](https://mixkit.co/free-stock-video/river-flowing-after-the-rain-15337/) and
[rain in a forest](https://mixkit.co/free-stock-video/heavy-rain-in-the-forest-9670/). The clips are
not in the repository. In them each landing drop is a dark speck with a bright tip, a few strong
rings stand out of a fine texture, flood water is pale khaki and streaks are long and faint.
The page now draws these. Still missing: white water where a flood meets stones and the
brightness of an open sky. One reader compared stills, not motion.

**How many drops land.** Reviewed 2026-12-25. The page drew 42 splashes on a square metre each second
in the heaviest rain, a number that nobody had checked. `landings` in
[arrivals.rs](../../packages/core/src/arrivals.rs) now gives it: the sizes of
[Marshall and Palmer 1948](https://phaustin.github.io/a301_eoas/notebooks/week9/marshall_palmer.html)
times the fall speed of Atlas et al. 1973. At 96 mm/h about 1,600 drops over 2 mm land. The same sum
carries within a quarter of the rain that was asked for. Within 2 m of the camera the page draws them
all, further off about one in ten. Limits: the law is a mean over steady rain and overstates small
drops. That 2 mm is where a splash becomes visible, and how high the jets rise, are our assumptions.
Each drop near the camera now sends out its own train of waves from where it lands, and the trains add
up in one texture, so they cross and cancel. All trains share one wave length of 3 cm. Real ones
hold a range of lengths, and how steep a train starts was set by eye.

**Rain for the whole view.** Reviewed 2026-12-29. The forest page hung its rain on the height of the
river. On a bank 10 m higher none fell, and all streaks had one width and one tilt. Now PhysZ gives what
the picture needs and the page only draws it (`wind`, `cover` and `drops` of `forest@0.3`):

- *Drops in the air.* `shower` in [arrivals.rs](../../packages/core/src/arrivals.rs) splits the law of
  Marshall and Palmer over 1 mm into 16 drops of equal number, each with the speed of Atlas et al. At 100 mm/h that
  is 1,080 drops in a cubic metre, 1 to 3 mm wide, at 4 to 8 m/s. Number times speed gives `landings`
  within 1%.
- *Light.* A metre of rain takes twice the cross section of its drops, as for all drops much wider than
  the wave length. That is 0.66% a metre at 100 mm/h.
- *Drips.* Crowns pass on what they cannot hold as drops of 5 mm that fall from half the height of the
  wood, with drag that grows with the square of the speed. They carry the water of the model's `drip`
  within 0.1%. The width is a choice. Under a yellow poplar half of the water fell in drops over
  [5.4 mm without leaves and 3.3 mm with leaves](https://agu.confex.com/agu/fm14/webprogram/Paper13941.html), and a
  study of beech splits its drips [at 5.5 mm](https://meetingorganizer.copernicus.org/EGU23/EGU23-2558.html).
  Abstracts read, not the papers.
- *Chance.* Each drop has its place from the seed of the forest. Gusts and crowns of the model make rain
  dense here and thin there, and the wind of the model tilts it, small drops more.

By eye: how bright a streak is (3 to 12 times its true cover, as drops gather the light of the sky), how far
single streaks stand out, how eddies crowd drops, that crowns thin fine rain by up to 60%, and how high splashes on
land rise. Beside the [clip of rain in a forest](https://mixkit.co/free-stock-video/heavy-rain-in-the-forest-9670/)
the fine uneven texture and the tilt agree. The clip has more and longer streaks, as its lens looks from
afar. One reader compared stills, not motion. Within 5 m the page draws one drop in twenty beyond 2 m.
Splashes on land show one in ten. Nothing of this feeds back, so histories keep their bits.

### Light and small water for the picture

Question: which laws did the forest page still hold, and who owns them now? Reviewed 2026-12-29.

[sight.rs](../../packages/core/src/sight.rs) and [its forest side](../../packages/replay/src/forest/sight.rs)
now give every number that the forest page used to compute or hold. Fields and `sight` in `about` list
them. All are read from the state and act on nothing, so the digests of all three forests are unchanged.

| What | Law | Against the old page |
|---|---|---|
| Mist against light | Twice the cross section of the drops, 1.5 m / (ρ r), with the drop radius of the model that lets them sink | Changed. The page took 8 µm everywhere. 1e8 drops in a cubic metre give 6.2 µm at 0.1 g/m³ and 9.8 µm at 0.4 g/m³, so thin mist now hides more |
| Beam and sky under mist | Decay along the slanted path, and the `VEILS` law that warms the ground | The page held a second copy of that law. Now one |
| Rings of drops | Waves of 3.14 cm on deep water: ω² = g k + σ k³ / ρ, and the slope of ω over k | Same: 50.4 1/s and 0.184 m/s. The far sheet now fades as the near rings do, and is 1.3 times stronger to keep its brightness |
| Thrown drops | A body that falls, for 128 shares of speed and angle | Same arc in 16 straight pieces. Which drop gets which share changed |
| Slant of rain | Wind over the speed of each drop | Same. The far veils now use the same gusts and crowns as the drops, where two sets of numbers stood |
| Foam, damp ground | Thresholds of the page, now found in each cell | Same thresholds, applied before the smoothing between cells |
| Colours and takes of water and soil, colour of low sun, haze, flutter of leaves | None. By eye, as before | Same values, owned by Rust. The bed is bent by 1 - 1/n = 0.25 where the page had 0.3 |

Ten pairs of frames before and after differ by at most 1.4 of 255 on average, the most in morning mist.
They are renders by the processor, not by a graphics card. One reader compared stills, not motion.

Gultepe et al. 2006 fitted the [sight in warm fog](https://ams.confex.com/ams/pdfpapers/103909.pdf) to the
product of its water and its number of drops, which supports using the number. Our law has one size of drop
where fog has a range. Only summaries were read. The number of drops, 1e8, is still a choice.

**What a shader still does.** A pixel needs its own path, so shaders take the exponential of a path times a
number that Rust gave, and read rows of an arc. They hold no number of a law. Noise, foam webs, ripples on
the stream, moss and the shape of the wet edge at the river are drawn.

### Stones that water moves

Question: which forces decide whether a river moves a stone, and does a simple balance agree
with floods? Searched on 2026-12-24 for incipient motion of boulders.

**Chosen.** [stones.rs](../../packages/core/src/stones.rs) treats each stone as a sphere with
weight, buoyancy, drag, lift and the pit it lies in. It moves when these outweigh the rim of the
pit, so the threshold follows from the depth of the pit and is not entered as a speed.

| Value | Taken as | Status |
|---|---|---|
| Density | 2,650 kg/m³ | Common value for granite and quartz |
| Drag, lift | 0.95, 0.178 | Between a sphere and a cube, and the lift used in boulder balances. From memory, the primary papers were not opened |
| Sink into the bed | 0.1 of the radius, 26° to roll out | Assumption |
| Loss while rolling | 0.15 of the normal force | Assumption |
| Speed kept after a blow | 0.2 | Assumption |

**Against floods.** Costa's law for the mean speed at which floods moved boulders,
0.27 d^0.40 with d in mm, as a [CSDMS manual](https://csdms.colorado.edu/w/images/Read_me.pdf)
gives it. No value above was tuned to it.

| Width | Here | Costa |
|---|---|---|
| 0.1 m | 1.15 m/s | 1.70 |
| 0.3 m | 1.98 m/s | 2.64 |
| 0.6 m | 2.80 m/s | 3.49 |
| 1.2 m | 3.96 m/s | 4.60 |

Our stones move at 0.68 to 0.86 of that speed. They lie loose, while his were measured from
deposits. [Bressan et al. 2018](https://pearl.plymouth.ac.uk/handle/10026.1/11880) found that
such balances overestimate what a boulder in shallow, partly covering flow needs.

**Limits.** A sphere rolls further than a slab. Water loses no momentum to a moving stone, and
stones narrower than half a cell do not steer it. No stone breaks or wears. No measured river
has been compared.

### Banks that give way and trees that fall

Question: how much soil does a flood take from its banks, when does a bank slide, and when does a
tree lose its hold? Searched on 2026-12-24 for bank erodibility, slope stability with pore water,
canopy storage and tree anchorage.

**Chosen.** [banks.rs](../../packages/core/src/banks.rs) takes soil in proportion to the drag above
a threshold. A slope stands by friction, cohesion and roots, less the water in it. Taken soil
travels with the water and settles where it slackens. [trees.rs](../../packages/core/src/trees.rs)
is a stiff rod on a plate of roots. It falls when its weight and the water at its stem outweigh
what is left of the ground under the plate.

| Value | Taken as | Status |
|---|---|---|
| Drag that starts to take soil | 2.2 Pa | Median 2.22 Pa of jet tests on stream banks, 0 to 21.91 ([Clark and Wynn 2007](https://vtechworks.lib.vt.edu/bitstream/handle/10919/48200/SW6621.pdf?sequence=1)). Read in an extracted summary, the tables were not checked |
| Soil taken per drag | 3 cm³/(N s) | **Set high on purpose**, so that a flood shows within an hour. The same tests have medians of 0.10 to 0.13 and reach 6.08 |
| Rain that crowns hold | 2.5 mm | Inside 1.9 to 4.3 mm for Douglas-fir ([HESS 22, 3701, 2018](https://hess.copernicus.org/articles/22/3701/2018/)) |
| Cohesion and friction of the bank | 3 kPa, 0.65 | Assumption for sandy loam |
| Cohesion that roots add | up to 8 kPa | Assumption. No primary source opened |
| Moment that roots withstand | 130 N m per kg of stem | From memory of pulling tests. No primary source opened |
| Drip lag, soil of a flood from above, drag share of the bank | 300 s, 1.5 kg/m³, 0.75 | Assumptions |

**Observed.** A flood of 40 m³/s with 80 mm/h of rain moved 6 m³ in 15 minutes and 66 m³ in an
hour. The lowest cell lost 0.28 m and no tree fell. At the first flow nothing erodes, and
5.5 m³ creep in the first half minute, when ground water finds its place. Soil that lies, floats
and has left adds up to 0.05 m³ of 903,293. A tree of 28 m with half its roots dug away falls in
less than 13 seconds. No value was fitted to a river.

**Limits.** Cobbles armour the bed, so it does not deepen. One grain size. A cell slides to its
neighbour, so a slump has no shape finer than a metre. Fallen trees do not float, break or strike
others. No wind. Roots hold until the tree falls and rot never.

**Steps of the water.** The step was limited by 2√(gh) and a share of 0.7. The scheme updates depth
with the new discharges, which is stable on waves up to √2·√(gh) over two axes, so the limit is now
that with a share of 0.9. Outflow of the flood changes by 0.7%, the dam break still converges at
2, 1 and 0.5 m, and one second of flood in WASM went from about
120 to 54 ms, together with a tighter loop that by itself changed no bit.

### Water that breaks

Question: when does the river throw drops, and how high? Searched on 2026-12-25 for strong turbulence
at a free surface.

**Chosen.** `leap` in [splash.rs](../../packages/core/src/splash.rs) gives a drop no more energy per
mass than the water had, so it rises at most v²/2g. The surface holds while that energy cannot lift a
lump of its own size against weight and tension. For water at 20 C the least speed is 0.33 m/s. This
is our own estimate from those two forces. [Brocchini and Peregrine 2001](https://www.cambridge.org/core/journals/journal-of-fluid-mechanics/article/dynamics-of-strong-turbulence-at-free-surfaces-part-1-description/C600E1A3806B22028BE990CD4BC79C3D)
sort surfaces by speed and size of the turbulence in the same spirit. Only the abstract was read, so
their borders were not compared.

The speed comes from two places. Over a hole that is dug, water falls as deep as the ground went.
Where two streams meet, each brings half of the speed at which they close.

**Observed.** The river at rest throws less than 1 cm. A hole 0.8 m deep throws 0.8 m, and the water
that rushes in afterwards 0.18 m.

**Limits.** Spray is read from the flow. It takes no water or energy from it and wets nothing. No air
drag, which matters for fine drops. Speeds are means over a metre, so a jet at a stone is too low.
Stones and trees that fall into the river throw nothing up. How many drops fly, how large they are and
which way they go is drawn, as is the time that foam lasts. No splash was compared with a film.

## 2026-12-26 · F111 · Sun, air and local climate

Second step of the [forest](UNIVERSE.md#steps). Question: does air under trees come out cooler
and damper than in a clearing, and does mist form from water that left the ground, when no law
says so? Regime: 256 m of forest, air to 128 m in 8 m cells, one day, winds under 12 m/s.
Baseline 3b72ccd.

**Search.** Queries on 2026-12-26: temperature offsets under canopies, evaporation at the forest
floor, water in radiation fog, wind and drag in canopies, open microclimate models, mixing in
stable air, force-restore ground, conductance of conifers, warm radiation of a clear sky.
**We read summaries of the results, not the papers.** A tool that was to open six of them stopped
before it returned anything. Every measured range below is therefore second-hand, and the
comparison stays open until somebody has read the originals.

| Range that we test against | Where it is said to come from |
|---|---|
| Hottest hours cooler by about 4 °C under trees, coldest hours warmer by about 1 °C, over 50 paired studies | [De Frenne et al., 2019](https://jyx.jyu.fi/jyx/Record/jyx_123456789_61772) |
| Net radiation at the floor about a fifth of that above, floor evaporation under 0.5 mm a day, in a leafy wood | [Wilson et al., 2000](https://nature.berkeley.edu/biometlab/pdf/wilson_ddb_agfm_200_100_1.pdf) |
| Fog holds 0.01 to 0.4 g/m³ of water. Deposition on the ground and on trees erodes it | [Mazoyer et al., 2017](https://acp.copernicus.org/articles/17/13017/2017/) and its reviews |

A 1 m model with leaves from laser scans, [ForEdgeClim, 2026](https://gmd.copernicus.org/articles/19/4661/2026/),
is the closest recent work we found. We did not compare with it.

**Limits, fixed before the first run of the whole forest.**

| Case | Limit |
|---|---|
| Sun against the almanac in `solar.rs` | 0.6° |
| Shade of a crown, summed over the ground, against half its leaf area, at 1, 0.5 and 0.25 m | 3.2% at 1 m, falling with the cell |
| Ground under a daily wave of heat against the half space | 3% of the swing, 6% of the delay |
| Wave in layered air against its exact pace, at 16, 8 and 4 m | 5%, not worse on finer cells |
| Water and warmth of the whole forest | 1e-9 of the water that moved, 1e-9 of the warmth that came in |
| Same place, same weather, trees standing or cut over 40 m, clear day | Air under the trees cooler by 0.3 to 6 °C in the hottest hours and damper. Warmer by 0 to 3 °C before dawn |
| Net radiation at the floor under trees at noon | 5 to 30% of that above |
| Evaporation of the floor, and of the whole forest, over a clear day | Under 1 mm, and 1 to 6 mm |
| Mist in a clear, calm night | 0.01 to 0.5 g/m³ in the lowest air, gone by noon |
| Mist when no water may leave the ground, the leaves and the river | Less than a tenth of that |
| Cells of air of 16, 8 and 4 m | The sign of every difference holds |
| Cost | 5 ms for one second in WebAssembly on the machine of F110, on top of `forest@0.1` |

**What we built.** Light: the sun after Cooper, beam and sky after Liu and Jordan, clouds after
Kasten and Czeplak, crowns as spheroids of leaves. Warm radiation passes leaves and mist up and
down. Ground, river and leaves each balance light, heat and vapour. Air flows without piling up,
rises when warm or damp and is slowed by leaves. It cannot hold more vapour than it can hold, and
the rest is drops that sink. No law names fog or shade. Code:
[light](../../packages/core/src/light.rs), [air](../../packages/core/src/air.rs),
[climate](../../packages/replay/src/forest/climate.rs).

**Results on 2026-12-26**, against the limits above. Air in 8 m cells and ground in 8 m cells
unless named otherwise. The commands are in [RB-001](../runbooks/RB-001-check.md#targeted-checks).

| Case | Result | |
|---|---|---|
| Sun against the almanac | 0.35° | holds |
| Shade of a crown at 1 m | 0.9% | holds |
| Daily wave in the ground | 7.56 K for 7.57 K, 3.00 h late | holds |
| Wave in layered air | 88.0, 86.5 and 86.1 s at 16, 8 and 4 m for 85.4 s | holds |
| Water and warmth of the whole forest | Under 1e-9 in half an hour with rain, wind and felled trees, 16 m air | holds |
| Clearing of 40 m, warmer at 11 to 16 h | 0.10 to 0.31 °C at 8 m, −0.11 to 0.14 °C at 16 m | **fails**. One hour of five reaches 0.3 °C |
| Before dawn, trees warmer | 0.05 to 0.07 °C at 8 m, nothing clear at 16 m | holds, and is close to nothing |
| Light and warmth that the floor under crowns keeps at noon | 37 to 38% of that above | **fails**, limit 30% |
| Vapour from the floor in a day, and water that leaves through the lid | 0.45 mm and 1.4 mm | holds |
| Mist in the night, lowest air | 0.42 g/m³ at 16 m, 0.43 g/m³ at 8 m. Gone by 8:30 | holds |
| The same with no water from ground and leaves | 0.000 g/m³ at both | holds |
| Sign of every difference at 16, 8 and 4 m | At 16 m the clearing is cooler until noon. 4 m was not run for the whole forest, as a day would take hours | **fails** |
| Cost in WebAssembly | 6 ms on top of 14.5 ms. 20.5 ms together | **fails**, limit 5 ms |

**What we learned.**

- Mist hangs on the damp of the afternoon before. With 72% at 14 °C the night stays almost clear,
  with 73.5% it is a layer some 70 m deep, with 75% it reaches the lid and four times the water is
  in the air. We chose 73.5% after seeing the three. The morning in the description is therefore an
  example, not a forecast. In one drier evening 8 m cells of ground made mist and 4 m cells did not,
  as a wide cell of river gives more vapour. After a shower both agreed.
- With 75% the lowest air reached 0.51 g/m³, above the limit.
- Clear air does not radiate here, only leaves, ground and drops do. Real nights cool the air
  itself. This may be why the start of the mist is so sharp. Not tested.
- The shade is felt by the ground much more than by the air, whose lowest cell is a mean over 8 m
  and mixes with its neighbours. The studies above measured near the ground. We did not add a rule
  that would make the difference larger.
- Air takes a turn every two seconds to save time. We did not lay one night with one-second turns beside it.

**Verdict.** Mist from the water of the forest is adopted. The coolness under trees has the right
sign at 8 m and is too weak, so that claim stays open. Independent review is due.

## 2026-12-27 · F116 · Wind in the trees, wood in the water

Question: which few laws let everything in sight answer the wind, the water and a hand?
Searched on 2026-12-27 for sway and drag of conifers, gusts over canopies, water entry, and when
logs move in rivers. Most papers were read through abstracts and search extracts, not in full.

**Limits.** For gusts, sway and splashes the checks were written with the laws. No numeric limits
were fixed before tuning, which [RB-003](../runbooks/RB-003-scientific-review.md) asks for. That is a
gap of this review, and the results below are checks of the code, not evidence about real forests.

**Chosen.**

| Law | Built as | Source |
|---|---|---|
| Sway of a stem | Uniform cantilever in its first mode, 9.5 GPa, 5% of critical damping plus that of the air | [Jackson et al. 2019](https://discovery.ucl.ac.uk/10078184/1/Jackson%20et%20al%20%282019%29%20An%20architectural%20understanding%20of%20natural%20sway%20frequencies%20in%20trees%20-%20accepted.pdf) for stiffness. Damping is an assumption |
| Drag of a crown | 0.47, face down by about 40% at 20 m/s | Rudnicki, Mitchell and Novak 2004, extract |
| Gusts | Eight plane waves, eddies 8 shear lengths apart that travel at 1.8 times the wind at the tops | Raupach, Finnigan and Brunet 1996, as cited by [arXiv:1601.07960](https://arxiv.org/abs/1601.07960). Strength (0.5 and 0.4 of the mean) and spread are chosen |
| Splash of what falls in | Momentum shared with the water driven aside | von Karman 1929 |
| A falling stem that strikes another | The blow peaks at the pace of the fall times the root of stiffness and inertia. The other stem is torn out above 130 N m per kg | Our estimate, same anchorage as in F110 |
| Logs, branches and fallen trees | Stiff rods in up to 32 parts with weight, buoyancy, drag and contacts | Balance of forces as in [Braudrick and Grant 2000](https://doi.org/10.1029/1999WR900290). Abstract and extracts only |
| Plants that a hand presses | First mode of a blade of grass of 25 cm, 5.45/s, with 10% of critical damping | Cantilever. Damping and the 800 kg/m³ of fresh grass are assumptions. How far a touch reaches is drawn |
| Foam and eddies | Carried by the flow, eddies die as in the k-epsilon model with 0.07 of the depth | Constant 0.09 as in [OpenFOAM](https://doc.openfoam.com/2606/tools/processing/models/turbulence/ras/linear-evm/rtm/kEpsilon). The length is an assumption |

Assumed without a source opened: dead wood 600 kg/m³, fresh 900, drag 1 across a stem and 0.05
along it, 0.2 m² of twigs per kg of limbs, friction 0.6 and 0.15 for rolling, damping of bobbing
wood 15% of critical, foam that lasts 2 s and is full at 2.2 m/s.

**Checks.** `cargo test -p physz-core --lib` with `wood`, `froth`, `trees` and `gusts`, and the tests
`wind` and `wood` of `physz-replay`.

| Case | Result |
|---|---|
| Log of 600 kg/m³ on still depth, stream of 0.8 m/s | Floats with 60% under water within 2% of its width, drifts within 0.03 m/s of the stream |
| Log on a slope with friction 0.6 | Holds at 0.45, slides at 0.75 near g (sin − 0.6 cos) |
| Log that drifts in still or running water | Takes from the stream the momentum that it gains, to 1e-9 N s |
| Two logs that meet | Share their momentum to 1e-9 |
| Log that drifts against a stem | Stops, swings round and goes on |
| Forest without wind or flood | None of 460 logs and branches moves in 10 s |
| Eight trees cut across the river, then 40 m³/s for two minutes | All come down where they were cut. At least ten logs and one tree drift off |
| Save during the flood, load elsewhere | The same bits 2 s later |

**Seen once.** A tree of 20 m that lay across the river held for some 100 seconds of a rising flood
of 40 m³/s, then lifted, turned into the stream, drifted about 100 m and stuck.

**Why no stem snaps.** Green pine breaks at about 46 MPa in bending, 85% of that with knots
([Peltola et al. 2000](https://www.researchgate.net/publication/222912655_Mechanical_stability_of_Scots_pine_Norway_spruce_and_birch_An_analysis_of_tree-pulling_experiments_in_Finland),
read as a search extract). For the stems of this forest, 60 times as tall as thick, that is 3.8 MN/m²
times the cube of the width at the foot. Our roots give way at 2.5. So a standing stem is torn out
before it snaps, at every size. Snapping higher up, and stems that break when they land, are left out.

**Limits of the model.** No stem breaks, bends, rots or soaks. Wood does not spin about its axis, so
a log that rolls looks as if it slid. Wood that rests slows the water, and wood that drifts
trades momentum with it, cell by cell, but never past its own speed. Where that limit binds a little
momentum is lost. A forked log is a straight rod for the laws. Uprooted trees take no soil along and leave no
hole. Limbs are not caught in each other, so jams form at stems, stones and banks only. Whether
logs start to move at the right depth was not compared with the flume data of Braudrick and Grant.

**Verdict.** Experimental. Compare flotation and a measured jam before any claim. Independent review
is due.

## 2026-12-29 · F93/F105/F109 · Laws that draw

The pages of First Due and the valley still computed what they drew. These laws are now in Rust and pages
ask for them by name ([laws.rs](../../packages/core/src/laws.rs)). No solver reads them back, except the
authored fires, the uptake of surfaces and the way a fire breaks out, which moved with their values unchanged.

| Law | Change | Basis |
|---|---|---|
| Spray where a stream hits, `spatter` | New paths. Drops fly with drag and come down where the arc ends. Before, the page drew arcs without drag and typed in where they landed | Drag of the hose stream (F109) for a drop of 4.5 mm. Speeds of 8 to 25% of the stream and the directions are by eye |
| Drops off a roof edge, `drips` | Drag added | Quadratic drag to the speed of Atlas et al., the same law as `dripped` |
| Rain in the valley, `streaks` | Five sizes, each with its own speed and width. Before, all fell alike and only their length varied | `shower` and `landings`, reviewed the same day |
| Rings on puddles, `ring` | The waves of a landing drop instead of circles of one speed | Dispersion with gravity and surface tension at 3 cm. Width, widening and decay are by eye |
| Light of one lamp and the sky in a lane, `bounce` | Same method in double precision | One diffuse bounce over a grid. Sums over cells stand for the walls |
| Daylight under rain, water, soot, steam, coals, foam, lawn | None, values moved | By eye where the source says so |

**Gap.** No measurement of the speed of drops thrown back by a jet at hose scale is recorded here. A search for
one on this day did not complete. Until one is found, `LEAVES` in
[jet.rs](../../packages/core/src/jet.rs) stays by eye.

**Checks.** 48 rows in `benchmarks/fixtures/laws-v1.txt`, among them refused input, agree through Rust, WASM
and C. The old and new light grid of the lane differ by more than 0.1% in 3792 of 323568 values, at worst by
0.024 against a mean of 0.18. Those are rays that graze an edge of a cell. Frames of the house, the lane and
the valley, dry and in rain, were laid beside the old ones on a software renderer. One reader compared stills.

**Limits.** All drops of rain in the valley still share one slant, though small ones drift further. The water
shaders of the Godot and Unity yards keep their own copy of the light that water takes.

**Verdict.** Experimental, for pictures only.

## 2026-12-29 · F116 · Leaves that rain strikes

Question: how far does rain move a leaf, for how long, and does heavier rain keep it lower?
Searched on 2026-12-29 for drops on leaves and cantilevers, frequencies and damping of leaves, and water
held on leaves. The numbers below were worked out from the sources before the code was written. The checks
of the code were written with it, so [RB-003](../runbooks/RB-003-scientific-review.md) asks for more.

**Chosen.** [leaf.rs](../../packages/core/src/leaf.rs) holds the law of one leaf and
[leaves.rs](../../packages/replay/src/forest/leaves.rs) finds which drop meets which leaf.

| Law | Built as | Source |
|---|---|---|
| Bend and twist | Two damped springs. A cantilever of EI 8 µN m², a leaf of 7 cm, 460 mg and 40 cm², e-fold in 0.7 s, twist 1.75 times as fast | [Bhosale, Esmaili, Bhar and Jung 2020](https://doi.org/10.1088/1748-3190/ab68a8), read in full. Katsura leaves. They saw 0.5 to 1 s and 1.5 to 2 times |
| Blow of a drop | All of its momentum, with its lever about the foot and about the midrib | Same paper. It says that wet leaves take more than its water-repellent ones. That they take all is an assumption |
| Other sizes | Tissue as thick as that of the measured leaf. Stiffness grows with the length to the power 2.98, so fronds stand and sway slowly | [Niklas 1991](https://scilit.com/publications/229f40e599fe7d5825e9d4b2f65a7ee8), for stalks of simple leaves, seen in a search extract only. That whole blades and fronds follow it is an assumption |
| Fronds | Leaflets fill half of the outline of a blade longer than 25 cm | Choice |
| Water that stays | 0.1 mm at 20 mm/h, 0.066 mm more for each e-fold of the rain, at least 0.05 mm. The rest runs to the tip with a lag of 3 s | Keim, Skaugset and Weiler 2006, abstract only: 0.05 to 1.1 mm, and about 0.2 mm more at 420 than at 20 mm/h. The 0.1 mm and the lag are choices |
| Drips from the tip | Water at the tip lets go in drops of 5 mm. The blade springs up, and the drip falls on the first leaf under the tip or on the ground | The size is that of the drips under crowns. That all water leaves at the tip is an assumption |
| Drying | 0.14 mm/h | [Link, Unsworth and Marks 2004](https://research.fs.usda.gov/download/treesearch/24791.pdf), for a whole canopy |
| Which drop meets which leaf | Drops land by chance at the rate and widths of Marshall and Palmer over 1 mm, along the wind, and strike the first leaf in their way. Drips of 5 mm fall under crowns | Same laws as the rain that is drawn |

A second measurement disagrees on damping: pepper leaves lose
[11 to 15% of critical](https://www.mdpi.com/2311-7524/12/12/1484), against 6% here.

**Checks.** `cargo test -p physz-core --lib leaf` and `cargo test --release -p physz-replay --test leaves`.

| Case | Result |
|---|---|
| The paper's drop, 25 mg at 1.4 m/s, on its leaf | Tip moves 4.7 mm, 0.07 of the length, where the paper saw 0.01 to 0.1. The blade gets 1.3 µJ, where the paper saw up to 2.5 |
| Sag from water alone on that leaf when level, at 5, 25 and 100 mm/h | 8°, 18° and 30° |
| Mean bend of an open leaf of 7 cm in the forest at the same rates, with its spread | 6° ± 3°, 19° ± 5°, 33° ± 10° |
| A leaf right under another in straight rain | Hardly wet at 5 mm/h, 9° ± 9° at 25 mm/h and 31° ± 9° at 100 mm/h, all from drips |
| Drips of one leaf in steady rain | 24 a minute. It springs up after each, and water is kept to 0.03 mg |
| A frond of 80 by 24 cm that rises at 45° | Sways 0.9 times a second and sags 12°, 32° and 58° at 5, 25 and 100 mm/h. No measured frond was found to compare |
| Steps of 1/60 s against 1/120 s | Mean bends within 0.6° |
| Load spread along the blade against a beam, while small | Within 5% |
| The same forest with and without leaves | Same save, bit for bit |

Rain pushes with 0.05 Pa at 25 mm/h, a few hundredths of the weight of the water that stays. So the sag
comes mostly from held water, and the trembling from single drops.

**Cost.** Chromium on a cloud machine, on the forest page by the river, 60 pictures a second. On average the leaves
take 0.05 ms a picture without rain, 0.18 ms at 25 mm/h and 0.28 ms at 100 mm/h. The limit we set was 0.2 ms, so heavy
rain misses it. Most of that goes into drawing the size and speed of each drop. This leaves out the page that copies the
bends to the GPU. No graphics card was tried.

**Limits.** Leaves of bushes, ferns, nettles, celandine, dandelions and shrubs move, 1700 of them at most, on the nearest
plants within 9 m. Others within the range of full detail move as one plant of their kind. Grass, leaves of trees and
wood do not move under drops. A frond bends as one blade, so its leaflets do not tremble alone. Leaves are found in a scan by
their shape, and a few slim ones pass for twigs. Drips do not splash into smaller ones on the next leaf.
Twigs do not give way: by our estimate a blow moves them 1 to 2 mm. The spring is linear and was measured to a tenth
of the length only. Drops under 1 mm are left out. The leaves are not in a save and not in the C interface. No film of
a wet leaf in rain was compared.

**Verdict.** Experimental, for pictures only.

## 2026-12-29 · F116 · Water that parts around a fallen tree

Question: why does a stream ignore a tree that falls across it, and what would it do?
Searched on 2026-12-29 for drag of conifers in water, jams of wood, wakes of porous patches and how plants
bend in flow. The numbers for limbs were chosen before the new code ran. The checks were written with it.

**What was wrong.** Measured on the version before with 24 trees felled across the river: at 1.8 and
12 m³/s the water changed by 0.000. A stiff stem lies like a bridge on the banks, 0.2 to 1.3 m above the
water, and only its limbs reach in. The laws let only stems meet water.

**Chosen.**

| Law | Built as | Source |
|---|---|---|
| Limbs and water push each other | Quadratic drag on the drag area of the limbs under water, strip by strip along the stem. What limbs that rest take from the stream, the cell loses. Wood that moves trades momentum with it | Same balance as for stems (F116 above) |
| Drag area of limbs | 0.2 m² per kg at 1 m/s, as before | See the comparison below |
| Limbs fold | The area falls with the root of the speed, above 0.1 m/s | [Fathi-Moghadam and Kouwen](https://scialert.net/fulltext/?doi=ja.2007.194.198) and Kouwen and Fathi-Moghadam 2000, J. Hydraul. Eng. 126(10): friction of cedar, spruce and pines falls with the speed to the power 0.46. The formula was read in a search extract, not in the paper |
| Limbs trail and shake | The bend of a limb in the wind with the density of water, at most half of its length. It shakes 0.69 times as fast as in air, for the water it takes along | Bend from the law for wind. The limit and the strength of the shaking are by eye |
| Water piles up before a branch | v²/2g | Bernoulli |
| Waves that stand behind it | Length 2 pi v²/g, none below 0.23 m/s | Dispersion with gravity and surface tension. The wedge is Kelvin's, 19.5 degrees to each side |
| Foam behind it | The law of foam in the stream with eddies at half of the depth law | The half is by eye |

**Compared.** The friction above gives a drag area of about 0.9 m² for each m³ of canopy at 1 m/s. The crown
here has about 73 m² over 36 m² of ground and some 2 m of depth, about 1. Same order, no more than that. The guide of the
[Bureau of Reclamation 2014](https://www.usbr.gov/pn/fcrps/documents/lwm.pdf) gives piles of debris a drag coefficient of 1.0 to 1.8 on their outline.

**Checks.** `cargo test -p physz-core --lib` with `wood`, `trees`, `froth` and `sight`, and
`cargo test --release -p physz-replay --features instruments --test wood`.

| Case | Result |
|---|---|
| One tree felled across, 1.8 m³/s | Water in the crown runs at 0.89 of its speed without the tree and beside it at 1.13. It stands 4.5 cm higher upstream |
| The same at 12 m³/s | 0.81, 1.17 and 13.7 cm |
| Limbs in the stream under a dry stem | Pushed with 1.9 kN at 0.5 m/s and 5.5 kN at 1 m/s |
| Water in the books | Closed within 1e-6 m³ |
| The forest without a tree in the water | The same bits as before |

**Limbs that hung in the air.** The page drew the 60 thickest limbs of a tree from afar, and the limbs that bear them were
often not among them. The list now puts each limb after the one that bears it, so any first part of it
hangs together. Up to 44 of 60 limbs were loose before, none is now.

**Seen on the page.** At 12 m³/s waves spread in a wedge from the branches, with white water behind them. At
1.8 m³/s the stream passes the branches at 0.3 to 0.6 m/s, so the water rises there by 1 to 2 cm and the wake is faint.
Stills only, on a software renderer.

**Limits.** The stem stays a stiff rod. Water in a cell of 1 m has one speed, so the parting around single branches is
drawn and the laws do not feel it. Leaves caught by branches, sieving of drift wood, scour under the crown and the
lift of limbs apart from their stem are left out. No measured tree in a river was compared.
[Follett, Schalko and Nepf 2020](https://doi.org/10.1029/2020GL089346) on jams as porous walls and
[Chen et al. 2012](https://doi.org/10.1029/2012WR012224) on wakes of porous patches were read as abstracts only, and would be next.

**Verdict.** Experimental. Independent review is due.
