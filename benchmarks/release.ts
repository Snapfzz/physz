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
		"--",
		"--format=pretty",
		"--color=never",
	],
	"water-reference": [
		"node",
		"--test",
		"--test-reporter=tap",
		"benchmarks/campfire.test.ts",
	],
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
const water: Record<string, Record<string, boolean>> = {};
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
	if (name === "water-rust" || name === "water-reference") {
		const properties: Record<string, boolean> =
			name === "water-rust"
				? {
						"water@1": /^test saturated_water_reference \.\.\. ok$/m.test(
							stdout,
						),
						"water@2":
							/^test variable_water_enthalpy_intervals \.\.\. ok$/m.test(
								stdout,
							),
						bothVaporization: /^test water_vaporization \.\.\. ok$/m.test(
							stdout,
						),
					}
				: {
						"water@1":
							/^ok \d+ - NISTIR 5078 saturated liquid intervals and vaporization$/m.test(
								stdout,
							),
						"water@2":
							/^ok \d+ - water@2 NISTIR 5078 saturated liquid intervals and vaporization$/m.test(
								stdout,
							),
					};
		water[name] = properties;
		passed &&= Object.values(properties).every(Boolean);
	} else {
		try {
			const protocol =
				name === "solar" ? "surfrad-closure-v1" : "model-review-v1";
			const reports = stdout
				.split("\n")
				.filter((line) => line.startsWith("{"))
				.map((line) => JSON.parse(line))
				.filter((row) => row.protocol === protocol);
			if (reports.length !== 1) throw new Error("Expected one " + protocol);
			const report = reports[0];
			if (name === "review") {
				passed &&=
					report.sources > 0 &&
					Array.isArray(report.open) &&
					report.open.length === 0 &&
					Array.isArray(report.overdue) &&
					report.overdue.length === 0;
			} else {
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
			}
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
	water,
	failed,
});
console.log(summary);
appendFileSync(log, summary + "\n");
if (failed.length) process.exitCode = 1;
