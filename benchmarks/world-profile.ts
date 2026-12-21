import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { flightStep } from "../dist/sdk/bindings.js";
import {
	createWorld,
	type Entity,
	type Simulation,
} from "../dist/sdk/world.js";

const mode = process.argv[2] ?? "flight",
	count = Number(process.argv[3] ?? 4096);
assert.ok(mode === "flight" || mode === "thermal");
assert.ok(Number.isSafeInteger(count) && count > 0 && count % 2 === 0);
const thermal = mode === "thermal",
	hz = 60,
	warmup = 3,
	samples = 30;
const world: Simulation = {
	schemaVersion: 2,
	id: "profile",
	mode: "simulation",
	profile: "earth-vacuum@1",
	clock: { hz, dispatch: "fixed" },
	modules: [
		{ provider: thermal ? "thermal-pairs@1" : "free-flight@1", config: {} },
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
						positionM: [i, 100, 0],
						motion: { linearMps: [1, 1, 0], angularRadps: [0, 1, 0] },
						shape: { kind: "sphere", radiusM: 0.06 },
						massKg: 7.26,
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
for (const [i, body] of bodies.entries()) {
	assert.equal(body.id, String(i));
	assert.equal(body.generation, i + 1);
	if (thermal) {
		const expected = 300 + (i % 2 ? -50 : 50) * Math.exp(-0.2 * seconds);
		assert.ok(Math.abs(body.temperatureK! - expected) < 1e-9);
		continue;
	}
	const scalar = new Float64Array([i, 100, 0, 1, 1, 0, 0, 0, 0, 1, 0, 1, 0]);
	for (let tick = 0; tick < warmup + samples; tick++)
		flightStep(scalar, -9.81, hz);
	const actual = [
		...body.positionM!,
		...body.velocityMps,
		...body.orientation!,
		...body.angularRadps,
	];
	assert.equal(actual.length, 13);
	for (const [k, value] of actual.entries())
		assert.ok(Math.abs(value - scalar[k]) < 1e-12);
	assert.ok(
		Math.abs(actual[1] - (100 + seconds - 4.905 * seconds ** 2)) < 1e-9,
	);
}
app.dispose();
ms.sort((a, b) => a - b);
console.log(
	JSON.stringify({
		protocol: "world-v2-step-v2",
		sha: execFileSync("git", ["rev-parse", "HEAD"], {
			encoding: "utf8",
		}).trim(),
		node: process.version,
		mode,
		count,
		hz,
		warmup,
		samples,
		createMs,
		medianMs: (ms[14] + ms[15]) / 2,
		p95Ms: ms[28],
		processPeakKiB,
		verifiedBodies: bodies.length,
	}),
);
