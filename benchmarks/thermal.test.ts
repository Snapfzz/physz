import assert from "node:assert/strict";
import test from "node:test";
import { pairStep } from "./thermal.ts";

for (const [name, c2, nextG, expected] of [
	["constant", 100, 10, 318.393972],
	["disconnect at tick 120", 100, 0, 300 + 50 * Math.exp((-0.2 * 119) / 60)],
	["unequal capacity", 200, 10, (850 + 200 * Math.exp(-0.75)) / 3],
] as const) {
	test(name, () => {
		const t = new Float64Array([350, 250]);
		let step = pairStep(100, c2, 10, 1 / 60);
		const initial = 35000 + 250 * c2;
		for (let tick = 1; tick <= 300; tick++) {
			if (tick === 120) step = pairStep(100, c2, nextG, 1 / 60);
			step(t);
			assert.ok(t[0] >= t[1]);
			assert.ok(Math.abs(100 * t[0] + c2 * t[1] - initial) <= initial * 1e-5);
		}
		assert.ok(Math.abs(t[0] - expected) <= 0.01);
	});
}
test("reject invalid config", () => {
	for (const g of [-1, NaN, Infinity])
		assert.throws(() => pairStep(100, 100, g, 1 / 60), RangeError);
	assert.throws(() => pairStep(0, 100, 1, 1 / 60), RangeError);
});
