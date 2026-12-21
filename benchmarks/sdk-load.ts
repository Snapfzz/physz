// Run each workload in a fresh Node process so module caching cannot hide imports.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = new URL("../dist/sdk/", import.meta.url);
const loaded = new Set<string>();
const hooks = registerHooks({
	load(url, context, next) {
		const result = next(url, context);
		if (url.startsWith(root.href)) loaded.add(url.slice(root.href.length));
		return result;
	},
});
const workload = process.argv[2];
if (!workload) {
	hooks.deregister();
	for (const name of ["thermal", "thermal-only", "bag", "world"]) {
		execFileSync(process.execPath, [fileURLToPath(import.meta.url), name], {
			stdio: "inherit",
		});
	}
	process.exit(0);
}
if (workload === "world") {
	const { createWorld } = await import("../dist/sdk/world.js");
	const world = createWorld({
		id: "test",
		schemaVersion: 2,
		profile: "earth-vacuum@1",
		mode: "simulation",
		clock: { hz: 60, dispatch: "fixed" },
		modules: [{ provider: "free-flight@1", config: {} }],
		entities: [],
	});
	assert.equal(world.step().tick, 1);
	world.dispose();
} else {
	const { initialize, initializeThermal } = await import(
		"../dist/sdk/runtime.js"
	);
	if (workload === "bag") {
		const sdk = await initialize();
		const bag = sdk.suspendedBag(35);
		bag.strike(36, 1.2, 0.04);
		assert.ok(bag.advance(1 / 240).dent > 0);
		bag.dispose();
	} else {
		assert.ok(workload === "thermal" || workload === "thermal-only");
		const sdk =
			workload === "thermal" ? await initialize() : await initializeThermal();
		const world = sdk.create(
			readFileSync("benchmarks/fixtures/world.json", "utf8"),
		);
		world.step();
		assert.equal(world.readState().tick, 1);
		world.dispose();
	}
}
hooks.deregister();
if (workload !== "world") {
	for (const file of ["shared.js", "bindings.js", "links.js", "linkbytes.js"])
		assert.ok(!loaded.has(file), file);
}
if (workload === "thermal-only" || workload === "world") {
	for (const file of ["bag.js", "bagbridge.js", "bagbytes.js"])
		assert.ok(!loaded.has(file), file);
}
assert.ok(loaded.has(workload === "world" ? "world.js" : "runtime.js"));
const files = [...loaded].sort().map((file) => {
	const data = readFileSync(new URL(file, root));
	assert.ok(data.length);
	return { file, bytes: data.length, gzipBytes: gzipSync(data).length };
});
const git = (...args: string[]) =>
	execFileSync("git", args, { encoding: "utf8" }).trim();
assert.equal(git("status", "--porcelain"), "");
console.log(
	JSON.stringify({
		protocol: "sdk-load-v1",
		schema: 1,
		workload,
		version: JSON.parse(readFileSync(new URL("package.json", root), "utf8"))
			.version,
		sha: git("rev-parse", "HEAD"),
		dirty: false,
		timestamp: new Date().toISOString(),
		runtime: process.version,
		platform: process.platform,
		arch: process.arch,
		samples: 1,
		files,
		individualGzipBytes: files.reduce((sum, f) => sum + f.gzipBytes, 0),
		baseline: "unreviewed",
	}),
);
