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

export function verifyWaterIntervals(stdout: string) {
	const expected = new Map<string, number>();
	for (const [fixture, file, count] of [
		["isobar", "water-1atm-v2", 10],
		["saturation", "water-nist5078-v1", 5],
	] as const) {
		const rows = readFileSync("benchmarks/fixtures/" + file + ".txt", "utf8")
			.trim()
			.split("\n")
			.map((line) => line.split(/\s+/).map(Number));
		assert.equal(rows.length, count);
		for (let i = 1; i < count; i++) {
			const [a, h] = rows[i - 1],
				[b, k] = rows[i];
			expected.set(JSON.stringify([fixture, 1000, a, b]), 1000 * (k - h));
			expected.set(JSON.stringify([fixture, 0, b, a]), 1000 * (h - k));
		}
	}
	for (const line of stdout.split("\n")) {
		if (!line.startsWith("{")) continue;
		const r = JSON.parse(line);
		if (r.protocol !== "sdk-interval-v1") continue;
		assert.equal(r.profile, "water@2");
		const key = JSON.stringify([r.fixture, r.watts, r.startC, r.endC]);
		const reference = expected.get(key);
		assert(reference !== undefined, "Unexpected interval " + key);
		expected.delete(key);
		assert(
			Number.isFinite(r.energy256J) && Number.isFinite(r.energy512J),
			"Missing energy",
		);
		assert(
			Math.abs(r.energy512J / reference - 1) <= 0.005,
			"Energy mismatch " + key,
		);
		assert(
			Math.abs(r.energy256J / r.energy512J - 1) < 1e-5,
			"Refinement mismatch " + key,
		);
	}
	assert.equal(expected.size, 0, "Incomplete interval coverage");
}
