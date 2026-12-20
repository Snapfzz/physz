import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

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
try {
	for (const width of [375, 1280]) {
		const viewport = { width, height: width === 375 ? 812 : 800 };
		const page = await browser.newPage({ viewport, reducedMotion: "reduce" });
		const errors: string[] = [];
		page.on("pageerror", (error: Error) => errors.push(error.message));
		page.setDefaultTimeout(8000);
		for (const scene of ["fire", "water", "cloth"]) {
			const cloth = scene === "cloth";
			await page.goto(
				pathToFileURL(resolve("dist", cloth ? "cloth.html" : "elements.html"))
					.href,
			);
			if (cloth) {
				await page.selectOption("#pattern", "cape");
				await page.selectOption("#material", "denim");
				await page.evaluate(() => {
					for (let i = 0; i < 30; i++) document.getElementById("step")?.click();
				});
				assert.equal(await page.innerText("#tick"), "TICK 30");
			} else {
				await page.click("#" + scene);
				assert.equal(await page.innerText("#elapsed"), "0:00");
			}
			const file = dir + "/" + scene + "-" + width;
			const article = page.locator("article");
			const first = await article.screenshot({ path: file + ".png" });
			if (cloth) {
				await page.click("#replay");
				await page.waitForFunction(
					() => document.querySelector("#tick")?.textContent === "TICK 30",
				);
			} else await page.click("#reset");
			const repeat = await article.screenshot();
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
						(el as HTMLInputElement).value,
					]),
				),
			);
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
	}
	writeFileSync(
		dir + "/report.json",
		JSON.stringify(
			{
				protocol: "visual-v1",
				commit: execFileSync("git", ["rev-parse", "HEAD"], {
					encoding: "utf8",
				}).trim(),
				browser: browser.version(),
				device: process.platform + "-" + process.arch,
				results,
			},
			null,
			2,
		),
	);
	console.log("Repeat captures passed", results.length);
} finally {
	await browser.close();
}
