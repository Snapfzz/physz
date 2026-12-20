import assert from "node:assert/strict";
import test from "node:test";
import { advance, deliveredJoules } from "../packages/playground/model.ts";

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
