import assert from "node:assert/strict";
import { assessScene, type SceneRequest } from "../dist/sdk/scene.js";

const crossing: SceneRequest = {
	claimId: "crossing-01",
	scope: { location: "east-bank", time: "dusk", datum: "local-zero" },
	model: "bank_overtopping",
	version: 1,
	toleranceM: 0,
	facts: [
		{ id: "gauge", quantity: "waterLevel", unit: "m", range: [3.2, 3.2] },
		{ id: "survey", quantity: "bankElevation", unit: "m", range: [3, 3] },
	],
	assumptions: [],
};
const [level, bank] = crossing.facts;
function assess(changes: Partial<SceneRequest>) {
	return assessScene({ ...crossing, ...changes });
}
const direct = assess({});
assert.equal(direct.verdict, "plausible");
assert.equal(direct.ruleVersion, 1);
assert.deepEqual(direct.evidenceIds, ["gauge", "survey"]);
assert.deepEqual(assess({ facts: [bank, level] }).verdict, direct.verdict);
assert.equal(
	assess({ facts: [{ ...level, range: [0, 0] }, bank] }).verdict,
	"contradicted",
);
assert.equal(
	assess({ facts: [{ ...level, range: [3, 3] }, bank] }).reason,
	"at_or_below_bank",
);
assert.equal(assess({ toleranceM: 0.25 }).reason, "uncertain_margin");
assert.equal(
	assess({ facts: [{ ...level, range: [2, 4] }, bank] }).verdict,
	"insufficient_evidence",
);
assert.deepEqual(assess({ facts: [] }).missing, [
	"waterLevel",
	"bankElevation",
]);
assert.deepEqual(assess({ facts: [{ ...level, range: null }, bank] }).missing, [
	"waterLevel",
]);
const conditional = assess({ facts: [level], assumptions: [bank] });
assert.deepEqual(conditional.assumptions, ["survey"]);
assert.deepEqual(conditional.evidenceIds, ["gauge"]);
const dispute = assess({
	assumptions: [{ ...level, id: "other", range: [2, 2] }],
});
assert.equal(dispute.reason, "conflicting_measurements");
assert.equal(dispute.alternatives.length, 3);
assert.equal(assess({ model: "fictional" }).verdict, "unsupported");
assert.equal(assess({ version: 2 }).ruleVersion, null);
for (const bad of [
	{ version: 0 },
	{ claimId: " " },
	{ scope: {} },
	{ toleranceM: -1 },
	{ facts: [level, level] },
	{ assumptions: [level] },
	{ facts: [null] },
	...[[4, 2], [1], [0, Infinity], false, 0].map((range) => ({
		facts: [{ ...level, range }],
	})),
	{ facts: [{ ...level, unit: "ft" }] },
	{ facts: [{ ...bank, quantity: "depth" }] },
]) {
	assert.throws(() => assess(bad as Partial<SceneRequest>), TypeError);
}
