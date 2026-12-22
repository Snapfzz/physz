# World and entity requirements

[Plan F65–F70](PLAN.md#world-and-entity-contract) · [SRS](SRS.md#11-world-and-entity-contract) · [Assessment rules](WORLD-MODELS.md)

## What works today

Select the entry point by the operation the caller needs. Each interface has a different minimum. No renderer, project generator, remote service, camera, mesh asset or display name is required.

| Operation | Entry point | Minimum caller input |
|---|---|---|
| Run one thermal body | `sdk.create(json)` after `initializeThermal()` or `initialize()` | Version 1, explicit integer hz from 1 through 4,294,967,295, explicit upAxis Y or Z, a thermal module with bodies and links arrays. Each body needs a unique ID, exactly one temperature and positive heat capacity. |
| Compose local systems | `createApplication(hz, plugins)` | Integer 1–3600 Hz, 1–256 providers. Each supplies ID, revision, phase, finite configuration and factory. Every dependency must have one compatible provider. |
| Assess a sound claim | `assessSound(request)` | Claim ID, nonblank host scope, model, version and evidence array. An empty array allows a missing-evidence verdict. |
| Assess a partial scene | `assessScene(request)` | Claim ID, location, story time, vertical datum, model and version, comparison tolerance in m, facts and assumptions arrays. They can both be empty. |
| Create a hanging panel | `fabricSystem(pattern)` in an application | Rest vertices and triangles, pins and seams arrays, fabric key, gravity, thickness and substeps. `panel` generates these. The cloth provider requires at least 30 Hz. |

Thermal v1 and portable v2 have different clock limits. In v1 the optional second argument of `sdk.create(json, limit)` selects fixed dispatch at zero or omission. Values 1–3600 set the elapsed catch-up limit in ticks per call. That limit is independent of the thermal frequency. In v2 both frequency and catch-up limit are bounded by 3600. The profile supplies the axes. A v1 preset cannot be passed directly to the v2 decoder.

The [one-body fixture](../../benchmarks/fixtures/single-body.json) is an executable example. Its body persists at 293.15 K because no link transfers energy. A second body and a conductance link are needed to observe exchange. Adding mass, gravity or geometry to a thermal v1 body is a schema error.

## Portable description v2

Import `resolveWorld`, `createWorld`, `restoreWorld`, `replayWorld`, `verifyWorldReplay` and `assessWorld` from `dist/sdk/world.js`. These are synchronous TypeScript entry points. The v1 Rust thermal decoder stays separate. The tables below define requirements across the framework. The following list describes the base subset supported by the v2 decoder. Simulations also accept the optional parcelLedger, region, pressure, solar, stands and terrain fields described under [Regional world API](#regional-world-api) and the later sections.

- Both modes require schemaVersion 2, id, profile, mode and entities. The two immutable profiles are `earth-vacuum@1` and `zero-gravity@1`. They provide SI units, right-handed Y-up coordinates, vacuum, unbounded space and gravity of −9.81 or 0 m/s² on Y. Normalize host coordinates before calling the decoder. The SDK passes the exact revision to Rust `physz_core::profile_gravity` through WASM for both modes. Native hosts can call `physz_v1_profile_gravity` with 1–64 bytes excluding the string terminator. On success the output is signed Y acceleration in m/s². On rejection the output stays unchanged. The complete v2 document decoder remains in TypeScript.
- Simulation requires clock and modules. Set hz and optional maxCatchUp to integers between 1 and 3600. Use fixed dispatch for tick-boundary edits or elapsed dispatch to advance existing entities. `free-flight@1` and `thermal-pairs@1` use empty configs. For dynamic spheres, [sphere-contact@1](#world-sphere-contact) accepts a pair limit. Duplicate providers fail. resolveWorld validates the complete definition before allocation.
- Use pose for static and kinematic entities. Set positionM and supply trajectory.velocityMps for constant-velocity kinematics. A dynamic entity requires translation and may add rotation. Use motion.atRest or supply both motion.linearMps and motion.angularRadps. Rotation allows uniform spheres and initially stationary boxes. The solver integrates constant acceleration and constant world angular velocity for spheres. No ground contact is implied.
- The thermal capability works on its own or alongside motion. Use thermal.specificHeatJPerKgK and a resolved mass to derive capacity. Optional links use id, from, to and conductanceWPerK. Only isolated pairs are supported. The backend evaluates the analytical two-body solution.
- Assessment accepts claim and zero or more evidence entities with the evidence capability and an evidence array of fact, assumption or sound observation IDs. Use a SceneRequest for bank elevation or a SoundRequest for excitation, propagation or hearing. Sound scope is a host-resolved string. Season alone supplies no evidence of movement or audibility. It has no simulation clock. A live world's assess method associates an explicit claim with the current tick. It cannot infer a measurement from unrelated fields.
- Other roles, materials, bounds, spatial fields, stochastic solvers and contact providers in the dependency matrix are outside this decoder. Use the corresponding standalone entry points where available. Unrecognized physical fields are rejected.

For verification, collect each committed frame starting at tick 1. Call `verifyWorldReplay(input, world.recording(), frames)` with the original frame order and property order. Verification runs in a fresh application. Frame index zero represents tick one. Verification reads the indexed frames directly, ignoring custom iterators. A truncated trace or a missing index fails before provider creation. A mismatched frame reports its one-based tick even if the final frame matches.

### Presence and provenance

Read `body.source` for the supplied entity and `body.provenance` for the
origin of each initial property. Volume uses `volume-sphere@1` or
`volume-box@1`. Density-derived mass uses `density-volume@1`. Inertia
uses `uniform-sphere@1` or `uniform-box@1`. Temperature conversion uses
`C-to-K@1` and derived heat capacity uses `mass-specific-heat@1`.
Direct values use `explicit`. Unrequested properties have null provenance.

| Class | Interpretation |
|---|---|
| Required | The caller supplies the field on every record of this type. |
| Conditional | Required only when a named capability consumes it. |
| Inherited | Resolved from a specific provider, world profile or material revision. Record the source. |
| Derived | Computed from validated inputs. Record the formula version and units. Reject a second conflicting authority. |
| Optional | Omission leaves the documented behavior unchanged. |
| Unknown | Evidence is insufficient. Preserve the gap during assessment. Block a dependent simulation until resolved. |

These classes describe different dimensions. A conditional requirement can be satisfied by inheritance or derivation. Unknown is an evidence state. It is never a numeric value. Use zero for an explicitly measured zero, false for an explicit negative and an empty list for a known empty set.

### World schema

| Field | Class | Type, unit and validation |
|---|---|---|
| schemaVersion | Required | Positive integer. Select the common decoder explicitly. Unsupported versions fail before provider resolution. |
| id | Required | Nonblank string, unique within the host registry. Entity references are scoped to this ID. |
| mode | Required | simulation or assessment. Replay runs a simulation with a recorded schedule. |
| profile | Required | Immutable ID and positive integer revision, represented as `id@revision`. Resolve units, laws and provider defaults locally. |
| entities | Required | Array. Empty is legal if all active providers permit it. A model can refer to evidence without creating a body. |
| clock | Conditional | Simulation only. Supply integer hz and either fixed or elapsed dispatch. Optional maxCatchUp is a positive integer tick count. Derive dt in seconds as 1/hz. |
| modules | Conditional | Simulation requires an ordered nonempty list of provider IDs, versions and configuration. Resolve phases and dependencies from the registry. Assessment selects rules by model and version. |
| frame | Inherited | Spatial providers require dimensions, unit scale, handedness, origin and up axis. Normalize to SI, right-handed Y-up once. The first common spatial profile covers 3D. |
| gravityMps2 | Conditional | One finite 3-vector in m/s² for gravity consumers, from the world or one provider. Zero gravity is explicit. No second solver may also apply gravity. |
| bounds | Inherited | Unbounded or explicitly bounded per axis. A bounded axis requires finite min < max and a boundary response. Camera clipping is unrelated. |
| medium | Conditional | Vacuum, gas or liquid profile at the relevant location and time. Require only fields consumed by active laws. |
| solver | Conditional | Each integrated domain names an authority, version, fixed substeps and tolerances through its module or profile. Record any backend flags affecting results. |
| seed | Conditional | Deterministic stochastic modules require an explicit integer seed and generator revision. No implicit system randomness. |
| claim | Conditional | Assessment requires a scoped, versioned physical question, evidence and labeled assumptions. Story time remains in its declared unit. |
| metadata | Optional | Human labels and host references. Excluded from physical equations. |

A profile must pin its transitive revisions. Never fall back to the newest profile. The host resolves a profile without network access. Profile defaults are materialized in replay records. Changing a law, basis, tick rate or solver creates a new world revision.

### Entity schema

The v2 [Rust registry](../../packages/core/src/registry.rs) resolves provider
requirements for the five supported roles. The SDK translates names to
the same flags as [native C](../../packages/native/include/physz.h).
The [shared cases](../../benchmarks/fixtures/entity-providers-v1.txt)
encode role, capability mask and required provider mask. The test value
255 means rejection. Zero means a valid evidence entity without a solver.

| Supported role | Required | Optional | Provider |
|---|---|---|---|
| Static or kinematic | pose | thermal | free-flight@1 |
| Dynamic | translation | rotation, thermal | free-flight@1 or sphere-contact@1 |
| Thermal | thermal | none | thermal-pairs@1 |
| Evidence | evidence | none | none |

Any spatial role with thermal capability also needs thermal-pairs@1.
Fields in the broader schema below remain outside the v2 decoder.

A physical entity needs identity, a role and at least one capability. The role determines who can change it. Its world is inherited from containment. The initial lifecycle state is active after a successful world commit.

| Field | Class | Type, unit and validation |
|---|---|---|
| id | Required | Nonblank string unique across the world's entity namespace. Pair it with a generation for runtime handles. |
| role | Required | static, kinematic, dynamic, field, thermal or evidence. A fixed object can still exchange heat. |
| capabilities | Required | Nonempty set of registered feature IDs. Validate each dependency and reject mutually exclusive motion owners. |
| positionM | Conditional | Spatial bodies require finite [x,y,z] in metres, relative to the world origin. Fields require a domain or an explicit global scope. |
| orientation | Conditional | Oriented shapes require a unit quaternion [x,y,z,w]. Spheres may inherit identity. Reject zero length. |
| shape | Conditional | Collision, volume and inertia require a matching shape or explicit representation. A sphere uses positive radiusM. A box uses positive full extents in m. |
| motion | Conditional | Dynamic bodies require a declared initial state, either atRest or both linear velocity in m/s and angular velocity in rad/s. Kinematic bodies require a pose source. |
| massKg | Conditional or derived | Dynamic bodies require one positive finite mass. Supply it directly or derive it from densityKgM3 and a valid volumeM3. Static and kinematic bodies do not use an infinite mass sentinel. |
| centerOfMassM and inertiaKgM2 | Derived or conditional | Uniform primitives derive both in body coordinates. General rotating bodies require a finite center and symmetric positive definite inertia tensor consistent with the mass distribution. |
| material | Conditional or inherited | Pin a profile for contact, deformation or heat when coefficients are not supplied by the owning module. Record the contact mixing rule and revision. |
| thermal | Conditional | Exactly one of temperatureK ≥ 0 or temperatureC ≥ −273.15. Require heatCapacityJPerK > 0 or derive it from mass and specific heat. |
| constraints | Optional | Link IDs, endpoints and optional break threshold in N·s. Check references against the complete entity set. |
| evidence | Conditional | Assessment references source IDs and origin. Branch-aware queries also require world, branch, checkpoint, inclusive interval and observation time. |

### Capability dependency matrix

| Capability | World input | Entity input | Derived output or failure |
|---|---|---|---|
| Static collision | Spatial frame and contact provider | Pose, collider, contact profile | World-space collider. No dynamic mass required. |
| Kinematic motion | Clock and pose provider | Initial pose and trajectory reference | Pose for each tick. Reject a competing dynamic solver. |
| Dynamic translation | Integrator, clock, gravity if enabled | Position, motion and mass authority | Acceleration and momentum. Missing mass blocks activation. |
| Rotation | Angular solver and frame | Orientation, angular velocity, center and inertia | Angular response. Reject a singular inertia tensor. |
| Buoyancy | Liquid density and gravity | Displaced volume or validated submerged geometry | Force in N. Do not assume the body is fully submerged. |
| Air drag | Relative flow and density | Drag law, area and coefficient | Force in N. Vacuum disables aerodynamic force. Unknown air is unresolved. |
| Thermal transfer | Thermal provider and clock | Temperature, capacity, link conductance and endpoints | Kelvin snapshot and energy check. Geometry is unnecessary for lumped bodies. |
| Cloth | Substeps, gravity and optional wind | Topology, pins, seams, thickness and material | Mass from rest area and areal density. Missing wind remains distinguishable from calm air. |
| Hearing | Sound rule and scoped evidence | Source excitation, path and listener assessment | A source alone cannot establish hearing. |
| Bank elevation observation | Time, point and common datum | Level and bank intervals or validated basin geometry | Return missing evidence for unmatched datums. |

### What belongs outside the world definition

The world owns state. An observation rule owns a question about that state. Store the region, geometry and water budget in the physical configuration. Supply the threshold, comparison tolerance and reporting scope to the observer. Never require a list of possible disasters for a world to run. A narrative can supply an observed event as evidence without manufacturing its underlying physical history. See [ADR-004](../adrs/ADR-004-observed-phenomena.md).

### Worked dynamic example

The executable input below uses a local profile defining SI, a right-handed Y-up frame, unbounded space and gravity [0, −9.81, 0] m/s². Its referenced provider represents free flight without air resistance or contacts.

```json
{
  "schemaVersion": 2,
  "id": "flight",
  "mode": "simulation",
  "profile": "earth-vacuum@1",
  "clock": { "hz": 120, "dispatch": "fixed" },
  "modules": [{ "provider": "free-flight@1", "config": {} }],
  "entities": [{
    "id": "shot",
    "role": "dynamic",
    "capabilities": ["translation", "rotation"],
    "positionM": [0, 1.96, 0],
    "motion": { "atRest": true },
    "shape": { "kind": "sphere", "radiusM": 0.06 },
    "massKg": 7.26
  }]
}
```

The position is the center. Initial clearance is 1.90 m. A uniform sphere has volume 4πr³/3, center at its local origin and principal moments 2mr²/5. Each moment here is 0.0104544 kg·m². To add a sand landing, declare a static ground collider, contact material pair and compatible collision provider. Gravity alone cannot produce a bounce.

Save the object as `world.json` and run this example from the repository root after `bun run sdk`.

```ts
import { readFileSync } from "node:fs";
import { createWorld, replayWorld } from "./dist/sdk/world.js";

const input = JSON.parse(readFileSync("world.json", "utf8"));
const world = createWorld(input);
try {
  const shot = world.handle("shot");
  world.step();
  console.log(world.read(shot).positionM);
  world.step([{ remove: shot }]);
  console.log(replayWorld(input, world.recording()).tick);
} finally {
  world.dispose();
}
```

A batch passed to step can insert, replace, remove, connect and disconnect. Remove, replace and disconnect target records that existed before the tick. A batch can remove and reinsert an ID or disconnect and reconnect a link. It cannot target a new record by predicting its generation. Replace takes an existing handle and a complete new definition with the same ID. It invalidates the old handle. Recreate handles after reset. Handle identity stays local to one live world. Recordings store entity IDs and commands for deterministic reconstruction.

### Resolution and failure contract

For v2 world validation, catch `WorldInputError` from `dist/sdk/world.js`.
It extends `TypeError` and exposes `code` (`INVALID_WORLD_INPUT`) and
`path` (for example `mode`, `clock.hz` or `entities[0].motion`). Claim
validation errors use `claim` and retain the evaluator error in `cause`.
An assessment with valid but incomplete evidence returns a verdict.

1. Check schema, mode, IDs, field types, finite ranges and units. Reject unknown physical fields. Return a stable category and field path.
2. Resolve exact revisions, required capabilities, endpoint references and single-writer ownership. Reject missing providers or same-tick cycles.
3. Resolve inherited values and calculate derived quantities in SI. Reject overflow, mismatched dimensions and conflicting authorities. Keep a provenance record for each resolved quantity.
4. Validate all required fields for the selected mode. A valid incomplete assessment may abstain. An unsupported model cannot silently fall back to a different law.
5. Create providers in dependency order and publish the complete world atomically. Unwind failures in reverse order. Apply permitted edits at tick boundaries. Removal must explicitly remove incident links or reject the transaction. Reject stale handles after reset, deletion and disposal.
6. Record resolved profiles, seeds, ordered commands and initial state. Rebuild from the record and report the first divergent tick. For assessment record the evidence scope and rule version instead of manufacturing ticks.

## Regional world API

### Available in the workspace

After building the SDK, run the following TypeScript from the repository root. The stationary rock touches the falling rock after one second. This query observes a single committed pose. It does not compute impact time, rebound or water displacement.

```ts
import { createWorld } from "./dist/sdk/world.js";

const world = createWorld({
  schemaVersion: 2,
  id: "ridge",
  mode: "simulation",
  profile: "earth-vacuum@1",
  clock: { hz: 1, dispatch: "fixed" },
  modules: [{ provider: "free-flight@1", config: {} }],
  entities: [
    { id: "rock", role: "dynamic", capabilities: ["translation"],
      massKg: 10, positionM: [0, 5.905, 0], motion: { atRest: true },
      shape: { kind: "sphere", radiusM: 0.5 } },
    { id: "base", role: "static", capabilities: ["pose"],
      positionM: [0, 0, 0], shape: { kind: "sphere", radiusM: 0.5 } }
  ]
});
try {
  const rock = world.handle("rock");
  world.step();
  console.log(world.read(rock).positionM);
  console.log(world.sphereOverlaps(100));
} finally {
  world.dispose();
}
```

Pairs follow entity order. Only spatial spheres participate. A nonnegative integer budget counts pairs. Invalid budgets and overflow reject the query without changing the world. A median split bounds tree depth even for coincident centres. Dense output can still grow quadratically.

### Proposed regional contract

The [regional requirements](SRS.md#region--f79f84) describe future providers. Keep the same application lifecycle. Pass terrain, forcing series and material references through provider configuration. The following design sketch is intentionally outside the current Simulation type.

```ts
const modules = [
  { provider: "solar@1", config: { terrain, irradiance, sunDirection } },
  { provider: "canopy@1", config: { stands, wind, rainfall } },
  { provider: "catchment@1", config: { terrain, soils, outlets } },
  { provider: "slope@1", config: { terrain, strength, porePressure } },
  { provider: "rock-water@1", config: { basin, bed, materials } }
];
```

Each forcing carries timestamps, units, coordinates and source revision. Missing coverage must surface explicitly. Swap prescribed inputs for validated simulated providers only when ownership is unambiguous. Keep flood and slope failure labels in passive observers. Checkpoint exchanges at synchronized boundaries. Read the [delivery plan](PLAN.md#regional-worlds-and-feedback) before using this sketch.

### Experimental hydrostatic query

After building, import `hydrostaticBasin` from `./dist/sdk/environment.js`. This standalone query takes prescribed sphere positions in metres relative to the lower corner of a rectangular tank. Y points up. Positive gravity is a magnitude. The surface is horizontal. The idealized water has uniform density. Contact with walls, the floor or another sphere is unsupported. The water input is the volume before spillage.

```ts
const result = hydrostaticBasin({
  widthM: 4, depthM: 4, rimM: 3, waterM3: 48,
  densityKgM3: 1000, gravityMps2: 10,
  spheres: [
    { centerM: [1, 1, 2], radiusM: 0.5 },
    { centerM: [3, 1, 2], radiusM: 0.5 }
  ]
});
```

The two submerged spheres displace π/3 m³ together. The same volume spills. Each receives 5000π/3 N upward. The signed vertical reaction on water is −10000π/3 N. The result excludes bed loads, impact, waves and fluid motion. The query never advances World time or applies forces to bodies.

## Resident region wake plans

Call `world.sphereWakePlan(regions, seeds, maxPairs)` on a committed frame.
Supply a map from each positioned sphere ID to a zero-based region and a
boolean seed per region. For example, a host can seed regions affected by
an external load. The result contains `contacts` in the same order as
`sphereOverlaps` and an `active` mask in region order. A contact chain
from A through B to C activates all three if A is seeded. Recompute after
changes to membership, geometry, links or loads.

The SDK supplies current thermal links alongside contact edges to Rust
`wake_regions` for both queries and the resident router. A thermal endpoint
outside the sphere partition maps to an always-active external region.
Thermal edges consume no contact budget and receive no collision owner.
Unequal committed temperatures seed a linked component even for zero
conductance or changes below floating-point precision. This conservative
signal does not measure heat flow. The router also reports a temperature
change across adjacent commits, including the tick that reaches equilibrium.
A snapshot query only sees the current temperatures. Seed any unobserved
external loads explicitly. A removed
link stops transmitting activation on the next committed snapshot.
The low-level `route_regions` call alone only sees its supplied contacts.

The query includes static spheres, so a shared static fixture may activate
extra regions. It does not advance the world or disable any solver. An
inactive flag cannot rule out future contacts, forces, thermal links or
unloaded neighbors. Never use it alone to skip a tick.

Use `world.sphereMotionPlan(regions, seeds, maxPairs)` before a single
unedited free-flight tick. It returns `{ candidates, active }`. Each sphere
is expanded around its starting centre by a bound on travel over the tick.
A pair can therefore appear even when the spheres move apart. A pair is
not proof of impact. Recompute after any change to motion or membership.
This experimental query does not model terrain reactions, additional loads,
migration or continuous contact resolution.

The native `physz_v1_sphere_motion_pairs` and WASM `motionPairs` inputs
use eight doubles per sphere (XYZ, radius, velocity XYZ, vertical acceleration
in SI units), integer frequency in Hz and a pair limit. Output follows the
snapshot pair ordering. Supply zero velocity and acceleration for static
spheres. Budget exhaustion rejects the query without a partial pair list.

For the graph operation alone, pass a region count, one binary seed word
per region and zero-based undirected endpoint pairs to `wakeRegions`
(Uint32Array) or `physz_v1_wake_regions` (uint32_t words). Repeated edges
and self-links are harmless. C callers supply room for one output word
per region. Errors leave the output untouched.

### Streamed sphere boundaries

Before pruning either sphere or motion pages, call
`physz_core::spatial::validate_ownership(live_ids, &page_ids)` on the
same immutable tick. Supply the authoritative ascending live generation
iterator and one sorted nonempty ID slice per page. Exclude ghost copies.
Stop on None. The merge needs one cursor per page and reads no geometry.
For N IDs across P pages it takes O(N log(P + 1)) time and O(P) additional
space beyond the supplied slices. When the host assigns specific pages, use
`physz_core::spatial::validate_routing(assignments, &page_ids)` instead.
Supply ascending `(generation, zero_based_page_index)` entries from the
authoritative assignment for that tick. Indices refer to the directory
sorted by page key. This catches swaps that preserve the ID union.
Each assignment advances its page cursor directly. Checking exhaustion
of every page brings the total to O(N + P) time and O(P) extra space. Candidate queries alone cannot check inventory coverage.

At commit, retain a `SpherePage::new(tick, key, spheres)` summary per
nonempty page. Pass the complete directory in increasing key order to
`SpherePage::candidates(tick, pages, limit)`. Load each returned pair once.
The lower key calls `scan(generations, local, neighbor, contact_limit)`.
Each push checks the incoming spheres against the neighbor summary using
the same outward-rounded L1 distance plus radius as directory construction.
A failed push consumes no generations or pair budget. This check cannot
identify a substituted sphere that still fits inside the summary.
The candidate budget counts page pairs, including false positives.
The separate contact budget applies per scan. Rebuild metadata whenever
membership or geometry changes. The directory cannot detect missing pages.

For in-process consistency checks, build both summaries with
`SpherePage::committed(tick, key, generations, spheres)`. Use ascending
nonzero generations. Mixed summary modes fail at scan creation. A 64-bit
fingerprint covers each ID and all four floating-point bit patterns in
order. Local rows are checked at scan creation. Remote rows are checked
incrementally, independent of batch width, with a comparison on the final
push before contacts can be published. Retry the final batch if it was
incorrect. Restart the scan if an earlier accepted batch was incorrect.
The fingerprint can collide and depends on the Rust implementation.
Never persist it or use it to authenticate another worker.

For a pair already selected by the host, skip the directory. Build
`physz_core::spatial::BoundaryScan::new(tick, ids, local, expected_remote, limit)`
from ascending nonzero generations and matching [x, y, z, radius] rows in metres.
Call `push(tick, page)` with (generation, sphere) entries in strictly increasing
order across pages. Retry a rejected page from its start. Call `finish()` once
to consume the scan. Incomplete scans return None. Each sorted pair names
the lower generation first for routing. Only local indexing and accepted
pairs persist between pages.

Direct scans require a complete host neighbor list and accurate counts. A count
cannot detect a substituted valid generation. This snapshot query covers
cross-region contacts only. Local overlaps, swept motion, responses and
loading policy remain separate.

### Guided bed v1

Rust `channel::guided_bed` accepts the same inputs as `guided` and enables
a fixed, perfectly inelastic bed at Y = 0. The original `guided` rejects
bed contact. Both return `bed_reaction_ns`, the signed vertical impulse
on the bed, separate from the reaction on the water. With positive Y up,
the bed receives a negative impulse. The returned velocity already includes
support. Recheck buoyancy every step so rising water can lift a sphere.

Project descending endpoints to one radius above the bed and remove
closing speed. Substep unresolved crossings that reverse within a tick.
This discrete response does not estimate peak force, exact impact time,
sediment deformation or rebound.

Native Rust `channel::guided_bed_parallel` takes the same inputs as
`guided_bed` and a final nonzero thread limit. The host caps the number
of lanes at available CPU parallelism. Both vertical motion and final
surface closure split by column. Water transfer and reaction sums remain
ordered. A failed column rejects the complete step.

### Packed guided bed v1

The [Three.js adapter](../../packages/playground/guided-bed.ts) advances one tick in place. Supply one surface origin and an ordered sphere list per cell, all relative to the cell bed. The returned frame includes the four impulses. The Node check uses nine cells and two spheres at 120 Hz. Run `PLAYWRIGHT_HOST=/path/to/host bun benchmarks/browser-motion.ts` after building the SDK. The browser check compares all 43 output values and 15 Three.js position components per tick with Bun. Chromium also draws a diagnostic side view at 200 px per metre. The third cell uses separate scan lines for the sphere and water to avoid occlusion. Firefox and WebKit check transforms only.


Use `channel::guided_bed_v1`, C `physz_v1_guided_bed` or
`guidedBedStep` from the SDK environment entry. The serial Rust solver
owns validation and motion. Pass doubles in the following order.

| Block | Input | Output |
| --- | --- | --- |
| Header | dx, width, rim (m), density (kg/m³), gravity (m/s²), integer Hz | left and right wall impulses on water, vertical reaction on water and bed reaction (N·s) |
| Each cell | water-only depth (m), discharge per width (m²/s), integer sphere count | updated depth, discharge and surface level (m) |
| Immediately after each cell | count rows of local X, Y, Z, radius (m), mass (kg), vertical velocity (m/s) | same ordered rows with updated Y and velocity |

Keep the original header and counts for subsequent calls. Output length
is input length minus two. C capacity counts doubles. The SDK throws on
rejection. The following TypeScript example advances one sphere in a cell.

```ts
const input = new Float64Array([2, 2, 4, 1000, 10, 10, 1, 0, 1, 1, 3, 1, 0.5, 1000, 0])
const result = guidedBedStep(input)
input.set(result.subarray(4, 6), 6)
input.set(result.subarray(7), 9)
```

### Guided spheres v1

Experimental Rust `channel::guided(cells, bodies, [dx, width, rim], density,
gravity, hz)` accepts a fully wet rectangular channel. Each cell stores
water volume divided by bed area in metres and horizontal discharge per
unit width in m²/s. Supply one vector of vertically guided `Heave` spheres
per cell, with X and Z measured from its corner. Each sphere must fit
strictly within its column. Return both `cells` and `bodies` as next inputs.
Render `levels_m` as elevation above the bed. Using it as water depth
would count displaced volume twice.

Advance vertical motion first. Transfer horizontal flux using displaced
levels, apply only volume changes to the water inventory and solve the
new levels. Incoming flow affects buoyancy at the next tick. Wall impulses
are horizontal. The signed vertical reaction is a diagnostic for the
unresolved vertical water momentum. The algorithm approximates flow
through occupied columns using the entire depth. Reject overtopping,
possible contacts or excessive Courant number together. Avoid using
this model for slamming forces, splashes or measured peak predictions.

### Horizontal drag v1

Rust `channel::coupled` takes the same arguments as `advance` with
`&[Particle]` replacing the prescribed load array. Supply horizontal
position in metres from the left wall, velocity in m/s, mass in kg and
a nonnegative linear drag coefficient in kg/s. Use the returned particles
and water together. Water impulses are already applied. The reported
kinetic loss includes implicit numerical damping during drag only.

Each point mass interacts with its starting cell for one step. The solver
uses a shared implicit water velocity, advances the particles, then applies
the opposite impulse to the water before transport. Substep to resolve
crossings. A particle leaving the channel rejects the step. This dilute
model excludes displacement, particle collisions and vertical entry.

### Closed channel v1

Experimental Rust `channel::advance(cells, impulses_ns, dx_m, width_m,
density_kg_m3, gravity_mps2, hz)` accepts fully wet cells on a flat bed.
Each row contains depth in metres and discharge per unit width in m²/s.
Supply one signed horizontal impulse in N·s per cell and a nonzero tick
frequency. Reuse returned cells for the next step. Both wall impulses
act on water. Negate them for the container. The method rejects invalid
inputs and Courant numbers above 0.5 without changing caller state.

This first-order model diffuses waves. It excludes dry fronts, bed
friction and vertical flow. The separate heave model reports vertical
reactions. Feeding these directly into horizontal impulses is invalid.

### Vertical buoyancy v1

Rust `hydrostatic::heave([width, depth, rim, water, density, gravity], &bodies, hz)`
uses metres, cubic metres, kg/m³ and positive gravity magnitude in m/s².
Each `Heave` supplies XYZR in metres, mass in kg and signed Y velocity
in m/s. The step evaluates shared hydrostatic forces before and after
the position update, then applies their average impulse once. Carry the
returned bodies forward without applying gravity or buoyancy again.

The reported water reaction is an accounting quantity. The model assumes
a horizontal equilibrium surface and does not evolve fluid momentum.
Possible collisions, bed contact and overflow reject the entire step.
The sum of maximum individual displacements can reject a safe trajectory
when minima occur at different times. Retry with smaller steps. Exclude
waves, impact pressure, drag, added mass and settling from predictions.

### Worker contact exchange

Call `BoundaryScan::exchange([local_worker, remote_worker])` instead of
`finish()` after receiving a complete snapshot seam. Schedule each seam
once. For each entry from `assignments()`, the worker holding the lower
generation returns the solver impulse on that generation in world-space
N·s via `submit(tick, worker, pair, impulse)`. Send an explicit zero when
there is no response. The coordinator must authenticate worker identity.

`commit()` consumes a complete exchange and returns two next-tick inboxes.
Merge contributions by generation with any other loads before integration.
Use this path only for contributions the solver has not already applied.
A failed commit returns the batch. Fill missing entries and retry, or
discard and rebuild if a sum overflows. For multiple seams, allocate one optional exchange per scheduled cross-worker
page pair, including scans finding zero contacts. Keep the complete schedule
until `ContactExchange::commit_frame(tick, &mut slots)` succeeds. Missing
slots or responses, conflicting generation owners, duplicate pairs and
overflow leave every slot intact. Success clears the slots and returns
worker-sorted inboxes with one linear impulse per participating generation.
Global pair order fixes accumulation order regardless of arrival order.
The host must supply the full schedule and match each slot to its scan.
The coordinator cannot detect omitted slots or substituted empty scans.
This protocol handles linear impulses. It does not compute contact forces, transport
torques, solve coupled islands or guarantee delivery after worker failure.

### Normal projection v1

For a complete snapshot use the experimental Rust API
`ContactExchange::solve_resident(tick, &bodies, &owners, limit, sweeps, tolerance_mps)`.
Supply two BTreeMaps with identical nonzero generation keys, mapping to
`SphereState` and worker ID respectively. The coordinator indexes all
resident spheres together and charges local and cross-worker pairs to
one limit. It returns next-tick inboxes only for workers participating
in contacts. An absent inbox means no contact contribution. The host
retains responsibility for integration. The solve runs centrally.

For native Rust, `ContactExchange::solve_islands` takes the same arguments
plus a positive thread limit. The coordinator builds the full contact graph
and dispatches disjoint groups across at most the requested threads, bounded
by available parallelism and group count. Each group stops independently
at the requested residual. This can change the final rounding compared
with a single global convergence check. Worker IDs only route results.
The coordinator returns no inboxes if any group fails. This opt-in path
creates scoped threads per call. A connected pile stays on a single lane.
When every velocity in a group is exactly zero, geometry and ownership
are still checked and the solver emits explicit zero impulses without
iterations. This applies only to the current frictionless normal solve.
No state persists across calls. Keep applying loads and updating thermal
and other dependencies every tick.

For explicitly scheduled seams, experimental Rust callers can use
`ContactExchange::solve_normals(tick, &mut slots, &bodies, sweeps, tolerance_mps)`
in place of manual submissions and frame commit. Supply all interacting
seams with no previous responses. Key each `SphereState` by generation
using the same committed XYZR geometry in metres, positive normal mass
in kg and velocity in m/s including external loads. The caller must ensure
the snapshot matches the scans and prevent another solver applying the
same response. Apply each returned impulse once.

The coordinator projects compressive impulses in generation order.
With positive impulse the relative normal speed must be within tolerance
of zero. With zero impulse closing speed must be within tolerance.
The check includes velocities recovered from the final inboxes.
Failure leaves the slots intact. Inspect geometry and ownership before
retrying with more sweeps. The model excludes coincident centers, fixed
bodies, friction, bounce, penetration correction and swept impacts.
It cannot account for contacts omitted from the supplied seams.

### One-tick motion pages

For constant vertical acceleration, use Rust
`MotionPage::new(tick, key, hz, rows)` with one row per sphere containing
XYZ position, radius, XYZ velocity and signed vertical acceleration in SI.
Call `MotionPage::candidates(tick, hz, pages, limit)` in ascending key order.
For each candidate, load both complete pages and call
`a.dependencies((ids_a, rows_a), &b, (ids_b, rows_b), pair_limit)`
on the lower key. IDs are ascending nonzero generations within each page
and disjoint across pages. Keep the rows immutable through refinement.
Rebuild summaries after a tick, edit or frequency change.

Use `MotionPage::committed(tick, key, hz, ids, rows)` on every page to
check the ordered IDs and all eight input fields in the same process.
The directory rejects mixed modes. Refinement checks both inputs before
returning dependencies. Reversing velocity can leave a swept bound unchanged.
The 64-bit fingerprint has the same collision and persistence limitations
as the [sphere summary](#streamed-sphere-boundaries).

The output lists possible dependencies by generation. Separating bodies
may appear. The result supplies neither a time of impact nor a contact
normal. Never use these pairs alone to apply impulses.

### Resident contact handoff

Create one router per resident sphere partition. Supply exactly one region
index for each positioned sphere. The host determines membership from the
committed positions. This example splits the world at x = 0.

```ts
const membership = () => new Map(sphereIds.map((id: string) => {
  const x = world.read(world.handle(id)).positionM![0]
  return [id, Number(x >= 0)] as const
}))
const router = world.createSphereRouter(membership(), 2)
world.step()
const { tick, active, contacts } = router.advance(membership(), [false, false], 100)
```

Each move activates its old and new regions. Current contacts propagate
activation. Each contact has one owner, the new region of the endpoint
with the lower generation. Contact order follows the snapshot query.
The active mask and contacts describe a routing decision. The router
neither applies impulses nor pauses integration. It excludes contacts
that happened only between frames. Use the motion plan before the tick
to identify potential crossings.

Advance once after each commit. A rejected call leaves the routing cursor
unchanged. Correct the map or pair limit before stepping again. Recreate
the router after a skipped tick, reset, replacement or membership change.
The host owns this routing history and must retain assignments for replay.

The [shared fixture](../../benchmarks/fixtures/handoff-v1.txt) exercises
Rust `route_regions`, WASM `routeRegions` and C `physz_v1_route_regions`.
Use unsigned 32-bit words for region count, body count, binary region
seeds, one row per body (previous generation, source region, current
generation, destination region), then strictly increasing lexicographic
pairs of zero-based body indices with i < j. Generations must be unique
and nonzero. Output contains one flag per region then one owner per pair.
Low-level callers supply adjacent frames and match body rows themselves.

### Exact rest in free flight

The Rust motion buffer validates and integrates every replacement before
commit. When at most one quarter of rows have nonzero linear velocity,
angular velocity or vertical acceleration, it retains their indices.
On subsequent ticks without bed inputs, it integrates those rows and
copies the rest. A wholly stationary buffer can reuse its committed slice.
A failed replacement cannot publish a new index. There is no speed cutoff.

This optimization is internal. No action is required from the caller.
Gravity keeps an object active even at the top of its arc. Bed inputs
always take the full validation path. A stationary body can still exchange
heat. The world clock, observers and frame publication continue normally.
No contact island or remote region is suspended.

## Representation ownership in Rust

The experimental [ledger](../../packages/core/src/ledger.rs) tracks a stable parcel of physical inventory independently of its discretization. A parcel has one owner and one representation at a time. The owner and model revision are nonzero registry keys supplied by the caller. Resolution is expressed in micrometers. A conversion can change the owner, representation, sample count and resolution together.

1. Call `Ledger::new(budget, initial)` with unique positive parcel IDs and a fixed component-wise absolute budget. The first boundary is tick zero.
2. Submit one `Change` per affected parcel to `commit(start, end, changes)`. Start must equal the last committed end. End must be later. Unchanged parcels carry forward. The supplied source owner must match the record.
3. Inspect signed residuals in returned receipts and retain them with the replay. Read committed records by parcel ID. Counts are grouped by representation, so replacing one million droplets by 64 cells removes the droplet count for that parcel.

Mass, energy and XYZ momentum use signed 64-bit integers in millionths of kg, J and kg·m/s. All providers must agree on energy reference and coordinate frame. Reject out-of-range values before quantizing. Include rounding in the declared uncertainty. Each uncertainty and each absolute residual must independently fit the budget. Residuals use signed 128-bit arithmetic for new inventory minus old inventory minus external input. Exports have negative sign. Failure leaves the clock and all records unchanged.

The [executable example](../../packages/core/tests/ledger.rs) supplies aggregate records. It does not sample droplets, validate the truth of provider fluxes, pair internal exchanges across regions or run a fluid solver. World v2 accepts the same aggregate inputs through its opt-in ledger.

### World v2 conversion transaction

Use canonical decimal strings in the simulation definition and edits so JSON recordings preserve every signed 64-bit word. The first two lines of the [fixture](../../benchmarks/fixtures/ledger-v1.txt) provide the input below. The World clock supplies the one-tick interval, so omit the standalone start and end words.

```ts
const world = createWorld({ ...simulation, parcelLedger: lines[0].split(" ") })
try {
  const convert = lines[1].split(" ").slice(2)
  const frame = world.step([{ convert }])
  console.log(frame.tick, frame.state.entities, frame.events)
} finally {
  world.dispose()
}
```

Each fixed step accepts zero or more conversions alongside entity edits. Published records live in `state.entities.parcels` keyed by decimal parcel ID. Each conversion event contains the input row, previous record and signed residuals for the interval ending at the frame tick. An empty step carries records forward without repeating events. The Rust ledger is private. A fault during the tick suspends the world at the previous published frame. Reset reconstructs the ledger and motion from the definition. Ledger-enabled recordings use entity plugin revision 5. Existing worlds retain revision 4. The elapsed API carries balances forward and accepts no edits. The static basin solver proposes overflow exports. Dynamic exchanges remain open.

### Committed representation counts

Call `world.parcelCounts()` to read an immutable snapshot of the most recent committed ledger totals. It returns `null` without a ledger. Fields are `bodies`, `droplets`, `particles`, `meshElements` and `cells`, all JavaScript `bigint` values. Convert them to decimal strings before JSON export. Counts describe ledger parcels only. Scene entities outside the ledger are excluded. A conversion from one million droplets to 64 cells changes those two totals without simulating individual droplets.

The packed ledger initializes totals once and adjusts them from successful conversion receipts. Reading all five totals takes constant time. The WASM adapter exposes `ledger.counts()`. Rust `PackedLedger::counts` and C `physz_v1_ledger_counts` return ten unsigned 64-bit words in the field order above. Each adjacent pair stores the low word followed by the high word. Reconstruct the total as `low + (high << 64)` using a 128-bit or wider accumulator. The [shared fixture](../../benchmarks/fixtures/ledger-counts-v1.txt) includes 2⁶⁴ + 3 numerical particles.

### Packed ledger v1

Rust `PackedLedger`, WASM `createParcelLedger` from `@snapfzz/physz/bindings.js` and the [C ABI](../../packages/native/include/physz.h) share the [four-row example](../../benchmarks/fixtures/ledger-v1.txt). Each row represents a separate input or expected output. Validate values before constructing a BigInt64Array because storage wraps out-of-range integers. Use bigint literals or parse decimal strings directly. The binding restricts IDs to positive signed 64-bit integers.

- Create with five budget words followed by one or more 16-word rows of parcel ID and record.
- Commit with start and end ticks followed by 22-word rows of parcel ID, source owner, next record and five signed flux components.
- Expect 20 words per conversion in input order, comprising the previous record and five signed residuals. Retain the request alongside this output to reconstruct the full receipt.
- Read by ID to obtain the committed tick and current record. Release the WASM handle with `free()` or the native handle with `physz_v1_ledger_destroy` on its creating thread.

A record consists of owner, revision, representation (0 body, 1 droplet, 2 particle, 3 mesh element, 4 cell), count, resolution, five inventory words and five uncertainty words. Each group of five uses mass, energy and XYZ momentum in that order. The fixture exercises ID 9007199254740993, a signed residual of −1 and rejection of stale input and extreme flux. Native checks also cover short and null output buffers before commit.

### Static basin export

A fixed step can ask Rust to derive a transfer from the current cell inventory. In the [World example](../../benchmarks/world.ts), parcel 9 belongs to owner 7 and contains 48000 kg. Its mass uncertainty budget is one milligram. The command supplies width, depth and rim height in meters, density in kg/m³, then prescribed sphere centers and radii in meters. Gravity comes from the world profile. The lower-level C and WASM calls take positive gravity magnitude immediately after density.

```ts
world.step([{ basin: {
  parcel: "9", owner: "7",
  geometry: [4, 4, 3, 1000, 1, 1, 2, 0.5, 3, 1, 2, 0.5],
} }])
```

This operation requires a stationary cell at its reference temperature with zero momentum and zero relative sensible heat. Mass in millionths of a kilogram must fit within the exact integer range of f64 (at most 2^53−1). The outgoing mass is the difference between the committed and rounded retained masses. An unresolved sub-unit spill requires at least one unit of uncertainty. The owner and representation stay unchanged. Without a receiver the export leaves the modeled domain. This operation does not infer momentum transport, gravitational energy balance or transient flow.

### Paired static storage

To keep exported water in the modeled domain, supply an existing receiver cell. For example, add parcel 10 owned by 8 with initial inventory 100 kg to the preceding setup. The [World test](../../benchmarks/world.ts) includes the full initial ledger.

```ts
const frame = world.step([{ basin: {
  parcel: "9", owner: "7",
  geometry: [4, 4, 3, 1000, 1, 1, 2, 0.5, 3, 1, 2, 0.5],
  receiver: { parcel: "10", owner: "8", dimensionsM: [2, 1, 1] }
} }])
```

The receiver is an unobstructed rectangular basin with width, depth and rim height in meters. Both cells contain the same stationary liquid at the reference temperature. The caller specifies the destination. Rust checks receiving capacity using the same density and gravity, retains the receiver's existing inventory and adds the source mass uncertainty to the receiver on positive transfer. One parcel may appear only once per tick. A full receiver that cannot accept the whole transfer faults the step. World publishes the source and receiver receipts in that order. Each receipt uses a signed flux relative to the individual parcel, and the pair sums to zero.

For standalone use, pass source ID, source owner, target ID and target owner to `PackedLedger::route`, WASM `route` or C `physz_v1_ledger_route`. Prefix the source geometry with the three receiver dimensions. These calls only propose two rows. Commit both together against the same ledger interval. The raw commit interface also accepts external fluxes and cannot enforce pairing if a caller discards one proposal. This check models storage at a common boundary. Channel travel time, downstream head, backflow and cascading overflow require a routing solver.

### Regional exchange clock

The experimental Rust [Region](../../packages/core/src/region.rs) owns a ledger, integer clock frequency and synchronization period in ticks. Each provider declares an ID, revision, source and recipient parcel, update period and maximum stable interval in clock ticks. The period must divide the synchronization period and fit its stability limit. The caller caps total substeps per synchronization.

1. Call `plan()` for a complete interval. Windows are ordered by end tick and then provider ID. Each carries the clock frequency and full provider declaration.
2. Return one converged exchange per window, including zero transfers. Supply integrated quantities in ledger units, with nonnegative transferred mass and signed energy and momentum. Retain the ordered exchanges for replay.
3. Call `commit()` with the entire sequence. Rust balances each transfer, checks available mass at each distinct end tick and commits one net receipt per touched parcel. A failed interval can be retried against the unchanged ledger.
4. Use `region.checkpoint()` at a committed boundary. Store its bytes and the expected tick separately. Recreate the trusted region from its original definition and call `template.restore(expected_tick, &bytes)`. Use the returned region only on success. The template stays unchanged.

The PHYSZRG1 little-endian format records tick, clock rate, synchronization period, providers in ID order, error budget, parcel metadata and uncertainties in ID order, then five signed inventory components per parcel. Restore checks the expected boundary and exact layout against the template. It checks all five totals because this scheduler allows only internal transfers. Use a matching template with the same initial inventory totals. The caller controls file storage, reliable writes and provenance. Matching totals cannot detect all changes that redistribute inventory between parcels. Rust hosts can use `checkpoint_with` and `restore_with` for stateful providers. PHYSZPS1 stores each provider ID and payload length as little-endian u64 followed by its bytes in ID order, then a complete PHYSZRG1 snapshot. Encode each provider at the supplied tick and bump its revision on incompatible schema changes. Decode into detached values, validate their contents and publish the returned region and states together only on success. Persist future forcing separately.

The [executable example](../../packages/core/tests/region.rs) uses prescribed rates. It covers scheduling and accounting only. The engine does not yet derive stability limits or run coupled solver iterations.

### Browser motion handoff

At a committed tick, call `sendMotion(buffer, tick, worker)`. The SDK releases
the source after a successful post detaches the packet. A synchronous failure
before transfer leaves the source available. In the worker, call
`receiveMotion(event.data, tick)` with the independently expected tick.
Rust validates the version, tick, row counts and physical values before
restoring state without advancing time. Success consumes the supplied packet.

Version 1 carries committed flight and thermal rows only. The host retains
entity mappings and supplies future inputs. Use trusted endpoints. Copies
can be replayed and a successful post cannot guarantee delivery or recovery
after worker failure.

After `bun run sdk`, run
`PLAYWRIGHT_HOST=/path/to/host bun benchmarks/browser-motion.ts`
with a host containing Playwright and matching installed browsers.

### Native motion handoff

The [C ABI](../../packages/native/include/physz.h) moves one complete flight
buffer and its isolated thermal pairs between threads in the same process.
The host keeps the row-to-entity mapping, generation numbers, future inputs
and terrain data. The buffer clock starts at zero and advances once per
successful motion commit. Use this count even if the buffer was created
after the world started.

1. On the owning thread, finish the combined commit and call
   `physz_v1_motion_park(handle, tick, &token)`. A pending stage or wrong
   tick returns `PHYSZ_STEP`. Success invalidates the old handle.
2. Send the token and expected boundary to the receiving worker. Call
   `physz_v1_motion_resume(token, tick, &handle)`. Only one receiver can
   succeed. The new handle is local to that thread. Resume does not advance
   time. Pass NULL and zero length on the next stage to reuse the rows.
3. On failed delivery, resume on the original thread to recover the state,
   or call `physz_v1_motion_cancel(token)` to release it permanently. A
   rejected resume does not consume a live token. Process-wide tokens hold
   memory until resumed or cancelled. Destroy live handles on their owners.

Rust hosts can move `physz_thermal::WorldState` directly after checking
`at_boundary(expected_tick)`. The [native test](../../benchmarks/native.c)
compares a round trip with uninterrupted rotation, translation and heat
exchange. This transfer excludes collision caches and the rest of World.
It provides no process restart, remote transport or browser worker support.

### Splitting motion buffers

Use Rust `WorldState::split(tick, words)`, WASM `buffer.split(tick, words)`
or C `physz_v1_motion_split(id, tick, words, length, &moved)` at a committed
boundary. The result is a second local buffer. The original retains unselected
rows. In C, park the returned handle and send its token to the other thread.
Free both buffers after use. No clock advances during the split.

For six flight rows and thermal pairs (0, 4) and (1, 3), the following
plan moves bodies 0, 4 and 5 with the first pair. Bodies 1, 2 and 3 remain
with the second pair.

```ts
const moved = buffer.split(tick, new Uint32Array([
  1, 0, 0, 0, 1, 1,
  0, 4, 1, 3,
]))
```

Use one flag per flight row and append the endpoint indices in current
thermal row order. Both partitions preserve relative order. Reindex the
host’s entity, contact and thermal mappings before the next operation.
A rejected request leaves the original buffer untouched.

The host must supply the actual topology. The compact thermal rows contain
no entity IDs, so the engine can check the indices and isolation but cannot
detect a plausible yet incorrect mapping. Use whole-buffer handoff if an
endpoint lacks a flight row. This API does not distribute contact constraints
or move WASM state across browser workers.

### Regional worker transfer

Rust hosts can wrap a committed `Region` and a provider-ID map in
`ResidentRegion::new`. Supply one state for every registered provider.
Call `advance(expected_tick, evaluate)` with the current boundary tick.
The callback receives a scheduled window and the provider’s last state.
Return an integrated transfer and a detached successor, or `None` if
forcing is missing or the solver failed. Keep callbacks pure. Shared
interior mutations and external side effects cannot be rolled back.

1. At a committed boundary call `park(encode)`. Success consumes the live
   owner and produces a move-only `RegionTransfer` containing PHYSZPS1
   bytes. Encoding failure returns the original owner with the error.
2. Send the bundle over a Rust channel. Recover it from the channel error
   if the destination disconnected before delivery.
3. Call `resume(&template, expected_tick, decode)` on the destination.
   The receiving worker supplies its trusted definition and expected tick.
   The ledger and provider revisions are checked before decoding.
   Rejection returns the original bundle for retry.
4. Resume from that exact boundary. Retain future forcing at the host
   and supply every missed interval in order. No tick advances while parked.

The [thread test](../../packages/core/tests/region.rs) compares every
receipt and encoded boundary to uninterrupted execution. This API covers
regional exchange inventories and provider payloads in Rust. It does not
transfer a complete World, rigid contact state, queued inputs or observer
callbacks. There is no worker crash recovery or distributed lease protocol.

### World v2 regional exchanges

Use a fixed clock and a parcel ledger. Supply decimal integer strings in
`region` with the number of subticks per tick followed by one record per
provider in the order ID, revision, source, destination, stride and stability
limit. Both timing fields count subticks.

For example, at 30 Hz with ledger parcels 9 and 10, set
`region: "4 1 1 9 10 1 1 2 1 10 9 4 4".split(" ")`.
The first provider advances four times at 120 Hz and the reverse provider
once at 30 Hz. Read `world.readState().state.entities.regionPlan` before
each step. Each nine-word stamp contains the base frequency, the six provider
fields and the absolute start and end subticks.

For every stamp in order, append the unchanged stamp to a flat string array,
then the convergence flag (1 for success) and five integrated quantities in
millionths of SI units (kg, J and three components of kg·m/s). Mass must be
nonnegative. Submit the array once with `world.step([{ exchanges }])`.
Use the new plan after each successful step. A failed batch leaves the last
published frame intact. See the [replay example](../../benchmarks/world.ts)
for reset and fault handling. Providers supply the quantities externally.

#### Native regional calls

Prepend the World frequency in Hz to the region configuration. Call
`physz_v1_ledger_regional` with NULL samples and zero sample words to obtain
the stamps. Pass the completed samples to the same function for proposed
ledger rows. Both operations are read-only. For either operation, a zero
capacity query returns the required word count through `written` on
`PHYSZ_SHORT_BUFFER`. Reserve two extra words before the proposed rows for
the current ledger tick and the next tick. Publish once through
`physz_v1_ledger_commit`. Discard proposals if the ledger advances.
See the [C example](../../benchmarks/native.c) and [ABI](../../packages/native/include/physz.h).

### Terrain sky visibility

For static terrain compute `facet.sky_visibility = terrain.sky_visibility(cell, facet.normal, 128)?`
before calling `terrain.budget(cell, request, radiation, facet)`. Cache the fraction
by terrain revision, cell, normal and sector count. Recompute after erosion or
other elevation changes. The fraction is relative to the unobstructed tilted
sky. The budget already accounts for tilt. Direct shadows follow the sun on
each call. Refine the sector count in multiples of eight starting at 64 and
compare the resulting energy against the application tolerance.

### World solar heating

The optional [Simulation.solar example](../../benchmarks/world.ts) uses stationary
thermal entities and the thermal-pairs@1 module. Tick zero corresponds
to startUnixS. The supplied source revision, location, local east-north-up
directions, irradiance, losses and terrain apply through endUnixS (exclusive).
The grid runs east by column and north by row. Direction vectors are local to
the site, independent of the scene's Y-up coordinates. Supply an explicit vector or set
`towardSunENU: "usno@1"` to compute the geometric direction at the interval
midpoint from UTC Unix seconds and east-positive longitude. Automatic intervals
must last 1–60 seconds within 1970–2099. Split near sunrise and shadow edges.
Irradiance remains an external input.

Rust computes the uniform per-tick budget once during preparation. After pair
conduction, each step applies storedDeltaJ divided by constant heat capacity
and emits a solar event with six energy fields in joules. A missing or replaced
target, negative absolute temperature or expired coverage faults the step.
Pass one interval or an array of intervals keyed by target. Each target must
cover the same time range. Within a target, provide consecutive intervals
in chronological order without overlap. Targets can switch at different times.
The tick ending at an interval boundary uses the outgoing interval. Events
follow the order in which targets first appear. Conditions remain constant
within each interval. Live source updates and phase changes remain open.

### Fixed canopy

The [Rust canopy module](../../packages/core/src/canopy.rs) accepts interval
rain mass and evaporation demand in milligrams. Supply cover in parts per
million. Interception rounds to the nearest milligram, ties upward. Fill
available storage, drain excess immediately, then evaporate up to the wet
inventory. Carry retained mass to the next interval. Route only throughfall
plus drainage to the ground. Intercepted mass is an intermediate diagnostic.

Use one air parcel and one stationary support per drag calculation. Aggregate
frontal area times drag coefficient before calling `wind`. Use one full-period
air-to-support window per synchronization and no competing forces on that air
parcel. Commit the returned exchange through Region. Momentum rounds once to
millionths of N·s. The support records the reaction. This model excludes tree
motion, turbulence, dissipated heat, latent heat and fracture.

### World canopy exchanges

In a ledger-enabled simulation submit `world.step([{ canopy }])` for each
forced tick. The [fixture](../../benchmarks/world.ts) passes six distinct
parcel ID and owner pairs as a flat array of decimal strings in this order.

1. Rain supply
2. Water already on foliage
3. Ground water input before infiltration
4. Evaporated water
5. Moving air
6. Stationary support

Use decimal strings for rainMg, capacityMg, coverPpm and demandMg. Supply
densityKgM3 and dragAreaM2 as numbers. Wind velocity comes from the air
inventory. The canopy event reports water in mg and support impulse in
millionths of N·s. Conversion events record changes to the same parcels.
Do not apply the event amounts again. Omit the command to leave the group
idle. Use zero rain for a dry interval with ongoing wind or evaporation.

### Stand detail

Register fixed membership in World with
`stands: [{ anchor: "6", trees: ["7","1","1","9","3","3"] }]`.
Each triple holds a positive tree ID, relative storage capacity and relative
effective drag area. Use ascending IDs unique across stands and nonnegative
integer weights. Supply a positive weight sum for each nonzero quantity.

Set `refine: true` on a canopy edit to receive a canopyShares event. Each
five-word row gives tree ID, retained mg and XYZ impulse in millionths of N·s.
The first tree in the example receives roughly one quarter of each total.
Integer remainders follow cumulative shares in ID order. The report derives
from the single committed stand exchange. Never feed it back as extra flux.
Water remains a stand inventory. Optional crown sway keeps per-tree motion history.

### Stem loads

Optional `stands[].stems` entries follow the registered tree IDs in order.
Supply id, heightM (load height), diameterM, youngPa, strengthPa (effective
bending strength) and a nonempty evidence reference for each. The caller
verifies material provenance. See the [synthetic controls](../../benchmarks/world.ts).

On canopy updates, even with detail reporting off, each stemLoad event
reports the mean horizontal load's base momentNm, limitNm, displacement
dxM and dzM and an overloaded flag. The vertical component is excluded.
Displacement stops at the elastic limit. The step fails if that displacement
exceeds 10% of height. Overload leaves the tree attached. The model assumes
a fixed base, uniform round section and point load at the top. It excludes
gust peaks, axial loads, taper, root failure and post-fracture motion.

### Crown sway

Set `sway: { frequencyHz: 1, dampingRatio: 0.08 }` on a stem to enable the
first bending mode. These example values are synthetic. Supply measured
parameters for the tree and foliage condition. Frequency must be positive
and below half the tick rate. Damping ranges from zero to critical (one).
Read `frame.state.entities.sway[treeId]` for X and Z displacement in metres
followed by X and Z velocity in m/s.

Each tick holds the static elastic target constant. Without a canopy command
the target returns to zero and the crown continues moving. The solver checks
the 10% displacement limit at tick boundaries. By default motion is a one-way
response to the load. Drag still uses a stationary support. The overload flag
uses the static moment and cannot establish dynamic fracture.

### Wind feedback

Set `windFeedback: true` on a registered stand with at least one sway mode.
Submit exactly one canopy update per feedback anchor on every tick. Use
`rainMg: "0"` for dry ticks. Missing or duplicate updates fail with
`stand.windFeedback` before enqueue. Replay rejects incomplete traces. The air
parcel sees the previous committed X/Z crown velocities averaged by relative
drag area. Fixed trees contribute zero velocity. A positive drag area needs
positive total weight. The reaction on the stand and the air impulse share
one ledger transaction. Reporting detail does not control this calculation.

This explicit model holds stand velocity constant during each step. It
cannot resolve individual wakes or opposing motions within a stand. Use
separate stands for different airflow and check convergence under finer steps.

### Catchment routing

In a ledger World call `world.step([{ catchment }])` on a subsequent tick
after canopy deposition. The [World example](../../benchmarks/world.ts)
uses five distinct parcel ID and owner pairs in order of surface water,
soil water, aquifer, reach and outlet. These are resolved stationary water
cells with zero reference energy and common density. Surface input is the
same parcel that received throughfall and drainage. Never add rain again.
Conflicting writes in the same tick fail.

Supply decimal integer strings. capacityMg and fieldMg set soil capacity
and field storage. intakeMg caps infiltration per routing step. Excess enters
the reach. percolationMg limits recharge above field storage up to
aquiferCapacityMg. flowMg limits export of previously stored reach water.
Scale interval limits when changing cadence. reachMm must exceed outletMm
on a common datum. This is a direction check. The model does not infer
travel time from slope or simulate backwater. Continue routing during dry
steps to drain stored water. Read the catchment event for interval fluxes.

### Connected reaches

Submit all active catchment edits together in one World step. To connect
an upstream outlet to the downstream reach, repeat the parcel ID, owner and
elevation for both references. Multiple tributaries may share an outlet.
Only one edit may export from each reach. Keep surface, soil and aquifer
parcels private to their catchments. Strict descent and consistent elevations
exclude routing cycles within a batch.

Each reach exports from its starting balance. Imports become available at
the next step. Individual catchment events report gross flows in command
order. Conversion events report one net change per parcel. Shared storage
already includes the imports. See the [two-tributary fixture](../../benchmarks/world.ts).

### Rectangular channel

For a fixed clock, replace flowMg with
`channel: { lengthM: 100, widthM: 4, manningN: 0.05 }`.
Submit each coupled reach every tick. Use freshwater at 1000 kg/m³.
Rust divides committed volume by length for wetted area A. Hydraulic
radius R is A divided by wetted perimeter P. Bed slope S is the elevation
drop divided by length. Discharge is A R^(2/3) √S / n in m³/s.

The explicit update rejects a Courant number above one, computed with
celerity (Q/A)(1 + 2 width/(3 P)). Increase tick frequency for that case.
The World fault cause is `Manning Courant number exceeds one`.
For `Manning export rounds to zero mg`, increasing frequency further
reduces the transfer per tick. A longer step requires a new stability check.
Wet masses above 2^53 mg and positive exports rounding to zero mg are
unresolved. Dry reaches export zero. A reach represents one storage cell.
Outlet accumulation time differs from particle transit time. The approximation
excludes backwater, flow reversal and overbank spreading.

### Slope balance

Use the [World example](../../benchmarks/world.ts) with `step([{ slope }])`.
Specify id, model `infinite-slope@1`, evidence reference, positive riseM,
runM, verticalDepthM, bulkDensityKgM3, frictionDeg in [0,90), cohesionPa,
rootCohesionPa, surchargePa and either porePressurePa or groundwater. Pressure is gauge pressure
at the slip plane. Surcharge acts vertically per unit horizontal area.
The host supplies nonnegative stresses and verifies the evidence.

The slopeBalance event reports effectiveNormalPa, drivingPa, resistancePa
and factor. Below unity, demand exceeds resistance in this static model.
By default the assessment leaves the slope intact. Pressure must be determined separately
from precipitation. No infiltration history, suction, finite slide geometry,
terrain updates or runout are inferred. Use only for simulation experiments.

### Groundwater pressure

To read the aquifer from a catchment, replace porePressurePa with
`groundwater: { parcel: "8", owner: "7", areaM2: 1, specificYield: 0.2, zeroDepthM: 1 }`.
The cell holds drainable freshwater above the reference table at zeroDepthM
below the surface. Divide stored volume by horizontal area and specific yield
(in the interval (0, 1]) for the rise. Multiply the water column above the
slip plane by freshwater density and gravity. A deeper table gives zero
pressure. An above-ground table requires a different model.

The slopeBalance event includes parcel and porePressurePa. A simultaneous
catchment update becomes visible on the next tick. Reading consumes no water.
The reference depth and yield require independent evidence. This model
omits transient pressure propagation, suction and lateral groundwater flow.

### Slope detachment

Add `detach: { parcel: "11", owner: "7", revision: "1", bodyOwner: "12" }`
to a slope assessment when the host has identified an entire potential
failure cell and its receiving owner. Keep groundwater in a separate parcel.
The caller establishes the geometry, material and mass correspondence.

Below unity the World transaction changes that cell to one body record,
increments its revision and transfers ownership. The detachment and conversion
events describe the same transfer. Inventory is preserved without an impulse.
A repeated request, conflicting write, unresolved cell or invalid owner faults
the step. This handoff records ownership only. The receiver must select a
motion solver and the host supplies geometry beyond the optional horizontal bed.

### Planar block motion

After handoff, submit a slide edit each fixed tick with the body parcel,
owner, revision, riseM, runM, friction coefficient and evidence reference.
See the [World fixture](../../benchmarks/world.ts). The plane descends
toward +X with Y up. Initial momentum must be zero or aligned downslope.
A change of direction requires a separate contact model.

Read signed dxUm and dyUm increments from the slide event. The ledger stores
updated momentum and energy with a constant internal offset. Gravity and bed
contact are external. Their combined impulse and work appear in conversion
flux. Integration ends at rest within a tick. The host owns absolute position
and plane extent. This model excludes rotation, entrainment, terrain carving
and collisions. It is an experimental simulation control only.

### Reach elevation

Fixed-clock worlds can bind a solid cell to a channel elevation with
`terrain: [{ parcel: "11", reach: "9", elevationMm: "2000", areaM2: 1 }]`.
Each ID may occur once across both roles. Revision 13 publishes
`entities.bedMm` keyed by water parcel. Mapped elevations override the
catchment's reachMm and outletMm inputs using the start-of-tick snapshot.

On whole-cell detachment Rust subtracts the uniform vertical thickness in
whole millimetres. Horizontal area times thickness times bulk density must
match the committed mass rounded to mg. Mass and removal in their respective
integer units must be positive and at most 2^53 − 1. Signed elevation overflow
rejects the step. A reach elevation is a point control for the grade.
This does not reshape the full channel or contact mesh, deposit sediment,
or resolve reverse flow. Omit terrain to retain externally supplied elevations.

### Sphere support

Add `contactSpheres: ["shot"]` to a terrain entry to bind initial dynamic
spheres to its horizontal plane (World revision 14). IDs must be unique
across beds. Replacing or removing a bound generation requires a new world.
Bed magnitude is limited to 2^52 − 1 mm. The starting centre must be at
least one radius above the bed and the radius must resolve in metres.
A proposed lowering must still resolve the smallest bound radius. Failure
rejects the entire detachment tick before the new elevation is published.

The plane stays fixed during a tick. With nonpositive vertical acceleration
the free trajectory is concave. A sphere arriving at or below the plane on
descent therefore remains supported through tick end for zero restitution.
Rust retains horizontal velocity and spin. Lowering takes effect next tick.
The plane extends indefinitely. No friction, rebound, buoyancy, lateral
cell transitions or collision between spheres is included in this binding.

### Observing World commits

Pass a World directly to `observe(world, rule, notify)` from systems.
Call the returned function to unsubscribe. For raw frames use
`world.onCommit((current, previous) => …)`. Listeners run after publication.
Reset retains subscriptions. Replays accept their own frame callback.

### Rest sheet mass

Use Rust `mass::cloth_mass`, C `physz_v1_cloth_mass` or the SDK
`fabricSystem(pattern)`. The packed input uses doubles for areal density
in kg/m², vertex count N, N rest XYZ triples in metres, then F oriented
zero-based triangle triples. Supply 3–4225 vertices and 1–8192 faces.
The output has 1 + N + 3F doubles for total dry kg, per-vertex kg in
original order and canonical oriented faces. Pinning affects mobility
only. Invalid sheets are rejected before a result is published.

### Cloth distance projection

Send finite doubles to `physz_v1_cloth_project` or SDK `clothProject`.
Supply N (2–4225), N XYZ triples in metres, N nonnegative inverse masses
in kg⁻¹ and one or more rows (i, j, rest length in metres, stiffness).
Use distinct zero-based vertex indices, nonnegative lengths and stiffness
in [0, 1]. Zero inverse mass pins a vertex. Each row sees the previous
row's result. One pass returns 3N doubles in vertex order.

### Resident contact step v1

Native Rust callers can use the experimental
`ContactExchange::step_islands(tick, hz, &bodies, &owners, budget)`
with the same generation maps as [normal projection](#normal-projection-v1).
Set `IslandBudget { max_pairs, max_sweeps, tolerance_mps, max_threads }`
for the whole snapshot. On success replace the input map with the returned
map and advance the tick once. On `None` keep both tick and state.
Do not reapply inboxes or advance those positions a second time.

The step projects contacts at the beginning of the tick, applies each
net impulse divided by its receiving mass and advances every center for
1/hz seconds with zero external acceleration. Separated bodies can pass
through each other between samples. No penetration correction, spin,
restitution or friction is included. The Rust map API supports parallel execution on native targets.

The serial binding uses `contactStep(data, hz, maxPairs)` from
`@snapfzz/physz/bindings.js` or `physz_v1_contact_step(data, length, hz, maxPairs)`
in C. Supply a nonempty Float64Array or writable double buffer. Length
counts doubles. Each ten-number row contains a unique positive u32
generation, u32 owner, center xyz in metres, radius in metres, mass in kg
and velocity xyz in m/s. Frequency is a positive u32 and the pair limit
is a u32 including zero. Each call uses one lane, up to 512 sweeps and
1e-9 m/s tolerance. Success updates centers and velocities in input order.
Failure throws in the SDK or returns a C error without partial writes.
The binding retains no tick or owner state between calls. Direct callers manage their own ticks.

### World sphere contact

For World v2 choose the experimental provider when constructing the world.

```ts
const world = createWorld({
  schemaVersion: 2, mode: "simulation", id: "impact",
  profile: "zero-gravity@1",
  clock: { hz: 60, dispatch: "fixed" },
  modules: [{ provider: "sphere-contact@1", config: { maxPairs: 1 } }],
  entities: [0, 1].map(i => ({
    id: String(i), role: "dynamic", capabilities: ["translation"],
    positionM: [2 * i, 0, 0], massKg: 1,
    shape: { kind: "sphere", radiusM: 1 },
    motion: { linearMps: [i ? 0 : 2, 0, 0], angularRadps: [0, 0, 0] },
  })),
});
world.step();
world.dispose();
```

Revision 15 (zero-gravity@1) and revision 16 (earth-vacuum@1) send all dynamic spheres to the serial Rust contact step
under owner zero. Set maxPairs to the maximum number of touching pairs,
including zero if none are allowed. An exhausted budget faults the tick
before publication. The motion stage integrates spin independently and
can advance thermal pairs. Contact does not apply torque. Do not call
contactStep separately for these bodies. Static and kinematic shapes,
boxes, terrain contacts and free-flight@1 are incompatible.
With earth-vacuum@1 the same Rust contact step advances all centers
under -9.81 m/s² along Y. The separate spin stage applies no gravity.
The World has no implicit ground. For direct calls pass signed vertical
acceleration in m/s² as the final argument to `step_islands_accelerated`,
`step_rows_accelerated`, `physz_v1_contact_step_accelerated` or the
optional fourth argument of `contactStep`. Existing calls default to zero.
Contacts are sampled only at tick start, so fast objects may tunnel.

## Recover a fixed-step world

Save the exact definition, recording and committed frame together between steps.
Use the same SDK build and field revisions when resuming. After SDK initialization:

```ts
import { restoreWorld } from "./dist/sdk/world.js";

const saved = JSON.stringify({
  definition: input,
  log: world.recording(),
  frame: world.readState(),
});
const { definition, log, frame } = JSON.parse(saved);
const resumed = restoreWorld(definition, log, frame);
try {
  const shot = resumed.handle("shot"); // For the flight example
  console.log(resumed.read(shot));
} finally {
  resumed.dispose();
}
```

The original world remains owned by the caller. Reacquire handles even for
unchanged generations. Recovery rebuilds providers and replays the log from
tick zero, then compares the complete frame before returning. Commands beyond
that tick remain queued. A failed inline `step(edits)` leaves the exported
recording unchanged. Restore the last committed frame and its recording
to retry with corrected edits. Preaccepted commands retain their slots. Call `resumed.step()` without arguments for each queued
tick, even when the world requires wind feedback. Extra edits fail with
`edit.batch`. Reset discards the queue. Matching a frame cannot establish
whether future inputs were omitted. State-dependent checks run at execution.
The replay bounds are 1,000,000
ticks and 65,536 recorded commands. Elapsed dispatch is unsupported because
a committed frame does not capture the fractional clock remainder.

### Periodic pressure ownership

World revision 17 accepts a fixed-clock regional ledger with exactly
one scheduled window per tick. The window source supplies pressure work
and the destination receives it. For existing parcels 9 and 10, add
these fields to the simulation definition.

```ts
region: ["1", "1", "1", "9", "10", "1", "1"],
pressure: {
  widthM: 2 * Math.PI, lengthM: 2 * Math.PI, viscosityM2s: 1e-6,
  bands: [[3, 4, 2, 0.5, -1]],
},
```

Each band fixes two integer harmonic indices, scale in Pa and cosine
and sine coefficients. The surface starts at rest. Call World step
without an exchanges edit. Rust computes the [periodic budget](GETTING-STARTED.md#periodic-pressure-work)
once per tick. The application stages the corresponding signed energy
transfer and rejects manual exchanges. The flat budget, including the
whole transfer and fractional carry, lives at `frame.state.entities.pressure`.
Save the frame and recording for restoreWorld. Atmospheric feedback
remains outside this prescribed forcing model.

For a single tick, override the normalized cosine and sine coefficients
in band order. The scale in Pa and the spatial frequencies remain fixed.

```ts
world.step([{ pressureCoefficients: [-0.5, 1] }]);
world.step([{ pressureCoefficients: [0, 0] }]);
world.step();
```

The example reverses the configured forcing, allows free decay and
returns to the configured coefficients. Supply exactly two finite numbers
per band and at most one override. A restored pending command owns its
tick. On a solver fault, restore from the last committed frame and
recording before resuming. The rejected override is excluded from replay.

### Seeded pressure

For revision 18, replace the pressure block in the regional example with
the following configuration. Omit `forcing` to retain revision 17.

```ts
pressure: {
  widthM: 2 * Math.PI,
  lengthM: 2 * Math.PI,
  viscosityM2s: 1e-6,
  bands: [[3, 4, 2, 0, 0]],
  forcing: { seed: 42, tauS: [0.25] },
}
```

Use an unsigned 32-bit seed and one positive correlation time in seconds
per band. Band order assigns zero-based stream IDs. Start both coefficient
slots at zero. Rust samples the initial pair at tick zero and advances
each pair once per tick. Inspect `state.entities.pressureCoefficients`
for the committed pairs in band order. Restore the full frame to retain
the pairs, wave state and fractional energy carry together.

Manual coefficient commands are rejected in this mode. The pressure
field drives the water in one direction. Paired energy receipts do not
simulate atmospheric feedback or establish agreement with measured wind.
