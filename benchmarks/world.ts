import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import {
	canopyShares,
	canopyStem,
	canopySway,
	contactStep,
	createMotion,
	createParcelLedger,
	createPipeline,
	entityProviders,
	fieldSpectrum,
	flightBatch,
	motionPairs,
	periodicPressure,
	registryEdit,
	routeRegions,
	slopeBalance,
	solarTick,
	spherePairs,
	thermalPair,
	wakeRegions,
} from "../dist/sdk/bindings.js";
import {
	flightStep,
	massProperties,
	thermalProperties,
} from "../dist/sdk/supports.js";
import { type Frame, observe } from "../dist/sdk/systems.js";
import {
	assessWorld,
	createWorld,
	type Entity,
	replayWorld,
	resolveWorld,
	restoreWorld,
	type Simulation,
	verifyWorldReplay,
	WorldInputError,
} from "../dist/sdk/world.js";

for (const line of readFileSync(
	"benchmarks/fixtures/entity-providers-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [role, mask, expected] = line.split(" ").map(Number);
	assert.equal(
		entityProviders(role, mask),
		expected === 255 ? undefined : expected,
	);
}
const sphere: Entity = {
	id: "shot",
	role: "dynamic",
	capabilities: ["translation", "rotation"],
	positionM: [0, 1.96, 0],
	motion: { atRest: true },
	shape: { kind: "sphere", radiusM: 0.06 },
	massKg: 7.26,
};
const input: Simulation = {
	schemaVersion: 2,
	id: "flight",
	mode: "simulation",
	profile: "earth-vacuum@1",
	clock: { hz: 120, dispatch: "fixed" },
	modules: [{ provider: "free-flight@1", config: {} }],
	entities: [sphere],
};
for (const code of [1.5, 2 ** 32 + 1, 1 - 2 ** 32]) {
	assert.throws(() => massProperties(code, 1, 0, 0, 1, 1, true), RangeError);
	assert.throws(() => massProperties(1, 1, 0, 0, code, 1, true), RangeError);
	assert.throws(() => thermalProperties(code, 25, 0, 100, 0), RangeError);
	assert.throws(() => thermalProperties(0, 25, code, 100, 1), RangeError);
}
for (const row of readFileSync("benchmarks/fixtures/mass-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [kind, x, y, z, source, value, ...expected] = row
		.split(" ")
		.map(Number);
	const { massKg: _mass, ...base } = sphere;
	const entity: Entity = {
		...base,
		orientation: [0, 0, 0, 1],
		shape:
			kind === 1
				? { kind: "sphere", radiusM: x }
				: { kind: "box", extentsM: [x, y, z] },
		...(source === 1 ? { massKg: value } : { densityKgM3: value }),
	};
	const load = () => createWorld({ ...input, entities: [entity] });
	if (!expected[0]) assert.throws(load, /Invalid world input/);
	else {
		const test = load();
		const b = test.read(test.handle("shot"));
		assert(Object.isFrozen(b.provenance));
		const solid = kind === 1 ? "sphere" : "box";
		assert.equal(b.provenance.volume, `volume-${solid}@1`);
		assert.equal(b.provenance.inertia, `uniform-${solid}@1`);
		assert.equal(
			b.provenance.mass,
			source === 1 ? "explicit" : "density-volume@1",
		);
		[b.volumeM3!, b.massKg!, ...b.inertiaKgM2!].forEach((a, i) => {
			assert.ok(Math.abs(a - expected[i]) < 1e-12);
		});
		test.dispose();
	}
}
for (const hz of [30, 60, 120, 240]) {
	const h = Math.SQRT1_2;
	const state = new Float64Array([1, 20000, -4, 3, 8, -2, h, 0, 0, h, 3, 4, 0]);
	for (let tick = 1; tick <= 60 * hz; tick++) {
		flightStep(state, -9.81, hz);
		const t = tick / hz;
		const [px, py, pz, vx, vy, vz, x, y, z, w, ax, ay, az] = state;
		const s = Math.sin(5 * t);
		const c = Math.cos(5 * t);
		const dx = px - (1 + 3 * t);
		const dy = py - (20000 + 8 * t - 4.905 * t * t);
		assert.ok(Math.hypot(dx, dy, pz + 4 + 2 * t) < 1e-7);
		assert.ok(Math.abs(vy - (8 - 9.81 * t)) < 1e-8);
		assert.deepEqual([vx, vz, ax, ay, az], [3, -2, 3, 4, 0]);
		assert.ok(Math.abs(x * x + y * y + z * z + w * w - 1) < 1e-12);
		// Rodrigues reference for local X and Y, as in core/tests/flight.rs.
		const localX = Math.hypot(
			1 - 2 * (y * y + z * z) - (0.36 + 0.64 * c),
			2 * (x * y + z * w) - 0.48 * (1 - c),
			2 * (x * z - y * w) + 0.8 * s,
		);
		const localY = Math.hypot(
			2 * (x * y - z * w) - 0.8 * s,
			1 - 2 * (x * x + z * z) + 0.6 * s,
			2 * (y * z + x * w) - c,
		);
		assert.ok(localX < 1e-10 && localY < 1e-10);
	}
}

// WASM must reject lossy Hz conversion before a candidate can be published.
for (const hz of [1.5, -1, 2 ** 32 + 60, NaN, Infinity]) {
	const rows = new Float64Array(14);
	rows[3] = 1;
	rows[9] = 1;
	const original = rows.slice();
	assert.throws(() => flightStep(rows.subarray(0, 13), 0, hz));
	assert.throws(() => flightBatch(rows, hz));
	assert.throws(() => thermalPair(350, 250, 100, 100, 10, hz));
	assert.deepEqual(rows, original);
	const buffer = createMotion();
	try {
		buffer.stage(rows, 1);
		assert.ok(buffer.commit());
		for (const invalid of [
			() => buffer.stage(undefined, hz),
			() => buffer.stage_beds(undefined, hz, new Float64Array()),
		]) {
			assert.equal(buffer.stage(undefined, 1)[0], 2);
			assert.throws(invalid);
			assert.equal(buffer.commit(), false);
		}
		assert.equal(buffer.stage(undefined, 1)[0], 2);
	} finally {
		buffer.free();
	}
}

for (const row of readFileSync("benchmarks/fixtures/flight-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [hz, g, valid, ...data] = row.split(" ").map(Number);
	assert.equal(data.length, 23);
	const state = new Float64Array(data.slice(0, 13));
	const rows = new Float64Array(28);
	rows[3] = 1;
	rows[9] = 1;
	rows.set(state, 14);
	rows[27] = g;
	const beforeRows = rows.slice();
	const motion = createMotion();
	const check = (values: number[]) => {
		assert.equal(values.length, 13);
		for (let i = 0; i < 10; i++)
			assert.ok(Math.abs(values[i] - data[13 + i]) < 1e-12);
		assert.deepEqual(values.slice(10), data.slice(10, 13));
	};
	if (valid) {
		flightStep(state, g, hz);
		check([...state]);
		const staged = motion.stage(rows, hz);
		assert.ok(motion.commit());
		assert.equal(motion.commit(), false);
		flightBatch(rows, hz);
		assert.deepEqual(staged, rows);
		assert.equal(motion.stage(undefined, 1)[0], rows[0] + 1);
		assert.throws(() => motion.stage(undefined, 0));
		assert.equal(motion.commit(), false);
		assert.equal(motion.stage(undefined, 1)[0], rows[0] + 1);
		assert.equal(motion.stage(new Float64Array(), 1).length, 0);
		assert.ok(motion.commit());
		check([...rows.slice(14, 27)]);
		assert.equal(rows[0], 1 / hz);
	} else {
		assert.throws(() => motion.stage(rows, hz));
		assert.equal(motion.commit(), false);
		assert.throws(() => flightStep(state, g, hz));
		assert.throws(() => flightBatch(rows, hz));
		assert.deepEqual(rows, beforeRows);
		assert.deepEqual([...state], data.slice(0, 13));
	}
	motion.free();
	const [x, y, z, u, v, w, i, j, k, r, ax, ay, az] = data;
	const load = () =>
		createWorld({
			...input,
			clock: { hz, dispatch: "fixed" },
			profile: g === 0 ? "zero-gravity@1" : "earth-vacuum@1",
			entities: [
				{
					...sphere,
					positionM: [x, y, z],
					orientation: [i, j, k, r],
					motion: { linearMps: [u, v, w], angularRadps: [ax, ay, az] },
				},
			],
		});
	if (!hz || !(i || j || k || r)) {
		assert.throws(load);
		continue;
	}
	const world = load();
	if (valid) {
		world.step();
		const b = world.read(world.handle("shot"));
		check([
			...b.positionM!,
			...b.velocityMps,
			...b.orientation!,
			...b.angularRadps,
		]);
	} else {
		const before = world.readState();
		assert.throws(() => world.step());
		assert.deepEqual(world.readState(), before);
	}
	world.dispose();
}
for (const row of readFileSync("benchmarks/fixtures/registry-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [serial, length, ...words] = row.split(" ").map(Number);
	const expected = words.slice(length);
	const edit = () =>
		registryEdit(serial, new Uint32Array(words.slice(0, length)));
	if (expected.length) assert.deepEqual([...edit()], expected);
	else assert.throws(edit);
}
const many = Array.from({ length: 1025 }, (_, i) => ({
	...sphere,
	id: String(i),
}));
const mixed = createWorld({ ...input, entities: many });
mixed.step();
assert.deepEqual(
	mixed.read(mixed.handle("0")).positionM,
	mixed.read(mixed.handle("1024")).positionM,
);
mixed.dispose();
const failed = createWorld({
	...input,
	clock: { hz: 1, dispatch: "fixed" },
	entities: [
		...many,
		{
			...sphere,
			positionM: [1e308, 0, 0],
			motion: { linearMps: [1e308, 0, 0], angularRadps: [0, 0, 0] },
		},
	],
});
const beforeBatch = failed.readState();
assert.throws(() => failed.step());
assert.equal(failed.readState(), beforeBatch);
failed.dispose();
const registry = createWorld(input);
const first = registry.handle("shot");
assert.equal(registry.parcelCounts(), null);
const beforeEdit = registry.recording();
assert.throws(() =>
	registry.step([{ insert: { ...sphere, id: "other" } }, { insert: sphere }]),
);
assert.deepEqual(registry.recording(), beforeEdit);
assert.equal(registry.read(first).generation, 1);
registry.step([{ remove: first }, { insert: sphere }]);
assert.throws(() => registry.read(first));
assert.equal(registry.handle("shot").generation, 2);
assert.deepEqual(
	replayWorld(input, registry.recording()),
	registry.readState(),
);
const persisted = JSON.parse(JSON.stringify(registry.recording()));
assert.deepEqual(replayWorld(input, persisted), registry.readState());
{
	const snapshot = JSON.parse(JSON.stringify(registry.readState()));
	const original = registry.handle("shot");
	const resumed = restoreWorld(input, persisted, snapshot);
	assert.throws(() => resumed.read(original));
	assert.equal(resumed.handle("shot").generation, 2);
	const reference = createWorld(input);
	reference.step([{ remove: reference.handle("shot") }, { insert: sphere }]);
	reference.step([{ remove: reference.handle("shot") }]);
	const pending = restoreWorld(
		input,
		{ ...reference.recording(), ticks: 1 },
		snapshot,
	);
	const pendingLog = pending.recording();
	invalidAt("edit.batch", () =>
		pending.step([{ remove: pending.handle("shot") }]),
	);
	assert.deepEqual(pending.recording(), pendingLog);
	const future = pendingLog.commands[1];
	invalidAt("edit.batch", () =>
		restoreWorld(
			input,
			{ ...pendingLog, commands: [...pendingLog.commands, future] },
			snapshot,
		),
	);
	invalidAt("edit", () =>
		restoreWorld(
			input,
			{
				...pendingLog,
				commands: [pendingLog.commands[0], { ...future, value: [null] }],
			},
			snapshot,
		),
	);
	assert.deepEqual(pending.step(), reference.readState());
	pending.reset();
	pending.step();
	pending.step([{ remove: pending.handle("shot") }]);
	assert.throws(() => pending.handle("shot"));
	assert.deepEqual(
		resumed.step([{ remove: resumed.handle("shot") }]),
		reference.readState(),
	);
	assert.deepEqual(resumed.recording(), reference.recording());
	// Reject a commit after World v2 has staged its private motion.
	{
		const run = () => {
			const world = createWorld(input);
			world.step();
			return world;
		};
		const intact = run();
		const failed = run();
		const before = failed.readState();
		const pipeline = createPipeline(1, new Uint8Array(2));
		const proto = Object.getPrototypeOf(pipeline);
		pipeline.free();
		const original = proto.commit;
		try {
			proto.commit = () => false;
			assert.throws(() => failed.step(), /Fault in commit at tick 2/);
		} finally {
			proto.commit = original;
		}
		assert.equal(failed.readState(), before);
		assert.equal(failed.read(failed.handle("shot")).id, "shot");
		assert.throws(() => failed.step(), /Fault in commit at tick 2/);
		const rebuilt = restoreWorld(input, failed.recording(), before);
		for (let i = 0; i < 3; i++) assert.deepEqual(rebuilt.step(), intact.step());
		for (const world of [intact, failed, rebuilt]) world.dispose();
	}
	assert.throws(
		() => restoreWorld(input, persisted, { ...snapshot, tick: 0 }),
		/diverged/,
	);
	assert.throws(
		() =>
			restoreWorld(
				{ ...input, profile: "zero-gravity@1" },
				persisted,
				snapshot,
			),
		/mismatch/,
	);
	invalidAt("clock.dispatch", () =>
		restoreWorld(
			{ ...input, clock: { hz: 120, dispatch: "elapsed" } },
			persisted,
			snapshot,
		),
	);
	for (const world of [resumed, pending, reference]) world.dispose();
}
for (const value of [null, [], false, {}, [null]]) {
	const damaged = structuredClone(persisted);
	damaged.commands[0].value = value;
	let observed = 0;
	assert.throws(
		() => replayWorld(input, damaged, () => observed++),
		(error) =>
			error instanceof Error &&
			error.cause instanceof WorldInputError &&
			error.cause.path === "edit",
	);
	assert.equal(observed, 0);
}
const stale = structuredClone(registry.recording());
const [removal] = stale.commands[0].value as {
	remove: { generation: number };
}[];
removal.remove.generation = 2;
assert.throws(() => replayWorld(input, stale));
registry.dispose();
const app = createWorld(input);
const handle = app.handle("shot");
const body = app.read(handle);
assert.ok(Math.abs(body.inertiaKgM2![0] - 0.0104544) < 1e-12);
assert.ok(Object.isFrozen(body.source));
const trace = Array.from({ length: 120 }, () => app.step());
assert.ok(Math.abs(app.read(handle).positionM![1] - (1.96 - 4.905)) < 1e-10);
assert.equal(body.positionM![1], 1.96);
assert.equal(app.read(handle).source, body.source);
assert.notEqual(app.read(handle).positionM, body.positionM);
assert.ok(Object.isFrozen(app.read(handle).positionM));
for (const dispatch of ["fixed", "elapsed"] as const) {
	for (const hz of [1, 3600]) {
		const clock = { hz, dispatch, maxCatchUp: hz };
		assert.doesNotThrow(() => resolveWorld({ ...input, clock }));
	}
	for (const field of ["hz", "maxCatchUp"] as const) {
		for (const value of [
			0,
			1.5,
			3601,
			0xffffffff,
			Number.NaN,
			Number.POSITIVE_INFINITY,
		]) {
			const clock = { hz: 60, dispatch, [field]: value };
			assert.throws(
				() => resolveWorld({ ...input, clock }),
				(error: unknown) =>
					error instanceof WorldInputError && error.path === "clock." + field,
			);
		}
	}
}
const noMotion = createWorld({
	...input,
	profile: "zero-gravity@1",
	clock: { hz: 120, dispatch: "elapsed" },
});
noMotion.advance(1);
assert.deepEqual(
	noMotion.read(noMotion.handle("shot")).positionM,
	[0, 1.96, 0],
);
assert.throws(() => noMotion.read(handle));
noMotion.dispose();
for (const change of [
	{ profile: "earth-vacuum@2" },
	{ modules: [...input.modules, ...input.modules] },
	{ entities: [sphere, sphere] },
	{ mode: "assessment" },
	{ clock: { hz: 0 } },
	{ gravityMps2: [0, 0, 0] },
]) {
	assert.throws(() => resolveWorld({ ...input, ...change } as Simulation));
}
const sparse = sphere.capabilities.slice();
delete sparse[1];
assert.throws(
	() => resolveWorld({ ...input, entities: new Array<Entity>(1) }),
	/Invalid world input at entities\[0\]/,
);
for (const bad of [
	{ capabilities: sparse },
	{ massKg: -1 },
	{ densityKgM3: 100 },
	{ motion: null },
	{ positionM: [NaN, 0, 1] },
	{ shape: { kind: "sphere", radiusM: 1e200 } },
	{ orientation: [0, 0, 0, 0] },
	{ role: "kinematic" },
]) {
	assert.throws(() =>
		app.step([{ insert: { ...sphere, id: "other", ...bad } as Entity }]),
	);
}
assert.equal(app.readState().tick, 120);
const marker: Entity = {
	id: "wall",
	role: "static",
	capabilities: ["pose"],
	positionM: [0, 0, 0],
};
const moving: Entity = {
	...marker,
	id: "lift",
	role: "kinematic",
	trajectory: { velocityMps: [0, 1, 0] },
};
const stationary = createWorld({ ...input, entities: [marker] });
const wall = stationary.handle("wall");
{
	const other = createWorld({ ...input, entities: [marker] });
	const stale = other.handle("wall");
	other.reset();
	const current = other.handle("wall");
	const before = other.readState();
	for (const invalid of [stale, wall]) {
		const hidden = [{ remove: invalid }];
		Object.defineProperty(hidden, Symbol.iterator, {
			value: () => [].values(),
		});
		invalidAt("stale handle", () => other.step(hidden));
		let reads = 0;
		invalidAt("stale handle", () =>
			other.step([
				{
					get replace() {
						return ++reads === 1 ? invalid : current;
					},
					with: marker,
				},
			]),
		);
		assert.equal(reads, 1);
		assert.equal(other.readState(), before);
		assert.equal(other.recording().commands.length, 0);
	}
	other.dispose();
}
const oldWall = stationary.read(wall);
stationary.step();
assert.equal(stationary.read(wall), oldWall);
stationary.step([{ replace: wall, with: { ...marker, positionM: [0, 3, 0] } }]);
assert.deepEqual(oldWall.positionM, [0, 0, 0]);
assert.throws(() => stationary.read(wall));
stationary.reset();
assert.deepEqual(
	stationary.read(stationary.handle("wall")).positionM,
	[0, 0, 0],
);
stationary.dispose();
trace.push(app.step([{ insert: marker }, { insert: moving }]));
assert.equal(app.read(app.handle("lift")).positionM![1], 1 / 120);
const old = app.handle("wall");
trace.push(
	app.step([{ replace: old, with: { ...marker, positionM: [0, 1, 0] } }]),
);
assert.throws(() => app.read(old));
trace.push(app.step([{ remove: app.handle("wall") }]));
assert.throws(() => app.handle("wall"));
const recorded = app.recording();
verifyWorldReplay(input, recorded, trace);
const legacy = JSON.parse(recorded.identity);
assert.equal(legacy.plugins[0].revision, "4");
legacy.plugins[0].revision = "3";
assert.throws(() =>
	replayWorld(input, { ...recorded, identity: JSON.stringify(legacy) }),
);
assert.throws(
	() => verifyWorldReplay(input, recorded, trace.slice(1)),
	/Incomplete trace/,
);
const altered = trace.slice();
altered[120] = { ...trace[120], state: trace[119].state };
assert.throws(
	() => verifyWorldReplay(input, recorded, altered),
	/Divergence at tick 121$/,
);
// The indexed trace is authoritative even if iteration hides a bad frame.
Object.defineProperty(altered, Symbol.iterator, {
	value: () => trace.values(),
});
assert.throws(
	() => verifyWorldReplay(input, recorded, altered),
	/Divergence at tick 121$/,
);
const sparseTrace = trace.slice();
Reflect.deleteProperty(sparseTrace, "120");
assert.throws(
	() => verifyWorldReplay(input, recorded, sparseTrace),
	/Incomplete trace/,
);
assert.deepEqual(app.readState(), trace[122]);
assert.deepEqual(replayWorld(input, recorded), app.readState());
assert.throws(() =>
	replayWorld({ ...input, profile: "zero-gravity@1" }, recorded),
);
const claim = {
	claimId: "c",
	scope: { time: "dusk", location: "bank", datum: "local" },
	model: "bank_overtopping",
	version: 1,
	toleranceM: 0,
	facts: [],
	assumptions: [],
};
assert.equal(app.assess(claim).result.verdict, "insufficient_evidence");
let reads = 0;
const assessment = app.assess({
	...claim,
	get claimId() {
		return ++reads === 1 ? "captured" : "";
	},
});
assert.equal(reads, 1);
assert.equal(assessment.evidence.claimId, "captured");
assert(Object.isFrozen(assessment.evidence));
invalidAt("claim", () => app.assess({ ...claim, claimId: "" }));
const uncloneable = { ...claim, extra: () => 1 };
invalidAt("claim", () => app.assess(uncloneable));
assert.deepEqual(app.recording(), recorded);
const partialWorld = {
	id: "w",
	profile: input.profile,
	mode: "assessment" as const,
	schemaVersion: 2 as const,
	entities: [],
	claim,
};
assert.equal(assessWorld(partialWorld).result.verdict, "insufficient_evidence");
for (const field of ["clock", "modules"] as const) {
	const mixed = { ...partialWorld, [field]: input[field] };
	invalidAt("$." + field, () => assessWorld(mixed));
}
app.reset();
assert.throws(() => app.read(handle));
assert.equal(app.readState().tick, 0);
app.dispose();
assert.throws(() => app.handle("shot"));
const sample: Entity = {
	id: "a",
	role: "thermal",
	capabilities: ["thermal"],
	shape: { kind: "box", extentsM: [1, 1, 1] },
	densityKgM3: 2,
	thermal: { temperatureK: 350, specificHeatJPerKgK: 50 },
};
for (const row of readFileSync(
	"benchmarks/fixtures/thermal-entity-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [unit, t, source, value, mass, k, c, ta, tb] = row
		.split(" ")
		.map(Number);
	const entity: Entity = {
		id: "a",
		role: "thermal",
		capabilities: ["thermal"],
		...(mass ? { massKg: mass } : {}),
		thermal: {
			...(unit ? { temperatureC: t } : { temperatureK: t }),
			...(source
				? { specificHeatJPerKgK: value }
				: { heatCapacityJPerK: value }),
		},
	};
	const load = () =>
		createWorld({
			...input,
			clock: { hz: 1, dispatch: "fixed" },
			modules: [{ provider: "thermal-pairs@1", config: {} }],
			entities: [
				entity,
				{
					...sample,
					id: "b",
					thermal: { temperatureK: 250, heatCapacityJPerK: 100 },
				},
			],
			links: [{ id: "ab", from: "a", to: "b", conductanceWPerK: 10 }],
		});
	if (!c) {
		assert.throws(load, /Invalid world input.*thermal/);
		continue;
	}
	const test = load();
	const a = test.handle("a"),
		b = test.handle("b");
	const provenance = test.read(a).provenance;
	assert.equal(provenance.volume, null);
	assert.equal(provenance.temperature, unit ? "C-to-K@1" : "explicit");
	assert.equal(
		provenance.capacity,
		source ? "mass-specific-heat@1" : "explicit",
	);
	assert.ok(Math.abs(test.read(a).temperatureK! - k) < 1e-12);
	assert.ok(Math.abs(test.read(a).heatCapacityJPerK! - c) < 1e-12);
	test.step();
	assert.ok(Math.abs(test.read(a).temperatureK! - ta) < 1e-10);
	assert.ok(Math.abs(test.read(b).temperatureK! - tb) < 1e-10);
	test.dispose();
}
const combined: Simulation = {
	...input,
	modules: [...input.modules, { provider: "thermal-pairs@1", config: {} }],
	entities: [
		{
			...sphere,
			capabilities: ["thermal", "rotation", "translation"],
			thermal: { temperatureK: 250, heatCapacityJPerK: 100 },
		},
		sample,
	],
	links: [{ id: "contact", from: "shot", to: "a", conductanceWPerK: 10 }],
};
{
	const contact: Simulation = {
		...combined,
		profile: "zero-gravity@1",
		clock: { hz: 2, dispatch: "fixed" },
		modules: [
			{ provider: "sphere-contact@1", config: { maxPairs: 2 } },
			combined.modules[1],
		],
		entities: [
			{
				...combined.entities[0],
				massKg: 1,
				positionM: [0, 0, 0],
				shape: { kind: "sphere", radiusM: 1 },
				motion: { linearMps: [4, 0, 0], angularRadps: [0, 1, 0] },
			},
			{
				...sphere,
				id: "two",
				massKg: 3,
				positionM: [2, 0, 0],
				shape: { kind: "sphere", radiusM: 1 },
			},
			{
				...sphere,
				id: "three",
				massKg: 4,
				positionM: [4.5, 0, 0],
				shape: { kind: "sphere", radiusM: 1 },
			},
			sample,
		],
	};
	const live = createWorld(contact);
	const shot = live.handle("shot");
	const first = live.step();
	const a = live.read(shot);
	assert.equal(a.positionM![0], 0.5);
	assert.equal(a.velocityMps[0], 1);
	assert.ok(Math.abs(a.orientation![1] - Math.sin(0.25)) < 1e-12);
	assert.ok(a.temperatureK! > 250);
	const second = live.step();
	for (const id of ["shot", "two", "three"])
		assert.ok(Math.abs(live.read(live.handle(id)).velocityMps[0] - 0.5) < 1e-8);
	assert.ok(live.read(shot).temperatureK! > a.temperatureK!);
	invalidAt("edit.entity.contact", () =>
		live.step([
			{
				insert: {
					...sphere,
					id: "box",
					orientation: [0, 0, 0, 1],
					shape: { kind: "box", extentsM: [1, 1, 1] },
				},
			},
		]),
	);
	assert.equal(live.readState(), second);
	const third = live.step([{ remove: live.handle("three") }]);
	verifyWorldReplay(contact, live.recording(), [first, second, third]);
	live.reset();
	assert.deepEqual(live.step(), first);
	live.dispose();
	const elapsed = createWorld({
		...contact,
		clock: { hz: 2, dispatch: "elapsed" },
	});
	assert.deepEqual(elapsed.advance(1), second);
	elapsed.dispose();
	const limited = createWorld({
		...contact,
		modules: [
			{ provider: "sphere-contact@1", config: { maxPairs: 1 } },
			combined.modules[1],
		],
	});
	const committed = limited.step();
	assert.throws(() => limited.step());
	assert.deepEqual(limited.readState(), committed);
	limited.dispose();
	const earth: Simulation = { ...contact, profile: "earth-vacuum@1" };
	const falling = createWorld(earth);
	const frames = [first, second].map((ref, i) => {
		const frame = falling.step();
		const t = (i + 1) / 2;
		const bodies = (
			ref.state.entities as { bodies: ReturnType<typeof falling.read>[] }
		).bodies;
		for (const body of bodies) {
			if (!body.positionM) continue;
			const actual = falling.read(falling.handle(body.id));
			assert.equal(actual.positionM![0], body.positionM[0]);
			assert.equal(actual.velocityMps[0], body.velocityMps[0]);
			assert.ok(
				Math.abs(actual.positionM![1] - body.positionM[1] + 4.905 * t * t) <
					1e-12,
			);
			assert.ok(
				Math.abs(actual.velocityMps[1] - body.velocityMps[1] + 9.81 * t) <
					1e-12,
			);
		}
		return frame;
	});
	verifyWorldReplay(earth, falling.recording(), frames);
	falling.dispose();
	assert.throws(() =>
		createWorld({
			...contact,
			modules: [...contact.modules, input.modules[0]],
		}),
	);
	for (const maxPairs of [-1, 0.5, 2 ** 32])
		assert.throws(() =>
			createWorld({
				...contact,
				modules: [
					{ provider: "sphere-contact@1", config: { maxPairs } },
					combined.modules[1],
				],
			}),
		);
}
for (const module of combined.modules)
	invalidAt("entities[0].provider", () =>
		resolveWorld({ ...combined, modules: [module] }),
	);
for (const [path, changes] of [
	["densityKgM3", { massKg: 2 }],
	[
		"thermal.temperatureK",
		{ thermal: { ...sample.thermal, temperatureC: 30 } },
	],
	[
		"thermal.heatCapacityJPerK",
		{ thermal: { ...sample.thermal, heatCapacityJPerK: 100 } },
	],
] as const)
	invalidAt(`entities[0].${path}`, () =>
		resolveWorld({
			...combined,
			entities: [{ ...sample, ...changes }],
			links: [],
		}),
	);
{
	const motion = createMotion();
	const body = new Float64Array(14);
	body[1] = 2.125;
	body[3] = 2;
	body[9] = 1;
	body[13] = -10;
	try {
		const cases = readFileSync("benchmarks/fixtures/bed-contact-v1.txt", "utf8")
			.trim()
			.split("\n");
		assert.equal(cases.length, 4);
		for (const [i, line] of cases.entries()) {
			const [hz, bed, x, y, vy] = line.split(" ").map(Number);
			const stage = () =>
				motion.stage_beds(
					i === 0 ? body : undefined,
					hz,
					new Float64Array([0, bed, 0.125]),
				);
			if (x === undefined) assert.throws(stage);
			else assert.deepEqual([...stage().slice(0, 6)], [x, y, 0, 2, vy, 0]);
			assert.equal(motion.commit(), x !== undefined);
		}
	} finally {
		motion.free();
	}
}
const splitSource = createMotion();
const unsplit = createMotion();
const splitRows = new Float64Array(84);
for (let i = 0; i < 6; i++) {
	splitRows[14 * i] = i;
	splitRows[14 * i + 3] = i + 1;
	splitRows[14 * i + 9] = 1;
	splitRows[14 * i + 11] = i;
	splitRows[14 * i + 13] = -9.81;
}
for (const buffer of [splitSource, unsplit]) {
	buffer.stage(splitRows, 60);
	buffer.pairs(
		new Float64Array([350, 250, 100, 100, 10, 400, 200, 100, 100, 20]),
	);
	assert.ok(buffer.commit());
}
const boundary = splitSource.checkpoint(1);
const invalidPairs = new Float64Array(
	readFileSync("benchmarks/fixtures/thermal-abort-v1.txt", "utf8")
		.trim()
		.split(" ")
		.map(Number),
);
splitSource.stage(undefined, 60);
assert.throws(() => splitSource.pairs(invalidPairs));
assert.equal(splitSource.commit(), false);
assert.deepEqual(splitSource.checkpoint(1), boundary);
for (const line of readFileSync(
	"benchmarks/fixtures/motion-split-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [valid, ...words] = line.split(" ").map(Number);
	const mask = new Uint32Array(words);
	if (!valid) {
		assert.throws(() => splitSource.split(1, mask));
		continue;
	}
	for (const tick of [0, 1.25, 2 ** 32 + 1])
		assert.throws(() => splitSource.split(tick, mask));
	const moved = splitSource.split(1, mask);
	for (let tick = 0; tick < 16; tick++) {
		const expected = unsplit.stage(undefined, 60);
		const temperatures = unsplit.pairs(undefined);
		assert.ok(unsplit.commit());
		for (const [part, indices, pairIndex] of [
			[splitSource, [1, 2, 3], 1],
			[moved, [0, 4, 5], 0],
		] as const) {
			const actual = part.stage(undefined, 60);
			assert.equal(actual.length, 42);
			for (const [i, index] of indices.entries())
				assert.deepEqual(
					actual.slice(14 * i, 14 * i + 14),
					expected.slice(14 * index, 14 * index + 14),
				);
			assert.deepEqual(
				part.pairs(undefined),
				temperatures.slice(5 * pairIndex, 5 * pairIndex + 5),
			);
			assert.ok(part.commit());
		}
	}
	moved.free();
}
splitSource.free();
unsplit.free();
const resting = createMotion();
for (const line of readFileSync("benchmarks/fixtures/rest-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [vx, spin, gravity] = line.split(" ").map(Number);
	const data = new Float64Array(56);
	for (let i = 9; i < 56; i += 14) data[i] = 1;
	data[45] = vx;
	data[53] = spin;
	data[55] = gravity;
	for (const [i, hz] of [60, 60, 1, 120].entries()) {
		const result = resting.stage(i ? undefined : data, hz);
		assert.ok(resting.commit());
		flightBatch(data, hz);
		assert.deepEqual(result, data);
	}
}
resting.free();
const restingPair = createWorld({ ...combined, profile: "zero-gravity@1" });
const still = restingPair.handle("shot");
restingPair.step();
const firstRest = restingPair.read(still);
restingPair.step();
assert.deepEqual(restingPair.read(still).positionM, firstRest.positionM);
assert.ok(restingPair.read(still).temperatureK! > firstRest.temperatureK!);
restingPair.dispose();
const movingPair = createWorld(combined);
const firstStep = movingPair.step();
const movingBody = movingPair.read(movingPair.handle("shot"));
assert(movingBody.positionM![1] < 1.96);
assert(movingBody.temperatureK! > 250);
assert(movingPair.read(movingPair.handle("a")).temperatureK! < 350);
assert.deepEqual(replayWorld(combined, movingPair.recording()), firstStep);
movingPair.dispose();
const failureWorld = createWorld({
	...input,
	modules: [...input.modules, { provider: "thermal-pairs@1", config: {} }],
	entities: [
		sphere,
		sample,
		...["b", "c", "d"].map((id) => ({
			...sample,
			id,
			thermal: {
				temperatureK: 250,
				heatCapacityJPerK: id === "d" ? Number.MIN_VALUE : 100,
			},
		})),
	],
	links: [{ id: "ab", from: "a", to: "b", conductanceWPerK: 10 }],
});
failureWorld.step();
const lastGood = failureWorld.readState();
assert.throws(
	() =>
		failureWorld.step([
			{ connect: { id: "cd", from: "c", to: "d", conductanceWPerK: 10 } },
		]),
	/Fault in entities/,
);
assert.equal(failureWorld.readState(), lastGood);
failureWorld.reset();
assert.deepEqual(failureWorld.step(), lastGood);
failureWorld.dispose();
const pair = createWorld({
	...input,
	modules: [{ provider: "thermal-pairs@1", config: {} }],
	entities: [
		sample,
		{
			...sample,
			id: "b",
			thermal: { temperatureK: 250, heatCapacityJPerK: 100 },
		},
	],
	links: [{ id: "ab", from: "a", to: "b", conductanceWPerK: 10 }],
});
const a = pair.handle("a");
assert.equal(pair.read(a).heatCapacityJPerK, 100);
assert.throws(() => pair.step([{ remove: a }]));
assert.equal(pair.readState().tick, 0);
for (let i = 0; i < 600; i++) pair.step();
assert.ok(Math.abs(pair.read(a).temperatureK! - 318.394) < 0.001);
pair.step([{ disconnect: "ab" }]);
const disconnected = pair.read(a).temperatureK;
pair.step();
assert.equal(pair.read(a).temperatureK, disconnected);
pair.step([
	{ connect: { id: "ab", from: "a", to: "b", conductanceWPerK: 10 } },
]);
assert.ok(pair.read(a).temperatureK! < disconnected!);
pair.step([{ remove: a }, { disconnect: "ab" }]);
assert.throws(() => pair.read(a));
pair.dispose();
console.log("World v2 profiles, entity transactions and replay passed");

const field = createWorld({
	...input,
	profile: "zero-gravity@1",
	entities: [
		{
			...sphere,
			motion: { linearMps: [0, 0, 0], angularRadps: [0, Math.PI / 2, 0] },
		},
	],
});
const target = field.handle("shot");
assert.throws(() =>
	field.step([{ replace: target, with: sphere }, { remove: target }]),
);
assert.equal(field.readState().tick, 0);
for (let i = 0; i < 120; i++) field.step();
assert.ok(Math.abs(field.read(target).orientation![1] - Math.SQRT1_2) < 1e-12);
field.dispose();
const evidence: Entity = {
	id: "marker",
	role: "evidence",
	capabilities: ["evidence"],
	evidence: ["survey"],
};
const scenario = {
	id: "book",
	mode: "assessment" as const,
	schemaVersion: 2 as const,
	profile: input.profile,
	entities: [evidence],
	claim,
};
function invalidAt(path: string, run: () => unknown) {
	assert.throws(
		run,
		(error) =>
			error instanceof WorldInputError &&
			error instanceof TypeError &&
			error.code === "INVALID_WORLD_INPUT" &&
			error.path === path,
	);
}
for (const line of readFileSync(
	"benchmarks/fixtures/world-profile-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [key, ok, gravity] = line.split(" ");
	const profile = key as Simulation["profile"];
	const resolve = () => resolveWorld({ ...input, profile });
	if (ok === "1")
		assert.deepEqual(resolve().gravityMps2, [0, Number(gravity), 0]);
	else {
		invalidAt("profile", resolve);
		invalidAt("profile", () => assessWorld({ ...scenario, profile }));
	}
}
for (const key of ["schemaVersion", "id", "profile", "mode", "entities"]) {
	invalidAt(key, () => resolveWorld({ ...input, [key]: undefined }));
	invalidAt(key, () => assessWorld({ ...scenario, [key]: undefined }));
}
for (const key of ["clock", "modules"])
	invalidAt(key, () => resolveWorld({ ...input, [key]: undefined }));
for (const key of [
	"id",
	"role",
	"capabilities",
	"positionM",
	"motion",
	"shape",
	"massKg",
])
	invalidAt("entities[0]." + key, () =>
		resolveWorld({ ...input, entities: [{ ...sphere, [key]: undefined }] }),
	);
invalidAt("mode", () => resolveWorld(scenario as unknown as Simulation));
invalidAt("mode", () => assessWorld(input as unknown as typeof scenario));
for (const missing of [undefined, null, 0, [], {}])
	invalidAt("claim", () =>
		assessWorld({ ...scenario, claim: missing as unknown as typeof claim }),
	);
assert.throws(() => assessWorld(scenario));
const known = assessWorld({
	...scenario,
	claim: {
		...claim,
		facts: [
			{ id: "survey", quantity: "bankElevation", unit: "m", range: [1, 1] },
		],
	},
});
invalidAt("claim", () => assessWorld({ ...scenario, claim: uncloneable }));
invalidAt("entities[1].id", () =>
	assessWorld({ ...known.world, entities: [evidence, evidence] }),
);
invalidAt("entities[0].shape", () =>
	assessWorld({
		...known.world,
		entities: [{ ...evidence, shape: { kind: "sphere", radiusM: 1 } }],
	}),
);
assert.deepEqual(known.result.missing, ["waterLevel"]);
assert.throws(
	() =>
		assessWorld({
			...known.world,
			entities: [{ ...evidence, evidence: ["survey", "survey"] }],
		}),
	/entities\[0\].evidence/,
);
assert.equal(Object.isFrozen(evidence), false);
assert.equal(Object.isFrozen(known.world.entities[0]), true);

const rustle = {
	claimId: "winter-rustle",
	scope: "grove/chapter-2",
	season: "winter",
	model: "excitation",
	version: 1,
	evidence: [{ id: "wind", condition: "movingAir", value: true }],
} as const;
const grove = {
	...scenario,
	claim: rustle,
	entities: [{ ...evidence, evidence: ["wind"] }],
};
const partial = assessWorld(grove);
assert.deepEqual(partial.result.missing, ["looseLeaves", "agitation"]);
assert.throws(
	() => assessWorld({ ...grove, entities: [evidence] }),
	/evidence/,
);
const complete = {
	...rustle,
	evidence: [
		...rustle.evidence,
		{ id: "leaves", condition: "looseLeaves", value: true },
		{ id: "motion", condition: "agitation", value: true, assumed: true },
	],
} as const;
const plausible = assessWorld({ ...grove, claim: complete });
assert.equal(plausible.result.verdict, "plausible");
assert.deepEqual(plausible.result.assumptions, ["motion"]);
const live = createWorld(input);
const snapshot = live.recording();
assert.deepEqual(live.assess(complete).result, plausible.result);
assert.deepEqual(live.recording(), snapshot);
live.dispose();

for (const row of readFileSync(
	"benchmarks/fixtures/contact-step-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [hz, limit, valid, ...v] = row.split(" ").map(Number);
	const n = valid ? v.length / 2 : v.length;
	const data = new Float64Array(v.slice(0, n));
	if (valid) contactStep(data, hz, limit);
	else assert.throws(() => contactStep(data, hz, limit));
	assert.deepEqual([...data], valid ? v.slice(n) : v);
	const falling = new Float64Array(v.slice(0, n));
	const run = () => contactStep(falling, hz, limit, -2 * hz * hz);
	if (valid) {
		run();
		for (let i = 0; i < n; i += 10) {
			data[i + 3] -= 1;
			data[i + 8] -= 2 * hz;
		}
	} else assert.throws(run);
	assert.deepEqual(falling, data);
	assert.throws(() => contactStep(falling, hz, limit, NaN));
	assert.deepEqual(falling, data);
}
for (const limit of [-1, 0.5, 2 ** 32, NaN])
	assert.throws(() =>
		contactStep(new Float64Array([1, 0, 0, 0, 0, 1, 1, 0, 0, 0]), 1, limit),
	);

for (const row of readFileSync("benchmarks/fixtures/spatial-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [count, limit, valid, ...v] = row.split(" ").map(Number);
	const query = () =>
		spherePairs(new Float64Array(v.slice(0, 4 * count)), limit);
	if (valid) assert.deepEqual([...query()], v.slice(4 * count));
	else assert.throws(query);
}
for (const row of readFileSync("benchmarks/fixtures/wake-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [length, valid, ...v] = row.split(" ").map(Number);
	const query = () => wakeRegions(new Uint32Array(v.slice(0, length)));
	if (valid) assert.deepEqual([...query()], v.slice(length));
	else assert.throws(query);
}
for (const row of readFileSync("benchmarks/fixtures/motion-wake-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [hz, limit, count, n, valid, ...v] = row.split(" ").map(Number);
	const data = new Float64Array(v.slice(0, 8 * count));
	const query = () => motionPairs(data, hz, limit);
	assert.equal(v.length, 8 * count + n * 2);
	if (valid) assert.deepEqual([...query()], v.slice(8 * count));
	else assert.throws(query);
}
const crossingWorld = createWorld({
	...input,
	profile: "zero-gravity@1",
	clock: { hz: 1, dispatch: "fixed" },
	entities: [-2, 2].map(
		(x, i): Entity => ({
			...sphere,
			id: String(i),
			positionM: [x, 0, 0],
			motion: { linearMps: [-2 * x, 0, 0], angularRadps: [0, 0, 0] },
		}),
	),
});
const crossingOwners = new Map([
	["0", 0],
	["1", 1],
]);
const startFrame = crossingWorld.readState();
assert.deepEqual(crossingWorld.sphereOverlaps(0), []);
assert.throws(() =>
	crossingWorld.sphereMotionPlan(crossingOwners, [true, false], 0),
);
assert.deepEqual(
	crossingWorld.sphereMotionPlan(crossingOwners, [true, false], 1),
	{
		candidates: [["0", "1"]],
		active: [true, true],
	},
);
assert.equal(crossingWorld.readState(), startFrame);
crossingWorld.step();
assert.deepEqual(crossingWorld.sphereOverlaps(0), []);
assert.equal(crossingWorld.read(crossingWorld.handle("0")).positionM![0], 2);
crossingWorld.dispose();
for (const row of readFileSync("benchmarks/fixtures/handoff-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [length, valid, ...v] = row.split(" ").map(Number);
	const query = () => routeRegions(new Uint32Array(v.slice(0, length)));
	if (valid) assert.deepEqual([...query()], v.slice(length));
	else assert.throws(query);
}
// Cross the x=0 seam and meet a stationary sphere at x=3 on tick one.
const transit = createWorld({
	...input,
	profile: "zero-gravity@1",
	clock: { hz: 1, dispatch: "fixed" },
	entities: [-1, 3].map(
		(x, i): Entity => ({
			...sphere,
			id: String(i),
			positionM: [x, 0, 0],
			motion: { linearMps: [i ? 0 : 2, 0, 0], angularRadps: [0, 0, 0] },
			shape: { kind: "sphere", radiusM: 1 },
		}),
	),
});
const membership = () =>
	new Map(
		["0", "1"].map((id) => [
			id,
			Number(transit.read(transit.handle(id)).positionM![0] >= 0),
		]),
	);
const transitRouter = transit.createSphereRouter(membership(), 2);
assert.deepEqual(transit.sphereOverlaps(0), []);
transit.step();
assert.deepEqual(transitRouter.advance(membership(), [false, false], 1), {
	tick: 1,
	active: [true, true],
	contacts: [{ a: "0", b: "1", owner: 1 }],
});
transit.step();
transit.step();
assert.throws(
	() => transitRouter.advance(membership(), [false, false], 1),
	/region.tick/,
);
transit.dispose();
const outside = createWorld(combined);
const single = new Map([["shot", 0]]);
assert.deepEqual(outside.sphereWakePlan(single, [false], 0), {
	active: [true],
	contacts: [],
});
outside.dispose();

const linkedInput: Simulation = {
	...combined,
	entities: [0, 2, 10, 12, 20].map(
		(x, i): Entity => ({
			...combined.entities[0],
			id: String(i),
			positionM: [x, 0, 0],
			shape: { kind: "sphere", radiusM: 1 },
		}),
	),
	links: [{ id: "bridge", from: "1", to: "2", conductanceWPerK: 10 }],
};
const linked = createWorld(linkedInput);
const zones = new Map([0, 1, 2, 3, 4].map((i) => [String(i), i]));
const awake = [true, true, true, true, false];
const start = [true, false, false, false, false];
assert.deepEqual(linked.sphereWakePlan(zones, start, 2).active, awake);
assert.deepEqual(linked.sphereMotionPlan(zones, start, 2).active, awake);
const idle = [false, false, false, false, false];
assert.deepEqual(linked.sphereWakePlan(zones, idle, 2).active, idle);
const hot = structuredClone(linkedInput);
hot.entities[1].thermal = { temperatureK: 350, heatCapacityJPerK: 100 };
hot.links![0].conductanceWPerK = 1e9;
const cooling = createWorld(hot);
const coolingRouter = cooling.createSphereRouter(zones, 5);
assert.deepEqual(cooling.sphereWakePlan(zones, idle, 2).active, awake);
assert.deepEqual(cooling.sphereMotionPlan(zones, idle, 2).active, awake);
cooling.step();
assert.equal(cooling.read(cooling.handle("1")).temperatureK, 300);
assert.equal(cooling.read(cooling.handle("2")).temperatureK, 300);
assert.deepEqual(coolingRouter.advance(zones, idle, 2).active, awake);
assert.deepEqual(cooling.sphereWakePlan(zones, idle, 2).active, idle);
cooling.step();
assert.deepEqual(coolingRouter.advance(zones, idle, 2).active, idle);
cooling.dispose();
const bridge = linked.createSphereRouter(zones, 5);
linked.step();
assert.deepEqual(bridge.advance(zones, start, 2), {
	tick: 1,
	active: awake,
	contacts: [
		{ a: "0", b: "1", owner: 0 },
		{ a: "2", b: "3", owner: 2 },
	],
});
linked.step([{ disconnect: "bridge" }]);
const separated = [true, true, false, false, false];
assert.deepEqual(bridge.advance(zones, start, 2).active, separated);
assert.deepEqual(linked.sphereWakePlan(zones, start, 2).active, separated);
linked.dispose();
const seam = createWorld({
	...input,
	entities: [0, 2, 4, 10].map(
		(x, i): Entity => ({
			...sphere,
			id: String(i),
			positionM: [x, 0, 0],
			shape: { kind: "sphere", radiusM: 1 },
		}),
	),
});
const owners = new Map([0, 1, 2, 3].map((id) => [String(id), id]));
const seeds = [true, false, false, false];
Object.defineProperty(seeds, Symbol.iterator, {
	value() {
		throw Error("Unexpected seed iterator");
	},
});
const missingSeed = [true, false, false, false];
Reflect.deleteProperty(missingSeed, "1");
Object.setPrototypeOf(missingSeed, { 1: false });
assert.throws(() => seam.sphereWakePlan(owners, missingSeed, 2), /region.seed/);
const seamBefore = seam.readState();
assert.deepEqual(seam.sphereWakePlan(owners, seeds, 2), {
	contacts: [
		["0", "1"],
		["1", "2"],
	],
	active: [true, true, true, false],
});
assert.throws(() => seam.sphereWakePlan(owners, seeds, 1));
owners.set("1", 3);
assert.deepEqual(seam.sphereWakePlan(owners, seeds, 2).active, [
	true,
	false,
	true,
	true,
]);
owners.delete("3");
assert.throws(() => seam.sphereWakePlan(owners, seeds, 2));
assert.equal(seam.readState(), seamBefore);
owners.set("3", 3);
owners.set("1", 1);
Object.defineProperty(owners, Symbol.iterator, {
	value() {
		throw Error("Unexpected membership iterator");
	},
});
const router = seam.createSphereRouter(owners, 4);
const quiet = [false, false, false, false];
assert.throws(() => router.advance(owners, quiet, 2), /region.tick/);
seam.step();
const unchanged = seam.readState();
assert.throws(() => router.advance(owners, missingSeed, 2), /region.seeds/);
owners.set("extra", 1);
assert.throws(() => router.advance(owners, quiet, 2), /region.membership/);
owners.delete("extra");
owners.set("0", 1);
owners.set("1", 0);
assert.throws(() => router.advance(owners, quiet, 1));
assert.deepEqual(router.advance(owners, quiet, 2), {
	tick: 1,
	active: [true, true, true, false],
	contacts: [
		{ a: "0", b: "1", owner: 1 },
		{ a: "1", b: "2", owner: 0 },
	],
});
assert.equal(seam.readState(), unchanged);
assert.throws(() => router.advance(owners, quiet, 2), /region.tick/);
seam.step();
assert.deepEqual(router.advance(owners, quiet, 2).active, quiet);
seam.step([{ replace: seam.handle("1"), with: { ...sphere, id: "1" } }]);
assert.throws(() => router.advance(owners, quiet, 10), /region.handoff/);
seam.reset();
const expired = seam.createSphereRouter(owners, 4);
seam.reset();
seam.step();
assert.throws(() => expired.advance(owners, quiet, 2), /region.tick/);
seam.dispose();
const rocks = Array.from(
	{ length: 193 },
	(_, i): Entity => ({
		...sphere,
		id: String(i),
		positionM: [((i * 7) % 19) - 9, ((i * 13) % 23) - 11, ((i * 5) % 11) - 5],
		shape: { kind: "sphere", radiusM: 0.25 + (i % 7) * 0.5 },
	}),
);
const spatial = createWorld({ ...input, entities: rocks });
const oracle: string[][] = [];
for (const [i, a] of rocks.entries())
	for (const b of rocks.slice(i + 1)) {
		const d = a.positionM!.reduce(
			(sum, x, k) => sum + (x - b.positionM![k]) ** 2,
			0,
		);
		if (
			a.shape?.kind === "sphere" &&
			b.shape?.kind === "sphere" &&
			d <= (a.shape.radiusM + b.shape.radiusM) ** 2
		)
			oracle.push([a.id, b.id]);
	}
assert.ok(oracle.length > 0);
const snapshotBefore = spatial.readState();
assert.throws(() => spatial.sphereOverlaps(oracle.length - 1), RangeError);
assert.deepEqual(spatial.sphereOverlaps(oracle.length), oracle);
assert.equal(spatial.readState(), snapshotBefore);
spatial.dispose();

const [initialLedger, conversion, receipt, committed] = readFileSync(
	"benchmarks/fixtures/ledger-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")
	.map((line) => BigInt64Array.from(line.split(" ").map(BigInt)));
const ledger = createParcelLedger(initialLedger);
try {
	const id = initialLedger[5];
	assert.throws(() => ledger.read(id + (1n << 64n)), RangeError);
	const before = ledger.read(id);
	const bad = conversion.slice();
	bad[23] = -(1n << 63n);
	assert.throws(() => ledger.commit(bad));
	assert.deepEqual(ledger.read(id), before);
	assert.deepEqual(ledger.commit(conversion), receipt);
	assert.throws(() => ledger.commit(conversion));
	assert.deepEqual(ledger.read(id), committed);
} finally {
	ledger.free();
}

const wideWorld = createWorld({
	...input,
	parcelLedger: readFileSync("benchmarks/fixtures/ledger-counts-v1.txt", "utf8")
		.split("\n")[0]
		.split(" "),
});
assert.deepEqual(wideWorld.parcelCounts(), {
	bodies: 1n,
	droplets: 1000000n,
	particles: (1n << 64n) + 3n,
	meshElements: 12n,
	cells: 64n,
});
wideWorld.dispose();
assert.throws(() => wideWorld.parcelCounts());
const parcelWorld = {
	...input,
	parcelLedger: Array.from(initialLedger, String),
};
const convert = Array.from(conversion.slice(2), String);
const parcelId = convert[0];
const coupled = createWorld(parcelWorld);
try {
	const initial = coupled.readState();
	const counts = coupled.parcelCounts()!;
	assert.ok(Object.isFrozen(counts));
	assert.equal(counts.droplets, 1000000n);
	assert.equal(counts.cells, 0n);
	const converted = coupled.step([{ convert }]);
	assert.deepEqual(coupled.parcelCounts(), {
		...counts,
		droplets: 0n,
		cells: 64n,
	});
	assert.equal(counts.droplets, 1000000n);
	assert.deepEqual(converted.events, [
		{
			source: "entities",
			event: {
				kind: "conversion",
				parcel: parcelId,
				change: convert,
				previous: Array.from(receipt.slice(0, 15), String),
				residual: Array.from(receipt.slice(15), String),
			},
		},
	]);
	const expected = { [parcelId]: Array.from(committed.slice(1), String) };
	const next = coupled.step();
	assert.deepEqual(
		(next.state.entities as { parcels: unknown }).parcels,
		expected,
	);
	assert.deepEqual(replayWorld(parcelWorld, coupled.recording()), next);
	const recoveredLedger = restoreWorld(parcelWorld, coupled.recording(), next);
	assert.deepEqual(recoveredLedger.parcelCounts(), coupled.parcelCounts());
	assert.deepEqual(recoveredLedger.step(), coupled.step());
	recoveredLedger.dispose();
	coupled.reset();
	assert.deepEqual(coupled.readState(), initial);
	assert.deepEqual(coupled.parcelCounts(), counts);
	const invalid = convert.slice();
	invalid[21] = "9223372036854775808";
	assert.throws(
		() => coupled.step([{ convert: invalid }]),
		/parcelLedger.range/,
	);
	const before = coupled.readState();
	assert.throws(
		() => coupled.step([{ insert: marker }, { convert }, { convert }]),
		/Fault/,
	);
	assert.throws(() => coupled.handle(marker.id));
	assert.deepEqual(coupled.readState(), before);
	assert.deepEqual(coupled.parcelCounts(), counts);
	coupled.reset();
	assert.deepEqual(coupled.step([{ convert }]), converted);
	coupled.reset();
	const idle = coupled.step();
	const mixed = coupled.step([{ insert: marker }, { convert }]);
	assert.equal(coupled.read(coupled.handle(marker.id)).id, marker.id);
	assert.deepEqual(mixed.events, converted.events);
	const after = coupled.step([{ remove: coupled.handle(marker.id) }]);
	assert.deepEqual(after.events, []);
	assert.deepEqual(
		(after.state.entities as { parcels: unknown }).parcels,
		expected,
	);
	verifyWorldReplay(parcelWorld, coupled.recording(), [idle, mixed, after]);
} finally {
	coupled.dispose();
}

const basinWorld = {
	...input,
	parcelLedger: "1 0 0 0 0 9 7 1 4 1 1000 48000000000 0 0 0 0 0 0 0 0 0".split(
		" ",
	),
};
const basin = {
	parcel: "9",
	owner: "7",
	geometry: [4, 4, 3, 1000, 1, 1, 2, 0.5, 3, 1, 2, 0.5],
};
const wet = createWorld(basinWorld);
try {
	const spill = wet.step([{ basin }]);
	const event = spill.events[0].event as {
		change: string[];
		residual: string[];
	};
	assert.equal(event.change[7], "46952802449");
	assert.equal(event.change[17], "-1047197551");
	assert.deepEqual(event.residual, ["0", "0", "0", "0", "0"]);
	const still = wet.step([{ basin }]);
	assert.equal((still.events[0].event as { change: string[] }).change[17], "0");
	verifyWorldReplay(basinWorld, wet.recording(), [spill, still]);
	assert.throws(() => wet.step([{ basin: { ...basin, owner: "8" } }]), /Fault/);
	assert.deepEqual(wet.readState(), still);
} finally {
	wet.dispose();
}

const connected = {
	...basinWorld,
	parcelLedger: [
		...basinWorld.parcelLedger,
		..."10 8 1 4 1 1000 100000000 0 0 0 0 0 0 0 0 0".split(" "),
	],
};
const receiver = {
	parcel: "10",
	owner: "8",
	dimensionsM: [2, 1, 1] as [number, number, number],
};
const pairWorld = createWorld(connected);
try {
	const original = pairWorld.readState();
	assert.throws(
		() =>
			pairWorld.step([
				{
					basin: {
						...basin,
						receiver: { ...receiver, dimensionsM: [1, 1, 1] },
					},
				},
			]),
		/Fault/,
	);
	assert.deepEqual(pairWorld.readState(), original);
	pairWorld.reset();
	const step = () => pairWorld.step([{ basin: { ...basin, receiver } }]);
	const routed = step();
	const flux = (frame: typeof routed) =>
		frame.events.map(({ event }) => (event as { change: string[] }).change[17]);
	assert.deepEqual(flux(routed), ["-1047197551", "1047197551"]);
	const after = step();
	assert.deepEqual(flux(after), ["0", "0"]);
	const cells = (after.state.entities as { parcels: Record<string, string[]> })
		.parcels;
	assert.equal(cells["10"][5], "1147197551");
	assert.equal(BigInt(cells["9"][5]) + BigInt(cells["10"][5]), 48100000000n);
	verifyWorldReplay(connected, pairWorld.recording(), [routed, after]);
} finally {
	pairWorld.dispose();
}

const regionalInput: Simulation = {
	...connected,
	clock: { hz: 30, dispatch: "fixed" },
	region: "4 1 1 9 10 1 1 2 1 10 9 4 4".split(" "),
};
const regionalWorld = createWorld(regionalInput);
function seamBatch(world: ReturnType<typeof createWorld>) {
	const entities = world.readState().state.entities as {
		regionPlan: string[];
	};
	const words = entities.regionPlan;
	assert.equal(words.length, 45);
	const samples: string[] = [];
	for (let i = 0; i < words.length; i += 9) {
		const stamp = words.slice(i, i + 9);
		assert.equal(stamp[0], "120");
		samples.push(
			...stamp,
			"1",
			stamp[1] === "1" ? "3" : "2",
			stamp[1] === "1" ? "250000" : "125000",
			"0",
			"0",
			"0",
		);
	}
	return samples;
}
try {
	const initial = regionalWorld.readState();
	const first = seamBatch(regionalWorld);
	const frames = [];
	for (let i = 0; i < 30; i++) {
		const frame = regionalWorld.step([{ exchanges: seamBatch(regionalWorld) }]);
		const { parcels } = frame.state.entities as {
			parcels: Record<string, string[]>;
		};
		const net = 875000n * BigInt(i + 1);
		assert.equal(BigInt(parcels["9"][6]), -net);
		assert.equal(BigInt(parcels["10"][6]), net);
		for (const { event } of frame.events) {
			const { residual } = event as { residual: string[] };
			assert.equal(residual[1], "0");
		}
		assert.equal(BigInt(parcels["9"][5]), 48000000000n - 10n * BigInt(i + 1));
		assert.equal(BigInt(parcels["10"][5]), 100000000n + 10n * BigInt(i + 1));
		assert.equal(frame.events.length, 2);
		frames.push(frame);
	}
	verifyWorldReplay(regionalInput, regionalWorld.recording(), frames);
	const last = regionalWorld.readState();
	const accepted = regionalWorld.recording();
	assert.throws(() => regionalWorld.step([{ exchanges: first }]), /Fault/);
	assert.deepEqual(regionalWorld.readState(), last);
	assert.deepEqual(regionalWorld.recording(), accepted);
	const resumed = restoreWorld(regionalInput, regionalWorld.recording(), last);
	try {
		const next = resumed.step([{ exchanges: seamBatch(resumed) }]);
		verifyWorldReplay(regionalInput, resumed.recording(), [...frames, next]);
	} finally {
		resumed.dispose();
	}
	const failed = first.slice();
	failed[69] = "0";
	for (const commands of [
		[],
		[{ exchanges: failed }],
		[{ exchanges: first.slice(15) }],
		[{ exchanges: first.slice().copyWithin(15, 0, 15) }],
		[{ exchanges: first }, { exchanges: first }],
	]) {
		regionalWorld.reset();
		assert.throws(() => regionalWorld.step(commands), /Fault/);
		assert.deepEqual(regionalWorld.readState(), initial);
		assert.equal(regionalWorld.recording().commands.length, 0);
	}
	regionalWorld.reset();
	assert.deepEqual(regionalWorld.step([{ exchanges: first }]), frames[0]);
} finally {
	regionalWorld.dispose();
}

// One air-to-water pressure work transfer per world tick.
const pressureInput = {
	...regionalInput,
	region: "1 1 1 9 10 1 1".split(" "),
};
const pressureWorld = createWorld(pressureInput);
const pressureReference = [];
try {
	const side = 2 * Math.PI;
	const data = new Float64Array([
		side,
		side,
		0,
		1 / 30,
		1e-6,
		3,
		4,
		2,
		0.5,
		-1,
		0,
		0,
		0,
		0,
	]);
	let joules = 0;
	let returned = false;
	const history = [];
	for (let tick = 0; tick < 60; tick++) {
		const plan = (
			pressureWorld.readState().state.entities as { regionPlan: string[] }
		).regionPlan;
		assert.equal(plan.length, 9);
		const step = periodicPressure(data);
		const work = step[12];
		returned ||= work < 0;
		const exchanges = [...plan, "1", "0", String(work), "0", "0", "0"];
		const frame = pressureWorld.step([{ exchanges }]);
		pressureReference.push({
			...(frame.state.entities as object),
			pressure: Array.from(step),
		});
		history.push(frame);
		joules += (step[4] + step[10]) * side * side;
		const { parcels } = frame.state.entities as {
			parcels: Record<string, string[]>;
		};
		const credit = Number(parcels["10"][6]);
		assert.equal(Number(parcels["9"][6]) + credit, 0);
		assert(Math.abs(credit + step[13] - joules * 1e6) < 1e-7);
		assert(Math.abs(step[13]) <= 0.5);
		data[2] = step[13];
		data.set([step[0], step[1], step[6], step[7]], 10);
	}
	assert(returned);
	verifyWorldReplay(pressureInput, pressureWorld.recording(), history);
} finally {
	pressureWorld.dispose();
}

const autoInput: Simulation = {
	...pressureInput,
	pressure: {
		widthM: 2 * Math.PI,
		lengthM: 2 * Math.PI,
		viscosityM2s: 1e-6,
		bands: [[3, 4, 2, 0.5, -1]],
	},
};
assert.throws(() =>
	createWorld({ ...autoInput, region: regionalInput.region }),
);
const auto = createWorld(autoInput);
try {
	const history = [];
	for (let i = 0; i < 17; i++) history.push(auto.step());
	const saved = JSON.parse(JSON.stringify(auto.readState()));
	const log = JSON.parse(JSON.stringify(auto.recording()));
	const resumed = restoreWorld(autoInput, log, saved);
	try {
		assert.throws(() =>
			resumed.step([
				{
					exchanges: [
						...saved.state.entities.regionPlan,
						"1",
						"0",
						"1",
						"0",
						"0",
						"0",
					],
				},
			]),
		);
		assert.deepEqual(resumed.readState(), auto.readState());
		assert.deepEqual(resumed.recording(), auto.recording());
		for (let i = 17; i < 60; i++) {
			const frame = auto.step();
			assert.deepEqual(resumed.step(), frame);
			history.push(frame);
		}
		assert.deepEqual(
			history.map((frame) => frame.state.entities),
			pressureReference,
		);
		verifyWorldReplay(autoInput, auto.recording(), history);
	} finally {
		resumed.dispose();
	}
} finally {
	auto.dispose();
}

const seededInput: Simulation = {
	...autoInput,
	pressure: {
		...autoInput.pressure!,
		bands: [[3, 4, 2, 0, 0]],
		forcing: { seed: 42, tauS: [0.25] },
	},
};
for (const forcing of [
	{ seed: -1, tauS: [1] },
	{ seed: 42, tauS: [] },
	{ seed: 42, tauS: [0] },
]) {
	assert.throws(() =>
		createWorld({
			...seededInput,
			pressure: { ...seededInput.pressure!, forcing },
		}),
	);
}
assert.throws(() =>
	createWorld({
		...autoInput,
		pressure: {
			...autoInput.pressure!,
			forcing: seededInput.pressure!.forcing,
		},
	}),
);
const seeded = createWorld(seededInput);
const manual = createWorld(autoInput);
try {
	let pair = [0, 0];
	const frames = [];
	for (let tick = 0; tick <= 12; tick++) {
		pair = Array.from(
			fieldSpectrum(
				new Float64Array([
					42,
					tick,
					0,
					1 / 30,
					0,
					1,
					0,
					0.25,
					3,
					4,
					2,
					...pair,
				]),
			),
		);
		if (!tick) {
			assert.deepEqual(
				(seeded.readState().state.entities as Record<string, unknown>)
					.pressureCoefficients,
				pair,
			);
			continue;
		}
		const frame = seeded.step();
		frames.push(frame);
		const { pressureCoefficients, ...state } = frame.state.entities as Record<
			string,
			unknown
		>;
		assert.deepEqual(pressureCoefficients, pair);
		assert.deepEqual(
			state,
			manual.step([{ pressureCoefficients: pair }]).state.entities,
		);
	}
	verifyWorldReplay(seededInput, seeded.recording(), frames);
	const resumed = restoreWorld(
		seededInput,
		JSON.parse(JSON.stringify(seeded.recording())),
		JSON.parse(JSON.stringify(seeded.readState())),
	);
	try {
		assert.throws(() => resumed.step([{ pressureCoefficients: [0, 0] }]));
		assert.deepEqual(resumed.step(), seeded.step());
	} finally {
		resumed.dispose();
	}
} finally {
	manual.dispose();
	seeded.dispose();
}

const forced = createWorld(autoInput);
try {
	const first = forced.step();
	const reverse = { pressureCoefficients: [-0.5, 1] };
	const reversed = forced.step([reverse]);
	const log = JSON.parse(JSON.stringify(forced.recording()));
	const restored = restoreWorld(
		autoInput,
		{ ...log, ticks: 1 },
		JSON.parse(JSON.stringify(first)),
	);
	try {
		const before = restored.recording();
		assert.throws(() => restored.step([reverse]));
		assert.deepEqual(restored.recording(), before);
		assert.deepEqual(restored.step(), reversed);
		for (const invalid of [
			[reverse, reverse],
			[{ pressureCoefficients: [1] }],
			[{ pressureCoefficients: [1, NaN] }],
		]) {
			const accepted = restored.recording();
			assert.throws(() => restored.step(invalid));
			assert.deepEqual(restored.readState(), reversed);
			assert.deepEqual(restored.recording(), accepted);
		}
		const free = restored.step([{ pressureCoefficients: [0, 0] }]);
		const again = restored.step();
		const budget = (frame: typeof first) =>
			(frame.state.entities as { pressure: number[] }).pressure;
		const side = 2 * Math.PI;
		for (const [previous, next, a, b] of [
			[first, reversed, -0.5, 1],
			[reversed, free, 0, 0],
			[free, again, 0.5, -1],
		] as const) {
			const p = budget(previous);
			assert.deepEqual(
				budget(next),
				Array.from(
					periodicPressure(
						new Float64Array([
							side,
							side,
							p[13],
							1 / 30,
							1e-6,
							3,
							4,
							2,
							a,
							b,
							p[0],
							p[1],
							p[6],
							p[7],
						]),
					),
				),
			);
		}
		verifyWorldReplay(autoInput, restored.recording(), [
			first,
			reversed,
			free,
			again,
		]);
		const committed = restored.recording();
		assert.throws(
			() => restored.step([{ pressureCoefficients: [Number.MAX_VALUE, 0] }]),
			/Fault/,
		);
		assert.deepEqual(restored.recording(), committed);
		assert.deepEqual(restored.readState(), again);
		const recovered = restoreWorld(
			autoInput,
			restored.recording(),
			restored.readState(),
		);
		try {
			assert.deepEqual(forced.step([{ pressureCoefficients: [0, 0] }]), free);
			assert.deepEqual(forced.step(), again);
			assert.deepEqual(recovered.step(), forced.step());
		} finally {
			recovered.dispose();
		}
	} finally {
		restored.dispose();
	}
} finally {
	forced.dispose();
}

const irradiated: Simulation = {
	...input,
	clock: { hz: 2, dispatch: "fixed" },
	modules: [{ provider: "thermal-pairs@1", config: {} }],
	entities: [sample],
	solar: {
		target: "a",
		source: 1,
		revision: 1,
		latitudeDeg: 0,
		longitudeDeg: 0,
		startUnixS: 100,
		endUnixS: 102,
		towardSunENU: [0, 0, 1],
		directNormalWm2: 500,
		diffuseHorizontalWm2: 100,
		normalENU: [0, 0, 1],
		areaM2: 2,
		albedo: 0.25,
		outgoingWm2: 50,
		width: 1,
		spacingM: 1,
		column: 0,
		row: 0,
		sectors: 64,
		heightsM: [0],
	},
};
const solarCases = readFileSync("benchmarks/fixtures/solar-tick-v1.txt", "utf8")
	.trim()
	.split("\n");
assert.equal(solarCases.length, 7);
for (const line of solarCases) {
	const [hz, automatic, east, up, diffuse, height, ...expected] = line
		.split(" ")
		.map(Number);
	const run = () =>
		solarTick(
			new Float64Array([
				1,
				1,
				0,
				0,
				100,
				110,
				east,
				0,
				up,
				500,
				diffuse,
				0,
				0,
				1,
				2,
				0.25,
				50,
				2,
				1,
				0,
				0,
				64,
			]),
			new Float64Array([0, height]),
			hz,
			automatic === 1,
		);
	if (!expected.length) assert.throws(run);
	else {
		const result = run();
		assert.equal(result.length, 6);
		for (const [i, v] of result.entries())
			assert(Math.abs(v - expected[i]) <= 1e-9);
	}
}
const sunlight = createWorld(irradiated);
try {
	const bound = sunlight.handle(sample.id);
	const before = sunlight.readState();
	invalidAt("solar.target", () => sunlight.step([{ remove: bound }]));
	invalidAt("solar.target", () =>
		sunlight.step([{ replace: bound, with: sample }]),
	);
	assert.equal(sunlight.readState(), before);
	assert.equal(sunlight.recording().commands.length, 0);
	const frames = [];
	for (let tick = 1; tick <= 4; tick++) {
		const frame = sunlight.step();
		const state = frame.state.entities as {
			bodies: { temperatureK: number }[];
		};
		assert.equal(state.bodies[0].temperatureK, 350 + 4 * tick);
		assert.equal(frame.events.length, 1);
		frames.push(frame);
	}
	verifyWorldReplay(irradiated, sunlight.recording(), frames);
	const last = sunlight.readState();
	assert.throws(() => sunlight.step(), /Fault/);
	assert.equal(sunlight.readState(), last);
	sunlight.reset();
	assert.deepEqual(sunlight.step(), frames[0]);
} finally {
	sunlight.dispose();
}

const day = irradiated.solar!;
assert(!Array.isArray(day));
const night = {
	...day,
	startUnixS: 102,
	endUnixS: 103,
	towardSunENU: [0, 0, -1] as [number, number, number],
	diffuseHorizontalWm2: 0,
};
const other = { ...day, target: "b", albedo: 1, endUnixS: 103 };
const cycle: Simulation = {
	...irradiated,
	entities: [sample, { ...sample, id: "b" }],
	solar: [day, other, night],
};
for (const solar of [
	[],
	[day, other],
	[day, day],
	[day, { ...night, startUnixS: 101 }],
	[day, { ...night, startUnixS: 103, endUnixS: 104 }],
]) {
	assert.throws(() => createWorld({ ...cycle, solar }), /solar/);
}
const daylight = createWorld(cycle);
try {
	const frames = [];
	for (let tick = 1; tick <= 6; tick++) {
		const frame = daylight.step();
		const state = frame.state.entities as {
			bodies: { temperatureK: number }[];
		};
		assert.deepEqual(
			state.bodies.map((b) => b.temperatureK),
			[tick <= 4 ? 350 + 4 * tick : 366 - 0.5 * (tick - 4), 350 - 0.5 * tick],
		);
		assert.equal(frame.events.length, 2);
		frames.push(frame);
	}
	verifyWorldReplay(cycle, daylight.recording(), frames);
	daylight.reset();
	for (const expected of frames) assert.deepEqual(daylight.step(), expected);
} finally {
	daylight.dispose();
}

const coupledSun = createWorld({
	...cycle,
	links: [{ id: "ab", from: "a", to: "b", conductanceWPerK: 10 }],
});
try {
	for (let tick = 1; tick <= 6; tick++) {
		const { bodies } = coupledSun.step().state.entities as {
			bodies: { temperatureK: number }[];
		};
		const [a, b] = bodies.map((body) => body.temperatureK);
		const expected = 700 + 3.5 * Math.min(4, tick) - Math.max(0, tick - 4);
		assert(Math.abs(a + b - expected) < 1e-10);
		if (tick === 2) assert(b > 349);
	}
} finally {
	coupledSun.dispose();
}

const noon = {
	...day,
	startUnixS: 946727999,
	endUnixS: 946728001,
	towardSunENU: "usno@1" as const,
	diffuseHorizontalWm2: 0,
};
const sky: Simulation = {
	...cycle,
	solar: [noon, { ...noon, target: "b", longitudeDeg: 180 }],
};
const globe = createWorld(sky);
try {
	const frame = globe.step();
	const state = frame.state.entities as { bodies: { temperatureK: number }[] };
	assert(state.bodies[0].temperatureK > 352);
	assert.equal(state.bodies[1].temperatureK, 349.5);
	verifyWorldReplay(sky, globe.recording(), [frame]);
} finally {
	globe.dispose();
}
assert.throws(
	() =>
		createWorld({ ...sky, solar: { ...noon, endUnixS: noon.startUnixS + 61 } }),
	/ephemeris/,
);

const canopyWorld: Simulation = {
	...input,
	clock: { hz: 1, dispatch: "fixed" },
	parcelLedger: [
		"0",
		"0",
		"0",
		"0",
		"0",
		...[300, 0, 0, 0, 1000000, 1000].flatMap((mass, i) =>
			[
				i + 1,
				7,
				1,
				4,
				1,
				1000,
				mass,
				0,
				i === 4 ? 2000000 : 0,
				0,
				0,
				0,
				0,
				0,
				0,
				0,
			].map(String),
		),
	],
};
const canopy = {
	parcels: "1 7 2 7 3 7 4 7 5 7 6 7".split(" "),
	rainMg: "150",
	capacityMg: "100",
	coverPpm: "600000",
	demandMg: "10",
	densityKgM3: 1,
	dragAreaM2: 1,
};
const forest = createWorld(canopyWorld);
try {
	const frames = [];
	const cases = readFileSync(
		"benchmarks/fixtures/canopy-exchange-v1.txt",
		"utf8",
	)
		.trim()
		.split("\n");
	assert.equal(cases.length, 2);
	for (const line of cases) {
		const expected = line.split(" ");
		const wet = expected[4];
		const [ground, vapor, air] = expected.slice(8).map(Number);
		const frame = forest.step([{ canopy }]);
		assert.deepEqual(frame.events[0].event, {
			kind: "canopy",
			anchor: "6",
			interceptedMg: expected[0],
			throughfallMg: expected[1],
			drainageMg: expected[2],
			evaporationMg: expected[3],
			retainedMg: wet,
			impulseMicroNs: expected.slice(5, 8),
		});
		const { parcels: p } = frame.state.entities as {
			parcels: Record<string, string[]>;
		};
		assert.deepEqual(
			[p[2][5], p[3][5], p[4][5], p[5][7], p[6][7]],
			[wet, ground, vapor, air, 2000000 - air].map(String),
		);
		frames.push(frame);
	}
	verifyWorldReplay(canopyWorld, forest.recording(), frames);
	const last = forest.readState();
	assert.throws(() => forest.step([{ canopy }]), /Fault/);
	assert.equal(forest.readState(), last);
	forest.reset();
	assert.throws(() => forest.step([{ canopy }, { canopy }]), /Fault/);
	assert.equal(forest.readState().tick, 0);
} finally {
	forest.dispose();
}

{
	const words = BigInt64Array.from(
		readFileSync("benchmarks/fixtures/canopy-shares-v1.txt", "utf8")
			.trim()
			.split(/\s+/)
			.map(BigInt),
	);
	const trees = words.slice(0, 9);
	const totals = words.slice(9, 13);
	const shares = canopyShares(trees, totals);
	assert.deepEqual(shares, words.slice(13));
	for (const [i, total] of totals.entries())
		assert.equal(shares[i + 1] + shares[i + 6] + shares[i + 11], total);
	trees[3] = trees[0];
	assert.throws(() => canopyShares(trees, totals), /Invalid canopy shares/);
}
{
	const rows = readFileSync("benchmarks/fixtures/stem-v1.txt", "utf8")
		.trim()
		.split("\n");
	assert.equal(rows.length, 3);
	const state = new Float64Array(4);
	for (const line of rows) {
		const row = line.split(" ");
		const result = canopyStem(
			new Float64Array([2, 0.1, 1e9, 1e6]),
			BigInt64Array.from(row.slice(0, 3).map(BigInt)),
			4,
		);
		state.set(canopySway(state, result.slice(2, 4), 2, 1, 0, 4));
		for (const [i, value] of [...result, ...state].entries())
			assert(Math.abs(value - Number(row[3 + i])) <= 1e-12);
	}
	assert.throws(() => canopySway(state, new Float64Array(2), 2, 2, 0, 4));
}
const stand = { anchor: "6", trees: "7 1 1 9 3 3".split(" ") };
const wooded = { ...canopyWorld, stands: [stand] };
assert.throws(
	() => createWorld({ ...wooded, stands: [stand, { ...stand, anchor: "5" }] }),
	/stand.id/,
);
const coarse = createWorld(wooded);
const refined = createWorld(wooded);
try {
	const frames = [];
	for (const refine of [true, false, true]) {
		const edit = { ...canopy, rainMg: "50" };
		const reference = coarse.step([{ canopy: edit }]);
		const frame = refined.step([{ canopy: { ...edit, refine } }]);
		assert.deepEqual(frame.state, reference.state);
		const reports = frame.events.map(
			(e) =>
				e.event as {
					kind: string;
					rows: string[];
					retainedMg: string;
					impulseMicroNs: string[];
				},
		);
		const detail = reports.find((e) => e.kind === "canopyShares");
		assert.equal(!!detail, refine);
		if (detail) {
			const { rows } = detail;
			assert.deepEqual([rows[0], rows[5]], ["7", "9"]);
			const total = reports.find((e) => e.kind === "canopy")!;
			assert.deepEqual(
				[1, 2, 3, 4].map((i) => String(BigInt(rows[i]) + BigInt(rows[i + 5]))),
				[total.retainedMg, ...total.impulseMicroNs],
			);
		}
		frames.push(frame);
	}
	verifyWorldReplay(wooded, refined.recording(), frames);
} finally {
	coarse.dispose();
	refined.dispose();
}

const stems = ["7", "9"].map((id) => ({
	id,
	heightM: 2,
	diameterM: 0.1,
	youngPa: 1e9,
	strengthPa: 10000,
	evidence: "synthetic-control",
}));
const loaded = { ...wooded, stands: [{ ...stand, stems }] };
const standWorld = createWorld(loaded);
try {
	const frame = standWorld.step([{ canopy }]);
	const loads = frame.events
		.map(
			(e) =>
				e.event as {
					kind: string;
					tree: string;
					momentNm: number;
					overloaded: boolean;
				},
		)
		.filter((e) => e.kind === "stemLoad");
	assert.deepEqual(
		loads.map((e) => [e.tree, e.momentNm, e.overloaded]),
		[
			["7", 0.5, false],
			["9", 1.5, true],
		],
	);
	verifyWorldReplay(loaded, standWorld.recording(), [frame]);
} finally {
	standWorld.dispose();
}
assert.throws(
	() =>
		createWorld({
			...loaded,
			stands: [{ ...stand, stems: stems.map((s) => ({ ...s, evidence: "" })) }],
		}),
	/evidence/,
);

const waving = {
	...wooded,
	clock: { hz: 60, dispatch: "fixed" as const },
	stands: [
		{
			...stand,
			stems: stems.map((s) => ({
				...s,
				strengthPa: 1e6,
				sway: { frequencyHz: 1, dampingRatio: 0.08 },
			})),
		},
	],
};
const gust = createWorld(waving);
try {
	const frames = [gust.step([{ canopy }])];
	const tip = (frame: (typeof frames)[number]) =>
		(frame.state.entities as { sway: Record<string, number[]> }).sway["7"];
	assert(tip(frames[0])[2] > 0);
	for (let i = 0; i < 120; i++) frames.push(gust.step());
	assert(tip(frames[1])[0] > tip(frames[0])[0]);
	assert(tip(frames[45])[0] < 0);
	assert(Math.abs(tip(frames[75])[0]) < Math.abs(tip(frames[15])[0]));
	verifyWorldReplay(waving, gust.recording(), frames);
	gust.reset();
	assert.deepEqual(tip(gust.readState()), [0, 0, 0, 0]);
} finally {
	gust.dispose();
}

const reacting = {
	...waving,
	stands: waving.stands.map((s) => ({ ...s, windFeedback: true })),
};
const flowing = createWorld(reacting);
const controlWind = createWorld(waving);
try {
	const frames = [];
	for (let i = 0; i < 2; i++) {
		const before = flowing.readState();
		invalidAt("stand.windFeedback", () => flowing.step());
		invalidAt("stand.windFeedback", () =>
			flowing.step([{ canopy }, { canopy }]),
		);
		assert.equal(flowing.readState(), before);
		assert.equal(flowing.recording().commands.length, i);
		const frame = flowing.step([{ canopy }]);
		const control = controlWind.step([{ canopy }]);
		const air = (f: typeof frame) => {
			const { parcels: p } = f.state.entities as {
				parcels: Record<string, string[]>;
			};
			assert.equal(BigInt(p[5][7]) + BigInt(p[6][7]), 2000000n);
			return BigInt(p[5][7]);
		};
		if (i === 0) assert.equal(air(frame), air(control));
		else assert(air(frame) > air(control));
		frames.push(frame);
	}
	verifyWorldReplay(reacting, flowing.recording(), frames);
	const record = flowing.recording();
	const restoredWind = restoreWorld(
		reacting,
		{ ...record, ticks: 1 },
		frames[0],
	);
	try {
		assert.deepEqual(restoredWind.step(), frames[1]);
		assert.deepEqual(restoredWind.recording(), record);
	} finally {
		restoredWind.dispose();
	}
	assert.throws(
		() =>
			replayWorld(reacting, {
				...record,
				commands: record.commands.slice(0, 1),
			}),
		/Fault/,
	);
} finally {
	flowing.dispose();
	controlWind.dispose();
}

{
	const mirror = reacting.parcelLedger!.slice(5);
	for (let i = 0; i < mirror.length; i += 16) {
		mirror[i] = String(Number(mirror[i]) + 10);
		mirror[i + 1] = "8";
		mirror[i + 8] = String(-BigInt(mirror[i + 8]));
	}
	const twin = {
		...reacting,
		parcelLedger: [...reacting.parcelLedger!, ...mirror],
		stands: [
			...reacting.stands,
			{
				...reacting.stands[0],
				anchor: "16",
				trees: "17 1 1 19 3 3".split(" "),
				stems: reacting.stands[0].stems.map((stem) => ({
					...stem,
					id: String(Number(stem.id) + 10),
				})),
			},
		],
	};
	const dry = { ...canopy, rainMg: "0" };
	const east = { canopy: dry };
	const west = {
		canopy: { ...dry, parcels: "11 8 12 8 13 8 14 8 15 8 16 8".split(" ") },
	};
	const forward = createWorld(twin);
	const reverse = createWorld(twin);
	try {
		const initial = forward.readState();
		invalidAt("stand.windFeedback", () => forward.step([east]));
		invalidAt("stand.windFeedback", () => forward.step([east, east, west]));
		assert.equal(forward.readState(), initial);
		assert.equal(forward.recording().commands.length, 0);
		const a = [],
			b = [];
		for (let tick = 0; tick < 60; tick++) {
			const frame = forward.step([east, west]);
			const other = reverse.step([west, east]);
			assert.deepEqual(frame.state, other.state);
			const { parcels, sway } = frame.state.entities as {
				parcels: Record<string, string[]>;
				sway: Record<string, number[]>;
			};
			assert.equal(BigInt(parcels[5][7]) + BigInt(parcels[6][7]), 2000000n);
			assert.equal(BigInt(parcels[15][7]) + BigInt(parcels[16][7]), -2000000n);
			for (const id of [7, 9]) {
				if (tick === 0) assert(sway[id][0] > 0);
				for (const axis of [0, 2])
					assert(Math.abs(sway[id][axis] + sway[id + 10][axis]) <= 1e-12);
			}
			a.push(frame);
			b.push(other);
		}
		verifyWorldReplay(twin, forward.recording(), a);
		verifyWorldReplay(twin, reverse.recording(), b);
	} finally {
		forward.dispose();
		reverse.dispose();
	}
}

function windTrace(hz: number, refine: boolean) {
	const app = createWorld({ ...reacting, clock: { hz, dispatch: "fixed" } });
	const samples: number[][] = [];
	try {
		for (let tick = 1; tick <= 10 * hz; tick++) {
			const frame = app.step([{ canopy: { ...canopy, rainMg: "0", refine } }]);
			const { parcels, sway } = frame.state.entities as {
				parcels: Record<string, string[]>;
				sway: Record<string, number[]>;
			};
			const air = Number(parcels[5][7]);
			assert.equal(air + Number(parcels[6][7]), 2000000);
			const x = sway[7][0],
				other = sway[9][0];
			assert(Math.max(Math.abs(x), Math.abs(other)) <= 0.2);
			if (tick % (hz / 60) === 0) samples.push([x, other, air]);
		}
		return samples;
	} finally {
		app.dispose();
	}
}
{
	const runs = [60, 120, 240].map((hz) => windTrace(hz, false));
	assert.deepEqual(windTrace(60, true), runs[0]);
	const errors = runs.slice(1).map((run, i) => {
		assert.equal(run.length, 600);
		const max = [0, 0, 0];
		for (const [j, row] of run.entries())
			for (const [k, value] of row.entries())
				max[k] = Math.max(max[k], Math.abs(value - runs[i][j][k]));
		return [Math.max(max[0], max[1]), max[2]];
	});
	console.log("Wind refinement", JSON.stringify(errors));
	for (const [i, limit] of [0.0001, 10000].entries())
		assert(errors[1][i] < errors[0][i] && errors[1][i] < limit);
}

const drainageWorld: Simulation = {
	...canopyWorld,
	parcelLedger: [
		...canopyWorld.parcelLedger!,
		...[7, 8, 9, 10].flatMap((id) =>
			[id, 7, 1, 4, 1, 1000, ...Array(10).fill(0)].map(String),
		),
	],
};
const catchment = {
	parcels: "3 7 7 7 8 7 9 7 10 7".split(" "),
	capacityMg: "100",
	fieldMg: "40",
	intakeMg: "80",
	percolationMg: "25",
	aquiferCapacityMg: "30",
	flowMg: "60",
	reachMm: "100",
	outletMm: "0",
};
const valley = createWorld(drainageWorld);
try {
	const frames = [valley.step([{ canopy }]), valley.step([{ canopy }])];
	for (const expected of [
		[55, 25, 110, 0],
		[50, 30, 50, 60],
		[50, 30, 0, 110],
		[50, 30, 0, 110],
	]) {
		const frame = valley.step([{ catchment }]);
		const { parcels: p } = frame.state.entities as {
			parcels: Record<string, string[]>;
		};
		assert.equal(p[3][5], "0");
		assert.deepEqual(
			[7, 8, 9, 10].map((id) => Number(p[id][5])),
			expected,
		);
		assert.equal(
			[1, 2, 3, 4, 7, 8, 9, 10].reduce((m, id) => m + BigInt(p[id][5]), 0n),
			300n,
		);
		frames.push(frame);
	}
	verifyWorldReplay(drainageWorld, valley.recording(), frames);
	for (const invalid of [
		{ outletMm: "101" },
		{ parcels: "3 7 7 7 8 7 9 7 9 7".split(" ") },
		{ fieldMg: "101" },
		{ parcels: "3 8 7 7 8 7 9 7 10 7".split(" ") },
	]) {
		valley.reset();
		const last = valley.step([{ canopy }]);
		assert.throws(
			() => valley.step([{ catchment: { ...catchment, ...invalid } }]),
			/Fault/,
		);
		assert.deepEqual(valley.readState(), last);
	}
} finally {
	valley.dispose();
}

const riverInput: Simulation = {
	...input,
	clock: { hz: 1, dispatch: "fixed" },
	parcelLedger: [
		...Array(5).fill("0"),
		...Array.from({ length: 13 }, (_, index) => {
			const id = index + 1;
			return [
				id,
				Math.ceil(id / 4),
				1,
				4,
				1,
				1000,
				id === 4 ? 90 : id === 8 ? 60 : 0,
				...Array(9).fill(0),
			].map(String);
		}).flat(),
	],
};
const confluence = readFileSync("benchmarks/fixtures/confluence-v1.txt", "utf8")
	.trim()
	.split("\n");
assert.equal(confluence.length, 7);
const branches = confluence.slice(0, 3).map((line) => {
	const words = line.split(" ");
	const [
		capacityMg,
		fieldMg,
		intakeMg,
		percolationMg,
		aquiferCapacityMg,
		flowMg,
		reachMm,
		outletMm,
	] = words.slice(10);
	return {
		catchment: {
			parcels: words.slice(0, 10),
			capacityMg,
			fieldMg,
			intakeMg,
			percolationMg,
			aquiferCapacityMg,
			flowMg,
			reachMm,
			outletMm,
		},
	};
});
const river = createWorld(riverInput);
const reversedRiver = createWorld(riverInput);
try {
	const frames = [];
	for (const line of confluence.slice(3)) {
		const expected = line.split(" ").map(Number);
		const frame = river.step(branches);
		const reversed = reversedRiver.step([...branches].reverse());
		assert.deepEqual(frame.state, reversed.state);
		const { parcels: p } = frame.state.entities as {
			parcels: Record<string, string[]>;
		};
		assert.deepEqual(
			[4, 8, 12, 13].map((id) => Number(p[id][5])),
			expected,
		);
		assert.equal(
			Object.values(p).reduce((sum, r) => sum + BigInt(r[5]), 0n),
			150n,
		);
		frames.push(frame);
	}
	verifyWorldReplay(riverInput, river.recording(), frames);
	for (const changes of [
		[...branches, branches[0]],
		[branches[0], { catchment: { ...branches[1].catchment, outletMm: "99" } }],
	]) {
		river.reset();
		const before = river.readState();
		assert.throws(() => river.step(changes), /Fault/);
		assert.deepEqual(river.readState(), before);
	}
} finally {
	river.dispose();
	reversedRiver.dispose();
}

const channelCases = readFileSync("benchmarks/fixtures/manning-v1.txt", "utf8")
	.trim()
	.split("\n");
assert.equal(channelCases.length, 10);
for (const line of channelCases) {
	const [mass, drop, n, hz, expected] = line.split(" ").map(Number);
	const words = new BigInt64Array(21);
	words.set([1n, 1n, 1n, 4n, 1n, 1000n, BigInt(mass)], 5);
	const reach = createParcelLedger(words);
	try {
		const flow = () =>
			reach.manning(
				new BigInt64Array([1n, BigInt(drop), 0n]),
				new Float64Array([100, 4, n]),
				hz,
			);
		if (expected < 0) assert.throws(flow);
		else assert.equal(flow(), BigInt(expected));
	} finally {
		reach.free();
	}
}

const channelInput: Simulation = {
	...input,
	clock: { hz: 1, dispatch: "fixed" },
	parcelLedger: [
		...Array(5).fill("0"),
		...[3, 7, 8, 9, 10].flatMap((id) =>
			[
				id,
				7,
				1,
				4,
				1,
				1000,
				id === 9 ? 800000000000 : 0,
				...Array(9).fill(0),
			].map(String),
		),
	],
};
const channelWorld = createWorld(channelInput);
try {
	const { flowMg, ...base } = catchment;
	const channel = { lengthM: 100, widthM: 4, manningN: 0.05 };
	const routing = { ...base, reachMm: "1000", channel };
	assert.throws(
		() => channelWorld.step([{ catchment: { ...routing, flowMg } }]),
		/catchment.flow/,
	);
	const frames = [];
	let previous = 0n;
	for (let i = 0; i < 4; i++) {
		const frame = channelWorld.step([{ catchment: routing }]);
		const { parcels: p } = frame.state.entities as {
			parcels: Record<string, string[]>;
		};
		const outlet = BigInt(p[10][5]);
		assert.equal(BigInt(p[9][5]) + outlet, 800000000000n);
		if (i === 0) assert.equal(outlet, 16000000000n);
		else assert(outlet > previous && outlet - previous < 16000000000n);
		previous = outlet;
		frames.push(frame);
	}
	verifyWorldReplay(channelInput, channelWorld.recording(), frames);
	channelWorld.reset();
	const before = channelWorld.readState();
	assert.throws(
		() =>
			channelWorld.step([
				{ catchment: { ...routing, channel: { ...channel, manningN: 0.001 } } },
			]),
		{ cause: "Manning Courant number exceeds one" },
	);
	assert.equal(channelWorld.readState(), before);
	const shallowLedger = [...channelInput.parcelLedger!];
	shallowLedger[5 + 3 * 16 + 6] = "1000000";
	const shallow = createWorld({
		...channelInput,
		clock: { hz: 10, dispatch: "fixed" },
		parcelLedger: shallowLedger,
	});
	try {
		const previous = shallow.readState();
		assert.throws(() => shallow.step([{ catchment: routing }]), {
			cause: "Manning export rounds to zero mg",
		});
		assert.equal(shallow.readState(), previous);
	} finally {
		shallow.dispose();
	}
} finally {
	channelWorld.dispose();
}

function arrivalAtFortyCubicMetres(dropMm: string) {
	const world = createWorld(channelInput);
	try {
		const { flowMg: _, ...base } = catchment;
		const route = {
			...base,
			reachMm: dropMm,
			channel: { lengthM: 100, widthM: 4, manningN: 0.05 },
		};
		for (let t = 1; t <= 10; t++) {
			const frame = world.step([{ catchment: route }]);
			const { parcels } = frame.state.entities as {
				parcels: Record<string, string[]>;
			};
			if (BigInt(parcels[10][5]) >= 40000000000n) return t;
		}
		throw Error("Unreached volume threshold");
	} finally {
		world.dispose();
	}
}
assert.equal(arrivalAtFortyCubicMetres("1000"), 3);
assert.equal(arrivalAtFortyCubicMetres("250"), 6);

{
	const words = new BigInt64Array(21);
	words.set([11n, 7n, 1n, 4n, 12n, 1000n, 1000000n, 321n], 5);
	const cell = createParcelLedger(words);
	try {
		const ids = new BigInt64Array([11n, 7n, 1n, 12n]);
		assert.equal(cell.detach(ids, 1).length, 0);
		cell.commit(new BigInt64Array([0n, 1n, ...cell.detach(ids, 0.5)]));
		assert.throws(() => cell.detach(ids, 0.5));
		const rows = readFileSync("benchmarks/fixtures/slide-v1.txt", "utf8")
			.trim()
			.split("\n");
		assert.equal(rows.length, 3);
		for (const [i, line] of rows.entries()) {
			const [mu, dx, dy, energy, px, py] = line.split(" ").map(BigInt);
			const step = cell.slide(
				new BigInt64Array([11n, 12n, 2n]),
				new Float64Array([3, 4, Number(mu) / 100, 10]),
				1,
			);
			assert.deepEqual([...step.slice(0, 2)], [dx, dy]);
			cell.commit(
				new BigInt64Array([BigInt(i + 1), BigInt(i + 2), ...step.slice(2)]),
			);
			assert.deepEqual(
				[...cell.read(11n).slice(6, 11)],
				[1000000n, energy, px, py, 0n],
			);
		}
	} finally {
		cell.free();
	}
}
{
	const words = new BigInt64Array(21);
	words.set([11n, 7n, 1n, 4n, 12n, 1000n, 2000000000n], 5);
	const cell = createParcelLedger(words);
	try {
		const before = cell.read(11n);
		assert.throws(
			() => cell.loweredBed(11n + (1n << 64n), 2000n, 1, 2000, 1),
			RangeError,
		);
		assert.throws(
			() => cell.loweredBed(11n, 2000n + (1n << 64n), 1, 2000, 1),
			RangeError,
		);
		const rows = readFileSync("benchmarks/fixtures/bed-removal-v1.txt", "utf8")
			.trim()
			.split("\n");
		assert.equal(rows.length, 6);
		for (const line of rows) {
			const [bed, area, density, depth, expected] = line.split(" ");
			const lower = () =>
				cell.loweredBed(
					11n,
					BigInt(bed),
					Number(area),
					Number(density),
					Number(depth),
				);
			if (expected === "reject")
				assert.throws(lower, /Unresolved terrain removal/);
			else assert.equal(lower(), BigInt(expected));
		}
		assert.deepEqual(cell.read(11n), before);
	} finally {
		cell.free();
	}
}
const aquiferCases = readFileSync(
	"benchmarks/fixtures/groundwater-v1.txt",
	"utf8",
)
	.trim()
	.split("\n");
assert.equal(aquiferCases.length, 7);
for (const line of aquiferCases) {
	const row = line.split(" ").map(Number);
	const words = new BigInt64Array(21);
	words.set([8n, 7n, 1n, 4n, 1n, 1000n, BigInt(row[0])], 5);
	const cell = createParcelLedger(words);
	try {
		const before = cell.read(8n);
		const pressure = () =>
			cell.porePressure(
				new BigInt64Array([8n, BigInt(row[1])]),
				new Float64Array(row.slice(2, 7)),
			);
		if (row[7] < 0) assert.throws(pressure, /Unresolved groundwater pressure/);
		else assert(Math.abs(pressure() - row[7]) <= 1e-9);
		assert.deepEqual(cell.read(8n), before);
	} finally {
		cell.free();
	}
}

const slopeCases = readFileSync("benchmarks/fixtures/slope-v1.txt", "utf8")
	.trim()
	.split("\n");
assert.equal(slopeCases.length, 6);
for (const line of slopeCases) {
	const values = Float64Array.from(line.split(" ").map(Number));
	const solve = () => slopeBalance(values.slice(0, 10));
	if (values.length === 10) assert.throws(solve, /Unresolved slope/);
	else {
		const result = solve();
		assert.equal(result.length, 4);
		for (const [i, v] of result.entries())
			assert(Math.abs(v - values[10 + i]) <= (i === 3 ? 1e-12 : 1e-9));
	}
}

const hillside = createWorld(input);
try {
	const slope = {
		id: "h",
		model: "infinite-slope@1" as const,
		evidence: "synthetic",
		riseM: 3,
		runM: 4,
		verticalDepthM: 1,
		bulkDensityKgM3: 2000,
		frictionDeg: 45,
		cohesionPa: 0,
		rootCohesionPa: 0,
		surchargePa: 0,
		porePressurePa: 0,
	};
	const frames = [
		slope,
		{ ...slope, porePressurePa: 8000 },
		{ ...slope, porePressurePa: 8000, rootCohesionPa: 6000 },
	].map((s) => hillside.step([{ slope: s }]));
	assert.deepEqual(
		frames.map((f) => (f.events[0].event as { factor: number }).factor > 1),
		[true, false, true],
	);
	verifyWorldReplay(input, hillside.recording(), frames);
	const last = hillside.readState();
	assert.throws(
		() => hillside.step([{ slope: { ...slope, porePressurePa: 20000 } }]),
		/Fault/,
	);
	assert.equal(hillside.readState(), last);
} finally {
	hillside.dispose();
}

const rechargeInput: Simulation = {
	...channelInput,
	parcelLedger: [...channelInput.parcelLedger!],
};
rechargeInput.parcelLedger![11] = "150000000";
const rechargeWorld = createWorld(rechargeInput);
try {
	const groundwater = {
		parcel: "8",
		owner: "7",
		areaM2: 1,
		specificYield: 0.2,
		zeroDepthM: 1,
	};
	const slope = {
		id: "bank",
		model: "infinite-slope@1" as const,
		evidence: "synthetic",
		riseM: 3,
		runM: 4,
		verticalDepthM: 1,
		bulkDensityKgM3: 2000,
		frictionDeg: 45,
		cohesionPa: 0,
		rootCohesionPa: 0,
		surchargePa: 0,
		groundwater,
	};
	const recharge = {
		...catchment,
		capacityMg: "150000000",
		fieldMg: "0",
		intakeMg: "150000000",
		percolationMg: "150000000",
		aquiferCapacityMg: "200000000",
	};
	assert.throws(
		() => rechargeWorld.step([{ slope: { ...slope, porePressurePa: 0 } }]),
		/groundwater/,
	);
	const frames = [
		rechargeWorld.step([{ catchment: recharge }, { slope }]),
		rechargeWorld.step([{ slope }]),
		rechargeWorld.step([{ slope: { ...slope, rootCohesionPa: 6000 } }]),
	];
	const balances = frames.map(
		(f) =>
			f.events.find(
				(e) => (e.event as { kind: string }).kind === "slopeBalance",
			)!.event as { porePressurePa: number; factor: number },
	);
	assert.equal(balances[0].porePressurePa, 0);
	assert(Math.abs(balances[1].porePressurePa - 7357.5) < 1e-9);
	assert.deepEqual(
		balances.map((b) => b.factor > 1),
		[true, false, true],
	);
	verifyWorldReplay(rechargeInput, rechargeWorld.recording(), frames);
	const bankInput = {
		...rechargeInput,
		parcelLedger: [
			...rechargeInput.parcelLedger!,
			..."11 7 1 4 12 1000 2000000000 321 40 -50 60 0 0 0 0 0".split(" "),
		],
	};
	const blockInput = {
		...bankInput,
		parcelLedger: [...bankInput.parcelLedger!],
	};
	blockInput.parcelLedger.splice(-8, 3, "0", "0", "0");
	const block = createWorld(blockInput);
	try {
		const slopeEdit = {
			...slope,
			detach: { parcel: "11", owner: "7", revision: "1", bodyOwner: "12" },
		};
		const slide = {
			parcel: "11",
			owner: "12",
			revision: "2",
			riseM: 3,
			runM: 4,
			friction: 0.25,
			evidence: "synthetic",
		};
		const site = { parcel: "11", reach: "9", elevationMm: "2000", areaM2: 1 };
		const def = { ...blockInput, terrain: [site] };
		const supported: Simulation = {
			...def,
			entities: [{ ...sphere, positionM: [0, 2.06, 0] }],
			terrain: [{ ...site, contactSpheres: ["shot"] }],
		};
		invalidAt("terrain.contact", () =>
			resolveWorld({ ...supported, entities: [sphere] }),
		);
		invalidAt("terrain.contact", () =>
			createWorld({
				...supported,
				entities: [
					{
						...sphere,
						positionM: [0, 5e12, 0],
						shape: { kind: "sphere", radiusM: 0.0001 },
					},
				],
				terrain: [
					{
						...site,
						contactSpheres: ["shot"],
						elevationMm: "4503599627370495",
					},
				],
			}),
		);
		const probe = createWorld(supported);
		try {
			const bound = probe.handle(sphere.id);
			const before = probe.readState();
			invalidAt("terrain.contact", () => probe.step([{ remove: bound }]));
			invalidAt("terrain.contact", () =>
				probe.step([{ replace: bound, with: sphere }]),
			);
			assert.equal(probe.readState(), before);
			assert.equal(probe.recording().commands.length, 0);
			const frames = [
				probe.step([{ catchment: recharge }]),
				probe.step([{ slope: slopeEdit }]),
				probe.step([]),
				probe.step([]),
			];
			assert.deepEqual(
				frames.map((f) =>
					(
						f.state.entities as {
							bodies: { positionM: number[]; velocityMps: number[] }[];
						}
					).bodies.map((b) => [b.positionM[1], b.velocityMps[1]]),
				),
				[[[2.06, 0]], [[2.06, 0]], [[1.06, 0]], [[1.06, 0]]],
			);
			verifyWorldReplay(supported, probe.recording(), frames);
		} finally {
			probe.dispose();
		}
		assert.throws(
			() =>
				createWorld({
					...supported,
					terrain: [{ ...site, contactSpheres: ["missing"] }],
				}),
			/terrain.contact/,
		);
		// Lowering by 1 m crosses -2^40 m, where 0.1 mm no longer resolves.
		for (const [elevationMm, radiusM] of [
			["-4503599627370495", 0.06],
			["-1099511627775500", 0.0001],
		] as const) {
			const edge = createWorld({
				...supported,
				entities: [
					sphere,
					{ ...sphere, id: "grain", shape: { kind: "sphere", radiusM } },
				],
				terrain: [{ ...site, contactSpheres: ["grain", "shot"], elevationMm }],
			});
			try {
				edge.step([
					{ catchment: { ...recharge, outletMm: "-4503599627370496" } },
				]);
				const previous = edge.readState();
				assert.throws(
					() => edge.step([{ slope: slopeEdit }]),
					(e: Error) =>
						e.cause instanceof TypeError &&
						e.cause.message.endsWith("terrain.range"),
				);
				assert.equal(edge.readState(), previous);
			} finally {
				edge.dispose();
			}
		}
		const { flowMg: _, ...base } = recharge;
		const route = {
			...base,
			reachMm: "2000",
			channel: { lengthM: 100, widthM: 4, manningN: 0.05 },
		};
		for (const rootCohesionPa of [0, 6000]) {
			const app = createWorld(def);
			try {
				const frames = [
					app.step([{ catchment: { ...recharge, flowMg: "0" } }]),
					app.step([{ slope: { ...slopeEdit, rootCohesionPa } }]),
					app.step([{ catchment: route }]),
				];
				const state = frames[2].state.entities as {
					bedMm: Record<string, string>;
					parcels: Record<string, string[]>;
				};
				assert.equal(state.bedMm["9"], rootCohesionPa ? "2000" : "1000");
				assert.equal(
					state.parcels["10"][5],
					rootCohesionPa ? "22627416998" : "16000000000",
				);
				verifyWorldReplay(def, app.recording(), frames);
			} finally {
				app.dispose();
			}
		}
		// Both endpoints start 2 m apart. Only the following tick sees the new grade.
		for (const downstream of [false, true]) {
			const mapped = {
				...blockInput,
				terrain: [
					{
						...site,
						reach: downstream ? "10" : "9",
						elevationMm: downstream ? "0" : "2000",
					},
				],
			};
			const change = { slope: slopeEdit };
			const flow = {
				catchment: {
					...route,
					reachMm: downstream ? "2000" : "9000",
					outletMm: downstream ? "-9000" : "0",
				},
			};
			for (const batch of [
				[flow, change],
				[change, flow],
			]) {
				const app = createWorld(mapped);
				try {
					const charge = {
						catchment: { ...recharge, reachMm: "2000", flowMg: "0" },
					};
					const frames = [
						app.step([charge]),
						app.step(batch),
						app.step([flow]),
					];
					const outlet = frames.map((frame) => {
						const { parcels } = frame.state.entities as {
							parcels: Record<string, string[]>;
						};
						const mass = BigInt(parcels["10"][5]);
						assert.equal(BigInt(parcels["9"][5]) + mass, 800000000000n);
						return mass;
					});
					assert.deepEqual(outlet, [
						0n,
						22627416998n,
						downstream ? 49298242670n : 38025825379n,
					]);
					verifyWorldReplay(mapped, app.recording(), frames);
				} finally {
					app.dispose();
				}
			}
		}
		const bad = createWorld({ ...def, terrain: [{ ...site, areaM2: 2 }] });
		try {
			bad.step([{ catchment: recharge }]);
			const before = bad.readState();
			assert.throws(() => bad.step([{ slope: slopeEdit }]), {
				cause: "Unresolved terrain removal",
			});
			assert.equal(bad.readState(), before);
		} finally {
			bad.dispose();
		}
		const motion = [
			block.step([{ catchment: recharge }]),
			block.step([{ slope: slopeEdit }]),
			block.step([{ slide }]),
			block.step([{ slide: { ...slide, friction: 1.75 } }]),
		];
		const displacement = motion.slice(2).map((f) => {
			const e = f.events[0].event as { dxUm: string; dyUm: string };
			return [e.dxUm, e.dyUm];
		});
		assert.deepEqual(displacement, [
			["1569600", "-1177200"],
			["784800", "-588600"],
		]);
		verifyWorldReplay(blockInput, block.recording(), motion);
	} finally {
		block.dispose();
	}
	const bank = createWorld(bankInput);
	try {
		const detach = { parcel: "11", owner: "7", revision: "1", bodyOwner: "12" };
		const candidate = { ...slope, detach };
		const dry = bank.step([{ slope: candidate }, { catchment: recharge }]);
		const reinforced = bank.step([
			{ slope: { ...candidate, rootCohesionPa: 6000 } },
		]);
		const failure = bank.step([{ slope: candidate }]);
		const record = (frame: typeof dry) =>
			(frame.state.entities as { parcels: Record<string, string[]> }).parcels[
				"11"
			];
		assert.equal(record(dry)[2], "4");
		assert.deepEqual(record(dry), record(reinforced));
		assert.deepEqual(record(failure).slice(0, 4), ["12", "2", "0", "1"]);
		assert.deepEqual(record(failure).slice(4), record(dry).slice(4));
		assert.equal(
			failure.events.filter(
				(e) => (e.event as { kind: string }).kind === "detachment",
			).length,
			1,
		);
		verifyWorldReplay(bankInput, bank.recording(), [dry, reinforced, failure]);
		assert.throws(() => bank.step([{ slope: candidate }]), /Fault/);
		assert.equal(bank.readState(), failure);
		bank.reset();
		const wet = bank.step([{ catchment: recharge }]);
		assert.throws(
			() => bank.step([{ slope: candidate }, { slope: candidate }]),
			/Fault/,
		);
		assert.equal(bank.readState(), wet);
	} finally {
		bank.dispose();
	}
	const last = rechargeWorld.readState();
	assert.throws(
		() =>
			rechargeWorld.step([
				{ slope: { ...slope, groundwater: { ...groundwater, owner: "9" } } },
			]),
		/Fault/,
	);
	assert.equal(rechargeWorld.readState(), last);
} finally {
	rechargeWorld.dispose();
}

for (const hz of [1, 2]) {
	const forcing = {
		...day,
		startUnixS: 0,
		endUnixS: 43200,
		areaM2: 1,
		directNormalWm2: 200,
		diffuseHorizontalWm2: 0,
		albedo: 0,
		outgoingWm2: 100,
	};
	const definition: Simulation = {
		...irradiated,
		clock: { hz, dispatch: "fixed" },
		entities: [
			{ ...sample, thermal: { temperatureK: 300, heatCapacityJPerK: 409600 } },
		],
		solar: [
			forcing,
			{
				...forcing,
				startUnixS: 43200,
				endUnixS: 86400,
				towardSunENU: [0, 0, -1],
				directNormalWm2: 0,
			},
		],
	};
	const live = createWorld(definition);
	const temperature = (frame: Frame) =>
		(frame.state.entities as { bodies: { temperatureK: number }[] }).bodies[0]
			.temperatureK;
	const transitions: string[] = [];
	const stop = observe(
		live,
		{ id: "warm", scope: "a", revision: 1, test: (f) => temperature(f) >= 305 },
		(e) => transitions.push(e.kind + e.tick),
	);
	try {
		for (let i = 1; i <= 86400 * hz; i++) {
			const t = i / hz;
			assert.equal(
				temperature(live.step()),
				300 + Math.min(t, 86400 - t) / 4096,
			);
		}
		const record = live.recording();
		stop();
		assert.deepEqual(transitions, [
			"enter" + 20480 * hz,
			"exit" + (65920 * hz + 1),
		]);
		live.reset();
		const end = replayWorld(definition, record, (frame) => {
			const t = frame.tick / hz;
			assert.equal(temperature(frame), 300 + Math.min(t, 86400 - t) / 4096);
			assert.deepEqual(frame, live.step());
		});
		assert.equal(temperature(end), 300);
		assert.equal(transitions.length, 2);
	} finally {
		live.dispose();
	}
}

const profileRegion = process.argv.includes("--regional-scale");
const inventory = profileRegion ? [1, 16, 128, 4096, 16384] : [1, 16, 128];
for (const trees of inventory) {
	for (const rocks of inventory) {
		let stepMs = 0;
		let queryMs = 0;
		const definition: Simulation = {
			...regionalInput,
			entities: Array.from(
				{ length: rocks },
				(_, i): Entity => ({
					...sphere,
					id: "rock" + i,
					positionM: [i, 1.96, 0],
				}),
			),
			parcelLedger: [
				...canopyWorld.parcelLedger!,
				...connected.parcelLedger.slice(5),
			],
			stands: [
				{
					anchor: "6",
					trees: Array.from({ length: trees }, (_, i) => [
						String(100 + i),
						"1",
						"1",
					]).flat(),
				},
			],
		};
		const visible = createWorld(definition);
		const hidden = createWorld(definition);
		try {
			const frames: Frame[] = [];
			for (let tick = 1; tick <= 6; tick++) {
				const commands = [
					{ exchanges: seamBatch(visible) },
					{ canopy: { ...canopy, rainMg: "50", refine: true } },
				];
				const frame = visible.step(commands);
				const start = performance.now();
				const overlaps = visible.sphereOverlaps(rocks);
				const afterQuery = performance.now();
				const reference = hidden.step(commands);
				stepMs += performance.now() - afterQuery;
				queryMs += afterQuery - start;
				assert.deepEqual(overlaps, []);
				const state = frame.state.entities as {
					parcels: Record<string, string[]>;
					bodies: { positionM: number[] }[];
				};
				assert.equal(state.parcels[1][5], String(300 - 50 * tick));
				assert.equal(state.parcels[9][5], String(48000000000 - 10 * tick));
				assert.equal(state.parcels[10][5], String(100000000 + 10 * tick));
				assert.equal(state.bodies.length, rocks);
				const count = [0, Math.ceil(rocks / 2), rocks][(tick - 1) % 3];
				assert.equal(
					state.bodies.filter((b) => b.positionM[0] < count).length,
					count,
				);
				assert.deepEqual(frame, reference);
				for (const b of state.bodies)
					assert(
						Math.abs(b.positionM[1] - (1.96 - 4.905 * (tick / 30) ** 2)) <
							1e-12,
					);
				const shares = frame.events
					.map((e) => e.event as { kind: string; rows: string[] })
					.find((e) => e.kind === "canopyShares");
				assert.equal(shares?.rows.length, 5 * trees);
				frames.push(frame);
			}
			const raw = Buffer.from(JSON.stringify(visible.recording()));
			const packed = gzipSync(raw, { level: 6 });
			const restored = gunzipSync(packed, { maxOutputLength: raw.length });
			assert(restored.equals(raw));
			verifyWorldReplay(definition, JSON.parse(restored.toString()), frames);
			if (profileRegion)
				console.log(
					JSON.stringify({
						protocol: "regional-recording-v1",
						trees,
						rocks,
						ticks: frames.length,
						bytes: raw.length,
						gzipBytes: packed.length,
						stepMs,
						queryMs,
						processPeakRssKiB: process.resourceUsage().maxRSS,
					}),
				);
		} finally {
			visible.dispose();
			hidden.dispose();
		}
	}
}

for (const [index, spacingM] of [1, 0.5, 0.25, 0.125].entries()) {
	const width = 8 / spacingM + 1;
	const heightsM = Array.from({ length: width }, (_, i) =>
		i * spacingM >= 4 ? 3 : 0,
	);
	const solar = Array.from({ length: 33 }, (_, i) => {
		const norm = Math.hypot(128, 80 + i);
		return {
			...day,
			startUnixS: i,
			endUnixS: i + 1,
			areaM2: 1,
			albedo: 0,
			outgoingWm2: 0,
			diffuseHorizontalWm2: 0,
			width,
			spacingM,
			heightsM,
			towardSunENU: [128 / norm, 0, (80 + i) / norm] as [
				number,
				number,
				number,
			],
		};
	});
	const definition: Simulation = {
		...irradiated,
		clock: { hz: 1, dispatch: "fixed" },
		solar,
	};
	const app = createWorld(definition);
	try {
		const frames: Frame[] = [];
		const firstLight = [31, 24, 21, 19][index];
		let errors = 0;
		for (let tick = 1; tick <= 33; tick++) {
			const frame = app.step();
			const { directJ } = frame.events[0].event as { directJ: number };
			const slope = (79 + tick) / 128;
			const expected = tick < firstLight ? 0 : 500 * Math.sin(Math.atan(slope));
			assert(Math.abs(directJ - expected) < 1e-10);
			if (directJ > 0 !== tick >= 18) errors++;
			frames.push(frame);
		}
		assert.equal(errors, firstLight - 18);
		verifyWorldReplay(definition, app.recording(), frames);
	} finally {
		app.dispose();
	}
}

const strictClosure = process.argv.includes("--require-solar-closure");
const timing = strictClosure || process.argv.includes("--solar-timing");
const results = [];
const limits = { minimumSamples: 40, absoluteBiasWm2: 20, maeWm2: 35 };
const baselineBias = new Map<string, number>([
	["dra173", 22.711],
	["dra180", 21.593],
	["gwn173", 20.353],
]);
for (const [site, source, ordinal, start, stride] of [
	["tbl", 23, 173, 840, 10],
	["dra", 24, 173, 960, 5],
	["dra", 24, 180, 960, 5],
	["gwn", 25, 180, 960, 5],
	["dra", 24, 356, 960, 5],
	["gwn", 25, 173, 960, 5],
	["gwn", 25, 356, 960, 5],
] as const) {
	const readings = readFileSync(
		`benchmarks/fixtures/surfrad-${site}23${ordinal}.txt`,
		"utf8",
	)
		.trim()
		.split("\n");
	const [latitudeDeg, longitudeDeg] = readings.shift()!.split(" ").map(Number);
	assert.equal(readings.length, 49);
	const residuals: number[] = [];
	const minutes: number[] = [];
	const excluded: number[] = [];
	const prefix = `benchmarks/fixtures/${site}23${ordinal}`;
	const zenith = readFileSync(`${prefix}-zenith.txt`, "utf8")
		.trim()
		.split("\n")
		.map(Number);
	const net = readFileSync(`${prefix}-net.txt`, "utf8").trim().split("\n");
	assert.equal(net.length, readings.length);
	const stationResiduals: number[] = [];
	const timingRows: number[][] = [];
	assert.equal(zenith.length, readings.length);
	const differences: number[] = [];
	const stationGaps: number[] = [];
	const pairedResiduals: number[] = [];
	let maxDelta = 0;
	const dir = process.env.SURFRAD_DIR;
	const raw = dir ? readFileSync(`${dir}/${site}23${ordinal}.dat`, "utf8") : "";
	const extra: number[] = [];
	const dense = readings.map((line) => line.split(" ").map(Number));
	if (dir) {
		const lines = raw.trim().split("\n");
		assert.equal(lines.length, 1442);
		assert.deepEqual(lines[1].trim().split(/\s+/).slice(0, 2).map(Number), [
			latitudeDeg,
			longitudeDeg,
		]);
		for (let offset = 0; offset <= 48 * stride; offset++) {
			const fields = lines[2 + start + offset].trim().split(/\s+/).map(Number);
			assert.equal(fields[0], 2023);
			assert.equal(fields[1], ordinal);
			const sample = [4, 5, 8, 9, 12, 13, 14, 15].map((i) => fields[i]);
			assert.equal(sample[0] * 60 + sample[1], start + offset);
			if (offset % stride === 0)
				assert.deepEqual(sample, dense[offset / stride]);
			else dense.push(sample);
		}
	}
	for (const [index, row] of dense.entries()) {
		assert.equal(row.length, 8);
		assert(row.every(Number.isFinite));
		const [
			hour,
			minute,
			global,
			qg,
			directNormalWm2,
			qd,
			diffuseHorizontalWm2,
			qf,
		] = row;
		const original = index < readings.length;
		if (original) assert.equal(hour * 60 + minute, start + stride * index);
		if (
			qg ||
			qd ||
			qf ||
			Math.min(global, directNormalWm2, diffuseHorizontalWm2) < 0
		) {
			if (original) excluded.push(hour * 60 + minute);
			continue;
		}
		const endUnixS = Date.UTC(2023, 0, ordinal, hour, minute) / 1000;
		const solar = {
			...noon,
			source: source * 1000 + ordinal,
			latitudeDeg,
			longitudeDeg,
			startUnixS: endUnixS - 60,
			endUnixS,
			directNormalWm2,
			diffuseHorizontalWm2,
			areaM2: 1,
			albedo: 0,
			outgoingWm2: 0,
		};
		const meanFlux = (offset: number) => {
			const app = createWorld({
				...irradiated,
				clock: { hz: 1, dispatch: "fixed" },
				solar: {
					...solar,
					startUnixS: solar.startUnixS + offset,
					endUnixS: endUnixS + offset,
				},
			});
			try {
				let totalJ = 0;
				const seconds = solar.endUnixS - solar.startUnixS;
				for (let tick = 0; tick < seconds; tick++) {
					const { events } = app.step();
					assert.equal(events.length, 1);
					const { directJ, diffuseJ, incidentJ, storedDeltaJ } = events[0]
						.event as Record<string, number>;
					assert(Math.abs(directJ + diffuseJ - incidentJ) < 1e-9);
					assert(Math.abs(storedDeltaJ - incidentJ) < 1e-9);
					totalJ += incidentJ;
				}
				return totalJ / (seconds * solar.areaM2);
			} finally {
				app.dispose();
			}
		};
		const flux = meanFlux(0);
		if (!original) {
			extra.push(flux - global);
			continue;
		}
		if (timing) timingRows.push([meanFlux(-60), meanFlux(60), flux, global]);
		residuals.push(flux - global);
		minutes.push(hour * 60 + minute);
		const fields = net[index].trim().split(/\s+/).map(Number);
		assert(fields.length === 6 && fields.every(Number.isFinite));
		const [h, m, up, qu, shortwave, qs] = fields;
		assert.equal(h, hour);
		assert.equal(m, minute);
		if (qu === 0 && qs === 0) {
			const reconstructed = shortwave + up;
			differences.push(flux - reconstructed);
			stationGaps.push(reconstructed - global);
			pairedResiduals.push(flux - global);
		}
		const angle = zenith[index];
		assert(angle >= 0 && angle <= 90);
		const projected =
			directNormalWm2 * Math.cos((angle * Math.PI) / 180) +
			diffuseHorizontalWm2;
		stationResiduals.push(projected - global);
		maxDelta = Math.max(maxDelta, Math.abs(flux - projected));
	}
	assert.equal(residuals.length + excluded.length, 49);
	const mean = (values: number[]) =>
		values.reduce((a, b) => a + b, 0) / values.length;
	assert(differences.length >= 40);
	if (dir) {
		const all = residuals.concat(extra);
		assert(extra.length > 0);
		console.log(
			JSON.stringify({
				protocol: "surfrad-minute-v1",
				id: site + ordinal,
				samples: all.length,
				biasWm2: mean(all),
				maeWm2: mean(all.map(Math.abs)),
				extraSamples: extra.length,
				extraBiasWm2: mean(extra),
				originalBiasWm2: mean(residuals),
				sha256: createHash("sha256").update(raw).digest("hex"),
			}),
		);
	}
	const pairedBias = mean(pairedResiduals);
	const projectionBias = mean(differences);
	const stationGap = mean(stationGaps);
	assert(Math.abs(pairedBias - projectionBias - stationGap) < 1e-9);
	const netMaxDeltaWm2 = Math.max(...differences.map(Math.abs));
	const bias = mean(residuals);
	// Sensitivity only. Acceptance always uses the complete quality mask.
	const omittedBias = residuals.map((value) =>
		Math.abs((bias * residuals.length - value) / (residuals.length - 1)),
	);
	const mae = mean(residuals.map(Math.abs));
	const id = site + ordinal;
	if (timing) {
		assert.equal(timingRows.length, residuals.length);
		assert.ok(timingRows.length > 0);
		console.log(
			JSON.stringify({
				protocol: "solar-timing-v2",
				id,
				samples: timingRows.length,
				minutesUTC: minutes,
				minusFluxWm2: timingRows.map((row) => row[0]),
				plusFluxWm2: timingRows.map((row) => row[1]),
				fluxWm2: timingRows.map((row) => row[2]),
				excludedMinutesUTC: excluded,
				offsetSeconds: [-60, 0, 60],
				biasWm2: [
					mean(timingRows.map((row) => row[0] - row[3])),
					bias,
					mean(timingRows.map((row) => row[1] - row[3])),
				],
			}),
		);
	}
	const status =
		residuals.length < limits.minimumSamples
			? "insufficient"
			: Math.abs(bias) > limits.absoluteBiasWm2 || mae > limits.maeWm2
				? "failed"
				: "passed";
	results.push({
		id,
		site,
		ordinal,
		latitudeDeg,
		longitudeDeg,
		startMinuteUTC: start,
		strideMinutes: stride,
		samples: residuals.length,
		excludedMinutesUTC: excluded,
		biasWm2: bias,
		maeWm2: mae,
		status,
		netMaxDeltaWm2,
		pairedSamples: differences.length,
		pairedBiasWm2: pairedBias,
		projectionBiasWm2: projectionBias,
		stationGapWm2: stationGap,
		minAbsBiasOmittingOneWm2: Math.min(...omittedBias),
		biasFlipMinutesUTC: minutes.filter(
			(_, i) =>
				omittedBias[i] > limits.absoluteBiasWm2 !==
				Math.abs(bias) > limits.absoluteBiasWm2,
		),
		stationZenithBiasWm2: mean(stationResiduals),
		zenithMaxDeltaWm2: maxDelta,
	});
	assert(netMaxDeltaWm2 <= 1);
	assert(maxDelta < 1);
}
const misses = results.filter((r) => r.status !== "passed").map((r) => r.id);
assert.equal(new Set(results.map((r) => r.id)).size, 7);
console.log(
	JSON.stringify({
		protocol: "surfrad-closure-v1",
		year: 2023,
		model: "usno@1",
		limits,
		results,
		accepted: misses.length === 0,
	}),
);
if (misses.length) console.warn("SURFRAD acceptance FAILED", misses);
if (strictClosure) assert.deepEqual(misses, []);
for (const r of results) {
	assert(r.samples >= limits.minimumSamples && r.maeWm2 <= limits.maeWm2);
	assert(
		Math.abs(r.biasWm2) <= (baselineBias.get(r.id) ?? limits.absoluteBiasWm2),
	);
}

const relaxed = thermalPair(1000, 0, 1, 1e20, 100, 1);
assert(relaxed[0] >= relaxed[1]);
assert(relaxed.every((value) => Math.abs(value - 1e-17) < 1e-30));
