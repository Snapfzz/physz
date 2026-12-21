import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";

const host = process.env.PLAYWRIGHT_HOST;
if (!host) throw Error("Set PLAYWRIGHT_HOST to an installed Playwright host");
const require = createRequire(resolve(host, "package.json"));
const playwright = require("playwright");
const git = (...args: string[]) =>
	execFileSync("git", args, { encoding: "utf8" }).trim();
assert.equal(git("status", "--porcelain"), "");
const preset = readFileSync("benchmarks/fixtures/world.json", "utf8");
const modules = new Map(
	readdirSync("dist/sdk")
		.filter((name) => name.endsWith(".js"))
		.map((name) => ["/" + name, gzipSync(readFileSync("dist/sdk/" + name))]),
);
const requests: string[] = [];
const server = createServer((req, res) => {
	const path = req.url ?? "";
	res.setHeader("Cache-Control", "no-store");
	if (path === "/") {
		res.writeHead(200, { "Content-Type": "text/html" });
		res.end("<!doctype html><title>PhysZ delivery check</title>");
		return;
	}
	const data = modules.get(path);
	if (!data || !req.headers["accept-encoding"]?.includes("gzip")) {
		res.writeHead(404).end();
		return;
	}
	requests.push(path);
	res.writeHead(200, {
		"Content-Type": "text/javascript",
		"Content-Encoding": "gzip",
		"Content-Length": data.length,
	});
	res.end(data);
});
const offline = process.argv.includes("--offline");
const results = [];
await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
try {
	const address = server.address();
	assert.ok(address && typeof address !== "string");
	for (const engine of ["chromium", "firefox", "webkit"]) {
		const browser = await playwright[engine].launch();
		try {
			let reference: number[] | undefined;
			let full = 0;
			for (const entry of ["initialize", "initializeThermal"]) {
				const page = await browser.newPage();
				requests.length = 0;
				await page.goto("http://127.0.0.1:" + address.port);
				const attempts: string[] = [];
				if (offline) {
					await page.evaluate(async (method: string) => {
						const runtime = "/runtime.js",
							bag = "/bag.js";
						await import(runtime);
						if (method === "initialize") await import(bag);
					}, entry);
					await page.context().setOffline(true);
					page.on("request", (req: { url(): string }) =>
						attempts.push(req.url()),
					);
				}
				const values = await page.evaluate(
					async ([method, json, checkOffline]: [string, string, boolean]) => {
						const runtime = "/runtime.js";
						const init = (await import(runtime))[method];
						let rejected = false;
						if (checkOffline) {
							try {
								await init(undefined, new Uint8Array([0]));
							} catch (e) {
								if (
									!(e instanceof Error) ||
									e.message !== "Incompatible PhysZ artifact"
								)
									throw e;
								rejected = true;
							}
							if (!rejected) throw Error("Invalid artifact accepted");
						}
						const sdk = await init();
						const world = sdk.create(json, checkOffline ? 1 : 0);
						if (checkOffline) {
							const events: unknown[] = [];
							world.onEvent((event: unknown) => events.push(event));
							world.enqueue({
								tick: 1,
								link: "ab",
								kind: "contact",
								value: false,
							});
							world.advance(1 / 60);
							const disconnected = world.readState();
							world.reset();
							if (
								disconnected.tick !== 1 ||
								disconnected.temperaturesK[0] !== 350 ||
								disconnected.temperaturesK[1] !== 250 ||
								world.readState().tick !== 0 ||
								events.length !== 1
							)
								throw Error("Offline lifecycle failed");
						}
						if (checkOffline) world.advance(1 / 60);
						else world.step();
						const state = world.readState();
						world.dispose();
						return [state.tick, ...state.temperaturesK];
					},
					[entry, preset, offline],
				);
				await page.close();
				assert.deepEqual(attempts, []);
				assert.equal(values[0], 1);
				assert.ok(values[1] < 350 && values[2] > 250);
				assert.ok(Math.abs(values[1] + values[2] - 600) < 1e-9);
				assert.ok(requests.includes("/runtime.js"));
				const files = requests.slice().sort();
				const bytes = files.reduce(
					(sum, path) => sum + modules.get(path)!.length,
					0,
				);
				if (reference) {
					assert.deepEqual(values, reference);
					assert.ok(bytes < full);
					for (const file of [
						"links",
						"linkbytes",
						"bindings",
						"shared",
						"bag",
						"bagbridge",
						"bagbytes",
					])
						assert.ok(!files.includes("/" + file + ".js"));
				} else {
					reference = values;
					full = bytes;
				}
				results.push({
					engine,
					...(offline
						? { offlineRequests: attempts.length, recovered: true }
						: {}),
					version: browser.version(),
					entry,
					files,
					bytes,
					values,
				});
			}
		} finally {
			await browser.close();
		}
	}
} finally {
	server.close();
}
console.log(
	JSON.stringify({
		protocol: offline ? "sdk-browser-offline-v1" : "sdk-browser-load-v1",
		schema: 1,
		version: JSON.parse(readFileSync("dist/sdk/package.json", "utf8")).version,
		sha: git("rev-parse", "HEAD"),
		dirty: false,
		timestamp: new Date().toISOString(),
		runtime: process.version,
		playwright: require("playwright/package.json").version,
		platform: process.platform,
		arch: process.arch,
		samples: 1,
		results,
	}),
);
