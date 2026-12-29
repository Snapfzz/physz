#ifndef PHYSZ_H
#define PHYSZ_H
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
#define PHYSZ_ABI_V1 UINT32_C(1)
typedef uint64_t PhysZHandle;
typedef int32_t PhysZStatus;
enum {
    PHYSZ_OK = 0, PHYSZ_VERSION = 1, PHYSZ_INVALID_HANDLE = 2,
    PHYSZ_POINTER = 3, PHYSZ_SHORT_BUFFER = 4, PHYSZ_PRESET = 5,
    PHYSZ_STEP = 6, PHYSZ_INTERNAL = 7, PHYSZ_LIMIT = 8
};
/* Material checks return PHYSZ_OK or PHYSZ_PRESET. Contact coefficients are dimensionless. */
PhysZStatus physz_v1_validate_sand(double restitution, double friction, double rolling, double stopping_mps2);
PhysZStatus physz_v1_validate_padding(double spring_per_s2, double damping_per_s);
/* Pointers must be aligned, live, non-overlapping and valid for the call.
   Handles belong to the creating thread. Zero is never a live handle. */
PhysZStatus physz_negotiate(uint32_t minimum, uint32_t maximum, uint32_t *selected);
/* Parcel ledger v1. Lengths in signed 64-bit words. Inventory = mass, energy,
   momentum XYZ in millionths of SI units. Record = owner, revision, kind
   (0 body, 1 droplet, 2 particle, 3 mesh element, 4 cell), count, resolution
   in micrometers, inventory[5], uncertainty[5]. Create from budget[5] followed
   by (parcel,record) rows. Read returns tick then record. Commit takes start,
   end, then (parcel,from_owner,record,flux[5]) rows. Supply 20 output words per
   change for previous record and signed residual[5]. Empty commit may use NULL
   output. Rejected commits preserve state and output. */
PhysZStatus physz_v1_ledger_create(const int64_t *words, uint32_t length, PhysZHandle *out);
/* Low/high unsigned word pairs for bodies, droplets, particles, mesh elements,
   cells. Counts describe discretization only. Failure preserves output. */
PhysZStatus physz_v1_ledger_counts(PhysZHandle id, uint64_t out[10]);
PhysZStatus physz_v1_ledger_read(PhysZHandle id, int64_t parcel, int64_t out[16]);
/* Read-only proposal for stationary reference-temperature water. SI width,
   depth, rim, density, gravity magnitude then XYZR rows. Commit separately. */
PhysZStatus physz_v1_ledger_basin(PhysZHandle id, int64_t parcel, int64_t owner,
    const double *input, uint32_t length, int64_t out[22]);
/* Read-only gauge pressure (Pa). ids = aquifer parcel, owner.
   geometry = area m2, specific yield, zero-storage depth m, slip depth m,
   gravity m/s2. On rejection out remains unchanged. */
PhysZStatus physz_v1_ledger_pore_pressure(PhysZHandle id, const int64_t ids[2],
    const double geometry[5], double *out);
/* Read-only freshwater export in mg per tick. ids = reach, upstream mm,
   downstream mm. geometry = length m, width m, Manning n (SI).
   PHYSZ_STEP leaves out unchanged on invalid or unresolved discharge. */
PhysZStatus physz_v1_ledger_manning(PhysZHandle id, const int64_t ids[3],
    const double geometry[3], uint32_t hz, int64_t *out);
/* ids = source parcel, source owner, target parcel, target owner.
   Prefix basin input with empty receiver geometry (width, depth, rim in m).
   Commit both returned rows together. Receiver may contain stationary water. */
PhysZStatus physz_v1_ledger_route(PhysZHandle id, const int64_t ids[4],
    const double *input, uint32_t length, int64_t out[44]);
/* Read-only whole-cell removal. Signed elevations in mm, horizontal area
   in m2, density in kg/m3 and vertical depth in m. Publish the result
   only after the corresponding detachment commits. Errors preserve out. */
PhysZStatus physz_v1_ledger_lowered_bed(PhysZHandle id, int64_t parcel, int64_t bed_mm,
    double area, double density, double depth, int64_t *out);
/* Read-only whole-cell handoff. ids = parcel, owner, revision, receiving owner.
   Factor >= 1 returns OK with zero words. Otherwise propose one 22-word
   commit row. Query with NULL out and zero capacity. written counts words. */
PhysZStatus physz_v1_ledger_detach(PhysZHandle id, const int64_t ids[4], double factor,
    int64_t *out, uint32_t capacity, uint32_t *written);
/* Read-only slide proposal. ids = parcel, owner, revision. plane = rise m,
   run m, friction, gravity m/s2. Output = dx, dy in um then one commit row. */
PhysZStatus physz_v1_ledger_slide(PhysZHandle id, const int64_t ids[3],
    const double plane[4], uint32_t hz, int64_t out[24]);
/* Height and diameter (m), Young modulus and strength (Pa), XYZ impulse
   in micro N s. Output: moment and limit (N m), equilibrium X/Z (m), overload
   flag. Overload caps elastic displacement and does not detach the tree. */
PhysZStatus physz_v1_canopy_stem(const double material[4], const int64_t impulse[3],
    uint32_t hz, double out[5]);
/* State and output: X/Z (m), VX/VZ (m/s). Supply equilibrium X/Z (m),
   height (m), natural frequency (Hz), critical damping ratio and tick rate. */
PhysZStatus physz_v1_canopy_sway(const double state[4], const double target[2],
    double height, double frequency, double damping, uint32_t hz, double out[4]);
/* Triples of ascending tree ID, water weight and drag weight. totals =
   retained mg and signed XYZ impulse in micro N s. Output repeats ID and
   four allocated values per tree. Both lengths count int64_t words. */
PhysZStatus physz_v1_canopy_shares(const int64_t *trees, uint32_t length,
    const int64_t totals[4], int64_t *out, uint32_t capacity);
/* Read-only proposal. Six (parcel, owner) pairs for cloud, canopy water,
   ground, vapor, air and support, then rain mg, capacity mg, cover ppm,
   evaporation demand mg. Air density kg/m3, drag area m2. Optional crowns
   contain count doubles in triples (weight, vx, vz in m/s), NULL,0 for fixed.
   Output: intercepted, throughfall, drainage, evaporation, retained (mg),
   XYZ impulse (micro N s), then six 22-word rows to commit together. */
PhysZStatus physz_v1_ledger_canopy(PhysZHandle id, const int64_t words[16], uint32_t hz,
    double density, double area, const double *crowns, uint32_t count, int64_t out[140]);
/* Read-only proposal for 1..65536 reaches. Each 18-word input contains
   (parcel,owner) for surface, soil, aquifer, reach and outlet, then soil
   capacity, field storage, intake, percolation, aquifer capacity, flow cap
   (all mg), upstream and downstream elevation (mm). Output starts with four
   mg values per input: infiltration, recharge, runoff, export. Prefix the
   remaining 22-word rows with start/end ticks and commit together.
   Query with NULL out and zero capacity. written counts words on OK/SHORT_BUFFER. */
PhysZStatus physz_v1_ledger_catchment(PhysZHandle id, const int64_t *words, uint32_t length,
    int64_t *out, uint32_t capacity, uint32_t *written);
/* Read-only. Config = world Hz, subticks per tick, then provider rows
   (id, revision, source, destination, stride, stability limit).
   NULL samples with count zero requests stamps (subtick Hz, provider row,
   absolute start, end). Otherwise pass each stamp followed by convergence
   flag 1 and integrated inventory[5] to propose commit rows without tick prefix.
   All lengths including count are words. On OK or SHORT_BUFFER, written gives
   required words. Query with NULL out and capacity zero. */
PhysZStatus physz_v1_ledger_regional(PhysZHandle id, const int64_t *config, uint32_t length,
    const int64_t *samples, uint32_t count, int64_t *out, uint32_t capacity, uint32_t *written);
PhysZStatus physz_v1_ledger_commit(PhysZHandle id, const int64_t *words, uint32_t length,
    int64_t *out, uint32_t capacity);
PhysZStatus physz_v1_ledger_destroy(PhysZHandle id);
/* Sphere on a horizontal plane, 120 Hz. Input in SI units: gravity magnitude,
   restitution, friction, rolling, mass, radius, initial bottom clearance,
   unit direction x/y, impulse magnitude. Advance 0..120 ticks per call.
   Output: x, bottom clearance, rotation about Z (rad), vx, vy, forward spin
   (rad/s), first contact x (-1 before impact), impact count, theoretical
   range, launch speed, resting flag. Zero ticks reads the current snapshot. */
PhysZStatus physz_v1_shot_create(const double input[10], PhysZHandle *out);
/* Same launch with one elevation angle in degrees, 0 to 90, before the impulse. */
PhysZStatus physz_v1_shot_aim(const double input[9], PhysZHandle *out);
PhysZStatus physz_v1_shot_advance(PhysZHandle id, uint32_t ticks, double out[11]);
/* Cache depth in metres before first impact using positive stopping acceleration
   (m/s^2). The signed offset in metres is zero before impact, then centered
   at the first contact x and z=0. Depth must be in [0,0.049] m.
   Both queries preserve the trajectory and leave output unchanged on error. */
PhysZStatus physz_v1_shot_depth(PhysZHandle id, double stopping, double *out);
PhysZStatus physz_v1_shot_offset(PhysZHandle id, double depth, double x, double z, double *out);
/* Sphere centre above the undisturbed plane, lowered by its own imprint. */
PhysZStatus physz_v1_shot_center(PhysZHandle id, double depth, double *out);
PhysZStatus physz_v1_shot_destroy(PhysZHandle id);
/* Suspended bag. Mass 15..100 kg, spring (0,10000] /s^2, damping (0,200] /s.
   Strike impulse (0,60] N s, height 0.92..1.48 m below pivot, offset +/-0.09 m.
   Advance 0..240 ticks at 240 Hz, zero reads state. Output swing and twist (rad),
   dent, peak dent, center x/y, strike height and offset (m). Displacement returns
   local x offset in m for a local point in m. Errors leave state and outputs intact.
   Destroy on the creating thread. */
PhysZStatus physz_v1_bag_create(double mass, double spring, double damping, PhysZHandle *out);
PhysZStatus physz_v1_bag_strike(PhysZHandle id, double impulse, double height, double offset);
PhysZStatus physz_v1_bag_advance(PhysZHandle id, uint32_t ticks, double out[8]);
PhysZStatus physz_v1_bag_displacement(PhysZHandle id, double x, double y, double z, double *out);
PhysZStatus physz_v1_bag_destroy(PhysZHandle id);
/* Fabric world. Metres, kilograms, seconds, Y up. All indices zero-based.
   Fabric 0 cotton, 1 silk, 2 denim, 3 leather. Illustrative, not measured.
   Fabric row: kg/m2, stretch, shear, bend, damping /s, friction, water kg/kg.
   Pattern: fabric[7], gravity, thickness, substeps 1..16, flags, then counts of
   vertices (3..4225), triangles (1..8192), pins and seams, vertex XYZ, triangle
   triples, pins, seam pairs. Length counts doubles. */
enum {
    PHYSZ_CLOTH_PROJECT_SURFACE = 1, PHYSZ_CLOTH_MEASURE_SELF = 2,
    PHYSZ_CLOTH_SWEEP_PINNED = 4, PHYSZ_CLOTH_SWEEP_ROUNDED = 8
};
PhysZStatus physz_v1_cloth_fabric(uint32_t index, double out[7]);
PhysZStatus physz_v1_cloth_create(const double *pattern, uint32_t length, PhysZHandle *out);
/* Pose for the next step: wind flag, wind XYZ m/s, sphere flag, center XYZ,
   radius, rain kg, heat J, then XYZ per pin in pattern order. Later calls
   replace the pose and add rain and heat. Step takes (0,1/30] s. A rejected
   call keeps the committed state. */
PhysZStatus physz_v1_cloth_stage(PhysZHandle id, const double *pose, uint32_t length);
/* Body for the next step and those after it. Up to 64 tapered capsules, each
   XYZ and radius of one end, then of the other. Count zero removes the body.
   Keep the order between ticks. Sphere depth in the summary includes limbs. */
PhysZStatus physz_v1_cloth_limbs(PhysZHandle id, const double *rows, uint32_t count);
PhysZStatus physz_v1_cloth_step(PhysZHandle id, double seconds);
/* XYZ per vertex. Summary: dry kg, retained, absorbed, evaporated, runoff kg,
   water C, unused J, max strain, then metres for pin error, seam gap, self,
   self surface, sphere and sphere surface depth, then seconds of continuous
   overlap for self surface, sphere surface, sphere, self and any. */
PhysZStatus physz_v1_cloth_read(PhysZHandle id, double *positions, uint32_t capacity, double summary[19]);
/* Consistently oriented faces. Counterclockwise seen from the front. */
PhysZStatus physz_v1_cloth_triangles(PhysZHandle id, uint32_t *out, uint32_t capacity);
PhysZStatus physz_v1_cloth_destroy(PhysZHandle id);
/* 1 sphere (radius,0,0), 2 box (full lengths). Source 0 none (value=0),
   1 kg, 2 kg/m^3. spin 0/1. Output m^3, kg, Ixx/Iyy/Izz in kg m^2.
   Unrequested outputs are zero. Invalid inputs return PHYSZ_PRESET without writing. */
PhysZStatus physz_v1_mass(uint32_t shape, double x, double y, double z,
    uint32_t source, double value, uint32_t spin, double out[5]);
/* Instantaneous net W. Dry or invalid inputs leave out unchanged (PHYSZ_PRESET). */
PhysZStatus physz_v1_water_net_watts(double kg, double celsius, double watts,
    double air_c, double *out);
/* Unit 0 K or 1 Celsius. Source 0 J/K (mass argument zero) or 1 J/(kg K)
   with mass in kg. Returns K and J/K. PHYSZ_PRESET leaves output unchanged. */
PhysZStatus physz_v1_thermal_properties(uint32_t unit, double t, uint32_t source,
    double value, double mass, double out[2]);
/* One isolated tick. K, K, J/K, J/K, W/K, Hz. Returns both temperatures
   in K. PHYSZ_STEP leaves output unchanged. */
PhysZStatus physz_v1_thermal_pair(double a, double b, double ca, double cb,
    double g, uint32_t hz, double out[2]);
/* Roles 1 static, 2 kinematic, 3 dynamic, 4 thermal, 5 evidence.
   Capabilities: translation 1, rotation 2, pose 4, thermal 8, evidence 16.
   Output bits: flight 1, thermal pairs 2. PHYSZ_PRESET leaves out untouched. */
PhysZStatus physz_v1_entity_providers(uint32_t role, uint32_t capabilities, uint32_t *out);
/* World v2 profile ID, 1..64 UTF-8 bytes without terminator. Returns signed
   Y acceleration in m/s^2. Unknown revisions leave out unchanged. */
PhysZStatus physz_v1_profile_gravity(const uint8_t *profile, uint32_t length, double *out);
/* In place, one tick at constant signed Y acceleration (m/s^2).
   State is XYZ m, XYZ m/s, unit XYZW quaternion, world XYZ rad/s.
   PHYSZ_STEP leaves all thirteen values unchanged. */
PhysZStatus physz_v1_flight_step(double state[13], double acceleration, uint32_t hz);
/* Hz and catch-up limit 1..3600, input fraction [0,1), seconds [0,1].
   Returns tick count, next fraction and skipped seconds. */
PhysZStatus physz_v1_dispatch(uint32_t hz, uint32_t limit, double fraction,
    double seconds, double out[3]);
/* 1..256 providers. Each row starts with phase 0..4 (loads, integration,
   contact, deformation, observation), then count flags (1 requires column).
   Output capacity in uint32_t elements. Returns zero-based execution order. */
PhysZStatus physz_v1_schedule(uint32_t count, const uint8_t *graph,
    uint32_t length, uint32_t *out, uint32_t capacity);
/* Diagnostic query. OK writes [kind, path length, registration indices...].
   PHASE lists consumer then dependency. CYCLE repeats its first index at
   the end. Map indices to the original provider IDs before phase sorting.
   Capacity in uint32_t words, count + 3 always suffices. Malformed input
   returns PRESET. On any non-OK return the output remains unchanged. */
enum { PHYSZ_SCHEDULE_VALID = 0, PHYSZ_SCHEDULE_PHASE = 1, PHYSZ_SCHEDULE_CYCLE = 2 };
PhysZStatus physz_v1_schedule_diagnose(uint32_t count, const uint8_t *graph,
    uint32_t length, uint32_t *out, uint32_t capacity);
/* Registry v1, lengths in uint32_t words. Each row is [op, positive ID,
   generation or from ID, thermal flag or to ID]. Initial body 0, link 1,
   insert 2, replace 3, remove 4, connect 5, disconnect 6. Unused words zero.
   Results are serial then (zero-based source row, generation) pairs in
   stable order. Links use generation zero. On SHORT_BUFFER only written
   changes. Never reuse a serial from a failed or superseded snapshot. */
PhysZStatus physz_v1_registry_edit(uint32_t serial, const uint32_t *words,
    uint32_t length, uint32_t *out, uint32_t capacity, uint32_t *written);
/* Nonempty rows of 13 flight values then signed Y acceleration. Length counts
   doubles. A rejected row leaves every row unchanged. */
PhysZStatus physz_v1_flight_batch(double *data, uint32_t length, uint32_t hz);
/* In-place contact step. Rows of ten doubles: generation, owner, xyz (m),
   radius (m), mass (kg), velocity xyz (m/s). Length in doubles. No writes on error. */
PhysZStatus physz_v1_contact_step(double *data, uint32_t length, uint32_t hz, uint32_t limit);
/* Common signed Y acceleration in m/s^2. */
PhysZStatus physz_v1_contact_step_accelerated(double *data, uint32_t length, uint32_t hz, uint32_t limit, double acceleration_y);
/* Snapshot XYZR in metres. Length in doubles, limit in pairs, capacity
   and written in uint32 indices. Lexicographic i,j pairs with i<j.
   SHORT_BUFFER writes only the required count. STEP rejects invalid geometry
   or pair budget overflow without publishing any result. */
PhysZStatus physz_v1_sphere_pairs(const double *data, uint32_t length, uint32_t limit,
    uint32_t *out, uint32_t capacity, uint32_t *written);
/* One free-flight tick. XYZR, velocity XYZ and vertical acceleration, SI.
   Same buffer contract as sphere_pairs. Candidates may be false positives. */
PhysZStatus physz_v1_sphere_motion_pairs(const double *data, uint32_t length, uint32_t hz,
    uint32_t limit, uint32_t *out, uint32_t capacity, uint32_t *written);
/* Region count, binary seeds, then zero-based undirected region pairs.
   Output one binary flag per region in index order. Failure preserves output. */
PhysZStatus physz_v1_wake_regions(const uint32_t *data, uint32_t length,
    uint32_t *out, uint32_t capacity);
/* Region count, body count, binary seeds, (generation, source, generation,
   destination) rows, sorted unique body pairs i<j. Output region flags then
   one destination owner per pair. Length and capacity count uint32 words. */
PhysZStatus physz_v1_route_regions(const uint32_t *data, uint32_t length,
    uint32_t *out, uint32_t capacity);
/* Relative start XYZ, end XYZ, constant effective radius in metres.
   Output is the entry-plane correction XYZ. Resolve initial overlap separately. */
PhysZStatus physz_v1_sweep_sphere(const double input[7], double out[3]);
/* Relative start XYZ, end XYZ, start and end radii in metres. */
PhysZStatus physz_v1_sweep_radius(const double input[8], double out[3]);
/* Source ID, revision, latitude/longitude deg, start/end Unix seconds,
   sun ENU[3], direct normal and diffuse horizontal W/m2, normal ENU[3],
   area m2, albedo, outgoing W/m2, grid width, spacing m, column, row,
   sky sectors. Heights in metres, count doubles. automatic=1 uses USNO
   midpoint direction, 0 uses supplied ENU. Output J per tick: direct,
   diffuse, incident, reflected, outgoing and stored change. */
PhysZStatus physz_v1_solar_tick(const double input[22], const double *heights,
    uint32_t count, uint32_t hz, uint32_t automatic, double out[6]);
/* Infinite slope: rise, run, vertical depth (m), bulk density (kg/m3),
   friction angle (deg), cohesion, root cohesion, surcharge (Pa), gravity
   (m/s2), pore pressure (Pa). Output: effective normal, driving shear,
   resistance (Pa), then dimensionless factor. PHYSZ_STEP preserves out. */
PhysZStatus physz_v1_slope_balance(const double input[10], double out[4]);
/* Relative displacement XYZ, normal correction XYZ (m), friction coefficient. */
PhysZStatus physz_v1_friction(const double input[7], double out[3]);
/* N, XYZ metres, inverse kg, then (i,j,rest metres,stiffness). Output 3N doubles. */
PhysZStatus physz_v1_cloth_project(const double *input, uint32_t length, double *out, uint32_t capacity);
/* N, old/new radius, final center XYZ, N inverse masses, previous relative
   XYZ, current world XYZ, triangle triples. Output 3N world coordinates. */
PhysZStatus physz_v1_cloth_face_batch(const double *input, uint32_t length, double *out, uint32_t capacity);
PhysZStatus physz_v1_cloth_endpoint_batch(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Alternating W/m² and seconds. One cumulative J/m² per pair. Length and capacity count doubles. */
PhysZStatus physz_v1_cloth_exposure(const double *input, uint32_t length, double *out, uint32_t capacity);
/* [N, dt seconds, gravity m/s^2, dry/wet ratio, wind flag, wind xyz m/s],
   N inverse dry masses (zero pins), 3N positions, 3N velocities, triangle triples.
   Output: 3N predicted positions in metres before constraints. */
PhysZStatus physz_v1_cloth_predict(const double *input, uint32_t length, double *out, uint32_t capacity);
/* As cloth_project, with N (pinned index or -1, reach metres) pairs after masses. */
PhysZStatus physz_v1_cloth_reach(const double *input, uint32_t length, double *out, uint32_t capacity);
/* N, substep seconds, damping per second, old XYZ, constrained XYZ. Output 3N m/s. */
PhysZStatus physz_v1_cloth_velocity(const double *input, uint32_t length, double *out, uint32_t capacity);
/* kg/m2, vertex count N, XYZ metres, face IDs. Total kg, N masses, sorted face triples. */
PhysZStatus physz_v1_cloth_mass(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Vertex count then oriented triples. Output has length - 1 words. */
PhysZStatus physz_v1_cloth_faces(const uint32_t *data, uint32_t length, uint32_t *out, uint32_t capacity);
/* Radii, inverse masses ABC, relative ABC at start and end. Output XYZ per vertex. */
PhysZStatus physz_v1_face_sweep(const double input[23], double out[9]);
/* Radius then sphere-relative XYZ triangle triples. Output is maximum depth in metres. */
PhysZStatus physz_v1_surface_depth(const double *input, uint32_t length, double *out);
/* Same datum, metres. Returns 1 above, 0 at/below, -1 unknown or invalid. */
int32_t physz_v1_observed_elevation(double surface, double level, double tolerance);
/* Adjacent endpoint codes. Returns 1 enter, -1 exit, 0 otherwise. */
int32_t physz_v1_observed_transition(int32_t before, int32_t after);
/* Area (m2), initial volume (m3), rain (mm), upstream, runoff, infiltration,
   evaporation (m3). Output final volume and signed change (m3), unchanged on failure. */
PhysZStatus physz_v1_storage_balance(const double input[7], double out[2]);
/* SI: columns, pitch, dt, Manning n, lake stage, rain depth, soil depth, porosity,
   intake, drain, evaporation rates, then (bed, film m³, pore m³) triples.
   Returns lake receipt, recharge, evaporation, saturation and updated triples. */
PhysZStatus physz_v1_runoff(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Prefix runoff with critical Pa, erodibility s/m, bulk density and concentration
   limit kg/m³. Append bed and suspended kg to each input cell. Output runoff
   plus exported, detached, deposited kg and N (bed, suspended) kg pairs. */
PhysZStatus physz_v1_erosion(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Bed (m) and observed final volume (m3), NaN when unknown, then the seven
   storage_balance inputs. Output final volume, change, surface elevation, residual. */
PhysZStatus physz_v1_basin(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Melting point only: water, snow, ice (kg), heat (J), fusion heat (J/kg).
   Output the three masses and unused heat. */
PhysZStatus physz_v1_melt(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Bare patch, one tick: area, depth, porosity, intake, drain, evaporation rates,
   film, pore, recharge, evaporated, infiltrated m3, rain mm, seconds. Output film,
   pore, saturation and the three totals. Zero seconds reads the state. */
PhysZStatus physz_v1_patch(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Slope into a lake, one tick: lake bed, area, volume, rain mm, recharge and
   evaporated m3, exported, detached and deposited kg, sediment flag, critical Pa,
   erodibility, bulk density, capacity, then columns, pitch, seconds, Manning n,
   depth, porosity, intake, drain, evaporation. Then all (bed, film, pore) triples and,
   with sediment, all (bed, suspended) kg pairs. Output lake volume, surface,
   saturation, film, outlet, the five totals, direct rain m3, then the same cells. */
PhysZStatus physz_v1_hillside(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Weather of one tick. Rain rate mm/h, wind speed m/s, heading x and z of any
   length, gust speed m/s, gust duration s, gust time left s, 1 to start a gust,
   drop diameter mm (1..3), seconds. Output wind speed m/s, wind x and z m/s, rain
   depth mm, rain kg/m2, gust time left, drop fall speed m/s. Give the same wind
   vector to waves, cloth, smoke and falling rain, the depth to the landscape and
   kg/m2, fall speed and wind to physz_v1_drench for a cloth. */
PhysZStatus physz_v1_forcing(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Rain over a slope and its lake, one tick, ready to draw. Tick, seed, receiver,
   sample budget (0..4096), lake corner x and z, width, length (m), lake volume at
   rest m3, liquid density, drop class count, then (diameter mm, relative count)
   per class. A hillside row follows. Zero width and length places no lake.
   Output the hillside result, outlet m3/s, lake rise m, then impact speed, drop
   count, momentum and energy of the rain on the lake, then the arrivals rows. */
PhysZStatus physz_v1_landscape(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Seed, pair count (1..32), heading x and z of any length. Output still modes for
   physz_v1_wind_waves on a 6 m tile, ten values per pair. */
PhysZStatus physz_v1_breeze(const double *input, uint32_t length, double *out, uint32_t capacity);
/* As physz_v1_waves with wind along x and along z: seconds, depth m, wind x and z
   m/s, relaxation s, tile side m, samples per axis, then the modes. */
PhysZStatus physz_v1_wind_waves(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Mean gas over an open fire. Heat into the pot W, share of released heat that
   reaches it (0..1], radiated share [0..1), fuel bed radius m, air C, wind x and z
   m/s, smoke kg per J into the pot, smoke extinction m2/kg, then heights over the
   bed m. Output released W, radiated W, top of the continuous flame and of the
   visible flame m, puffs per second, then seven values per height: time since
   release s, drift x and z m, speed m/s, gas C, radius m, extinction 1/m. */
PhysZStatus physz_v1_flame(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Visible steam over a spout. Water in the pot before and after kg, seconds,
   air C, relative humidity (0..1), wind x and z m/s, droplet radius m, then
   heights over the spout m. Output steam kg/s, then the seven values of physz_v1_flame per height,
   with the extinction of the water that condenses. */
PhysZStatus physz_v1_steam(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Rain on a wood fire. Heat the dry fire puts into a pot W, the share of its
   release that this is (0..1], radius of the bed m, rain in this step kg/m2,
   wetness and glow from the last step (0..1), seconds. Output released W, heat
   into the pot W, pot heat the embers alone stand for W, wetness, glow, water
   boiled off kg and the part of it that condenses into view kg. At wetness 1
   the flames are out. To light the fire again pass wetness 0 and glow 1. */
PhysZStatus physz_v1_hearth(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Fire that spreads between up to 64 separate pieces of fuel, with water on it.
   Seconds (0..1], air C, wind x and z m/s, radiated share [0..1), share of the
   water that acts [0..1], water that lands kg, where it lands XYZ m, radius of its
   footprint m, cell count. Per cell: XYZ m, area m2, peak release W, growth W/s2,
   heat left J, seconds in which the last heat burns off, least flux that ignites
   it W/m2 and ignition slope (physz_v1_material "southern-pine@1"), then its state:
   heated (0..1, 1 burns), release without water W, wetness (0..1). Then XYZ m of
   points where only the flux is wanted. Output per cell: heat left J, heated,
   release without water W, wetness (the next state), release W, flux from the
   others W/m2, water boiled off kg, flame height m, lean of its tip x and z m.
   Then the flux at each point W/m2. Pass heated 1 to light a cell. */
PhysZStatus physz_v1_blaze(const double *input, uint32_t length, double *out, uint32_t capacity);
/* A fire hose with a smooth bore, to the first thing in its way. Pump pressure Pa,
   hose length and bore m, nozzle bore m, nozzle XYZ m, target XYZ m, wind x and z
   m/s, ground height m, point count (2..256), then water in the tank and its size
   kg, refill kg/s, valve (0..1) and seconds, then how far the nozzle may be raised
   above the line to the target rad (0..pi/2). Ten numbers per triangle may follow:
   three corners XYZ m, and 1 where the water flies on into a room, else 0.
   Output flow kg/s, pressure at the nozzle Pa, speed m/s, push on the nozzle N, 1
   if the arc passes the target when nothing stops it, elevation and heading of the
   nozzle rad (heading from -z towards +x), seconds in the air, water thrown in this
   step and left in the tank kg, triangle hit or -1 for the ground, normal XYZ
   towards the water, speed there m/s, share splattered, radius the rest covers m,
   water of this step that stays there and that splatters kg, then XYZ m per point at equal time steps. */
PhysZStatus physz_v1_jet(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Water on a sheet of cells for one step: a wall, a roof or level ground. Columns
   and rows (1..256), cell width m, seconds, water taken up kg/m2 and its time s,
   depth that stays on level ground m, splash count (0..256). Then per row its length
   m and sine of the slope, per splash its column, row, radius m and
   water kg, then film m and share taken up (0..1) per cell, top row first.
   Output the last two per cell, kg that leaves each column at the bottom and kg
   that runs off elsewhere. */
PhysZStatus physz_v1_rinse(const double *input, uint32_t length, double *out, uint32_t capacity);
/* One raindrop on a thin film at 20 C. Diameter mm (1..3), film depth m (up to one
   diameter), gravity, wind x and z m/s, duration s, time count (2..256). Output fall
   speed, drift along x and z per metre of fall, splash number, its threshold, then
   per time: ring radius m, distance and height m of the thrown beads (-1 if none).
   Bead launch is an estimate. */
PhysZStatus physz_v1_patter(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Rain mm/h, then distances m. Output extinction 1/m, then the share of the view
   lost at each distance. */
PhysZStatus physz_v1_haze(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Rows of film depth m, water held, what holds it, how much that holds per unit.
   Output per row: how wet the surface looks and the share under standing water. */
PhysZStatus physz_v1_gloss(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Temperature that gives red the value 1, then temperatures K (200..3000). Output
   red, green and blue thermal radiance for each. */
PhysZStatus physz_v1_incandescence(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Round vessel radius m, water kg, temperature C (0..100). Output depth m and
   density kg/m3. */
PhysZStatus physz_v1_pour(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Rain that a sheet catches in one tick. Rain kg/m2, fall speed m/s, wind x and z
   m/s, vertex count, XYZ m per vertex, then vertex triples. Output kg caught, for
   the pose of a cloth, and the level area m2 that it shades from the rain. */
PhysZStatus physz_v1_drench(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Wrinkles below the mesh of a cloth. Vertex count, then rest XYZ m, texture u and
   v and current XYZ m per vertex, then vertex triples. Output per vertex: their
   steepest slope (0..1) times cosine and sine of twice the angle across the
   crests, from u to v. The caller chooses the wavelength. */
PhysZStatus physz_v1_wrinkles(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Cell pitch, soil depth (m), porosity, then (bed, film m3, pore m3) triples.
   Output mean film depth (m) and saturation, then film depth, saturation and
   water surface elevation (m) per cell. */
PhysZStatus physz_v1_wetness(const double *input, uint32_t length, double *out, uint32_t capacity);
/* One raindrop in deep calm water at 20 C. Diameter mm (1..3), gravity,
   duration s, extent m, then time and radius counts (2..256). Output impact speed, Froude, Weber, widest cavity m and its
   time, highest rebound m and its time, spray speed outward and upward m/s. Then
   per time: spray distance and height, elevation m per radius. Total 9 plus
   times x (radii + 2). Rebound, swell shape and spray are estimates. */
PhysZStatus physz_v1_splash(const double *input, uint32_t length, double *out, uint32_t capacity);
/* One sphere-like stone released above calm water at 20 C. Radius m (0.01..0.5),
   density (1200..9000), clearance m, water depth m, gravity, duration from
   release s, extent m, then time (2..1024) and radius counts (2..256). Output
   contact speed and time, Froude, pinch depth and time, time on the bed (-1 if
   none), surface energy J, widest cavity m and its time, highest rebound m and
   its time, spray speed outward and upward m/s. Then per time: centre height m,
   upward speed m/s, spray distance and height, elevation m per radius. Total 13
   plus times x (radii + 4). Rebound, swell shape and spray are estimates. */
PhysZStatus physz_v1_plunge(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Period start and end s, then (kind, value, start, end) rows for one place.
   Rainfall kinds: 0 mm/h, 1 total mm. Output depth mm, NaN with gaps, then used rows. */
PhysZStatus physz_v1_rainfall(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Same layout. Kinds: 0 wind m/s, 1 origin deg, 2 temperature C, 3 humidity %,
   4 visibility m. Output value or NaN, conflict, gap count, gaps, then
   (row, start, end) for each used row. */
PhysZStatus physz_v1_resolve_weather(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Two probabilities then temperatures C. Output both linear-rank quantiles. */
PhysZStatus physz_v1_quantiles(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Closed interval. Returns 1 inside, 0 outside, -1 invalid. */
int32_t physz_v1_within(double value, double low, double high);
/* Tolerance m, then (0 water or 1 bank, low, high) rows. Output verdict: 0 above,
   1 at or below, 2 conflict, 3 missing, 4 uncertain, then a mask of quantities. */
PhysZStatus physz_v1_overtopping(const double *input, uint32_t length, uint32_t out[2]);
/* Model 0 excitation, 1 propagation, 2 hearing. Masks of conditions seen true and
   false: moving air, loose leaves, agitation, air path, active source, audible.
   Output verdict: 0 met, 1 excluded, 2 conflict, 3 missing, then a condition mask. */
PhysZStatus physz_v1_sound(uint32_t model, uint32_t yes, uint32_t no, uint32_t out[2]);
/* Exact revision without its terminator: loose@1, packed@1 (restitution, friction,
   rolling, stopping m/s2), leather@1 (spring, damping), shot-put@1 (kg, radius,
   release height), campfire@1 (share of heat into a pot, radiated share, smoke
   kg/J, its extinction m2/kg). Illustrative values, not measured materials. */
PhysZStatus physz_v1_material(const uint8_t *profile, uint32_t length, double *out, uint32_t capacity);
/* A law or a set of numbers for a picture, by name without its terminator. Input and
   output of each are described at its owner in packages/core/src (laws.rs lists them).
   input may not be null, also for a law that takes no input. */
PhysZStatus physz_v1_law(const uint8_t *name, uint32_t letters, const double *input, uint32_t length, double *out, uint32_t capacity);
PhysZStatus physz_v1_waves(const double *input, uint32_t length, double *out, uint32_t capacity);
PhysZStatus physz_v1_pressure(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Same input. Per mode: h, v, initial and final J/m², work and signed remainder J/m². */
PhysZStatus physz_v1_pressure_budget(const double *input, uint32_t length, double *out, uint32_t capacity);
/* dt, nu, then kx,kz,sd Pa,a,b,cos h/v,sin h/v. Two budget rows per band. */
PhysZStatus physz_v1_spectral_pressure(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Prefix width, length (m), carry (uJ). Integer harmonics replace kx,kz. Append net uJ and carry. */
PhysZStatus physz_v1_periodic_pressure(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Age s, viscosity m²/s, impulse N s, width m, dr m, count, dk rad/m, bands, angles. Output height m and slope per radius. */
PhysZStatus physz_v1_ripple(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Liquid kg/m3, direct m3, then increasing (diameter mm, relative arrival count)
   pairs. Same output as still_rain with mass-weighted mean speed. */
PhysZStatus physz_v1_rain_spectrum(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Reference still air. Input diameter (1–3 mm), liquid kg/m3, direct m3.
   Four doubles: speed m/s, equivalent count, downward kg m/s, incoming J. */
PhysZStatus physz_v1_still_rain(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Seed, receiver, tick, seconds, x,z,width,depth,y (m), rain m3, budget <=4096.
   Returns unsampled m3, count, then [receiver,tick,index,seconds,x,y,z,m3].
   Capacity in doubles. Allocate 2 + 8*budget. No mutation on failure. */
PhysZStatus physz_v1_arrivals(const double *input, uint32_t length, double *out, uint32_t capacity);
/* seed,tick,substep,dt,mean,N then N ordered [stream,tau,kx,kz,sd,a,b] and x,z pairs.
   Returns N coefficient pairs then one total per point. Capacity in doubles. */
PhysZStatus physz_v1_field_spectrum(const double *input, uint32_t length, double *out, uint32_t capacity);
/* seed, stream, tick, substep, dt, tau, kx, kz, mean, sd, prior a,b then x,z pairs. Output a,b and samples. */
PhysZStatus physz_v1_field(const double *input, uint32_t length, double *out, uint32_t capacity);
/* kx, kz, mean, sd, a, b then x,z pairs. Output one value per point. */
PhysZStatus physz_v1_field_sample(const double *input, uint32_t length, double *out, uint32_t capacity);
/* Area m², depth m, porosity, film/pore/rain m³, intake/drain m/s, evaporation demand m³, seconds.
   Returns film, pore, infiltration, recharge, evaporation in m³ and pore saturation. */
PhysZStatus physz_v1_soil_step(const double input[10], double out[6]);
/* kg/kg, dry kg, retained kg, C, rain kg, J -> retained, absorbed, evaporated, runoff kg, C, unused J */
PhysZStatus physz_v1_cloth_moisture(const double input[6], double out[6]);
/* Guided bed v1, SI doubles. Input dx,width,rim,rho,g,hz then repeated
   (water depth, discharge per width, count, count * [XYZR,mass,vertical speed]).
   Output left/right wall, water and bed impulses then each input cell with
   level replacing count and updated bodies. Requires length-2 doubles. */
PhysZStatus physz_v1_guided_bed(const double *input, uint32_t length,
                              double *out, uint32_t capacity);

/* Static open tank, SI. Input width, depth, rim height, water volume,
   density, gravity magnitude, then N XYZR rows. Origin at lower corner, Y up.
   Output level, displaced, retained, spilled, retained mass, vertical reaction
   on water, then (displaced volume, upward force) per sphere.
   Length and capacity count doubles. Failure preserves output. */
PhysZStatus physz_v1_hydrostatic(const double *input, uint32_t length,
    double *out, uint32_t capacity);
/* Undirected connectivity only. Thresholds and impulses are in N s.
   Link indices start at zero. Hit returns 1 on the first break only.
   Query accepts up to 65536 anchor IDs, NULL only for an empty set.
   Invalid requests leave graph and outputs unchanged. */
PhysZStatus physz_v1_support_create(PhysZHandle *out);
PhysZStatus physz_v1_support_connect(PhysZHandle id, uint32_t a, uint32_t b, double threshold, uint64_t *link);
PhysZStatus physz_v1_support_hit(PhysZHandle id, uint64_t link, double x, double y, double z, uint32_t *broken);
PhysZStatus physz_v1_support_query(PhysZHandle id, uint32_t body, const uint32_t *anchors, uint32_t count, uint32_t *supported);
PhysZStatus physz_v1_support_destroy(PhysZHandle id);
/* Timeline handles own scheduling. Hosts store command payloads in successful
   submission order (maximum 65536). due returns zero-based indices for the
   next tick without consuming them. Only commit after successful execution.
   SHORT_BUFFER reports the required number of indices in written. */
PhysZStatus physz_v1_timeline_create(PhysZHandle *out);
PhysZStatus physz_v1_timeline_enqueue(PhysZHandle id, uint64_t tick);
PhysZStatus physz_v1_timeline_due(PhysZHandle id, uint32_t *out, uint32_t capacity, uint32_t *written);
PhysZStatus physz_v1_timeline_commit(PhysZHandle id, uint64_t tick, uint32_t count);
PhysZStatus physz_v1_timeline_destroy(PhysZHandle id);
/* One application tick. create takes the physz_v1_schedule graph. The host
   keeps payloads and staged outputs, and publishes them only after commit
   returns OK. begin writes due command indices as in timeline_due, and
   SHORT_BUFFER does not start the tick. Call complete with each provider's
   registration index in schedule order. emit counts one event for the
   provider being run, up to 65536 per tick. Calls out of order return STEP
   and change nothing. After a failure, abort with retry 1 keeps the same tick
   due. Use it only if no provider changed private state. Retry 0 stops the
   pipeline for good. status writes committed tick, commands and events, then
   0 idle, 1 running or 2 stopped. */
PhysZStatus physz_v1_pipeline_create(uint32_t count, const uint8_t *graph, uint32_t length, PhysZHandle *out);
PhysZStatus physz_v1_pipeline_enqueue(PhysZHandle id, uint64_t tick);
PhysZStatus physz_v1_pipeline_begin(PhysZHandle id, uint32_t *out, uint32_t capacity, uint32_t *written);
PhysZStatus physz_v1_pipeline_emit(PhysZHandle id);
PhysZStatus physz_v1_pipeline_complete(PhysZHandle id, uint32_t provider);
PhysZStatus physz_v1_pipeline_commit(PhysZHandle id);
PhysZStatus physz_v1_pipeline_abort(PhysZHandle id, uint32_t retry);
PhysZStatus physz_v1_pipeline_status(PhysZHandle id, uint64_t out[4]);
PhysZStatus physz_v1_pipeline_destroy(PhysZHandle id);
/* Synchronous fixed replay, up to 1,000,000 ticks. Host initializes a fresh
   matching world. Callback returns 1 for a matching committed frame, 0 on
   divergence or -1 on failure. It must not unwind across the ABI. OK writes
   the first divergent tick or zero for agreement. Failure preserves first. */
typedef int32_t (*PhysZReplayFrame)(void *host, uint32_t tick);
PhysZStatus physz_v1_replay_frames(uint32_t ticks, void *host, PhysZReplayFrame frame, uint32_t *first);
/* Persistent flight rows in flight_batch layout. Counts in doubles.
   NULL,0 reuses committed state. A non-null pointer with zero length clears
   all rows. Each stage supersedes pending work. Commit once after success. */
PhysZStatus physz_v1_motion_create(PhysZHandle *out);
PhysZStatus physz_v1_motion_stage(PhysZHandle id, const double *rows, uint32_t length,
    uint32_t hz, double *out, uint32_t capacity);
/* Same staging contract with per-tick frictionless horizontal supports.
   beds contains count doubles in triples (zero-based row index, signed
   integer elevation mm, radius m), strictly increasing by row. NULL,0
   disables support. Failure discards pending motion and thermal stages. */
PhysZStatus physz_v1_motion_stage_beds(PhysZHandle id, const double *rows, uint32_t length,
    uint32_t hz, const double *beds, uint32_t count, double *out, uint32_t capacity);
/* Stage isolated pairs after motion, before the same commit. Rows contain
   K, K, J/K, J/K, W/K. NULL,0 reuses committed pairs and non-null,0 clears.
   Required each tick while pairs exist. Failure invalidates both stages. */
PhysZStatus physz_v1_motion_pairs(PhysZHandle id, const double *rows, uint32_t length,
    double *out, uint32_t capacity);
PhysZStatus physz_v1_motion_commit(PhysZHandle id);
PhysZStatus physz_v1_motion_destroy(PhysZHandle id);
/* One binary flag per flight row (1 moves), then two zero-based flight
   indices per isolated thermal pair. Both partitions must be nonempty.
   Both endpoints must stay together. Returns a new local handle, leaving
   unselected rows on the original handle. Both retain the commit count. */
PhysZStatus physz_v1_motion_split(PhysZHandle id, uint64_t tick,
    const uint32_t *words, uint32_t length, PhysZHandle *out);
/* Move a motion buffer and its thermal pairs between threads in one process.
   Tick starts at zero and counts successful commits. Park consumes the live
   handle only at a committed boundary. Resume consumes a token once and
   returns a new handle local to the receiving thread. A rejected call leaves
   the input handle or token and output unchanged. Cancel frees a parked buffer.
   Tokens are process-wide. Call resume or cancel before unloading the library. */
PhysZStatus physz_v1_motion_park(PhysZHandle id, uint64_t tick, uint64_t *token);
PhysZStatus physz_v1_motion_resume(uint64_t token, uint64_t tick, PhysZHandle *out);
PhysZStatus physz_v1_motion_cancel(uint64_t token);
/* JSON is UTF-8. Length excludes any trailing NUL. */
PhysZStatus physz_v1_create(const uint8_t *json, uint32_t length, PhysZHandle *out);
PhysZStatus physz_v1_step(PhysZHandle world);
/* Capacity counts doubles. Query with NULL, 0. On SHORT_BUFFER only
   required is written. Success returns kelvin values in preset order. */
PhysZStatus physz_v1_read(PhysZHandle world, double *values, uint32_t capacity,
                          uint32_t *required, uint64_t *tick);
PhysZStatus physz_v1_destroy(PhysZHandle world);
/* A forest from a description, see governances/docs/UNIVERSE.md. The JSON is
   UTF-8 and one tick is a tenth of a second. Names end with a NUL. A refused act
   or load changes nothing. After STEP the forest is spent until a load, and save
   answers STEP too.
   field and save count floats and bytes, and answer NULL, 0 with SHORT_BUFFER
   and the length. A state only fits the description it was saved from. */
PhysZStatus physz_v1_forest_open(const uint8_t *json, uint32_t length, PhysZHandle *out);
PhysZStatus physz_v1_forest_pass(PhysZHandle forest, uint32_t ticks);
PhysZStatus physz_v1_forest_act(PhysZHandle forest, const char *name,
    const double *values, uint32_t count);
PhysZStatus physz_v1_forest_read(PhysZHandle forest, const char *name, double *value);
PhysZStatus physz_v1_forest_field(PhysZHandle forest, const char *name, float *values,
    uint32_t capacity, uint32_t *required);
PhysZStatus physz_v1_forest_save(PhysZHandle forest, uint8_t *state, uint32_t capacity,
    uint32_t *required);
PhysZStatus physz_v1_forest_load(PhysZHandle forest, const uint8_t *state, uint32_t length);
PhysZStatus physz_v1_forest_destroy(PhysZHandle forest);
#ifdef __cplusplus
}
#endif
#endif
