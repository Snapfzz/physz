import assert from "node:assert/strict";
import {
	type Annotation,
	assessBatch,
	assessCrossing,
	assessSound,
	type SoundRequest,
} from "../dist/sdk/evidence.js";

import { assessScene, type SceneRequest } from "../dist/sdk/scene.js";

const q = {
	world: "w",
	branch: "A",
	checkpoint: "base",
	clockUnit: "chapter",
	at: 2,
	location: "bank",
	datum: "local",
	claimId: "c",
	toleranceM: 0,
};
const level: Annotation = {
	...q,
	source: "book",
	ref: "r",
	from: 1,
	through: 2,
	origin: "observed",
	fact: { id: "gauge", quantity: "waterLevel", unit: "m", range: [3.2, 3.2] },
};
const bank: Annotation = {
	...level,
	fact: { id: "bank", quantity: "bankElevation", unit: "m", range: [3, 3] },
};
const refs = [
	{ ref: "r", source: "book", path: "world/ch02", contentId: "synthetic" },
];
const notes = [
	bank,
	level,
	{ ...bank, branch: "B" },
	{ ...level, branch: "B", fact: { ...level.fact, range: [2, 2] as const } },
];
const before = JSON.stringify(notes);
assert.equal(assessCrossing(q, refs, notes).verdict, "plausible");
assert.equal(
	assessCrossing({ ...q, branch: "B" }, refs, notes).verdict,
	"contradicted",
);
assert.equal(JSON.stringify(notes), before);
for (const override of [
	{ at: 3 },
	{ through: 1 },
	{ checkpoint: "future" },
	{ datum: "sea" },
	{ datum: null },
	{ world: "other" },
	{ branch: "B" },
	{ origin: "knowledge" as const },
	{ ref: "invalid" },
	{ clockUnit: "s" },
]) {
	assert.deepEqual(
		assessCrossing(q, refs, [bank, { ...level, ...override }]).missing,
		["waterLevel"],
	);
}
const winter: SoundRequest = {
	claimId: "winter",
	model: "excitation",
	version: 1,
	scope: "grove",
	season: "winter",
	evidence: [],
};
const leaves: SoundRequest = {
	...winter,
	claimId: "leaves",
	evidence: [
		{ id: "w", condition: "movingAir", value: true },
		{ id: "l", condition: "looseLeaves", value: true },
		{ id: "m", condition: "agitation", value: true },
	],
};
const vacuum: SoundRequest = {
	...winter,
	claimId: "gap",
	model: "propagation",
	evidence: [{ id: "gap", condition: "airPath", value: false }],
};
const hearing: SoundRequest = {
	...winter,
	claimId: "heard",
	model: "hearing",
	evidence: [
		{ id: "path", condition: "airPath", value: true },
		{ id: "source", condition: "sourceActive", value: true },
	],
};
const coldStart = performance.now();
const firstSound = assessSound(leaves);
const firstCallMs = performance.now() - coldStart;
assert.deepEqual(
	assessSound({ ...leaves, season: "summer" }),
	assessSound(leaves),
);
assert.deepEqual(assessSound(hearing).missing, ["audibleAtListener"]);
assert.equal(
	assessSound({
		...leaves,
		evidence: [
			...leaves.evidence,
			{ id: "contrary", condition: "looseLeaves", value: false },
		],
	}).reason,
	"conflict",
);
const labels: [SoundRequest, ReturnType<typeof assessSound>["verdict"]][] = [
	[winter, "insufficient_evidence"],
	[leaves, "plausible"],
	[vacuum, "contradicted"],
	[hearing, "insufficient_evidence"],
	[{ ...winter, claimId: "other", version: 2 }, "unsupported"],
	[
		{
			...leaves,
			claimId: "bare",
			evidence: [{ id: "no", condition: "looseLeaves", value: false }],
		},
		"contradicted",
	],
];
const requests = labels.map(([r]) => r);
assert.throws(() => assessBatch([winter, winter]));
const start = performance.now();
const results = assessBatch(requests);
const elapsedMs = performance.now() - start;
assert.deepEqual(results, assessBatch(requests.reverse()));
const crossing: SceneRequest = {
	claimId: q.claimId,
	scope: { location: q.location, time: String(q.at), datum: q.datum },
	model: "bank_overtopping",
	version: 1,
	toleranceM: q.toleranceM,
	facts: [bank.fact, level.fact],
	assumptions: [],
};
const privateQuery = { ...q, manuscript: "private" };
const privateRefs = refs.map((ref) => ({ ...ref, excerpt: "private" }));
const report = assessCrossing(privateQuery, privateRefs, [
	...notes,
	{ ...level, at: 3 },
]);
assert.equal(JSON.stringify(report).includes("private"), false);
assert.deepEqual(report, assessCrossing(q, refs, notes));
assert.throws(() => assessCrossing(q, [{ ...refs[0], contentId: " " }], notes));
for (const branch of ["A", "B"]) {
	const selected = notes.filter((note) => note.branch === branch);
	const direct = assessScene({
		...crossing,
		scope: { ...crossing.scope, time: "chapter@2" },
		facts: selected.map((note) => note.fact),
	});
	const { coordinate, provenance, ...via } = assessCrossing(
		{ ...q, branch },
		refs,
		notes,
	);
	assert.deepEqual(via, direct);
	assert.equal(coordinate.branch, branch);
	assert.deepEqual(
		provenance.map((p) => p.id),
		selected.map((n) => n.fact.id),
	);
}
const mixed = assessBatch([crossing, ...requests]);
assert.deepEqual(mixed, assessBatch([...requests, crossing]));
assert.deepEqual(mixed.get(q.claimId), assessScene(crossing));
assert.deepEqual(mixed.get(leaves.claimId), firstSound);
assert.throws(
	() => assessBatch([winter, { ...crossing, claimId: winter.claimId }]),
	/Duplicate claim/,
);

const warmStart = performance.now();
const singles = requests.map(assessSound);
const warmMeanMs = (performance.now() - warmStart) / requests.length;
for (const single of singles)
	assert.deepEqual(results.get(single.claimId), single);
const byVerdict = Object.fromEntries(
	["plausible", "contradicted", "insufficient_evidence", "unsupported"].map(
		(key) => [key, { expected: 0, predicted: 0, missed: 0, falsePositive: 0 }],
	),
);
const gaps = [];
let errors = 0;
for (const [request, expected] of labels) {
	const result = results.get(request.claimId)!;
	const actual = result.verdict;
	byVerdict[expected].expected++;
	byVerdict[actual].predicted++;
	if (actual !== expected) {
		errors++;
		byVerdict[expected].missed++;
		byVerdict[actual].falsePositive++;
	}
	if (result.missing.length)
		gaps.push({
			claimId: request.claimId,
			reason: result.reason,
			conditions: result.missing,
		});
}
const decided =
	byVerdict.plausible.predicted + byVerdict.contradicted.predicted;
console.log(
	JSON.stringify({
		protocol: "sound-dev-v2",
		ruleRevision: 1,
		scope: winter.scope,
		cache: "none",
		n: results.size,
		evidenceCount: requests.reduce((n, r) => n + r.evidence.length, 0),
		decided,
		coverage: decided / results.size,
		abstentions: results.size - decided,
		byVerdict,
		gaps,
		errors,
		firstCallMs,
		warmMeanMs,
		batchMs: elapsedMs,
		claimsPerSecond: elapsedMs > 0 ? (1000 * results.size) / elapsedMs : null,
		processPeakRssKiB: process.resourceUsage().maxRSS,
	}),
);
assert.equal(decided, 3);
assert.deepEqual(
	gaps.map((g) => g.claimId),
	["winter", "heard"],
);
assert.equal(errors, 0);
