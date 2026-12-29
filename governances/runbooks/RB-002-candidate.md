# Host integration and offline candidate review

## Scope

The npm package is experimental. Engineering checks do not authorize publication. Each release needs the owner's instruction. The host integrations live in separate repositories and require their respective changes plus the locally built SDK.

| Feature | Requirement | Local revision and evidence |
| --- | --- | --- |
| F16 | HOST-2 | Basic Science 880b266. The energy lesson imports the SDK only with `?lab=thermal`. Chromium checked the rendered English page, static output at 2 s (333.52 and 266.48 K), analytical agreement, live updates, pause, resume and pagehide cleanup. All 260 simulation tests passed using the existing knowledge export. The VM had Lean 4.36, so the 4.37 export was not regenerated. |
| F17 | HOST-3 | Orbit a5fffab. The optional thermal view retains Cannon's clock. Seven tests passed, including a synthetic separation trace and actual static support contacts. Vite built the application. No change to Space Inhabitats. |
| F18 | PERF-1–3 | PhysZ 497af6a. [Candidate report](../../benchmarks/results/sdk-pair-v2-497af6a.json) and [reference](../../benchmarks/results/sdk-pair-v2-f8bcf31.json). The 100-pair p95 includes input and snapshot copies. Gzip refers to the five loaded ESM files. Report memory separately. No absolute memory ceiling has been approved. |
| F19 | REL-1–4 | Same revision. Clean locked build, 34 tests, SDK lifecycle checks, 7,200 parity comparisons, notice generation, two offline installations and removals passed. The reference is provisional and requires review before release. |

## Framework release check

For a framework release including World radiation, run `bun run release:check` after the locked install. After the offline candidate passes, run all six gates in sequence even if one fails. Each run writes gate output and the release-checks-v1 summary to a fresh ignored `benchmarks/reports/<commit>-<suffix>/release.log`. Archive it outside the checkout before cleanup. Require water-rust, water-reference, water-sdk, erosion, solar and review with an empty failed list. The water-only command covers just the first three gates. A nonzero exit blocks acceptance. Archive six `valley-refinement-v1` rows. The erosion gate independently checks spatial differences for both tick rates. A successful producer exit alone only establishes accounting. Preserve the `surfrad-closure-v1` JSON line with the tested commit even on failure. Require all seven distinct site and day combinations, adequate coverage and `accepted: true`. The 2023 fixtures contain 49 timestamps per case. Table Mountain starts at minute 840 UTC with ten-minute spacing and excludes minute 1270. All other cases start at minute 960 with five-minute spacing and no exclusions. Archive all seven solar-timing-v2 records alongside closure, including minutesUTC, minusFluxWm2, fluxWm2 and plusFluxWm2. The verifier checks all three biases and zero-offset MAE. Historical v1 evidence permits zero-offset replay only and cannot authorize release. A missing report leaves the review incomplete. Complete the remaining manual reviews and RB-003 before publishing.

## Publish to npm

Publish only when the owner asks. The workspace manifest keeps `private: true`
so a stray `npm publish` cannot run from a checkout.

1. Raise the version in every manifest, merge, and check out that commit clean
   in solo-engineer-dev. Run `bun run candidate`, the six gates above and the
   browser and host checks. Archive the reports outside the checkout.
2. Copy `*.js`, `*.d.ts`, `*.wasm`, `README.md`, `LICENSE` and
   `THIRD_PARTY_NOTICES` from `dist/sdk` with its `package.json` to a staging
   directory. Delete `private` there and run `npm pack`. Install the archive in
   an empty project and run the [consumer module](../../docs/GETTING-STARTED.md#install-from-npm).
3. Move the archive to linux-dev, which holds the npm key. Load
   `~/.config/solo-engineer/env` and give npm a temporary `--userconfig` that
   reads `${NPMJS_API_KEY}` by name. Never write the key itself to a file.
   Confirm `npm whoami` prints 0xtrou, then run
   `npm publish <archive> --access public --tag latest` with `--dry-run` first.
4. Point `experimental` at the version with `npm dist-tag add`. Wait a few
   minutes for the registry. Repeat the consumer check from the registry,
   compare the integrity value, and remove both staging directories.
5. A published version cannot be replaced. To roll back, move `latest` to the
   previous version with `npm dist-tag add` and deprecate the bad one.

### Consumer check

The F92 check used a fresh directory with an empty package manifest. Install with scripts disabled, run the [consumer module](../../docs/GETTING-STARTED.md#install-from-npm), uninstall, verify that the package directory is absent, then reinstall and repeat. Both trials returned 0.09286237309170656 m. The npm distribution integrity was `sha512-7FUyKrH0i/14daM0YxzN9aIkFAinTN34j+fbP3a5U1HvTtCdnFV/Di9j4JdN2n4F8yJfGzCK9cUbkak/m+bw+A==`.

### Release record

**0.0.11 at d656119, 2026-12-29.** Published as experimental on the owner's
instruction. Water parts around the limbs of a fallen tree and bends them. The list of
files is that of 0.0.10. The six scientific gates, the size gate at 24.1% and Clippy on
`air.rs` failed as before. The rest of the full check ran on Linux at 5099bb7, whose tree is
the released one, and passed, with parity and the C interface. Solver parity, the Unity, Godot and Unreal
checks, browser checks that need a graphics card and macOS did not run. The publish ran
from a cloud container that holds the npm key.

**0.0.10 at d839d86, 2026-12-29.** Published as experimental on the owner's
instruction. Leaves of all low plants move under rain and drip onto each other. The list of
files is that of 0.0.9. The six scientific gates, the size gate at 24.1% and Clippy on
`air.rs` failed as before. The rest of the full check ran on Linux in parts at 94bd7a8, whose
tree is the released one, and passed, with parity and the C interface. Solver parity, the Unity,
Godot and Unreal checks, browser checks that need a graphics card and macOS did not run.
The publish ran from a cloud container that holds the npm key.

**0.0.9 at 1a43274, 2026-12-29.** Published as experimental on the owner's
instruction. `forest.js` adds `Leaves`, the leaves that rain strikes. The list of files
is that of 0.0.8. The six scientific gates and the size gate, at 23.9%, failed as before.
The full check ran on Linux in parts at 6b85fde, whose tree is the released one. All of it
passed but Clippy, which Rust 1.100.1 fails on loops in `air.rs` that 0.0.8 has too. Parity
and the C interface passed. Solver parity wants an Orbit checkout and did not run. Nor did
the Unity, Godot and Unreal checks, the browser checks that need a graphics card and macOS.
The publish ran from a cloud container that holds the npm key.

**0.0.8 at da2f3c0, 2026-12-29.** Published as experimental on the owner's
instruction. `environment.js` adds `physicalLaw`, which gives a picture its laws and
numbers by name. The list of files is that of 0.0.7. The six scientific gates and the
size gate, at 24.1%, failed as before. The full check ran on Linux in parts at 87a6979,
whose tree is the released one. Parity and the C interface passed. The Unity, Godot and
Unreal checks, the browser checks that need a graphics card and macOS did not run. The
publish ran from a cloud container that holds the npm key.

**0.0.7 at 5967013, 2026-12-29.** Published as experimental on the owner's
instruction. `forest@0.3` gives a picture its rain: `wind`, `cover` and `drops`. The
list of files is that of 0.0.6. The six scientific gates and the size gate, at 23.1%,
failed as before. The full check ran on Linux in parts, at a112840 and ff36001. Between
them one test was shortened. Parity through Chrome and the C interface passed. The
Unity, Godot and Unreal checks and macOS did not run. The publish ran from a cloud
container that holds the npm key.

**0.0.6 at 79ffb67, 2026-12-28.** Published as experimental on the owner's
instruction. `forest.js` opens `forest@0.3` with gusts, dead wood and foam beside
0.1 and 0.2. The list of files is that of 0.0.5. The six scientific gates and the
size gate, at 22.7%, failed as before. The full check ran on Linux at 4688f73; after
it only version numbers and one line of the package README changed. Parity through
Chrome and the C interface passed at the released commit. The Unity, Godot and Unreal
checks and macOS did not run. The publish ran from a cloud container that holds the
npm key.

**0.0.5 at 470659a, 2026-12-27.** Published as experimental on the owner's
instruction. `forest.js` opens `forest@0.2` with sun, air and mist beside
`forest@0.1`. The list of files is that of 0.0.4. The six scientific gates and
the size gate, at 23.0%, failed as before. The full check, parity through Chrome and the C
interface passed on Linux. The Unity, Godot and Unreal checks and macOS did not
run. The publish ran from a cloud container that holds the npm key.

**0.0.4 at 5478619, 2026-12-25.** Published as experimental on the owner's
instruction. It adds `forest.js` and removes no file or declaration. The six
scientific gates failed on the same cases as for 0.0.3, and the size gate at
23.0%. The first candidate stood at 133%: the forest had been compiled into the
core module, which `bun run candidate` reports as the same failure as before.
Read `growthPercent`, not only the exit code. The full check, parity through
Chrome and the C interface passed on Linux at 337f0fc, and everything the split
touched passed again at 35457ff. The Unity, Godot and Unreal checks and macOS
did not run. The publish ran from a cloud container that holds the npm key.

**0.0.3 at 10db97e, 2026-12-22.** Published as experimental on the owner's
instruction. It adds weather, fire and steam to `environment.js` and removes no
export. The size gate and the six scientific gates failed exactly as for 0.0.2.
Everything else passed on the same tree at 3472d2b: parity, six browser checks,
the Unity and Godot players and the Unreal headers in plain C++. One earlier Godot run exited 2 after
all its lines had passed. Four later runs were clean and the cause is unknown.

**0.0.2 at af7f22f, 2026-12-22.** Published as experimental on the owner's
instruction with known failures. The candidate stopped at the compressed size
gate, 23.9% over f8bcf31 against a limit of 15%. All six scientific gates
failed, as they did for 0.0.1: the three water gates on the legacy `water@1`
profile, erosion, solar on three days, and review for want of an independent
reviewer. The browser motion check and Godot did not run. The package README
names the water and solar failures.

## Reproduce

1. In an isolated, clean checkout follow [RB-001](RB-001-check.md). Run `bun install --frozen-lockfile` then `bun run candidate`. Save the final JSON outside the checkout. Reject incomplete reports, p95 at or above the configured 100-pair limit or compressed growth over the configured threshold. Review changes to the file list, workload and machine before accepting comparisons.
2. Copy the generated JavaScript files from dist/sdk with LICENSE and THIRD_PARTY_NOTICES into the Basic Science web/static/vendor/physz or Orbit public/physz directory. Never combine outputs from different revisions. For a public build review all transitive notices, the included WASM glue, the target toolchain and host assets separately.
3. In Basic Science run the locked site build, simulation tests and the energy lesson with and without the query. In Orbit run the locked build and `node --test cargo.test.ts thermal.test.ts`. Check the thermal view with `?lab=thermal`. Without the query neither application needs the SDK.
4. For this first candidate, remove the installed package and reinstall it into a clean consumer as exercised by [the candidate check](../../benchmarks/candidate.ts). Disable the query to return to the original host experience. For later releases retain the previous approved package and restore it as a unit, then rerun consumer checks and replay compatible fixtures before rollout.

## Compatibility and limits

Schema 1 and the public command format remain unchanged. No preset migration is required. A future incompatible change needs a new schema identifier, a tested conversion, a deprecation window and owner approval. Retain the original input for rollback.

Presets are limited to 4 MiB and elapsed catch-up to 3,600 ticks. The runtime caps pending commands plus undrained events at 65,536. The SDK caps recorded commands at one million per reset. Export the recording before resetting. These are initial safety limits for local testing. They do not establish production capacity. Never publish private recordings.

## Distribution review at e060f77

The [0.0.1 inventory](../../benchmarks/results/sdk-distribution-v1-e060f77.json) covers 37 files on macOS arm64. The sum of individually compressed sizes is 234,491 bytes. The candidate installed, compiled, executed and removed the package twice. The consumer exercised thermal contact, an empty World v2 tick and a 10 mm rain budget over 100 m² yielding 1 m³.

For a new candidate, retain the JSON line with protocol `sdk-distribution-v1` from `bun run candidate`. Verify a clean tree, exact revision, matching package version and successful second installation. Compare the sorted file list before comparing bytes. Review added or removed files and changes in compression runtime separately. Keep the thermal comparison under `sdk-pair-v2`. Record approval and the absolute limit separately before enabling a distribution gate. This sample remains unapproved.

## First-step delivery review at b3759a9

After the build, run `node benchmarks/sdk-load.ts` on the clean checkout. The candidate script includes this check. Each fresh Node process records SDK module loads through its first successful step and disposal. Inspect [per-module results](../../benchmarks/results/sdk-load-v1-b3759a9.json) alongside the [distribution inventory](../../benchmarks/results/sdk-distribution-v1-b3759a9.json). Both sum files compressed individually. They use different runtimes and scopes.

| Node 26.14.0 workload | Modules | Gzip bytes |
| --- | ---: | ---: |
| Thermal pair through runtime | 8 | 194655 |
| Suspended bag through runtime | 8 | 194655 |
| Empty World v2 through world entry | 7 | 110033 |

The original five-file thermal comparison covers 97383 bytes here. The shared bag dependency imports bindings.js, links.js and linkbytes.js even for thermal-only consumers, adding 97272 bytes. Keep the historical gate for comparable files. Flag first-step size for review before release and investigate splitting optional features while preserving synchronous callers. The 15% historical comparison cannot certify first-step delivery.

The Bun inventory covers 39 files totaling 376483 individually compressed bytes. Its file set differs from e060f77. Neither inventory is an approved baseline. These figures exclude HTTP overhead, bundler transformations and caching. External file reads outside Node module loading require separate instrumentation if WASM stops being embedded.

## Thermal initialization at 115a63c

The [first-step inventory](../../benchmarks/results/sdk-load-v1-115a63c.json) compares the same fixture in fresh Node processes. The full initializer loads eight modules totaling 194814 individually gzipped bytes. The thermal-only initializer loads five totaling 97125 bytes. The 97689 byte saving applies to that entry path. Boxing uses the full path and the empty World v2 workload loads 110450 bytes. The [package inventory](../../benchmarks/results/sdk-distribution-v1-115a63c.json) totals 376695 bytes, up 212 bytes from b3759a9. Both baselines await review. The candidate rejects thermal-only loads of bindings.js, links.js or linkbytes.js. Browser bundling and network transfer require independent measurement.

## Browser verification at 472f117

[Six browser cases](../../benchmarks/results/sdk-browser-load-v1-472f117.json) using the [HTTP protocol](../../benchmarks/README.md#browser-delivery-through-the-first-thermal-step) on macOS arm64 reproduced the Node module totals. Chromium, Firefox and WebKit each requested 194814 gzip body bytes across eight modules with `initialize()` and 97125 across five modules with `initializeThermal()`. Both paths produced identical first-step temperatures in each engine. This headless loopback check covers the unbundled SDK. It leaves production network and mobile device evidence open.

For water property review run `bun run water:check`. The Rust
default, standalone TypeScript reference and rebuilt SDK must meet the property limits.
In the release summary, `water.water-rust` reports liquid intervals by
profile and `bothVaporization` requires both latent heat checks.
`water.water-reference` combines liquid and vaporization checks per profile.
A false value means the required passing test was absent or failed.
`water.water-sdk` requires both pulse directions and latent heat per profile.
Its `fullIntervals` field covers 26 directed water@2 energy intervals.
The candidate also checks that the legacy miss stays confined to 80–100 °C.
Passing the experimental profile does not waive the default profile failure.

### Browser recheck at 781c2f6

The [HTTP run](../../benchmarks/results/sdk-browser-load-v1-781c2f6.json)
and [offline retry](../../benchmarks/results/sdk-browser-offline-v1-781c2f6.json)
passed Chromium, Firefox and WebKit on Darwin arm64. Follow the
[offline protocol](../../benchmarks/README.md#browser-offline-initialization).
The first harness selected a fixed clock for elapsed calls and returned
MixedMode. The corrected harness uses a one-tick elapsed cap throughout.
No offline requests occurred after preload. This checks recovery from
incompatible thermal bytes, not missing ESM modules or graphics support.

Against the [historical sample](../../benchmarks/results/sdk-browser-load-v1-472f117.json),
the identical full module set grew from 194814 to 323922 gzip bytes
(+66.3%). Thermal-only grew from 97125 to 97304 (+0.18%). Subtracting
the thermal path attributes 128929 of 129108 additional bytes to
bindings.js, links.js and linkbytes.js together. The [file inventory](../../benchmarks/results/sdk-load-v1-781c2f6.json)
measures linkbytes.js alone at 219213 gzip bytes in the new build.
Keep distribution review open. The historical sample is unapproved.
The five-file budget cannot certify this eight-file path. Evaluate
separating mechanics bindings by consumer before setting ceilings.

### Bag WASM at 7616be1

The SDK now loads the suspended bag adapter separately from the World
bindings. Keep using initialize() for the synchronous suspendedBag factory.
The typed bindings.js entry still exports both groups. Direct consumers
of the generated links.js glue must switch to bagbridge.js for SuspendedBag
and initialize it with its matching bytes. Prefer the SDK factory.

[Previous startup](../../benchmarks/results/sdk-load-v1-781c2f6.json)
and [new startup](../../benchmarks/results/sdk-load-v1-7616be1.json)
use sdk-load-v1 on Darwin arm64, Node 26.14.0. Each row measures the
sum of individually gzipped modules through the first step.

| Workload | Previous bytes | New bytes |
| --- | ---: | ---: |
| Full thermal | 323922 | 116727 |
| Thermal only | 97304 | 97301 |
| Bag | 323922 | 116727 |
| Empty World | 248690 | 246267 |

[HTTP measurements](../../benchmarks/results/sdk-browser-load-v1-7616be1.json)
match the thermal rows on Chromium, Firefox and WebKit. All six
[offline checks](../../benchmarks/results/sdk-browser-offline-v1-7616be1.json)
passed after preloading the respective graphs. Browser tests exercise
thermal initialization. The bag strike runs in Node.

The entire [distribution before](../../benchmarks/results/sdk-distribution-v1-902f125.json)
and [after](../../benchmarks/results/sdk-distribution-v1-7616be1.json)
grew from 609900 to 639765 individually gzipped bytes (+4.9%).
The split adds another generated bridge and WASM artifact. Use the
complete inventory for vendoring decisions, including embedded and raw
artifacts. Both samples remain unapproved pending consumer review.
