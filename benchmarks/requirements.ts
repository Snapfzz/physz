import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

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
const families = new Map<string, Set<string>>();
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
		const family = key.split("-")[0];
		if (!families.has(family)) families.set(family, new Set());
		families.get(family)!.add(id);
	}
}
assert.deepEqual(used, new Set(requirements), "Unmapped requirements");
for (const [, family, list] of read("SRS.md").matchAll(
	/^### ([A-Z]+) · (.+)$/gm,
)) {
	const indexed = new Set<string>();
	for (const [, first, last] of list.matchAll(/F(\d+)(?:–F(\d+))?/g)) {
		for (let n = Number(first); n <= Number(last ?? first); n++)
			indexed.add("F" + String(n).padStart(2, "0"));
	}
	assert.deepEqual(
		indexed,
		families.get(family),
		"Stale SRS index for " + family,
	);
	families.delete(family);
}
assert.equal(families.size, 0, "Missing SRS index for " + [...families.keys()]);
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
for (const file of [
	"PLAN.md",
	"SRS.md",
	"WORLD-ENTITY.md",
	"FOUNDATIONS.md",
	"RESEARCH.md",
	"../runbooks/RB-003-scientific-review.md",
	"../adrs/ADR-006-scientific-review.md",
]) {
	for (const [, href] of read(file).matchAll(/\]\(([^)]+)\)/g)) {
		if (href.startsWith("https://")) continue;
		const [path, anchor] = href.split("#");
		if (path)
			assert.ok(
				existsSync(resolve(root, dirname(file), path)),
				file + " missing " + href,
			);
		if (anchor) {
			const headings = read(
				path ? resolve(root, dirname(file), path) : file,
			).matchAll(/^#{1,6} (.+)$/gm);
			const targets = Array.from(headings, (m) =>
				m[1]
					.toLowerCase()
					.replace(/[^a-z0-9 -]/g, "")
					.replaceAll(" ", "-"),
			);
			assert.ok(targets.includes(anchor), file + " missing section " + href);
		}
	}
}
console.log(
	graph.size,
	"features,",
	used.size,
	"requirements, no missing mappings or cycles",
);
