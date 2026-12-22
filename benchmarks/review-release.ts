import assert from "node:assert/strict";
import { readdirSync } from "node:fs";

export function quarter(date: Date) {
	return (
		date.getUTCFullYear() + "-Q" + (1 + Math.floor(date.getUTCMonth() / 3))
	);
}

export function reviewSources() {
	return readdirSync("packages", { recursive: true, encoding: "utf8" }).filter(
		(path) =>
			/^(?:[^/]+\/src\/.+\.rs|sdk\/.+\.ts)$/.test(path) &&
			!path.startsWith("sdk/dist/") &&
			!path.includes("node_modules/"),
	);
}

export function verifyReviewRelease(records: unknown[], now: Date) {
	const reports = records.filter(
		(row): row is Record<string, unknown> =>
			typeof row === "object" &&
			row !== null &&
			"protocol" in row &&
			row.protocol === "model-review-v1",
	);
	assert.equal(reports.length, 1, "Expected one model-review-v1");
	const report = reports[0];
	const count = reviewSources().length;
	assert(count > 0);
	assert.equal(report.current, quarter(now), "Wrong review quarter");
	assert.equal(report.sources, count, "Source inventory mismatch");
	assert.deepEqual(report.open, []);
	assert.deepEqual(report.overdue, []);
}
