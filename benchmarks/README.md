# PhysZ benchmarks

Run `bun run eval` before `bun run benchmark` from the workspace root. Both scripts use Node.js. A failed evaluation or incorrect benchmark result blocks acceptance.

## Reading the reference sample

The [initial sample](results/js-reference-v1.json) measures heat transfer between independent pairs in a Float64Array. It excludes world allocation, rendering, WebAssembly and data transfer across runtime boundaries.

Each workload uses 10 warm-up batches and 100 measured batches. A batch advances 300 ticks at a simulated 60 Hz. Resets happen outside the timed interval. The reported p50 and p95 describe **batch averages per tick**. Individual ticks can take longer.

Review local `latest.json` before copying it to `results/` under a new name. Preserve earlier versions. Compare matching hardware, runtime, build profile and workload. Never overwrite a baseline to resolve a failure.

## Acceptance criteria by milestone

- **Reference.** The [thermal evaluations](../evals/README.md) cover temperature tolerance, energy drift, temperature ordering, disconnection at tick 120, unequal capacities and invalid inputs.
- **0.** Run the same fixtures on native Rust and WebAssembly. Once the runtime exists, measure individual ticks including commands and state reads. Break down loading, boundary crossings, solver work and rendering. The [budget](budgets.json) targets p95 below 2 ms for 100 pairs on a designated machine. Other environments are informational. This target excludes the current reference harness.
- **1.** Evaluate lifecycle, isolated worlds, same-tick commands, replay and cumulative error. Every new model needs a reference, domain limits, edge cases and a workload before merge.
- **2.** Measure compressed JS and WASM in a clean consumer. Set an absolute byte limit after reviewing the first sample. Block growth above 15% on equivalent builds. Check types, unused modules, repeated initialization and disposal, memory and preset compatibility.
- **3–4.** Replay identical inputs in Basic Science and Orbit at 30, 60 and 120 FPS. Compare screenshots only on matched platforms and browsers. Retain numerical checks for the physics.
- **5.** Automate checks in the designated build environment. Record revision, public machine label, target, versions, settings, sample count and reproducible failures. Require manual review for missing baselines. Keep private traces, personal hostnames and secrets out of artifacts.

## Version history

Schema 2 records the following identifiers in every new report.

- `version` comes from packages/sdk/package.json. Version 0.0.1 is an unpublished workspace revision. The backend field identifies the code actually measured.
- `commit` is the full Git revision. A dirty checkout sets `dirty: true`. For source archives pass the full SHA as BENCH_COMMIT. Without Git, working tree status is unknown and a missing revision is recorded as null.
- `protocol.version` identifies the workload. Increment it when changing the model, inputs, sampling or timing boundaries. Compare only matching protocol versions and pair counts.
- `schemaVersion` identifies the report format independently of the workload.

Archive reviewed clean runs under results/<backend>-v<version>-p<protocol>-<short-sha>.json. Preserve the original js-reference-v1.json as a legacy sample. Its filename alone cannot establish a package version or a measured commit.

## Planned scene assessments

Measure cold and warm single-query latency, batch throughput, peak memory and evidence count for a versioned fixture set. Record model revision, branch and cache state. Compare only matching workloads. Report accuracy and abstentions alongside timings. The thermal tick budget does not apply.

For planned environmental workloads, record catchment count, interval count and profile revision. Measure direct assessments separately from HRLWM reference resolution and report water balance residuals alongside throughput.
