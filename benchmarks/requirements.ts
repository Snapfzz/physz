import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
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

function quarter(date: Date) {
	return (
		date.getUTCFullYear() + "-Q" + (1 + Math.floor(date.getUTCMonth() / 3))
	);
}
assert.equal(quarter(new Date("2026-12-31T23:59:59Z")), "2026-Q4");
assert.equal(quarter(new Date("2027-01-01T00:00:00Z")), "2027-Q1");
const now = new Date();
const current = quarter(now);
const groups: string[][] = [];
const inventory = new Set<string>();
const open: string[] = [];
const overdue: string[] = [];
const research = read("RESEARCH.md");
function reviewDigest(paths: string[]) {
	const hash = createHash("sha256");
	for (const path of [...paths].sort()) {
		const bytes = readFileSync(resolve("packages", path));
		hash.update(JSON.stringify([path, bytes.length])).update(bytes);
	}
	return hash.digest("hex");
}

function currentReview(
	evidence: string,
	digest: string,
	register: string,
	asOf: Date,
) {
	const prefix = digest + " · ";
	if (!evidence.startsWith(prefix)) return false;
	const title = evidence.slice(prefix.length);
	if (!/^\d{4}-\d{2}-\d{2} · .+/.test(title)) return false;
	const day = title.slice(0, 10);
	const date = new Date(day);
	if (!(date <= asOf) || date.toISOString().slice(0, 10) !== day) return false;
	return (
		quarter(date) === quarter(asOf) &&
		register.split("\n").filter((line) => line === "## " + title).length === 1
	);
}
const sample = "2026-12-21 · F48 · Rust distance pass";
const heading = "## " + sample;
const audit = new Date("2026-12-21T12:00:00Z");
const check = (text: string, date = audit, title = sample) =>
	currentReview("abc · " + title, "abc", text, date);
assert(check(heading));
assert(!currentReview("abc · " + sample, "def", heading, audit));
assert(!check(heading + " amended"));
assert(!check(heading + "\n" + heading));
assert(!check(heading, new Date("2026-12-20")));
assert(!check(heading, new Date("2027-01-01")));
const invalid = "2026-11-31 · Invalid date";
assert(!check("## " + invalid, audit, invalid));
const revisions: Record<string, string> = {};
const stale: string[] = [];
for (const line of read("MODELS.md").split("\n")) {
	if (
		!line.startsWith("| ") ||
		line.startsWith("| Owner |") ||
		line.startsWith("| ---")
	)
		continue;
	const [, owner, paths, status, due, evidence] = line
		.split("|")
		.map((v) => v.trim());
	assert(owner && paths && evidence, line);
	assert.match(status, /^(gap|pending|failed|reviewed|infrastructure)$/);
	assert.match(due, /^\d{4}-Q[1-4]$/);
	if (due < current) overdue.push(owner);
	groups.push([owner, paths, status, evidence]);
	for (const path of paths.split(" ")) {
		assert(!inventory.has(path), "Duplicate review assignment " + path);
		inventory.add(path);
	}
}
const sources = readdirSync("packages", {
	recursive: true,
	encoding: "utf8",
}).filter(
	(path) =>
		/^(?:[^/]+\/src\/.+\.rs|sdk\/.+\.ts)$/.test(path) &&
		!path.startsWith("sdk/dist/") &&
		!path.includes("node_modules/"),
);
assert.deepEqual(
	[...inventory].sort(),
	sources.sort(),
	"Update the scientific inventory in MODELS.md",
);
for (const [owner, paths, status, evidence] of groups) {
	assert(!Object.hasOwn(revisions, owner), "Duplicate review owner " + owner);
	const digest = reviewDigest(paths.split(" "));
	revisions[owner] = digest;
	if (status === "infrastructure") continue;
	if (status === "reviewed") {
		if (currentReview(evidence, digest, research, now)) continue;
		stale.push(owner);
	}
	open.push(owner);
}
console.log(
	JSON.stringify({
		protocol: "model-review-v1",
		current,
		sources: sources.length,
		open,
		overdue,
	}),
);
if (stale.length || process.argv.includes("--review-revisions"))
	console.log(
		JSON.stringify({ protocol: "review-sources-v1", stale, revisions }),
	);
if (process.argv.includes("--require-review")) {
	assert.deepEqual(overdue, []);
	assert.deepEqual(open, []);
}
