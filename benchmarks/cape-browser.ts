import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const host = process.env.PLAYWRIGHT_HOST;
if (!host) throw Error("Set PLAYWRIGHT_HOST");
const { chromium } = createRequire(resolve(host, "package.json"))("playwright");
const browser = await chromium.launch({
	channel: "chrome",
	args: ["--enable-unsafe-swiftshader"],
});
try {
	for (const width of [375, 1280]) {
		const page = await browser.newPage({
			viewport: { width, height: 900 },
			reducedMotion: "reduce",
		});
		const errors: string[] = [];
		page.on("pageerror", (e: Error) => errors.push(e.message));
		// A shader that does not compile only shows here.
		page.on("console", (m: { type(): string; text(): string }) => {
			if (m.type() === "error") errors.push(m.text().slice(0, 450));
		});
		await page.goto(pathToFileURL(resolve("dist/cloth.html")).href);
		await page.waitForFunction(
			() => document.querySelector("#tick")?.textContent?.startsWith("TICK"),
			null,
			{ polling: 100 },
		);
		await page.selectOption("#pattern", "cape");
		await page.selectOption("#material", "denim");
		assert.equal(await page.innerText("#count"), "210");
		const result = await page.evaluate(async () => {
			const canvas = document.querySelector("canvas")!;
			const gl = canvas.getContext("webgl2")!;
			const ext = gl.getExtension("WEBGL_debug_renderer_info");
			const renderer = gl.getParameter(
				ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER,
			);
			const controls = Object.fromEntries(
				[
					...document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
						"select,input",
					),
				].map((el) => [
					el.id,
					el instanceof HTMLInputElement && el.type === "checkbox"
						? el.checked
						: el.value,
				]),
			);
			const label = document.getElementById("tick")!;
			const tick = () => Number(label.textContent!.split(" ")[1]);
			const play = document.getElementById("play")!;
			const next = () =>
				new Promise<number>((done) => requestAnimationFrame(done));
			const observer = new MutationObserver((changes) => {
				writes += changes.length;
			});
			let writes = 0;
			observer.observe(label, {
				childList: true,
				subtree: true,
				characterData: true,
			});
			play.click();
			for (let i = 0; i < 60; i++) await next();
			let previous = await next(),
				before = tick();
			const samples = [];
			for (let i = 0; i < 240; i++) {
				writes = 0;
				const now = await next(),
					after = tick();
				if (document.hidden || gl.isContextLost())
					throw Error("Interrupted browser run");
				samples.push([now - previous, after - before, writes]);
				previous = now;
				before = after;
			}
			observer.disconnect();
			play.click();
			return {
				controls,
				renderer,
				buffer: [canvas.width, canvas.height],
				samples,
			};
		});
		assert.equal(errors.length, 0, errors.join("\n"));
		const rows: number[][] = result.samples;
		const times = rows.map((r) => r[0]).sort((a, b) => a - b);
		const sum = (i: number) => rows.reduce((a, r) => a + r[i], 0);
		assert.ok(
			times[0] > 0 &&
				sum(1) > 0 &&
				rows.every(
					([, ticks, writes]) =>
						Number.isInteger(ticks) &&
						ticks >= 0 &&
						ticks <= 6 &&
						writes === Number(ticks > 0),
				),
		);
		console.log(
			JSON.stringify({
				protocol: "cape-browser-v1",
				sha: execFileSync("git", ["rev-parse", "HEAD"], {
					encoding: "utf8",
				}).trim(),
				browser: browser.version(),
				device: process.platform + "-" + process.arch,
				width,
				height: 900,
				p95Ms: times[227],
				ticksPerSecond: (1000 * sum(1)) / sum(0),
				updates: sum(2),
				advancingFrames: rows.filter((r) => r[1] > 0).length,
				...result,
			}),
		);
		await page.close();
		const burst = await browser.newPage({
			viewport: { width, height: 900 },
			reducedMotion: "reduce",
		});
		burst.on("pageerror", (e: Error) => errors.push(e.message));
		// A shader that does not compile only shows here.
		burst.on("console", (m: { type(): string; text(): string }) => {
			if (m.type() === "error") errors.push(m.text().slice(0, 450));
		});
		await burst.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
		await burst.clock.pauseAt(new Date("2026-01-01T00:00:05Z"));
		// The page opens after its first frame, so a paused clock has to run.
		const opened = async () => {
			while (await burst.locator("body[data-loading]").count())
				await burst.clock.runFor(50);
		};
		await burst.goto(pathToFileURL(resolve("dist/cloth.html")).href);
		await opened();
		await burst.selectOption("#pattern", "cape");
		await burst.selectOption("#material", "denim");
		await burst.clock.fastForward(50);
		const click = (id: string) =>
			burst.evaluate(
				(key: string) => document.getElementById(key)!.click(),
				id,
			);
		const capture = async () => {
			const clip = await burst.locator("canvas").boundingBox();
			// Scene pixels without the panels over them. Readings compare as text.
			const style = ".plate{visibility:hidden}";
			return burst.screenshot({ clip, style });
		};
		for (const ticks of [4, 6]) {
			await click("reset");
			for (let i = 0; i < ticks; i++) await click("step");
			const expected = await capture();
			const readings = await burst.textContent("header");
			await click("replay");
			await burst.evaluate(() => {
				const observer = new MutationObserver((records) => {
					document.body.dataset.updates = String(
						Number(document.body.dataset.updates) + records.length,
					);
				});
				document.body.dataset.updates = "0";
				observer.observe(document.getElementById("tick")!, { childList: true });
			});
			await burst.clock.fastForward(100);
			assert.equal(await burst.textContent("#tick"), "TICK " + ticks);
			assert.equal(await burst.innerText("#play"), "Play");
			assert.equal(await burst.getAttribute("body", "data-updates"), "1");
			assert.equal(await burst.textContent("header"), readings);
			assert.ok(
				expected.equals(await capture()),
				"catch-up canvas differs from single stepping",
			);
			await burst.reload();
			await opened();
			await burst.selectOption("#pattern", "cape");
			await burst.selectOption("#material", "denim");
			await burst.clock.fastForward(50);
		}
		assert.equal(errors.length, 0, errors.join("\n"));
		await burst.close();
	}
} finally {
	await browser.close();
}
