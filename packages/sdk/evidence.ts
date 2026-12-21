import { assessScene, type SceneFact, type SceneRequest } from "./scene.js";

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

const soundConditions = {
	excitation: ["movingAir", "looseLeaves", "agitation"],
	propagation: ["airPath", "sourceActive"],
	hearing: ["airPath", "sourceActive", "audibleAtListener"],
} as const;
type Condition = (typeof soundConditions)[keyof typeof soundConditions][number];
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
	const needed: readonly Condition[] = Object.hasOwn(soundConditions, r.model)
		? soundConditions[r.model]
		: [];
	const ids = new Set<string>();
	const inputs = new Map<Condition, Set<boolean>>();
	const evidenceIds: string[] = [],
		assumptions: string[] = [];
	for (const fact of r.evidence) {
		if (
			typeof fact.id !== "string" ||
			!fact.id.trim() ||
			ids.has(fact.id) ||
			!Object.values(soundConditions).flat().includes(fact.condition) ||
			(fact.value !== null && typeof fact.value !== "boolean") ||
			(fact.assumed !== undefined && typeof fact.assumed !== "boolean")
		)
			throw TypeError("Invalid sound evidence");
		ids.add(fact.id);
		if (fact.value === null || !needed.includes(fact.condition)) continue;
		(fact.assumed ? assumptions : evidenceIds).push(fact.id);
		const values = inputs.get(fact.condition) ?? new Set<boolean>();
		values.add(fact.value);
		inputs.set(fact.condition, values);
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
	if (!needed.length || r.version !== 1)
		return decide("unsupported", "unknown_rule");
	const conflicts = needed.filter((k) => inputs.get(k)?.size === 2);
	if (conflicts.length)
		return decide("insufficient_evidence", "conflict", conflicts);
	const excluded = needed.find((k) => inputs.get(k)?.has(false));
	if (excluded) return decide("contradicted", "excluded_" + excluded);
	const missing = needed.filter((k) => !inputs.has(k));
	return missing.length
		? decide("insufficient_evidence", "missing_conditions", missing)
		: decide("plausible", "conditions_met");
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
