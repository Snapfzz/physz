import { execFileSync, spawnSync } from "node:child_process";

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
		"saturated_water_reference",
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
const failed: string[] = [];
for (const [name, [command, ...args]] of Object.entries(checks)) {
	const result = spawnSync(command, args, {
		stdio: "inherit",
		env: name.startsWith("water-")
			? { ...process.env, PHYSZ_REQUIRE_WATER: "1" }
			: process.env,
	});
	if (result.error) console.error(result.error);
	if (result.status !== 0) failed.push(name);
}
console.log(
	JSON.stringify({
		protocol: "release-checks-v1",
		commit,
		checks: Object.keys(checks),
		failed,
	}),
);
if (failed.length) process.exitCode = 1;
