import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
	const offline = process.env.PHYSZ_OFFLINE_DIR;
	if (offline) await page.context().setOffline(true);
	await page.goto(
		pathToFileURL(
			offline ? resolve(offline, "index.html") : resolve("dist/world.html"),
		).href,
	);
	await page.waitForFunction(
		() => document.querySelector("#live")?.textContent === "PAUSED",
		null,
		{ timeout: 12000 },
	);
	await page.screenshot({ path: "dist/overview.png" });
	if ((await page.locator("#focus option").count()) === 7) {
		await page.selectOption("#focus", { index: 6 });
		await page.waitForTimeout(350);
		await page.screenshot({ path: "dist/birch.png" });
		await page.mouse.move(440, 330);
		await page.mouse.wheel(0, -1700);
		await page.waitForTimeout(400);
		await page.screenshot({ path: "dist/leaves.png" });
		await page.selectOption("#focus", { index: 0 });
	}
	assert.equal(await page.locator("#download").count(), offline ? 0 : 1);
	await page.click("#models summary");
	await page.screenshot({ path: "dist/references.png", fullPage: true });
	for (const link of await page.locator("#models a").all()) {
		const path = await link.getAttribute("href");
		const pending = page.waitForEvent("download", { timeout: 5000 });
		await link.click();
		const file = await pending;
		assert.equal(file.suggestedFilename(), path.split("/").pop());
		assert.equal(await file.failure(), null);
		assert.deepEqual(
			readFileSync(await file.path()),
			readFileSync(
				path === "models/birch.glb"
					? "dist/birch.glb"
					: resolve("packages/playground", path),
			),
		);
	}
	await page.click("#models summary");
	await page.click("#audit");
	await page.waitForSelector("#editor .monaco-editor");
	assert.equal(await page.inputValue("#files"), "world.ts");
	assert.match(
		await page.locator("#snapshot").textContent(),
		/@snapfzz\/physz/,
	);
	assert.deepEqual(await page.locator("#files option").allTextContents(), [
		"world.ts",
		"guided-bed.ts",
	]);
	assert.deepEqual(
		await page.evaluate(() =>
			Object.keys(
				JSON.parse(document.getElementById("snapshot")!.textContent!),
			),
		),
		["world.ts", "guided-bed.ts"],
	);
	const source = JSON.parse(await page.locator("#snapshot").textContent());
	for (const name of ["world.ts", "guided-bed.ts"])
		assert.equal(
			source[name],
			readFileSync("packages/playground/" + name, "utf8"),
		);
	const jumps = page.locator("#jump option");
	assert.equal(await jumps.count(), 8);
	for (const item of await jumps.all()) {
		const target = await item.getAttribute("value");
		assert.ok(target && source["world.ts"].includes(target), target);
	}
	await page.screenshot({ path: "dist/imports.png" });
	await page.selectOption("#jump", { label: "Simulation step" });
	await page.waitForFunction(() =>
		document.querySelector(".view-lines")?.textContent?.includes("app.step()"),
	);
	await page.screenshot({ path: "dist/step.png" });
	await page.selectOption("#files", "guided-bed.ts");
	assert.equal(await page.inputValue("#files"), "guided-bed.ts");
	await page.waitForSelector(".view-lines .view-line");
	await page.screenshot({ path: "dist/audit.png" });
	await page.click("#source button");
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
	await page.evaluate(() => {
		const rain = document.getElementById("rain") as HTMLInputElement;
		rain.min = "-60";
		rain.value = "-60";
		document.getElementById("step")!.click();
	});
	assert.ok(await page.textContent("#error"));
	assert.deepEqual(await snapshot(), first);
	await page.click("#replay");
	await page.waitForFunction(
		() => document.querySelector("#live")?.textContent === "PAUSED",
	);
	assert.equal(await page.textContent("#error"), "");
	assert.deepEqual(await snapshot(), first);
	assert.deepEqual(errors, []);
} finally {
	await browser.close();
}
