# RB-001 · Validate a change

Use an isolated checkout containing the proposed change and both lockfiles. Follow the workspace environment rules in AGENTS.md. Record revision and tool versions.

Between releases run the [targeted checks](#targeted-checks) that match the change ([ADR-008](../adrs/ADR-008-targeted-checks.md)) and step 4. The numbered steps as a whole are the full check for a release.

1. Run `bun install --frozen-lockfile`. Stop on lockfile drift and review manifest changes.
2. Run `bun run check`. This builds Rust, checks SDK types, runs formatting checks, Clippy, Biome, Rust tests and the TypeScript reference evaluations. Use `bun run format` in a working copy and review its diff before accepting edits.
3. Inspect benchmarks/latest.json and benchmarks/campfire-latest.json from the combined check per benchmarks/README.md. Keep historical samples immutable. For playground changes open dist/playground.html at 375 and 1280 px, check the initial readings, step through boiling, cut power, run to dry after restoring power and reset.
4. Verify CLAUDE.md resolves to AGENTS.md and run `git diff --check`. Include changed behavior, limits and results in review.
5. If a regression appears, reproduce using the same scenario and toolchain on the last accepted revision. Revert the offending commit on a new branch, restore matching lockfiles and repeat checks. Never reset shared history.

6. For changes to thermal physics or replay, run [cross-runtime replay](../../benchmarks/README.md#cross-runtime-replay) after the workspace checks. Require both target traces and a passing verdict. Verify missing-browser handling with an invalid CHROME_BIN, then restore the passing report.
7. Open dist/elements.html with WebGL 2. Check Fire at zero and positive power, then switch to Water. At 5,000 W and 60× verify boiling and mass loss. Reset and return to Fire. Its energy should persist. Repeat at 375 px and check the console for shader errors.

## Targeted checks

Format, lint and type-check what you touched: `cargo clippy -p <crate> --all-targets -- -D warnings`, `biome check <files>`, `tsc -p tsconfig.json`. Then pick every row that matches.

| Changed | Run |
|---|---|
| A Rust crate | `cargo test -p <crate>`, and the host rows below only if its interface or results changed |
| Packed kernels in core | `cargo test -p physz-core`, `node benchmarks/kernels.ts`, `bun run native` |
| C ABI | `bun run native` |
| SDK or playground TypeScript | `node benchmarks/ownership.ts`, `bun run sdk`, the benchmark named after the module: `environment`, `evidence`, `scene`, `cloth`, `world`, `sdk` or `framework` |
| A playground page | `bun run playground` and the browser check for that page. For a module that `valley.ts`, `splash.ts` or `world.ts` imports, also `node benchmarks/valley-rain.ts`, which loads them without a page |
| A module several pages draw with, such as `flora.ts`, `fire.ts`, `surfaces.ts` or `loading.ts` | The browser checks of every page that imports it: `valley.ts`, `cape-browser.ts`, `surface.ts` and `visual.ts` |
| `gpu.ts`, `wgsl.ts` or a shader of the forest | `bun test ./benchmarks/wgsl.test.ts`, then the forest with WebGPU and with `navigator.gpu` hidden, next to the old build ([how](../memory/photoreal-pages.md#2026-12-29--one-glsl-source-drawn-by-webgpu)) |
| One engine adapter | That engine only: `bun run unity`, `bun run godot` or `bun run unreal:adapter` |
| The Godot yard | `bash benchmarks/godot/run.sh scene <folder>`, then look at the twelve frames and search the log for `SHADER ERROR`: a shader that fails to compile still leaves frames. It is a picture, not a check of values |
| The Unity yard | `bun benchmarks/unity.ts scene <folder>` with `UNITY_EDITOR` set, then look at the twelve frames. The run stops on a shader error |
| What either yard feeds to a kernel | Both yards, then compare their `PHYSZ_SCENE` lines with `diff`. They must be identical: a difference near 1e-7 means that a host rounded an input to single precision |
| Thermal physics or replay | `bun run parity` |
| The forest universe | `cargo test --release -p physz-replay --features instruments --test forest --test climate --test wind --test wood`, `bun run native`, then `bun run sdk` and `node benchmarks/forest.ts`. After a change of sun, air or leaves also the two long tests of `climate`, about 8 minutes each: add `a_day -- --ignored --nocapture` and `no_mist -- --ignored --nocapture`, with `AIR=8` and `AIR=16`. After a change of the laws or of the description write the morning anew: `cargo test --release -p physz-replay --test climate makes_the_morning -- --ignored`, then the digest that `same_bits_in_every_build` prints |
| MODELS, PLAN or SRS | `node benchmarks/requirements.ts` |

List the checks you ran and the relevant ones you skipped in the commit or pull request.
