import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initSync } from "../dist/sdk/bridge.js";
import { initialize, initializeThermal } from "../dist/sdk/runtime.js";
import { pairStep } from "./thermal.ts";

const json = readFileSync("benchmarks/fixtures/world.json", "utf8");
const controller = new AbortController();
const loading = initialize(controller.signal);
controller.abort();
await assert.rejects(loading);
await assert.rejects(initialize(undefined, new Uint8Array()));
await assert.rejects(initializeThermal(controller.signal));
await assert.rejects(initializeThermal(undefined, new Uint8Array()));
const heat = await initializeThermal();
const sdk = await initialize();
for (const runtime of [heat, sdk]) {
	for (const blank of ["\u0085", "\ufeff", " \u0085\ufeff\t"]) {
		assert.throws(
			() => runtime.create(json.replace('"ab"', JSON.stringify(blank))),
			/InvalidValue at modules\[0\]\.links\[0\]\.id/,
		);
	}
	const id = "\u0085ab\ufeff";
	const padded = runtime.create(json.replace('"ab"', JSON.stringify(id)));
	try {
		padded.enqueue({ tick: 1, link: id, kind: "contact", value: false });
		padded.step();
		assert.deepEqual([...padded.readState().temperaturesK], [350, 250]);
		assert.equal(padded.recording().commands[0].link, id);
	} finally {
		padded.dispose();
	}
}
const zero = heat.create(
	json.replace('"temperatureK": 250', '"temperatureK": 0'),
);
try {
	zero.step();
	assert.equal(zero.entropyProductionJPerK(), undefined);
} finally {
	zero.dispose();
}
const pair = [heat.create(json), sdk.create(json)];
try {
	for (const w of pair)
		w.enqueue({ tick: 120, link: "ab", kind: "contact", value: false });
	for (let tick = 1; tick <= 300; tick++) {
		for (const w of pair) w.step();
		assert.deepEqual(pair[0].readState(), pair[1].readState());
	}
} finally {
	for (const w of pair) w.dispose();
}
const world = sdk.create(json);
const initial = world.readState();
initial.temperaturesK.fill(0);
const memory = initSync({
	module: readFileSync("dist/sdk/bridge_bg.wasm"),
}).memory;
memory.grow(2);
assert.deepEqual([...world.readState().temperaturesK], [350, 250]);
const events: unknown[] = [];
world.onEvent((event) => {
	events.push(event);
	assert.throws(() => world.step());
	assert.throws(() =>
		world.enqueue({
			tick: event.tick,
			link: "ab",
			kind: "contact",
			value: true,
		}),
	);
	if (event.tick === 120)
		world.enqueue({ tick: 180, link: "ab", kind: "contact", value: true });
});
world.enqueue({ tick: 120, link: "ab", kind: "contact", value: false });
const expected = [350, 250];
for (let i = 1; i <= 300; i++) {
	world.step();
	pairStep(100, 100, i >= 120 && i < 180 ? 0 : 10, 1 / 60)(expected);
	const snapshot = world.readState();
	assert.equal(snapshot.tick, i);
	for (const k of [0, 1])
		assert.ok(Math.abs(snapshot.temperaturesK[k] - expected[k]) < 1e-8);
}
const record = JSON.parse(JSON.stringify(world.recording()));
const replay = sdk.create(JSON.stringify(record.preset), record.limit);
for (const command of record.commands) replay.enqueue(command);
const received: unknown[] = [];
replay.onEvent((e) => received.push(e));
for (let i = 0; i < record.tick; i++) replay.step();
assert.deepEqual(received, events);
assert.deepEqual(replay.readState(), world.readState());
const entropy = world.entropyProductionJPerK();
const [hot, cold] = world.readState().temperaturesK;
assert.ok(entropy !== undefined && entropy > 0);
assert.ok(
	Math.abs(entropy - 100 * Math.log((hot * cold) / (350 * 250))) < 1e-12,
);
assert.equal(replay.entropyProductionJPerK(), entropy);
world.reset();
assert.equal(world.readState().tick, 0);
assert.equal(world.entropyProductionJPerK(), 0);
world.dispose();
world.dispose();
assert.throws(() => world.step());
assert.throws(() => world.entropyProductionJPerK());
replay.dispose();
console.log("SDK lifecycle, memory growth and replay passed");

import { Matrix4, Quaternion, Vector3 } from "three";
import { localPose } from "../packages/playground/pose.ts";

for (const axis of ["Y", "Z"] as const) {
	const up = axis === "Y" ? new Vector3(0, 1, 0) : new Vector3(0, 0, 1);
	const q = new Quaternion().setFromAxisAngle(up, Math.PI / 2);
	const parent = new Matrix4().makeRotationZ(0.7).setPosition(3, 4, 5);
	const pivot = new Vector3(1, 0, 0);
	const from = { position: new Vector3(), orientation: q };
	const to = { position: up.clone().multiplyScalar(4), orientation: q };
	const result = parent
		.clone()
		.multiply(localPose(from, to, 0.5, parent, pivot, axis));
	assert.ok(
		pivot
			.clone()
			.applyMatrix4(result)
			.distanceTo(new Vector3(0, 2, 0)) < 1e-10,
	);
	assert.ok(
		new Vector3(2, 0, 0)
			.applyMatrix4(result)
			.distanceTo(new Vector3(0, 2, -1)) < 1e-10,
	);
	assert.equal(to.position.length(), 4);
}

// A host may expose live controls through getters. Read them once at enqueue.
for (const runtime of [heat, sdk]) {
	const source = runtime.create(json);
	const restored = runtime.create(json);
	try {
		let contactReads = 0,
			conductanceReads = 0;
		source.enqueue({
			tick: 1,
			link: "ab",
			kind: "contact",
			get value() {
				return ++contactReads !== 1;
			},
		});
		source.enqueue({
			tick: 2,
			link: "ab",
			kind: "conductance",
			get value() {
				return 5 * ++conductanceReads;
			},
		});
		source.enqueue({ tick: 2, link: "ab", kind: "contact", value: true });
		assert.throws(() =>
			source.enqueue({
				tick: 3,
				link: "missing",
				kind: "contact",
				value: false,
			}),
		);
		const saved = JSON.parse(JSON.stringify(source.recording()));
		assert.equal(saved.commands.length, 3);
		for (const command of saved.commands) restored.enqueue(command);
		for (let tick = 1; tick <= 2; tick++) {
			source.step();
			restored.step();
			assert.deepEqual(restored.readState(), source.readState());
		}
		assert.deepEqual([contactReads, conductanceReads], [1, 1]);
		assert.deepEqual(restored.recording(), source.recording());
	} finally {
		source.dispose();
		restored.dispose();
	}
}
const listenerFailure = new Error("observer failed");
for (const runtime of [heat, sdk]) {
	const fixed = runtime.create(json);
	try {
		fixed.onEvent(() => {
			throw listenerFailure;
		});
		fixed.enqueue({ tick: 1, link: "ab", kind: "contact", value: false });
		assert.throws(
			() => fixed.step(),
			(e: unknown) => e === listenerFailure,
		);
		fixed.step();
		assert.equal(fixed.readState().tick, 2);
	} finally {
		fixed.dispose();
	}
	const observed = runtime.create(json, 4);
	const control = runtime.create(json, 4);
	try {
		const seen: number[] = [];
		const unsubscribe = observed.onEvent(() => {
			throw listenerFailure;
		});
		observed.onEvent((event) => seen.push(event.tick));
		for (const w of [observed, control]) {
			for (const tick of [1, 2, 3])
				w.enqueue({ tick, link: "ab", kind: "contact", value: tick === 2 });
		}
		control.advance(2 / 60);
		assert.throws(
			() => observed.advance(2 / 60),
			(error: unknown) =>
				error instanceof AggregateError &&
				error.errors.length === 2 &&
				error.errors.every((e) => e === listenerFailure),
		);
		assert.deepEqual(seen, [1, 2]);
		assert.deepEqual(observed.readState(), control.readState());
		assert.deepEqual(observed.recording(), control.recording());
		unsubscribe();
		observed.advance(1 / 60);
		control.advance(1 / 60);
		assert.deepEqual(seen, [1, 2, 3]);
		assert.deepEqual(observed.readState(), control.readState());
	} finally {
		observed.dispose();
		control.dispose();
	}
}
const broken = sdk.create(
	json.replaceAll('"heatCapacityJPerK": 100', '"heatCapacityJPerK": 0.000001'),
	4,
);
const commits: number[] = [];
broken.onEvent(() => {
	throw listenerFailure;
});
broken.onEvent((event) => commits.push(event.tick));
broken.enqueue({ tick: 1, link: "ab", kind: "contact", value: true });
broken.enqueue({
	tick: 2,
	link: "ab",
	kind: "conductance",
	value: Number.MAX_VALUE,
});
assert.throws(
	() => broken.advance(2 / 60),
	(error: unknown) =>
		error instanceof AggregateError &&
		error.errors.length === 2 &&
		String(error.errors[0]).includes("SolverFailure at tick 2") &&
		error.errors[1] === listenerFailure,
);
assert.deepEqual(commits, [1]);
assert.equal(broken.readState().tick, 1);
broken.dispose();

import { advance } from "./water-reference.ts";

let water = { kg: 1, c: 20, joules: 0 },
	reference: { kg: number; c: number } = water;
for (let tick = 0; tick < 900; tick++) {
	const watts = tick < 210 ? 2400 : tick < 270 ? 0 : 5000;
	water = sdk.sample(water, watts, 20, 1);
	reference = advance(reference, watts, 20, 1);
	assert.ok(Math.abs(water.c - reference.c) < 1e-9);
	assert.ok(Math.abs(water.kg - reference.kg) < 1e-9);
	assert.equal(water.joules, watts);
}

for (const axis of ["Y", "Z"] as const) {
	const pivot = new Vector3(1, 2, 3);
	const parent = new Matrix4().makeRotationY(0.9).setPosition(-3, 5, 2);
	const pose = {
		position: new Vector3(4, 5, 6),
		orientation: new Quaternion(),
	};
	const basis = new Matrix4().makeRotationX(axis === "Z" ? -Math.PI / 2 : 0);
	const local = localPose(pose, pose, 1, parent, pivot, axis);
	const roundTrip = pivot
		.clone()
		.applyMatrix4(basis)
		.applyMatrix4(local)
		.applyMatrix4(parent)
		.applyMatrix4(basis.invert());
	assert.ok(roundTrip.distanceTo(pose.position) < 1e-10);
}

const loads = {
	gravity: [0, -9.81, 0],
	gravityOwner: "solver",
	densityKgM3: 1000,
	displacedM3: 0.002,
	impulseNs: [0, 0, 1],
} as const;
const receivedLoads: number[][] = [];
const body = {
	massKg: 2,
	apply: (force: Float64Array, impulse: Float64Array) =>
		receivedLoads.push([...force, ...impulse].map((x) => x || 0)),
};
for (const bad of [
	{ gravityOwner: "both" },
	{ gravity: [0, 0] },
	{ impulseNs: [1, 2, NaN] },
	{ displacedM3: -1 },
	{ densityKgM3: "1000" },
]) {
	assert.throws(() =>
		sdk.submitLoads(body, { ...loads, ...bad } as typeof loads),
	);
}
sdk.submitLoads(body, loads);
assert.deepEqual(receivedLoads, [[0, 19.62, 0, 0, 0, 1]]);

for (const angleDegrees of [10, 25, 42, 45, 60, 80])
	for (const power of [0, 0.25, 0.6, 0.92]) {
		let end: number | undefined;
		for (const fps of [30, 60, 120]) {
			const shot = sdk.launchSphere({
				angleDegrees,
				massKg: 2,
				radiusM: 0.25,
				heightM: 1.6,
				gravity: 9.81,
				restitution: 0.38,
				friction: 0.46,
				rolling: 0.4,
				impulseNs: 12 + 36 * power,
			});
			let pt = shot.advance(0);
			let bounced = false,
				rolled = false;
			for (let i = 0; i < 20 * fps && !pt.resting; i++) {
				pt = shot.advance(1 / fps);
				assert.ok(pt.y >= 0.25);
				if (pt.impacts && pt.vy > 0) bounced = true;
				if (pt.impacts && pt.vy === 0 && pt.vx > 0 && pt.spin > 0)
					rolled = true;
			}
			assert.ok(pt.resting && bounced && rolled);
			assert.ok(
				pt.firstContact !== null &&
					Math.abs(pt.firstContact - pt.theory) < 1e-8 &&
					pt.x > pt.firstContact,
			);
			assert.equal(pt.x, end ?? pt.x);
			end = pt.x;
			assert.deepEqual(shot.advance(1), pt);
			shot.dispose();
		}
	}

function sandTest(loose: boolean) {
	const s = sdk.launchOnSand(42, 98, loose);
	let state = s.advance(0);
	assert.equal(s.imprint(0, 0), 0);
	for (let i = 0; i < 15 && !state.resting; i++) state = s.advance(1);
	assert.ok(state.resting && state.firstContact !== null);
	assert.equal(s.imprint(state.firstContact, 0), -state.depth);
	s.dispose();
	return state;
}
const looseSand = sandTest(true),
	packedSand = sandTest(false);
assert.equal(looseSand.firstContact, packedSand.firstContact);
assert.ok(looseSand.depth > packedSand.depth && looseSand.x < packedSand.x);
const bag = sdk.suspendedBag(35);
assert.throws(() => bag.strike(50, 2, 0));
bag.strike(36, 1.2, 0.04);
const hit = bag.advance(0.05);
assert.ok(hit.dent > 0 && hit.angle > 0 && hit.twist > 0);
assert.ok(
	bag.displacement(-0.18, -1.2, 0.04) > bag.displacement(-0.18, -1, 0.04),
);
assert.ok(hit.peak > hit.dent);
bag.strike(1, 1.2, 0.04);
assert.equal(bag.advance(0).peak, hit.dent);
assert.equal(bag.advance(1 / 240).peak, hit.dent);
for (let i = 0; i < 20; i++) bag.advance(1);
assert.ok(
	Math.abs(bag.advance(0).angle) < 0.01 && bag.advance(0).dent < 0.0001,
);

bag.dispose();
bag.dispose();
assert.throws(() => bag.advance(0));

const singleSource = readFileSync(
	"benchmarks/fixtures/single-body.json",
	"utf8",
);
for (const initializer of [heat, sdk]) {
	const input = JSON.parse(singleSource);
	for (const hz of [1, 3600, 3601, 0xffffffff]) {
		for (const upAxis of ["Y", "Z"]) {
			const source = JSON.stringify({ ...input, hz, upAxis });
			const fixed = initializer.create(source);
			try {
				assert.throws(() => fixed.advance(0));
				assert.equal(fixed.readState().tick, 0);
				fixed.step();
				assert.equal(fixed.readState().tick, 1);
				assert.deepEqual([...fixed.readState().temperaturesK], [293.15]);
			} finally {
				fixed.dispose();
			}
		}
	}
	for (const hz of [0, 1.5, 0x100000000]) {
		assert.throws(
			() => initializer.create(JSON.stringify({ ...input, hz })),
			/at hz/,
		);
	}
	for (const key of ["type", "bodies", "links"]) {
		const invalid = JSON.parse(singleSource);
		delete invalid.modules[0][key];
		assert.throws(
			() => initializer.create(JSON.stringify(invalid)),
			(e: Error) => e.message.endsWith("at modules[0]." + key),
		);
	}
	for (const limit of [-1, 0.5, 3601, Number.NaN]) {
		assert.throws(() => initializer.create(singleSource, limit), RangeError);
	}
	const elapsed = initializer.create(singleSource, 2);
	try {
		assert.throws(() => elapsed.step());
		assert.throws(() => elapsed.advance(-1));
		assert.throws(() => elapsed.advance(2 ** 53 / 60));
		assert.equal(elapsed.advance(0.5 / 60), 0);
		assert.equal(elapsed.readState().tick, 0);
		elapsed.pause(true);
		assert.equal(elapsed.advance(1), 0);
		elapsed.pause(false);
		assert.equal(elapsed.advance(3 / 60), 1 / 60);
		assert.equal(elapsed.readState().tick, 2);
		assert.equal(elapsed.advance(0.5 / 60), 0);
		assert.equal(elapsed.readState().tick, 3);
	} finally {
		elapsed.dispose();
	}
}
const single = sdk.create(singleSource);
try {
	for (let tick = 0; tick < 300; tick++) single.step();
	assert.equal(single.readState().tick, 300);
	assert.deepEqual([...single.readState().temperaturesK], [293.15]);
} finally {
	single.dispose();
}
for (const key of ["schemaVersion", "hz", "upAxis", "modules"]) {
	const invalid = JSON.parse(singleSource);
	delete invalid[key];
	assert.throws(() => sdk.create(JSON.stringify(invalid)));
}
for (const key of ["id", "temperatureK", "heatCapacityJPerK"]) {
	const invalid = JSON.parse(singleSource);
	delete invalid.modules[0].bodies[0][key];
	assert.throws(() => sdk.create(JSON.stringify(invalid)));
}

for (const [c, watts, seconds] of [
	[0, 2400, 200],
	[100, 0, 2400],
	[10, 100, 600],
]) {
	const initial = { kg: 1, c };
	const expected = heat.sample(initial, watts, 0, seconds, "water@2");
	let state = initial;
	for (let i = 0; i < seconds; i++)
		state = heat.sample(state, watts, 0, 1, "water@2");
	assert(
		Math.abs(state.c - expected.c) < 1e-9 &&
			Math.abs(state.kg - expected.kg) < 1e-12,
	);
	const legacy = heat.sample(initial, watts, 0, seconds);
	assert(state.kg !== legacy.kg || state.c !== legacy.c);
}
await import("./sdk-water.ts");
const powers = readFileSync("benchmarks/fixtures/water-power-v1.txt", "utf8")
	.trim()
	.split("\n");
assert.equal(powers.length, 12);
for (const row of powers) {
	const [kg, c, watts, air, expected] = row.split(" ").map(Number);
	const read = () => heat.waterNetWatts({ kg, c }, watts, air);
	if (expected === -9999) assert.throws(read, RangeError);
	else assert.equal(read(), expected);
}

const shots = readFileSync("benchmarks/fixtures/shot-v1.txt", "utf8")
	.trim()
	.split("\n");
assert.equal(shots.length, 6);
for (const row of shots) {
	const [restitution, friction, ticks, ...expected] = row
		.split(" ")
		.map(Number);
	const shot = sdk.launchSphere({
		gravity: 8,
		restitution,
		friction,
		rolling: 0.125,
		massKg: 2,
		radiusM: 0.5,
		heightM: 1,
		angleDegrees: 0,
		impulseNs: 14,
	});
	try {
		const depth = shot.sandDepth(200);
		assert.equal(depth, 0.04);
		assert.equal(shot.sandDepth(100), 0.049);
		assert.equal(shot.sandOffset(depth, 3.5, 0), 0);
		let remaining = ticks;
		while (remaining > 120) {
			shot.advance(1);
			remaining -= 120;
		}
		const p = shot.advance(remaining / 120);
		if (p.firstContact !== null) {
			assert.throws(() => shot.sandDepth(200));
			assert(Math.abs(shot.sandOffset(depth, 3.5, 0) + depth) < 1e-9);
			const rim = shot.sandOffset(depth, 3.8, 0.3);
			assert(Math.abs(rim - 0.024 * Math.exp(-6.5)) < 1e-9);
		}
		const pose = [
			p.x,
			p.y - 0.5,
			p.rotationZ,
			p.vx,
			p.vy,
			p.spin,
			p.firstContact ?? -1,
			p.impacts,
			p.theory,
			p.speed,
			Number(p.resting),
		];
		assert.equal(pose.length, expected.length);
		for (const [i, value] of pose.entries())
			assert(Math.abs(value - expected[i]) < 1e-9, row);
	} finally {
		shot.dispose();
	}
}
