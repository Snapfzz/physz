import { expect, test } from "bun:test";
import baseline from "./results/surfrad-closure-v1-55fad36.json";
import { verifySolarRelease } from "./solar-release.ts";

test("SURFRAD release checks numbers and matching timing evidence independently of labels", () => {
	const report = structuredClone(baseline);
	report.accepted = true;
	for (const row of report.results) {
		row.status = "passed";
		row.biasWm2 = -20;
		row.maeWm2 = 35;
	}
	const timing = report.results.map(({ id, samples, excludedMinutesUTC }) => ({
		protocol: "solar-timing-v1",
		id,
		samples,
		excludedMinutesUTC,
		offsetSeconds: [-60, 0, 60],
		biasWm2: [-21, -20, -19],
	}));
	const check = () => verifySolarRelease([report, ...timing]);
	check();
	const row = report.results[0];
	const first = timing[0];
	row.biasWm2 = first.biasWm2[1] = -20.001;
	expect(check).toThrow(/bias/);
	row.biasWm2 = first.biasWm2[1] = -20;
	row.maeWm2 = 35.001;
	expect(check).toThrow(/MAE/);
	row.maeWm2 = 35;
	first.biasWm2[1] = 0;
	expect(check).toThrow();
	first.biasWm2[1] = -20;
	first.excludedMinutesUTC = [1260];
	expect(check).toThrow();
	first.excludedMinutesUTC = [1270];
	check();
	timing.pop();
	expect(check).toThrow();
});
