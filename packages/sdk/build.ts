import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { notices } from "./notices.ts";

const run = (name: string, ...args: string[]) =>
	execFileSync(name, args, { stdio: "inherit" });
const out = "dist/sdk";
mkdirSync(out, { recursive: true });
run(
	"cargo",
	"build",
	"--locked",
	"--release",
	"-p",
	"physz-replay",
	"--lib",
	"--target",
	"wasm32-unknown-unknown",
);
run(
	"wasm-bindgen",
	"--remove-name-section",
	(process.env.CARGO_TARGET_DIR || "target") +
		"/wasm32-unknown-unknown/release/physz_replay.wasm",
	"--target",
	"web",
	"--out-name",
	"bridge",
	"--out-dir",
	out,
);
for (const file of ["index", "preset", "runtime", "scene"])
	copyFileSync("packages/sdk/" + file + ".ts", out + "/" + file + ".ts");
writeFileSync(
	out + "/embedded.ts",
	'export const bytes:string="' +
		readFileSync(out + "/bridge_bg.wasm", "base64") +
		'";',
);
writeFileSync(
	out + "/package.json",
	JSON.stringify({
		name: "@snapfzz/physz",
		version: JSON.parse(readFileSync("packages/sdk/package.json", "utf8"))
			.version,
		private: true,
		type: "module",
		main: "./runtime.js",
		types: "./runtime.d.ts",
		license: "Apache-2.0",
		files: ["*.js", "*.d.ts", "*.wasm", "LICENSE", "THIRD_PARTY_NOTICES"],
	}),
);
copyFileSync("LICENSE", out + "/LICENSE");
run(
	"node_modules/.bin/tsc",
	"--module",
	"esnext",
	"--target",
	"es2022",
	"--moduleResolution",
	"bundler",
	"--strict",
	"--skipLibCheck",
	"--declaration",
	out + "/runtime.ts",
	out + "/scene.ts",
);

writeFileSync(out + "/THIRD_PARTY_NOTICES", notices());
