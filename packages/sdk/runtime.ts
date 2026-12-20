// Compiled alongside the generated wasm-bindgen declarations by build.ts.
import {
	body_force,
	initSync,
	SphereFlight,
	ThermalWorld,
	thermal_sample,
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
	return {
		create,
		sample,
		submitLoads,
		launchSphere,
		suspendedBag,
		launchOnSand,
	};
}

function sample(
	state: { kg: number; c: number },
	watts: number,
	air: number,
	dt: number,
) {
	const result = thermal_sample(state.kg, state.c, watts, air, dt);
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
			let fault: unknown;
			try {
				if (dt === undefined) raw.step();
				else skipped = raw.advance(dt);
			} catch (e) {
				fault = e;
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
					if (listeners.has(listener)) listener(event);
			}
			if (fault !== undefined) throw fault;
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
	const vertical = shot.advance(0).vy;
	const depth = Math.min(
		0.049,
		(vertical * vertical + 2 * 9.81 * 1.9) / (2 * stopping),
	);
	let first: number | null = null;
	function imprint(x: number, z: number) {
		if (first === null) return 0;
		const q = ((x - first) ** 2 + z * z) / 0.018;
		return depth * (0.16 * q - 1) * Math.exp(-q * 0.65);
	}
	return {
		dispose: shot.dispose,
		imprint,
		advance(dt: number) {
			const p = shot.advance(dt);
			first = p.firstContact;
			return {
				...p,
				y: p.y + imprint(p.x, 0),
				depth: first === null ? 0 : depth,
			};
		},
	};
}

// Physical pendulum about the swivel, axial torsion and a damped local compression mode.
function suspendedBag(massKg: number, spring = 900, damping = 46) {
	if (
		!Number.isFinite(spring) ||
		spring <= 0 ||
		spring > 10000 ||
		!Number.isFinite(damping) ||
		damping <= 0 ||
		damping > 200
	)
		throw RangeError("Invalid compression coefficients");
	if (!Number.isFinite(massKg) || massKg < 15 || massKg > 100)
		throw RangeError("Invalid bag mass");
	let angle = 0,
		omega = 0,
		twist = 0,
		spin = 0,
		dent = 0,
		peak = 0,
		rate = 0,
		remaining = 0,
		offset = 0,
		height = 1.2;
	return {
		strike(impulseNs: number, belowPivotM: number, offsetM: number) {
			if (
				![impulseNs, belowPivotM, offsetM].every(Number.isFinite) ||
				impulseNs <= 0 ||
				impulseNs > 60 ||
				belowPivotM < 0.92 ||
				belowPivotM > 1.48 ||
				Math.abs(offsetM) > 0.09
			)
				throw RangeError("Invalid strike");
			height = belowPivotM;
			peak = 0;
			offset = offsetM;
			omega += (impulseNs * height) / (massKg * 1.5681);
			spin += (offset * impulseNs) / (massKg * 0.0162);
			rate += impulseNs / 10;
		},
		displacement(x: number, y: number, z: number) {
			return x < 0
				? dent *
						Math.exp(-((y + height) ** 2 + (z - offset) ** 2) / 0.012) *
						(-x / 0.18)
				: 0;
		},
		advance(dt: number) {
			if (!Number.isFinite(dt) || dt < 0 || dt > 1)
				throw RangeError("Invalid duration");
			remaining += dt * 240;
			while (remaining >= 1) {
				remaining--;
				omega -=
					(((9.81 * 1.2) / 1.5681) * Math.sin(angle) + 0.58 * omega) / 240;
				angle += omega / 240;
				spin -= (12 * twist + 3 * spin) / 240;
				twist += spin / 240;
				rate -= (spring * dent + damping * rate) / 240;
				dent += rate / 240;
				peak = Math.max(peak, Math.min(0.078, dent));
				if (dent > 0.078) {
					dent = 0.078;
					rate = 0;
				}
			}
			return {
				angle,
				twist,
				dent,
				peak,
				x: 1.2 * Math.sin(angle),
				y: -1.2 * Math.cos(angle),
				height,
				offset,
			};
		},
	};
}
