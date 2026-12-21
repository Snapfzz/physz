import assert from "node:assert/strict";

type RecordRow = Record<string, unknown>;

export function verifySolarRelease(records: RecordRow[]) {
	const closure = records.filter((r) => r.protocol === "surfrad-closure-v1");
	const timing = records.filter((r) => r.protocol === "solar-timing-v1");
	const expected = new Set([
		"tbl173",
		"dra173",
		"dra180",
		"dra356",
		"gwn173",
		"gwn180",
		"gwn356",
	]);
	assert.equal(closure.length, 1);
	const [report] = closure;
	assert.equal(report.year, 2023);
	assert.deepEqual(report.limits, {
		minimumSamples: 40,
		absoluteBiasWm2: 20,
		maeWm2: 35,
	});
	assert(Array.isArray(report.results));
	assert.equal(report.results.length, expected.size);
	assert.equal(timing.length, expected.size);
	for (const row of report.results) {
		assert(expected.delete(row.id));
		assert.equal(row.site, row.id.slice(0, 3));
		assert.equal(row.ordinal, Number(row.id.slice(3)));
		const boulder = row.site === "tbl";
		assert.equal(row.startMinuteUTC, boulder ? 840 : 960);
		assert.equal(row.strideMinutes, boulder ? 10 : 5);
		assert.deepEqual(row.excludedMinutesUTC, boulder ? [1270] : []);
		assert.equal(row.samples, 49 - row.excludedMinutesUTC.length);
		const pair = timing.find((r) => r.id === row.id);
		assert(pair, "Missing timing for " + row.id);
		assert.equal(pair.samples, row.samples);
		assert.deepEqual(pair.excludedMinutesUTC, row.excludedMinutesUTC);
		assert.deepEqual(pair.offsetSeconds, [-60, 0, 60]);
		assert(
			Array.isArray(pair.biasWm2) &&
				pair.biasWm2.length === 3 &&
				pair.biasWm2.every(Number.isFinite),
		);
		assert.equal(pair.biasWm2[1], row.biasWm2);
		assert(Math.abs(row.biasWm2) <= 20, row.id + " bias");
		assert(
			Number.isFinite(row.maeWm2) && row.maeWm2 >= 0 && row.maeWm2 <= 35,
			row.id + " MAE",
		);
		assert.equal(row.status, "passed");
	}
	assert.equal(report.accepted, true);
}
