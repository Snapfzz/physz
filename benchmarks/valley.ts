import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { createValley } from "../packages/playground/world.ts";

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
	if ((await page.locator("#focus option").count()) === 8) {
		await page.selectOption("#focus", { index: 7 });
		await page.waitForTimeout(350);
		await page.screenshot({ path: "dist/birch.png" });
		await page.mouse.move(440, 330);
		await page.mouse.wheel(0, -1700);
		await page.waitForTimeout(400);
		await page.screenshot({ path: "dist/leaves.png" });
		await page.selectOption("#focus", { index: 0 });
	}
	assert.deepEqual(
		await page
			.locator("#scenes a")
			.evaluateAll((links: Element[]) =>
				links.map((link) => link.getAttribute("href")),
			),
		[
			"world",
			"playground",
			"elements",
			"cloth",
			"forest",
			"throw",
			"boxing",
		].map((name) => name + ".html"),
	);
	assert.equal(await page.locator("#download").count(), offline ? 0 : 1);
	await page.click("#details");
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
		"viewer.ts",
		"plunge.ts",
	]);
	assert.deepEqual(
		await page.evaluate(() =>
			Object.keys(
				JSON.parse(document.getElementById("snapshot")!.textContent!),
			),
		),
		["world.ts", "viewer.ts", "plunge.ts"],
	);
	const source = JSON.parse(await page.locator("#snapshot").textContent());
	for (const name of ["world.ts", "viewer.ts", "plunge.ts"])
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
	await page.selectOption("#files", "plunge.ts");
	assert.equal(await page.inputValue("#files"), "plunge.ts");
	await page.waitForSelector(".view-lines .view-line");
	await page.screenshot({ path: "dist/audit.png" });
	await page.click("#source .gz-dialog__close");
	// Escape returns to the scene and hands focus back to the opener.
	await page.focus("#close");
	await page.keyboard.press("Escape");
	assert.equal(await page.isVisible("#about"), false);
	assert.equal(
		await page.evaluate(() => document.activeElement?.id),
		"details",
	);
	for (const index of [1, 2, 3, 4, 6, 0]) {
		await page.selectOption("#focus", { index });
		await page.waitForTimeout(320);
		await page.screenshot({ path: "dist/cam" + index + ".png" });
	}
	await page.selectOption("#focus", { index: 1 });
	const sampleWorld = createValley();
	try {
		const { frame } = sampleWorld.step({
			wind: 1.5,
			rain: 60,
			heat: 3200,
			actions: [],
		});
		const { arrivals } = frame.state.lake as { arrivals: number[] };
		const expectedPoints = [];
		for (let at = 6; at < arrivals.length; at += 8)
			expectedPoints.push(...arrivals.slice(at, at + 3).map(Math.fround));
		assert.equal(expectedPoints.length, 192);
		const diagnostic = await page.evaluate(async () => {
			const gl = WebGL2RenderingContext.prototype;
			const { drawArrays } = gl;
			let points: number[] = [];
			let draws = 0;
			const capture = async () => {
				draws = 0;
				await new Promise<void>((resolve) =>
					requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
				);
				return draws > 0;
			};
			try {
				gl.drawArrays = new Proxy(drawArrays, {
					apply(target, self, args) {
						if (args[0] === gl.POINTS && args[2] === 64) {
							draws++;
							const ctx: WebGL2RenderingContext = self;
							const index = ctx.getAttribLocation(
								ctx.getParameter(gl.CURRENT_PROGRAM),
								"position",
							);
							const buffer = ctx.getVertexAttrib(
								index,
								gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING,
							);
							const before = ctx.getParameter(gl.COPY_READ_BUFFER_BINDING);
							const data = new Float32Array(192);
							ctx.bindBuffer(gl.COPY_READ_BUFFER, buffer);
							try {
								ctx.getBufferSubData(gl.COPY_READ_BUFFER, 0, data);
							} finally {
								ctx.bindBuffer(gl.COPY_READ_BUFFER, before);
							}
							points = Array.from(data);
						}
						return Reflect.apply(target, self, args);
					},
				});
				const mode = document.querySelector<HTMLSelectElement>("#view")!;
				const rain = document.querySelector<HTMLInputElement>("#rain")!;
				const step = document.getElementById("step")!;
				rain.value = "60";
				step.click();
				const cinematic = await capture();
				mode.value = "Contact";
				mode.dispatchEvent(new Event("change"));
				const wet = await capture();
				rain.value = "0";
				step.click();
				const dry = await capture();
				return { points, cinematic, wet, dry };
			} finally {
				gl.drawArrays = drawArrays;
			}
		});
		assert.deepEqual(diagnostic, {
			points: expectedPoints,
			cinematic: false,
			wet: true,
			dry: false,
		});
	} finally {
		sampleWorld.dispose();
	}
	await page.selectOption("#view", "Cinematic");
	await page.click("#reset");
	await page.selectOption("#focus", { index: 6 });
	await page.screenshot({ path: "dist/runoff-dry.png" });
	await page.evaluate(() => {
		(document.getElementById("rain") as HTMLInputElement).value = "90";
		for (let i = 0; i < 600; i++) document.getElementById("step")!.click();
	});
	assert.match(await page.innerText("#soilOut"), /12% · 0\.147 mm film/);
	await page.screenshot({ path: "dist/runoff.png" });
	for (const [steps, name, reading] of [
		[300, "draining", "18% · 0.095 mm film · 0.0041 L/s"],
		[900, "retained", "30% · 0.000 mm film · 0.0000 L/s"],
	] as const) {
		await page.evaluate((count: number) => {
			const rain = document.getElementById("rain") as HTMLInputElement;
			rain.value = "0";
			rain.dispatchEvent(new Event("input"));
			for (let i = 0; i < count; i++) document.getElementById("step")!.click();
		}, steps);
		assert.equal(await page.innerText("#soilOut"), reading);
		await page.screenshot({ path: `dist/runoff-${name}.png` });
	}
	await page.click("#reset");
	await page.selectOption("#focus", { index: 0 });
	await page.evaluate(() => {
		const click = (id: string) => document.getElementById(id)!.click();
		const rain = document.getElementById("rain") as HTMLInputElement;
		rain.value = "60";
		for (const id of ["throw", "drop", "hit", "gust"]) click(id);
		for (let i = 0; i < 15; i++) click("step");
	});
	const snapshot = () =>
		page.locator(".panel,#results,#clock,#soilOut").allTextContents();
	const first = await snapshot();
	assert.match(await page.innerText("#soilOut"), /0\.002 mm film/);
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
	// Fail precisely at frame publication after both private handles advanced.
	// Keep fault injection in the browser test, outside the shipped SDK.
	const recovered = await page.evaluate(() => {
		const click = (id: string) => document.getElementById(id)!.click();
		const rain = document.getElementById("rain") as HTMLInputElement;
		rain.value = "60";
		const freeze = Object.freeze;
		let injected = false;
		try {
			Object.freeze = new Proxy(freeze, {
				apply(target, self, args) {
					const candidate = args[0];
					if (
						!injected &&
						candidate?.tick === 16 &&
						candidate.state?.motion?.point &&
						Array.isArray(candidate.events)
					) {
						injected = true;
						throw Error("Injected publication fault");
					}
					return Reflect.apply(target, self, args);
				},
			});
			click("throw");
			click("hit");
			click("step");
		} finally {
			Object.freeze = freeze;
		}
		return injected;
	});
	assert.equal(recovered, true);
	assert.match(await page.textContent("#error"), /Fault in commit at tick 16/);
	assert.deepEqual(await snapshot(), first);
	const consistent = await page.evaluate(() => {
		const click = (id: string) => document.getElementById(id)!.click();
		const frames: string[] = [];
		const freeze = Object.freeze;
		try {
			Object.freeze = new Proxy(freeze, {
				apply(target, self, args) {
					const candidate = args[0];
					if (
						candidate?.tick === 16 &&
						candidate.state?.motion?.point &&
						Array.isArray(candidate.events)
					)
						frames.push(JSON.stringify(candidate));
					return Reflect.apply(target, self, args);
				},
			});
			click("step");
			click("replay");
			for (let i = 0; i < 16; i++) click("step");
		} finally {
			Object.freeze = freeze;
		}
		return frames.length === 2 && frames[0] === frames[1];
	});
	assert.equal(
		consistent,
		true,
		"Recovered frame differs from uninterrupted replay",
	);
	assert.equal(await page.textContent("#error"), "");
	assert.match((await snapshot()).join(" "), /TICK 16 /);
	const actions = ["throw", "drop", "hit", "gust"];
	const rainRates = [0, 0, 60, 60, 90, 90, 0, 0, 30, 30, 0, 0];
	const reference = createValley();
	const expected: string[] = [];
	try {
		for (let i = 0; i < 12; i++)
			expected.push(
				JSON.stringify(
					reference.step({
						rain: rainRates[i],
						wind: 1.5,
						heat: 3200,
						actions: i === 0 ? actions : [],
					}).frame,
				),
			);
	} finally {
		reference.dispose();
	}
	await page.addInitScript(() => {
		let callbacks: FrameRequestCallback[] = [];
		window.requestAnimationFrame = (callback) => callbacks.push(callback);
		Object.assign(window, {
			driveFrame: (now: number) => {
				const batch = callbacks;
				callbacks = [];
				for (const callback of batch) callback(now);
			},
		});
	});
	await page.reload();
	// The page opens after its first frame, so drive frames until then.
	await page.waitForFunction(
		() => {
			(window as unknown as { driveFrame: (ms: number) => void }).driveFrame(0);
			return !("loading" in document.body.dataset);
		},
		null,
		{ polling: 50 },
	);
	for (const rate of [30, 60, 120]) {
		const frames: string[] = await page.evaluate(
			({
				rate,
				actions,
				rainRates,
			}: {
				rate: number;
				actions: string[];
				rainRates: number[];
			}) => {
				const drive = (
					window as unknown as { driveFrame: (ms: number) => void }
				).driveFrame;
				const click = (id: string) => document.getElementById(id)!.click();
				click("reset");
				const start = rate * 1000;
				drive(start);
				const rain = document.getElementById("rain") as HTMLInputElement;
				const frames: string[] = [];
				const freeze = Object.freeze;
				try {
					Object.freeze = new Proxy(freeze, {
						apply(target, self, args) {
							const candidate = args[0];
							if (
								candidate?.state?.motion?.point &&
								Array.isArray(candidate.events)
							)
								frames.push(JSON.stringify(candidate));
							return Reflect.apply(target, self, args);
						},
					});
					for (const action of actions) click(action);
					for (let i = 1; i <= rate / 5; i++) {
						rain.value = String(rainRates[frames.length]);
						drive(start + (i * 1000) / rate);
						if (frames.length !== Math.floor((i * 60) / rate))
							throw Error(
								"Tick count mismatch on render " + i + " at " + rate + " fps",
							);
					}
				} finally {
					Object.freeze = freeze;
				}
				return frames;
			},
			{ rate, actions, rainRates },
		);
		assert.equal(frames.length, expected.length, "ticks at " + rate + " fps");
		for (const [i, frame] of frames.entries())
			assert.ok(
				frame === expected[i],
				"frame mismatch at " + rate + " fps, tick " + (i + 1),
			);
		console.log(rate, "fps matched", frames.length, "headless frames");
	}
	assert.deepEqual(errors, []);
} finally {
	await browser.close();
}
