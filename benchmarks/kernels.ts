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
for (const name of ["storage-world", "weather", "assess"])
	for (const line of readFileSync(`benchmarks/fixtures/${name}-v1.txt`, "utf8")
		.trim()
		.split("\n")) {
		const [[kernel, ...input], expected] = line
			.split("=")
			.map((side) => side.trim().split(/\s+/).filter(Boolean));
		let output: number[] = [];
		try {
			output = [...(kernels[kernel](...input.map(Number)) ?? [])];
		} catch (error) {
			assert(error instanceof RangeError, line);
		}
		assert.equal(output.length, expected.length, line);
		output.forEach((value, i) => {
			const want = Number(expected[i]);
			assert(Object.is(value, want) || Math.abs(value - want) < 1e-12, line);
		});
		count++;
	}
assert.equal(count, 304);
console.log("WASM kernels matched", count, "rows");
