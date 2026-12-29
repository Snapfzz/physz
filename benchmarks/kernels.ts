// "kernel inputs = outputs" fixtures through WASM. Rust and C replay the same rows.
// An empty right side means the row is rejected.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as sdk from "../dist/sdk/bindings.js";

const kernels: Record<
	string,
	(...row: number[]) => Iterable<number> | undefined
> = {
	basin: sdk.basinStep,
	melt: sdk.meltStep,
	patch: sdk.patchStep,
	hillside: sdk.hillsideStep,
	landscape: sdk.landscapeStep,
	forcing: sdk.forcingStep,
	flame: sdk.flameRow,
	steam: sdk.steamRow,
	hearth: sdk.hearthRow,
	blaze: sdk.blazeRow,
	jet: sdk.jetRow,
	rinse: sdk.rinseRow,
	patter: sdk.patterRow,
	gloss: sdk.glossRow,
	haze: sdk.hazeRow,
	incandescence: sdk.incandescenceRow,
	pour: sdk.pourRow,
	drench: sdk.drenchRow,
	wrinkles: sdk.wrinklesRow,
	breeze: sdk.breezeModes,
	wind_waves: sdk.windWavesStep,
	rainfall: sdk.rainDepth,
	resolve: sdk.resolveWeather,
	quantiles: sdk.rankQuantiles,
	within: (value, low, high) => {
		const inside = sdk.withinRange(value, low, high);
		return inside === undefined ? undefined : [Number(inside)];
	},
	overtopping: (...row) => sdk.judgeOvertopping(new Float64Array(row)),
	sound: (model, yes, no) => sdk.judgeSound(model, yes, no),
};
let count = 0;
for (const name of [
	"storage-world",
	"weather",
	"assess",
	"environment",
	"laws",
])
	for (const line of readFileSync(`benchmarks/fixtures/${name}-v1.txt`, "utf8")
		.trim()
		.split("\n")) {
		const [[kernel, ...input], expected] = line
			.split("=")
			.map((side) => side.trim().split(/\s+/).filter(Boolean));
		let output: number[] = [];
		try {
			const solve =
				name === "laws"
					? (...row: number[]) => sdk.physicalLaw(kernel, ...row)
					: kernels[kernel];
			output = [...(solve(...input.map(Number)) ?? [])];
		} catch (error) {
			assert(error instanceof RangeError, line);
		}
		assert.equal(output.length, expected.length, line);
		output.forEach((value, i) => {
			const want = Number(expected[i]);
			const limit = 1e-12 * Math.max(1, Math.abs(want));
			assert(Object.is(value, want) || Math.abs(value - want) <= limit, line);
		});
		count++;
	}
// Same row as the Rust and C checks: 1 mm of film and half-filled pores.
const row = [0.5, 0.002, 0.4, 0.1, 0.00025, 0.0001, 0.2, 0, 0];
[0.0005, 0.25, 0.001, 0.5, 0.101, 0, 0, 0.2].forEach((want, i) => {
	assert(Math.abs(sdk.wetnessRow(row)[i] - want) < 1e-15);
});
assert.throws(() => sdk.wetnessRow(row.slice(0, 8)), RangeError);
// Same drop as the C check.
const drop = sdk.splashRow(2, 9.81, 0.4, 0.08, 9, 5);
const seen = readFileSync("benchmarks/fixtures/splash-v1.txt", "utf8");
assert.deepEqual([...drop], seen.trim().split(/\s+/).map(Number));
assert.throws(() => sdk.splashRow(0.5, 9.81, 0.4, 0.08, 9, 5));
// Same stone as the C check.
const stone = sdk.plungeRow(0.12, 2650, 2.4, 1.2, 9.81, 3, 4, 16, 6);
const fell = readFileSync("benchmarks/fixtures/plunge-v1.txt", "utf8");
assert.deepEqual([...stone], fell.trim().split(/\s+/).map(Number));
assert.throws(() => sdk.plungeRow(0.12, 900, 2.4, 1.2, 9.81, 3, 4, 16, 6));
assert.equal(count, 562);
console.log("WASM kernels matched", count, "rows");
