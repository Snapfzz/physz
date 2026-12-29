import {
	createPipeline,
	dispatchPlan,
	observedTransition,
	providerOrder,
	replayFrames,
} from "./shared.js";
// Synchronous world orchestration. Factories own resources, never the host clock.
export type Value =
	| number
	| string
	| boolean
	| null
	| readonly Value[]
	| { readonly [key: string]: Value };
type State = Readonly<Record<string, Value>>;
const phases = [
	"loads",
	"integration",
	"contact",
	"deformation",
	"observation",
] as const;
export interface Context {
	tick: number;
	dt: number;
	previous: State;
	input: (id: string) => Value;
	commands: readonly Value[];
	emit: (event: Value) => void;
}
export interface System {
	/** Share unchanged branches of the previous validated frame by identity. */
	shareUnchanged?: boolean;
	initial: Value;
	update: (ctx: Context) => Value;
	dispose?: () => void;
}
export interface Plugin {
	id: string;
	revision: string;
	phase: (typeof phases)[number];
	requires?: readonly string[];
	config: Value;
	create: (hz: number) => System;
}
export interface Frame {
	tick: number;
	state: State;
	events: readonly { source: string; event: Value }[];
}
type Command = {
	tick: number;
	target: string;
	value: Value;
	cause?: Transition;
};
export interface Recording {
	identity: string;
	ticks: number;
	commands: readonly Command[];
}
export type TickFault = Readonly<{
	tick: number;
	provider: string | null;
	phase: Plugin["phase"] | null;
	stage: "routing" | "update" | "snapshot" | "commit";
}>;
export interface Application {
	step(): Frame;
	reset(): void;
	pause(value: boolean): void;
	advance(seconds: number): Frame;
	readState(): Frame;
	onCommit(listener: (frame: Frame, previous: Frame) => void): () => void;
	enqueue(command: Command): void;
	recording(): Recording;
	metrics(): {
		tick: number;
		commands: number;
		/** All accepted inputs, including pending commands. */
		recordedCommands?: number;
		events: number;
		lastMs: number;
		skippedSeconds: number;
		fault: string | null;
		faultContext: TickFault | null;
	};
	dispose(): void;
}

function checkArray(value: readonly unknown[]) {
	let dense = Object.keys(value).length === value.length;
	for (let i = 0; dense && i < value.length; i++)
		dense = Object.hasOwn(value, i);
	if (!dense)
		throw TypeError("Expected a dense array without extra properties");
}

function check(value: unknown, seen?: WeakSet<object>): asserts value is Value {
	if (
		value === null ||
		typeof value === "boolean" ||
		typeof value === "string" ||
		Number.isFinite(value)
	)
		return;
	if (typeof value !== "object") throw TypeError("Expected finite data");
	seen ??= new WeakSet();
	if (seen.has(value)) {
		if (!Object.isFrozen(value)) throw TypeError("Cyclic state");
		return;
	}
	seen.add(value);
	if (Array.isArray(value)) {
		checkArray(value);
		for (const v of value) check(v, seen);
	} else {
		if (Object.getPrototypeOf(value) !== Object.prototype)
			throw TypeError("Expected a data record");
		for (const v of Object.values(value)) check(v, seen);
	}
	Object.freeze(value);
}
function copy<T>(v: T): T {
	const data = structuredClone(v);
	check(data);
	return data;
}

// Only the corresponding branch of our prior frame is trusted. A host can
// freeze a wrapper without freezing its children.
function capture(
	value: Value,
	prior: Value | undefined,
	seen = new WeakMap<object, Value>(),
): Value {
	if (value === null || typeof value !== "object") {
		check(value);
		return value;
	}
	if (value === prior) return value;
	const known = seen.get(value);
	if (known !== undefined) {
		if (!Object.isFrozen(known)) throw TypeError("Cyclic state");
		return known;
	}
	if (Array.isArray(value)) {
		checkArray(value);
		// A row of numbers cannot hold a cycle.
		if (value.every(Number.isFinite)) return Object.freeze(value.slice());
		const result = new Array<Value>(value.length);
		seen.set(value, result);
		const before = Array.isArray(prior) ? prior : undefined;
		for (let i = 0; i < value.length; i++) {
			const item = value[i];
			result[i] = Number.isFinite(item)
				? item
				: capture(
						item,
						before && Object.hasOwn(before, i) ? before[i] : undefined,
						seen,
					);
		}
		return Object.freeze(result);
	}
	const proto = Object.getPrototypeOf(value);
	if (proto !== Object.prototype && proto !== null)
		throw TypeError("Expected a data record");
	const result: Record<string, Value> = {};
	seen.set(value, result);
	const before =
		prior && typeof prior === "object" && !Array.isArray(prior)
			? (prior as State)
			: undefined;
	for (const key of Object.keys(value)) {
		const child = capture(
			(value as State)[key],
			before && Object.hasOwn(before, key) ? before[key] : undefined,
			seen,
		);
		if (key === "__proto__")
			Object.defineProperty(result, key, { value: child, enumerable: true });
		else result[key] = child;
	}
	return Object.freeze(result);
}

function order(plugins: readonly Plugin[]) {
	if (!plugins.length || plugins.length > 256)
		throw RangeError("Invalid plugin count");
	const pending = new Map<string, Plugin>();
	for (const plugin of plugins) {
		const p = { ...plugin };
		if (
			typeof p.id !== "string" ||
			!p.id.trim() ||
			typeof p.revision !== "string" ||
			!p.revision.trim() ||
			!phases.includes(p.phase) ||
			pending.has(p.id) ||
			typeof p.create !== "function" ||
			!Array.isArray(p.requires ?? [])
		)
			throw Error("Invalid or duplicate provider: " + p.id);
		p.requires = Object.freeze([...(p.requires ?? [])]);
		p.config = copy(p.config);
		pending.set(p.id, Object.freeze(p));
	}
	const list = [...pending.values()];
	const n = list.length;
	const ids = new Map(list.map((p, i) => [p.id, i]));
	const graph = new Uint8Array(n * (n + 1));
	for (const [i, p] of list.entries()) {
		const row = i * (n + 1);
		graph[row] = phases.indexOf(p.phase);
		for (const key of p.requires ?? []) {
			const dep = ids.get(key);
			if (dep === undefined)
				throw Error(`Missing provider: ${key} required by ${p.id}`);
			graph[row + 1 + dep] = 1;
		}
	}
	try {
		const indices = providerOrder(n, graph);
		const plan = Array.from(indices, (i) => list[i]);
		return { plan, indices, graph };
	} catch (error) {
		if (typeof error !== "string") throw error;
		throw Error(
			error.replace(
				/#(\d+)/g,
				(token, index) => list[Number(index)]?.id ?? token,
			),
		);
	}
}

export function createApplication(
	hz: number,
	plugins: readonly Plugin[],
	maxCatchUp = hz,
): Application {
	if (!Number.isInteger(maxCatchUp) || maxCatchUp < 1 || maxCatchUp > 3600)
		throw RangeError("Invalid catch-up limit");
	if (!Number.isInteger(hz) || hz < 1 || hz > 3600)
		throw RangeError("Invalid tick rate");
	const { plan, indices, graph } = order(plugins);
	const configuration = {
		schema: 2,
		runtime: "0.0.11",
		maxCatchUp,
		hz,
		plugins: plan.map((p) => ({
			id: p.id,
			revision: p.revision,
			phase: p.phase,
			requires: p.requires,
			config: p.config,
		})),
	};
	let initialState: State | undefined;
	let identity: string | undefined;
	const systems = new Map<string, System>();
	const listeners = new Set<(frame: Frame, previous: Frame) => void>();
	let delivering = false,
		paused = false,
		skippedSeconds = 0;
	let frame: Frame = copy({ tick: 0, state: {}, events: [] });
	let disposed = false,
		running = false,
		pausedBy: string | null = null,
		faultContext: TickFault | null = null,
		lastMs = 0,
		fraction = 0;
	let mode: "elapsed" | "fixed" | undefined;
	let pipeline = createPipeline(plan.length, graph);
	const log: Command[] = [];
	function idle() {
		if (disposed || running)
			throw Error(disposed ? "Disposed" : "Reentrant call");
	}
	function release(resetting: boolean) {
		if (disposed) return;
		if (delivering) throw Error("Reentrant dispose");
		idle();
		disposed = true;
		const errors = [];
		for (const s of [...systems.values()].reverse())
			try {
				s.dispose?.();
			} catch (e) {
				errors.push(e);
			}
		systems.clear();

		try {
			pipeline.free();
		} catch (e) {
			errors.push(e);
		}
		log.length = 0;
		initialState = identity = undefined;
		if (!resetting || errors.length) listeners.clear();
		if (errors.length) throw new AggregateError(errors, "Disposal failed");
	}
	function dispose() {
		release(false);
	}
	function construct() {
		running = true;
		try {
			const initial: Record<string, Value> = Object.create(null);
			for (const p of plan) {
				const s = p.create(hz);
				if (
					s == null ||
					(s.dispose !== undefined && typeof s.dispose !== "function")
				)
					throw TypeError("Invalid system: " + p.id);
				// A valid disposer owns resources even if later validation fails.
				systems.set(p.id, s);
				if (
					typeof s.update !== "function" ||
					(s.shareUnchanged !== undefined &&
						typeof s.shareUnchanged !== "boolean")
				)
					throw TypeError("Invalid system: " + p.id);
				initial[p.id] = copy(s.initial);
			}
			frame = copy({ tick: 0, state: initial, events: [] });
			initialState = frame.state;
			identity = undefined;
			running = false;
		} catch (e) {
			running = false;
			try {
				dispose();
			} catch (cleanup) {
				throw new AggregateError([e, cleanup]);
			}
			throw e;
		}
	}
	construct();
	function tick() {
		const next = frame.tick + 1;
		const state: Record<string, Value> = Object.create(null);
		const staged: { source: string; event: Value }[] = [];
		const start = performance.now();
		let stage: TickFault["stage"] = "routing";
		let source: Plugin | undefined;
		let active: Plugin | undefined;
		let emitting = false;
		running = true;
		try {
			const batch = pipeline.begin();
			if (!batch) throw Error("Tick cannot start");
			const inputs = new Map<string, Value[]>();
			for (const index of batch) {
				const { target, value } = log[index];
				const values = inputs.get(target);
				if (values) values.push(value);
				else inputs.set(target, [value]);
			}
			for (const [slot, p] of plan.entries()) {
				stage = "update";
				source = p;
				const s = systems.get(p.id)!;
				active = p;
				const value = s.update({
					tick: next,
					dt: 1 / hz,
					previous: frame.state,
					commands: Object.freeze(inputs.get(p.id) ?? []),
					input(id) {
						if (active !== p) throw Error("Expired input");
						if (!p.requires?.includes(id))
							throw Error("Undeclared input " + id);
						return state[id];
					},
					emit(event) {
						if (active !== p || emitting) throw Error("Invalid event");
						emitting = true;
						try {
							const entry = { source: p.id, event: copy(event) };
							if (!pipeline.emit()) throw Error("Invalid event");
							staged.push(entry);
						} finally {
							emitting = false;
						}
					},
				});
				active = undefined;
				stage = "snapshot";
				state[p.id] = s.shareUnchanged
					? capture(value, frame.state[p.id])
					: copy(value);
				if (!pipeline.complete(indices[slot]))
					throw Error("Provider out of order");
			}
			stage = "commit";
			source = undefined;
			const candidate = Object.freeze({
				tick: next,
				state: Object.freeze(state),
				events: Object.freeze(staged.map((e) => Object.freeze(e))),
			});
			if (!pipeline.commit()) throw Error("Incomplete tick");
			frame = candidate;
		} catch (cause) {
			pipeline.abort(false);
			faultContext = Object.freeze({
				tick: next,
				provider: source?.id ?? null,
				phase: source?.phase ?? null,
				stage,
			});
			active = undefined;
			pausedBy = (source?.id ?? stage) + " at tick " + next;
			throw Error("Fault in " + pausedBy, { cause });
		} finally {
			running = false;
			lastMs = performance.now() - start;
		}
	}
	function run(kind: "fixed" | "elapsed", count: number) {
		idle();
		if (delivering) throw Error("Reentrant step");
		if (pausedBy) throw Error("Fault in " + pausedBy);
		if (mode && mode !== kind) throw Error("Mixed clocks");
		if (paused) return frame;
		mode = kind;
		const errors: unknown[] = [];
		for (let i = 0; i < count; i++) {
			const previous = frame;
			try {
				tick();
			} catch (fault) {
				if (!errors.length) throw fault;
				errors.push(fault);
				throw new AggregateError(errors, "Listener and tick failures");
			}
			delivering = true;
			try {
				for (const listener of [...listeners])
					try {
						listener(frame, previous);
					} catch (e) {
						errors.push(e);
					}
			} finally {
				delivering = false;
			}
		}
		if (errors.length)
			throw new AggregateError(errors, "Post-commit listener failed");
		return frame;
	}
	return {
		pause(value) {
			idle();
			if (delivering || typeof value !== "boolean")
				throw Error("Invalid pause");
			paused = value;
		},
		reset() {
			idle();
			release(true);
			try {
				pipeline = createPipeline(plan.length, graph);
			} catch (e) {
				listeners.clear();
				throw e;
			}
			disposed = false;
			paused = false;
			pausedBy = null;
			faultContext = null;
			mode = undefined;
			skippedSeconds = lastMs = fraction = 0;
			construct();
		},
		onCommit(listener) {
			idle();
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		step: () => run("fixed", 1),
		advance(seconds) {
			if (!Number.isFinite(seconds) || seconds < 0 || seconds > 1)
				throw RangeError("Expected 0–1 seconds");

			idle();
			if (delivering || mode === "fixed")
				throw Error("Mixed or reentrant clock");
			if (paused || pausedBy) return run("elapsed", 0);
			const [ticks, remainder, skipped] = dispatchPlan(
				hz,
				maxCatchUp,
				fraction,
				seconds,
			);
			const start = frame.tick;
			try {
				return run("elapsed", ticks);
			} finally {
				if (frame.tick - start === ticks) {
					fraction = remainder;
					skippedSeconds += skipped;
				}
			}
		},
		readState() {
			idle();
			return frame;
		},
		enqueue({ tick, target, value, cause }) {
			idle();
			if (!Number.isSafeInteger(tick) || !systems.has(target))
				throw RangeError("Invalid command or full recording");
			let origin: Transition | undefined;
			if (cause !== undefined) {
				if (!cause) throw RangeError("Invalid intervention cause");
				const { id, revision, scope, tick: at, kind } = cause;
				if (
					!validRule({ id, revision, scope }) ||
					!Number.isSafeInteger(at) ||
					at < 1 ||
					at >= tick ||
					(kind !== "enter" && kind !== "exit")
				)
					throw RangeError("Invalid intervention cause");
				origin = Object.freeze({ id, revision, scope, tick: at, kind });
			}
			const entry = Object.freeze({
				tick,
				target,
				value: copy(value),
				...(origin && { cause: origin }),
			});
			idle();
			if (!pipeline.enqueue(tick))
				throw RangeError("Invalid command or full recording");
			log.push(entry);
		},
		recording() {
			idle();
			if (identity === undefined) {
				identity = JSON.stringify({ ...configuration, initialState });
				initialState = undefined;
			}
			return { identity, ticks: frame.tick, commands: log.slice() };
		},
		metrics() {
			idle();
			const [, commands, events] = pipeline.status();
			return {
				tick: frame.tick,
				commands,
				recordedCommands: log.length,
				events,
				lastMs,
				skippedSeconds,
				fault: pausedBy,
				faultContext,
			};
		},
		dispose,
	};
}

/** The caller supplies fresh deterministic factories for the matching build. */
export function replay(
	create: () => Application,
	record: Recording,
	observe?: (frame: Frame) => void,
) {
	return runReplay(create, record, observe);
}

/** Rebuild a fixed-step application from tick zero, including pending
 * commands. Caller owns the returned instance and must dispose it. */
export function restoreApplication<T extends Application>(
	create: () => T,
	record: Recording,
	committed: Frame,
): T {
	const expected = JSON.stringify(copy(committed));
	return rebuild(create, record, undefined, undefined, expected);
}

function runReplay(
	create: () => Application,
	record: Recording,
	observe?: (frame: Frame) => void,
	expected?: readonly Frame[],
) {
	const app = rebuild(create, record, observe, expected);
	try {
		return app.readState();
	} finally {
		app.dispose();
	}
}

function rebuild<T extends Application>(
	create: () => T,
	{ ticks, identity, commands }: Recording,
	observe?: (frame: Frame) => void,
	expected?: readonly Frame[],
	committed?: string,
) {
	if (
		!Number.isSafeInteger(ticks) ||
		ticks < 0 ||
		ticks > 1_000_000 ||
		!Array.isArray(commands) ||
		commands.length > 65536
	)
		throw RangeError("Invalid workload");
	const inputs = copy(commands);

	if (
		expected !== undefined &&
		(!Array.isArray(expected) || expected.length !== ticks)
	)
		throw Error("Incomplete trace");
	const reference =
		expected === undefined
			? undefined
			: Array.from({ length: ticks }, (_, index) => {
					if (!Object.hasOwn(expected, index)) throw Error("Incomplete trace");
					return JSON.stringify(copy(expected[index]));
				});
	const app = create();
	try {
		const initial = app.recording();
		if (initial.identity !== identity) {
			if (committed !== undefined) throw Error("Configuration mismatch");
			// Only schema 1 omitted tick zero. Never downgrade a schema 2 recording.
			const config = JSON.parse(initial.identity);
			if (config.schema !== 2) throw Error("Configuration mismatch");
			delete config.initialState;
			if (identity !== JSON.stringify({ ...config, schema: 1 })) {
				let saved: Record<string, unknown>;
				try {
					saved = JSON.parse(identity);
				} catch {
					throw Error("Configuration mismatch");
				}
				if (saved?.schema === 2) {
					delete saved.initialState;
					if (JSON.stringify(config) === JSON.stringify(saved))
						throw Error("Divergence at tick 0");
				}
				throw Error("Configuration mismatch");
			}
		}
		if (initial.ticks !== 0 || initial.commands.length !== 0)
			throw Error("Expected fresh application");
		for (const command of inputs) app.enqueue(command);
		// The log is append-only until reset. Avoid copying it on every tick.
		const unchanged = () =>
			(app.metrics().recordedCommands ?? app.recording().commands.length) ===
			inputs.length;
		const first = replayFrames(ticks, {
			frame(tick) {
				const current = app.step();
				if (
					current.tick !== tick ||
					!unchanged() ||
					(reference && JSON.stringify(current) !== reference[tick - 1])
				)
					return false;
				observe?.(current);
				return !observe || (app.readState() === current && unchanged());
			},
		});
		if (first) throw Error("Divergence at tick " + first);
		if (
			committed !== undefined &&
			JSON.stringify(app.readState()) !== committed
		)
			throw Error("Recovery diverged at tick " + ticks);
		return app;
	} catch (fault) {
		try {
			app.dispose();
		} catch (cleanup) {
			throw new AggregateError([fault, cleanup], "Replay and disposal failed");
		}
		throw fault;
	}
}
export function verifyReplay(
	create: () => Application,
	record: Recording,
	expected: readonly Frame[],
) {
	if (!Array.isArray(expected)) throw Error("Incomplete trace");
	return runReplay(create, record, undefined, expected);
}

export interface ObservationRule {
	id: string;
	revision: number;
	scope: string;
	test: (frame: Frame) => boolean | null;
}
export interface Transition {
	id: string;
	revision: number;
	scope: string;
	tick: number;
	kind: "enter" | "exit";
}

function validRule({
	id,
	scope,
	revision,
}: Pick<ObservationRule, "id" | "scope" | "revision">) {
	return (
		typeof id === "string" &&
		!!id.trim() &&
		typeof scope === "string" &&
		!!scope.trim() &&
		Number.isSafeInteger(revision) &&
		revision >= 1
	);
}

/** Pure classification over adjacent commits. Unknown endpoints do not imply an edge. */
export function observe(
	app: Pick<Application, "onCommit">,
	rule: ObservationRule,
	notify: (event: Transition) => void,
) {
	const { id, revision, scope, test } = rule;
	if (
		!validRule({ id, revision, scope }) ||
		typeof test !== "function" ||
		typeof notify !== "function"
	)
		throw TypeError("Invalid observation rule");
	return app.onCommit((current, previous) => {
		const before = test(previous),
			after = test(current);
		if (
			(before !== null && typeof before !== "boolean") ||
			(after !== null && typeof after !== "boolean")
		)
			throw TypeError("Expected a boolean or unknown");
		const kind = observedTransition(before, after);
		if (!kind) return;
		notify(
			Object.freeze({
				id,
				revision,
				scope,
				tick: current.tick,
				kind,
			}),
		);
	});
}
