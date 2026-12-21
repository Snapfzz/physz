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
const shots = readFileSync("benchmarks/fixtures/shot-v1.txt", "utf8")
	.trim()
	.split("\n")
	.map((row) => row.split(" ").map(Number));
assert.equal(shots.length, 6);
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
				let impact = null;
				let trajectories: {
					pose: number[];
					depth: number;
					center: number;
					rim: number;
				}[] = [];
				if (entry === "initialize") {
					trajectories = await page.evaluate(
						async (cases: number[][]) => {
							const runtime = "/runtime.js";
							const sdk = await (await import(runtime)).initialize();
							return cases.map(([restitution, friction, ticks]) => {
								const shot = sdk.launchSphere({
									gravity: 8,
									restitution,
									friction,
									rolling: 0.125,
									massKg: 2,
									radiusM: 0.5,
									heightM: 1,
									angleDegrees: 0,
									impulseNs: 14,
								});
								try {
									const depth = shot.sandDepth(200);
									for (let i = 120; i < ticks; i += 120) shot.advance(1);
									const p = shot.advance((((ticks - 1) % 120) + 1) / 120);
									const pose = [
										p.x,
										p.y - 0.5,
										p.rotationZ,
										p.vx,
										p.vy,
										p.spin,
										p.firstContact ?? -1,
										p.impacts,
										p.theory,
										p.speed,
										Number(p.resting),
									];

									return {
										pose,
										depth,
										center: shot.sandOffset(depth, 3.5, 0),
										rim: shot.sandOffset(depth, 3.8, 0.3),
									};
								} finally {
									shot.dispose();
								}
							});
						},
						shots.map((row) => row.slice(0, 3)),
					);
					assert.equal(trajectories.length, shots.length);
					for (const [i, row] of shots.entries()) {
						const { pose, depth, center, rim } = trajectories[i];
						const expected = row.slice(3);
						assert.equal(pose.length, expected.length);
						for (const [k, value] of expected.entries())
							assert.ok(
								Math.abs(pose[k] - value) < 1e-9,
								engine + " shot " + i + " component " + k,
							);
						assert.equal(depth, 0.04);
						const landed = expected[7] > 0;
						assert.ok(Math.abs(center - (landed ? -depth : 0)) < 1e-9);
						assert.ok(
							Math.abs(rim - (landed ? 0.024 * Math.exp(-6.5) : 0)) < 1e-9,
						);
					}
					impact = await page.evaluate(async () => {
						const runtime = "/runtime.js";
						const sdk = await (await import(runtime)).initialize();
						const bag = sdk.suspendedBag(35);
						try {
							bag.strike(36, 1.2, 0.04);
							const first = bag.advance(1 / 240);
							const displacement = bag.displacement(-0.18, -1.2, 0.04);
							const recovery = bag.advance(11 / 240);
							bag.strike(1, 1.2, 0.04);
							const second = bag.advance(0);
							const next = bag.advance(1 / 240);
							return { first, displacement, recovery, second, next };
						} finally {
							bag.dispose();
						}
					});
					const { first, displacement, recovery, second, next } = impact;
					const angle = (((36 * 1.2) / (35 * 1.5681)) * (1 - 0.58 / 240)) / 240;
					const twist = (((36 * 0.04) / (35 * 0.0162)) * (1 - 3 / 240)) / 240;
					const dent = (3.6 * (1 - 46 / 240)) / 240;
					for (const [actual, expected] of [
						[first.angle, angle],
						[first.twist, twist],
						[first.dent, dent],
						[first.peak, dent],
						[first.x, 1.2 * Math.sin(angle)],
						[first.y, -1.2 * Math.cos(angle)],
						[displacement, dent],
					])
						assert.ok(Math.abs(actual - expected) < 1e-12);
					assert.ok(recovery.peak > recovery.dent && recovery.dent > 0);
					assert.equal(second.peak, recovery.dent);
					assert.equal(next.peak, recovery.dent);
				}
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
					impact,
					trajectories,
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
