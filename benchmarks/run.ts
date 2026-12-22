import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { pairStep } from "./thermal.ts";
import { advance, campfireV2 } from "./water-reference.ts";

const root = new URL("../", import.meta.url);
const { version } = JSON.parse(
	readFileSync(new URL("packages/sdk/package.json", root), "utf8"),
);
const git = (...args: string[]) =>
	execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();
const checkout = existsSync(new URL(".git", root));
const commit = checkout
	? git("rev-parse", "HEAD")
	: process.env.BENCH_COMMIT || null;
if (commit && !/^[0-9a-f]{40}$/.test(commit))
	throw Error("Expected a full Git SHA");
const dirty = checkout ? Boolean(git("status", "--porcelain")) : null;
const protocol = { version: 1, hz: 60, ticks: 300, warmup: 10, samples: 100 };
const { hz, ticks, warmup, samples: count } = protocol;
const report = {
	schemaVersion: 2,
	version,
	commit,
	dirty,
	protocol,
	backend: "js-reference",
	node: process.version,
	os: process.platform,
	arch: process.arch,
	date: new Date().toISOString(),
};
console.log(
	"PhysZ",
	version,
	report.backend,
	"protocol",
	protocol.version,
	commit ?? "unknown revision",
	dirty === null ? "(unverified tree)" : dirty ? "(dirty)" : "(clean)",
);
const budgets = JSON.parse(
	readFileSync(new URL("budgets.json", import.meta.url), "utf8"),
);
const step = pairStep(100, 100, 10, 1 / hz);
const results = [20, budgets.referencePairs, 500].map((pairs) => {
	const t = new Float64Array(2 * pairs);
	const samples = [];
	for (let run = 0; run < warmup + count; run++) {
		for (let i = 0; i < t.length; i++) t[i] = i % 2 ? 250 : 350;
		const start = performance.now();
		for (let tick = 0; tick < ticks; tick++) step(t);
		const ms = (performance.now() - start) / ticks;
		if (!(Math.abs(t[t.length - 2] - 318.393972) <= 0.01))
			throw Error("Incorrect benchmark result");
		if (run >= warmup) samples.push(ms);
	}
	samples.sort((a, b) => a - b);
	return {
		pairs,
		p50BatchMeanMsPerTick: samples[Math.ceil(count * 0.5) - 1],
		p95BatchMeanMsPerTick: samples[Math.ceil(count * 0.95) - 1],
	};
});

// Independent workload and protocol so the historical pair series stays comparable.
const times = [];
const steps = 600;
for (let i = 0; i < warmup + count; i++) {
	let state = { kg: 1, c: 20 };
	const start = performance.now();
	for (let j = 0; j < steps; j++) state = advance(state, 2400, 20, 1);
	const ms = (performance.now() - start) / steps;
	const expected = 1 - ((steps - 836.8 * Math.log(1.2)) * 2000) / 2256000;
	if (state.c !== 100 || !(Math.abs(state.kg - expected) < 1e-9))
		throw Error("Campfire drift");
	if (i >= warmup) times.push(ms);
}
times.sort((a, b) => a - b);
const campfire = {
	...report,
	backend: "js-campfire",
	protocol: {
		version: 1,
		steps,
		dtSeconds: 1,
		warmup,
		samples: count,
		kg: 1,
		startC: 20,
		airC: 20,
		watts: 2400,
	},
	results: [
		{
			p50BatchMeanMsPerStep: times[Math.ceil(count * 0.5) - 1],
			p95BatchMeanMsPerStep: times[Math.ceil(count * 0.95) - 1],
		},
	],
};
if (process.argv.includes("--water-sdk")) {
	const { initializeThermal } = await import("../dist/sdk/runtime.js");
	const sdk = await initializeThermal();
	const profiles = ["water@1", "water@2"] as const;
	const batches = { "water@1": [] as number[], "water@2": [] as number[] };
	const initial = { kg: 1, c: 20 };
	const endpoints = profiles.map((profile) => {
		let expected = initial;
		let actual = initial;
		for (let tick = 1; tick <= steps; tick++) {
			expected =
				profile === "water@1"
					? advance(expected, 2400, 20, 1)
					: campfireV2(expected, 2400);
			actual = sdk.sample(actual, 2400, 20, 1, profile);
			for (const key of ["kg", "c"] as const) {
				const tolerance = 1e-9 + 1e-12 * Math.abs(expected[key]);
				if (!(Math.abs(actual[key] - expected[key]) <= tolerance))
					throw Error(`${profile} drift at tick ${tick} in ${key}`);
			}
		}
		return actual;
	});
	for (let i = 0; i < warmup + count; i++) {
		for (const index of i % 2 ? [1, 0] : [0, 1]) {
			const profile = profiles[index];
			let state = initial;
			const start = performance.now();
			for (let j = 0; j < steps; j++)
				state = sdk.sample(state, 2400, 20, 1, profile);
			const ms = (performance.now() - start) / steps;
			if (state.c !== endpoints[index].c || state.kg !== endpoints[index].kg)
				throw Error(profile + " endpoint drift");
			if (i >= warmup) batches[profile].push(ms);
		}
	}
	const results = profiles.map((profile) => {
		const raw = batches[profile];
		const sorted = [...raw].sort((a, b) => a - b);
		return {
			profile,
			p50BatchMeanMsPerStep: sorted[Math.ceil(count * 0.5) - 1],
			p95BatchMeanMsPerStep: sorted[Math.ceil(count * 0.95) - 1],
			batchMeansMsPerStep: raw,
		};
	});
	writeFileSync(
		"dist/water-sdk-latest.json",
		JSON.stringify({ ...campfire, backend: "node-wasm-water", results }),
	);
}

// Publish only after every requested workload has passed its correctness checks.
writeFileSync(
	new URL("latest.json", import.meta.url),
	JSON.stringify({ ...report, results }, null, 2) + "\n",
);
console.table(results);

console.log("Campfire", campfire.results);
writeFileSync(
	new URL("campfire-latest.json", import.meta.url),
	JSON.stringify(campfire, null, 2) + "\n",
);
