import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { chromium } = createRequire(
	resolve(process.env.PLAYWRIGHT_HOST!, "package.json"),
)("playwright");
const browser = await chromium.launch({
	channel: "chrome",
	args: ["--enable-unsafe-swiftshader"],
});
try {
	const page = await browser.newPage({
		viewport: { width: 1200, height: 800 },
		reducedMotion: "reduce",
	});
	const errors: string[] = [];
	page.on("pageerror", (e: Error) => {
		console.log(e.message);
		errors.push(e.message);
	});
	page.on("console", (m: { type(): string; text(): string }) => {
		if (m.type() === "error") {
			console.log(m.text().slice(0, 450));
			errors.push(m.text());
		}
	});
	await page.goto(pathToFileURL(resolve("dist/world.html")).href);
	await page.waitForFunction(
		() => document.querySelector("#live")?.textContent === "PAUSED",
		null,
		{ timeout: 12000 },
	);
	await page.screenshot({ path: "dist/overview.png" });
	for (const index of [1, 2, 3, 4, 0]) {
		await page.selectOption("#focus", { index });
		await page.waitForTimeout(320);
		await page.screenshot({ path: "dist/cam" + index + ".png" });
	}
	await page.evaluate(() => {
		const click = (id: string) => document.getElementById(id)!.click();
		const rain = document.getElementById("rain") as HTMLInputElement;
		rain.value = "60";
		for (const id of ["throw", "drop", "hit", "gust"]) click(id);
		for (let i = 0; i < 15; i++) click("step");
	});
	const snapshot = () =>
		page.locator(".panel,#results,#clock").allTextContents();
	const first = await snapshot();
	console.log(first);
	await page.click("#replay");
	await page.waitForFunction(
		() => document.querySelector("#live")?.textContent === "PAUSED",
	);
	assert.deepEqual(await snapshot(), first);
	for (const view of ["Contact", "Normals", "Wireframe", "Cinematic"])
		await page.selectOption("#view", view);
	assert.deepEqual(await snapshot(), first);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.screenshot({ path: "dist/mobile.png", fullPage: true });
	assert.deepEqual(errors, []);
} finally {
	await browser.close();
}
