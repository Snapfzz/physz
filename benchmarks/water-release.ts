import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export function verifyWaterSamples(stdout: string) {
	const rows = readFileSync("benchmarks/fixtures/water-nist5078-v1.txt", "utf8")
		.trim()
		.split("\n")
		.map((line) => line.split(" ").map(Number));
	assert.deepEqual(
		rows.map((row) => row[0]),
		[20, 40, 60, 80, 100],
	);
	const pending = new Set([
		"water@1/0",
		"water@1/1000",
		"water@2/0",
		"water@2/1000",
	]);
	const boiling = new Set(["water@1", "water@2"]);
	const failed = new Set<string>();
	for (const line of stdout.split("\n")) {
		if (!line.startsWith("{")) continue;
		const sample = JSON.parse(line);
		if (sample.protocol === "sdk-boiling-v1") {
			const { profile, remainingKg, temperatureC } = sample;
			assert(boiling.delete(profile), "Unexpected boiling sample");
			assert(
				Number.isFinite(remainingKg) && remainingKg > 0 && remainingKg < 1,
				"Invalid remaining mass",
			);
			const latentKJPerKg =
				((800 - 5 * (100 - 20)) * 564) / 1000 / (1 - remainingKg);
			if (
				temperatureC !== 100 ||
				Math.abs(latentKJPerKg / rows[4][2] - 1) > 0.0005
			)
				failed.add(profile);
			continue;
		}
		if (sample.protocol !== "sdk-water-v1") continue;
		const { profile, watts, capacitiesJPerKgK, errors, failures } = sample;
		assert(
			typeof profile === "string" &&
				typeof watts === "number" &&
				pending.delete(profile + "/" + watts),
			"Unexpected SDK water sample",
		);
		for (const values of [capacitiesJPerKgK, errors])
			assert(
				Array.isArray(values) &&
					values.length === 4 &&
					values.every(Number.isFinite),
				"Invalid water intervals",
			);
		const missed: number[] = [];
		for (let i = 0; i < 4; i++) {
			const reference = (1000 * (rows[i + 1][1] - rows[i][1])) / 20;
			const error = capacitiesJPerKgK[i] / reference - 1;
			assert(
				Math.abs(error - errors[i]) < 1e-12,
				"Inconsistent water residual",
			);
			if (Math.abs(error) > 0.005) missed.push(rows[i + 1][0]);
		}
		assert.deepEqual(failures, missed);
		if (missed.length) failed.add(profile);
	}
	assert.equal(pending.size, 0, "Incomplete SDK water samples");
	assert.equal(boiling.size, 0, "Incomplete boiling samples");
	return failed;
}
