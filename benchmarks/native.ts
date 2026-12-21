import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { mixedRows } from "./mixed.ts";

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
	const input = mixedRows((rows, expected, i) => {
		const actual = new Float64Array(rows);
		contactStep(actual, 60, 65536);
		if (
			actual.length !== expected.length ||
			!actual.every((x, j) => Math.abs(x - expected[j]) < 1e-10)
		)
			throw new Error(`WASM mixed contact mismatch at case ${i}`);
	});
	execFileSync(binary, ["--mixed"], { input });
	console.log("80 mixed contact networks matched Rust, WASM and C");
}
