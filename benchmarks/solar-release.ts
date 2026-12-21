import assert from "node:assert/strict";

import { readFileSync } from "node:fs";

type RecordRow = Record<string, unknown>;

export function verifySolarRelease(records: RecordRow[]) {
	const closure = records.filter((r) => r.protocol === "surfrad-closure-v1");
	const timing = records.filter(
		(r) => r.protocol === "solar-timing-v1" || r.protocol === "solar-timing-v2",
	);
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
	assert.equal(report.model, "usno@1");
	const failures: string[] = [];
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
		const [coords, ...observations] = readFileSync(
			`benchmarks/fixtures/surfrad-${row.site}23${row.ordinal}.txt`,
			"utf8",
		)
			.trim()
			.split("\n")
			.map((line) => line.split(" ").map(Number));
		assert.deepEqual(coords, [row.latitudeDeg, row.longitudeDeg]);
		assert.equal(observations.length, 49);

		const minutes: number[] = [];
		const offsets =
			pair.protocol === "solar-timing-v2"
				? [pair.minusFluxWm2, pair.fluxWm2, pair.plusFluxWm2]
				: [pair.fluxWm2];
		const sums = offsets.map(() => 0);
		let absolute = 0;
		for (const [i, fields] of observations.entries()) {
			assert(fields.length === 8 && fields.every(Number.isFinite));
			const [h, m, global, qg, direct, qd, diffuse, qf] = fields;
			const minute = h * 60 + m;
			assert.equal(minute, row.startMinuteUTC + i * row.strideMinutes);
			if (qg || qd || qf || Math.min(global, direct, diffuse) < 0) continue;
			for (const [j, series] of offsets.entries()) {
				assert(Array.isArray(series) && series.length === row.samples);
				const flux = series[minutes.length];
				assert(Number.isFinite(flux) && flux >= 0);
				sums[j] += flux - global;
				if (j === Math.floor(offsets.length / 2))
					absolute += Math.abs(flux - global);
			}
			minutes.push(minute);
		}
		assert.deepEqual(pair.minutesUTC, minutes);
		assert.equal(minutes.length, row.samples);
		assert.deepEqual(
			sums.map((sum) => sum / minutes.length),
			offsets.length === 1 ? [row.biasWm2] : pair.biasWm2,
			row.id + " bias",
		);
		assert.equal(row.maeWm2, absolute / minutes.length, row.id + " MAE");
		if (
			Math.abs(row.biasWm2) > 20 ||
			row.maeWm2 > 35 ||
			row.status !== "passed"
		)
			failures.push(row.id);
	}
	assert.deepEqual(failures, [], "Failed solar cases: " + failures.join(", "));
	assert(
		timing.every((pair) => pair.protocol === "solar-timing-v2"),
		"Incomplete timing evidence",
	);
	assert.equal(report.accepted, true);
}
