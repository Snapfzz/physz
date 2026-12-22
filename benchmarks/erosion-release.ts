import assert from "node:assert/strict";

export function verifyErosionRelease(records: Record<string, unknown>[]) {
	const rows = records.filter((row) => row.protocol === "valley-refinement-v1");
	assert.equal(rows.length, 6, "Expected six Valley runs");
	const failures: string[] = [];
	for (const rate of [60, 120]) {
		const series = [0.5, 0.25, 0.125].map((pitch) => {
			const row = rows.find((r) => r.rate === rate && r.pitchM === pitch);
			assert(row, `Missing ${rate} Hz at ${pitch} m`);
			return row;
		});
		for (const metric of ["outletM3", "exportedKg", "peakM"]) {
			const [a, b, c] = series.map((row) => {
				const v = row[metric];
				assert(
					typeof v === "number" && Number.isFinite(v) && v > 0,
					`Invalid ${metric}`,
				);
				return v;
			});
			if (Math.abs(c - b) >= Math.abs(b - a))
				failures.push(`${rate} Hz ${metric}`);
		}
	}
	assert.equal(
		failures.length,
		0,
		`Spatial refinement failed for ${failures.join(", ")}`,
	);
}
