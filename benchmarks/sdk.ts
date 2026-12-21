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
world.reset();
assert.equal(world.readState().tick, 0);
world.dispose();
world.dispose();
assert.throws(() => world.step());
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

const broken = sdk.create(
	json.replaceAll('"heatCapacityJPerK": 100', '"heatCapacityJPerK": 0.000001'),
	4,
);
const commits: number[] = [];
broken.onEvent((event) => commits.push(event.tick));
broken.enqueue({ tick: 1, link: "ab", kind: "contact", value: true });
broken.enqueue({
	tick: 2,
	link: "ab",
	kind: "conductance",
	value: Number.MAX_VALUE,
});
assert.throws(() => broken.advance(2 / 60));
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
// Integrate the two liquid bands before applying the 500 W boiling surplus.
for (const [profile, low, high] of [
	["water@1", 4184, 4184],
	["water@2", 4200.747, 4210.174],
] as const) {
	const boil = (low * Math.log(1.2) + (high - low) * Math.log(1.1)) / 5;
	const dry = 2_256_000 / 500;
	const sample = (t: number) =>
		heat.sample({ kg: 1, c: 80 }, 1000, 0, t, profile);
	const before = sample(boil - 1);
	assert(before.c < 100 && before.kg === 1);
	for (const elapsed of [0, 1, dry / 2, dry, dry + 1]) {
		const state = sample(boil + elapsed);
		assert(Math.abs(state.c - 100) < 1e-10);
		assert(
			state.kg >= 0 &&
				Math.abs(state.kg - Math.max(0, 1 - elapsed / dry)) < 1e-12,
		);
	}
}
// Infer each 10 K band's capacity from a one-second step within the band.
// The equilibrium is power / 5 at zero ambient and the sample weighs 1 kg.
const saturation = readFileSync(
	"benchmarks/fixtures/water-nist5078-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")
	.map((line) => line.split(" ").map(Number));
assert.equal(saturation.length, 5);
for (const profile of ["water@1", "water@2"] as const) {
	const boiled = heat.sample({ kg: 1, c: 100 }, 800, 20, 564, profile);
	assert.equal(boiled.c, 100);
	assert(Math.abs(225.6 / (1 - boiled.kg) / saturation[4][2] - 1) <= 0.0005);
	for (const watts of [0, 1000]) {
		const equilibrium = watts / 5;
		const failures: number[] = [];
		const errors = [];
		for (let i = 1; i < saturation.length; i++) {
			const [end, h] = saturation[i];
			const [start, previous] = saturation[i - 1];
			assert.equal(end - start, 20);
			let joules = 0;
			for (const c of [start + 5, start + 15]) {
				const next = heat.sample({ kg: 1, c }, watts, 0, 1, profile);
				assert.equal(next.kg, 1);
				assert(Math.abs(next.c - c) < 5);
				const capacity =
					5 / Math.log((c - equilibrium) / (next.c - equilibrium));
				assert(Number.isFinite(capacity) && capacity > 0);
				joules += 10 * capacity;
			}
			const error = joules / (1000 * (h - previous)) - 1;
			errors.push(error);
			if (Math.abs(error) > 0.005) failures.push(end);
		}
		console.log(
			JSON.stringify({
				protocol: "sdk-water-v1",
				profile,
				watts,
				errors,
				failures,
			}),
		);
		assert.deepEqual(failures, profile === "water@1" ? [100] : []);
	}
}
// Measure full intervals through the SDK, including crossings between bands.
const isobar = readFileSync("benchmarks/fixtures/water-1atm-v2.txt", "utf8")
	.trim()
	.split("\n")
	.map((line) => line.split(/\s+/).map(Number));
assert.equal(isobar.length, 10);
for (const rows of [isobar, saturation]) {
	for (const watts of [0, 1000]) {
		const path = watts ? rows : [...rows].reverse();
		const errors = [];
		for (let i = 1; i < path.length; i++) {
			const [c, h] = path[i - 1];
			const [target, endH] = path[i];
			const at = (t: number) =>
				heat.sample({ kg: 1, c }, watts, 0, t, "water@2");
			// Approach from the liquid side, including the first arrival at 100 °C.
			let low = 0;
			let high = 2400;
			for (let j = 0; j < 48; j++) {
				const mid = (low + high) / 2;
				const value = at(mid).c;
				if (watts ? value < target : value > target) low = mid;
				else high = mid;
			}
			assert(Math.abs(at(low).c - target) < 1e-9);
			const integrate = (n: number) => {
				let sum = 0;
				for (let k = 0; k <= n; k++) {
					const sample = at((low * k) / n);
					assert.equal(sample.kg, 1);
					const weight = k === 0 || k === n ? 0.5 : 1;
					sum += weight * heat.waterNetWatts(sample, watts, 0);
				}
				return (sum * low) / n;
			};
			const energy = integrate(512);
			assert(Math.abs(integrate(256) / energy - 1) < 0.00001);
			const error = energy / (1000 * (endH - h)) - 1;
			assert(Math.abs(error) <= 0.005);
			errors.push(error);
		}
		console.log("water@2 intervals", watts, rows === isobar, errors);
	}
}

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
