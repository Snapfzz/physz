// The forest gives the same bits in WebAssembly as in Rust and C, and one second
// of it stays near the 20 ms of UNIVERSE.md. Run after `bun run sdk`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Forest } from "../dist/sdk/forest.js";

const text = readFileSync("packages/replay/universes/forest-0.1.json", "utf8");
const pass = (f: Forest, ticks: number) => {
	const from = performance.now();
	f.pass(ticks);
	return (10 * (performance.now() - from)) / ticks;
};
// The script of packages/replay/tests/forest.rs.
const f = Forest.open(text);
f.pass(300);
f.act("rain", Float64Array.of(60));
f.pass(900);
f.act("dig", Float64Array.of(100, 90, 5, 0.9));
f.act("rain", Float64Array.of(0));
f.pass(300);
let hash = 0xcbf29ce484222325n;
for (const byte of f.save())
	hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
assert.equal(
	hash.toString(16).padStart(16, "0"),
	readFileSync("benchmarks/fixtures/forest-v0.1.txt", "utf8").trim(),
);
const dry = pass(f, 600);
f.act("rain", Float64Array.of(100));
f.pass(1200);
const wet = pass(f, 600);
console.log(
	`Forest: same bits in WASM. One second costs ${dry.toFixed(1)} ms dry, ${wet.toFixed(1)} ms in 100 mm/h`,
);
assert(wet < 40, "Twice the limit of UNIVERSE.md, even on a shared machine");
