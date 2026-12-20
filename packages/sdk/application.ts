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
type Command = { tick: number; target: string; value: Value };
export interface Recording {
	identity: string;
	ticks: number;
	commands: readonly Command[];
}
export interface Application {
	step(): Frame;
	advance(seconds: number): Frame;
	readState(): Frame;
	onCommit(listener: (frame: Frame) => void): () => void;
	enqueue(command: Command): void;
	recording(): Recording;
	metrics(): {
		tick: number;
		commands: number;
		events: number;
		lastMs: number;
		fault: string | null;
	};
	dispose(): void;
}

function check(value: unknown): asserts value is Value {
	if (
		value === null ||
		typeof value === "boolean" ||
		typeof value === "string" ||
		Number.isFinite(value)
	)
		return;
	if (typeof value !== "object") throw TypeError("Expected finite data");
	if (Array.isArray(value)) {
		for (const v of value) check(v);
	} else {
		if (Object.getPrototypeOf(value) !== Object.prototype)
			throw TypeError("Expected a data record");
		for (const v of Object.values(value)) check(v);
	}
	Object.freeze(value);
}
function copy<T>(v: T): T {
	const data = structuredClone(v);
	check(data);
	return data;
}

function order(plugins: readonly Plugin[]) {
	if (!plugins.length || plugins.length > 256)
		throw RangeError("Invalid plugin count");
	const pending = new Map<string, Plugin>();
	for (const p of plugins) {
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
		pending.set(p.id, {
			...p,
			requires: [...(p.requires ?? [])],
			config: copy(p.config),
		});
	}
	for (const p of pending.values())
		for (const key of p.requires ?? []) {
			const dep = pending.get(key);
			if (!dep || phases.indexOf(dep.phase) > phases.indexOf(p.phase))
				throw Error("Missing or later provider: " + key);
		}
	const result: Plugin[] = [];
	for (const phase of phases) {
		while (true) {
			const waiting = [...pending.values()].filter((p) => p.phase === phase);
			if (!waiting.length) break;
			const next = waiting.find((p) =>
				p.requires?.every((id) => !pending.has(id)),
			);
			if (!next) throw Error("Provider cycle in " + phase);
			pending.delete(next.id);
			result.push(next);
		}
	}
	return result;
}

export function createApplication(
	hz: number,
	plugins: readonly Plugin[],
): Application {
	if (!Number.isInteger(hz) || hz < 1 || hz > 3600)
		throw RangeError("Invalid tick rate");
	const plan = order(plugins);
	const identity = JSON.stringify({
		schema: 1,
		hz,
		plugins: plan.map((p) => ({
			id: p.id,
			revision: p.revision,
			phase: p.phase,
			requires: p.requires,
			config: p.config,
		})),
	});
	const systems = new Map<string, System>();
	const listeners = new Set<(frame: Frame) => void>();
	let delivering = false;
	let frame: Frame = copy({ tick: 0, state: {}, events: [] });
	let disposed = false,
		running = false,
		pausedBy: string | null = null,
		lastMs = 0,
		events = 0,
		commands = 0,
		fraction = 0;
	let mode: "elapsed" | "fixed" | undefined;
	const queue = new Map<number, Command[]>(),
		log: Command[] = [];
	function idle() {
		if (disposed || running)
			throw Error(disposed ? "Disposed" : "Reentrant call");
	}
	function dispose() {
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
		listeners.clear();
		queue.clear();
		log.length = 0;
		if (errors.length) throw new AggregateError(errors, "Disposal failed");
	}
	try {
		const initial: Record<string, Value> = Object.create(null);
		for (const p of plan) {
			const s = p.create(hz);
			systems.set(p.id, s);
			if (typeof s.update !== "function")
				throw TypeError("Invalid system: " + p.id);
			initial[p.id] = copy(s.initial);
		}
		frame = copy({ tick: 0, state: initial, events: [] });
	} catch (e) {
		try {
			dispose();
		} catch (cleanup) {
			throw new AggregateError([e, cleanup]);
		}
		throw e;
	}
	function tick() {
		const next = frame.tick + 1;
		const state: Record<string, Value> = Object.create(null);
		const staged: { source: string; event: Value }[] = [];
		const batch = queue.get(next) ?? [];
		const start = performance.now();
		let source = "";
		running = true;
		try {
			for (const p of plan) {
				source = p.id;
				const s = systems.get(source)!;
				const value = s.update({
					tick: next,
					dt: 1 / hz,
					previous: frame.state,
					commands: batch.filter((c) => c.target === p.id).map((c) => c.value),
					input(id) {
						if (!p.requires?.includes(id))
							throw Error("Undeclared input " + id);
						return state[id];
					},
					emit(event) {
						if (
							!running ||
							source !== p.id ||
							frame.tick !== next - 1 ||
							staged.length >= 65536
						)
							throw Error("Invalid event");
						staged.push({ source: p.id, event: copy(event) });
					},
				});
				state[p.id] = copy(value);
			}
			frame = Object.freeze({
				tick: next,
				state: Object.freeze(state),
				events: Object.freeze(staged.map((e) => Object.freeze(e))),
			});
			queue.delete(next);
			commands += batch.length;
			events += staged.length;
		} catch (cause) {
			pausedBy = source + " at tick " + next;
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
		mode = kind;
		const errors = [];
		for (let i = 0; i < count; i++) {
			tick();
			delivering = true;
			try {
				for (const listener of listeners)
					try {
						listener(frame);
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
			const amount = fraction + seconds * hz;
			const ticks = Math.floor(amount + 1e-10);
			idle();
			if (delivering || mode === "fixed")
				throw Error("Mixed or reentrant clock");
			fraction = amount - ticks;
			return run("elapsed", ticks);
		},
		readState() {
			idle();
			return frame;
		},
		enqueue({ tick, target, value }) {
			idle();
			if (
				pausedBy ||
				!Number.isSafeInteger(tick) ||
				tick <= frame.tick ||
				!systems.has(target) ||
				log.length >= 65536
			)
				throw RangeError("Invalid command or full recording");
			const entry = Object.freeze({ tick, target, value: copy(value) });
			const batch = queue.get(tick) ?? [];
			batch.push(entry);
			queue.set(tick, batch);
			log.push(entry);
		},
		recording() {
			idle();
			return { identity, ticks: frame.tick, commands: log.slice() };
		},
		metrics() {
			idle();
			return { tick: frame.tick, commands, events, lastMs, fault: pausedBy };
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
	if (
		!Number.isSafeInteger(record.ticks) ||
		record.ticks < 0 ||
		record.ticks > 1_000_000 ||
		!Array.isArray(record.commands) ||
		record.commands.length > 65536
	)
		throw RangeError("Invalid workload");
	const app = create();
	try {
		if (app.recording().identity !== record.identity)
			throw Error("Configuration mismatch");
		for (const command of record.commands) app.enqueue(command);
		for (let i = 0; i < record.ticks; i++) {
			const frame = app.step();
			observe?.(frame);
		}
		return app.readState();
	} finally {
		app.dispose();
	}
}

export function verifyReplay(
	create: () => Application,
	record: Recording,
	expected: readonly Frame[],
) {
	if (expected.length !== record.ticks) throw Error("Incomplete trace");
	return replay(create, record, (frame) => {
		if (JSON.stringify(frame) !== JSON.stringify(expected[frame.tick - 1]))
			throw Error("Divergence at tick " + frame.tick);
	});
}
