import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const target = resolve(process.env.CARGO_TARGET_DIR || "target", "release");
const run = (program: string, ...args: string[]) =>
	execFileSync(program, args, { stdio: "inherit" });
run("cargo", "build", "--locked", "--release", "-p", "physz-native");
const binary = resolve(target, "physz-native-test");
run(
	process.env.CC || "cc",
	"-std=c11",
	"-Wall",
	"-Wextra",
	"-Werror",
	"-pthread",
	"-Ipackages/native/include",
	"benchmarks/native.c",
	"-L" + target,
	"-lphysz_native",
	"-Wl,-rpath," + target,
	"-lm",
	"-o",
	binary,
);
run(binary);

if (process.argv.includes("--mixed")) {
	const { contactStep } = await import("../dist/sdk/bindings.js");
	const output = execFileSync(
		"cargo",
		[
			"test",
			"-p",
			"physz-core",
			"--lib",
			"export_mixed_rows",
			"--",
			"--ignored",
			"--nocapture",
		],
		{ encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
	);
	const cases = output.split("\n").filter((line) => line.startsWith("MIXED "));
	if (cases.length !== 80) throw new Error("Missing mixed contact fixtures");
	const input = cases.map((line, i) => {
		const [rows, expected]: [number[], number[]] = JSON.parse(line.slice(6));
		const actual = new Float64Array(rows);
		contactStep(actual, 60, 65536);
		if (
			actual.length !== expected.length ||
			!actual.every((x, j) => Math.abs(x - expected[j]) < 1e-10)
		)
			throw new Error(`WASM mixed contact mismatch at case ${i}`);
		return [rows.length, ...rows, ...expected].join(" ");
	});
	execFileSync(binary, ["--mixed"], { input: input.join("\n") });
	console.log("80 mixed contact networks matched Rust, WASM and C");
}
