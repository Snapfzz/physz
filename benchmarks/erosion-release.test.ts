import { expect, test } from "bun:test";
import { verifyErosionRelease } from "./erosion-release.ts";

test("Valley requires all six runs and shrinking absolute differences for every metric", () => {
	const rows = [60, 120].flatMap((rate) =>
		[0.5, 0.25, 0.125].map((pitchM) => ({
			protocol: "valley-refinement-v1",
			rate,
			pitchM,
			outletM3: pitchM,
			exportedKg: 1 - pitchM,
			peakM: pitchM,
		})),
	);
	verifyErosionRelease([...rows].reverse());
	expect(() => verifyErosionRelease(rows.slice(1))).toThrow();
	expect(() => verifyErosionRelease([...rows.slice(1), rows[1]])).toThrow();
	for (const metric of ["outletM3", "exportedKg", "peakM"] as const) {
		for (const value of [NaN, 0, Infinity, 0.5]) {
			const copy = structuredClone(rows);
			copy[5][metric] = value;
			expect(() => verifyErosionRelease(copy)).toThrow();
		}
	}
});
