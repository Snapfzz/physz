# RB-001 · Validate a change

Use an isolated checkout containing the proposed change and both lockfiles. Follow the workspace environment rules in AGENTS.md. Record revision and tool versions.

1. Run `bun install --frozen-lockfile`. Stop on lockfile drift and review manifest changes.
2. Run `bun run check`. This builds Rust, checks SDK types, runs formatting checks, Clippy, Biome, Rust tests and the TypeScript reference evaluations. Use `bun run format` in a working copy and review its diff before accepting edits.
3. Inspect benchmarks/latest.json and benchmarks/campfire-latest.json from the combined check per benchmarks/README.md. Keep historical samples immutable. For playground changes open dist/playground.html at 375 and 1280 px, check the initial readings, step through boiling, cut power, run to dry after restoring power and reset.
4. Verify CLAUDE.md resolves to AGENTS.md and run `git diff --check`. Include changed behavior, limits and results in review.
5. If a regression appears, reproduce using the same scenario and toolchain on the last accepted revision. Revert the offending commit on a new branch, restore matching lockfiles and repeat checks. Never reset shared history.

6. For changes to thermal physics or replay, run [cross-runtime replay](../../benchmarks/README.md#cross-runtime-replay) after the workspace checks. Require both target traces and a passing verdict. Verify missing-browser handling with an invalid CHROME_BIN, then restore the passing report.
7. Open dist/elements.html with WebGL 2. Check Fire at zero and positive power, then switch to Water. At 5,000 W and 60× verify boiling and mass loss. Reset and return to Fire. Its energy should persist. Repeat at 375 px and check the console for shader errors.
