/** A host-resolved scene. Time is an opaque story coordinate, never elapsed seconds. */
export interface SceneScope {
	location: string;
	time: string;
	datum: string;
}
export interface SceneFact {
	id: string;
	quantity: "waterLevel" | "bankElevation";
	unit: "m";
	range: readonly [number, number] | null;
}
export interface SceneRequest {
	claimId: string;
	scope: SceneScope;
	model: string;
	version: number;
	toleranceM: number;
	facts: readonly SceneFact[];
	assumptions: readonly SceneFact[];
}

type Verdict =
	| "plausible"
	| "contradicted"
	| "insufficient_evidence"
	| "unsupported";
type Reason =
	| "above_bank"
	| "at_or_below_bank"
	| "missing_measurement"
	| "conflicting_measurements"
	| "uncertain_margin"
	| "unknown_model"
	| "unknown_version";
const quantities = ["waterLevel", "bankElevation"] as const;

function valid(ok: boolean, path: string): asserts ok {
	if (!ok) throw new TypeError("Invalid scene input at " + path);
}
function fields(value: unknown, keys: string[], path: string) {
	valid(
		!!value &&
			typeof value === "object" &&
			!Array.isArray(value) &&
			Object.keys(value).length === keys.length &&
			keys.every((k) => Object.hasOwn(value, k)),
		path,
	);
}
function identifier(value: string, path: string) {
	valid(typeof value === "string" && value.trim().length > 0, path);
}

/** Strict overtopping at one point. An assessment is conditional, not an event record. */
export function assessScene(request: SceneRequest) {
	fields(
		request,
		[
			"claimId",
			"scope",
			"model",
			"version",
			"toleranceM",
			"facts",
			"assumptions",
		],
		"$",
	);
	const { claimId, scope, model, version, toleranceM, facts, assumptions } =
		request;
	identifier(claimId, "claimId");
	identifier(model, "model");
	valid(Number.isSafeInteger(version) && version > 0, "version");
	valid(Number.isFinite(toleranceM) && toleranceM >= 0, "toleranceM");
	fields(scope, ["location", "time", "datum"], "scope");
	for (const [key, value] of Object.entries(scope))
		identifier(value, "scope." + key);
	const ids = new Set<string>();
	const bounds = new Map<SceneFact["quantity"], [number, number]>();
	for (const group of ["facts", "assumptions"] as const) {
		const list = request[group];
		valid(Array.isArray(list), group);
		for (const [index, f] of list.entries()) {
			const path = group + "[" + index + "]";
			fields(f, ["id", "quantity", "unit", "range"], path);
			identifier(f.id, path + ".id");
			valid(!ids.has(f.id), path + ".id");
			ids.add(f.id);
			valid(quantities.includes(f.quantity), path + ".quantity");
			valid(f.unit === "m", path + ".unit");
			if (f.range === null) continue;
			const r = f.range;
			valid(
				Array.isArray(r) &&
					r.length === 2 &&
					Number.isFinite(r[0]) &&
					Number.isFinite(r[1]) &&
					r[0] <= r[1],
				path + ".range",
			);
			const prev = bounds.get(f.quantity);
			bounds.set(
				f.quantity,
				prev
					? [Math.max(prev[0], r[0]), Math.min(prev[1], r[1])]
					: [r[0], r[1]],
			);
		}
	}
	const supported = model === "bank_overtopping" && version === 1;
	function report(
		verdict: Verdict,
		reason: Reason,
		missing: SceneFact["quantity"][] = [],
	) {
		return {
			claimId,
			scope: { ...scope },
			model,
			version,
			ruleVersion: supported ? 1 : null,
			verdict,
			reason,
			unit: "m" as const,
			toleranceM,
			evidenceIds: facts.filter((f) => f.range !== null).map((f) => f.id),
			assumptions: assumptions.map((f) => f.id),
			missing,
			alternatives: [...facts, ...assumptions]
				.filter((f) => f.range !== null)
				.map((f) => ({ ...f, range: f.range?.slice() })),
		};
	}
	if (!supported)
		return report(
			"unsupported",
			model === "bank_overtopping" ? "unknown_version" : "unknown_model",
		);
	const conflict = quantities.filter((q) => {
		const b = bounds.get(q);
		return b && b[0] > b[1];
	});
	if (conflict.length)
		return report(
			"insufficient_evidence",
			"conflicting_measurements",
			conflict,
		);
	const water = bounds.get("waterLevel"),
		bank = bounds.get("bankElevation");
	if (!water || !bank)
		return report(
			"insufficient_evidence",
			"missing_measurement",
			quantities.filter((q) => !bounds.has(q)),
		);
	if (water[0] > bank[1] + toleranceM) return report("plausible", "above_bank");
	if (water[1] <= bank[0] - toleranceM)
		return report("contradicted", "at_or_below_bank");
	return report("insufficient_evidence", "uncertain_margin", [...quantities]);
}
