import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("failed SDK comparison preserves every previous timing report", () => {
	const cwd = mkdtempSync(join(tmpdir(), "physz-timing-"));
	try {
		for (const dir of ["benchmarks", "packages/sdk", "dist/sdk"])
			mkdirSync(join(cwd, dir), { recursive: true });
		for (const file of [
			"benchmarks/run.ts",
			"benchmarks/thermal.ts",
			"benchmarks/water-reference.ts",
			"benchmarks/budgets.json",
			"packages/sdk/package.json",
		])
			copyFileSync(file, join(cwd, file));
		const reports = [
			"benchmarks/latest.json",
			"benchmarks/campfire-latest.json",
			"dist/water-sdk-latest.json",
		];
		for (const file of reports) writeFileSync(join(cwd, file), "prior");
		// Inject a stuck sample in an isolated TypeScript runtime.
		const runner = join(cwd, "benchmarks/run.ts");
		writeFileSync(
			runner,
			readFileSync(runner, "utf8").replace("sdk/runtime.js", "sdk/runtime.ts"),
		);
		writeFileSync(
			join(cwd, "dist/sdk/runtime.ts"),
			"export const initializeThermal = () => ({sample: (state: unknown) => state});",
		);
		const result = spawnSync(
			process.execPath,
			["benchmarks/run.ts", "--water-sdk"],
			{ cwd, encoding: "utf8" },
		);
		assert.equal(result.status, 1);
		assert.match(result.stderr, /water@1 drift at tick 1 in c/);
		assert.doesNotMatch(result.stdout, /p50BatchMean/);
		for (const file of reports)
			assert.equal(readFileSync(join(cwd, file), "utf8"), "prior");
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});
