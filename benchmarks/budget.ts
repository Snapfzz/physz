import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const read = (file: string) => JSON.parse(readFileSync(file, "utf8"));
const limits = read("benchmarks/budgets.json");
const report = JSON.parse(
	execFileSync("node", ["benchmarks/foundation.ts"], { encoding: "utf8" }),
);
if (report.dirty) throw Error("Clean checkout required");
for (const pairs of [20, 100, 500]) {
	const row = report.workloads.find(
		(w: { pairs: number }) => w.pairs === pairs,
	);
	if (!row || row.measuredTicks !== 1000 || !Number.isFinite(row.p95Ms))
		throw Error("Incomplete measurements");
	if (pairs === limits.referencePairs && row.p95Ms >= limits.targetP95Ms)
		throw Error("Tick budget exceeded");
}
const baseline = read("benchmarks/results/sdk-pair-v2-f8bcf31.json");
if (
	report.protocol !== baseline.protocol ||
	JSON.stringify(report.files) !== JSON.stringify(baseline.files) ||
	!report.gzipBytes ||
	!report.wasmLinearMemoryBytes
)
	throw Error("Size baseline review required");
const growth = 100 * (report.gzipBytes / baseline.gzipBytes - 1);
console.log(JSON.stringify({ ...report, growthPercent: growth }, null, 2));
if (growth > limits.maxGzipGrowthPercent)
	throw Error("Review SDK size increase before release");
