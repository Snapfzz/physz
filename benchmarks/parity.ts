import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { initializeThermal } from "../dist/sdk/runtime.js";
import { advance } from "../packages/playground/model.ts";
import { pairStep } from "./thermal.ts";

type Scenario = { id: string; units: string[]; inputs: number[] };
const scenarios: Scenario[] = [
	{ id: "pair-connected", units: ["K", "K"], inputs: Array(300).fill(10) },
	{
		id: "pair-reconnect",
		units: ["K", "K"],
		inputs: Array.from({ length: 300 }, (_, i) =>
			i >= 119 && i < 179 ? 0 : 10,
		),
	},
	{
		id: "pair-v1",
		units: ["K", "K"],
		inputs: Array.from({ length: 300 }, (_, i) => (i < 119 ? 10 : 0)),
	},
	{
		id: "campfire-v1",
		units: ["°C", "kg"],
		inputs: Array.from({ length: 900 }, (_, i) =>
			i < 210 ? 2400 : i < 270 ? 0 : 5000,
		),
	},
];

scenarios.push({ ...scenarios[3], id: "campfire-v2" });
const thermal = await initializeThermal();
function reference({ id, inputs }: Scenario) {
	const pair = new Float64Array([350, 250]);
	let water = { kg: 1, c: 20 };
	return inputs.flatMap((value) => {
		if (id.startsWith("pair-")) {
			pairStep(100, 100, value, 1 / 60)(pair);
			return [...pair];
		}
		water =
			id === "campfire-v2"
				? thermal.sample(water, value, 20, 1, "water@2")
				: advance(water, value, 20, 1);
		return [water.c, water.kg];
	});
}

const run = (file: string, args: string[], opts: { input?: string } = {}) =>
	execFileSync(file, args, { encoding: "utf8", timeout: 120000, ...opts });
type Bridge = {
	initSync(options: { module: Uint8Array }): void;
	replay(id: string, inputs: Float64Array): Float64Array;
};
function tracePage(bridge: Bridge, encoded: string, cases: Scenario[]) {
	bridge.initSync({
		module: Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)),
	});
	document.body.textContent = JSON.stringify(
		cases.map((s) =>
			Array.from(bridge.replay(s.id, new Float64Array(s.inputs))),
		),
	);
}
function browserTraces(dir: string) {
	const chrome =
		process.env.CHROME_BIN ||
		(process.platform === "darwin"
			? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
			: "chromium");
	const glue = readFileSync(join(dir, "bridge.js"), "utf8");
	const wasm = readFileSync(join(dir, "bridge_bg.wasm"), "base64");
	const page = join(dir, "trace.html");
	writeFileSync(
		page,
		`<!doctype html><body><script>${glue}
    ;(${tracePage.toString()})(wasm_bindgen,'${wasm}',${JSON.stringify(scenarios)})
  </script>`,
	);
	const dom = run(chrome, [
		"--headless",
		"--disable-background-networking",
		"--no-first-run",
		"--user-data-dir=" + join(dir, "profile"),
		"--dump-dom",
		pathToFileURL(page).href,
	]);
	return JSON.parse(dom.match(/<body>(\[.*\])<\/body>/)?.[1] ?? "null");
}

const report: {
	schemaVersion?: number;
	protocol?: string;
	verdict: string;
	rows: { verdict: string; [key: string]: string | number }[];
	reason?: string;
	scenarios: Scenario[];
} = { schemaVersion: 1, verdict: "incomplete", scenarios, rows: [] };
const dir = mkdtempSync(join(tmpdir(), "physz-"));
try {
	run("cargo", [
		"build",
		"--locked",
		"--release",
		"-p",
		"physz-replay",
		"--bin",
		"physz-replay",
	]);
	run("cargo", [
		"build",
		"--locked",
		"--release",
		"-p",
		"physz-replay",
		"--lib",
		"--target",
		"wasm32-unknown-unknown",
	]);
	const target = process.env.CARGO_TARGET_DIR || "target";
	run("wasm-bindgen", [
		join(target, "wasm32-unknown-unknown/release/physz_replay.wasm"),
		"--target",
		"no-modules",
		"--out-name",
		"bridge",
		"--out-dir",
		dir,
	]);
	const wasm = browserTraces(dir);
	for (const [s, scenario] of scenarios.entries()) {
		const { id, inputs, units } = scenario;
		const expected = reference(scenario);
		const native = JSON.parse(
			run(join(target, "release/physz-replay"), [id], {
				input: inputs.join("\n"),
			}),
		);
		for (const [backend, trace] of [
			["native", native],
			["browser-wasm", wasm?.[s]],
		]) {
			if (!Array.isArray(trace) || trace.length !== expected.length)
				throw Error("Missing trace for " + backend + " " + id);
			for (const [i, measured] of trace.entries()) {
				if (!Number.isFinite(measured) || !Number.isFinite(expected[i]))
					throw Error("Missing numeric value");
				const tolerance = 1e-9 + 1e-12 * Math.abs(expected[i]);
				const error = Math.abs(measured - expected[i]);
				report.rows.push({
					id,
					target: backend,
					tick: 1 + Math.floor(i / 2),
					channel: i % 2,
					unit: units[i % 2],
					expected: expected[i],
					measured,
					error,
					tolerance,
					verdict: error <= tolerance ? "pass" : "fail",
				});
			}
		}
	}
	const first = report.rows.find((row) => row.verdict === "fail");
	report.verdict = first ? "fail" : "pass";
	if (first) console.error("First mismatch", first);
} catch (error) {
	report.reason = String(error);
	console.error(report.reason);
} finally {
	rmSync(dir, { recursive: true, force: true });
	writeFileSync("benchmarks/parity-latest.json", JSON.stringify(report) + "\n");
}
console.log("Parity", report.verdict, report.rows.length, "comparisons");
if (report.verdict !== "pass") process.exitCode = 1;
