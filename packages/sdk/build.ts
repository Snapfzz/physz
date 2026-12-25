import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { notices } from "./notices.ts";

const run = (name: string, ...args: string[]) =>
	execFileSync(name, args, { stdio: "inherit" });
const out = "dist/sdk";
mkdirSync(out, { recursive: true });
for (const [crate, name, entry, ...features] of [
	["replay", "bridge", "embedded", "--no-default-features"],
	["replay", "forestbridge", "forestbytes"],
	["supports", "links", "linkbytes"],
	["bag", "bagbridge", "bagbytes"],
]) {
	run(
		"cargo",
		"build",
		"--locked",
		"--release",
		"-p",
		"physz-" + crate,
		"--lib",
		"--target",
		"wasm32-unknown-unknown",
		...features,
	);
	run(
		"wasm-bindgen",
		"--remove-name-section",
		(process.env.CARGO_TARGET_DIR || "target") +
			"/wasm32-unknown-unknown/release/physz_" +
			crate +
			".wasm",
		"--target",
		"web",
		"--out-name",
		name,
		"--out-dir",
		out,
	);
	const bridge = out + "/" + name + ".js";
	const compact = new Bun.Transpiler({ loader: "js", minifyWhitespace: true });
	writeFileSync(bridge, compact.transformSync(readFileSync(bridge, "utf8")));
	writeFileSync(
		out + "/" + entry + ".ts",
		'export const bytes:string="' +
			readFileSync(out + "/" + name + "_bg.wasm", "base64") +
			'";',
	);
}
for (const file of [
	"index",
	"preset",
	"runtime",
	"scene",
	"application",
	"bindings",
	"bag",
	"shared",
	"world",
	"evidence",
	"environment",
	"cloth",
	"systems",
	"supports",
	"forest",
])
	copyFileSync("packages/sdk/" + file + ".ts", out + "/" + file + ".ts");
writeFileSync(
	out + "/package.json",
	JSON.stringify({
		name: "@snapfzz/physz",
		version: JSON.parse(readFileSync("packages/sdk/package.json", "utf8"))
			.version,
		description:
			"Experimental physics framework. Rust and WebAssembly core with a TypeScript SDK. Not for safety-critical use.",
		homepage: "https://snapfzz.com",
		repository: {
			type: "git",
			url: "git+https://github.com/Snapfzz/physz.git",
		},
		private: true,
		type: "module",
		main: "./runtime.js",
		types: "./runtime.d.ts",
		license: "Apache-2.0",
		files: [
			"*.js",
			"*.d.ts",
			"*.wasm",
			"README.md",
			"LICENSE",
			"THIRD_PARTY_NOTICES",
		],
	}),
);
copyFileSync("LICENSE", out + "/LICENSE");
copyFileSync("packages/sdk/README.md", out + "/README.md");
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
	out + "/bindings.ts",
	out + "/scene.ts",
	out + "/world.ts",
	out + "/evidence.ts",
	out + "/environment.ts",
	out + "/cloth.ts",
	out + "/systems.ts",
	out + "/supports.ts",
	out + "/forest.ts",
);

writeFileSync(out + "/THIRD_PARTY_NOTICES", notices());
