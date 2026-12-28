// The forest gives the same bits in WebAssembly as in Rust and C, and one second
// of it stays near the 20 ms of UNIVERSE.md. Run after `bun run sdk`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Forest } from "../dist/sdk/forest.js";

const read = (file: string) => readFileSync(file, "utf8");
const universe = (version: string) =>
	Forest.open(read(`packages/replay/universes/forest-${version}.json`));
const same = (f: Forest, version: string) => {
	let hash = 0xcbf29ce484222325n;
	for (const byte of f.save())
		hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n);
	assert.equal(
		hash.toString(16).padStart(16, "0"),
		read(`benchmarks/fixtures/forest-v${version}.txt`).trim(),
	);
};
const pass = (f: Forest, ticks: number) => {
	const from = performance.now();
	f.pass(ticks);
	return (10 * (performance.now() - from)) / ticks;
};
// The script of packages/replay/tests/forest.rs.
const f = universe("0.1");
f.pass(300);
f.act("rain", Float64Array.of(60));
f.pass(900);
f.act("dig", Float64Array.of(100, 90, 5, 0.9));
f.act("rain", Float64Array.of(0));
f.pass(300);
same(f, "0.1");
const dry = pass(f, 600);
f.act("rain", Float64Array.of(100));
f.pass(1200);
const wet = pass(f, 600);
console.log(
	`Forest: same bits in WASM. One second costs ${dry.toFixed(1)} ms dry, ${wet.toFixed(1)} ms in 100 mm/h`,
);
// The script of packages/replay/tests/climate.rs.
const g = universe("0.2");
g.pass(200);
g.act("wind", Float64Array.of(3, -2));
g.act("rain", Float64Array.of(60));
g.pass(200);
same(g, "0.2");
const misty = pass(universe("0.2"), 600);
console.log(
	`With sun and air: same bits in WASM. One dry second costs ${misty.toFixed(1)} ms`,
);
// The script of packages/replay/tests/wind.rs.
const h = universe("0.3");
h.act("wind", Float64Array.of(6, 8));
h.pass(200);
const [x, , z] = h.field("trees")!;
h.act("fell", Float64Array.of(x!, z!, 1, 0.5));
h.act("inflow", Float64Array.of(40));
h.pass(800);
same(h, "0.3");
const calm = pass(universe("0.3"), 600);
h.pass(300);
const flood = pass(h, 300);
console.log(
	`With wind and wood: same bits in WASM. One second costs ${calm.toFixed(1)} ms calm, ${flood.toFixed(1)} ms in a flood of 40 m³/s and wind of 10 m/s`,
);
assert(wet < 40, "Twice the limit of UNIVERSE.md, even on a shared machine");
