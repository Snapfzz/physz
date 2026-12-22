import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
	createApplication,
	type Frame,
	verifyReplay,
} from "../dist/sdk/application.js";
import {
	clothExposure,
	clothFaceBatch,
	clothFaces,
	clothMass,
	clothMoisture,
	clothPredict,
	clothProject,
	clothReach,
	clothVelocity,
	contactFriction,
	createClothWorld,
	faceSweep,
	surfaceDepth,
	sweepRadius,
	sweepSphere,
} from "../dist/sdk/bindings.js";
import {
	cape,
	fabricPose,
	fabricProfile,
	fabricSystem,
	fireExposure,
	moisture,
	type Pattern,
	type Pose,
	panel,
} from "../dist/sdk/cloth.js";

for (const key of ["cotton", "silk", "denim", "leather"] as const) {
	const m = panel(3, 3, key, 0.1);
	const app = createApplication(60, [fabricSystem(m)]);
	assert.ok(
		Math.abs(
			(app.readState().state.cloth as { dryKg: number }).dryKg -
				0.04 * fabricProfile(key).kgPerM2,
		) < 1e-10,
	);
	app.dispose();
}
const mesh = panel(5, 6, "cotton");
for (const bad of [
	{ pins: [100] },
	{ positions: [new Array(3), ...mesh.positions.slice(1)] },
	{ seams: [[1, 1]] },
	{ triangles: [[0, 0, 1]] },
	{ thicknessM: 0 },
	{ substeps: 0 },
	{ fabric: "unknown" },
]) {
	assert.throws(() => fabricSystem({ ...mesh, ...bad } as Pattern));
}
const drop = createApplication(60, [fabricSystem({ ...mesh, pins: [] })]);
const state = (frame: Frame) =>
	frame.state.cloth as {
		positions: number[][];
		pinErrorM: number;
		maxStrain: number;
		seamGapM: number;
		penetrationM: number;
		surfacePenetrationM: number;
		airKnown: boolean;
		wetKg: number;
		dryKg: number;
		water: ReturnType<typeof moisture>;
	};
assert.equal(state(drop.readState()).airKnown, false);
/** Travel of a free cotton sheet in one 60 Hz tick, four steps per substep. */
function travel(substeps: number, mps2: (speed: number) => number, speed = 0) {
	const steps = 4 * substeps;
	const h = 1 / 60 / steps;
	const damping = Math.exp(-fabricProfile("cotton").dampingPerS * h);
	let metres = 0;
	for (let step = 0; step < steps; step++) {
		speed += mps2(speed) * h;
		metres += speed * h;
		speed *= damping;
	}
	return { metres, speed };
}
assert.ok(
	Math.abs(
		state(drop.step()).positions[0][1] - (1.6 - travel(3, () => 9.81).metres),
	) < 1e-12,
);
drop.dispose();
// A uniform normal load translates a free planar sheet without stretching it.
for (const n of [3, 17, 33, 65]) {
	const sheet = {
		...panel(n, n, "cotton", 1 / (n - 1)),
		pins: [],
		gravityMps2: 0,
		substeps: 1,
	};
	const free = createApplication(60, [fabricSystem(sheet)]);
	free.enqueue({
		tick: 1,
		target: "cloth",
		value: fabricPose({ pins: [], sphere: null, windMps: [0, 0, 2] }),
	});
	const result = state(free.step());
	const { metres: displacement } = travel(
		1,
		(speed) => (0.6 * (2 - speed) ** 2) / 0.18,
	);
	for (const p of result.positions)
		assert.ok(Math.abs(p[2] - displacement) < 1e-12);
	assert.ok(result.maxStrain < 1e-10);
	free.dispose();
}
function run(m: Pattern, wind: number, move: boolean) {
	const factory = () => createApplication(60, [fabricSystem(m)]);
	const app = factory();
	const frames: Frame[] = [];
	const stepMs: number[] = [];
	const start = performance.now();
	for (let tick = 1; tick <= 60; tick++) {
		const t = move ? Math.max(0, tick - 15) / 45 : 0;
		const pose: Pose = {
			windMps: [0, 0, wind],
			pins: m.pins.map((i) => {
				const [x, y, z] = m.positions[i];
				return [
					x * Math.cos(t) + t * 0.1,
					y + 0.02 * Math.sin(10 * t),
					z + x * Math.sin(t),
				];
			}),
			sphere: move ? { center: [t * 0.1, 1.15, -0.16], radiusM: 0.19 } : null,
		};
		app.enqueue({ tick, target: "cloth", value: fabricPose(pose) });
		const before = performance.now();
		frames.push(app.step());
		stepMs.push(performance.now() - before);
	}
	const elapsedMs = performance.now() - start;
	const last = state(app.readState());
	assert.ok(
		frames.every(
			(f) => state(f).pinErrorM < 1e-10 && state(f).penetrationM < 1e-6,
		),
	);
	assert.ok(last.maxStrain < 1);
	if (move) {
		assert.ok(last.seamGapM < 0.01);
		const peak = (
			key: "seamGapM" | "pinErrorM" | "penetrationM" | "maxStrain",
		) => Math.max(...frames.map((f) => state(f)[key]));
		const peakGap = peak("seamGapM");
		assert.ok(Number.isFinite(peakGap) && Number.isFinite(peak("maxStrain")));
		console.log(
			JSON.stringify({
				protocol: "cape-cost-v2",
				traceSha256: createHash("sha256")
					.update(JSON.stringify(frames.map(state)))
					.digest("hex"),
				substeps: m.substeps,
				elapsedMs,
				peakGap,
				peakStrain: peak("maxStrain"),
				pinErrorM: peak("pinErrorM"),
				penetrationM: peak("penetrationM"),
				p95StepMs: [...stepMs].sort((a, b) => a - b)[56],
				stepMs,
			}),
		);
	}
	verifyReplay(factory, app.recording(), frames);
	const triangles = m.triangles
		.map(([a, b, c]): [number, number, number] => [b, c, a])
		.reverse();
	const original = structuredClone(triangles);
	verifyReplay(
		() => createApplication(60, [fabricSystem({ ...m, triangles })]),
		app.recording(),
		frames,
	);
	assert.deepEqual(triangles, original);
	app.dispose();
	return last.positions.at(-1)![2];
}
assert.equal(run(mesh, 0, false), 0);
assert.ok(run(mesh, 2, false) > 0);
assert.ok(run(mesh, -2, false) < 0);
run(cape("denim"), 1, true);
function capePoses(substeps: number, projectSphereSurface: boolean) {
	const pattern = {
		...cape("denim"),
		substeps,
		...(projectSphereSurface ? { projectSphereSurface } : {}),
	};
	const factory = () => createApplication(60, [fabricSystem(pattern)]);
	const app = factory();
	const frames: Frame[] = [];
	const stages = [];
	for (const pose of ["stand", "walk", "turn"]) {
		const samples = [];
		for (let i = 1; i <= 60; i++) {
			const t = i / 60;
			const walk = pose === "stand" ? 0 : pose === "walk" ? t : 1;
			const yaw = pose === "turn" ? (Math.PI / 2) * t : 0;
			const x = 0.6 * walk;
			const y = 0.02 * Math.sin(4 * Math.PI * walk);
			const c = Math.cos(yaw);
			const s = Math.sin(yaw);
			const value = fabricPose({
				windMps: [0, 0, 0],
				pins: pattern.pins.map((index) => {
					const [u, v, z] = pattern.positions[index];
					return [x + c * u - s * z, y + v, s * u + c * z];
				}),
				sphere: { center: [x + 0.16 * s, 1.15 + y, -0.16 * c], radiusM: 0.19 },
			});
			app.enqueue({ tick: frames.length + 1, target: "cloth", value });
			const frame = app.step();
			frames.push(frame);
			const sample = state(frame);
			const gap = Math.max(
				...pattern.seams.map(([a, b]) =>
					Math.hypot(
						...sample.positions[a].map((v, k) => v - sample.positions[b][k]),
					),
				),
			);
			assert(Math.abs(gap - sample.seamGapM) < 1e-12);
			if (projectSphereSurface) assert(sample.surfacePenetrationM <= 1e-6);
			assert(sample.pinErrorM < 1e-10 && sample.penetrationM < 1e-6);
			assert(sample.surfacePenetrationM + 1e-12 >= sample.penetrationM);
			samples.push(sample);
		}
		stages.push({
			pose,
			seamGapM: Math.max(...samples.map((r) => r.seamGapM)),
			pinErrorM: Math.max(...samples.map((r) => r.pinErrorM)),
			penetrationM: Math.max(...samples.map((r) => r.penetrationM)),
			surfacePenetrationM: Math.max(
				...samples.map((r) => r.surfacePenetrationM),
			),
			clippedTicks: samples.filter((r) => r.surfacePenetrationM > 1e-6).length,
		});
	}
	verifyReplay(factory, app.recording(), frames);
	app.dispose();
	console.log(
		JSON.stringify({
			protocol: projectSphereSurface ? "cape-poses-v2" : "cape-poses-v1",
			substeps,
			stages,
		}),
	);
}
for (const n of process.argv.includes("--cape-poses") ? [3, 6, 12] : [3]) {
	capePoses(n, false);
	capePoses(n, true);
}
if (process.argv.includes("--cape-balanced")) {
	for (const substeps of [6, 12, 3, 6, 12, 6, 12, 3, 12, 3, 6])
		run({ ...cape("denim"), substeps }, 1, true);
} else if (process.argv.includes("--cape-cost")) {
	for (const substeps of [6, 12]) run({ ...cape("denim"), substeps }, 1, true);
}
assert.deepEqual(
	[...clothMoisture(new Float64Array([0.5, 1, 0.25, 20, 1, 835360]))],
	[0.25, 0.25, 0.25, 0.75, 100, 0],
);
assert.throws(() => clothMoisture(new Float64Array(5)));
const wet = moisture("cotton", 1, 0, 20, { rainKg: 1, heatJ: 0 });
assert.equal(wet.runoffKg, 0.35);
const dry = moisture("cotton", 1, wet.retainedKg, 20, {
	rainKg: 0,
	heatJ: 80 * (1300 + 4184 * 0.65) + 0.65 * 2256000,
});
assert.ok(dry.retainedKg < 1e-10 && Math.abs(dry.unusedJ) < 1e-8);
assert.deepEqual(
	[...clothExposure(new Float64Array([1500, 10, 0, 5, 3000, 10]))],
	[15000, 15000, 45000],
);
assert.throws(() => clothExposure(new Float64Array([1, 2, 3])));
for (const fabric of ["cotton", "silk", "denim", "leather"] as const) {
	const result = fireExposure(fabric, 1500, 30);
	assert.equal(result.exposureJPerM2, 45000);
	assert.equal(result.ignition, "unsupported");
	assert.equal(result.damage, "unsupported");
	assert.throws(() => fireExposure(fabric, Number.MAX_VALUE, 2));
}

const makeWet = () => createApplication(60, [fabricSystem(mesh)]);
const soaked = makeWet();
const mass = state(soaked.readState()).dryKg;
const capacity = mass * 0.65;
const energy = 80 * (1300 * mass + 4184 * capacity) + capacity * 0.5 * 2256000;
function expose(rainKg: number, heatJ: number) {
	soaked.enqueue({
		tick: 1,
		target: "cloth",
		value: fabricPose({
			pins: mesh.pins.map((i) => mesh.positions[i]),
			windMps: null,
			sphere: null,
			exposure: { rainKg, heatJ },
		}),
	});
}
expose(0, energy);
expose(capacity * 2, 0);
const trace = [soaked.step(), soaked.step()];
const first = state(trace[0]),
	second = state(trace[1]);
assert.equal(first.water.absorbedKg, capacity);
assert.equal(first.water.runoffKg, capacity);
assert.ok(Math.abs(first.water.evaporatedKg - capacity / 2) < 1e-12);
assert.ok(Math.abs(first.wetKg - mass - capacity / 2) < 1e-12);
assert.equal(second.wetKg, first.wetKg);
assert.deepEqual(second.water, {
	...first.water,
	absorbedKg: 0,
	runoffKg: 0,
	evaporatedKg: 0,
	unusedJ: 0,
});
verifyReplay(makeWet, soaked.recording(), trace);
soaked.dispose();
assert.throws(() =>
	moisture("cotton", Number.MAX_VALUE, 0, 20, { rainKg: 0, heatJ: 1 }),
);

const overlap: Pattern = {
	...panel(2, 2, "cotton"),
	positions: [
		[0, 0, 0],
		[1, 0, 0],
		[0, 1, 0],
		[0, 0, 0],
		[1, 0, 0],
		[0, 1, 0],
	],
	triangles: [
		[0, 1, 2],
		[3, 4, 5],
	],
	pins: [],
	gravityMps2: 0,
};
// Both samples open a zero-length constraint by 5 cm. Only one is sewn.
for (const sewn of [false, true]) {
	const pattern: Pattern = sewn
		? { ...overlap, seams: [[0, 3]] }
		: {
				...overlap,
				positions: overlap.positions.slice(0, 4),
				triangles: [
					[0, 1, 2],
					[3, 2, 1],
				],
			};
	pattern.pins = pattern.positions.map((_, i) => i);
	const app = createApplication(60, [fabricSystem(pattern)]);
	const pins = structuredClone(pattern.positions);
	pins[3][2] = 0.05;
	app.enqueue({
		tick: 1,
		target: "cloth",
		value: fabricPose({ pins, windMps: null, sphere: null }),
	});
	const result = state(app.step());
	assert.ok(result.pinErrorM < 1e-12);
	assert.ok(Math.abs(result.seamGapM - (sewn ? 0.05 : 0)) < 1e-12);
	app.dispose();
}
const fold = createApplication(60, [fabricSystem(overlap)]);
const depth = (f: Frame) =>
	(f.state.cloth as { selfPenetrationM: number }).selfPenetrationM;
assert.ok(depth(fold.readState()) > 0);
assert.ok(depth(fold.step()) < 1e-8);
fold.dispose();

const pinned = overlap.positions.map((_, i) => i);
const fixed = createApplication(60, [
	fabricSystem({ ...overlap, pins: pinned }),
]);
for (const tick of [1, 2, 3]) {
	fixed.enqueue({
		tick,
		target: "cloth",
		value: fabricPose({
			pins: overlap.positions,
			windMps: null,
			sphere: tick < 3 ? { center: [0, 0, 0], radiusM: 0.1 } : null,
		}),
	});
	const contact = fixed.step().state.cloth as {
		sphereOverlapSeconds: number;
		selfOverlapSeconds: number;
		overlapSeconds: number;
	};
	assert.equal(contact.sphereOverlapSeconds, tick < 3 ? tick / 60 : 0);
	assert.equal(contact.selfOverlapSeconds, tick / 60);
	assert.equal(contact.overlapSeconds, tick / 60);
}
// Move two pinned layers across a negative cell boundary.
for (const [index, gap] of [0.015, 0.02, 0.025, 0.01].entries()) {
	const pins = overlap.positions.map(
		([x, y], i) =>
			[x, y, -0.02 + ((i < 3 ? -1 : 1) * gap) / 2] as [number, number, number],
	);
	fixed.enqueue({
		tick: 4 + index,
		target: "cloth",
		value: fabricPose({ pins, windMps: null, sphere: null }),
	});
	const frame = fixed.step();
	assert.ok(Math.abs(depth(frame) - Math.max(0, 0.02 - gap)) < 1e-12);
	const duration = (frame.state.cloth as { selfOverlapSeconds: number })
		.selfOverlapSeconds;
	assert.equal(duration, [4, 0, 0, 1][index] / 60);
}
fixed.dispose();
// The small triangle lies over the interior of the large one. No vertex pair touches.
const layers: Pattern = {
	...overlap,
	measureSelfSurface: true,
	pins: pinned,
	positions: [
		[0, 0, 0],
		[1, 0, 0],
		[0, 1, 0],
		[0.2, 0.2, 0.01],
		[0.4, 0.2, 0.01],
		[0.2, 0.4, 0.01],
	],
};
const layerFactory = () => createApplication(60, [fabricSystem(layers)]);
const layerApp = layerFactory();
const layerFrames: Frame[] = [];
for (const [i, gap] of [0.01, 0.015, 0.02, 0.03, -0.01].entries()) {
	const pins = structuredClone(layers.positions);
	for (const p of pins.slice(3)) p[2] = gap;
	layerApp.enqueue({
		tick: i + 1,
		target: "cloth",
		value: fabricPose({ pins, windMps: null, sphere: null }),
	});
	const frame = layerApp.step();
	layerFrames.push(frame);
	const s = frame.state.cloth as {
		selfSurfacePenetrationM: number;
		selfSurfaceOverlapSeconds: number;
		overlapSeconds: number;
	};
	assert.equal(depth(frame), 0);
	assert.ok(
		Math.abs(s.selfSurfacePenetrationM - Math.max(0, 0.02 - Math.abs(gap))) <
			1e-12,
	);
	assert.equal(s.selfSurfaceOverlapSeconds, [1, 2, 0, 0, 1][i] / 60);
	assert.equal(s.overlapSeconds, s.selfSurfaceOverlapSeconds);
}
verifyReplay(layerFactory, layerApp.recording(), layerFrames);
layerApp.dispose();
const adjacentLayer = createApplication(60, [
	fabricSystem({
		...layers,
		seams: [
			[0, 3],
			[1, 4],
			[2, 5],
		],
	}),
]);
assert.equal(
	(adjacentLayer.readState().state.cloth as { selfSurfacePenetrationM: number })
		.selfSurfacePenetrationM,
	0,
);
adjacentLayer.dispose();
const edgeLayer = structuredClone(layers);
for (const p of edgeLayer.positions.slice(3)) p[0] -= 0.41;
const edgeApp = createApplication(60, [fabricSystem(edgeLayer)]);
const edgeInitial = edgeApp.readState().state.cloth as {
	selfSurfacePenetrationM: number;
};
assert.ok(
	Math.abs(
		edgeInitial.selfSurfacePenetrationM - (0.02 - Math.hypot(0.01, 0.01)),
	) < 1e-12,
);
edgeApp.dispose();
const legacy = createApplication(60, [
	fabricSystem({ ...layers, measureSelfSurface: false }),
]);
assert.equal(
	Object.hasOwn(
		legacy.readState().state.cloth as object,
		"selfSurfacePenetrationM",
	),
	false,
);
legacy.dispose();
// At 35 mm the second plane is initially clear by 2 mm. The first
// correction moves the tip 4 mm inside its clearance.
for (const initialY of [0.02, 0.035])
	for (const shift of [0, 0.125])
		for (const reverse of [false, true]) {
			const first: Pattern["positions"] = [
				[0, -1, -1],
				[0, 1, -1],
				[0, 0, 1],
			];
			const second: Pattern["positions"] = [
				[-0.8, -0.6, -1],
				[0.8, 0.6, -1],
				[0, 0, 1],
			];
			const wedge: Pattern = {
				...layers,
				sweepPinnedFaces: "rounded",
				substeps: 1,
				positions: [
					...(reverse ? second : first),
					...(reverse ? first : second),
					[0.01 + shift, initialY + 2 * shift, 0],
					[0.2, 0.4, -0.2],
					[0.2, 0.4, 0.2],
				],
				triangles: [
					[0, 1, 2],
					[3, 4, 5],
					[6, 7, 8],
				],
				pins: [0, 1, 2, 3, 4, 5],
			};
			const factory = () => createApplication(60, [fabricSystem(wedge)]);
			const app = factory();
			if (shift) {
				const pins: Pattern["positions"] = wedge.positions
					.slice(0, 6)
					.map(([x, y, z]) => [x + shift, y + 2 * shift, z]);
				app.enqueue({
					tick: 1,
					target: "cloth",
					value: fabricPose({ pins, sphere: null, windMps: null }),
				});
			}
			const frame = app.step();
			const [x, y, z] = state(frame).positions[6];
			assert.ok(
				Math.abs(x - 0.02 - shift) < 1e-10 &&
					Math.abs(y - 0.04 - 2 * shift) < 1e-10 &&
					Math.abs(z) < 1e-10,
				JSON.stringify([x, y, z]),
			);
			assert.equal(state(frame).pinErrorM, 0);
			verifyReplay(factory, app.recording(), [frame]);
			app.dispose();
		}
for (const sign of [-1, 1]) {
	const embedded = structuredClone(layers);
	embedded.sweepPinnedFaces = "rounded";
	embedded.pins = [0, 1, 2];
	embedded.thicknessM = 0.025;
	embedded.substeps = 1;
	embedded.positions.splice(
		3,
		3,
		[0.5, -0.018, 0.024 * sign],
		[0.4, -0.2, 0.024 * sign],
		[0.6, -0.2, 0.024 * sign],
	);
	const factory = () => createApplication(60, [fabricSystem(embedded)]);
	const app = factory();
	const residual = (frame: Frame) =>
		(frame.state.cloth as { selfSurfacePenetrationM: number })
			.selfSurfacePenetrationM;
	assert.ok(Math.abs(residual(app.readState()) - 0.02) < 1e-12);
	const frame = app.step();
	const [x, y, z] = state(frame).positions[3];
	assert.ok(
		Math.abs(x - 0.5) < 1e-12 &&
			Math.abs(y + 0.03) < 1e-12 &&
			Math.abs(z - 0.04 * sign) < 1e-12,
	);
	assert.ok(residual(frame) < 1e-12);
	assert.equal(state(frame).pinErrorM, 0);
	verifyReplay(factory, app.recording(), [frame]);
	app.dispose();
}
for (const sign of [1, -1]) {
	const edge = structuredClone(layers);
	edge.sweepPinnedFaces = "rounded";
	edge.pins = [0, 1, 2];
	edge.substeps = 1;
	edge.thicknessM = 0.025;
	edge.positions.splice(
		3,
		3,
		[0.5, -0.03, 0.1 * sign],
		[0.4, -0.2, 0.1 * sign],
		[0.6, -0.2, 0.1 * sign],
	);
	const factory = () => createApplication(60, [fabricSystem(edge)]);
	const app = factory();
	const pins = structuredClone(edge.positions.slice(0, 3));
	for (const p of pins) p[2] = 0.2 * sign;
	app.enqueue({
		tick: 1,
		target: "cloth",
		value: fabricPose({ pins, sphere: null, windMps: null }),
	});
	const frame = app.step();
	const s = state(frame);
	assert.equal(s.pinErrorM, 0);
	const [x, y, z] = s.positions[3];
	assert.ok(
		Math.abs(x - 0.5) < 1e-12 &&
			Math.abs(y + 0.0972) < 1e-12 &&
			Math.abs(z - 0.1896 * sign) < 1e-12,
	);
	verifyReplay(factory, app.recording(), [frame]);
	app.dispose();
}
for (const direction of [-1, 1])
	for (const substeps of [1, 4]) {
		const moving = structuredClone(layers);
		moving.sweepPinnedFaces = true;
		moving.pins = [0, 1, 2];
		moving.substeps = substeps;
		for (const point of moving.positions.slice(3)) point[2] = 0.1 * direction;
		const factory = () => createApplication(60, [fabricSystem(moving)]);
		const app = factory();
		const pins = structuredClone(moving.positions.slice(0, 3));
		for (const p of pins) p[2] = 0.2 * direction;
		app.enqueue({
			tick: 1,
			target: "cloth",
			value: fabricPose({ pins, sphere: null, windMps: null }),
		});
		const frame = app.step();
		const sample = state(frame);
		assert.equal(sample.pinErrorM, 0);
		for (const p of sample.positions.slice(3))
			assert.ok(Math.abs(p[2] - 0.22 * direction) < 1e-10, String(p));
		verifyReplay(factory, app.recording(), [frame]);
		pins[1][2] += 0.01;
		app.enqueue({
			tick: 2,
			target: "cloth",
			value: fabricPose({ pins, sphere: null, windMps: null }),
		});
		assert.throws(() => app.step());
		app.dispose();
	}

const sheet = {
	...panel(3, 3, "cotton", 0.2),
	pins: [],
	gravityMps2: 0,
	substeps: 4,
};
// A free planar sheet stays flat, so its normal motion reduces to one scalar.
const gustFactory = () =>
	createApplication(60, [fabricSystem({ ...sheet, substeps: 1 })]);
const gust = gustFactory();
const gustFrames: Frame[] = [];
let z = 0;
let speed = 0;
for (const [i, wind] of [2, null, 0, -2, 1].entries()) {
	gust.enqueue({
		tick: i + 1,
		target: "cloth",
		value: fabricPose({
			pins: [],
			sphere: null,
			windMps: wind === null ? null : [3, 0, wind],
		}),
	});
	const moved = travel(
		1,
		(v) => (wind === null ? 0 : (0.6 * (wind - v) * Math.abs(wind - v)) / 0.18),
		speed,
	);
	z += moved.metres;
	speed = moved.speed;
	const frame = gust.step();
	gustFrames.push(frame);
	const result = state(frame);
	assert.equal(result.airKnown, wind !== null);
	for (const [j, point] of result.positions.entries()) {
		const [x, y] = sheet.positions[j];
		assert.ok(Math.hypot(point[0] - x, point[1] - y, point[2] - z) < 1e-12);
	}
}
verifyReplay(gustFactory, gust.recording(), gustFrames);
gust.dispose();

for (const [substeps, direction, offset, growth = 0] of [
	[1, 1, 0, 0.04],
	[1, -1, 0, -0.04],
	[1, 1, 0],
	[4, 1, 0],
	[1, -1, 0],
	[1, 1, 1],
]) {
	const sweep = createApplication(60, [fabricSystem({ ...sheet, substeps })]);
	const [x, y] = sheet.positions[4];
	for (const tick of [1, 2]) {
		sweep.enqueue({
			tick,
			target: "cloth",
			value: fabricPose({
				pins: [],
				windMps: null,
				sphere: {
					center: [x + offset, y, direction * (tick === 1 ? -0.2 : 0.2)],
					radiusM: 0.12 + (tick - 2) * growth,
				},
			}),
		});
		sweep.step();
	}
	const z = state(sweep.readState()).positions[4][2];
	if (offset) assert.equal(z, 0);
	else {
		const pos = state(sweep.readState()).positions[4];
		assert.ok(z * direction > 0.2);
		assert.ok(
			Math.hypot(pos[0] - x, pos[1] - y, z - direction * 0.2) >= 0.13 - 1e-10,
		);
	}
	sweep.dispose();
}

for (const row of readFileSync("benchmarks/fixtures/sweep-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [x, y, z, u, v, w, r, valid, ...expected] = row.split(" ").map(Number);
	const run = () => sweepSphere(x, y, z, u, v, w, r);
	if (!valid) assert.throws(run);
	else {
		const correction = run();
		assert.equal(correction.length, expected.length);
		for (const [i, value] of expected.entries())
			assert(Math.abs(correction[i] - value) < 1e-12);
	}
}

assert.throws(() => sweepRadius(new Float64Array(7)));
for (const row of readFileSync(
	"benchmarks/fixtures/sweep-radius-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const data = new Float64Array(row.split(" ").map(Number));
	const run = () => sweepRadius(data.subarray(0, 8));
	if (!data[8]) assert.throws(run);
	else {
		const correction = run();
		assert.equal(correction.length, 3);
		for (const [i, value] of correction.entries())
			assert(Math.abs(data[9 + i] - value) < 1e-12);
	}
}
assert.throws(() => contactFriction(new Float64Array(6)));
for (const row of readFileSync("benchmarks/fixtures/friction-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const data = new Float64Array(row.split(" ").map(Number));
	const run = () => contactFriction(data.subarray(0, 7));
	if (!data[7]) assert.throws(run);
	else {
		const correction = run();
		assert.equal(correction.length, 3);
		for (const [i, value] of correction.entries())
			assert(Math.abs(data[8 + i] - value) < 1e-12);
	}
}

for (const direction of [-1, 1]) {
	const app = createApplication(60, [fabricSystem({ ...sheet, substeps: 1 })]);
	const [x, y] = sheet.positions[4];
	for (const tick of [1, 2]) {
		app.enqueue({
			tick,
			target: "cloth",
			value: fabricPose({
				pins: [],
				windMps: null,
				sphere: {
					center:
						tick === 1 ? [x, y, -0.13] : [x + direction * 0.002, y, -0.12],
					radiusM: 0.12,
				},
			}),
		});
		app.step();
	}
	const moved = state(app.readState()).positions[4];
	assert((moved[0] - x) * direction > 0);
	assert(moved[2] > 0);
	app.dispose();
}

for (const row of readFileSync(
	"benchmarks/fixtures/surface-depth-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const data = new Float64Array(row.split(" ").map(Number));
	const run = () => surfaceDepth(data.subarray(0, 10));
	if (data[10] < 0) assert.throws(run);
	else assert(Math.abs(run() - data[10]) < 1e-12);
}
const patch = { ...panel(2, 2, "cotton", 0.6), pins: [0, 1, 2, 3] };
const face = createApplication(60, [fabricSystem(patch)]);
for (const tick of [1, 2, 3]) {
	face.enqueue({
		tick,
		target: "cloth",
		value: fabricPose({
			windMps: null,
			pins: patch.positions,
			sphere: tick === 3 ? null : { center: [-0.1, 1.4, 0.04], radiusM: 0.05 },
		}),
	});
	const result = face.step().state.cloth as {
		penetrationM: number;
		surfacePenetrationM: number;
		surfaceOverlapSeconds: number;
		overlapSeconds: number;
	};
	assert.equal(result.penetrationM, 0);
	assert(
		Math.abs(result.surfacePenetrationM - (tick === 3 ? 0 : 0.02)) < 1e-12,
	);
	assert.equal(result.surfaceOverlapSeconds, tick === 3 ? 0 : tick / 60);
	assert.equal(result.overlapSeconds, result.surfaceOverlapSeconds);
}
face.dispose();

for (const line of readFileSync("benchmarks/fixtures/face-sweep-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const v = new Float64Array(line.split(" ").map(Number));
	const run = () => faceSweep(v.subarray(0, 23));
	const batch = new Float64Array([
		3,
		v[0],
		v[1],
		0,
		0,
		0,
		...v.slice(2, 23),
		0,
		1,
		2,
	]);
	if (!v[23]) {
		assert.throws(run);
		assert.throws(() => clothFaceBatch(batch));
	} else {
		const out = run();
		const expected = v.slice(14, 23).map((x, i) => x + out[i]);
		assert.deepEqual(clothFaceBatch(batch), expected);
		// A second sweep must consume the corrected world positions.
		const second = faceSweep(
			new Float64Array([...v.slice(0, 14), ...expected]),
		);
		assert.deepEqual(
			clothFaceBatch(new Float64Array([...batch, 0, 1, 2])),
			expected.map((x, i) => x + second[i]),
		);
		assert.equal(out.length, 9);
		for (let i = 0; i < 9; i++) assert(Math.abs(out[i] - v[i + 24]) < 1e-12);
	}
}
const header = [
	3, 1, 1, 0, 0, 0, 1, 1, 1, -3, -3, 2, 3, -3, 2, 0, 6, 2, -3, -3, -2, 3, -3,
	-2, 0, 6, -2,
];
for (const tail of [
	[],
	[0, 1],
	[0, 1, 2, 0, 1, 3],
	[0, 1, 2, 0, 1, 1],
	[0, 1, 2, 0, 1, 0.5],
	[0, 1, NaN],
]) {
	const bad = new Float64Array([...header, ...tail]);
	const unchanged = bad.slice();
	assert.throws(() => clothFaceBatch(bad));
	assert.deepEqual(bad, unchanged);
}
const edgeTravel: number[] = [];
for (const [direction, x, y, reverse] of [
	[1, -0.1, 1.4],
	[-1, -0.1, 1.4],
	[1, 0, 1.3],
	[-1, 0, 1.3],
	[1, 0, 1.3, 1],
	[-1, 0, 1.3, 1],
]) {
	const triangles = reverse ? [...patch.triangles].reverse() : patch.triangles;
	const moving = createApplication(60, [
		fabricSystem({
			...patch,
			triangles,
			pins: [],
			gravityMps2: 0,
			substeps: 1,
		}),
	]);
	for (const tick of [1, 2]) {
		moving.enqueue({
			tick,
			target: "cloth",
			value: fabricPose({
				pins: [],
				windMps: null,
				sphere: {
					center: [x, y, direction * (tick === 1 ? -0.1 : 0.1)],
					radiusM: 0.05,
				},
			}),
		});
		moving.step();
	}
	const positions = state(moving.readState()).positions;
	const surface = moving.readState().state.cloth as {
		surfacePenetrationM: number;
	};
	assert(surface.surfacePenetrationM < 1e-6);
	if (x === 0) {
		const z = (direction * (positions[1][2] + positions[2][2])) / 2;
		edgeTravel.push(z);
		assert(z >= 0.16 - 1e-9 && z < 0.2);
	} else
		assert(
			(direction * (positions[0][2] + positions[1][2] + positions[2][2])) / 3 >=
				0.16 - 1e-9,
		);
	moving.dispose();
}
assert.equal(edgeTravel.length, 4);
assert.equal(edgeTravel[0], edgeTravel[2]);
assert.equal(edgeTravel[1], edgeTravel[3]);
assert(Math.max(...edgeTravel) - Math.min(...edgeTravel) < 1e-4);

for (const line of readFileSync(
	"benchmarks/fixtures/cloth-faces-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [n, valid, ...words] = line.split(" ").map(Number);
	const order = () => clothFaces(new Uint32Array(words.slice(0, n)));
	if (valid) assert.deepEqual([...order()], words.slice(n));
	else assert.throws(order);
}

for (const line of readFileSync(
	"benchmarks/fixtures/cloth-predict-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const words = line.split(" ").map(Number);
	const run = () => clothPredict(new Float64Array(words.slice(0, 32)));
	if (words.length === 32) assert.throws(run);
	else assert.deepEqual([...run()], words.slice(32));
}
for (const line of readFileSync("benchmarks/fixtures/cloth-mass-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [n, size, ...words] = line.split(" ").map(Number);
	const run = () => clothMass(new Float64Array(words.slice(0, n)));
	if (!size) assert.throws(run);
	else assert.deepEqual([...run()], words.slice(n));
}
for (const line of readFileSync(
	"benchmarks/fixtures/cloth-project-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [n, size, ...words] = line.split(" ").map(Number);
	const run = () => clothProject(new Float64Array(words.slice(0, n)));
	if (!size) assert.throws(run);
	else assert.deepEqual([...run()], words.slice(n));
}

for (const line of readFileSync(
	"benchmarks/fixtures/cloth-correct-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [op, n, size, ...words] = line.split(" ").map(Number);
	const run = () =>
		(op === 0 ? clothReach : clothVelocity)(
			new Float64Array(words.slice(0, n)),
		);
	if (!size) assert.throws(run);
	else {
		const got = run();
		assert.equal(got.length, size);
		for (let i = 0; i < size; i++)
			assert.ok(Math.abs(got[i] - words[n + i]) < 1e-12);
	}
}

for (const name of ["cloth-world-v1", "cloth-limbs-v1"]) {
	let world: ReturnType<typeof createClothWorld> | undefined;
	const rows = readFileSync(`benchmarks/fixtures/${name}.txt`, "utf8");
	for (const line of rows.trim().split("\n")) {
		const [kind, ...words] = line.split(" ");
		const row = new Float64Array(words.map(Number));
		if (kind === "pattern") world = createClothWorld(row);
		assert(world);
		if (kind === "limbs") world.limbs(row);
		else if (kind === "pose") {
			world.stage(row);
			world.step(1 / 60);
		} else if (kind === "positions") assert.deepEqual(world.positions(), row);
		else if (kind === "summary") assert.deepEqual(world.summary(), row);
	}
	world?.free();
}
