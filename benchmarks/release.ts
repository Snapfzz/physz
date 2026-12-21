import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { verifySolarRelease } from "./solar-release.ts";
import { verifyWaterIntervals, verifyWaterSamples } from "./water-release.ts";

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
	"water-sdk": ["node", "benchmarks/sdk-water.ts"],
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
const directory = mkdtempSync(`benchmarks/reports/${commit}-`);
const log = directory + "/release.log";
const archive = directory + "/gates.jsonl";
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
	for (const line of stdout.split("\n")) {
		if (
			/^\{"protocol":"(sdk-water-v1|sdk-boiling-v1|sdk-interval-v1|solar-timing-v1|surfrad-closure-v1|model-review-v1)"/.test(
				line,
			)
		)
			appendFileSync(archive, line + "\n");
	}
	let passed = result.status === 0;
	if (name === "water-sdk") {
		const properties = {
			"water@1": /^SDK saturation passed water@1$/m.test(stdout),
			"water@2": /^SDK saturation passed water@2$/m.test(stdout),
			fullIntervals: /^SDK full intervals passed water@2$/m.test(stdout),
		};
		try {
			verifyWaterIntervals(stdout);
		} catch (error) {
			console.error(error);
			properties.fullIntervals = false;
		}
		try {
			const failedProfiles = verifyWaterSamples(stdout);
			for (const key of ["water@1", "water@2"] as const)
				if (failedProfiles.has(key)) properties[key] = false;
		} catch (error) {
			console.error(error);
			properties["water@1"] = properties["water@2"] = false;
		}
		water[name] = properties;
		passed &&= Object.values(properties).every(Boolean);
	} else if (name === "water-rust" || name === "water-reference") {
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
			const records = stdout
				.split("\n")
				.filter((line) => line.startsWith("{"))
				.map((line) => JSON.parse(line));
			if (name === "review") {
				const reports = records.filter((r) => r.protocol === "model-review-v1");
				if (reports.length !== 1)
					throw new Error("Expected one model-review-v1");
				const report = reports[0];
				passed &&=
					report.sources > 0 &&
					Array.isArray(report.open) &&
					report.open.length === 0 &&
					Array.isArray(report.overdue) &&
					report.overdue.length === 0;
			} else {
				verifySolarRelease(records);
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
appendFileSync(archive, summary + "\n");
if (failed.length) process.exitCode = 1;
