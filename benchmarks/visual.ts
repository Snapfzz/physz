import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { advance, campfireV2 } from "./water-reference.ts";

const baseline = process.env.VISUAL_BASELINE
	? JSON.parse(readFileSync(process.env.VISUAL_BASELINE, "utf8"))
	: undefined;
if (process.env.VISUAL_BASELINE)
	assert.notEqual(
		dirname(resolve(process.env.VISUAL_BASELINE)),
		resolve("dist/visual"),
	);
const host = process.env.PLAYWRIGHT_HOST;
if (!host) throw Error("Set PLAYWRIGHT_HOST to an installed Playwright host");
const require = createRequire(resolve(host, "package.json"));
const { chromium } = require("playwright");
const browser = await chromium.launch({
	channel: "chrome",
	args: ["--enable-unsafe-swiftshader"],
});
const dir = "dist/visual";
mkdirSync(dir, { recursive: true });
const results = [];
const motionChecks = [];
const motionFrames = [];
try {
	for (const width of [375, 1280]) {
		const viewport = { width, height: width === 375 ? 812 : 800 };
		const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
		const errors: string[] = [];
		page.on("pageerror", (error: Error) => errors.push(error.message));
		// A shader that does not compile only shows here.
		page.on("console", (m: { type(): string; text(): string }) => {
			if (m.type() === "error") errors.push(m.text().slice(0, 450));
		});
		page.setDefaultTimeout(8000);
		const opened = () =>
			page.waitForSelector("body:not([data-loading])", { timeout: 60000 });
		await page.goto(pathToFileURL(resolve("dist/playground.html")).href);
		await opened();
		await page.click("#step");
		assert.equal(await page.innerText("#clock"), "0:30");
		const first = await page.innerText("#reading0");
		assert.notEqual(first, await page.innerText("#reading1"));
		const curve = await page.getAttribute("#curve", "points");
		await page.selectOption("#profile", "water@2");
		assert.notEqual(curve, await page.getAttribute("#curve", "points"));
		assert.equal(await page.innerText("#clock"), "0:30");
		assert.equal(await page.innerText("#reading0"), first);
		assert(
			await page.evaluate(
				() => document.documentElement.scrollWidth <= innerWidth,
			),
		);
		await page.click("#reset");
		assert.equal(await page.innerText("#reading1"), "20.000 °C · 1000.00 g");
		assert.equal(await page.inputValue("#profile"), "water@2");
		await page.evaluate(() => {
			for (const [id, value] of Object.entries({ power: 2100, amount: 0.25 })) {
				const input = document.getElementById(id) as HTMLInputElement;
				input.valueAsNumber = value;
				input.dispatchEvent(new Event("input"));
			}
			for (let i = 0; i < 13; i++) document.getElementById("step")?.click();
		});
		assert.equal(await page.innerText("#clock"), "6:17");
		assert(await page.isDisabled("#step"));
		assert(await page.isDisabled("#play"));
		for (const [profile, points] of [
			["water@2", 300],
			["water@1", 299],
		] as const) {
			await page.selectOption("#profile", profile);
			assert.equal(await page.innerText("#net"), "—");
			assert.equal(await page.innerText("#temp"), "—");
			const trace = await page.getAttribute("#curve", "points");
			assert.equal(trace.split(" ").length, points);
		}
		await page.click("#reset");
		assert.equal(await page.innerText("#clock"), "0:00");
		assert.equal(await page.getAttribute("#curve", "points"), "0,85");
		assert.equal(await page.innerText("#mass"), "250 g");
		assert(await page.isEnabled("#step"));
		for (const scene of ["fire", "water", "cloth"]) {
			const cloth = scene === "cloth";
			await page.goto(
				pathToFileURL(resolve("dist", cloth ? "cloth.html" : "elements.html"))
					.href,
			);
			if (cloth) {
				await page.waitForFunction(() =>
					document.querySelector("#tick")?.textContent?.startsWith("TICK"),
				);
				await page.selectOption("#pattern", "cape");
				await page.selectOption("#material", "denim");
				await page.evaluate(() => {
					for (let i = 0; i < 30; i++) document.getElementById("step")?.click();
				});
				assert.equal(await page.textContent("#tick"), "TICK 30");
				assert.match(await page.innerText("#status"), /Pin error 0\.00 mm/);
			} else {
				await opened();
				await page.click("#" + scene);
				assert.equal(await page.innerText("#elapsed"), "0:00");
			}
			const file = dir + "/" + scene + "-" + width;
			const article = page.locator("article");
			// Panels lie over the scene and their text can antialias differently.
			// Compare scene pixels without them and the readings as text.
			const style = ".plate{visibility:hidden}";
			const first = await article.screenshot({ path: file + ".png", style });
			const readings = await page.textContent("header");
			if (cloth) {
				await page.click("#replay");
				await page.waitForFunction(
					() => document.querySelector("#tick")?.textContent === "TICK 30",
				);
			} else await page.click("#reset");
			const repeat = await article.screenshot({ style });
			assert.equal(await page.textContent("header"), readings);
			assert.ok(first.equals(repeat), "Different pixels on repeat: " + scene);
			const renderer = await page.evaluate(() => {
				const gl = document.querySelector("canvas")!.getContext("webgl2")!;
				const ext = gl.getExtension("WEBGL_debug_renderer_info");
				return gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
			});
			const settings = await page.evaluate(() =>
				Object.fromEntries(
					[...document.querySelectorAll("select,input")].map((el) => [
						el.id,
						el instanceof HTMLInputElement && el.type === "checkbox"
							? el.checked
							: (el as HTMLInputElement).value,
					]),
				),
			);
			if (cloth) assert.equal(settings.wire, false);
			await page.click("#play");
			const intervals = await page.evaluate(async () => {
				const ms: number[] = [];
				let last = performance.now();
				for (let n = 0; n < 13; n++) {
					const t = await new Promise<number>((r) => requestAnimationFrame(r));
					if (n) ms.push(t - last);
					last = t;
				}
				return ms;
			});
			if (cloth) assert.equal(settings.wire, false);
			await page.click("#play");
			results.push({
				scene,
				viewport,
				renderer,
				settings,
				tick: cloth ? 30 : 0,
				intervalsMs: intervals,
			});
		}
		assert.deepEqual(errors, []);
		await page.close();
		const motion = await browser.newPage({ viewport, reducedMotion: "reduce" });
		await motion.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
		await motion.clock.pauseAt(new Date("2026-01-01T00:00:05Z"));
		await motion.goto(pathToFileURL(resolve("dist/elements.html")).href);
		// The page opens after its first frame, so a paused clock has to run.
		while (await motion.locator("body[data-loading]").count())
			await motion.clock.runFor(50);
		for (const scene of ["fire", "water"]) {
			await motion.evaluate((id: string) => {
				document.getElementById(id)!.click();
				for (const [key, value] of [
					["power", "5000"],
					["speed", "60"],
				]) {
					const input = document.getElementById(key) as HTMLInputElement;
					input.value = value;
					input.dispatchEvent(new Event("input"));
				}
			}, scene);
			const bounds = await motion.locator("canvas").boundingBox();
			const capture = () =>
				motion.screenshot({
					clip: {
						x: bounds.x + bounds.width / 4,
						y: bounds.y + bounds.height / 3,
						width: bounds.width / 2,
						height: bounds.height / 3,
					},
				});
			const initial = await capture();
			const defaults: string[] = [];
			let reference: unknown[] | undefined;
			for (let run = 0; run < 3; run++) {
				if (run === 2) await motion.locator("#wind").fill("3");
				const trace: unknown[] = [];
				const hashes: string[] = [];
				let previous: Buffer = initial;
				await motion.evaluate(() => {
					document.getElementById("reset")!.click();
					document.getElementById("play")!.click();
				});
				for (let frame = 0; frame < 8; frame++) {
					await motion.clock.fastForward(250);
					const state = await motion.evaluate(() =>
						Reflect.get(document.querySelector("canvas")!, "physicalSnapshot"),
					);
					assert.equal(state.seconds, 15 * (frame + 1));
					assert.equal(state.power, 5000);
					if (scene === "fire")
						assert.equal(state.energy, 5000 * state.seconds);
					else {
						const expected = advance({ kg: 1, c: 20 }, 5000, 20, state.seconds);
						assert.ok(Math.abs(state.c - expected.c) < 1e-9);
						assert.ok(Math.abs(state.kg - expected.kg) < 1e-9);
					}
					trace.push(state);
					const current: Buffer = await capture();
					const label = scene + " " + width + "px at " + state.seconds + "s";
					assert.ok(!previous.equals(current), label + " stalled");
					const hash = createHash("sha256").update(current).digest("hex");
					if (run === 0) defaults.push(hash);
					else
						assert.equal(
							hash === defaults[frame],
							run === 1,
							label + " replay or appearance mismatch",
						);
					hashes.push(hash);
					previous = current;
				}
				if (reference) assert.deepEqual(trace, reference);
				else reference = trace;
				await motion.evaluate(() => document.getElementById("play")!.click());
				assert.equal(await motion.innerText("#elapsed"), "2:00");
				const reading = await motion.innerText("#second");
				if (scene === "fire") assert.equal(reading, "600.0 kJ");
				else {
					assert.equal(await motion.innerText("#first"), "100.0 °C");
					assert.ok(
						Number.parseFloat(reading) < 1000 && Number.parseFloat(reading) > 0,
					);
				}
				assert.ok(!initial.equals(previous), scene + " stayed static");
				motionFrames.push({ scene, width, run, pngSha256: hashes });
				if (run === 0)
					motionChecks.push({ scene, width, reading, seconds: 120, trace });
			}
		}
		const snapshot = (scene: string) =>
			motion.evaluate((id: string) => {
				document.getElementById(id)!.click();
				return Reflect.get(
					document.querySelector("canvas")!,
					"physicalSnapshot",
				);
			}, scene);
		const water = await snapshot("water");
		const fire = await snapshot("fire");
		assert.equal(fire.energy, 600000);
		await motion.evaluate(() => document.getElementById("reset")!.click());
		assert.equal((await snapshot("fire")).energy, 0);
		assert.deepEqual(await snapshot("water"), water);
		await motion.evaluate(() => document.getElementById("reset")!.click());
		assert.equal((await snapshot("water")).seconds, 0);
		assert.equal((await snapshot("fire")).seconds, 0);
		assert.equal(await motion.inputValue("#model"), "water@1");
		assert.equal(await motion.isVisible("#model"), false);
		await snapshot("water");
		await motion.evaluate(() => document.getElementById("play")!.click());
		await motion.clock.fastForward(250);
		assert.equal((await snapshot("water")).seconds, 15);
		await motion.selectOption("#model", "water@2");
		assert.equal((await snapshot("water")).seconds, 0);
		let expected = { kg: 1, c: 20 };
		for (let tick = 1; tick <= 8; tick++) {
			await motion.clock.fastForward(250);
			for (let second = 0; second < 15; second++)
				expected = campfireV2(expected, 5000);
			const actual = await snapshot("water");
			assert.equal(actual.seconds, tick * 15);
			assert.ok(Math.abs(actual.c - expected.c) < 1e-9);
			assert.ok(Math.abs(actual.kg - expected.kg) < 1e-9);
		}
		assert.ok(expected.kg < 1 && expected.kg > 0);
		assert.equal((await snapshot("fire")).seconds, 0);
		await snapshot("water");
		assert.equal(await motion.inputValue("#model"), "water@2");
		await motion.close();
	}
	const report = {
		protocol: "visual-v2",
		commit: execFileSync("git", ["rev-parse", "HEAD"], {
			encoding: "utf8",
		}).trim(),
		browser: browser.version(),
		device: process.platform + "-" + process.arch,
		results,
		motionChecks,
		motionFrames,
	};
	writeFileSync(dir + "/report.json", JSON.stringify(report, null, 2));
	if (baseline !== undefined) {
		assert.match(baseline.commit, /^[0-9a-f]{40}$/);
		for (const key of [
			"protocol",
			"browser",
			"device",
			"motionChecks",
		] as const)
			assert.deepEqual(baseline[key], report[key], key + " mismatch");
		assert.equal(baseline.results.length, results.length);
		for (const [i, row] of results.entries()) {
			for (const key of [
				"scene",
				"viewport",
				"renderer",
				"settings",
				"tick",
			] as const)
				assert.deepEqual(
					baseline.results[i][key],
					row[key],
					row.scene + " " + key,
				);
		}
		const decoder = await browser.newPage();
		const differences = [];
		for (const { scene, viewport } of results) {
			const file = scene + "-" + viewport.width + ".png";
			const images = [dirname(process.env.VISUAL_BASELINE!), dir].map(
				(folder) => readFileSync(resolve(folder, file)).toString("base64"),
			);
			const counts = await decoder.evaluate(async (pngs: string[]) => {
				const canvas = document.createElement("canvas");
				const ctx = canvas.getContext("2d")!;
				const data = [];
				for (const png of pngs) {
					const image = new Image();
					image.src = "data:image/png;base64," + png;
					await image.decode();
					if (
						data.length &&
						(image.width !== canvas.width || image.height !== canvas.height)
					)
						throw Error("Capture dimensions differ");
					canvas.width = image.width;
					canvas.height = image.height;
					ctx.drawImage(image, 0, 0);
					data.push(
						new Uint32Array(
							ctx.getImageData(0, 0, image.width, image.height).data.buffer,
						),
					);
				}
				let changed = 0;
				for (let i = 0; i < data[0].length; i++)
					if (data[0][i] !== data[1][i]) changed++;
				return { changed, pixels: data[0].length };
			}, images);
			differences.push({ file, ...counts });
		}
		await decoder.close();
		writeFileSync(
			dir + "/comparison.json",
			JSON.stringify(
				{
					protocol: report.protocol,
					baseline: baseline.commit,
					candidate: report.commit,
					browser: report.browser,
					device: report.device,
					renderer: results[0].renderer,
					differences,
				},
				null,
				2,
			) + "\n",
		);
		console.log("Matched visual inputs", baseline.commit, report.commit);
	}
	console.log("Repeat captures passed", results.length);
} finally {
	await browser.close();
}
