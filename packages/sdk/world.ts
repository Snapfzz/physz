import {
	createApplication,
	type Frame,
	type Plugin,
	type Recording,
	replay,
	restoreApplication,
	type Value,
	verifyReplay,
} from "./application.js";
import { assessClaim, type Claim } from "./evidence.js";
import {
	applyEnergy,
	bedFloor,
	canopyShares,
	canopyStem,
	canopySway,
	contactStep,
	createMotion,
	createParcelLedger,
	entityProviders,
	fieldSpectrum,
	massProperties,
	motionPairs,
	periodicPressure,
	profileGravity,
	registryEdit,
	routeRegions,
	slopeBalance,
	solarTick,
	spherePairs,
	thermalProperties,
	wakeRegions,
} from "./shared.js";

type Vec = [number, number, number];
type Quaternion = [number, number, number, number];
export type Entity = {
	id: string;
	role: "static" | "dynamic" | "kinematic" | "thermal" | "evidence";
	capabilities: (
		| "translation"
		| "rotation"
		| "pose"
		| "thermal"
		| "evidence"
	)[];
	positionM?: Vec;
	orientation?: Quaternion;
	motion?: { atRest: true } | { linearMps: Vec; angularRadps: Vec };
	trajectory?: { velocityMps: Vec };
	shape?: { kind: "sphere"; radiusM: number } | { kind: "box"; extentsM: Vec };
	massKg?: number;
	densityKgM3?: number;
	thermal?: {
		temperatureC?: number;
		temperatureK?: number;
		heatCapacityJPerK?: number;
		specificHeatJPerKgK?: number;
	};
	evidence?: string[];
};
type Link = { id: string; from: string; to: string; conductanceWPerK: number };
type Provider = "free-flight@1" | "thermal-pairs@1";
type Header = {
	schemaVersion: 2;
	id: string;
	profile: "earth-vacuum@1" | "zero-gravity@1";
	entities: Entity[];
};
export type SolarInterval = {
	target: string;
	source: number;
	revision: number;
	latitudeDeg: number;
	longitudeDeg: number;
	startUnixS: number;
	endUnixS: number;
	towardSunENU: Vec | "usno@1";
	directNormalWm2: number;
	diffuseHorizontalWm2: number;
	normalENU: Vec;
	areaM2: number;
	albedo: number;
	outgoingWm2: number;
	width: number;
	spacingM: number;
	column: number;
	row: number;
	sectors: number;
	heightsM: number[];
};
export type Simulation = Header & {
	mode: "simulation";
	clock: { hz: number; dispatch: "fixed" | "elapsed"; maxCatchUp?: number };
	modules: (
		| { provider: Provider; config: Record<string, never> }
		| { provider: "sphere-contact@1"; config: { maxPairs: number } }
	)[];
	links?: Link[];
	parcelLedger?: string[];
	terrain?: {
		contactSpheres?: string[];
		parcel: string;
		reach: string;
		elevationMm: string;
		areaM2: number;
	}[];
	region?: string[];
	pressure?: {
		forcing?: { seed: number; tauS: number[] };
		widthM: number;
		lengthM: number;
		viscosityM2s: number;
		bands: [number, number, number, number, number][];
	};
	stands?: {
		anchor: string;
		trees: string[];
		windFeedback?: boolean;
		stems?: {
			id: string;
			heightM: number;
			diameterM: number;
			youngPa: number;
			strengthPa: number;
			sway?: { frequencyHz: number; dampingRatio: number };
			evidence: string;
		}[];
	}[];
	solar?: SolarInterval | SolarInterval[];
};
export type Assessment = Header & { mode: "assessment"; claim: Claim };
type Handle = { id: string; generation: number };
export type Edit =
	| { exchanges: string[] }
	| { pressureCoefficients: number[] }
	| {
			slide: {
				parcel: string;
				owner: string;
				revision: string;
				riseM: number;
				runM: number;
				friction: number;
				evidence: string;
			};
	  }
	| {
			slope: {
				id: string;
				model: "infinite-slope@1";
				evidence: string;
				riseM: number;
				runM: number;
				verticalDepthM: number;
				bulkDensityKgM3: number;
				frictionDeg: number;
				cohesionPa: number;
				rootCohesionPa: number;
				surchargePa: number;
				detach?: {
					parcel: string;
					owner: string;
					revision: string;
					bodyOwner: string;
				};
				porePressurePa?: number;
				groundwater?: {
					parcel: string;
					owner: string;
					areaM2: number;
					specificYield: number;
					zeroDepthM: number;
				};
			};
	  }
	| {
			catchment: {
				parcels: string[];
				capacityMg: string;
				fieldMg: string;
				intakeMg: string;
				percolationMg: string;
				aquiferCapacityMg: string;
				flowMg?: string;
				channel?: { lengthM: number; widthM: number; manningN: number };
				reachMm: string;
				outletMm: string;
			};
	  }
	| {
			canopy: {
				parcels: string[];
				rainMg: string;
				capacityMg: string;
				coverPpm: string;
				demandMg: string;
				densityKgM3: number;
				dragAreaM2: number;
				refine?: boolean;
			};
	  }
	| {
			basin: {
				parcel: string;
				owner: string;
				geometry: number[];
				receiver?: { parcel: string; owner: string; dimensionsM: Vec };
			};
	  }
	| { convert: string[] }
	| { insert: Entity }
	| { remove: Handle }
	| { replace: Handle; with: Entity }
	| { connect: Link }
	| { disconnect: string };
export class WorldInputError extends TypeError {
	readonly code = "INVALID_WORLD_INPUT";
	readonly path: string;

	constructor(path: string, options?: ErrorOptions) {
		super("Invalid world input at " + path, options);
		this.path = path;
	}
}
function requireAt(condition: unknown, path: string): asserts condition {
	if (!condition) throw new WorldInputError(path);
}
function keys(o: unknown, path: string, allowed: string) {
	requireAt(
		o &&
			typeof o === "object" &&
			!Array.isArray(o) &&
			Object.getPrototypeOf(o) === Object.prototype,
		path,
	);
	for (const key of Object.keys(o))
		requireAt(
			allowed.split(" ").includes(key) && key.length > 0,
			path + "." + key,
		);
}
function label(v: unknown, path: string) {
	requireAt(typeof v === "string" && v.trim().length, path);
}
function positive(v: unknown, path: string): number {
	requireAt(typeof v === "number" && Number.isFinite(v) && v > 0, path);
	return v;
}
function vector(v: unknown, path: string, n = 3) {
	requireAt(
		Array.isArray(v) && v.length === n && Array.from(v).every(Number.isFinite),
		path,
	);
}
const roles = ["static", "kinematic", "dynamic", "thermal", "evidence"];
const capabilities = ["translation", "rotation", "pose", "thermal", "evidence"];
function entity(e: Entity, path: string, enabled: Set<string>) {
	keys(
		e,
		path,
		"id role capabilities positionM orientation motion trajectory shape massKg densityKgM3 thermal evidence",
	);
	label(e.id, path + ".id");
	const c = e.capabilities;
	requireAt(
		Array.isArray(c) && c.length && new Set(c).size === c.length,
		path + ".capabilities",
	);
	let mask = 0;
	for (const name of c) {
		const bit = capabilities.indexOf(name);
		requireAt(bit >= 0, path + ".capabilities");
		mask |= 1 << bit;
	}
	const providers = entityProviders(roles.indexOf(e.role) + 1, mask);
	requireAt(providers !== undefined, path + ".role");
	const dynamic = e.role === "dynamic",
		kinematic = e.role === "kinematic";
	const spatial = Boolean(providers & 1);
	const spin = c.includes("rotation");
	if (spatial) {
		requireAt(
			enabled.has("free-flight@1") || enabled.has("sphere-contact@1"),
			path + ".provider",
		);
		vector(e.positionM, path + ".positionM");
		if (e.orientation !== undefined || e.shape?.kind === "box") {
			vector(e.orientation, path + ".orientation", 4);
			requireAt(
				Math.abs(Math.hypot(...e.orientation!) - 1) <= 1e-9,
				path + ".orientation",
			);
		}
	} else
		requireAt(
			e.positionM === undefined && e.orientation === undefined,
			path + ".positionM",
		);
	if (kinematic) {
		keys(e.trajectory, path + ".trajectory", "velocityMps");
		vector(e.trajectory?.velocityMps, path + ".trajectory.velocityMps");
	} else requireAt(e.trajectory === undefined, path + ".trajectory");
	let velocity: Vec = [0, 0, 0],
		angular: Vec = [0, 0, 0];
	if (dynamic) {
		const m = e.motion;
		requireAt(m && typeof m === "object", path + ".motion");
		if ("atRest" in m) {
			keys(m, path + ".motion", "atRest");
			requireAt(m.atRest === true, path + ".motion.atRest");
		} else {
			keys(m, path + ".motion", "linearMps angularRadps");
			vector(m.linearMps, path + ".motion.linearMps");
			vector(m.angularRadps, path + ".motion.angularRadps");
			velocity = m.linearMps;
			angular = m.angularRadps;
			requireAt(spin || angular.every((x) => x === 0), path + ".capabilities");
		}
	} else requireAt(e.motion === undefined, path + ".motion");
	if (e.role === "evidence") {
		requireAt(
			Array.isArray(e.evidence) &&
				e.evidence.length &&
				new Set(e.evidence).size === e.evidence.length,
			path + ".evidence",
		);
		for (const id of e.evidence) label(id, path + ".evidence");
		requireAt(e.massKg === undefined, path + ".massKg");
		requireAt(e.shape === undefined, path + ".shape");
	} else requireAt(e.evidence === undefined, path + ".evidence");
	let volumeM3: number | null = null;
	const shape = e.shape;
	let massKg: number | null = null;
	let inertiaKgM2: Vec | null = null;
	if (e.massKg !== undefined) massKg = positive(e.massKg, path + ".massKg");
	if (e.densityKgM3 !== undefined) {
		requireAt(massKg === null && shape !== undefined, path + ".densityKgM3");
		positive(e.densityKgM3, path + ".densityKgM3");
	}
	if (dynamic)
		requireAt(massKg !== null || e.densityKgM3 !== undefined, path + ".massKg");
	if (spin) requireAt(shape, path + ".shape");
	if (shape !== undefined) {
		requireAt(shape && typeof shape === "object", path + ".shape");
		let sides: Vec;
		if (shape.kind === "sphere") {
			keys(shape, path + ".shape", "kind radiusM");
			sides = [positive(shape.radiusM, path + ".shape.radiusM"), 0, 0];
		} else {
			keys(shape, path + ".shape", "kind extentsM");
			requireAt(shape.kind === "box", path + ".shape.kind");
			vector(shape.extentsM, path + ".shape.extentsM");
			sides = shape.extentsM;
			if (spin)
				requireAt(
					angular.every((x) => x === 0),
					path + ".motion.angularRadps",
				);
		}
		const source = e.densityKgM3 !== undefined ? 2 : massKg !== null ? 1 : 0;
		try {
			const [volume, mass, x, y, z] = massProperties(
				shape.kind === "sphere" ? 1 : 2,
				...sides,
				source,
				e.densityKgM3 ?? massKg ?? 0,
				spin,
			);
			volumeM3 = volume;
			if (source) massKg = mass;
			if (spin) inertiaKgM2 = [x, y, z];
		} catch (error) {
			if (typeof error !== "string") throw error;
			throw new WorldInputError(path + "." + error);
		}
	}
	let temperatureK: number | null = null,
		heatCapacityJPerK: number | null = null;
	if (providers & 2) {
		requireAt(enabled.has("thermal-pairs@1"), path + ".provider");
		const t = e.thermal;
		requireAt(t, path + ".thermal");
		keys(
			t,
			path + ".thermal",
			"temperatureK temperatureC heatCapacityJPerK specificHeatJPerKgK",
		);
		requireAt(
			(t.temperatureK === undefined) !== (t.temperatureC === undefined),
			path + ".thermal.temperatureK",
		);
		const celsius = t.temperatureC !== undefined;
		const temperature = celsius ? t.temperatureC : t.temperatureK;
		requireAt(
			Number.isFinite(temperature),
			path + (celsius ? ".thermal.temperatureC" : ".thermal.temperatureK"),
		);
		const specific = t.specificHeatJPerKgK !== undefined;
		requireAt(
			(t.heatCapacityJPerK === undefined) === specific,
			path + ".thermal.heatCapacityJPerK",
		);
		const value = positive(
			specific ? t.specificHeatJPerKgK : t.heatCapacityJPerK,
			path +
				(specific
					? ".thermal.specificHeatJPerKgK"
					: ".thermal.heatCapacityJPerK"),
		);
		try {
			[temperatureK, heatCapacityJPerK] = thermalProperties(
				Number(celsius),
				temperature!,
				Number(specific),
				value,
				specific ? (massKg ?? 0) : 0,
			);
		} catch (error) {
			if (typeof error !== "string") throw error;
			throw new WorldInputError(path + ".thermal." + error);
		}
	} else requireAt(e.thermal === undefined, path + ".thermal");
	return {
		id: e.id,
		source: e,
		volumeM3,
		massKg,
		inertiaKgM2,
		centerOfMassM: inertiaKgM2 ? [0, 0, 0] : null,
		temperatureK,
		heatCapacityJPerK,
		positionM: e.positionM ?? null,
		velocityMps: kinematic ? e.trajectory!.velocityMps : velocity,
		angularRadps: angular,
		orientation: spatial
			? (e.orientation ?? ([0, 0, 0, 1] as Quaternion))
			: null,
		provenance: {
			volume: shape ? `volume-${shape.kind}@1` : null,
			mass:
				e.densityKgM3 !== undefined
					? "density-volume@1"
					: massKg === null
						? null
						: "explicit",
			temperature:
				e.thermal?.temperatureC !== undefined
					? "C-to-K@1"
					: temperatureK === null
						? null
						: "explicit",
			capacity:
				e.thermal?.specificHeatJPerKgK !== undefined
					? "mass-specific-heat@1"
					: heatCapacityJPerK === null
						? null
						: "explicit",
			inertia: spin ? "uniform-" + shape!.kind + "@1" : null,
		},
	};
}
type Body = ReturnType<typeof entity> & { generation: number };
type Snapshot = {
	bodies: Body[];
	links: Link[];
	serial: number;
	parcels?: Record<string, string[]>;
	regionPlan?: string[];
	pressure?: number[];
	pressureCoefficients?: number[];
	bedMm?: Record<string, string>;
	sway?: Record<string, number[]>;
};

function ledgerWords(values: string[]) {
	requireAt(Array.isArray(values), "parcelLedger");
	return BigInt64Array.from(values, (word) => {
		requireAt(
			typeof word === "string" &&
				word.length <= 20 &&
				/^(0|-?[1-9][0-9]*)$/.test(word),
			"parcelLedger.word",
		);
		const n = BigInt(word);
		requireAt(BigInt.asIntN(64, n) === n, "parcelLedger.range");
		return n;
	});
}
function header(
	w: Simulation | Assessment,
	mode: Simulation["mode"] | Assessment["mode"],
) {
	requireAt(w?.schemaVersion === 2, "schemaVersion");
	label(w.id, "id");
	requireAt(w.mode === mode, "mode");
	requireAt(typeof w.profile === "string" && w.profile.length <= 64, "profile");
	const gravity = profileGravity(new TextEncoder().encode(w.profile));
	requireAt(gravity !== undefined, "profile");
	requireAt(Array.isArray(w.entities), "entities");
	return gravity;
}
function freeze<T>(v: T): T {
	if (v && typeof v === "object" && !Object.isFrozen(v)) {
		Object.freeze(v);
		for (const child of Object.values(v)) freeze(child);
	}
	return v;
}
function evaluateClaim(claim: Claim) {
	try {
		return assessClaim(claim);
	} catch (cause) {
		if (!(cause instanceof TypeError)) throw cause;
		throw new WorldInputError("claim", { cause });
	}
}
function snapshotClaim(claim: Claim) {
	try {
		return structuredClone(claim);
	} catch (cause) {
		throw new WorldInputError("claim", { cause });
	}
}
export function assessWorld(input: Assessment) {
	const fields = { ...input };
	header(fields, "assessment");
	const { claim, ...rest } = fields;
	const w = { ...structuredClone(rest), claim: snapshotClaim(claim) };
	keys(w, "$", "schemaVersion id mode profile entities claim");
	const result = evaluateClaim(w.claim);
	const refs = new Set(
		("evidence" in w.claim
			? w.claim.evidence
			: [...w.claim.facts, ...w.claim.assumptions]
		).map((f) => f.id),
	);
	const ids = new Set<string>();
	for (const [i, e] of w.entities.entries()) {
		entity(e, "entities[" + i + "]", new Set());
		requireAt(e.role === "evidence", "entities[" + i + "].role");
		requireAt(!ids.has(e.id), "entities[" + i + "].id");
		requireAt(
			e.evidence!.every((id) => refs.has(id)),
			"entities[" + i + "].evidence",
		);
		ids.add(e.id);
	}
	return freeze({ world: w, result });
}

function integrate(
	s: Snapshot,
	g: number,
	hz: number,
	motion: ReturnType<typeof createMotion>,
	rebuild: boolean,
	solarActive: boolean,
	contacts: Map<string, { reach: string; generation: number }>,
	maxPairs: number | undefined,
) {
	const active = s.bodies.filter(
		(b) => b.positionM && b.orientation && b.source.role !== "static",
	);
	let rows: Float64Array | undefined;
	if (rebuild) {
		rows = new Float64Array(active.length * 14);
		for (const [i, b] of active.entries()) {
			const k = i * 14;
			// Contact owns translation. Keep only spin in the persistent motion rows.
			if (maxPairs === undefined) {
				rows.set(b.positionM!, k);
				rows.set(b.velocityMps, k + 3);
			}
			rows.set(b.orientation!, k + 6);
			rows.set(b.angularRadps, k + 10);
			rows[k + 13] =
				maxPairs === undefined && b.source.role === "dynamic" ? g : 0;
		}
	}
	let data: Float64Array;
	if (contacts.size) {
		const beds: number[] = [];
		for (const [i, b] of active.entries()) {
			const site = contacts.get(b.id);
			if (!site) continue;
			const shape = b.source.shape;
			requireAt(
				site.generation === b.generation && shape?.kind === "sphere",
				"terrain.contact",
			);
			beds.push(i, Number(s.bedMm![site.reach]), shape.radiusM);
		}
		requireAt(beds.length === contacts.size * 3, "terrain.contact");
		data = motion.stage_beds(rows, hz, new Float64Array(beds));
	} else data = motion.stage(rows, hz);
	requireAt(data.length === active.length * 14, "motion.rows");
	if (maxPairs !== undefined && active.length) {
		const packed = new Float64Array(active.length * 10);
		for (const [i, b] of active.entries()) {
			const shape = b.source.shape;
			requireAt(shape?.kind === "sphere", "contact.shape");
			packed.set(
				[
					b.generation,
					0,
					...b.positionM!,
					shape.radiusM,
					b.massKg!,
					...b.velocityMps,
				],
				10 * i,
			);
		}
		contactStep(packed, hz, maxPairs, g);
		for (const [i, b] of active.entries()) {
			const j = 10 * i;
			b.positionM = [packed[j + 2], packed[j + 3], packed[j + 4]];
			b.velocityMps = [packed[j + 7], packed[j + 8], packed[j + 9]];
		}
	}
	for (const [i, b] of active.entries()) {
		const k = i * 14;
		if (maxPairs === undefined) {
			b.positionM = [data[k], data[k + 1], data[k + 2]];
			b.velocityMps = [data[k + 3], data[k + 4], data[k + 5]];
		}
		b.orientation = [data[k + 6], data[k + 7], data[k + 8], data[k + 9]];
	}
	if (!s.links.length && !rebuild && !solarActive) return;
	const byId = new Map<string, Body>();
	for (const b of s.bodies) if (b.temperatureK !== null) byId.set(b.id, b);
	if (!s.links.length && !rebuild) return byId;
	const thermal =
		rebuild || solarActive ? new Float64Array(s.links.length * 5) : undefined;
	if (thermal)
		for (const [i, l] of s.links.entries()) {
			const a = byId.get(l.from)!,
				b = byId.get(l.to)!;
			thermal.set(
				[
					a.temperatureK!,
					b.temperatureK!,
					a.heatCapacityJPerK!,
					b.heatCapacityJPerK!,
					l.conductanceWPerK,
				],
				i * 5,
			);
		}
	const pairs = motion.pairs(thermal);
	requireAt(pairs.length === s.links.length * 5, "thermal.rows");
	for (const [i, l] of s.links.entries()) {
		byId.get(l.from)!.temperatureK = pairs[i * 5];
		byId.get(l.to)!.temperatureK = pairs[i * 5 + 1];
	}
	return byId;
}

function prepare(input: Simulation) {
	const w = structuredClone(input);
	const gravity = header(w, "simulation");
	keys(
		w,
		"$",
		"schemaVersion id profile mode entities modules clock links parcelLedger region pressure solar stands terrain",
	);
	keys(w.clock, "clock", "hz dispatch maxCatchUp");
	const { hz, dispatch, maxCatchUp = hz } = w.clock;
	requireAt(Number.isInteger(hz) && hz >= 1 && hz <= 3600, "clock.hz");
	requireAt(
		Number.isInteger(maxCatchUp) && maxCatchUp >= 1 && maxCatchUp <= 3600,
		"clock.maxCatchUp",
	);
	requireAt(dispatch === "elapsed" || dispatch === "fixed", "clock.dispatch");
	requireAt(Array.isArray(w.modules) && w.modules.length, "modules");
	let maxPairs: number | undefined;
	const enabled = new Set<string>();
	for (const [i, m] of w.modules.entries()) {
		const p = "modules[" + i + "]";
		keys(m, p, "provider config");
		if (m.provider === "sphere-contact@1") {
			keys(m.config, p + ".config", "maxPairs");
			maxPairs = m.config.maxPairs;
			requireAt(
				Number.isInteger(maxPairs) && maxPairs >= 0 && maxPairs <= 0xffffffff,
				p + ".config.maxPairs",
			);
		} else keys(m.config, p + ".config", "");
		requireAt(
			["free-flight@1", "thermal-pairs@1", "sphere-contact@1"].includes(
				m.provider,
			) && !enabled.has(m.provider),
			p + ".provider",
		);
		enabled.add(m.provider);
	}
	if (maxPairs !== undefined)
		requireAt(!enabled.has("free-flight@1"), "contact.provider");
	requireAt(w.links === undefined || Array.isArray(w.links), "links");
	function body(e: Entity, generation: number, path = "edit.entity"): Body {
		requireAt(e?.role !== "evidence", path + ".role");
		const result = { ...entity(e, path, enabled), generation };
		if (maxPairs !== undefined && result.positionM)
			requireAt(
				e.role === "dynamic" && e.shape?.kind === "sphere",
				path + ".contact",
			);
		return result;
	}
	const initial = apply(
		{ bodies: [], links: [], serial: 0 },
		[
			...Array.from(w.entities, (insert) => ({ insert })),
			...Array.from(w.links ?? [], (connect) => ({ connect })),
		],
		true,
	);
	const solar = w.solar;
	const targets =
		solar === undefined
			? undefined
			: new Map(initial.bodies.map((b) => [b.id, b]));
	function prepareSolar(a: SolarInterval) {
		keys(
			a,
			"solar",
			"target source revision latitudeDeg longitudeDeg startUnixS endUnixS towardSunENU directNormalWm2 diffuseHorizontalWm2 normalENU areaM2 albedo outgoingWm2 width spacingM column row sectors heightsM",
		);
		const target = targets?.get(a.target);
		requireAt(
			target &&
				target.source.role === "thermal" &&
				target.temperatureK !== null,
			"solar.target",
		);
		const automatic = a.towardSunENU === "usno@1";
		if (!automatic) vector(a.towardSunENU, "solar.towardSunENU");
		vector(a.normalENU, "solar.normalENU");
		const values = [
			a.source,
			a.revision,
			a.latitudeDeg,
			a.longitudeDeg,
			a.startUnixS,
			a.endUnixS,
			...(a.towardSunENU === "usno@1" ? [0, 0, 0] : a.towardSunENU),
			a.directNormalWm2,
			a.diffuseHorizontalWm2,
			...a.normalENU,
			a.areaM2,
			a.albedo,
			a.outgoingWm2,
			a.width,
			a.spacingM,
			a.column,
			a.row,
			a.sectors,
		];
		requireAt(
			values.every(Number.isFinite) &&
				Array.isArray(a.heightsM) &&
				Array.from(a.heightsM).every(Number.isFinite),
			"solar",
		);
		const ticks = (a.endUnixS - a.startUnixS) * hz;
		requireAt(Number.isSafeInteger(ticks) && ticks > 0, "solar.interval");
		const [directJ, diffuseJ, incidentJ, reflectedJ, outgoingJ, storedDeltaJ] =
			solarTick(
				new Float64Array(values),
				new Float64Array(a.heightsM),
				hz,
				automatic,
			);
		return {
			generation: target.generation,
			ticks,
			energy: {
				directJ,
				diffuseJ,
				incidentJ,
				reflectedJ,
				outgoingJ,
				storedDeltaJ,
			},
		};
	}
	const tracks = new Map<string, ReturnType<typeof prepareSolar>[]>();
	if (solar !== undefined) {
		const intervals = Array.isArray(solar) ? solar : [solar];
		requireAt(intervals.length > 0, "solar");
		const ends = new Map<string, number>();
		for (const a of intervals) {
			const entry = prepareSolar(a);
			const track = tracks.get(a.target) ?? [];
			requireAt(
				a.startUnixS === (ends.get(a.target) ?? intervals[0].startUnixS),
				"solar.continuity",
			);
			entry.ticks += track.at(-1)?.ticks ?? 0;
			requireAt(Number.isSafeInteger(entry.ticks), "solar.duration");
			track.push(entry);
			tracks.set(a.target, track);
			ends.set(a.target, a.endUnixS);
		}
		for (const end of ends.values())
			requireAt(end === ends.get(intervals[0].target), "solar.coverage");
	}
	const packed =
		w.parcelLedger === undefined ? null : ledgerWords(w.parcelLedger);
	const region = w.region === undefined ? null : ledgerWords(w.region);
	requireAt(!region || (packed && dispatch === "fixed"), "region");
	const schedule = region && BigInt64Array.from([BigInt(hz), ...region]);
	if (packed) {
		try {
			const ledger = createParcelLedger(packed);
			try {
				if (schedule)
					initial.regionPlan = Array.from(ledger.regional(schedule), String);
			} finally {
				ledger.free();
			}
		} catch (cause) {
			throw new WorldInputError("parcelLedger", { cause });
		}
		initial.parcels = {};
		for (let i = 5; i < packed.length; i += 16)
			initial.parcels[String(packed[i])] = Array.from(
				packed.subarray(i + 1, i + 16),
				String,
			);
	}
	const contacts = new Map<string, { reach: string; generation: number }>();
	const smallestRadius = new Map<string, number>();
	const terrain = new Map<string, { reach: string; areaM2: number }>();
	if (w.terrain !== undefined) {
		requireAt(
			Array.isArray(w.terrain) && w.terrain.length > 0 && dispatch === "fixed",
			"terrain",
		);
		const bed: Record<string, string> = {};
		const bodies = new Map(initial.bodies.map((b) => [b.id, b]));
		for (const item of w.terrain) {
			keys(item, "terrain", "parcel reach elevationMm areaM2 contactSpheres");
			const { parcel, reach, elevationMm, areaM2 } = item;
			ledgerWords([parcel, reach, elevationMm]);
			positive(areaM2, "terrain.areaM2");
			requireAt(
				parcel !== reach &&
					initial.parcels?.[parcel]?.[2] === "4" &&
					initial.parcels?.[reach]?.[2] === "4" &&
					!terrain.has(parcel) &&
					!terrain.has(reach) &&
					!Object.hasOwn(bed, reach) &&
					!Object.hasOwn(bed, parcel),
				"terrain.mapping",
			);
			if (item.contactSpheres !== undefined) {
				requireAt(maxPairs === undefined, "contact.provider");
				requireAt(
					Array.isArray(item.contactSpheres) && item.contactSpheres.length > 0,
					"terrain.contactSpheres",
				);
				requireAt(Math.abs(Number(elevationMm)) < 2 ** 52, "terrain.range");
				let minimum = Infinity;
				for (const id of item.contactSpheres) {
					const b = bodies.get(id);
					requireAt(
						b?.source.role === "dynamic" &&
							b.source.shape?.kind === "sphere" &&
							b.positionM &&
							!contacts.has(id),
						"terrain.contact",
					);
					const floor = bedFloor(Number(elevationMm), b.source.shape.radiusM);
					requireAt(
						floor !== undefined && b.positionM[1] >= floor,
						"terrain.contact",
					);
					minimum = Math.min(minimum, b.source.shape.radiusM);
					contacts.set(id, { reach, generation: b.generation });
				}
				smallestRadius.set(reach, minimum);
			}
			bed[reach] = elevationMm;
			terrain.set(parcel, { reach, areaM2 });
		}
		initial.bedMm = bed;
	}
	const stems = new Map<bigint, { material: Float64Array; evidence: string }>();
	const modes = new Map<string, [number, number, number]>();
	const feedback = new Set<string>();
	const stands = new Map<string, BigInt64Array>();
	if (w.stands !== undefined) {
		requireAt(
			Array.isArray(w.stands) && w.stands.length > 0 && dispatch === "fixed",
			"stands",
		);
		const ids = new Set<bigint>();
		for (const stand of w.stands) {
			keys(stand, "stand", "anchor trees stems windFeedback");
			requireAt(
				typeof stand.anchor === "string" &&
					initial.parcels &&
					Object.hasOwn(initial.parcels, stand.anchor) &&
					!stands.has(stand.anchor),
				"stand.anchor",
			);
			const trees = ledgerWords(stand.trees);
			canopyShares(trees, new BigInt64Array(4));
			for (let i = 0; i < trees.length; i += 3) {
				requireAt(!ids.has(trees[i]), "stand.id");
				ids.add(trees[i]);
			}
			if (stand.stems !== undefined) {
				requireAt(
					Array.isArray(stand.stems) && stand.stems.length === trees.length / 3,
					"stand.stems",
				);
				for (const [i, stem] of stand.stems.entries()) {
					keys(
						stem,
						"stem",
						"id heightM diameterM youngPa strengthPa evidence sway",
					);
					label(stem.evidence, "stem.evidence");
					const id = trees[3 * i];
					const params = [
						stem.heightM,
						stem.diameterM,
						stem.youngPa,
						stem.strengthPa,
					];
					requireAt(
						stem.id === String(id) && params.every(Number.isFinite),
						"stem.material",
					);
					const material = new Float64Array(params);
					canopyStem(material, new BigInt64Array(3), hz);
					if (stem.sway !== undefined) {
						keys(stem.sway, "stem.sway", "frequencyHz dampingRatio");
						const mode: [number, number, number] = [
							stem.heightM,
							stem.sway.frequencyHz,
							stem.sway.dampingRatio,
						];
						requireAt(mode.every(Number.isFinite), "stem.sway");
						const state = canopySway(
							new Float64Array(4),
							new Float64Array(2),
							...mode,
							hz,
						);
						initial.sway ??= {};
						initial.sway[stem.id] = Array.from(state);
						modes.set(stem.id, mode);
					}
					stems.set(id, { material, evidence: stem.evidence });
				}
			}
			requireAt(
				stand.windFeedback === undefined ||
					typeof stand.windFeedback === "boolean",
				"stand.windFeedback",
			);
			if (stand.windFeedback) {
				requireAt(
					stand.stems?.some((stem) => stem.sway !== undefined),
					"stand.windFeedback",
				);
				feedback.add(stand.anchor);
			}
			stands.set(stand.anchor, trees);
		}
	}
	const pressure = w.pressure;
	const forcing = pressure?.forcing;
	function samplePressure(tick: number, prior?: number[]) {
		const { bands } = pressure!;
		const input = new Float64Array(6 + 7 * bands.length);
		input.set([forcing!.seed, tick, 0, 1 / hz, 0, bands.length]);
		// No spatial samples. periodicPressure owns the wave vectors.
		for (const [i, [, , sd, a, b]] of bands.entries()) {
			input.set(
				[
					i,
					forcing!.tauS[i],
					0,
					0,
					sd,
					prior?.[2 * i] ?? a,
					prior?.[2 * i + 1] ?? b,
				],
				6 + 7 * i,
			);
		}
		return Array.from(fieldSpectrum(input));
	}
	function waveBudget(prior?: number[], coefficients?: number[]) {
		const { widthM, lengthM, viscosityM2s, bands } = pressure!;
		const data = new Float64Array(5 + bands.length * 9);
		data.set([
			widthM,
			lengthM,
			prior?.at(-1) ?? 0,
			prior ? 1 / hz : 0,
			viscosityM2s,
		]);
		for (const [j, band] of bands.entries()) {
			const i = 12 * j;
			data.set(band, 5 + 9 * j);
			if (coefficients) {
				data[8 + 9 * j] = coefficients[2 * j];
				data[9 + 9 * j] = coefficients[2 * j + 1];
			}
			if (prior)
				data.set(
					[prior[i], prior[i + 1], prior[i + 6], prior[i + 7]],
					10 + 9 * j,
				);
		}
		return Array.from(periodicPressure(data));
	}
	if (pressure !== undefined) {
		keys(pressure, "pressure", "widthM lengthM viscosityM2s bands forcing");
		requireAt(
			initial.regionPlan?.length === 9 &&
				[pressure.widthM, pressure.lengthM, pressure.viscosityM2s].every(
					Number.isFinite,
				) &&
				Array.isArray(pressure.bands) &&
				pressure.bands.every(
					(b) => Array.isArray(b) && b.length === 5 && b.every(Number.isFinite),
				),
			"pressure",
		);
		try {
			if (forcing !== undefined) {
				keys(forcing, "pressure.forcing", "seed tauS");
				requireAt(
					Number.isInteger(forcing.seed) &&
						Array.isArray(forcing.tauS) &&
						forcing.tauS.length === pressure.bands.length &&
						Array.from(forcing.tauS).every(Number.isFinite),
					"pressure.forcing",
				);
				initial.pressureCoefficients = samplePressure(0);
			}
			initial.pressure = waveBudget(undefined, initial.pressureCoefficients);
		} catch (cause) {
			throw new WorldInputError("pressure", { cause });
		}
	}
	const config = freeze({
		definition: w,
		initial,
		units: "SI",
		frame: "right-handed-Y-up",
		medium: "vacuum",
		bounds: "unbounded",
		gravityMps2: [0, gravity, 0],
		dt: 1 / hz,
	});
	function partition(changes: readonly Edit[]) {
		const edits: Edit[] = [];
		const batches: string[][] = [];
		let coefficients: number[] | undefined;
		for (const change of changes) {
			if (change && typeof change === "object" && "exchanges" in change) {
				keys(change, "edit", "exchanges");
				requireAt(
					schedule && !pressure && Array.isArray(change.exchanges),
					"edit.exchanges",
				);
				batches.push(change.exchanges);
			} else if (
				change &&
				typeof change === "object" &&
				"pressureCoefficients" in change
			) {
				keys(change, "edit", "pressureCoefficients");
				const values = change.pressureCoefficients;
				requireAt(
					pressure &&
						!forcing &&
						!coefficients &&
						Array.isArray(values) &&
						values.length === 2 * pressure.bands.length &&
						Array.from(values).every(Number.isFinite),
					"edit.pressureCoefficients",
				);
				coefficients = values;
			} else edits.push(change);
		}
		if (feedback.size) {
			const missing = new Set(feedback);
			for (const edit of edits) {
				if (!edit || typeof edit !== "object" || !("canopy" in edit)) continue;
				const anchor = edit.canopy?.parcels?.[10];
				if (feedback.has(anchor))
					requireAt(missing.delete(anchor), "stand.windFeedback");
			}
			requireAt(!missing.size, "stand.windFeedback");
		}
		return { edits, batches, coefficients };
	}
	function apply(
		previous: Snapshot,
		changes: readonly Edit[],
		initializing = false,
	): Snapshot {
		const names = new Map<string, number>();
		function key(id: string) {
			label(id, "registry.id");
			if (!names.has(id)) names.set(id, names.size + 1);
			return names.get(id)!;
		}
		const words: number[] = [];
		const sources: (Body | Link | null)[] = [];
		function addBody(op: number, b: Body, generation: number) {
			words.push(op, key(b.id), generation, Number(b.temperatureK !== null));
			sources.push(b);
		}
		function addLink(op: number, l: Link) {
			keys(l, "links", "id from to conductanceWPerK");
			requireAt(
				Number.isFinite(l.conductanceWPerK) && l.conductanceWPerK >= 0,
				"links." + l.id,
			);
			words.push(op, key(l.id), key(l.from), key(l.to));
			sources.push(l);
		}
		for (const b of previous.bodies) addBody(0, b, b.generation);
		for (const l of previous.links) addLink(1, l);
		for (const [index, c] of changes.entries()) {
			keys(
				c,
				"edit",
				"insert connect disconnect remove replace with convert basin canopy catchment slope slide",
			);
			if ("slide" in c) {
				keys(c, "edit", "slide");
				const a = c.slide;
				keys(a, "slide", "parcel owner revision riseM runM friction evidence");
				label(a.evidence, "slide.evidence");
				requireAt(
					packed &&
						dispatch === "fixed" &&
						[a.riseM, a.runM, a.friction].every(Number.isFinite),
					"slide",
				);
				ledgerWords([a.parcel, a.owner, a.revision]);
				continue;
			}
			if ("slope" in c) {
				keys(c, "edit", "slope");
				const a = c.slope;
				keys(
					a,
					"slope",
					"id model evidence riseM runM verticalDepthM bulkDensityKgM3 frictionDeg cohesionPa rootCohesionPa surchargePa porePressurePa groundwater detach",
				);
				label(a.id, "slope.id");
				label(a.evidence, "slope.evidence");
				if (a.detach !== undefined) {
					keys(a.detach, "slope.detach", "parcel owner revision bodyOwner");
					requireAt(
						packed && a.detach.parcel !== a.groundwater?.parcel,
						"slope.detach",
					);
					ledgerWords([
						a.detach.parcel,
						a.detach.owner,
						a.detach.revision,
						a.detach.bodyOwner,
					]);
				}
				const g = a.groundwater;
				if (g !== undefined) {
					keys(
						g,
						"slope.groundwater",
						"parcel owner areaM2 specificYield zeroDepthM",
					);
					requireAt(
						packed &&
							a.porePressurePa === undefined &&
							[g.areaM2, g.specificYield, g.zeroDepthM].every(Number.isFinite),
						"slope.groundwater",
					);
					ledgerWords([g.parcel, g.owner]);
				} else
					requireAt(Number.isFinite(a.porePressurePa), "slope.porePressurePa");
				requireAt(
					a.model === "infinite-slope@1" &&
						[
							a.riseM,
							a.runM,
							a.verticalDepthM,
							a.bulkDensityKgM3,
							a.frictionDeg,
							a.cohesionPa,
							a.rootCohesionPa,
							a.surchargePa,
						].every(Number.isFinite),
					"slope",
				);
				continue;
			}
			if ("catchment" in c) {
				keys(c, "edit", "catchment");
				keys(
					c.catchment,
					"catchment",
					"parcels capacityMg fieldMg intakeMg percolationMg aquiferCapacityMg flowMg reachMm outletMm channel",
				);
				const channel = c.catchment.channel;
				requireAt(
					(channel === undefined) !== (c.catchment.flowMg === undefined),
					"catchment.flow",
				);
				if (channel !== undefined) {
					keys(channel, "catchment.channel", "lengthM widthM manningN");
					for (const value of [
						channel.lengthM,
						channel.widthM,
						channel.manningN,
					])
						positive(value, "catchment.channel");
					requireAt(dispatch === "fixed", "catchment.clock");
				}
				requireAt(
					packed &&
						Array.isArray(c.catchment.parcels) &&
						c.catchment.parcels.length === 10,
					"catchment.parcels",
				);
				continue;
			}
			if ("canopy" in c) {
				keys(c, "edit", "canopy");
				const a = c.canopy;
				keys(
					a,
					"edit.canopy",
					"parcels rainMg capacityMg coverPpm demandMg densityKgM3 dragAreaM2 refine",
				);
				requireAt(
					packed &&
						Array.isArray(a.parcels) &&
						a.parcels.length === 12 &&
						Number.isFinite(a.densityKgM3) &&
						Number.isFinite(a.dragAreaM2) &&
						(a.refine === undefined ||
							(typeof a.refine === "boolean" &&
								(!a.refine || stands.has(a.parcels[10])))),
					"edit.canopy",
				);
				continue;
			}
			if ("basin" in c) {
				keys(c, "edit", "basin");
				keys(c.basin, "edit.basin", "parcel owner geometry receiver");
				const receiver = c.basin.receiver;
				if (receiver !== undefined) {
					keys(receiver, "edit.basin.receiver", "parcel owner dimensionsM");
					vector(receiver.dimensionsM, "edit.basin.receiver.dimensionsM");
					requireAt(
						ledgerWords([receiver.parcel, receiver.owner]).every((v) => v > 0n),
						"edit.basin.receiver",
					);
				}
				const { parcel, owner, geometry } = c.basin;
				requireAt(
					packed &&
						gravity < 0 &&
						ledgerWords([parcel, owner]).every((v) => v > 0n),
					"edit.basin",
				);
				requireAt(
					Array.isArray(geometry) &&
						geometry.length >= 4 &&
						geometry.length % 4 === 0 &&
						Array.from(geometry).every(Number.isFinite),
					"edit.basin.geometry",
				);
				continue;
			}
			if ("convert" in c) {
				keys(c, "edit", "convert");
				requireAt(
					packed && ledgerWords(c.convert).length === 22,
					"edit.convert",
				);
				continue;
			}
			if ("insert" in c) {
				keys(c, "edit", "insert");
				addBody(
					2,
					body(
						c.insert,
						0,
						initializing ? "entities[" + index + "]" : "edit.entity",
					),
					0,
				);
			} else if ("connect" in c) {
				keys(c, "edit", "connect");
				addLink(5, c.connect);
			} else if ("disconnect" in c) {
				keys(c, "edit", "disconnect");
				words.push(6, key(c.disconnect), 0, 0);
				sources.push(null);
			} else {
				requireAt("remove" in c || "replace" in c, "edit");
				const target = "remove" in c ? c.remove : c.replace;
				keys(target, "edit.target", "id generation");
				const { id, generation } = target;
				requireAt(!contacts.has(id), "terrain.contact");
				requireAt(!tracks.has(id), "solar.target");
				requireAt(
					Number.isInteger(generation) &&
						generation > 0 &&
						generation <= 0xffffffff,
					"edit.target.generation",
				);
				if ("remove" in c) {
					keys(c, "edit", "remove");
					words.push(4, key(id), target.generation, 0);
					sources.push(null);
				} else {
					keys(c, "edit", "replace with");
					requireAt(c.with?.id === id, "edit.with.id");
					addBody(3, body(c.with, 0), target.generation);
				}
			}
		}
		let result: Uint32Array;
		try {
			result = registryEdit(previous.serial, new Uint32Array(words));
		} catch (error) {
			if (typeof error !== "string") throw error;
			throw new WorldInputError("registry", { cause: error });
		}
		const next: Snapshot = { serial: result[0], bodies: [], links: [] };
		for (let i = 1; i < result.length; i += 2) {
			const item = sources[result[i]],
				generation = result[i + 1];
			if (generation) next.bodies.push({ ...(item as Body), generation });
			else next.links.push(item as Link);
		}
		return next;
	}
	function create() {
		let motion: ReturnType<typeof createMotion>;
		type Counts = ReturnType<ReturnType<typeof createParcelLedger>["counts"]>;
		let published: Counts | null = null;
		let pending: Counts | null = null;
		const plugin: Plugin = {
			id: "entities",
			revision: pressure
				? forcing
					? "18"
					: "17"
				: maxPairs !== undefined
					? gravity === 0
						? "15"
						: "16"
					: contacts.size
						? "14"
						: terrain.size
							? "13"
							: feedback.size
								? "12"
								: modes.size
									? "11"
									: stems.size
										? "10"
										: stands.size
											? "9"
											: Array.isArray(solar)
												? "8"
												: solar
													? "7"
													: schedule
														? "6"
														: packed
															? "5"
															: "4",
			phase: "integration",
			config,
			create() {
				motion = createMotion();
				const ledger = packed ? createParcelLedger(packed) : null;
				published = pending = ledger?.counts() ?? null;
				return {
					shareUnchanged: true,
					dispose() {
						ledger?.free();
						motion.free();
					},
					initial,
					update({ previous, commands, tick, emit }) {
						requireAt(commands.length <= 1, "edit.batch");
						const [changes = []] = commands;
						requireAt(
							Array.isArray(changes) &&
								(!commands.length || changes.length > 0),
							"edit",
						);
						const prior = previous.entities as Snapshot;
						const targets = modes.size
							? new Map<string, Float64Array>()
							: undefined;
						const { edits, batches, coefficients } = partition(
							changes as Edit[],
						);
						const s = edits.length
							? apply(prior, edits)
							: {
									...prior,
									bodies: prior.bodies.map((b) =>
										b.source.role === "static" && b.temperatureK === null
											? b
											: { ...b },
									),
								};
						if (prior.bedMm) s.bedMm = { ...prior.bedMm };
						const bodies = integrate(
							s,
							gravity,
							hz,
							motion,
							tick === 1 || edits.length > 0,
							tracks.size > 0,
							contacts,
							maxPairs,
						);
						if (bodies && tracks.size) {
							for (const [id, track] of tracks) {
								let lo = 0,
									hi = track.length;
								while (lo < hi) {
									const mid = Math.floor((lo + hi) / 2);
									if (track[mid].ticks < tick) lo = mid + 1;
									else hi = mid;
								}
								const forcing = track[lo];
								requireAt(forcing, "solar.coverage");
								const b = bodies.get(id);
								requireAt(
									b && b.generation === forcing.generation,
									"solar.target",
								);
								b.temperatureK = applyEnergy(
									b.temperatureK!,
									b.heatCapacityJPerK!,
									forcing.energy.storedDeltaJ,
								);
								emit({ kind: "solar", target: b.id, ...forcing.energy });
							}
						}
						const detached: string[][] = [];
						const evaluated = new Set<string>();
						for (const edit of edits) {
							if (!("slope" in edit)) continue;
							const a = edit.slope;
							const g = a.groundwater;
							const pressure = g
								? ledger!.porePressure(
										ledgerWords([g.parcel, g.owner]),
										new Float64Array([
											g.areaM2,
											g.specificYield,
											g.zeroDepthM,
											a.verticalDepthM,
											-gravity,
										]),
									)
								: a.porePressurePa!;
							const [effectiveNormalPa, drivingPa, resistancePa, factor] =
								slopeBalance(
									new Float64Array([
										a.riseM,
										a.runM,
										a.verticalDepthM,
										a.bulkDensityKgM3,
										a.frictionDeg,
										a.cohesionPa,
										a.rootCohesionPa,
										a.surchargePa,
										-gravity,
										pressure,
									]),
								);
							if (a.detach) {
								const d = a.detach;
								requireAt(!evaluated.has(d.parcel), "slope.duplicate");
								evaluated.add(d.parcel);
								const proposal = ledger!.detach(
									ledgerWords([d.parcel, d.owner, d.revision, d.bodyOwner]),
									factor,
								);
								if (proposal.length) {
									const site = terrain.get(d.parcel);
									if (site) {
										s.bedMm![site.reach] = String(
											ledger!.loweredBed(
												BigInt(d.parcel),
												BigInt(prior.bedMm![site.reach]),
												site.areaM2,
												a.bulkDensityKgM3,
												a.verticalDepthM,
											),
										);
										const radius = smallestRadius.get(site.reach);
										if (radius !== undefined)
											requireAt(
												bedFloor(Number(s.bedMm![site.reach]), radius) !==
													undefined,
												"terrain.range",
											);
									}
									detached.push(Array.from(proposal, String));
									emit({
										kind: "detachment",
										id: a.id,
										parcel: d.parcel,
										bodyOwner: d.bodyOwner,
										evidence: a.evidence,
									});
								}
							}
							emit({
								kind: "slopeBalance",
								...(g ? { porePressurePa: pressure, parcel: g.parcel } : {}),
								id: a.id,
								model: a.model,
								evidence: a.evidence,
								effectiveNormalPa,
								drivingPa,
								resistancePa,
								factor,
							});
						}
						if (ledger) {
							const routes = (changes as Edit[]).flatMap((edit) => {
								if (!("catchment" in edit)) return [];
								const a = edit.catchment;
								return [
									{
										...a,
										reachMm: prior.bedMm?.[a.parcels[6]] ?? a.reachMm,
										outletMm: prior.bedMm?.[a.parcels[8]] ?? a.outletMm,
									},
								];
							});
							let routed = false;
							const rows = (changes as Edit[]).flatMap((edit) => {
								if ("convert" in edit) return [edit.convert];
								if ("slide" in edit) {
									const a = edit.slide;
									const values = ledger.slide(
										ledgerWords([a.parcel, a.owner, a.revision]),
										new Float64Array([a.riseM, a.runM, a.friction, -gravity]),
										hz,
									);
									emit({
										kind: "slide",
										parcel: a.parcel,
										evidence: a.evidence,
										dxUm: String(values[0]),
										dyUm: String(values[1]),
									});
									return [Array.from(values.subarray(2), String)];
								}
								if ("catchment" in edit) {
									if (routed) return [];
									routed = true;
									const net = ledger.catchment(
										ledgerWords(
											routes.flatMap((a) => [
												...a.parcels,
												a.capacityMg,
												a.fieldMg,
												a.intakeMg,
												a.percolationMg,
												a.aquiferCapacityMg,
												a.channel
													? String(
															ledger.manning(
																ledgerWords([
																	a.parcels[6],
																	a.reachMm,
																	a.outletMm,
																]),
																new Float64Array([
																	a.channel.lengthM,
																	a.channel.widthM,
																	a.channel.manningN,
																]),
																hz,
															),
														)
													: a.flowMg!,
												a.reachMm,
												a.outletMm,
											]),
										),
									);
									for (const [index, a] of routes.entries()) {
										const [infiltrationMg, rechargeMg, runoffMg, exportMg] =
											Array.from(
												net.subarray(index * 4, index * 4 + 4),
												String,
											);
										emit({
											kind: "catchment",
											surface: a.parcels[0],
											outlet: a.parcels[8],
											infiltrationMg,
											rechargeMg,
											runoffMg,
											exportMg,
										});
									}
									const offset = routes.length * 4;
									return Array.from(
										{ length: (net.length - offset) / 22 },
										(_, i) =>
											Array.from(
												net.subarray(offset + 22 * i, offset + 22 * i + 22),
												String,
											),
									);
								}
								if ("canopy" in edit) {
									const a = edit.canopy;
									const members = feedback.has(a.parcels[10])
										? stands.get(a.parcels[10])
										: undefined;
									const crowns = new Float64Array(members?.length ?? 0);
									if (members)
										for (let i = 0; i < members.length; i += 3) {
											const state = prior.sway?.[String(members[i])];
											crowns[i] = Number(members[i + 2]);
											crowns[i + 1] = state?.[2] ?? 0;
											crowns[i + 2] = state?.[3] ?? 0;
										}
									const net = ledger.canopy(
										ledgerWords([
											...a.parcels,
											a.rainMg,
											a.capacityMg,
											a.coverPpm,
											a.demandMg,
										]),
										hz,
										a.densityKgM3,
										a.dragAreaM2,
										crowns,
									);
									const [
										interceptedMg,
										throughfallMg,
										drainageMg,
										evaporationMg,
										retainedMg,
										...impulseMicroNs
									] = Array.from(net.subarray(0, 8), String);
									emit({
										kind: "canopy",
										anchor: a.parcels[10],
										interceptedMg,
										throughfallMg,
										drainageMg,
										evaporationMg,
										retainedMg,
										impulseMicroNs,
									});
									if (
										a.refine ||
										stems.has(stands.get(a.parcels[10])?.[0] ?? 0n)
									) {
										const trees = stands.get(a.parcels[10])!;
										const shares = canopyShares(trees, net.subarray(4, 8));
										for (let i = 0; i < shares.length; i += 5) {
											const stem = stems.get(shares[i]);
											if (!stem) continue;
											const [momentNm, limitNm, dxM, dzM, over] = canopyStem(
												stem.material,
												shares.subarray(i + 2, i + 5),
												hz,
											);
											if (modes.has(String(shares[i])))
												targets?.set(
													String(shares[i]),
													new Float64Array([dxM, dzM]),
												);
											emit({
												kind: "stemLoad",
												tree: String(shares[i]),
												evidence: stem.evidence,
												momentNm,
												limitNm,
												dxM,
												dzM,
												overloaded: over === 1,
											});
										}
										if (a.refine)
											emit({
												kind: "canopyShares",
												anchor: a.parcels[10],
												rows: Array.from(shares, String),
											});
									}
									return Array.from({ length: (net.length - 8) / 22 }, (_, i) =>
										Array.from(net.subarray(8 + 22 * i, 30 + 22 * i), String),
									);
								}
								if (!("basin" in edit)) return [];
								const { parcel, owner, geometry } = edit.basin;
								const data = new Float64Array(geometry.length + 1);
								data.set(geometry.slice(0, 4));
								data[4] = -gravity;
								data.set(geometry.slice(4), 5);
								const receiver = edit.basin.receiver;
								if (receiver) {
									const ids = ledgerWords([
										parcel,
										owner,
										receiver.parcel,
										receiver.owner,
									]);
									const route = new Float64Array(data.length + 3);
									route.set(receiver.dimensionsM);
									route.set(data, 3);
									const pair = ledger.route(ids, route);
									return [
										Array.from(pair.subarray(0, 22), String),
										Array.from(pair.subarray(22), String),
									];
								}
								return [
									Array.from(
										ledger.basin(BigInt(parcel), BigInt(owner), data),
										String,
									),
								];
							});
							for (const row of detached) rows.push(row);
							if (schedule) {
								if (pressure) {
									if (forcing)
										s.pressureCoefficients = samplePressure(
											tick,
											prior.pressureCoefficients,
										);
									s.pressure = waveBudget(
										prior.pressure,
										s.pressureCoefficients ?? coefficients,
									);
									batches.push([
										...prior.regionPlan!,
										"1",
										"0",
										String(s.pressure.at(-2)),
										"0",
										"0",
										"0",
									]);
								}
								requireAt(batches.length === 1, "region.batch");
								const net = ledger.regional(schedule, ledgerWords(batches[0]));
								for (let i = 0; i < net.length; i += 22)
									rows.push(Array.from(net.subarray(i, i + 22), String));
							}
							const words = ledgerWords([
								String(tick - 1),
								String(tick),
								...rows.flat(),
							]);
							if (targets) {
								s.sway = {};
								const zero = new Float64Array(2);
								for (const [id, mode] of modes) {
									s.sway[id] = Array.from(
										canopySway(
											new Float64Array(prior.sway![id]),
											targets.get(id) ?? zero,
											...mode,
											hz,
										),
									);
								}
							}
							const result = ledger.commit(words);
							if (rows.length) pending = ledger.counts();
							if (schedule)
								s.regionPlan = Array.from(ledger.regional(schedule), String);
							const parcels = prior.parcels!;
							s.parcels = rows.length ? { ...parcels } : parcels;
							for (const [i, row] of rows.entries()) {
								const start = i * 20;
								const parcel = row[0];
								s.parcels[parcel] = row.slice(2, 17);
								emit({
									kind: "conversion",
									parcel,
									change: row,
									previous: Array.from(
										result.subarray(start, start + 15),
										String,
									),
									residual: Array.from(
										result.subarray(start + 15, start + 20),
										String,
									),
								});
							}
						}
						return s;
					},
				};
			},
		};
		const app = createApplication(hz, [plugin], maxCatchUp);
		app.onCommit(() => {
			requireAt(motion.commit(), "motion.commit");
			published = pending;
		});
		return {
			...app,
			parcelCounts() {
				app.readState();
				return published;
			},
		};
	}
	return { config, apply, create, partition, feedback };
}

export function resolveWorld(input: Simulation) {
	return prepare(input).config;
}
export function replayWorld(
	input: Simulation,
	record: Recording,
	observe?: (frame: Frame) => void,
) {
	return replay(prepare(input).create, record, observe);
}

export function verifyWorldReplay(
	input: Simulation,
	record: Recording,
	expected: readonly Frame[],
) {
	return verifyReplay(prepare(input).create, record, expected);
}

export function createWorld(input: Simulation) {
	return openWorld(input);
}

/** Replay a fixed-step log into a live world. Reacquire handles on the result. */
export function restoreWorld(
	input: Simulation,
	record: Recording,
	committed: Frame,
) {
	return openWorld(input, { record, committed });
}

function openWorld(
	input: Simulation,
	recovery?: { record: Recording; committed: Frame },
) {
	const { config, apply, create, partition, feedback } = prepare(input);
	if (recovery)
		requireAt(config.definition.clock.dispatch === "fixed", "clock.dispatch");
	const app = recovery
		? restoreApplication(create, recovery.record, recovery.committed)
		: create();
	const queued = new Set<number>();
	if (recovery) {
		try {
			const { ticks, commands } = app.recording();
			for (const { tick, value } of commands) {
				if (tick <= ticks) continue;
				requireAt(!queued.has(tick), "edit.batch");
				requireAt(
					Array.isArray(value) &&
						value.length > 0 &&
						value.every(
							(item) =>
								item && typeof item === "object" && !Array.isArray(item),
						),
					"edit",
				);
				partition(value as Edit[]);
				queued.add(tick);
			}
		} catch (error) {
			app.dispose();
			throw error;
		}
	}
	let handles = new WeakSet<Handle>();
	const state = () => app.readState().state.entities as Snapshot;
	function read(handle: Handle) {
		requireAt(handles.has(handle), "stale handle");
		const b = state().bodies.find(
			(b) => b.id === handle.id && b.generation === handle.generation,
		);
		requireAt(b, "stale handle");
		return b;
	}
	function querySpheres(maxPairs: number, predict: boolean) {
		requireAt(
			Number.isInteger(maxPairs) && maxPairs >= 0 && maxPairs <= 0x7fffffff,
			"maxPairs",
		);
		const bodies = state().bodies.filter(
			(b) => b.positionM && b.source.shape?.kind === "sphere",
		);
		const stride = predict ? 8 : 4;
		const data = new Float64Array(stride * bodies.length);
		for (const [i, b] of bodies.entries()) {
			const shape = b.source.shape;
			if (shape?.kind === "sphere") {
				const offset = stride * i;
				data.set(b.positionM!, offset);
				data[offset + 3] = shape.radiusM;
				if (predict && b.source.role !== "static") {
					data.set(b.velocityMps, offset + 4);
					if (b.source.role === "dynamic")
						data[offset + 7] = config.gravityMps2[1];
				}
			}
		}
		try {
			const pairs = predict
				? motionPairs(data, config.definition.clock.hz, maxPairs)
				: spherePairs(data, maxPairs);
			return Array.from(
				{ length: pairs.length / 2 },
				(_, i) =>
					[bodies[pairs[2 * i]].id, bodies[pairs[2 * i + 1]].id] as const,
			);
		} catch (error) {
			if (typeof error !== "string") throw error;
			throw RangeError(error);
		}
	}
	function regionSeeds(seeds: readonly boolean[], expected?: number) {
		requireAt(Array.isArray(seeds), "region.seeds");
		const count = seeds.length;
		requireAt(expected === undefined || count === expected, "region.seeds");
		const flags: boolean[] = [];
		for (let i = 0; i < count; i++) {
			const flag = Object.hasOwn(seeds, i) ? seeds[i] : undefined;
			requireAt(
				typeof flag === "boolean",
				expected === undefined ? "region.seed" : "region.seeds",
			);
			flags.push(flag);
		}
		return flags;
	}
	function plan(
		regions: ReadonlyMap<string, number>,
		seeds: readonly boolean[],
		maxPairs: number,
		predict: boolean,
	) {
		const flags = regionSeeds(seeds);
		const assignments = new Map<string, number>();
		for (const b of state().bodies) {
			if (!b.positionM || b.source.shape?.kind !== "sphere") continue;
			const index = regions.get(b.id);
			requireAt(
				typeof index === "number" &&
					Number.isInteger(index) &&
					index >= 0 &&
					index < flags.length,
				"region.index",
			);
			assignments.set(b.id, index);
		}
		const contacts = querySpheres(maxPairs, predict);
		return { contacts, active: propagate(assignments, flags, contacts) };
	}
	function propagate(
		regions: ReadonlyMap<string, number>,
		flags: boolean[],
		contacts: readonly (readonly [string, string])[],
	) {
		const { links, bodies } = state();
		const temperatures = new Map<string, number>();
		if (links.length)
			for (const b of bodies)
				if (b.temperatureK !== null) temperatures.set(b.id, b.temperatureK);
		const count = flags.length;
		// A thermal endpoint outside the sphere partition stays awake.
		const external = Number(links.length > 0);
		const words = new Uint32Array(
			1 + count + external + 2 * (contacts.length + links.length),
		);
		words[0] = count + external;
		words.set(flags.map(Number), 1);
		let offset = 1 + count;
		if (external) words[offset++] = 1;
		for (const [a, b] of contacts) {
			words[offset++] = regions.get(a)!;
			words[offset++] = regions.get(b)!;
		}
		for (const { from, to } of links) {
			const source = regions.get(from) ?? count;
			// Report distinct committed inputs even below solver precision.
			if (temperatures.get(from) !== temperatures.get(to))
				words[1 + source] = 1;
			words[offset++] = source;
			words[offset++] = regions.get(to) ?? count;
		}
		return Array.from(wakeRegions(words).subarray(0, count), Boolean);
	}
	function createSphereRouter(
		initial: ReadonlyMap<string, number>,
		regionCount: number,
	) {
		requireAt(
			Number.isInteger(regionCount) &&
				regionCount > 0 &&
				regionCount <= 0xffffffff,
			"region.count",
		);
		function capture(
			assignments: ReadonlyMap<string, number>,
			owners?: Map<string, number>,
		) {
			const rows = new Map<
				string,
				{
					generation: number;
					region: number;
					index: number;
					temperatureK: number | null;
				}
			>();
			for (const b of state().bodies) {
				if (!b.positionM || b.source.shape?.kind !== "sphere") continue;
				const region = assignments.get(b.id);
				requireAt(
					typeof region === "number" &&
						Number.isInteger(region) &&
						region >= 0 &&
						region < regionCount,
					"region.index",
				);
				owners?.set(b.id, region);
				rows.set(b.id, {
					generation: b.generation,
					region,
					index: rows.size,
					temperatureK: b.temperatureK,
				});
			}
			requireAt(rows.size === assignments.size, "region.membership");
			return rows;
		}
		let prior = capture(initial);
		let tick = app.readState().tick;
		const epoch = handles;
		return {
			advance(
				assignments: ReadonlyMap<string, number>,
				seeds: readonly boolean[],
				maxPairs: number,
			) {
				const owners = new Map<string, number>();
				const flags = regionSeeds(seeds, regionCount);
				const now = app.readState().tick;
				requireAt(epoch === handles && now === tick + 1, "region.tick");
				const next = capture(assignments, owners);
				requireAt(next.size === prior.size, "region.membership");
				const pairs = querySpheres(maxPairs, false);
				const words = new Uint32Array(
					2 + regionCount + 4 * next.size + 2 * pairs.length,
				);
				words[0] = regionCount;
				words[1] = next.size;
				words.set(flags.map(Number), 2);
				let k = 2 + regionCount;
				for (const [id, b] of next) {
					const old = prior.get(id);
					requireAt(old, "region.membership");
					if (old.temperatureK !== b.temperatureK) words[2 + b.region] = 1;
					words[k++] = old.generation;
					words[k++] = old.region;
					words[k++] = b.generation;
					words[k++] = b.region;
				}
				for (const [a, b] of pairs) {
					words[k++] = next.get(a)!.index;
					words[k++] = next.get(b)!.index;
				}
				let result: Uint32Array;
				try {
					result = routeRegions(words);
				} catch (cause) {
					throw new WorldInputError("region.handoff", { cause });
				}
				const active = Array.from(result.subarray(0, regionCount), Boolean);
				const plan = {
					tick: now,
					active: state().links.length
						? propagate(owners, active, pairs)
						: active,
					contacts: pairs.map(([a, b], i) => ({
						a,
						b,
						owner: result[regionCount + i],
					})),
				};
				prior = next;
				tick = now;
				return plan;
			},
		};
	}
	return {
		config,
		createSphereRouter,
		sphereOverlaps: (maxPairs: number) => querySpheres(maxPairs, false),
		sphereWakePlan(
			regions: ReadonlyMap<string, number>,
			seeds: readonly boolean[],
			maxPairs: number,
		) {
			return plan(regions, seeds, maxPairs, false);
		},
		sphereMotionPlan(
			regions: ReadonlyMap<string, number>,
			seeds: readonly boolean[],
			maxPairs: number,
		) {
			const { contacts: candidates, active } = plan(
				regions,
				seeds,
				maxPairs,
				true,
			);
			return { candidates, active };
		},
		handle(id: string) {
			const b = state().bodies.find((b) => b.id === id);
			requireAt(b, "unknown entity");
			const h = Object.freeze({ id, generation: b.generation });
			handles.add(h);
			return h;
		},
		read,
		step(edits: readonly Edit[] = []) {
			requireAt(config.definition.clock.dispatch === "fixed", "clock.dispatch");
			requireAt(Array.isArray(edits), "edits");
			const next = app.readState().tick + 1;
			if (queued.has(next)) {
				requireAt(!edits.length, "edit.batch");
				return app.step();
			}
			requireAt(edits.length || !feedback.size, "stand.windFeedback");
			if (edits.length) {
				const entries = Array.from({ length: edits.length }, (_, i) => {
					const edit = edits[i];
					requireAt(
						edit && Object.getPrototypeOf(edit) === Object.prototype,
						"edit",
					);
					return { ...edit };
				});
				const changes: readonly Edit[] = structuredClone(entries);
				for (const edit of entries) {
					if ("remove" in edit) read(edit.remove);
					if ("replace" in edit) read(edit.replace);
				}
				const { edits: registry } = partition(changes);
				if (registry.length) apply(state(), registry);
				app.enqueue({
					tick: next,
					target: "entities",
					value: changes,
				});
			}
			return app.step();
		},
		advance(seconds: number) {
			requireAt(
				config.definition.clock.dispatch === "elapsed",
				"clock.dispatch",
			);
			return app.advance(seconds);
		},
		reset() {
			app.reset();
			queued.clear();
			handles = new WeakSet();
		},
		parcelCounts: app.parcelCounts,
		readState: app.readState,
		onCommit: app.onCommit,
		recording() {
			const record = app.recording();
			// Only restored commands were accepted before their step committed.
			const last = record.commands.at(-1);
			if (last && last.tick > record.ticks && !queued.has(last.tick))
				return freeze({ ...record, commands: record.commands.slice(0, -1) });
			return freeze(record);
		},
		dispose: app.dispose,
		assess(claim: Claim) {
			const evidence = snapshotClaim(claim);
			const frame = app.readState();
			return freeze({
				evidence,
				worldId: config.definition.id,
				profile: config.definition.profile,
				tick: frame.tick,
				result: evaluateClaim(evidence),
			});
		},
	};
}
