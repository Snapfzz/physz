import { expect, test } from "bun:test";
import { verifyWaterSamples } from "./water-release.ts";

test("rescore water traces and reject missing, duplicate or inconsistent evidence", () => {
	const samples = ["water@1", "water@2"].flatMap((profile) =>
		[0, 1000].map((watts) => ({
			protocol: "sdk-water-v1",
			profile,
			watts,
			capacitiesJPerKgK: [4181, 4182.5, 4191.5, 4208],
			errors: [0, 0, 0, 0],
			failures: [] as number[],
		})),
	);
	const check = () =>
		verifyWaterSamples(samples.map((row) => JSON.stringify(row)).join("\n"));
	expect(check().size).toBe(0);
	samples[0].capacitiesJPerKgK[3] = 4184;
	expect(check).toThrow(/residual/);
	samples[0].errors[3] = 4184 / 4208 - 1;
	expect(check).toThrow();
	samples[0].failures.push(100);
	expect([...check()]).toEqual(["water@1"]);
	samples.pop();
	expect(check).toThrow(/Incomplete/);
	samples.push(samples[1]);
	expect(check).toThrow(/Unexpected/);
});
