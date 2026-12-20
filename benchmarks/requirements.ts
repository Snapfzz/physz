import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = "governances/docs";
const read = (name: string) => readFileSync(resolve(root, name), "utf8");
const requirements = [...read("SRS.md").matchAll(/^- ([A-Z]+-\d+)\. /gm)].map(
	(m) => m[1],
);
assert.ok(requirements.length > 0);
assert.equal(
	new Set(requirements).size,
	requirements.length,
	"Duplicate SRS ID",
);
const used = new Set<string>();
const graph = new Map<string, string[]>();
for (const row of read("PLAN.md")
	.split("\n")
	.filter((line) => /^\| F\d/.test(line))) {
	const [, id, feature, deps, ids, evidence] = row
		.split("|")
		.map((s) => s.trim());
	assert.ok(
		/^F\d{2,}$/.test(id) && feature && evidence,
		"Malformed feature " + row,
	);
	assert.ok(!graph.has(id), "Duplicate " + id);
	graph.set(id, deps === "—" ? [] : deps.split(",").map((s) => s.trim()));
	for (const key of ids.split(",").map((s) => s.trim())) {
		assert.ok(requirements.includes(key), id + " cites unknown " + key);
		used.add(key);
	}
}
assert.deepEqual(used, new Set(requirements), "Unmapped requirements");
const done = new Set<string>();
function visit(id: string, chain: string[]) {
	if (done.has(id)) return;
	assert.ok(!chain.includes(id), "Cycle " + [...chain, id].join(" → "));
	const deps = graph.get(id);
	assert.ok(deps, "Missing feature " + id);
	for (const dep of deps) visit(dep, [...chain, id]);
	done.add(id);
}
for (let n = 1; n <= graph.size; n++)
	visit("F" + String(n).padStart(2, "0"), []);
for (const file of ["PLAN.md", "SRS.md", "WORLD-ENTITY.md", "FOUNDATIONS.md"]) {
	for (const [, href] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
		if (href.startsWith("https://")) continue;
		const path = href.split("#")[0];
		if (path)
			assert.ok(existsSync(resolve(root, path)), file + " missing " + href);
	}
}
console.log(
	graph.size,
	"features,",
	used.size,
	"requirements, no missing mappings or cycles",
);
