# Host integration and offline candidate review

## Scope

The thermal candidate remains private. Engineering checks do not authorize publication. The host integrations live in separate repositories and require their respective changes plus the locally built SDK.

| Feature | Requirement | Local revision and evidence |
| --- | --- | --- |
| F16 | HOST-2 | Basic Science 880b266. The energy lesson imports the SDK only with `?lab=thermal`. Chromium checked the rendered English page, static output at 2 s (333.52 and 266.48 K), analytical agreement, live updates, pause, resume and pagehide cleanup. All 260 simulation tests passed using the existing knowledge export. The VM had Lean 4.36, so the 4.37 export was not regenerated. |
| F17 | HOST-3 | Orbit a5fffab. The optional thermal view retains Cannon's clock. Seven tests passed, including a synthetic separation trace and actual static support contacts. Vite built the application. No change to Space Inhabitats. |
| F18 | PERF-1–3 | PhysZ 497af6a. [Candidate report](../../benchmarks/results/sdk-pair-v2-497af6a.json) and [reference](../../benchmarks/results/sdk-pair-v2-f8bcf31.json). The 100-pair p95 includes input and snapshot copies. Gzip refers to the five loaded ESM files. Report memory separately. No absolute memory ceiling has been approved. |
| F19 | REL-1–4 | Same revision. Clean locked build, 34 tests, SDK lifecycle checks, 7,200 parity comparisons, notice generation, two offline installations and removals passed. The reference is provisional and requires review before release. |

## Framework release check

For a framework release including World radiation, run `bun run release:check` after the locked install. After the offline candidate passes, run all four gates in sequence even if one fails. Retain the release-checks-v1 summary with the full log. Require water-rust, water-sdk, solar and review with an empty failed list. The water-only command covers just the first two gates. A nonzero exit blocks acceptance. Preserve the `surfrad-closure-v1` JSON line with the tested commit even on failure. Require all seven distinct site and day combinations, adequate coverage and `accepted: true`. A missing report leaves the review incomplete. Complete the remaining manual reviews and RB-003 before publishing.

## Reproduce

1. In an isolated, clean checkout follow [RB-001](RB-001-check.md). Run `bun install --frozen-lockfile` then `bun run candidate`. Save the final JSON outside the checkout. Reject incomplete reports, p95 at or above the configured 100-pair limit or compressed growth over the configured threshold. Review changes to the file list, workload and machine before accepting comparisons.
2. Copy the generated JavaScript files from dist/sdk with LICENSE and THIRD_PARTY_NOTICES into the Basic Science web/static/vendor/physz or Orbit public/physz directory. Never combine outputs from different revisions. Keep the SDK private. For a public build review all transitive notices, the included WASM glue, the target toolchain and host assets separately.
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

For water property review run `bun run water:check`. If Rust fails, also
run `PHYSZ_REQUIRE_WATER=1 node --test benchmarks/campfire.test.ts` to
record the TypeScript verdict. Release checks stop at the first failure.
To retain solar and review evidence independently after a water failure,
run `node benchmarks/world.ts --require-solar-closure` and
`node benchmarks/requirements.ts --require-review` after the candidate build.
