import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import baseline from "./results/surfrad-closure-v1-55fad36.json";
import { verifySolarRelease } from "./solar-release.ts";

test("SURFRAD release checks numbers and matching timing evidence independently of labels", () => {
	const report = structuredClone(baseline);
	report.accepted = true;
	for (const row of report.results) {
		row.status = "passed";
		row.biasWm2 = row.site === "tbl" ? 20 : 0;
		row.maeWm2 = row.biasWm2;
	}
	const timing = report.results.map(
		({ id, site, ordinal, biasWm2, samples, excludedMinutesUTC }) => {
			const rows = readFileSync(
				`benchmarks/fixtures/surfrad-${site}23${ordinal}.txt`,
				"utf8",
			)
				.trim()
				.split("\n")
				.slice(1)
				.map((line) => line.split(" ").map(Number))
				.filter(([h, m]) => !excludedMinutesUTC.includes(h * 60 + m));
			return {
				minutesUTC: rows.map(([h, m]) => h * 60 + m),
				fluxWm2: rows.map((row) => row[2] + biasWm2),
				protocol: "solar-timing-v2",
				minusFluxWm2: rows.map((row) => row[2]),
				plusFluxWm2: rows.map((row) => row[2]),
				id,
				samples,
				excludedMinutesUTC,
				offsetSeconds: [-60, 0, 60],
				biasWm2: [0, biasWm2, 0],
			};
		},
	);
	const check = () => verifySolarRelease([report, ...timing]);
	check();
	const row = report.results[0];
	const first = timing[0];
	first.protocol = "solar-timing-v1";
	expect(check).toThrow(/Incomplete timing/);
	first.protocol = "solar-timing-v2";
	first.minusFluxWm2[0]++;
	expect(check).toThrow(/bias/);
	first.minusFluxWm2[0]--;
	first.biasWm2[2]++;
	expect(check).toThrow(/bias/);
	first.biasWm2[2]--;
	row.biasWm2 = first.biasWm2[1] = 20.001;
	expect(check).toThrow(/bias/);
	row.biasWm2 = first.biasWm2[1] = 20;
	row.maeWm2 = 35.001;
	expect(check).toThrow(/MAE/);
	row.maeWm2 = row.biasWm2;
	first.fluxWm2[0]++;
	expect(check).toThrow(/bias/);
	first.fluxWm2[0]--;
	first.minutesUTC[0]++;
	expect(check).toThrow();
	first.minutesUTC[0]--;
	first.biasWm2[1] = 0;
	expect(check).toThrow();
	first.biasWm2[1] = 20;
	first.excludedMinutesUTC = [1260];
	expect(check).toThrow();
	first.excludedMinutesUTC = [1270];
	check();
	timing.pop();
	expect(check).toThrow();
});

for (const file of [
	"solar-release-3867abe",
	"gates-bd94c1b",
	"gates-de2e959",
]) {
	test(`replay all 342 measured comparisons in ${file} before reporting failed cases`, () => {
		const records = readFileSync(`benchmarks/results/${file}.jsonl`, "utf8")
			.trim()
			.split("\n")
			.map((line) => JSON.parse(line));
		expect(() => verifySolarRelease(records)).toThrow(
			/Failed solar cases: dra173, dra180, gwn173/,
		);
	});
}
