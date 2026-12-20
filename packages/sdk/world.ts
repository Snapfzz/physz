import {
	createApplication,
	type Frame,
	type Plugin,
	type Recording,
	replay,
	type Value,
	verifyReplay,
} from "./application.js";
import { assessClaim, type Claim } from "./evidence.js";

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
export type Simulation = Header & {
	mode: "simulation";
	clock: { hz: number; dispatch: "fixed" | "elapsed"; maxCatchUp?: number };
	modules: { provider: Provider; config: Record<string, never> }[];
	links?: Link[];
};
export type Assessment = Header & { mode: "assessment"; claim: Claim };
type Handle = { id: string; generation: number };
export type Edit =
	| { insert: Entity }
	| { remove: Handle }
	| { replace: Handle; with: Entity }
	| { connect: Link }
	| { disconnect: string };
type Change =
	| { insert: Entity }
	| { remove: string }
	| { replace: string; with: Entity }
	| { connect: Link }
	| { disconnect: string };

function requireAt(condition: unknown, path: string): asserts condition {
	if (!condition) throw TypeError("Invalid world input at " + path);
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
	const dynamic = e.role === "dynamic",
		kinematic = e.role === "kinematic";
	const spatial = dynamic || kinematic || e.role === "static";
	const allowed = dynamic
		? ["translation", "rotation", "thermal"]
		: spatial
			? ["pose", "thermal"]
			: e.role === "thermal"
				? ["thermal"]
				: e.role === "evidence"
					? ["evidence"]
					: [];
	requireAt(
		c.includes(allowed[0] as Entity["capabilities"][number]) &&
			Array.from(c).every((k) => allowed.includes(k)),
		path + ".role",
	);
	const spin = c.includes("rotation");
	if (spatial) {
		requireAt(enabled.has("free-flight@1"), path + ".provider");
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
		requireAt(
			e.massKg === undefined && e.shape === undefined,
			path + ".massKg",
		);
	} else requireAt(e.evidence === undefined, path + ".evidence");
	let volumeM3: number | null = null;
	const shape = e.shape;
	if (shape !== undefined)
		requireAt(shape && typeof shape === "object", path + ".shape");
	if (shape !== undefined) {
		if (shape?.kind === "sphere") {
			keys(shape, path + ".shape", "kind radiusM");
			volumeM3 =
				(4 * Math.PI * positive(shape.radiusM, path + ".shape.radiusM") ** 3) /
				3;
		} else {
			keys(shape, path + ".shape", "kind extentsM");
			requireAt(shape.kind === "box", path + ".shape.kind");
			vector(shape.extentsM, path + ".shape.extentsM");
			volumeM3 = shape.extentsM.reduce(
				(a, x) => a * positive(x, path + ".shape.extentsM"),
				1,
			);
		}
		positive(volumeM3, path + ".volumeM3");
	}
	let massKg: number | null = null;
	if (e.massKg !== undefined) massKg = positive(e.massKg, path + ".massKg");
	if (e.densityKgM3 !== undefined) {
		requireAt(massKg === null && volumeM3 !== null, path + ".densityKgM3");
		massKg = positive(
			positive(e.densityKgM3, path + ".densityKgM3") * volumeM3,
			path + ".massKg",
		);
	}
	if (dynamic) requireAt(massKg !== null, path + ".massKg");
	let inertiaKgM2: Vec | null = null;
	if (spin) {
		requireAt(shape && massKg, path + ".shape");
		if (shape.kind === "sphere") {
			const i = positive(
				0.4 * massKg * shape.radiusM ** 2,
				path + ".inertiaKgM2",
			);
			inertiaKgM2 = [i, i, i];
		} else {
			const [a, b, d] = shape.extentsM;
			inertiaKgM2 = [b * b + d * d, a * a + d * d, a * a + b * b].map((x) =>
				positive((massKg * x) / 12, path + ".inertiaKgM2"),
			) as Vec;
			// Constant world angular velocity is exact for spheres. Do not approximate tumbling boxes.
			requireAt(
				angular.every((x) => x === 0),
				path + ".motion.angularRadps",
			);
		}
	}
	let temperatureK: number | null = null,
		heatCapacityJPerK: number | null = null;
	if (c.includes("thermal")) {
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
		if (t.temperatureC !== undefined)
			requireAt(
				Number.isFinite(t.temperatureC),
				path + ".thermal.temperatureC",
			);
		temperatureK =
			t.temperatureC === undefined ? t.temperatureK! : t.temperatureC + 273.15;
		requireAt(
			Number.isFinite(temperatureK) && temperatureK >= 0,
			path + ".thermal.temperatureK",
		);
		requireAt(
			(t.heatCapacityJPerK === undefined) !==
				(t.specificHeatJPerKgK === undefined),
			path + ".thermal.heatCapacityJPerK",
		);
		heatCapacityJPerK = positive(
			t.specificHeatJPerKgK === undefined
				? t.heatCapacityJPerK
				: positive(
						t.specificHeatJPerKgK,
						path + ".thermal.specificHeatJPerKgK",
					) * (massKg ?? 0),
			path + ".thermal.heatCapacityJPerK",
		);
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
type Snapshot = { bodies: Body[]; links: Link[]; serial: number };
function validate(s: Snapshot) {
	const ids = new Set<string>(),
		attached = new Set<string>();
	for (const b of s.bodies) {
		requireAt(!ids.has(b.id), "entities." + b.id);
		ids.add(b.id);
	}
	for (const l of s.links) {
		keys(l, "links", "id from to conductanceWPerK");
		label(l.id, "links.id");
		requireAt(
			!ids.has(l.id) &&
				Number.isFinite(l.conductanceWPerK) &&
				l.conductanceWPerK >= 0,
			"links." + l.id,
		);
		ids.add(l.id);
		for (const id of [l.from, l.to]) {
			requireAt(
				!attached.has(id) &&
					s.bodies.some((b) => b.id === id && b.temperatureK !== null),
				"links." + l.id + ".endpoint",
			);
			attached.add(id);
		}
	}
}
function header(w: Header) {
	requireAt(w?.schemaVersion === 2, "schemaVersion");
	label(w.id, "id");
	requireAt(
		w.profile === "earth-vacuum@1" || w.profile === "zero-gravity@1",
		"profile",
	);
	requireAt(Array.isArray(w.entities), "entities");
}
function freeze<T>(v: T): T {
	if (v && typeof v === "object" && !Object.isFrozen(v)) {
		Object.freeze(v);
		for (const child of Object.values(v)) freeze(child);
	}
	return v;
}
export function assessWorld(input: Assessment) {
	const w = structuredClone(input);
	header(w);
	keys(w, "$", "schemaVersion id mode profile entities claim");
	requireAt(w.mode === "assessment", "mode");
	const result = assessClaim(w.claim);
	const refs = new Set(
		("evidence" in w.claim
			? w.claim.evidence
			: [...w.claim.facts, ...w.claim.assumptions]
		).map((f) => f.id),
	);
	const ids = new Set<string>();
	for (const [i, e] of w.entities.entries()) {
		entity(e, "entities[" + i + "]", new Set());
		requireAt(
			e.role === "evidence" &&
				!ids.has(e.id) &&
				e.evidence!.every((id) => refs.has(id)),
			"entities[" + i + "].evidence",
		);
		ids.add(e.id);
	}
	return freeze({ world: w, result });
}

function integrate(s: Snapshot, g: number, dt: number) {
	for (const b of s.bodies) {
		if (!b.positionM) continue;
		const a = b.source.role === "dynamic" ? g : 0;
		b.positionM = b.positionM.map(
			(x, k) => x + dt * (b.velocityMps[k] + (k === 1 ? (a * dt) / 2 : 0)),
		) as Vec;
		b.velocityMps = [
			b.velocityMps[0],
			b.velocityMps[1] + a * dt,
			b.velocityMps[2],
		];
		const speed = Math.hypot(...b.angularRadps);
		if (speed && b.orientation) {
			const [x, y, z, w] = b.orientation;
			const half = (speed * dt) / 2;
			const [i, j, k] = b.angularRadps.map((v) => (v * Math.sin(half)) / speed),
				r = Math.cos(half);
			const q = [
				r * x + i * w + j * z - k * y,
				r * y + j * w + k * x - i * z,
				r * z + k * w + i * y - j * x,
				r * w - i * x - j * y - k * z,
			];
			const norm = Math.hypot(...q);
			b.orientation = q.map((v) => v / norm) as Quaternion;
		}
	}
	for (const l of s.links) {
		const x = s.bodies.find((b) => b.id === l.from)!,
			y = s.bodies.find((b) => b.id === l.to)!;
		const a = x.heatCapacityJPerK!,
			b = y.heatCapacityJPerK!;
		if (l.conductanceWPerK === 0) continue;
		const rate = l.conductanceWPerK / a + l.conductanceWPerK / b;
		const fraction = -Math.expm1(-rate * dt);
		const scale = Math.max(a, b),
			sum = a / scale + b / scale;
		const delta = (x.temperatureK! - y.temperatureK!) * fraction;
		x.temperatureK = x.temperatureK! - delta * (b / scale / sum);
		y.temperatureK = y.temperatureK! + delta * (a / scale / sum);
	}
}

function prepare(input: Simulation) {
	const w = structuredClone(input);
	header(w);
	keys(w, "$", "schemaVersion id profile mode entities modules clock links");
	requireAt(w.mode === "simulation", "mode");
	keys(w.clock, "clock", "hz dispatch maxCatchUp");
	const { hz, dispatch, maxCatchUp = hz } = w.clock;
	requireAt(Number.isInteger(hz) && hz >= 1 && hz <= 3600, "clock.hz");
	requireAt(
		Number.isInteger(maxCatchUp) && maxCatchUp >= 1 && maxCatchUp <= 3600,
		"clock.maxCatchUp",
	);
	requireAt(dispatch === "elapsed" || dispatch === "fixed", "clock.dispatch");
	requireAt(Array.isArray(w.modules) && w.modules.length, "modules");
	const enabled = new Set<string>();
	for (const [i, m] of w.modules.entries()) {
		const p = "modules[" + i + "]";
		keys(m, p, "provider config");
		keys(m.config, p + ".config", "");
		requireAt(
			["free-flight@1", "thermal-pairs@1"].includes(m.provider) &&
				!enabled.has(m.provider),
			p + ".provider",
		);
		enabled.add(m.provider);
	}
	requireAt(w.links === undefined || Array.isArray(w.links), "links");
	function body(e: Entity, generation: number, path = "edit.entity"): Body {
		requireAt(e?.role !== "evidence", path + ".role");
		return { ...entity(e, path, enabled), generation };
	}
	const initial: Snapshot = {
		bodies: Array.from(w.entities, (e, i) =>
			body(e, i + 1, "entities[" + i + "]"),
		),
		links: w.links ?? [],
		serial: w.entities.length,
	};
	validate(initial);
	const gravity = w.profile === "earth-vacuum@1" ? -9.81 : 0;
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
	function apply(previous: Snapshot, changes: readonly Change[]) {
		const s = structuredClone(previous);
		const modified = new Set<string>();
		for (const c of changes) {
			keys(c, "edit", "insert connect disconnect remove replace with");
			if ("insert" in c) {
				keys(c, "edit", "insert");
				s.bodies.push(body(c.insert, ++s.serial));
			} else if ("connect" in c) {
				keys(c, "edit", "connect");
				s.links.push(c.connect);
			} else if ("disconnect" in c) {
				keys(c, "edit", "disconnect");
				const i = s.links.findIndex((l) => l.id === c.disconnect);
				requireAt(i >= 0, "edit.disconnect");
				s.links.splice(i, 1);
			} else {
				requireAt("remove" in c || "replace" in c, "edit");
				const id = "remove" in c ? c.remove : c.replace;
				requireAt(!modified.has(id), "edit.duplicateTarget");
				modified.add(id);
				const i = s.bodies.findIndex((b) => b.id === id);
				requireAt(i >= 0, "edit.target");
				if ("remove" in c) {
					keys(c, "edit", "remove");
					s.bodies.splice(i, 1);
				} else {
					keys(c, "edit", "replace with");
					requireAt(c.with?.id === id, "edit.with.id");
					s.bodies[i] = body(c.with, ++s.serial);
				}
			}
		}
		validate(s);
		return s;
	}
	const plugin: Plugin = {
		id: "entities",
		revision: "1",
		phase: "integration",
		config,
		create() {
			return {
				initial,
				update({ previous, commands, dt }) {
					requireAt(commands.length <= 1, "edit.batch");
					const changes = commands[0] ?? [];
					requireAt(Array.isArray(changes), "edit");
					const s = apply(previous.entities as Snapshot, changes as Change[]);
					integrate(s, gravity, dt);
					return s;
				},
			};
		},
	};
	return {
		config,
		apply,
		create: () => createApplication(hz, [plugin], maxCatchUp),
	};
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
	const { config, apply, create } = prepare(input);
	const app = create();
	let handles = new WeakSet<Handle>();
	const state = () => app.readState().state.entities as Snapshot;
	function read(handle: Handle) {
		const b = state().bodies.find(
			(b) => b.id === handle.id && b.generation === handle.generation,
		);
		requireAt(handles.has(handle) && b, "stale handle");
		return b;
	}
	return {
		config,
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
			if (edits.length) {
				const changes = edits.map((edit): Change => {
					keys(edit, "edit", "insert connect disconnect remove replace with");
					if ("remove" in edit) {
						keys(edit, "edit", "remove");
						return { remove: read(edit.remove).id };
					}
					if ("replace" in edit) {
						keys(edit, "edit", "replace with");
						return { replace: read(edit.replace).id, with: edit.with };
					}
					return edit;
				});
				apply(state(), changes);
				app.enqueue({
					tick: app.readState().tick + 1,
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
			handles = new WeakSet();
		},
		readState: app.readState,
		recording: () => freeze(app.recording()),
		dispose: app.dispose,
		assess(claim: Claim) {
			const frame = app.readState();
			return freeze({
				evidence: structuredClone(claim),
				worldId: config.definition.id,
				profile: config.definition.profile,
				tick: frame.tick,
				result: assessClaim(claim),
			});
		},
	};
}
