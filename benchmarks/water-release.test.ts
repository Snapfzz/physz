import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { verifyWaterIntervals, verifyWaterSamples } from "./water-release.ts";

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
	const boiling = ["water@1", "water@2"].map((profile) => ({
		protocol: "sdk-boiling-v1",
		profile,
		remainingKg: 0.9,
		temperatureC: 100,
	}));
	const check = () =>
		verifyWaterSamples(
			[...boiling, ...samples].map((row) => JSON.stringify(row)).join("\n"),
		);
	expect(check().size).toBe(0);
	const last = boiling.pop()!;
	expect(check).toThrow(/Incomplete boiling/);
	boiling.push(last, last);
	expect(check).toThrow(/Unexpected boiling/);
	boiling.pop();
	last.remainingKg = 1;
	expect(check).toThrow(/mass/);
	last.remainingKg = 0.91;
	expect([...check()]).toEqual(["water@2"]);
	last.remainingKg = 0.9;
	last.temperatureC = 99;
	expect([...check()]).toEqual(["water@2"]);
	last.temperatureC = 100;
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

test("replay all directed energy intervals and reject corrupted evidence", () => {
	const records = readFileSync(
		"benchmarks/results/sdk-interval-v1-d5e466a.jsonl",
		"utf8",
	)
		.trim()
		.split("\n");
	const [first, ...rest] = records;
	const check = (replacement: string) =>
		verifyWaterIntervals([replacement, ...rest].join("\n"));
	const sample = JSON.parse(first);
	check(first);
	expect(() => check("")).toThrow(/Incomplete/);
	expect(() => check(rest[0])).toThrow(/Unexpected/);
	expect(() =>
		check(JSON.stringify({ ...sample, energy512J: -sample.energy512J })),
	).toThrow(/Energy mismatch/);
	expect(() =>
		check(JSON.stringify({ ...sample, energy256J: sample.energy512J * 1.001 })),
	).toThrow(/Refinement/);
});

test("recover the SDK verdict from the clean de2e959 release archive", () => {
	const archive = readFileSync(
		"benchmarks/results/gates-de2e959.jsonl",
		"utf8",
	);
	const failed = verifyWaterSamples(archive);
	verifyWaterIntervals(archive);
	expect([...failed]).toEqual(["water@1"]);
	const summary = JSON.parse(archive.trim().split("\n").at(-1)!);
	expect(summary.commit).toBe("de2e95959f1d0f19b08c38a6310e94e3d3b5051d");
	expect(summary.water["water-sdk"]).toEqual({
		"water@1": !failed.has("water@1"),
		"water@2": !failed.has("water@2"),
		fullIntervals: true,
	});
});
