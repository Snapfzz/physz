import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { contactTrace } from "./contact-heat.ts";
import { guidedTrace } from "./guided-scene.ts";

const host = process.env.PLAYWRIGHT_HOST;
if (!host) throw Error("Set PLAYWRIGHT_HOST to an installed Playwright host");
const playwright = createRequire(resolve(host, "package.json"))("playwright");
const files = new Map<string, string>();
const guided = await Bun.build({
	entrypoints: ["benchmarks/guided-scene.ts", "benchmarks/contact-heat.ts"],
	target: "browser",
	minify: true,
});
if (!guided.success) throw new AggregateError(guided.logs);
files.set("/guided.js", await guided.outputs[0].text());
files.set("/contact-heat.js", await guided.outputs[1].text());
const json = readFileSync("benchmarks/fixtures/world.json", "utf8");
const rows = readFileSync("benchmarks/fixtures/contact-heat-v1.txt", "utf8");
// Match the browser transport, which drops null prototypes.
const headless = structuredClone(await contactTrace(json, rows, 0));
assert.equal(headless.length, 6);
const expected = guidedTrace();
assert.equal(expected.length, 240 * (43 + 15));
assert.ok(expected.every(Number.isFinite));
for (const file of readdirSync("dist/sdk").filter((f) => f.endsWith(".js")))
	files.set("/dist/sdk/" + file, readFileSync("dist/sdk/" + file, "utf8"));
files.set(
	"/benchmarks/motion-worker.js",
	new Bun.Transpiler({ loader: "ts" }).transformSync(
		readFileSync("benchmarks/motion-worker.ts", "utf8"),
	),
);
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch(request) {
		const path = new URL(request.url).pathname;
		if (path === "/")
			return new Response("<!doctype html><title>Motion</title>", {
				headers: { "Content-Type": "text/html" },
			});
		const code = files.get(path);
		return code === undefined
			? new Response(null, { status: 404 })
			: new Response(code, { headers: { "Content-Type": "text/javascript" } });
	},
});
try {
	for (const engine of ["chromium", "firefox", "webkit"]) {
		const browser = await playwright[engine].launch();
		try {
			const page = await browser.newPage();
			await page.goto(server.url.href);
			const trace = await page.evaluate(async () => {
				const path = "/guided.js";
				return (await import(path)).guidedTrace();
			});
			assert.deepEqual(trace, expected);
			if (engine === "chromium") {
				for (const fps of [30, 60, 120]) {
					const actual = await page.evaluate(
						async ([json, rows, fps]: [string, string, number]) => {
							const path = "/contact-heat.js";
							return (await import(path)).contactTrace(json, rows, fps);
						},
						[json, rows, fps],
					);
					assert.deepEqual(actual, headless);
					console.log(
						"Contact and heat matched headless at",
						fps,
						"render frames/s",
					);
				}
				const samples: number[][] = await page.evaluate(async () => {
					const path = "/guided.js";
					return (await import(path)).guidedPixels();
				});
				console.log("Water and sphere tops in pixels", samples);
				assert.ok(samples.some(([y]) => y > samples[0][0]));
				assert.ok(samples[3][1] < samples[0][1]);
			}
			console.log(engine, browser.version(), "240 guided frames matched");
			const count = await page.evaluate(async () => {
				const path = "/dist/sdk/bindings.js";
				const sdk = (await import(
					path
				)) as typeof import("../dist/sdk/bindings.js");
				const worker = new Worker("/benchmarks/motion-worker.js", {
					type: "module",
				});
				const source = sdk.createMotion(),
					reference = sdk.createMotion();
				const reject = (call: () => unknown) => {
					try {
						call();
					} catch {
						return;
					}
					throw Error("Expected rejection");
				};
				try {
					for (const buffer of [source, reference]) {
						buffer.stage(
							new Float64Array([0, 10, 0, 2, 3, 0, 0, 0, 0, 1, 0, 1, 0, -9.81]),
							60,
						);
						buffer.pairs(new Float64Array([350, 250, 100, 100, 10]));
						if (!buffer.commit()) throw Error("Initial commit failed");
					}
					reject(() => sdk.sendMotion(source, 0, worker));
					reject(() =>
						sdk.sendMotion(source, 1, {
							postMessage() {
								throw Error("disconnected");
							},
						}),
					);
					const packet = source.checkpoint(1).buffer as ArrayBuffer;
					const invalid = packet.slice(0);
					new Float64Array(invalid)[20] = 0; // First heat capacity
					reject(() => sdk.receiveMotion(invalid, 1));
					if (!invalid.byteLength) throw Error("Rejected packet consumed");
					reject(() => sdk.receiveMotion(packet, 2));
					reject(() => sdk.receiveMotion(packet.slice(0, -8), 1));
					const restored = sdk.receiveMotion(packet, 1);
					restored.free();
					reject(() => sdk.receiveMotion(packet, 1));
					return await new Promise<number>((done, fail) => {
						let tick = 1;
						const timeout = setTimeout(
							() => fail(Error("Worker timeout")),
							12000,
						);
						worker.onerror = (e) => fail(Error(e.message));
						worker.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
							try {
								if (tick === 17) {
									const resumed = sdk.receiveMotion(data, tick);
									try {
										resumed.stage(undefined, 60);
										resumed.pairs(undefined);
										if (!resumed.commit()) throw Error("Return commit failed");
										data = resumed.checkpoint(18).buffer as ArrayBuffer;
									} finally {
										resumed.free();
									}
								}
								reference.stage(undefined, 60);
								reference.pairs(undefined);
								if (!reference.commit()) throw Error("Reference commit failed");
								const expected = new Uint8Array(
									reference.checkpoint(++tick).buffer,
								);
								const actual = new Uint8Array(data);
								if (
									actual.length !== expected.length ||
									actual.some((v, i) => v !== expected[i])
								)
									throw Error("Mismatch at " + tick);
								if (tick === 18) {
									clearTimeout(timeout);
									done(tick);
								}
							} catch (e) {
								fail(e);
							}
						};
						sdk.sendMotion(source, 1, worker);
					});
				} finally {
					worker.terminate();
					reference.free();
				}
			});
			assert.equal(count, 18);
			console.log(
				engine,
				browser.version(),
				"motion transfer passed through tick",
				count,
			);
		} finally {
			await browser.close();
		}
	}
} finally {
	server.stop(true);
}
