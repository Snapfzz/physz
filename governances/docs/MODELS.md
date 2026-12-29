# Quarterly model inventory

Scope audit at fbbd7f6, 2026-12-21. The date records a scope audit.
Only entries marked reviewed have completed scientific review. A gap
requires work this quarter. A pending entry has partial evidence in the
[register](RESEARCH.md) and still needs an independent verdict. A failed
entry requires investigation before adoption. The next column names the
quarter in which the next check must finish. Earlier evidence changes
reopen a review immediately. Follow [RB-003](../runbooks/RB-003-scientific-review.md).

Paths are relative to packages. Each source belongs to one review group.
Review all operations in a group separately before closing the group.
Append dated decisions and revisions to the register before updating this
current index. Keep previous evidence in the register and Git history.

| Owner | Sources | Status | Next | Evidence or outstanding check |
| --- | --- | --- | --- | --- |
| Motion | core/src/flight.rs core/src/mass.rs | pending | 2027-Q1 | Cloth rest mass, flight and ENTITY-3 controls, F83 support, independent pose and inertia checks |
| Mechanics | core/src/mechanics.rs | gap | 2026-Q4 | F26 connectivity checked. Solved load paths and failure thresholds |
| Impact | core/src/projectile.rs core/src/bag.rs | pending | 2027-Q1 | F64, measured spin, restitution and suspended bag response |
| Normal projection | core/src/spatial/exchange/mixed.rs core/src/spatial/exchange/normal.rs | pending | 2027-Q1 | F76 normal impulse projection v1, independent review pending |
| Contact transport | core/src/spatial/exchange.rs | infrastructure | 2027-Q1 | Solver-owned impulse routing only |
| Spatial | core/src/spatial.rs core/src/spatial/boundary.rs core/src/spatial/ownership.rs | pending | 2027-Q1 | F50 distant crossings and integer pairs, independent review pending |
| Channel | core/src/channel.rs | pending | 2027-Q1 | F77 entry depth discrepancy, cavity alternative remains experimental |
| Hydrostatics | core/src/hydrostatic.rs | pending | 2027-Q1 | F77, independent immersion and overflow data |
| Regional | core/src/ledger.rs core/src/region.rs | pending | 2027-Q1 | F75, F79, F82 and F83, transfer conservation and catchment calibration |
| Vegetation | core/src/canopy.rs | pending | 2027-Q1 | F81 stem response and canopy water storage |
| Terrain | core/src/slope.rs | pending | 2027-Q1 | F83 measured slope response |
| Radiation | core/src/solar.rs | failed | 2027-Q1 | F84 summer field bias remains outside limits |
| Thermal | thermal/src/lib.rs thermal/src/preset.rs sdk/preset.ts | failed | 2026-Q4 | F02 relaxation checked, F41 v1 upper interval failed, v2 property checks passed, preset calibration still due |
| Fabric | core/src/fabric.rs thermal/src/cloth.rs sdk/cloth.ts | gap | 2026-Q4 | Measured stretch, drape and contact |
| Environment | core/src/arrivals.rs core/src/bounce.rs core/src/environment.rs core/src/field.rs core/src/laws.rs core/src/look.rs core/src/splash.rs core/src/storage.rs core/src/waves.rs core/src/weather.rs sdk/environment.ts | gap | 2026-Q4 | Audit wind forcing, slope spectra, material assumptions and [drop splashes](RESEARCH.md#2026-12-22--f93--drop-splash), [falling stones](RESEARCH.md#2026-12-22--f77--stone-into-the-lake) [rain on wet ground](RESEARCH.md#2026-12-22--f93f105--rain-on-the-fire) and [laws that draw](RESEARCH.md#2026-12-29--f93f105f109--laws-that-draw) |
| Fire and steam | core/src/blaze.rs core/src/plume.rs | pending | 2027-Q1 | F105 [fire spread](RESEARCH.md#2026-12-23--f105f109--fire-spread-and-hose-streams), [plume laws](RESEARCH.md#fire-and-steam-plumes), [rain on the fire](RESEARCH.md#2026-12-22--f93f105--rain-on-the-fire), wind tilt, campfire measurements and independent review |
| Hose stream | core/src/jet.rs | pending | 2027-Q1 | F109 [friction](RESEARCH.md#2026-12-23--f105f109--fire-spread-and-hose-streams), [reach, splatter and film](RESEARCH.md#2026-12-23--f109--hose-water-on-walls-and-ground), splatter at hose scale, a measured trajectory and independent review |
| Forest water | core/src/banks.rs core/src/ground.rs core/src/stones.rs core/src/surface.rs core/src/trees.rs core/src/froth.rs core/src/wood.rs replay/src/forest/land.rs replay/src/forest/mod.rs | pending | 2027-Q1 | F110 [ground, rain and river](RESEARCH.md#2026-12-24--f110--ground-soil-rain-and-river), [measured rivers](RESEARCH.md#measured-rivers) compared, [wood in the water](RESEARCH.md#2026-12-27--f116--wind-in-the-trees-wood-in-the-water) against flume data, a measured hillside, soil values of one place and independent review |
| Forest climate | core/src/air.rs core/src/gusts.rs core/src/leaf.rs core/src/light.rs core/src/sight.rs replay/src/forest/climate.rs replay/src/forest/leaves.rs replay/src/forest/sight.rs replay/src/forest/wind.rs | pending | 2027-Q1 | F111 [sun, air and local climate](RESEARCH.md#2026-12-26--f111--sun-air-and-local-climate). Shade too weak and floor too bright against its limits, [leaves under rain](RESEARCH.md#2026-12-29--f116--leaves-that-rain-strikes) without a film of a wet leaf to compare, papers read second-hand, warm radiation of clear air left out, independent review |
| Evidence | core/src/assess.rs sdk/evidence.ts sdk/scene.ts | gap | 2026-Q4 | Independent labels for crossing and sound judgments |
| Runtime | core/src/observation.rs core/src/lib.rs core/src/clock.rs core/src/modules.rs core/src/pipeline.rs core/src/registry.rs core/src/timeline.rs | infrastructure | 2027-Q1 | Check timing and execution order when models change |
| Bindings | bag/src/lib.rs native/src/lib.rs supports/src/lib.rs replay/src/input.rs replay/src/lib.rs replay/src/main.rs replay/src/world.rs | infrastructure | 2027-Q1 | Trace each conversion to its model and check parity |
| SDK | sdk/application.ts sdk/bag.ts sdk/shared.ts sdk/bindings.ts sdk/build.ts sdk/forest.ts sdk/index.ts sdk/notices.ts sdk/runtime.ts sdk/supports.ts sdk/systems.ts sdk/world.ts | infrastructure | 2027-Q1 | Audit orchestration and units with the relevant model |

The index covers Rust package source trees and SDK TypeScript. Review
engine adapters, fixtures and external providers with their owning model.
File coverage cannot establish physical validity or reviewer independence.
