import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { advance } from "../packages/playground/model.ts";
import { pairStep } from "./thermal.ts";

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

writeFileSync(
	new URL("latest.json", import.meta.url),
	JSON.stringify({ ...report, results }, null, 2) + "\n",
);
console.table(results);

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
console.log("Campfire", campfire.results);
writeFileSync(
	new URL("campfire-latest.json", import.meta.url),
	JSON.stringify(campfire, null, 2) + "\n",
);
