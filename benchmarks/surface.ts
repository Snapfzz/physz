import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(
	resolve(process.env.PLAYWRIGHT_HOST!, "package.json"),
);
const browser = await require("playwright").chromium.launch({
	channel: "chrome",
	args: ["--enable-unsafe-swiftshader"],
});
try {
	for (const demo of ["boxing", "throw"]) {
		const page = await browser.newPage({
			viewport: { width: 960, height: 640 },
		});
		const errors: string[] = [];
		page.on("pageerror", (e: Error) => errors.push(e.message));
		// A shader that does not compile only shows here.
		page.on("console", (m: { type(): string; text(): string }) => {
			if (m.type() === "error") errors.push(m.text().slice(0, 450));
		});
		await page.addInitScript(() => {
			let now = 0;
			const queue = new Map<number, FrameRequestCallback>();
			let id = 0;
			performance.now = () => now;
			window.requestAnimationFrame = (fn) => {
				queue.set(++id, fn);
				return id;
			};
			window.cancelAnimationFrame = (n) => {
				queue.delete(n);
			};
			Reflect.set(window, "frame", (ms: number) => {
				now += ms;
				const callbacks = [...queue.values()];
				queue.clear();
				for (const fn of callbacks) fn(now);
			});
		});
		await page.goto(pathToFileURL(resolve("dist/" + demo + ".html")).href);
		// The page opens after its first frame, so drive frames until then.
		await page.waitForFunction(
			() => {
				Reflect.get(window, "frame")(0);
				return !("loading" in document.body.dataset);
			},
			undefined,
			{ polling: 100, timeout: 10000 },
		);
		const result = await page.evaluate((name: string) => {
			const frame = Reflect.get(window, "frame");
			const canvas = document.querySelector("canvas")!;
			const skin = document.querySelector<HTMLInputElement>(
				name === "boxing" ? "#skin" : "#dent",
			)!;
			document.querySelector<HTMLInputElement>("#slow")!.checked = false;
			skin.checked = true;
			frame(0);
			if (name === "boxing") {
				document.querySelector<HTMLButtonElement>("#action")!.click();
				frame(100);
				frame(100);
			} else {
				window.dispatchEvent(new KeyboardEvent("keydown", { code: "Space" }));
				frame(900);
				window.dispatchEvent(new KeyboardEvent("keyup", { code: "Space" }));
				for (let i = 0; i < 5; i++) frame(500);
				document.querySelector<HTMLButtonElement>("#view")!.click();
			}
			const capture = () => {
				frame(0);
				return canvas.toDataURL();
			};
			const on = capture();
			skin.click();
			const off = capture();
			skin.click();
			const restored = capture();
			return {
				on,
				off,
				restored,
				reading: document.querySelector(
					name === "boxing" ? "#read" : "#reading",
				)?.textContent,
			};
		}, demo);
		assert.deepEqual(errors, []);
		for (const key of ["on", "off", "restored"])
			writeFileSync(
				"dist/" + demo + "-" + key + ".png",
				Buffer.from(result[key].split(",")[1], "base64"),
			);
		console.log(
			demo,
			browser.version(),
			result.reading,
			result.on.length,
			result.off.length,
			result.on === result.restored,
		);
		assert.ok(result.on !== result.off && result.on === result.restored);
		await page.close();
	}
} finally {
	await browser.close();
}
