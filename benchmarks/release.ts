import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync } from "node:fs";

const waterOnly = process.argv.includes("--water-only");
const checks = {
	"water-rust": [
		"cargo",
		"test",
		"--locked",
		"-p",
		"physz-thermal",
		"--test",
		"schedules",
	],
	"water-reference": ["node", "--test", "benchmarks/campfire.test.ts"],
	...(waterOnly
		? {}
		: {
				solar: ["node", "benchmarks/world.ts", "--require-solar-closure"],
				review: ["node", "benchmarks/requirements.ts", "--require-review"],
			}),
};
const commit = execFileSync("git", ["rev-parse", "HEAD"], {
	encoding: "utf8",
}).trim();
mkdirSync("benchmarks/reports", { recursive: true });
const log = mkdtempSync(`benchmarks/reports/${commit}-`) + "/release.log";
console.error("Release log", log);
const failed: string[] = [];
for (const [name, [command, ...args]] of Object.entries(checks)) {
	const result = spawnSync(command, args, {
		encoding: "utf8",
		env: name.startsWith("water-")
			? { ...process.env, PHYSZ_REQUIRE_WATER: "1" }
			: process.env,
	});
	const stdout = result.stdout ?? "";
	const stderr =
		(result.stderr ?? "") + (result.error ? result.error.message : "");
	process.stdout.write(stdout);
	process.stderr.write(stderr);
	appendFileSync(
		log,
		`
[${name}] exit=${result.status}
${stdout}${stderr}
`,
	);
	let passed = result.status === 0;
	if (name === "solar") {
		try {
			const reports = stdout
				.split("\n")
				.filter((line) => line.startsWith("{"))
				.map((line) => JSON.parse(line))
				.filter((row) => row.protocol === "surfrad-closure-v1");
			if (reports.length !== 1) throw new Error("Expected one SURFRAD report");
			const report = reports[0];
			const expected = new Set([
				"tbl173",
				"dra173",
				"dra180",
				"dra356",
				"gwn173",
				"gwn180",
				"gwn356",
			]);
			passed =
				passed &&
				report.accepted === true &&
				report.results.length === expected.size &&
				report.results.every(
					(row: {
						site: string;
						ordinal: number;
						samples: number;
						status: string;
					}) =>
						expected.delete(row.site + row.ordinal) &&
						row.samples >= 40 &&
						row.status === "passed",
				);
		} catch (error) {
			console.error(error);
			passed = false;
		}
	}
	if (!passed) failed.push(name);
}
const summary = JSON.stringify({
	protocol: "release-checks-v1",
	commit,
	checks: Object.keys(checks),
	failed,
});
console.log(summary);
appendFileSync(log, summary + "\n");
if (failed.length) process.exitCode = 1;
