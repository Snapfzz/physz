import assert from "node:assert/strict";
import {
	type Annotation,
	assessBatch,
	assessCrossing,
	assessSound,
	type SoundRequest,
} from "../dist/sdk/evidence.js";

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
const labels: [SoundRequest, string][] = [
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
let errors = 0,
	abstentions = 0,
	falseContradictions = 0,
	missedContradictions = 0;
const counts = new Map<string, number>();
for (const [request, expected] of labels) {
	const result = results.get(request.claimId)!;
	assert.deepEqual(result, assessSound(request));
	counts.set(result.verdict, (counts.get(result.verdict) ?? 0) + 1);
	if (
		result.verdict === "insufficient_evidence" ||
		result.verdict === "unsupported"
	)
		abstentions++;
	if (result.verdict !== expected) {
		errors++;
		if (result.verdict === "contradicted") falseContradictions++;
		if (expected === "contradicted") missedContradictions++;
	}
}
console.log({
	protocol: "sound-dev-v1",
	n: results.size,
	counts,
	abstentions,
	errors,
	falseContradictions,
	missedContradictions,
	elapsedMs,
});
assert.equal(errors, 0);
