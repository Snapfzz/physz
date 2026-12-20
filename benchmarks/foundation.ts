// Run after bun run check. Record raw samples for review, never auto-approve a baseline.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { initSync } from "../dist/sdk/bridge.js";
import { initialize } from "../dist/sdk/runtime.js";

const git = (...args: string[]) =>
	execFileSync("git", args, { encoding: "utf8" }).trim();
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
function workload(pairs: number) {
	const preset = JSON.parse(input);
	const thermal = preset.modules[0];
	const [a, b] = thermal.bodies;
	const [link] = thermal.links;
	thermal.bodies = [];
	thermal.links = [];
	for (let i = 0; i < pairs; i++) {
		thermal.bodies.push({ ...a, id: "a" + i }, { ...b, id: "b" + i });
		thermal.links.push({ ...link, id: "link" + i, from: "a" + i, to: "b" + i });
	}
	const world = runtime.create(JSON.stringify(preset));
	const ticks = [];
	for (let tick = 1; tick <= 1100; tick++) {
		const before = performance.now();
		world.enqueue({
			tick,
			kind: "contact",
			link: "link" + (tick % pairs),
			value: tick % 3 !== 0,
		});
		world.step();
		const state = world.readState();
		const ms = performance.now() - before;
		if (state.tick !== tick || state.temperaturesK.length !== 2 * pairs)
			throw Error("incomplete snapshot");
		if (tick > 100) ticks.push(ms);
	}
	world.dispose();
	ticks.sort((a, b) => a - b);
	return {
		pairs,
		warmupTicks: 100,
		measuredTicks: ticks.length,
		p50Ms: ticks[499],
		p95Ms: ticks[949],
		maxMs: ticks.at(-1),
	};
}
console.log(
	JSON.stringify(
		{
			schemaVersion: 1,
			version: JSON.parse(readFileSync("package.json", "utf8")).version,
			commit: git("rev-parse", "HEAD"),
			dirty: !!git("status", "--porcelain", "--untracked-files=no"),
			timestamp: new Date().toISOString(),
			target: process.platform + "-" + process.arch,
			runtime: process.version,
			protocol: "sdk-pair-v2",
			workloads: [20, 100, 500].map(workload),
			hz: 60,
			pairs: 1,
			ticks: 300,
			warmups: 1,
			samples: batches.length,
			initMs,
			wasmLinearMemoryBytes: initSync({
				module: readFileSync("dist/sdk/bridge_bg.wasm"),
			}).memory.buffer.byteLength,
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
