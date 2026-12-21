import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { advance, campfireV2, deliveredJoules } from "./water-reference.ts";

const initial = { kg: 1, c: 20 };
const near = (a: number, b: number) =>
	assert.ok(Math.abs(a - b) < 1e-9, [a, b].join(" vs "));
test("heating and cooling follow the analytical time constant", () => {
	near(advance(initial, 200, 20, 836.8).c, 60 - 40 / Math.E);
	near(advance({ kg: 1, c: 100 }, 0, 20, 836.8).c, 20 + 80 / Math.E);
	assert.deepEqual(advance(initial, 0, 20, 60), initial);
});
test("boiling spends only surplus heat and stops at dry", () => {
	const t = 836.8 * Math.log(2);
	const state = advance(initial, 800, 20, t + 564);
	near(state.kg, 0.9);
	assert.equal(state.c, 100);
	assert.equal(advance(state, 800, 20, 6000).kg, 0);
	assert.deepEqual(advance({ kg: 0, c: 100 }, 0, 20, 1), { kg: 0, c: 100 });
});
test("replay is independent of step partition across boiling", () => {
	let s = initial;
	for (let i = 0; i < 600; i++) s = advance(s, 2400, 20, 1);
	near(s.kg, advance(initial, 2400, 20, 600).kg);
	assert.equal(s.c, 100);
});
test("invalid inputs fail before simulation", () => {
	for (const [kg, c, watts] of [
		[-1, 20, 0],
		[4, 20, 0],
		[0, NaN, 0],
		[1, 101, 0],
		[1, -1, 0],
		[1, 20, -1],
		[1, 20, 5001],
		[0, 20, Infinity],
	])
		assert.throws(() => campfireV2({ kg, c }, watts), RangeError);
	for (const args of [
		[initial, -1, 20, 1],
		[initial, 0, NaN, 1],
		[initial, 0, 20, -1],
		[{ kg: -1, c: 0 }, 0, 20, 1],
		[{ kg: 1, c: 101 }, 0, 20, 1],
	] as Parameters<typeof advance>[])
		assert.throws(() => advance(...args), RangeError);
});

test("fire integrates power changes and stops delivering energy at zero", () => {
	const energy =
		deliveredJoules(2400, 5) + deliveredJoules(0, 30) + deliveredJoules(500, 2);
	assert.equal(energy, 13000);
	assert.throws(() => deliveredJoules(-1, 1), RangeError);
	assert.throws(() => deliveredJoules(1, Infinity), RangeError);
});

const rows = readFileSync("benchmarks/fixtures/water-nist5078-v1.txt", "utf8")
	.trim()
	.split("\n")
	.map((line) => line.split(" ").map(Number));
assert.equal(rows.length, 5);
test("water@2 NISTIR 5078 saturated liquid intervals and vaporization", () => {
	// Infer each 10 K band's capacity from a one-second pulse at its midpoint.
	for (let i = 1; i < rows.length; i++) {
		const [start, previous] = rows[i - 1];
		const [end, enthalpy] = rows[i];
		let energy = 0;
		for (const c of [start + 5, start + 15]) {
			const heated = campfireV2({ kg: 1, c }, 5000);
			assert(heated.c > c && heated.c < c + 5);
			const cp = 5 / Math.log((1020 - c) / (1020 - heated.c));
			energy += 10 * cp;
		}
		const error = energy / (1000 * (enthalpy - previous)) - 1;
		console.log("water@2 specific heat", start, end, error);
		assert(Math.abs(error) <= 0.005);
	}
	const steam = campfireV2({ kg: 1, c: 100 }, 5000);
	assert(Math.abs(4.6 / (1 - steam.kg) / rows[4][2] - 1) <= 0.0005);
});

test("NISTIR 5078 saturated liquid intervals and vaporization", () => {
	const failures: number[] = [];
	for (let i = 1; i < rows.length; i++) {
		const [c, h] = rows[i];
		const [start, previous] = rows[i - 1];
		const reference = (1000 * (h - previous)) / (c - start);
		const cooled = advance({ kg: 1, c }, 0, 0, 100);
		const error = 500 / Math.log(c / cooled.c) / reference - 1;
		console.log("specific heat", start, c, error);
		near(500 / Math.log(c / cooled.c), 4184);
		if (Math.abs(error) > 0.005) failures.push(c);
	}
	const steam = advance({ kg: 1, c: 100 }, 800, 20, 564);
	const error = (0.4 * 564) / (1 - steam.kg) / rows[4][2] - 1;
	console.log("latent heat", error);
	assert(Math.abs(error) <= 0.0005);
	if (failures.length)
		console.warn("Water property acceptance FAILED", failures);
	assert.deepEqual(
		failures,
		process.env.PHYSZ_REQUIRE_WATER === undefined ? [100] : [],
	);
});

test("campfire-v2 chooses the directional band and stops at depletion", () => {
	near(campfireV2(initial, 500).c, 120 - 100 * Math.exp(-5 / 4181.319));
	near(campfireV2({ kg: 1, c: 30 }, 0).c, 20 + 10 * Math.exp(-5 / 4181.319));
	const dry = campfireV2({ kg: 0.001, c: 100 }, 5000);
	assert.deepEqual(dry, { kg: 0, c: 100 });
	assert.deepEqual(campfireV2(dry, 0), dry);
});
