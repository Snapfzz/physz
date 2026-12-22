# PhysZ benchmarks and evaluations

Run `bun run benchmark` to evaluate correctness first and then measure performance from the workspace root. Both scripts use Node.js. A failed evaluation or incorrect benchmark result blocks acceptance.

## Reading the reference sample

The [initial sample](results/js-reference-v1.json) measures heat transfer between independent pairs in a Float64Array. It excludes world allocation, rendering, WebAssembly and data transfer across runtime boundaries.

Each workload uses 10 warm-up batches and 100 measured batches. A batch advances 300 ticks at a simulated 60 Hz. Resets happen outside the timed interval. The reported p50 and p95 describe **batch averages per tick**. Individual ticks can take longer.

Review local `latest.json` before copying it to `results/` under a new name. Preserve earlier versions. Compare matching hardware, runtime, build profile and workload. Never overwrite a baseline to resolve a failure.

## Acceptance criteria by milestone

- **Reference.** The [thermal evaluations](#thermal-reference-evaluations) cover temperature tolerance, energy drift, temperature ordering, disconnection at tick 120, unequal capacities and invalid inputs.
- **0.** Run the same fixtures on native Rust and WebAssembly. Once the runtime exists, measure individual ticks including commands and state reads. Break down loading, boundary crossings, solver work and rendering. The [budget](budgets.json) targets p95 below 2 ms for 100 pairs on a designated machine. Other environments are informational. This target excludes the current reference harness.
- **1.** Evaluate lifecycle, isolated worlds, same-tick commands, replay and cumulative error. Every new model needs a reference, domain limits, edge cases and a workload before merge.
- **2.** Measure compressed JS and WASM in a clean consumer. Set an absolute byte limit after reviewing the first sample. Block growth above 15% on equivalent builds. Check types, unused modules, repeated initialization and disposal, memory and preset compatibility.
- **3–4.** Replay identical inputs in Basic Science and Orbit at 30, 60 and 120 FPS. Compare screenshots only on matched platforms and browsers. Retain numerical checks for the physics.
- **5.** Automate checks in the designated build environment. Record revision, public machine label, target, versions, settings, sample count and reproducible failures. Require manual review for missing baselines. Keep private traces, personal hostnames and secrets out of artifacts.

## Version history

Schema 2 records the following identifiers in every new report.

- `version` comes from packages/sdk/package.json. Several revisions can share one version until it is published. The backend field identifies the code actually measured.
- `commit` is the full Git revision. A dirty checkout sets `dirty: true`. For source archives pass the full SHA as BENCH_COMMIT. Without Git, working tree status is unknown and a missing revision is recorded as null.
- `protocol.version` identifies the workload. Increment it when changing the model, inputs, sampling or timing boundaries. Compare only matching protocol versions and pair counts.
- `schemaVersion` identifies the report format independently of the workload.

Archive reviewed clean runs under results/<backend>-v<version>-p<protocol>-<short-sha>.json. Preserve the original js-reference-v1.json as a legacy sample. Its filename alone cannot establish a package version or a measured commit.

## Planned scene assessments

Measure cold and warm single-query latency, batch throughput, peak memory and evidence count for a versioned fixture set. Record model revision, branch and cache state. Compare only matching workloads. Report accuracy and abstentions alongside timings. The thermal tick budget does not apply.

For planned environmental workloads, record catchment count, interval count and profile revision. Measure direct assessments separately from HRLWM reference resolution and report water balance residuals alongside throughput.

## Thermal reference evaluations

Run `bun run eval` for the independent Node reference and `bun run test` for Rust. The suites currently mirror cases manually. Cross-runtime trace comparison remains planned.

Two isolated bodies start at 350 K and 250 K. Each has heat capacity 100 J/K unless the second is set to 200 J/K. At 60 Hz for 300 ticks, the analytic temperature gap decays as exp(−G × t × (1/C₁ + 1/C₂)) times the initial gap. G starts at 10 W/K. Disconnection at the start of tick 120 leaves 119 conducting ticks.

Check final temperature within 0.01 K, energy drift at most 1e-5 relative, no inversion, and invalid configuration rejection. Keep benchmark timing separate from correctness.

### Planned scene evaluations

Use the [winter cases](../governances/docs/WORLD-MODELS.md) for development. Independently label a separate held-out set before running the evaluator. Vary season alone, remove the source, change only the listener path and introduce future or conflicting evidence. Report counts and denominators for each verdict, false contradictions, missed contradictions and abstentions. Separate interpretation errors from physics errors. Use synthetic or licensed fixtures only.

### Planned environmental checks

Apply 10 mm of rain over 100 m² with 0.25 m³ leaving and all other fluxes explicitly zero. Expect a storage gain of 0.75 m³. Repeat with 5 mm/h for two hours and with different tick sizes. Remove the outflow observation and expect an unresolved balance. Run the [flooded crossing](../governances/docs/WORLD-MODELS.md) with a mismatched datum and with a dry seasonal baseline. Only the datum mismatch should prevent the level comparison.

## Campfire and water

The [power fixture](fixtures/water-power-v1.txt) lists mass in kg, liquid °C,
delivered W, ambient °C and expected net W. A final −9999 means rejection.
Rust, the WASM SDK and the C ABI read identical rows.

The [model](water-reference.ts) treats water as well mixed at 1 atm. The initial temperature is 20 °C. Input power is 0–5,000 W, ambient temperature 0–40 °C and initial mass 0.25–3 kg. Use constant specific heat 4,184 J/(kg·K), conductance 5 W/K and vaporization energy 2,256,000 J/kg as illustrative assumptions. There is no pot heat capacity, sub-boiling evaporation, combustion or flow.

Below boiling, mass times specific heat times temperature rate equals delivered power minus 5 W/K times the water-to-air temperature difference. At 100 °C positive net heat removes mass. The [evaluations](campfire.test.ts) check the analytical time constant, heat left after crossing boiling, zero mass, invalid values and step partitioning within 1e-9 °C or kg. These numerical tolerances describe agreement with the equations only.

Protocol 1 for js-campfire starts 1 kg at 20 °C in 20 °C air with 2,400 W. Each batch runs 600 one-second steps. Check final mass against the analytical crossing time before accepting samples. Inspect campfire-latest.json for p50 and p95 batch means across 100 runs after 10 warmups. This excludes DOM work and rendering. Keep the isolated pair protocol separate.

## Cross-runtime replay

Run `bun run parity` from the root after adding the Rust wasm32-unknown-unknown target and installing wasm-bindgen-cli 0.2.130 with Cargo and its locked dependencies. Use Chrome on macOS or chromium on Linux, or set CHROME_BIN to the executable. The test builds both Rust targets in release mode and loads the WASM locally in a disposable browser profile. No web server is needed.

The [runner](parity.ts) supplies each value before its tick. Record readings after the tick. Scenario IDs fix initial conditions, units and sample rate. Change IDs when those semantics change.

| Scenario | Initial state | Schedule | Channels |
|---|---|---|---|
| pair-v1 | 350 and 250 K, 100 J/K each | 300 ticks at 60 Hz, 10 W/K through tick 119 and zero thereafter | First and second body in K |
| pair-connected | Same as pair-v1 | Connected for all 300 ticks | Both temperatures in K |
| pair-reconnect | Same as pair-v1 | Disconnect at tick 120, reconnect at tick 180 | Both temperatures in K |
| campfire-v1 | 1 kg, 20 °C water and air | 900 one-second steps, 2,400 W through step 210, off through 270, then 5,000 W | Temperature in °C and mass in kg |
| campfire-v2 | Same as campfire-v1 | Same power schedule with banded heat capacity | Temperature in °C and mass in kg |

Inspect parity-latest.json for the input arrays and 10,800 scalar comparisons. The migration array lists sampled phase transitions and the earliest largest absolute changes in temperature and mass, signed as candidate minus legacy. Each target must reproduce its own profile’s reference events at the same ticks. A dry pot retains its last temperature internally. The UI hides that reading. Compare each native and WASM sample to JavaScript with absolute tolerance 1e-9 in its reported unit plus 1e-12 times the absolute reference. A mismatch reports the first failing row. Missing tools or traces produce incomplete. Both outcomes exit nonzero. This tests numerical agreement. The analytical evaluations check the underlying model separately.

## Cloth and clothing

Run `bun run candidate` then `bun run benchmark:cloth` from a clean checkout. The [cloth-panel-v1 workload](cloth-profile.ts) uses a 1 m square cotton panel with 17×17, 33×33 and 65×65 vertices. Pin both upper corners. Run 30 warmup steps, reset and measure 600 steps at 60 Hz. Set wind along Z to 0, 2, −2 and 0 m/s in consecutive 150-tick blocks. Each sample includes scheduled commands, integration and snapshot access. Report nearest-rank p95, peak pin error and peak strain. Timing excludes rendering. The 16.67 ms frame interval is a comparison point for interactive hosts. It includes all host work when deployed. This TypeScript measurement cannot establish native or browser performance.

- Compare unpinned, drag-free motion with analytical free fall before contact. A stationary panel in zero gravity and still air must remain at rest. Reject degenerate triangles and invalid pins.
- Pin two corners, apply a gust, reverse it and return to still air. Compare replay traces across native Rust and browser WASM. Report maximum pin error in metres, peak strain and the first divergent tick.
- Drape over a sphere and replay a turning cape. Measure contact penetration, seam separation and recovery. Review matching frames separately for folds and visible clipping.
- For wet and heated cases, reconcile incoming water with retained, drained and evaporated mass. Compare energy changes against supplied heat and losses. Test missing ignition data explicitly.

Approve numerical tolerances before accepting each fixture. Report p50 and p95 solver time, rendering time and peak memory separately by resolution, backend and hardware. Preserve earlier protocols when changing workloads.

## Foundation SDK measurements

Run `node benchmarks/foundation.ts` on a clean checkout after `bun run check`. [Protocol v2](results/sdk-pair-v2-f8bcf31.json) adds individual tick workloads to the [v1 solver probe](results/sdk-pair-v1-554b855.json). Each workload warms up for 100 ticks and measures 1,000 ticks at a simulated 60 Hz. Each tick submits one contact command, crosses the WASM boundary, runs all pairs, drains events and copies the temperature snapshot. Percentiles use nearest rank.

| Independent pairs | p50 (ms) | p95 (ms) |
|---:|---:|---:|
| 20 | 0.00246 | 0.00342 |
| 100 | 0.00529 | 0.00746 |
| 500 | 0.02167 | 0.02525 |

These are Node 26.14 measurements on a macOS arm64 VM. The one-pair batch means in the raw file time step calls separately without command submission or snapshot reads. Initialization took 7.36 ms after importing the SDK. WASM linear memory reached 2,228,224 bytes after the workloads. The five ESM files including embedded WASM totaled 85,129 gzip bytes. The standalone WASM copy is excluded. This is the first consumer measurement and needs baseline review before applying the 15% growth rule.

A separate Fire rendering probe on revision 554b855 used headless Chromium 161.0.8219.4 with SwiftShader at 1280 × 900. The median of 30 draws after five warmups was 46.5 ms, including a synchronous one-pixel readback after drawElements. This diagnostic includes software rendering and synchronization. It cannot predict hardware FPS or mobile performance.

## Mechanics · F20

After building the SDK, run `node benchmarks/cannon.ts /path/to/Orbit` with the Orbit lockfile installed in the isolated environment. The fixture resolves cannon-es from that host. PhysZ has no runtime dependency on Cannon.

- Drop a 2 kg sphere for 60 ticks at 60 Hz without damping. Compare velocity with a·t to 1e-10 m/s. Cannon uses semi-implicit Euler, so the absolute position error relative to a·t²/2 is bounded by |a|·t·Δt/2 plus 1e-10 m. At one second with 9.81 m/s² this allows 0.08175 m of integration error.
- Repeat with 0.002 m³ displaced at 1,000 kg/m³. Weight and buoyancy cancel. Exercise both gravity owners in each case.
- In zero gravity, give 2 kg and 1 kg spheres initial impulses of +4 and −1 N·s along X. Require contact, reversal of the second body's velocity and total momentum of 3 kg·m/s within 1e-9 on every one of 90 ticks.

These are correctness checks. The thermal workload budgets do not measure mechanics throughput.

## Solver parity · F21

After the frozen workspace install and `bun run sdk`, run `bun run parity:solvers /path/to/Orbit` with Orbit's locked cannon-es installed. The [runner](solver-parity.ts) uses Rapier from the development workspace. Neither engine is bundled into the SDK. The [preset](fixtures/mechanics.json) specifies SI values, no damping and 60 Hz. Each solver owns its integration. The fixture clears Rapier's persistent forces on its dedicated bodies before each submission.

Inspect `benchmarks/solver-parity-latest.json` for versions, solver settings and per-tick measurements. Missing inputs or traces produce incomplete and exit nonzero. Each observation compares Cannon and Rapier separately to theory and directly to each other. Limits are absolute plus 1e-5 times the reference magnitude. Velocity and momentum use an absolute floor of 1e-5 in m/s and kg·m/s respectively. Position uses 1e-5 m plus the F20 integration allowance. First contact has a one-tick window around the analytical impact tick with no relative allowance.

The first VM run with cannon-es 0.20.0 (10 iterations) and Rapier 0.21.0 (4 iterations) passed 1,713 comparisons. Both detected contact at tick 21 against an analytical impact at tick 20. Maximum inter-engine differences were 0.061314 m in position, 0.00001282 m/s in velocity and zero in total axial momentum. Position agreement at centimetre precision is outside this result. The fixture does not compare general contact manifolds or rotational dynamics.

## Native boundary · F22

Run `bun run native` in a POSIX environment with Cargo, a C11 compiler and pthreads. The TypeScript runner links a C consumer against the release dynamic library. The fixture checks version negotiation, malformed JSON, wrong-thread access, invalid handles, short buffers and 1,000 create/step/read/destroy cycles. Each world advances 300 ticks and must match 318.394 K and 281.606 K within 0.001 K. The Rust test suite injects a panic to verify error translation. This checks the C interface independently of Unity, Godot and Unreal.

## Unity · F23

Set UNITY_EDITOR to the Unity executable and run `bun run unity` on macOS arm64. The runner builds the release native library, assembles a local test project under dist/Unity, exports a standalone Player and requires the success marker in player.log. Unity 6000.3.29f1 passed 100 world lifecycles, 30,000 thermal steps, short-buffer rejection, disposal and unit, axis and 90° yaw fixtures. Use the C# binding on the creating thread. The conversion keeps meters and reflects Z, with the corresponding axial-vector and quaternion mapping. This evidence covers the locally executed macOS Player only.

### F24 · Godot exported player

Use macOS arm64, Godot 4.4.1 stable, its matching macos.zip export template and godot-cpp at godot-4.4.1-stable. Build godot-cpp with `scons platform=macos arch=arm64 target=template_release`. Set GODOT_CPP to its absolute source directory, GODOT_EDITOR to the executable and GODOT_TEMPLATE to macos.zip. Run `bun run godot` at the workspace root. Each run creates an isolated project and unsigned test application under dist.

The exported headless player checks a positive Y quarter-turn from +X to −Z and a position round trip. Godot and PhysZ share right-handed Y-up meter coordinates. On the main thread, instantiate PhysZThermal, call open with the world JSON, step, then read snapshot.status before tick and kelvin. Close before unloading. All status codes follow the native ABI. The fixture rejects invalid JSON, checks 100 worlds at tick 0 and tick 300 against 318.394 K and 281.606 K within 0.001 K, exercises explicit and reference-counted teardown, and requires successful extension unload and class removal. The VM run returned PHYSZ_GODOT_PASS with 30,000 steps. This validates thermal worlds only.

### Shared application · F55–F64

Run `node benchmarks/framework.ts` after building the SDK. The fixture compares every committed frame at 30, 60 and 120 FPS against 300 fixed ticks. Two bodies at 100 J/K conserve 60,000 J within 1e-6 J. The ballistics reference checks displacement at one second and the prescribed first-impact depression within 1e-9 m. The bag check evaluates the first semi-implicit compression step to 1e-12 m. These are implementation checks for illustrative coefficients. Timings cover 1,200 host ticks per bed and exclude replay. Separate gzip counts describe optional modules outside the thermal entry. They do not change its approved baseline.

[contact-heat-v1](fixtures/contact-heat-v1.txt) records the second centre’s x coordinate in metres, a contact bit and two temperatures in K. Both spheres have radius 0.5 m. The first is at the origin. For the [60 Hz pair](fixtures/world.json), the analytical temperatures are `300 ± 50 exp(-n/300)` K after n conducting ticks. Compare both values to within 1e-10 K using `cargo test --locked -p physz-replay --test world`, `bun run native` and `node benchmarks/framework.ts`. The C host runs both contact providers through the Rust pipeline, rejects 18 ticks and retries each one. With PLAYWRIGHT_HOST set to an existing Playwright installation, run `bun benchmarks/browser-motion.ts` to compare every commit with a headless run while Chromium draws two spheres. The render intervals are prescribed. This check does not measure throughput.

The F28–F31 development run uses `node benchmarks/evidence.ts` and a synthetic two-branch crossing. The sound-dev-v2 JSON report covers six synthetic development cases. Coverage counts only plausible and contradicted decisions. Missed cases use expected totals as denominators and false positives use predicted totals. A zero denominator leaves the corresponding fraction undefined. The first call excludes module loading. The warm mean includes one pass over the six requests after batch execution. Peak RSS covers the entire Node process. These short timings are diagnostics only. Mixed bank and sound checks exercise dispatch and duplicate IDs outside the measured batch. Coverage and error counts apply only to these examples. Independent held-out review remains open. F32–F40 use `node benchmarks/environment.ts` with explicit storage observations, phase-change inputs, interval gaps, conflicting wind readings and historical versus authored ranges.

### Offline distribution inventory

F18 and F19 use two distinct size measurements. The sdk-pair-v2 growth check applies only to the five thermal entry files. The sdk-distribution-v1 report measures every manifest file copied during the offline install, including declarations, notices and standalone WASM. It sums independently compressed files, including embedded and standalone copies. This is neither a packed archive size nor a browser transfer estimate. Review the clean inventory separately before approving a distribution baseline. Both offline installs compile and run thermal, World v2 and water storage consumers.

The [first panel run](results/cloth-panel-v1-70e5106.json) on a macOS arm64 VM measured p95 step times of 8.87, 36.83 and 136.69 ms in ascending resolution. Peak pin error was zero. Peak strain increased from 0.388 to 2.370 to 17.928. These samples expose mesh sensitivity. Do not approve them as a physical reference. Investigate constraint convergence under refinement before using the higher resolutions for material comparisons.

The [revision 3 run](results/cloth-panel-v1-062a9d6.json) uses simultaneous wind loads. At that revision the free-sheet check compared one step with displacement 0.6 × 2² / (0.18 × 60²) m at every vertex within 1e-12 m. Since revision 23 it follows four steps with damping. Peak strain on the pinned 33×33 and 65×65 panels remained unchanged. Investigate the gravity-only interval and spatial distribution of strain before attributing the peaks to wind or interpreting pointwise strain as a material property.

### Wind refinement

After both gravity controls run `node benchmarks/cloth-refinement.ts`. The cotton panel starts at rest at 60 Hz and carries its state through four consecutive 150-tick windows with world Z wind of 0, +2, −2 and 0 m/s. Compare adjacent grids within each schedule. Phase zero must reproduce the gravity trajectory comparison. Each JSON line records one grid and window. The coarsest grid has no predecessor.

Use the common 17×17 lattice for trajectory RMS in metres. For each of its 256 square cells, measure the four chord lengths divided by 0.0625 m minus one. Compare these signed fractional changes across grids using RMS over all cell sides and ticks. Shared sides count once per incident cell. Report the two upper 2×2 corner patches together (8 cells) and the remaining 248 cells separately. Chords include folding effects and do not measure local material stress. Report the provider peak separately. No contact or seam is present.

Protocol `cloth-refinement-v2` retains the v1 measurements. Each gauge follows 1, 2 or 4 mesh edges depending on the grid. Let P be the sum of their deformed lengths divided by rest length minus one and C the chord strain. The normalized length lost in projection onto the chord is P − C. Compute adjacent-grid differences in P and in P − C at each gauge before taking RMS. The two entries of `pathAndFold` cover the corner patches and the other cells in that order. RMS values cannot be added or subtracted to apportion the discrepancy. A smooth bend can also shorten a chord. Validate the path calculation with a right angle at constant length and a straight 50% extension.

Protocol `cloth-refinement-v3` retains v2 outputs and adds `twoSegments` for the 33→65 pair. On both grids connect the same endpoints through the same rest midpoint. Compare the two-segment path and shortening, retaining the same corner and other zone order. On the 65 grid also record the RMS of normalized four-segment length minus two-segment length (`omittedRms`). Check each sample against both triangle inequalities. The 17 grid has no midpoint. Run the default schedules plus `node benchmarks/cloth-refinement.ts --six-only` for a common six-substep control. Alternatively run the defaults separately with `--fixed-only` and `--refined-only`. Identify each schedule by the per-grid substeps and refined flag.

[Revision 15 measurements](results/cloth-refinement-v1-6c7b4c1.jsonl) reproduce both gravity controls in phase zero. During reversal, the 33→65 trajectory discrepancy falls from 89.07 mm with fixed substeps to 26.63 mm with proportional refinement. Pin error is zero throughout.

| Proportional schedule | Trajectory RMS (mm) | Corner strain RMS (percentage points) | Other strain RMS (percentage points) |
|---|---:|---:|---:|
| Reversal 17→33 | 27.32 | 1.59 | 0.70 |
| Reversal 33→65 | 26.63 | 4.33 | 1.62 |
| Recovery 17→33 | 23.14 | 1.49 | 0.81 |
| Recovery 33→65 | 21.60 | 4.16 | 1.78 |

The larger grid pair disagrees more on chord strain in both zones even as the position discrepancy decreases. The effect persists with wind switched off after reversal. Keep convergence open. The [v2 run](results/cloth-refinement-v2-a028194.jsonl) reproduced every shared metric in all 24 v1 rows. With proportional refinement during reversal, RMS differences in percentage points were

| Grid sides | Corner path | Corner shortening | Other path | Other shortening |
|---|---:|---:|---:|---:|
| 17→33 | 0.819 | 1.653 | 0.313 | 0.643 |
| 33→65 | 1.019 | 4.473 | 0.313 | 1.604 |

Shortening differences grow in both zones while the path discrepancy also grows near the pins. The coarsest gauge has only one edge and cannot resolve internal curvature. The [36-window midpoint control](results/cloth-refinement-v3-1ba7e3a.jsonl) reproduced all 24 shared v2 rows. During reversal with proportional substeps the corner shortening difference was 3.240 percentage points with matched midpoints versus 4.473 using all edges. Sampling matters but discrepancies persist. With fixed six substeps the matched value was 6.282 and trajectory RMS was 62.259 mm versus 26.632 mm under proportional refinement. Neither result identifies a unique cause. These are numerical discrepancies between meshes, with no measured fabric reference.

### Moving cape cost

Run `node benchmarks/cloth.ts --cape-cost` after the SDK build. Use the same 210-vertex denim cape at 60 Hz, a 1 m/s wind along Z, animated pins and a moving sphere. Each run holds the pose for 15 ticks then translates and turns over 45 ticks. Replay both original and reordered triangles. The [VM sample](results/cape-cost-v1-c980114.jsonl) used Node v26.14.0 on darwin-arm64. Each row records all 60 application step durations in ms, excluding pose enqueue and replay. The full loop includes enqueue. Peak gap is in metres.

| Substeps | Step p95 (ms) | Peak strain | Peak seam gap (mm) |
|---|---:|---:|---:|
| 3 | 25.15 | 0.06884 | <0.000001 |
| 6 | 23.21 | 0.03494 | 0.03927 |
| 12 | 35.51 | 0.04867 | 0.01499 |

Pin error and sphere penetration were zero throughout. All three p95 values exceed a 60 Hz frame interval in this run. A single fixed-order pass cannot rank performance reliably. Keep the default unchanged and repeat on target hardware with a warmup and multiple run orders.

### Balanced cape timing

Run `node benchmarks/cloth.ts --cape-balanced` with the SDK built from each revision. Use the benchmark file from 97b67e7 for both runs. The [baseline SDK](results/cape-cost-v2-97b67e7-base.jsonl) at 69c3934 used string keys. The [candidate SDK](results/cape-cost-v2-97b67e7-numeric.jsonl) at 97b67e7 uses nested numeric maps and skips empty slabs. Both used Node v26.14.0 on the same darwin-arm64 VM. All 12 paired SHA-256 digests of serialized cloth state matched across 60 ticks each, including warmups.

Discard the first 3, 6 and 12 substep runs for timing. Rotate those three settings through all three order positions. Pool 180 step durations per setting and use sorted ranks 90 and 171 (one-based).

| Substeps | Baseline p50 / p95 (ms) | Candidate p50 / p95 (ms) |
|---|---:|---:|
| 3 | 8.63 / 9.26 | 5.53 / 6.17 |
| 6 | 15.76 / 16.57 | 10.56 / 11.58 |
| 12 | 30.44 / 33.07 | 20.70 / 22.50 |

The two processes ran sequentially, baseline first. These timings exclude rendering and do not establish a target-device frame rate. Compare within v2 only. The earlier v1 sample did not warm up each setting.

### Ordered face sweeps

The [21fea59 run](results/cape-cost-v2-21fea59.jsonl) repeats the balanced protocol above with one WASM call per solver iteration for all faces when both sphere poses are present. The denim cape has 336 triangles. Each correction updates the shared world positions before processing the next triangle. The single-face Rust kernel and vertex sweeps are unchanged. The fixture checks one and two ordered applications against the scalar API and rejects malformed trailing indices without modifying the caller buffer.

| Substeps | Numeric bins p95 (ms) | Batched faces p95 (ms) |
|---|---:|---:|
| 3 | 6.17 | 4.44 |
| 6 | 11.58 | 9.73 |
| 12 | 22.50 | 16.42 |

All 12 serialized state digests matched the archived numeric-bin run. These were separate VM runs. At 12 substeps the p95 leaves less than 0.3 ms in a 60 Hz frame before rendering. This workload does not establish general continuous collision coverage or target-device throughput.

### Browser cape cadence

After `bun run playground`, set PLAYWRIGHT_HOST as for visual captures and run `node benchmarks/cape-browser.ts`. Chrome runs the Three.js denim cape at the default three substeps. After 60 warmup callbacks and one starting timestamp, record 240 consecutive requestAnimationFrame intervals. Sample columns are elapsed milliseconds, completed tick count and tick-label updates. An advancing callback must update the label exactly once. A separate paused-clock test replays four and six manually stepped ticks in one 100 ms callback. Require one update, automatic pause and identical canvas screenshots for each pair.

The [VM run](results/cape-browser-v1-d871a1a.jsonl) advanced in 240 of 240 callbacks at each width, averaging 60.00 simulation ticks/s. Callback interval p95 was 16.8 ms at 375×900 and 16.7 ms at 1280×900. The scene was rendering during measurement. Callback cadence does not measure GPU completion, physical display presentation or performance on a phone.

### Cloth surface residuals

Run `node benchmarks/cloth.ts` after the SDK build. To enable the diagnostic, use `fabricSystem({ ...cape("denim"), measureSelfSurface: true })`. Read `selfSurfacePenetrationM` and `selfSurfaceOverlapSeconds` from the cloth state. The default omits both fields.

The SDK sorts vertices by X and filters against triangle bounds expanded by twice the thickness. The Rust surface distance kernel then evaluates candidates outside the incident and constraint neighborhood. The reported residual is the positive part of twice the thickness minus the closest distance. This opt-in scan can approach all vertex-face pairs in densely folded regions. It measures endpoint geometry only. It neither resolves face contact nor detects a passage between samples.

For two pinned triangles with 10 mm thickness each and no close vertex pairs, use signed plane gaps of 10, 15, 20, 30 and −10 mm. Expect residuals of 10, 5, 0, 0 and 10 mm and durations of 1, 2, 0, 0 and 1 ticks at 60 Hz. An outside vertex offset 10 mm laterally and 10 mm normally from the edge yields 20 − √200 mm. Sewing corresponding vertices excludes this pair of faces.

### Translating pinned faces

Set `sweepPinnedFaces: true` on a cloth pattern to enable revision 17 and its surface diagnostics. Only triangles with all three corners pinned participate as obstacles. Their edge vectors must stay fixed. A partially pinned pattern may have no qualifying faces. This option scans each eligible face against free vertices and is off by default.

Run `cargo test -p physz-core --lib translating_face` and, after building the SDK, `node benchmarks/cloth.ts`. The pinned triangle moves from z = 0 to ±0.20 m in one tick. A free patch starts at ±0.10 m. Both endpoint distances would exceed the 0.02 m clearance without response. Require the patch to finish at ±0.22 m, preserve the pins and replay all positions. Repeat with four substeps and reject a subsequent pose that tilts the obstacle.

### Rounded pinned faces

Use `sweepPinnedFaces: "rounded"` with the same translation restriction. Run the preceding Rust and SDK checks. With 25 mm layer thickness and a 30 mm lateral offset from a finite edge, the entry height is 40 mm. Moving from +100 to −100 mm relative height gives 67.2 mm outward lateral and 89.6 mm upward correction. Reverse the motion to check the opposite side. The Rust corner case splits the lateral offset into 18 and 24 mm. Check the continuation beyond an endpoint, tangency at 50 mm, and travel through two edges in either winding. The first entered edge must stop the latter path at x = −50 mm.

### Initial boundary overlap

Revision 19 introduced initial boundary correction. Use 012b2ed to replay revision 18 recordings. With the same commands as the translating face controls, place the vertex 18 mm beyond an edge and 24 mm above or below its plane. At 50 mm clearance the initial residual is 20 mm. Require another 12 mm outward and 16 mm away from the plane while preserving motion along the edge. The SDK checks residual depth, pin error and replay on both sides. Rust also checks a corner, a separating endpoint and a nearby face-interior contact that must remain normal to the face.

### Paired contact planes

Revision 20 introduced the joint projection. Use 4d2bc16 for revision 19 recordings. Run `cargo test -p physz-core --lib contact_planes` and `node benchmarks/cloth.ts` after building the SDK. Two pinned triangles have inward normals (1, 0, 0) and (−0.6, 0.8, 0). In their final local frame the predicted tip at (10, 20, 0) mm needs 20 mm clearance on each side. Require (20, 40, 0) mm after projection. Exchange the triangles and repeat with both moving by (125, 250, 0) mm over one tick. Rust also checks a redundant constraint, three axes and an incompatible pair.

### Secondary pinned contacts

Rounded sweeps select revision 21. Use 1e03f65 for revision 20 recordings. Repeat the paired-plane controls with the tip initially at (10, 35, 0) mm in the final local frame. The second clearance starts at 22 mm. A 10 mm correction along X reduces it to 16 mm. Require a final local position of (20, 40, 0) mm and zero pin error under both orders and translations. Run `cargo test -p physz-core --lib contact_planes` and `node benchmarks/cloth.ts` after building the SDK.

### Gravity-only panel regression

After building the SDK run `node benchmarks/cloth-gravity.ts`. With wind absent, track absolute fractional edge length change for 150 ticks at 60 Hz. Report the peak edge, its tick and the peak among edges without pinned endpoints. The revision 3 peaks were 0.359, 2.370 and 17.928, each on the first vertical edge below pin zero. Revision 4 measured 0.045, 0.160 and 0.744. The check requires improvement over revision 3 on every mesh. This is a regression guard only. The breadth-first path depends on mesh connectivity and does not guarantee the shortest surface distance. Refinement still changes peak strain substantially.

Run `node benchmarks/cloth-gravity.ts --refine` to halve the integration step each time the edge spacing halves. Keep the host at 60 Hz and use 3, 6 and 12 substeps respectively. This holds the ratio of integration step to grid spacing constant. Compare with the unchanged three-substep control above.

| Vertices | Control peak | Refined peak | Refined peak tick |
|---|---:|---:|---:|
| 17×17 | 0.04488 | 0.04488 | 10 |
| 33×33 | 0.16050 | 0.04828 | 9 |
| 65×65 | 0.74439 | 0.05535 | 7 |

Revision 14 at `20c1bda` produced the following trajectory differences.
Each pair uses the same 289 material points including both pins. Sum squared
3D distances across 150 ticks, divide by 43,350 and take the square root.

| Grid sides | Fixed RMS (m) | Refined RMS (m) |
|---|---:|---:|
| 17 → 33 | 0.032142 | 0.001527 |
| 33 → 65 | 0.077666 | 0.001083 |

The fixed schedule diverges over these comparisons. Joint refinement
reduces the discrepancy while peak strain still increases. Neither grid
is a measured reference. The joint run cannot isolate spatial error.

The refined check uses a 0.06 regression ceiling rounded up from the observed peaks. This empirical guard applies only to this fixture. It provides no textile calibration or convergence proof. The largest mesh performs four times as many integration substeps per tick. Measure runtime separately before selecting settings for an interactive host. The SDK defaults remain unchanged.

### Observed temperature reference

The F38–F40 offline check uses NOAA NCEI [GHCN-Daily USW00014739](https://www.ncei.noaa.gov/pub/data/ghcn/daily/all/USW00014739.dly), record USW00014739202401TMAX, retrieved 2026-12-20. The [station list](https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-stations.txt) gives Boston, MA at 3.4 m. Read 31 eight-character slots after the 21-character header according to the [format](https://www.ncei.noaa.gov/pub/data/ghcn/daily/readme.txt). Treat −9999 and nonblank quality flags as missing. All 31 readings here are present. Divide the stored integers by ten for °C. Python statistics.quantiles with n=4 and method="inclusive" independently gave 1.4, 3.3 and 5.55 °C. Compare the outer quartiles within 1e-12 °C. This checks arithmetic and period selection on a real month. It cannot establish a long-term climate normal.

The [Boston winter fixture](fixtures/boston-winter-tmax.json) uses the same station, download and quality filter. Winter year Y comprises December of Y−1 and January and February of Y. The 1991–2020 series starts in December 1990 and ends in February 2020. Store TMAX in tenths of °C by YYYYMM, retaining only actual calendar days. All 2,708 daily maxima across 90 months passed the filter, including eight leap days. The same independent Python calculation on the pooled daily values gave quartiles of 0.6, 3.9 and 7.8 °C. A separate test masks one reading to verify coverage. These are empirical station quartiles, not official climate normals.

### Matched visual captures

[Shoreline and flame comparison](results/visual-v2-631caa4-a041adf.json) compares 631caa4 with a041adf on the same virtual Metal device. At both viewport widths the candidate stills show a continuous dark forest reflection and visible bark at the flame base. The earlier mobile crop showed a bright horizontal seam. The flame still has distinct curled contours and the bark mask approximates depth. These are observations of the initial frames only. Independent review in motion, real-world scale and physical GPU timings remain open.

For fire and water, the runner samples the center crop every 15 simulated seconds through 120 s at both viewport widths. Each sample must change from the previous one, match its default replay and differ under maximum motion while the physical trace stays identical. The optional `motionFrames` field records PNG SHA-256 digests in time order for runs 0 (default), 1 (replay) and 2 (maximum motion). Digests are checked within a run of the suite only so visual changes across commits remain reviewable. Sampling cannot rule out stalls between checkpoints or establish photorealism.

For visual-v2, copy the first report and all six PNGs together outside dist, then set `VISUAL_BASELINE` to its absolute path for the second `bun run visual`. The command rejects mismatched browser, platform, renderer, viewport, scene, settings, tick or motion traces. Checkbox state is boolean. Historical v1 reports lack this evidence. A same-commit check tests repeatability only. After matching inputs, inspect decoded RGBA counts in `dist/visual/comparison.json`. Compare timing separately.

The [comparison](results/visual-v1-062a9d6-2f4a6b0.json) covers 062a9d6 and 2f4a6b0 on the same paravirtual Metal device. Run `bun run playground` and `bun run visual` with the same Playwright host on each revision. Require matching browser, device, renderer, viewport, settings and tick, then compare decoded RGBA values at identical coordinates across each article. Count a pixel once if any channel differs. Each replay also matched its own first capture byte for byte.

Fire and Water matched at tick zero only. The denim cape at tick 30 changed in 44,984 of 165,321 pixels at 375 px and 113,918 of 553,488 pixels at 1280 px. Compare the desktop [before](results/cloth-1280-062a9d6.png) and [after](results/cloth-1280-2f4a6b0.png) frames. Counts include text and overlays. Browser animation intervals are not GPU execution times. Physical hardware timing and independent realism review remain open.

The visual suite also advances Fire and Water by eight deterministic 250 ms browser frames at 60× speed and 5,000 W. Repeat with the appearance slider at 100%. Require a changed center crop and identical unrounded power, mass, temperature, energy and time at every sampled frame. At 120 simulated seconds require 600 kJ delivered for Fire and boiling with partial mass loss for Water. A central crop must differ from the starting image and repeat exactly after reset. This tests motion and displayed quantities separately from perceived realism.

### Unreal packaged player gate

Run `bun run unreal:adapter` on macOS arm64. It builds the regular plugin at `dist/PhysZ` and a separate test plugin at `dist/PhysZPlayerTest/PhysZ`. The standalone executable runs the shared fixture with assertions disabled. Explicit checks remain active. This step does not compile Unreal code.

Call `PhysZ::DiagnoseSchedule(ids, graph, diagnostic)` from `PhysZSchedule.h`.
On PHYSZ_OK inspect Kind before scheduling. A cycle or phase violation is
a successful diagnosis with a nonzero Kind. Path owns the original IDs.
Malformed graphs leave the last diagnostic intact. The shared player
fixture checks this behavior and verifies that a later valid query clears
the path. The standalone check provides no Unreal runtime evidence.

In an isolated C++ game project install only the test variant as `Plugins/PhysZ`. Enable PhysZ, package a Development Mac player and launch the packaged executable with `-PhysZCheck -log`. Require the log line `PhysZ player passed field-v1 reload, provider diagnostics, 100 worlds x 300 ticks and 2 bag strikes`, normal shutdown and no plugin errors. Save engine and compiler versions, target architecture, revision, build and player logs. A missing marker is incomplete. A fixture error reports the failing line. The module omits the check in editor and shipping builds. Never distribute the test variant. Separately build and launch the regular plugin before claiming support.

### Browser delivery through the first thermal step

Run `bun run candidate` in a clean checkout, then `PLAYWRIGHT_HOST=/path/to/host node benchmarks/browser-load.ts` with Playwright and its matching Chromium, Firefox and WebKit binaries installed in the test environment. Save the emitted JSON with its commit. The benchmark binds a temporary loopback HTTP server and serves only generated SDK JavaScript and a blank document. Each case gets a fresh browser context with caching disabled by the server. It counts gzip response bodies for SDK module requests, including embedded WASM. The document, preset supplied by the harness, headers, TLS, transport overhead, bundlers and production caching are outside this protocol.

### Variable water heat capacity

After SDK build, select the experimental profile explicitly.

```ts
const thermal = await initializeThermal();
const next = thermal.sample({ kg: 1, c: 20 }, 2400, 20, 1, "water@2");
```

Inputs are kg, °C, delivered watts, ambient °C and seconds. The result
includes input joules before losses. Persist the profile with the inputs.
The fifth argument defaults to water@1. Rust callers use Water::advance_v2.
Replay campfire-v2 uses the same initial state, forcing and one-second
clock as campfire-v1. The independent TypeScript reference projects the end temperature within each band and subtracts analytical crossing times only when a boundary is passed. It shares the coefficient table values with Rust. Agreement checks integration, not physical calibration.
Run `cargo test -p physz-thermal --lib water_v2_properties -- --nocapture`
for the separate enthalpy check. Use the SDK suite for composition and
vaporization. The SDK suite measures both profiles through WASM. For a 1 kg sample
in 0 °C air, infer capacity from one second of cooling and heating at
each 10 K midpoint. Sum both band contributions per 20 K interval and
compare with NIST saturation enthalpy. The sdk-boiling-v1 record preserves the endpoint temperature and remaining
mass once per profile. Replay computes latent heat from the 225.6 kJ
surplus and rejects missing or duplicate endpoints. The sdk-water-v1 report records
signed relative errors in ascending temperature order. The legacy failure
at 80–100 °C is a regression expectation. The strict `bun run water:check` rebuilds the SDK and
requires passing results in Rust, standalone TypeScript and SDK/WASM.

Run `cargo test --locked -p physz-thermal --test schedules variable_water_enthalpy_intervals`
for the native water@2 control. The [interval protocol](../governances/docs/RESEARCH.md#2026-12-21--f41--sdk-interval-energy)
checks both heating and cooling across 13 intervals. This control also runs
under `water:check` alongside the historical model.

In dist/playground.html both versions share a one-second input timeline.
Displayed model selects the scene, chart and summary. The Conditions
panel retains both readings. Reset preserves settings and restarts both.
The shared clock stops once both samples are dry. The comparison is
experimental. A model difference is not a measured error.

### Interleaved commands · fanout-v1

Run `node benchmarks/framework.ts` after the SDK build. Measure one step
after queuing 65,536 scalar commands for 256 providers in round-robin
order. The step includes per-command order assertions and publication.
Enqueue, initialization and the subsequent replay check are outside timing.
Three fresh Node processes on gumpbox-dev measured 135.16, 129.02 and
127.44 ms at fad8b08 and 3.06, 3.39 and 5.23 ms at 1b2b3d5. This is a
single-tick routing comparison with synthetic providers. It does not
establish sustained frame time or solver throughput.

### Shot snapshots · F64

Each [shot-v1](fixtures/shot-v1.txt) row starts a new 120 Hz flight with
restitution, friction and elapsed ticks followed by the eleven outputs in
[ABI order](../packages/native/include/physz.h). The SDK reports center
height, so subtract the 0.5 m radius when comparing bottom clearance.
Apply a horizontal impulse of 14 N·s to a 2 kg sphere 1 m above the plane
under gravity 8 m/s² and rolling coefficient 0.125. Compare each value
within 1e-9 against the [analytic cases](../packages/core/tests/projectile.rs).
The sliding case first contacts at 3.5 m and stops at 18.75 m. For the
illustrative sand imprint, the squared impact speed normal to the surface
is 16 m²/s². Stopping at 200 m/s² gives 0.04 m depth. At 100 m/s² the
model caps depth at 0.049 m. Check zero displacement before impact, the
depression at (3.5, 0) and the raised rim at (3.8, 0.3) through rest.
The rim check reproduces the shape function at q = 10. These synthetic
checks establish interface agreement without experimental calibration.

### F74 · World step v3

Run `node benchmarks/world-profile.ts <flight|thermal> 4096 <hz>` in
separate processes at 30, 60 and 120 Hz. The default is 60 Hz. Retain
the v2 controls below and compare the entire final snapshot with fresh
recording replay after sampling peak RSS. Report the largest absolute
vertical position or temperature residual across all bodies. Require
less than 1e-9 m or K respectively. All bodies are resident and active,
with no renderer. The step count stays fixed, so simulated duration varies
with frequency. Compare p95 with 1000 / hz ms for the step alone.

Append `--sustained` after the frequency for ten simulated seconds of
back-to-back measured steps instead of 30 samples. Keep three warmups.
Report nearest-rank p95 and p99, maximum and count strictly above the
tick budget. A p95 pass permits up to 5% overruns. Only zero overruns
meets every measured deadline. No wall-clock pacing or rendering is
included. Retain the same analytical limits and final replay check.

For F78 run `node benchmarks/world-profile.ts contact 4096 60 --sustained`
and repeat at 30 and 120 Hz. Schedule 2048 equal-mass pairs in separate
lanes 2 m apart, closing along Z at 15 m/s per sphere. Centers reach
±0.5 m at the end of tick 3 + floor(pairIndex × samples / 2048).
Require zero Z velocity starting one tick later. Check every body on
every replay tick, then require full final frame parity. These rates
give exact binary displacements. Contacts persist after impact. The
profile exercises discrete contacts under gravity and excludes ground,
rendering and unsynchronized crossings.

Replace `contact` with `chain` for 1024 four-sphere groups. Keep the same
count, rates, duration and arrival schedule indexed by group. Initial
axial speeds are +45, +15, -15 and -45 m/s. At arrival the center offsets
are -1.5, -0.5, 0.5 and 1.5 m. Require exact motion through arrival.
The inelastic solution is zero axial speed on the following tick by
symmetry and momentum conservation. Bound each post-impact speed error
by 3e-9 m/s (three adjacent constraints at 1e-9 m/s), displacement error
by 3e-8 m over ten seconds and group axial momentum drift by 1e-10 kg m/s.
Retain exact replay parity and the original isolated-pair checks.

#### Historical v2 baseline

The v2 results used separate flight and thermal processes.
[Recorded on gumpbox-dev](results/world-v2-step-v2-d71bfac.json) at 60 Hz
with three warmup steps and 30 measured steps per process. Times cover
the SDK world step, including frame publication. Sample process peak RSS
before verification. Version 1 checked only the last body. Version 2 checks
all final IDs and generations, all 13 flight components against scalar
stepping, vertical position against constant acceleration, and both ends
of every thermal pair against analytic relaxation. These checks run outside
the timing window. Neither run measures collisions, rendering or a frame
budget for a combined scene.

### Water phase boundary control

Run `cargo test --locked -p physz-thermal --test schedules` and
`node benchmarks/sdk.ts` after the SDK build. Heat 1 kg from 80 °C at
1000 W in 0 °C air. The 5 W/K loss gives an equilibrium of 200 °C.
Integrating the two bands gives seconds to boil as
`(C80 ln(120/110) + C90 ln(110/100)) / 5`, with capacities in J/(kg K).
Use 4184 for both bands in water@1 and 4200.747 and 4210.174 in water@2.

One second before boiling the full mass must remain below 100 °C.
At boiling, the remaining 500 W consumes 1 kg in 4512 s using the
model's 2256000 J/kg. Check the boiling instant and offsets of 1, 2256,
4512 and 4513 s. Keep mass nonnegative throughout. This verifies the
integration of declared coefficients. The independent NIST comparison
still governs property acceptance.

### Paired water SDK timing

Run `bun run benchmark:water`. Read `dist/water-sdk-latest.json` after
a successful run. Protocol 1 for node-wasm-water uses the 600-step
js-campfire inputs above. Each profile starts first in half of the 10
warmups and 100 measured pairs. Even pairs (starting at zero) run water@1
first. The raw arrays pair by index. Times include SDK calls and WASM
execution. Initialization, reference checks and rendering are excluded.
Compare matching hardware and Node versions. This workload ends before
depletion and measures no cooling phase.

### Browser offline initialization

After building, run `PLAYWRIGHT_HOST=/path/to/host node benchmarks/browser-load.ts --offline`.
The separate sdk-browser-offline-v1 protocol preloads the ESM graph for
each initializer over loopback, then disables networking before calling
it. Require rejection of a mismatched thermal artifact, a successful retry
with embedded bytes, one disconnect event, no heat transfer while
disconnected, reset and first-step parity. Fail on any subsequent request.
This covers a loaded document, not cold navigation or WebGL.

Both browser load protocols also exercise the full initializer with a
35 kg bag at 240 Hz. Compare the first response to a 36 N·s strike
1.2 m below the pivot and 0.04 m off center against the equations in
check_bag in native.c. Apply 1 N·s after 12 ticks and check the peak
at zero and one further tick. The impact field is null for thermal-only
runs. These are numerical checks without a renderer or material calibration.

For each full initializer the browser harness also records trajectories
in shot-v1 fixture order. It passes only restitution, friction and tick
count from each row to the browser and checks the eleven returned pose
components against the remaining columns. Center and rim offsets use
(3.5, 0) and (3.8, 0.3) m respectively with a synthetic 0.04 m imprint.
Thermal-only rows have an empty trajectory list. This numerical control
does not measure rendered geometry or physical sand properties.

### WebGL surface checks

After building the Playground, run `PLAYWRIGHT_HOST=/path/to/host node benchmarks/surface.ts`
with Chrome and Playwright. The harness drives animation frames at explicit
times, freezes simulation time and captures canvas PNGs in dist for both
demos at 960 × 640. Require different images with deformation disabled
and identical images after restoring it. Inspect the bag 40 ms after the
strike and the sand in the landing camera 2.5 s after release. The tracking
camera follows the shot away from the imprint. This checks visible response,
not photorealism or physical calibration.

### Provider diagnostics in exported players

Use matching native and adapter builds containing `physz_v1_schedule_diagnose`.
ABI v1 negotiation alone cannot detect an older library missing this symbol.
Pass unique provider IDs in registration order and the phase and dependency
bytes described in [physz.h](../packages/native/include/physz.h).
Unity exposes `ProviderSchedule.Diagnose(ids, graph)` and Godot exposes
`PhysZSchedule.diagnose(ids, graph)`. Kind 0 has an empty path, 1 names the
consumer and its later-phase dependency, and 2 names a closed cycle.
Invalid graph data raises an argument exception in Unity and returns
status 5 in Godot. The exported fixtures require wind → cloth → wind,
excluding the blocked view. Run `bun run unity` and `bun run godot` with
the engine settings above. Require the Unity schedule marker and both
Godot schedule and unload markers.

### Routing profile v1

Run each count (100000, 1200000) with each stride (1, 16) on both revisions.

```sh
cargo build --locked --release -p physz-core --example routing-profile
/usr/bin/time -l target/release/examples/routing-profile 1200000 16 21
```

One Rust CPU thread checks all resident IDs in ascending order. There is no
rendering, sleeping, contact search or integration. Every stride-th ID goes
to (ID / stride) mod 256. All other IDs go to page zero. Construct the pages
and expected assignments before timing. Require success on one warmup and
21 measured calls, including cursor allocation. RSS covers the whole process.

Apple M3 Max (Virtual), rustc 1.99.1, release, 2026-12-21.
[Heap 4bd0cad](results/routing-v1-before.txt) and
[direct cursors 4419bcd](results/routing-v1-after.txt) ran sequentially.
Times are median / nearest-rank p95 in microseconds. Peak RSS matched
between revisions for each input. VM scheduling can affect the tails,
especially the two slowest samples in the first baseline run.

| IDs | Stride | Heap | Direct | Peak RSS bytes |
|---:|---:|---:|---:|---:|
| 100000 | 1 | 2081 / 13765 | 93 / 102 | 4292608 |
| 100000 | 16 | 3247 / 3587 | 197 / 207 | 3751936 |
| 1200000 | 1 | 21169 / 21278 | 1469 / 1626 | 37683200 |
| 1200000 | 16 | 40350 / 41822 | 2461 / 2617 | 28606464 |

### Cape pose replay

After `bun run sdk`, run `node benchmarks/cloth.ts --cape-poses`.
Compare the [three traces](results/cape-poses-v1-c541f45.jsonl) with
3, 6 and 12 substeps at 60 Hz. The default candidate runs 3. Use one
denim cape and one 0.19 m radius sphere in still air. Hold for 60 ticks,
translate 0.6 m along X over 60 ticks with two 20 mm vertical oscillations,
then turn 90 degrees over 60 ticks. Rotate the pins and sphere about the
same vertical axis. Carry state through both transitions.

Each stage reports peak separation across sewn endpoint pairs, pin error,
vertex depth and triangle depth in metres. Count final tick samples with
triangle depth above 1 µm. These counts do not measure continuous contact
duration. Replay all frames and independently reconstruct the maximum seam
distance from published coordinates. The pose is prescribed and the body
is a sphere. This SDK exercise does not establish native garment support
or accuracy on measured human motion.

At c541f45 the three traces repeated byte for byte on gumpbox-dev. Every
vertex cleared the sphere and all pin errors were zero. Peak triangle
depths in mm show why vertex checks alone cannot establish clearance.

| Substeps | Standing | Walking | Turning | Clipped ticks / 180 |
|---:|---:|---:|---:|---:|
| 3 | 0.304 | 0.903 | 0.045 | 27 |
| 6 | 0.014 | 0.076 | 2.571 | 9 |
| 12 | 4.276 | 0.198 | 0.745 | 10 |

Keep the default unchanged. Distinguish nearest edge and interior face
contacts before attributing the residuals to a particular projection.

### Cape sphere surface projection

Use `fabricSystem({ ...cape("denim"), projectSphereSurface: true })` for
experimental provider revision 22, now 27. The [pose replay](#cape-pose-replay)
command runs both revisions. At 3a3400c both sets of summary rows repeated
byte for byte. The [revision 22 results](results/cape-poses-v2-3a3400c.jsonl)
show zero tick samples above 1 µm across 540 ticks versus 46 previously.
At three substeps the walking seam peak rose from 0.359 to 0.494 mm.
The turning peak fell from 1.200 to 0.976 mm. Keep opt-in pending review.

At the end of each substep Rust projects residual sphere intersections
in canonical triangle order. Use the interior projection first, then the
closest eligible segment when it returns no displacement. Distribute the
radial correction by barycentric weight and inverse mass. Stop after eight
passes or a pass with no component above 1e-9 m. A fully pinned triangle
cannot move. The pass limit does not guarantee clearance. Read
`surfacePenetrationM` even when vertex depth is zero. This endpoint
correction does not detect between-sample crossings and may change seam
strain and self-contact. Tests cover Rust and the SDK via WASM on a single
sphere. No C adapter or real garment measurements were evaluated here.

## F103 · Cloth, water, soil and sand in engine players

`bun run native`, `bun run unity`, `bun run godot` and `bun run unreal:adapter`
replay [cloth-world-v1](fixtures/cloth-world-v1.txt): a 210-vertex denim cape,
90 ticks at 60 Hz with wind, a late sphere and one 20 g rain load. Each host
compares positions and summary within 1e-9 m. Unreal passes centimetres and
allows 1e-6 m, because a loose sheet amplifies the rounding. The same players read the first
row of waves-v1, ripple-v1, runoff-v1 and erosion-v1 within 1e-12 and check one
sand crater before and after impact. Require `PHYSZ_CLOTH_PASS 90 steps` and
`PHYSZ_SURFACE_PASS water soil sand` in the Godot log.

Unity and Godot return faces with clockwise fronts. Unity vertices use the
reflected basis. The Unreal headers convert to centimetres and pass outside
Unreal only.
