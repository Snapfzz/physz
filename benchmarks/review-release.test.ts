import { expect, test } from "bun:test";
import { reviewSources, verifyReviewRelease } from "./review-release.ts";

test("release independently checks the review quarter, source count and unresolved groups", () => {
	const now = new Date("2026-12-31T23:59:59Z");
	const report = {
		protocol: "model-review-v1",
		current: "2026-Q4",
		sources: reviewSources().length,
		open: [],
		overdue: [],
	};
	verifyReviewRelease([report], now);
	expect(() =>
		verifyReviewRelease([report], new Date("2027-01-01Z")),
	).toThrow();
	for (const records of [
		[],
		[report, report],
		...[
			{ current: undefined },
			{ sources: String(report.sources) },
			{ sources: report.sources + 1 },
			{ sources: 0 },
			{ sources: 1.5 },
			{ open: ["Water"] },
			{ overdue: ["Motion"] },
			{ open: null },
			{ overdue: undefined },
		].map((change) => [{ ...report, ...change }]),
	]) {
		expect(() => verifyReviewRelease(records, now)).toThrow();
	}
});
