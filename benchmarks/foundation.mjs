// Run after bun run check. Record raw samples for review, never auto-approve a baseline.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { initialize } from "../dist/sdk/runtime.js";
import { initSync } from "../dist/sdk/bridge.js";
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const input = readFileSync("benchmarks/fixtures/world.json", "utf8");
const start = performance.now();
const runtime = await initialize();
const initMs = performance.now() - start;
const world = runtime.create(input);
const batches = [];
for (let i = 0; i < 31; i++) {
	world.reset();
	const before = performance.now();
	for (let t = 0; t < 300; t++) world.step();
	if (i) batches.push(((performance.now() - before) * 1000) / 300);
}
world.dispose();
batches.sort((a, b) => a - b);
const files = [
	"runtime.js",
	"bridge.js",
	"embedded.js",
	"index.js",
	"preset.js",
];
const gzipBytes = files.reduce(
	(total, f) => total + gzipSync(readFileSync("dist/sdk/" + f)).length,
	0,
);
console.log(
	JSON.stringify(
		{
			schemaVersion: 1,
			version: JSON.parse(readFileSync("package.json")).version,
			commit: git("rev-parse", "HEAD"),
			dirty: !!git("status", "--porcelain", "--untracked-files=no"),
			timestamp: new Date().toISOString(),
			target: process.platform + "-" + process.arch,
			runtime: process.version,
			protocol: "sdk-pair-v1",
			hz: 60,
			pairs: 1,
			ticks: 300,
			warmups: 1,
			samples: batches.length,
			initMs,
			wasmLinearMemoryBytes: initSync().memory.buffer.byteLength,
			gzipBytes,
			files,
			p50Us: batches[14],
			p95Us: batches[28],
			batchMeansUs: batches,
		},
		null,
		2,
	),
);
