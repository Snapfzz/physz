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
