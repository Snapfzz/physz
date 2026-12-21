import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createApplication } from "../dist/sdk/application.js";
import {
	fabricPose,
	fabricProfile,
	fabricSystem,
	panel,
} from "../dist/sdk/cloth.js";

const git = (...args: string[]) =>
	execFileSync("git", args, { encoding: "utf8" }).trim();
const sha = git("rev-parse", "HEAD");
assert.equal(git("status", "--porcelain"), "");
const hz = 60,
	warmup = 30,
	ticks = 600;
const wind = [0, 2, -2, 0];
const workloads = [];
for (const n of [17, 33, 65]) {
	const mesh = panel(n, n, "cotton", 1 / (n - 1));
	const plugin = fabricSystem(mesh);
	const app = createApplication(hz, [plugin]);
	const pins = mesh.pins.map((i) => mesh.positions[i]);
	const samplesMs: number[] = [];
	let pinErrorM = 0,
		maxStrain = 0;
	function run(count: number) {
		for (let tick = 1; tick <= count; tick++) {
			const start = performance.now();
			if ((tick - 1) % 150 === 0)
				app.enqueue({
					tick,
					target: "cloth",
					value: fabricPose({
						pins,
						sphere: null,
						windMps: [0, 0, wind[Math.floor((tick - 1) / 150)]],
					}),
				});
			const frame = app.step();
			const state = frame.state.cloth as {
				pinErrorM: number;
				maxStrain: number;
			};
			samplesMs.push(performance.now() - start);
			assert.equal(frame.tick, tick);
			pinErrorM = Math.max(pinErrorM, state.pinErrorM);
			maxStrain = Math.max(maxStrain, state.maxStrain);
		}
	}
	run(warmup);
	app.reset();
	samplesMs.length = 0;
	pinErrorM = maxStrain = 0;
	run(ticks);
	app.dispose();
	assert.ok(pinErrorM < 1e-10 && Number.isFinite(maxStrain));
	const sorted = [...samplesMs].sort((a, b) => a - b);
	workloads.push({
		n,
		provider: plugin.revision,
		substeps: mesh.substeps,
		thicknessM: mesh.thicknessM,
		gravityMps2: mesh.gravityMps2,
		pinErrorM,
		maxStrain,
		p95Ms: sorted[Math.ceil(ticks * 0.95) - 1],
		samplesMs,
	});
	console.error(n, workloads.at(-1)?.p95Ms);
}
assert.equal(git("rev-parse", "HEAD"), sha);
assert.equal(git("status", "--porcelain"), "");
console.log(
	JSON.stringify({
		protocol: "cloth-panel-v1",
		schema: 1,
		version: JSON.parse(
			execFileSync("git", ["show", "HEAD:package.json"], { encoding: "utf8" }),
		).version,
		sha,
		dirty: false,
		timestamp: new Date().toISOString(),
		target: process.platform + "-" + process.arch,
		runtime: process.version,
		hz,
		ticks,
		warmup,
		windZEvery150TicksMps: wind,
		material: fabricProfile("cotton"),
		workloads,
	}),
);
