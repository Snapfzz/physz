import { assessScene, type SceneFact, type SceneRequest } from "./scene.js";
import { judgeSound, soundConditions } from "./shared.js";

export type Moment = {
	world: string;
	branch: string;
	checkpoint: string;
	clockUnit: string;
	at: number;
};
export type Annotation = Moment & {
	source: string;
	ref: string;
	from: number;
	through: number;
	location: string;
	datum: string | null;
	origin: "observed" | "inferred" | "assumed" | "knowledge";
	fact: SceneFact;
};
export type BookReference = {
	ref: string;
	source: string;
	path: string;
	contentId?: string;
};
export function assessCrossing(
	query: Moment & {
		claimId: string;
		location: string;
		datum: string;
		toleranceM: number;
	},
	validated: readonly BookReference[],
	annotations: readonly Annotation[],
) {
	const text = (s: string) => typeof s === "string" && s.trim().length > 0;
	const scopeKeys = [
		"world",
		"branch",
		"checkpoint",
		"clockUnit",
		"location",
		"datum",
	] as const;
	if (!scopeKeys.every((k) => text(query[k])) || !Number.isFinite(query.at))
		throw TypeError("Invalid story coordinate");
	const references = new Map<string, BookReference>();
	for (const item of validated) {
		if (
			![item.ref, item.source, item.path].every(text) ||
			(item.contentId !== undefined && !text(item.contentId)) ||
			references.has(item.ref)
		)
			throw Error("Invalid or duplicate reference");
		references.set(item.ref, item);
	}
	const facts: SceneFact[] = [],
		assumptions: SceneFact[] = [];
	const provenance = [];
	for (const note of annotations) {
		if (
			!scopeKeys.every((k) => note[k] === query[k]) ||
			note.origin === "knowledge"
		)
			continue;
		const ref = references.get(note.ref);
		if (!ref || ref.source !== note.source) continue;
		if (
			![note.from, note.through, note.at].every(Number.isFinite) ||
			note.from > note.through ||
			!["observed", "inferred", "assumed"].includes(note.origin)
		)
			throw TypeError("Invalid annotation");
		if (note.at > query.at || query.at < note.from || query.at > note.through)
			continue;
		(note.origin === "assumed" ? assumptions : facts).push(note.fact);
		provenance.push({
			ref: ref.ref,
			source: ref.source,
			path: ref.path,
			...(ref.contentId !== undefined ? { contentId: ref.contentId } : {}),
			id: note.fact.id,
			origin: note.origin,
			at: note.at,
			from: note.from,
			through: note.through,
		});
	}
	const result = assessScene({
		claimId: query.claimId,
		model: "bank_overtopping",
		version: 1,
		scope: {
			time: query.clockUnit + "@" + query.at,
			location: query.location,
			datum: query.datum,
		},
		toleranceM: query.toleranceM,
		facts,
		assumptions,
	});
	const {
		world,
		branch,
		checkpoint,
		clockUnit,
		at,
		location,
		datum,
		claimId,
		toleranceM,
	} = query;
	return {
		...result,
		coordinate: {
			world,
			branch,
			checkpoint,
			clockUnit,
			at,
			location,
			datum,
			claimId,
			toleranceM,
		},
		provenance,
	};
}

/** Bit order and model codes shared with core/src/assess.rs. */
const conditions = [
	"movingAir",
	"looseLeaves",
	"agitation",
	"airPath",
	"sourceActive",
	"audibleAtListener",
] as const;
const soundModels = ["excitation", "propagation", "hearing"] as const;
type Condition = (typeof conditions)[number];
export interface SoundRequest {
	claimId: string;
	scope: string;
	version: number;
	model: "excitation" | "propagation" | "hearing";
	season?: string;
	evidence: readonly {
		id: string;
		condition: Condition;
		value: boolean | null;
		assumed?: boolean;
	}[];
}

/** AudibleAtListener means the host supplied an audibility assessment including masking and sensitivity. */
export function assessSound(r: SoundRequest) {
	if (
		typeof r.claimId !== "string" ||
		!r.claimId.trim() ||
		typeof r.scope !== "string" ||
		!r.scope.trim() ||
		!Number.isSafeInteger(r.version) ||
		r.version < 1 ||
		!Array.isArray(r.evidence)
	)
		throw TypeError("Invalid sound claim");
	const rule = soundModels.indexOf(r.model);
	const needed = rule < 0 ? 0 : soundConditions(rule);
	const ids = new Set<string>();
	let yes = 0,
		no = 0;
	const evidenceIds: string[] = [],
		assumptions: string[] = [];
	for (const fact of r.evidence) {
		if (
			typeof fact.id !== "string" ||
			!fact.id.trim() ||
			ids.has(fact.id) ||
			!conditions.includes(fact.condition) ||
			(fact.value !== null && typeof fact.value !== "boolean") ||
			(fact.assumed !== undefined && typeof fact.assumed !== "boolean")
		)
			throw TypeError("Invalid sound evidence");
		ids.add(fact.id);
		const bit = 1 << conditions.indexOf(fact.condition);
		if (fact.value === null || !(needed & bit)) continue;
		(fact.assumed ? assumptions : evidenceIds).push(fact.id);
		if (fact.value) yes |= bit;
		else no |= bit;
	}
	const base = {
		claimId: r.claimId,
		scope: r.scope,
		model: r.model,
		version: r.version,
		evidenceIds,
		assumptions,
	};
	function decide(
		verdict: ReturnType<typeof assessScene>["verdict"],
		reason: string,
		missing: Condition[] = [],
	) {
		return {
			...base,
			ruleVersion: verdict === "unsupported" ? null : 1,
			verdict,
			reason,
			missing,
		};
	}
	const judged = r.version === 1 ? judgeSound(rule, yes, no) : undefined;
	if (!judged) return decide("unsupported", "unknown_rule");
	const [code, mask] = judged;
	const named = conditions.filter((_, i) => mask & (1 << i));
	if (code === 0) return decide("plausible", "conditions_met");
	if (code === 1) return decide("contradicted", "excluded_" + named[0]);
	return decide(
		"insufficient_evidence",
		code === 2 ? "conflict" : "missing_conditions",
		named,
	);
}

export type Claim = SceneRequest | SoundRequest;
export function assessClaim(request: Claim) {
	return "evidence" in request ? assessSound(request) : assessScene(request);
}
export function assessBatch(requests: readonly Claim[]) {
	const results = new Map<
		string,
		ReturnType<typeof assessScene> | ReturnType<typeof assessSound>
	>();
	for (const r of requests) {
		if (results.has(r.claimId)) throw Error("Duplicate claim");
		results.set(r.claimId, assessClaim(r));
	}
	return results;
}
