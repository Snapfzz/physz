import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpus, totalmem } from "node:os";
import { flightStep } from "../dist/sdk/bindings.js";
import {
	createWorld,
	type Entity,
	replayWorld,
	type Simulation,
} from "../dist/sdk/world.js";

const mode = process.argv[2] ?? "flight",
	count = Number(process.argv[3] ?? 4096);
const chain = mode === "chain";
const contact = mode === "contact" || chain;
const width = chain ? 4 : 2;
const groups = count / width;
const maxPairs = count - groups;
assert.ok(mode === "flight" || mode === "thermal" || contact);
assert.ok(Number.isSafeInteger(count) && count > 0 && count % width === 0);
const thermal = mode === "thermal",
	hz = Number(process.argv[4] ?? 60),
	warmup = 3,
	samples = process.argv.includes("--sustained") ? 10 * hz : 30;
assert.ok(Number.isSafeInteger(hz) && hz > 0);
if (contact) assert.ok([30, 60, 120].includes(hz));
const arrival = (i: number) =>
	warmup + Math.floor((Math.floor(i / width) * samples) / groups);
const offset = (i: number) => (i % width) - (width - 1) / 2;
const axialPosition = (i: number, remaining: number) =>
	offset(i) * (1 + (30 * Math.max(remaining, 0)) / hz);
const world: Simulation = {
	schemaVersion: 2,
	id: "profile",
	mode: "simulation",
	profile: "earth-vacuum@1",
	clock: { hz, dispatch: "fixed" },
	modules: [
		contact
			? { provider: "sphere-contact@1", config: { maxPairs } }
			: { provider: thermal ? "thermal-pairs@1" : "free-flight@1", config: {} },
	],
	entities: Array.from(
		{ length: count },
		(_, i): Entity =>
			thermal
				? {
						id: String(i),
						role: "thermal",
						capabilities: ["thermal"],
						thermal: {
							temperatureK: i % 2 ? 250 : 350,
							heatCapacityJPerK: 100,
						},
					}
				: {
						id: String(i),
						role: "dynamic",
						capabilities: ["translation", "rotation"],
						positionM: contact
							? [i - (i % width), 100, axialPosition(i, arrival(i))]
							: [i, 100, 0],
						motion: {
							linearMps: contact ? [0, 1, -30 * offset(i)] : [1, 1, 0],
							angularRadps: [0, 1, 0],
						},
						shape: { kind: "sphere", radiusM: contact ? 0.5 : 0.06 },
						massKg: contact ? 1 : 7.26,
					},
	),
	links: thermal
		? Array.from({ length: count / 2 }, (_, i) => ({
				id: "pair" + i,
				from: String(2 * i),
				to: String(2 * i + 1),
				conductanceWPerK: 10,
			}))
		: [],
};
const start = performance.now();
const app = createWorld(world);
const createMs = performance.now() - start;
const ms: number[] = [];
for (let i = 0; i < warmup + samples; i++) {
	const t = performance.now();
	const frame = app.step();
	const elapsed = performance.now() - t;
	assert.equal(frame.tick, i + 1);
	if (i >= warmup) ms.push(elapsed);
}
// Keep scalar verification out of the timed workload and its memory sample.
const processPeakKiB = process.resourceUsage().maxRSS;
const seconds = (warmup + samples) / hz;
const { bodies } = app.readState().state.entities as {
	bodies: ReturnType<typeof app.read>[];
};
assert.equal(bodies.length, count);
let maxResidual = 0;
for (const [i, body] of bodies.entries()) {
	assert.equal(body.id, String(i));
	assert.equal(body.generation, i + 1);
	if (thermal) {
		const expected = 300 + (i % 2 ? -50 : 50) * Math.exp(-0.2 * seconds);
		maxResidual = Math.max(
			maxResidual,
			Math.abs(body.temperatureK! - expected),
		);
		continue;
	}
	const scalar = new Float64Array([i, 100, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0]);
	for (let tick = 0; tick < warmup + samples; tick++)
		flightStep(scalar, -9.81, hz);
	if (contact) {
		scalar[0] = i - (i % width);
		scalar[2] = offset(i);
		scalar[3] = 0;
	}
	const actual = [
		...body.positionM!,
		...body.velocityMps,
		...body.orientation!,
		...body.angularRadps,
	];
	assert.equal(actual.length, 13);
	for (const [k, value] of actual.entries())
		assert.ok(
			Math.abs(value - scalar[k]) <
				(chain && k === 2 ? 3e-8 : chain && k === 5 ? 3e-9 : 1e-12),
		);
	maxResidual = Math.max(
		maxResidual,
		Math.abs(actual[1] - (100 + seconds - 4.905 * seconds ** 2)),
	);
}
assert.ok(maxResidual < 1e-9);
let checkedTicks = 0,
	maxPositionErrorM = 0,
	maxSpeedErrorMps = 0,
	maxMomentumErrorKgMps = 0;
const replayed = replayWorld(
	world,
	app.recording(),
	contact
		? (frame) => {
				const rows = (frame.state.entities as { bodies: typeof bodies }).bodies;
				assert.equal(rows.length, count);
				assert.equal(frame.tick, ++checkedTicks);
				let momentum = 0;
				for (let i = 0; i < count; i++) {
					const remaining = arrival(i) - frame.tick;
					const dz = Math.abs(
						rows[i].positionM![2] - axialPosition(i, remaining),
					);
					const vz = rows[i].velocityMps[2];
					const dv = Math.abs(vz - (remaining >= 0 ? -30 * offset(i) : 0));
					if (!chain || remaining >= 0) {
						assert.equal(dz, 0);
						assert.equal(dv, 0);
					}
					maxPositionErrorM = Math.max(maxPositionErrorM, dz);
					maxSpeedErrorMps = Math.max(maxSpeedErrorMps, dv);
					momentum += vz * rows[i].massKg!;
					if ((i + 1) % width === 0) {
						maxMomentumErrorKgMps = Math.max(
							maxMomentumErrorKgMps,
							Math.abs(momentum),
						);
						momentum = 0;
					}
				}
			}
		: undefined,
);
if (contact) {
	assert.equal(checkedTicks, samples + warmup);
	assert.ok(
		maxPositionErrorM <= 3e-8 &&
			maxSpeedErrorMps <= 3e-9 &&
			maxMomentumErrorKgMps <= 1e-10,
	);
}
assert.deepEqual(replayed, app.readState());
app.dispose();
assert.equal(ms.length, samples);
ms.sort((a, b) => a - b);
const budgetMs = 1000 / hz;
const overruns = ms.filter((elapsed) => elapsed > budgetMs).length;
const p95Ms = ms[Math.ceil(samples * 0.95) - 1];
assert.equal(p95Ms <= budgetMs, overruns <= Math.floor(samples / 20));
console.log(
	JSON.stringify({
		protocol: "world-v2-step-v3",
		sha: execFileSync("git", ["rev-parse", "HEAD"], {
			encoding: "utf8",
		}).trim(),
		node: process.version,
		platform: process.platform,
		arch: process.arch,
		cpu: cpus()[0]?.model,
		logicalCPUs: cpus().length,
		memoryBytes: totalmem(),
		backend: "WASM",
		resident: count,
		active: count,
		visible: 0,
		thermalPairs: world.links!.length,
		...(contact
			? {
					impactPairs: maxPairs,
					width,
					groups,
					checkedTicks,
					maxPositionErrorM,
					maxSpeedErrorMps,
					maxMomentumErrorKgMps,
				}
			: {}),
		finalReplayMatched: true,
		maxResidual,
		residualUnit: thermal ? "K" : "m",
		mode,
		count,
		hz,
		warmup,
		samples,
		createMs,
		medianMs: (ms[samples / 2 - 1] + ms[samples / 2]) / 2,
		p95Ms,
		p99Ms: ms[Math.ceil(samples * 0.99) - 1],
		maxMs: ms[samples - 1],
		budgetMs,
		overruns,
		processPeakKiB,
		verifiedBodies: bodies.length,
	}),
);
