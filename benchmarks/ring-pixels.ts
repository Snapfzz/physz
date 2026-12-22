// Independent read of the observed panels in Craeye et al., page 325.
// Restrict to 85–155 mm to exclude axes and panel labels.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bmp = readFileSync(process.argv[2]);
assert.equal(bmp.toString("ascii", 0, 2), "BM");
assert.equal(bmp.readInt32LE(18), 1250);
assert.equal(bmp.readInt32LE(22), -1617);
assert.equal(bmp.readUInt16LE(28), 32);
const start = bmp.readUInt32LE(10);
assert.equal(bmp.length, start + 1250 * 1617 * 4);

for (const [panel, left, top, bottom, reference] of [
	["3a", 706, 146, 201, 101.02],
	["3c", 706, 386, 433, 127.46],
	["4a", 708, 628, 700, 110.17],
	["4c", 708, 861, 926, 138.98],
] as const) {
	for (const threshold of [16, 32, 64]) {
		let peak = -1;
		let trough = 0;
		for (let dx = 74; dx <= 280; dx++) {
			let sum = 0;
			let weight = 0;
			for (let y = top; y <= bottom; y++) {
				const ink = 255 - bmp[start + 4 * (y * 1250 + left + dx)];
				if (ink < threshold) continue;
				sum += ink * y;
				weight += ink;
			}
			assert(weight > 0, `Missing ${panel} column ${dx}`);
			if (sum / weight > peak) {
				peak = sum / weight;
				trough = 60 + (140 * dx) / 413;
			}
		}
		// One raster column plus rounding of the reference, not measurement uncertainty.
		assert(Math.abs(trough - reference) <= 140 / 413 + 0.005, panel);
		console.log(panel, threshold, trough.toFixed(2));
	}
}
