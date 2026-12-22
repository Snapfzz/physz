// Compiled alongside the generated wasm-bindgen declarations by build.ts.
import {
	body_force,
	initSync,
	SphereFlight,
	ThermalWorld,
	thermal_sample,
	water_net_watts,
} from "./bridge.js";
import { bytes } from "./embedded.js";
import { decodeWorldPreset } from "./preset.js";

export * from "./index.js";

type Command = { tick: number; link: string } & (
	| { kind: "contact"; value: boolean }
	| { kind: "conductance"; value: number }
);
type Event = { tick: number; link: string; kind: Command["kind"] };
export async function initialize(signal?: AbortSignal, artifact?: Uint8Array) {
	const thermal = await initializeThermal(signal, artifact);
	const { suspendedBag } = await import("./bag.js");
	signal?.throwIfAborted();
	return { ...thermal, submitLoads, launchSphere, suspendedBag, launchOnSand };
}

export async function initializeThermal(
	signal?: AbortSignal,
	artifact?: Uint8Array,
) {
	signal?.throwIfAborted();
	const embedded = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
	if (
		artifact &&
		(artifact.length !== embedded.length ||
			artifact.some((v, i) => v !== embedded[i]))
	)
		throw Error("Incompatible PhysZ artifact");
	const module = await WebAssembly.compile(embedded);
	signal?.throwIfAborted();
	initSync({ module });
	return { create, sample, waterNetWatts };
}

function waterNetWatts(
	state: { kg: number; c: number },
	watts: number,
	air: number,
) {
	const net = water_net_watts(state.kg, state.c, watts, air);
	if (net === undefined) throw RangeError("Invalid or dry water sample");
	return net;
}

function sample(
	state: { kg: number; c: number },
	watts: number,
	air: number,
	dt: number,
	model: "water@1" | "water@2" = "water@1",
) {
	if (model !== "water@1" && model !== "water@2")
		throw RangeError("Unknown water model");
	const result = thermal_sample(
		state.kg,
		state.c,
		watts,
		air,
		dt,
		model === "water@2",
	);
	if (!result) throw RangeError("Invalid thermal sample");
	return { kg: result[0], c: result[1], joules: result[2] };
}

function create(json: string, limit = 0) {
	const preset = decodeWorldPreset(json);
	if (!Number.isInteger(limit) || limit < 0 || limit > 3600)
		throw RangeError("Invalid catch-up limit");
	const raw = ThermalWorld.create(json, limit);
	const listeners = new Set<(event: Event) => void>();
	const commands: Command[] = [];
	let busy = false,
		disposed = false;
	function check() {
		if (disposed) throw Error("Disposed");
	}
	function idle() {
		check();
		if (busy) throw Error("Reentrant step");
	}
	function run(dt?: number) {
		idle();
		busy = true;
		try {
			let skipped = 0;
			const failures: unknown[] = [];
			try {
				if (dt === undefined) raw.step();
				else skipped = raw.advance(dt);
			} catch (e) {
				failures.push(e);
			}
			// A frame may contain committed ticks before the first failed tick.

			const values = raw.events();
			for (let i = 0; i < values.length; i += 3) {
				const event: Event = Object.freeze({
					tick: values[i],
					link: preset.links[values[i + 1]].id,
					kind: values[i + 2] ? "conductance" : "contact",
				});
				for (const listener of [...listeners])
					if (listeners.has(listener)) {
						try {
							listener(event);
						} catch (error) {
							failures.push(error);
						}
					}
			}
			if (failures.length === 1) throw failures[0];
			if (failures.length)
				throw new AggregateError(failures, "Thermal dispatch failures");
			return skipped;
		} finally {
			busy = false;
		}
	}
	return {
		step: () => run(),
		advance: (dt: number) => {
			if (!Number.isFinite(dt)) throw RangeError("Invalid elapsed");
			return run(dt);
		},
		pause: (paused: boolean) => {
			idle();
			raw.pause(paused);
		},
		enqueue(command: Command) {
			check();
			const { tick, link, kind, value } = command;
			if (
				!Number.isSafeInteger(tick) ||
				typeof link !== "string" ||
				(kind === "contact"
					? typeof value !== "boolean"
					: kind !== "conductance" || !Number.isFinite(value))
			)
				throw Error("Invalid command");
			if (commands.length >= 1000000)
				throw Error("Recording full. Export and reset before continuing.");
			raw.enqueue(tick, link, kind, Number(value));
			commands.push(
				command.kind === "contact"
					? { tick, link, kind: "contact", value: command.value }
					: { tick, link, kind: "conductance", value: command.value },
			);
		},
		/** Isolated thermal world since reset. Undefined outside the positive-K domain. */
		entropyProductionJPerK() {
			check();
			return raw.entropy_production_j_per_k();
		},
		readState() {
			check();
			return { tick: raw.tick(), temperaturesK: raw.temperatures() };
		},
		onEvent(listener: (event: Event) => void) {
			check();
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		recording() {
			check();
			return {
				version: "0.0.1",
				backend: "wasm",
				units: ["K", "J/K", "W/K"],
				preset: JSON.parse(json),
				limit,
				tick: raw.tick(),
				commands: commands.map((c) => ({ ...c })),
			};
		},
		reset() {
			idle();
			raw.reset();
			commands.length = 0;
		},
		dispose() {
			if (!disposed) {
				disposed = true;
				listeners.clear();
				commands.length = 0;
				raw.free();
			}
		},
	};
}

type Vector = readonly [number, number, number];
export type SolverBody = {
	massKg: number;
	apply(forceN: Float64Array, impulseNs: Float64Array): void;
};

function submitLoads(
	body: SolverBody,
	loads: {
		gravity: Vector;
		gravityOwner: "solver" | "framework";
		densityKgM3: number;
		displacedM3: number;
		impulseNs: Vector;
	},
) {
	const { gravity, gravityOwner, densityKgM3, displacedM3, impulseNs } = loads;
	const mass = body.massKg;
	if (gravityOwner !== "solver" && gravityOwner !== "framework")
		throw RangeError("Unknown gravity owner");
	for (const vector of [gravity, impulseNs]) {
		if (
			!Array.isArray(vector) ||
			vector.length !== 3 ||
			!vector.every(Number.isFinite)
		)
			throw RangeError("Invalid load vector");
	}
	if (![mass, densityKgM3, displacedM3].every(Number.isFinite))
		throw RangeError("Invalid load scalar");
	const impulse = new Float64Array(impulseNs);
	const force = body_force(
		mass,
		new Float64Array(gravity),
		gravityOwner === "solver",
		densityKgM3,
		displacedM3,
		impulse,
	);
	body.apply(force, impulse);
}
function launchSphere({
	angleDegrees,
	impulseNs,
	massKg,
	radiusM,
	heightM,
	gravity,
	restitution,
	friction,
	rolling,
}: {
	angleDegrees: number;
	impulseNs: number;
	massKg: number;
	radiusM: number;
	heightM: number;
	gravity: number;
	restitution: number;
	friction: number;
	rolling: number;
}) {
	if (!Number.isFinite(angleDegrees) || angleDegrees < 0 || angleDegrees > 90)
		throw RangeError("Invalid launch angle");
	const angle = (angleDegrees * Math.PI) / 180;
	const params = [
		gravity,
		restitution,
		friction,
		rolling,
		massKg,
		radiusM,
		heightM,
		Math.cos(angle),
		Math.sin(angle),
		impulseNs,
	];
	if (!params.every(Number.isFinite)) throw RangeError("Invalid parameters");
	const raw = SphereFlight.launch(new Float64Array(params));
	let remainder = 0;
	return {
		sandDepth: (stopping: number) => raw.sand_depth(stopping),
		sandOffset: (depth: number, x: number, z: number) =>
			raw.sand_offset(depth, x, z),
		advance(seconds: number) {
			if (!Number.isFinite(seconds) || seconds < 0 || seconds > 1)
				throw RangeError("Expected 0–1 seconds");
			const ticks = seconds * 120 + remainder;
			const [
				x,
				h,
				rotationZ,
				vx,
				vy,
				spin,
				first,
				impacts,
				theory,
				speed,
				rest,
			] = raw.advance(Math.floor(ticks));
			remainder = ticks - Math.floor(ticks);
			return {
				x,
				y: h + radiusM,
				rotationZ,
				vx,
				vy,
				spin,
				firstContact: first < 0 ? null : first,
				impacts,
				theory,
				speed,
				resting: rest === 1,
			};
		},
		dispose() {
			raw.free();
		},
	};
}

// Reduced-order material response. Coefficients are illustrative, not calibrated.
function launchOnSand(
	angleDegrees: number,
	impulseNs: number,
	loose: boolean,
	material?: {
		restitution: number;
		friction: number;
		rolling: number;
		stoppingMps2: number;
	},
) {
	const stopping = material?.stoppingMps2 ?? (loose ? 1400 : 3900);
	if (!Number.isFinite(stopping) || stopping <= 0)
		throw RangeError("Invalid stopping acceleration");
	if (typeof loose !== "boolean") throw TypeError("Expected sand setting");
	const shot = launchSphere({
		angleDegrees,
		impulseNs,
		massKg: 7.26,
		radiusM: 0.06,
		heightM: 1.9,
		gravity: 9.81,
		restitution: material?.restitution ?? (loose ? 0.09 : 0.28),
		friction: material?.friction ?? (loose ? 0.84 : 0.58),
		rolling: material?.rolling ?? (loose ? 1.15 : 0.56),
	});
	const depth = shot.sandDepth(stopping);
	const imprint = (x: number, z: number) => shot.sandOffset(depth, x, z);
	return {
		dispose: shot.dispose,
		imprint,
		advance(dt: number) {
			const p = shot.advance(dt);
			return {
				...p,
				y: p.y + imprint(p.x, 0),
				depth: p.firstContact === null ? 0 : depth,
			};
		},
	};
}
