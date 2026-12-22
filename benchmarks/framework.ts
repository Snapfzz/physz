import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import {
	createPipeline,
	createTimeline,
	dispatchPlan,
	providerOrder,
	replayFrames,
} from "../dist/sdk/bindings.js";
import { fabricPose, fabricSystem, panel } from "../dist/sdk/cloth.js";
import { initialize } from "../dist/sdk/runtime.js";
import { supports } from "../dist/sdk/supports.js";
import {
	createApplication,
	type Frame,
	materials,
	mechanics,
	type Plugin,
	replay,
	restoreApplication,
	sphereContact,
	thermal,
	type Value,
	verifyReplay,
} from "../dist/sdk/systems.js";

import { contactApp, contactInputs } from "./contact-heat.ts";

const sdk = await initialize();
const json = readFileSync("benchmarks/fixtures/world.json", "utf8");
{
	const inputs = contactInputs(
		readFileSync("benchmarks/fixtures/contact-heat-v1.txt", "utf8"),
	);
	assert.equal(inputs.length, 6);
	const observed: Plugin = {
		id: "pair",
		phase: "loads",
		revision: "observed@1",
		config: inputs.map((i) => i.touching),
		create: () => ({
			initial: null,
			update: ({ tick }) => inputs[tick - 1].touching,
		}),
	};
	const run = (provider?: Plugin) => {
		const create = () => contactApp(sdk, json, provider);
		const app = create();
		const trace: Frame[] = [];
		for (const [i, { command, touching, hot, cold }] of inputs.entries()) {
			app.enqueue(command);
			const frame = app.step();
			trace.push(frame);
			assert.equal(frame.state.pair, touching);
			const [a, b] = frame.state.thermal as number[];
			assert.ok(Math.abs(a - hot) < 1e-10 && Math.abs(b - cold) < 1e-10);
			assert.deepEqual(
				frame.events,
				inputs[i - 1]?.touching === touching
					? []
					: [
							{
								source: "thermal",
								event: { kind: "contact", link: "ab", value: touching },
							},
						],
			);
		}
		const log = app.recording();
		assert.deepEqual(verifyReplay(create, log, trace), app.readState());
		app.dispose();
		return { trace, identity: log.identity };
	};
	const computed = run(),
		supplied = run(observed);
	assert.deepEqual(computed.trace, supplied.trace);
	assert.notEqual(computed.identity, supplied.identity);
	assert.throws(
		() => thermal(sdk, json, { provider: "pair", link: "missing" }),
		/binding/,
	);
	for (const value of [[], [0, 0, 0, -1, 1, 0, 0, 1]]) {
		const app = contactApp(sdk, json);
		app.enqueue({ target: "pair", tick: 1, value });
		assert.throws(() => app.step(), /pair at tick 1/);
		app.dispose();
	}
	for (const value of [
		{ kind: "contact", link: "ab", value: true },
		{ kind: "conductance", link: "ab", value: Number.MAX_VALUE },
	]) {
		let handle!: ReturnType<typeof sdk.create>;
		let events = 0;
		const app = contactApp(
			{
				...sdk,
				create(preset) {
					handle = sdk.create(preset);
					handle.onEvent(() => events++);
					return handle;
				},
			},
			json.replaceAll(
				'"heatCapacityJPerK": 100',
				'"heatCapacityJPerK": 0.000001',
			),
		);
		let published = 0;
		app.onCommit(() => published++);
		app.enqueue(inputs[0].command);
		const before = app.step();
		const thermalBefore = handle.readState();
		app.enqueue(inputs[1].command);
		app.enqueue({ tick: 2, target: "thermal", value });
		assert.throws(
			() => app.step(),
			(error: Error) => {
				assert.match(error.message, /thermal at tick 2/);
				assert.match(
					String(error.cause),
					value.kind === "contact" ? /controlled by provider/ : /2 thermal ab/,
				);
				return true;
			},
		);
		assert.throws(() => app.step(), /thermal at tick 2/);
		assert.equal(app.readState(), before);
		assert.equal(published, 1);
		assert.deepEqual(handle.readState(), thermalBefore);
		assert.equal(events, 1);
		assert.equal(app.metrics().events, 1);
		assert.equal(app.metrics().commands, 1);
		app.reset();
		app.enqueue(inputs[0].command);
		assert.deepEqual(app.step(), before);
		app.dispose();
	}
	// The thermal step succeeds here, then a later provider rejects the tick.
	{
		const reference = run().trace;
		let failAt = 3;
		const handles: ReturnType<typeof sdk.create>[] = [];
		const create = () =>
			createApplication(60, [
				thermal(
					{
						create(preset) {
							const handle = sdk.create(preset);
							handles.push(handle);
							return handle;
						},
					},
					json,
					{ provider: "pair", link: "ab" },
				),
				sphereContact("pair"),
				{
					id: "late",
					phase: "observation",
					revision: "1",
					requires: ["thermal"],
					config: null,
					create: () => ({
						initial: null,
						update({ tick, emit }) {
							if (tick !== failAt) return null;
							emit("rejected");
							throw Error("Late failure");
						},
					}),
				},
			]);
		const physical = ({ tick, state, events }: Frame) => ({
			tick,
			pair: state.pair,
			thermal: state.thermal,
			events,
		});
		const app = create();
		const published: Frame[] = [];
		app.onCommit((frame) => published.push(frame));
		for (const { command } of inputs) app.enqueue(command);
		app.step();
		const before = app.step();
		const log = app.recording();
		const { events, commands } = app.metrics();
		assert.throws(() => app.step(), /late at tick 3/);
		assert.equal(app.readState(), before);
		assert.equal(published.length, 2);
		assert.deepEqual(app.recording(), log);
		assert.equal(app.metrics().events, events);
		assert.equal(app.metrics().commands, commands);
		// The private solver ran ahead, so resuming in place must stay impossible.
		assert.equal(handles[0].readState().tick, 3);
		assert.throws(() => app.step(), /late at tick 3/);
		failAt = 0;
		assert.throws(() => app.step(), /late at tick 3/);
		const restored = restoreApplication(create, app.recording(), before);
		assert.equal(handles[1].readState().tick, 2);
		app.dispose();
		assert.throws(() => handles[0].readState());
		published.push(...inputs.slice(2).map(() => restored.step()));
		assert.deepEqual(published.map(physical), reference.map(physical));
		restored.dispose();
	}
}
const trace: string[] = [];
function probe(id: string, requires: string[] = []): Plugin {
	return {
		id,
		requires,
		config: null,
		phase: "loads",
		revision: "1",
		create() {
			trace.push(id);
			return {
				initial: 0,
				update: ({ tick }) => tick,
				dispose: () => trace.push("-" + id),
			};
		},
	};
}
for (const row of readFileSync("benchmarks/fixtures/dispatch-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [hz, limit, fraction, seconds, ticks, rest, skipped] = row
		.split(" ")
		.map(Number);
	const plan = () => dispatchPlan(hz, limit, fraction, seconds);
	if (ticks < 0) assert.throws(plan);
	else {
		const [run, left, drop] = plan();
		assert.equal(run, ticks);
		assert.ok(
			Math.abs(left - rest) < 1e-13 && Math.abs(drop - skipped) < 1e-13,
		);
	}
}
for (const row of readFileSync("benchmarks/fixtures/schedule-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [n, ...data] = row.split(" ").map(Number);
	const graph = new Uint8Array(data.slice(0, n * (n + 1)));
	const expected = data.slice(graph.length);
	const plan = () => providerOrder(n, graph);
	if (expected.length === 1 && expected[0] === 255) assert.throws(plan);
	else assert.deepEqual([...plan()], expected);
}
{
	const graph = new Uint8Array(256 * 257);
	for (let i = 0; i < 255; i++) graph[i * 257 + i + 2] = 1;
	assert.deepEqual(
		[...providerOrder(256, graph)],
		Array.from({ length: 256 }, (_, i) => 255 - i),
	);
	graph[255 * 257 + 1] = 1;
	const path = Array.from({ length: 257 }, (_, i) => `#${i % 256}`).join(
		" -> ",
	);
	assert.throws(
		() => providerOrder(256, graph),
		(error) => error === `Provider cycle: ${path}`,
	);
	for (const count of [1.5, 2 ** 32 + 1, -4294967295])
		assert.throws(() => providerOrder(count, new Uint8Array(2)), RangeError);
}
const edge = createApplication(1, [probe("edge")]);
assert.equal(edge.advance(0.99999999999).tick, 0);
assert.equal(edge.advance(1e-11).tick, 1);
edge.dispose();
const committed = createApplication(4, [probe("listener")], 1);
const off = committed.onCommit(() => {
	throw Error("listener failed");
});
assert.throws(() => committed.advance(0.625), AggregateError);
off();
assert.equal(committed.metrics().fault, null);
assert.equal(committed.metrics().skippedSeconds, 0.25);
assert.equal(committed.advance(0.125).tick, 2);
committed.dispose();
trace.length = 0;
assert.throws(
	() => createApplication(60, [probe("a"), probe("a")]),
	/duplicate provider: a/,
);
assert.throws(
	() => createApplication(60, [probe("sink", ["missing"])]),
	/Missing provider: missing required by sink/,
);
assert.throws(
	() =>
		createApplication(60, [
			probe("view", ["wind"]),
			probe("wind", ["cloth"]),
			probe("cloth", ["wind"]),
		]),
	{ message: "Provider cycle: wind -> cloth -> wind" },
);
assert.throws(() => createApplication(60, [probe("loop", ["loop"])]), {
	message: "Provider cycle: loop -> loop",
});
assert.throws(
	() =>
		createApplication(60, [
			probe("force", ["hit"]),
			{ ...probe("hit"), phase: "contact" },
		]),
	{ message: "Invalid phase dependency: force -> hit" },
);
assert.equal(trace.length, 0);
assert.throws(() =>
	createApplication(60, [
		probe("b", ["a"]),
		probe("a"),
		{
			...probe("fail"),
			create() {
				throw Error("stop");
			},
		},
	]),
);
assert.deepEqual(trace, ["a", "b", "-b", "-a"]);
{
	const valid = { initial: 0, update: () => 1 };
	for (const invalid of [
		null,
		undefined,
		{ ...valid, dispose: 42 },
		{ ...valid, shareUnchanged: "true" },
		{ ...valid, update: null },
	]) {
		trace.length = 0;
		let broken = false;
		const build = () =>
			createApplication(60, [
				probe("parent"),
				{
					...probe("child", ["parent"]),
					create: () => (broken ? (invalid as never) : valid),
				},
				probe("view", ["child"]),
			]);
		const app = build();
		broken = true;
		trace.length = 0;
		const expected = { name: "TypeError", message: "Invalid system: child" };
		assert.throws(() => app.reset(), expected);
		assert.throws(() => app.readState(), /Disposed/);
		app.dispose();
		assert.deepEqual(trace, ["-view", "-parent", "parent", "-parent"]);
		trace.length = 0;
		assert.throws(build, expected);
		assert.deepEqual(trace, ["parent", "-parent"]);
	}
	trace.length = 0;
	const cleanup = Error("child cleanup");
	assert.throws(
		() =>
			createApplication(60, [
				probe("parent"),
				{
					...probe("child", ["parent"]),
					create: () => ({
						...valid,
						update: null as never,
						dispose() {
							trace.push("-child");
							throw cleanup;
						},
					}),
				},
			]),
		(error) =>
			error instanceof AggregateError &&
			error.errors[0] instanceof TypeError &&
			error.errors[0].message === "Invalid system: child" &&
			error.errors[1] instanceof AggregateError &&
			error.errors[1].errors[0] === cleanup,
	);
	assert.deepEqual(trace, ["parent", "-child", "-parent"]);
}
{
	let duringReset = () => {};
	const base = probe("owner");
	const rebuild = createApplication(60, [
		base,
		{
			...probe("dependent", ["owner"]),
			create(hz) {
				duringReset();
				return probe("dependent").create(hz);
			},
		},
	]);
	rebuild.step();
	duringReset = () => {
		assert.throws(() => rebuild.step(), /Reentrant/);
		assert.throws(() => rebuild.dispose(), /Reentrant/);
		assert.throws(() => rebuild.reset(), /Reentrant/);
		assert.throws(() => rebuild.readState(), /Reentrant/);
	};
	rebuild.reset();
	assert.equal(rebuild.readState().tick, 0);
	assert.equal(rebuild.step().tick, 1);
	trace.length = 0;
	duringReset = () => rebuild.dispose();
	assert.throws(() => rebuild.reset(), /Reentrant/);
	assert.throws(() => rebuild.step(), /Disposed/);
	rebuild.dispose();
	assert.deepEqual(trace, ["-dependent", "-owner", "owner", "-owner"]);
}
{
	let checkExpired = () => {};
	let fail = false;
	const consumer: Plugin = {
		...probe("consumer", ["allowed"]),
		create() {
			Reflect.set(this.requires!, "1", "private");
			Reflect.set(this, "requires", ["allowed", "private"]);
			return {
				initial: 0,
				update({ input, emit }) {
					checkExpired();
					assert.throws(() => input("private"), /Undeclared/);
					checkExpired = () => {
						assert.throws(() => input("allowed"), /Expired/);
						assert.throws(() => emit(0), /Invalid event/);
					};
					emit(input("allowed"));
					if (fail) throw Error("Interrupted update");
					return input("allowed");
				},
			};
		},
	};
	const isolated = createApplication(60, [
		probe("allowed"),
		probe("private"),
		consumer,
	]);
	assert.equal(isolated.step().state.consumer, 1);
	checkExpired();
	isolated.reset();
	assert.deepEqual(isolated.step().events, [{ source: "consumer", event: 1 }]);
	const committedFrame = isolated.readState();
	isolated.enqueue({ tick: 2, target: "allowed", value: 11 });
	isolated.enqueue({ tick: 2, target: "consumer", value: 22 });
	fail = true;
	assert.throws(() => isolated.step(), /consumer at tick 2/);
	checkExpired();
	assert.equal(isolated.readState(), committedFrame);
	assert.equal(isolated.metrics().events, 1);
	assert.equal(isolated.metrics().commands, 0);
	assert.equal(isolated.metrics().faultContext?.stage, "update");
	assert.equal(isolated.recording().commands.length, 2);
	isolated.dispose();
	checkExpired();
}
const fault = createApplication(
	60,
	[
		{
			...probe("broken"),
			create: () => ({
				initial: null,
				update({ emit, tick }) {
					emit(tick);
					return tick === 2 ? NaN : tick;
				},
			}),
		},
	],
	2,
);
const last = fault.step();
assert.throws(() => fault.step(), /broken at tick 2/);
assert.equal(fault.readState(), last);
assert.equal(fault.metrics().events, 1);
assert.throws(() => fault.step());
fault.reset();
assert.throws(() => fault.advance(1), /broken at tick 2/);
assert.equal(fault.readState().tick, 1);
assert.equal(fault.metrics().skippedSeconds, 0);
fault.reset();
assert.equal(fault.metrics().faultContext, null);
const observerError = Error("observer lost tick 1");
fault.onCommit(() => {
	throw observerError;
});
assert.throws(
	() => fault.advance(1),
	(e) =>
		e instanceof AggregateError &&
		e.errors.length === 2 &&
		e.errors[0] === observerError &&
		e.errors[1].cause instanceof TypeError,
);
assert.equal(fault.metrics().tick, 1);
assert.equal(fault.metrics().events, 1);
assert.deepEqual(fault.metrics().faultContext, {
	tick: 2,
	provider: "broken",
	phase: "loads",
	stage: "snapshot",
});
assert(Object.isFrozen(fault.metrics().faultContext));
assert.equal(fault.metrics().fault, "broken at tick 2");
assert(!("faultContext" in fault.recording()));
fault.dispose();
fault.dispose();
assert.throws(() => fault.step());
const energy: Plugin = {
	id: "energyJ",
	phase: "observation",
	revision: "1",
	config: [100, 100],
	requires: ["thermal"],
	create: () => ({
		initial: 60000,
		update({ input }) {
			const [a, b] = input("thermal") as number[];
			return 100 * (a + b);
		},
	}),
};
const make = () =>
	createApplication(60, [
		energy,
		thermal(sdk, json),
		supports(
			1,
			[2, 3],
			[
				[1, 2, 5],
				[1, 3, 6],
			],
		),
	]);
// Private graphs and fabric arrays change before the later provider fails.
{
	const sheet = panel(5, 6, "cotton");
	const pins = sheet.pins.map((i) => sheet.positions[i]);
	const poses = [1, 2, 3, 4, 5].map((tick) => ({
		tick,
		value: fabricPose({
			pins,
			windMps: [tick, 0, 2],
			sphere: null,
			exposure: { rainKg: 0.001 * tick, heatJ: 0 },
		}),
	}));
	const hits = [
		{ tick: 1, value: [0, 3, 0, 0] },
		{ tick: 3, value: [0, 3, 4, 0] },
		{ tick: 5, value: [0, 3, 4, 0] },
	];
	const cases: [() => Plugin, { tick: number; value: Value }[]][] = [
		[() => supports(1, [2], [[1, 2, 5]]), hits],
		[() => fabricSystem(sheet), poses],
	];
	for (const [provider, inputs] of cases) {
		let failAt = 0;
		const target = provider().id;
		const create = () =>
			createApplication(60, [
				provider(),
				{
					id: "late",
					phase: "observation",
					revision: "1",
					config: null,
					create: () => ({
						initial: null,
						update({ tick }) {
							if (tick === failAt) throw Error("Late failure");
							return null;
						},
					}),
				},
			]);
		const start = () => {
			const app = create();
			for (const input of inputs) app.enqueue({ target, ...input });
			return app;
		};
		const uninterrupted = start();
		const expected = Array.from({ length: 5 }, () => uninterrupted.step());
		uninterrupted.dispose();
		// Without this difference, losing the rejected tick would go unnoticed.
		assert.notDeepEqual(expected[2].state, expected[1].state);
		failAt = 3;
		const app = start();
		app.step();
		const before = app.step();
		const log = app.recording();
		assert.throws(() => app.step(), /late at tick 3/);
		assert.equal(app.readState(), before);
		assert.deepEqual(before, expected[1]);
		assert.deepEqual(app.recording(), log);
		failAt = 0;
		assert.throws(() => app.step(), /late at tick 3/);
		const restored = restoreApplication(create, app.recording(), before);
		app.dispose();
		for (const frame of expected.slice(2))
			assert.deepEqual(restored.step(), frame);
		restored.dispose();
	}
}
{
	const net = createApplication(60, [
		supports(
			1,
			[2, 4],
			[
				[1, 2, 5],
				[1, 3, 5],
				[3, 4, 6],
			],
		),
	]);
	const rows = readFileSync("benchmarks/fixtures/supports-v1.txt", "utf8")
		.trim()
		.split("\n");
	assert.equal(rows.length, 6);
	for (const [i, line] of rows.entries()) {
		const [id, x, y, z, broken, connected] = line.split(" ").map(Number);
		net.enqueue({ target: "supports", tick: i + 1, value: [id, x, y, z] });
		const frame = net.step();
		assert.equal(frame.state.supports, Boolean(connected));
		assert.deepEqual(
			frame.events,
			broken ? [{ source: "supports", event: { kind: "break", id } }] : [],
		);
	}
	net.dispose();
}
const app = make();
const frames: Frame[] = [];
app.onCommit((f) => frames.push(f));
for (const tick of [1, 2])
	app.enqueue({ target: "supports", tick, value: [0, 3, 4, 0] });
app.enqueue({ target: "supports", tick: 3, value: [1, 7, 0, 0] });
for (const value of [false, true])
	app.enqueue({
		target: "thermal",
		tick: 120,
		value: { kind: "contact", link: "ab", value },
	});
for (let i = 0; i < 300; i++) app.step();
assert.equal(frames[0].state.supports, true);
assert.equal(frames[1].events.length, 0);
assert.equal(frames[2].state.supports, false);
assert.equal(app.metrics().events, 4);
assert.ok(
	frames.every((f) => Math.abs(Number(f.state.energyJ) - 60000) < 1e-6),
);
assert.ok(
	Math.abs((app.readState().state.thermal as number[])[0] - 318.394) < 0.001,
);
const log = app.recording();
assert.deepEqual(verifyReplay(make, log, frames), app.readState());
assert.throws(
	() => verifyReplay(make, log, [frames[1], ...frames.slice(1)]),
	/tick 1/,
);
const mutable = structuredClone(log);
const restored = replay(
	() => {
		mutable.commands[0].target = "invalid";
		return make();
	},
	mutable,
	() => {
		mutable.ticks = 1;
	},
);
assert.deepEqual(restored, app.readState());
let allocations = 0;
assert.throws(
	() =>
		replay(
			() => {
				allocations++;
				return make();
			},
			{ ...log, commands: [{ ...log.commands[0], value: NaN }] },
		),
	/finite data/,
);
assert.equal(allocations, 0);
assert.throws(() => replay(make, { ...log, identity: "wrong" }));
assert.throws(() => app.advance(0.1));
app.dispose();
for (const fps of [30, 60, 120]) {
	const live = make();
	const observed: Frame[] = [];
	live.onCommit((f) => observed.push(f));
	for (const c of log.commands) live.enqueue(c);
	for (let i = 0; i < fps * 5; i++) live.advance(1 / fps);
	assert.deepEqual(observed, frames);
	live.dispose();
}
const sports = mechanics(sdk);
const leather = {
	kind: "bag" as const,
	id: "test",
	revision: 1,
	source: "synthetic",
	illustrative: true,
	springPerS2: 600,
	dampingPerS: 38,
};
const profiles = readFileSync("benchmarks/fixtures/material-v1.txt", "utf8")
	.trim()
	.split("\n");
assert.equal(profiles.length, 13);
for (const line of profiles) {
	const [kind, a, b, c, d, valid] = line.split(" ").map(Number);
	const profile =
		kind === 1
			? {
					...leather,
					kind: "sand" as const,
					restitution: a,
					friction: b,
					rolling: c,
					stoppingMps2: d,
				}
			: { ...leather, springPerS2: a, dampingPerS: b };
	if (valid) assert(Object.isFrozen(materials([profile])("test@1")));
	else assert.throws(() => materials([profile]), RangeError);
}
assert.throws(
	() => materials([{ ...leather, dampingPerS: "46" as unknown as number }]),
	RangeError,
);
assert.throws(() => materials([leather, leather]));
assert.throws(() => materials([{ ...leather, springPerS2: -1 }]));
assert.throws(() => sports.shot(42, 98, "bad"));
const bag = sports.bag(35);
const custom = mechanics(sdk, materials([leather])).bag(35, "test@1");
for (const b of [bag, custom]) b.strike(36, 1.2, 0.04);
const response = bag.advance(1 / 240);
assert.ok(Math.abs(response.dent - (3.6 * (1 - 46 / 240)) / 240) < 1e-12);
assert.notEqual(custom.advance(1 / 240).dent, response.dent);
assert.deepEqual(
	replay(() => sports.bag(35).app, bag.app.recording()),
	bag.app.readState(),
);
const altered = mechanics(sdk, materials([{ ...leather, dampingPerS: 39 }]));
assert.throws(
	() => replay(() => altered.bag(35, "test@1").app, custom.app.recording()),
	/Configuration mismatch/,
);
bag.app.reset();
assert.equal(bag.advance(0).dent, 0);
bag.strike(36, 1.2, -0.04);
const mirrored = bag.advance(1 / 240);
assert.equal(mirrored.twist, -response.twist);
assert.equal(mirrored.angle, response.angle);
bag.dispose();
custom.dispose();
for (const key of ["loose@1", "packed@1"]) {
	const factory = () => sports.shot(42, 98, key);
	const shot = factory();
	const t = performance.now();
	const state = shot.advance(1);
	const v = 98 / 7.26,
		angle = (42 * Math.PI) / 180;
	assert.ok(Math.abs(state.x - v * Math.cos(angle)) < 1e-9);
	assert.ok(Math.abs(state.y - (1.96 + v * Math.sin(angle) - 9.81 / 2)) < 1e-9);
	for (let i = 0; i < 9; i++) shot.advance(1);
	const final = shot.advance(0);
	assert.ok(final.resting);
	const contact = final.firstContact!;
	const vertical = v * Math.sin(angle);
	const time = (vertical + Math.sqrt(vertical ** 2 + 2 * 9.81 * 1.9)) / 9.81;
	assert.ok(Math.abs(contact - v * Math.cos(angle) * time) < 1e-9);
	assert.ok(final.x > contact);
	assert.equal(shot.imprint(contact, 0), -final.depth);
	for (const z of [0.1, -0.1, 0.4]) {
		const q = (z * z) / 0.018;
		const offset = final.depth * (0.16 * q - 1) * Math.exp(-0.65 * q);
		assert.ok(Math.abs(shot.imprint(contact, z) - offset) < 1e-12);
	}
	assert.throws(() => shot.imprint(contact, Number.NaN));
	assert.ok(
		Math.abs(
			final.depth -
				Math.min(
					0.049,
					((v * Math.sin(angle)) ** 2 + 2 * 9.81 * 1.9) /
						(key === "loose@1" ? 2800 : 7800),
				),
		) < 1e-9,
	);
	console.log(key, "1200 ticks ms", performance.now() - t);
	assert.deepEqual(
		replay(() => factory().app, shot.app.recording()),
		shot.app.readState(),
	);
	shot.dispose();
}
for (const name of [
	"systems",
	"application",
	"supports",
	"links",
	"linkbytes",
]) {
	console.log(
		name,
		"gzip bytes",
		gzipSync(readFileSync("dist/sdk/" + name + ".js")).length,
	);
}
console.log(
	"Application lifecycle, headless replay, mechanics and material checks passed",
);

const control = createApplication(60, [probe("clock")], 2);
control.pause(true);
assert.equal(control.advance(1).tick, 0);
control.pause(false);
assert.equal(control.advance(1).tick, 2);
assert.equal(control.metrics().skippedSeconds, 58 / 60);
control.reset();
assert.equal(control.metrics().skippedSeconds, 0);
assert.equal(control.advance(3.5 / 60).tick, 2);
assert.equal(control.metrics().skippedSeconds, 1 / 60);
control.pause(true);
assert.equal(control.advance(1).tick, 2);
control.pause(false);
assert.equal(control.advance(0.5 / 60).tick, 3);
assert.equal(control.metrics().skippedSeconds, 1 / 60);
control.advance(0.5 / 60);
control.reset();
assert.equal(control.advance(0.5 / 60).tick, 0);
control.reset();
assert.equal(control.step().tick, 1);
control.dispose();
assert.throws(() => control.reset());
const thrown = sports.shot(42, 98, "loose@1");
for (let t = 0; t < 6; t++) thrown.advance(1);
const landing = thrown.advance(0).firstContact!;
assert.ok(thrown.imprint(landing, 0) < 0);
thrown.app.reset();
assert.equal(thrown.imprint(landing, 0), 0);
thrown.dispose();

const timeline = createTimeline();
for (const line of readFileSync("benchmarks/fixtures/timeline-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [op, tick, count, ok, ...due] = line.split(" ").map(Number);
	assert.equal(
		op ? timeline.commit(tick, count) : timeline.enqueue(tick),
		Boolean(ok),
	);
	assert.deepEqual([...timeline.due()], due);
}
timeline.free();
{
	const [[count, ...graph], ...rows] = readFileSync(
		"benchmarks/fixtures/pipeline-v1.txt",
		"utf8",
	)
		.trim()
		.split("\n")
		.map((line) => line.split(" ").map(Number));
	const p = createPipeline(count, Uint8Array.from(graph));
	for (const [op, value, ok, ...status] of rows) {
		const run = [
			() => p.enqueue(value),
			() => p.begin()?.length === value,
			() => p.emit(),
			() => p.complete(value),
			() => p.commit(),
			() => p.abort(value === 1),
		][op];
		assert.equal(run(), Boolean(ok));
		assert.deepEqual([...p.status()], status);
	}
	assert.equal(rows.length, 35);
	p.free();
	assert.throws(() => createPipeline(1, new Uint8Array(1)));
}
const makeQueue = () =>
	createApplication(60, [
		{
			id: "q",
			phase: "loads",
			config: null,
			revision: "1",
			create: () => ({ initial: [], update: ({ commands }) => commands }),
		},
	]);
const queued = makeQueue();
for (const [tick, value] of [
	[3, 10],
	[1, 20],
	[1, 30],
	[3, 40],
	[7, 50],
])
	queued.enqueue({ target: "q", tick, value });
assert.deepEqual(queued.step().state.q, [20, 30]);
assert.throws(() => queued.enqueue({ target: "q", tick: 1, value: 0 }));
assert.deepEqual(queued.step().state.q, []);
assert.deepEqual(queued.step().state.q, [10, 40]);
assert.equal(queued.metrics().commands, 4);
assert.equal(queued.metrics().recordedCommands, 5);
assert.deepEqual(replay(makeQueue, queued.recording()), queued.readState());
queued.reset();
assert.equal(queued.metrics().recordedCommands, 0);
for (let i = 0; i < 7; i++) assert.deepEqual(queued.step().state.q, []);
queued.dispose();

const fanout = () =>
	createApplication(
		60,
		Array.from(
			{ length: 256 },
			(_, index): Plugin => ({
				...probe(String(index)),
				create: () => ({
					initial: 0,
					update({ commands }) {
						assert(Object.isFrozen(commands));
						assert.equal(commands.length, 256);
						for (let i = 0; i < commands.length; i++)
							assert.equal(commands[i], i * 256 + index);
						return commands.length;
					},
				}),
			}),
		),
	);
const full = fanout();
for (let i = 0; i < 65536; i++)
	full.enqueue({ tick: 1, target: String(i % 256), value: i });
assert.throws(() => full.enqueue({ tick: 1, target: "0", value: 65536 }));
const started = performance.now();
const published = full.step();
console.log("fanout-v1 single step ms", performance.now() - started);
assert.equal(full.metrics().commands, 65536);
assert.deepEqual(replay(fanout, full.recording()), published);
full.dispose();

for (const line of readFileSync(
	"benchmarks/fixtures/replay-driver-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [ticks, diverge, fail, status, first, count] = line
		.split(" ")
		.map(Number);
	let calls = 0;
	const error = Error("provider fault");
	const run = () =>
		replayFrames(ticks, {
			frame(tick) {
				assert.equal(tick, ++calls);
				if (tick === fail) throw error;
				return tick !== diverge;
			},
		});
	if (status === 3) assert.throws(run, /Invalid workload/);
	else if (status === 2) assert.throws(run, (e) => e === error);
	else assert.equal(run(), first);
	assert.equal(calls, count);
}
const original = makeQueue();
const reference = [original.step(), original.step(), original.step()];
const recording = original.recording();
original.dispose();
{
	let seed = 1;
	let updates = 0;
	let releases = 0;
	const factory = () =>
		createApplication(60, [
			{
				...probe("seed"),
				create: () => ({
					initial: { seed },
					update() {
						updates++;
						return 0;
					},
					dispose() {
						releases++;
					},
				}),
			},
		]);
	const source = factory();
	const zero = source.recording();
	source.step();
	const saved = JSON.parse(JSON.stringify(source.recording()));
	seed = 2;
	source.reset();
	const rebuilt = source.recording();
	source.dispose();
	for (const capture of [zero, saved]) {
		assert.throws(() => replay(factory, capture), /Divergence at tick 0/);
	}
	assert.equal(updates, 1);
	assert.equal(releases, 4);
	assert.deepEqual(replay(factory, rebuilt).state.seed, { seed: 2 });
	const legacy = JSON.parse(saved.identity);
	assert.equal(legacy.schema, 2);
	assert.deepEqual(legacy.initialState.seed, { seed: 1 });
	delete legacy.initialState;
	assert.throws(
		() => replay(factory, { ...saved, identity: JSON.stringify(legacy) }),
		/Divergence at tick 0/,
	);
	legacy.schema = 1;
	assert.equal(
		replay(factory, { ...saved, identity: JSON.stringify(legacy) }).tick,
		1,
	);
	legacy.hz = 120;
	assert.throws(
		() => replay(factory, { ...saved, identity: JSON.stringify(legacy) }),
		/Configuration mismatch/,
	);
}
const missingFrame = reference.slice();
Reflect.deleteProperty(missingFrame, "1");
let replayCreations = 0;
assert.throws(
	() =>
		verifyReplay(
			() => {
				replayCreations++;
				return makeQueue();
			},
			recording,
			missingFrame,
		),
	/Incomplete trace/,
);
assert.equal(replayCreations, 0);
const wrong = reference.slice();
wrong[1] = { ...reference[1], state: { q: [42] } };
assert.throws(
	() =>
		verifyReplay(
			() => {
				wrong[1] = reference[1];
				return makeQueue();
			},
			recording,
			wrong,
		),
	/Divergence at tick 2/,
);
assert.throws(
	() =>
		replay(() => {
			const a = makeQueue();
			a.step();
			return a;
		}, recording),
	/fresh application/,
);
assert.throws(
	() =>
		replay(makeQueue, recording, () => {
			throw Error("observer stopped");
		}),
	/observer stopped/,
);

for (const ticks of [-1, 1.5, 2 ** 32 + 1])
	assert.throws(() => replayFrames(ticks, { frame: () => true }), RangeError);
const primary = Error("observer fault");
const secondary = Error("cleanup fault");
let releases = 0;
assert.throws(
	() =>
		replay(
			() => {
				const q = makeQueue();
				return {
					...q,
					dispose() {
						q.dispose();
						releases++;
						throw secondary;
					},
				};
			},
			recording,
			() => {
				throw primary;
			},
		),
	(e) =>
		e instanceof AggregateError &&
		e.errors[0] === primary &&
		e.errors[1] === secondary,
);
assert.equal(releases, 1);

const nested = { n: 1, vector: [1, -0, 3] };
const shallow = Object.freeze({ nested });
const shared = createApplication(60, [
	{
		id: "share",
		revision: "1",
		phase: "loads",
		config: null,
		create: () => ({
			shareUnchanged: true,
			initial: null,
			update: ({ tick }) => (tick === 3 ? { nested: { n: NaN } } : shallow),
		}),
	},
]);
const firstState = shared.step();
nested.n = 2;
nested.vector[0] = 2;
assert.deepEqual(firstState.state.share, {
	nested: { n: 1, vector: [1, -0, 3] },
});
nested.vector[2] = Infinity;
assert.throws(() => shared.step(), /Fault in share/);
assert.equal(shared.readState(), firstState);
nested.vector[2] = 3;
shared.reset();
shared.step();
const secondState = shared.step();
assert.deepEqual(secondState.state.share, { nested });
assert.throws(() => shared.step(), /Fault in share/);
assert.equal(shared.readState(), secondState);
shared.dispose();

const cyclic: Record<string, Value> = {};
cyclic.loop = cyclic;
const unsafeKeys = JSON.parse('{"__proto__":{"owned":42}}');
const guarded = createApplication(1, [
	{
		id: "guard",
		phase: "loads",
		revision: "1",
		config: null,
		create: () => ({
			initial: null,
			shareUnchanged: true,
			update: ({ tick }) => (tick === 1 ? unsafeKeys : cyclic),
		}),
	},
]);
const guardedFrame = guarded.step();
assert.equal(Object.getPrototypeOf(guardedFrame.state.guard), Object.prototype);
assert.ok(Object.hasOwn(guardedFrame.state.guard as object, "__proto__"));
assert.throws(() => guarded.step(), /Fault in guard/);
assert.equal(guarded.readState(), guardedFrame);
guarded.dispose();

{
	let nestedDispose = () => {};
	const owner = probe("nested");
	const app = createApplication(60, [
		{
			...owner,
			create(hz) {
				return { ...owner.create(hz), dispose: () => nestedDispose() };
			},
		},
	]);
	nestedDispose = () => app.dispose();
	const ticks: number[] = [];
	const unsubscribe = app.onCommit((frame) => ticks.push(frame.tick));
	app.step();
	app.reset();
	app.step();
	unsubscribe();
	app.step();
	app.dispose();
	app.dispose();
	assert.deepEqual(ticks, [1, 1]);
}
{
	const calls: string[] = [];
	const failing = (id: string, requires: string[] = []): Plugin => {
		const base = probe(id, requires);
		return {
			...base,
			create(hz) {
				return {
					...base.create(hz),
					dispose() {
						calls.push(id);
						throw Error(id);
					},
				};
			},
		};
	};
	const app = createApplication(60, [
		failing("child", ["parent"]),
		failing("parent"),
	]);
	assert.throws(
		() => app.reset(),
		(e) =>
			e instanceof AggregateError &&
			e.errors.map((x) => x.message).join() === "child,parent",
	);
	assert.throws(() => app.step(), /Disposed/);
	app.dispose();
	assert.deepEqual(calls, ["child", "parent"]);
}

{
	const source = { ...leather };
	const target = mechanics(sdk, () => source).bag(35, "test@1");
	const punch = () => {
		target.strike(36, 1.2, 0.04);
		return target.advance(1 / 240);
	};
	const first = punch();
	source.dampingPerS++;
	target.app.reset();
	assert.deepEqual(punch(), first);
	target.dispose();
	assert.throws(
		() => mechanics(sdk, () => source).bag(35, "test@2"),
		/Unknown material/,
	);
	const sand = { ...materials()("loose@1") };
	if (sand.kind !== "sand") throw Error("Expected sand");
	const shot = mechanics(sdk, () => sand).shot(42, 98, "loose@1");
	const land = () => {
		shot.advance(1);
		shot.advance(1);
		return shot.advance(1);
	};
	const landed = land();
	sand.restitution = 0.28;
	shot.app.reset();
	assert.deepEqual(land(), landed);
	shot.dispose();
}
{
	const dependencies = ["owner"];
	const consumer = probe("consumer", dependencies);
	const app = createApplication(60, [consumer, probe("owner")]);
	dependencies[0] = "missing";
	trace.length = 0;
	app.reset();
	assert.deepEqual(trace, ["-consumer", "-owner", "owner", "consumer"]);
	app.dispose();
	trace.length = 0;
	assert.throws(
		() => createApplication(60, [consumer, probe("owner")]),
		/Missing provider/,
	);
	assert.deepEqual(trace, []);
}

{
	const decorated = Object.assign([1], { extra: { n: 1 } });
	const owner = probe("data");
	const app = createApplication(60, [owner]);
	for (const value of [decorated, cyclic, Array(2)])
		assert.throws(
			() => app.enqueue({ tick: 1, target: "data", value }),
			TypeError,
		);
	assert.equal(app.recording().commands.length, 0);
	const shared = [1, 2];
	app.enqueue({ tick: 1, target: "data", value: [shared, shared] });
	assert.equal(app.step().tick, 1);
	app.dispose();
	for (const mode of ["event", "snapshot", "shared"]) {
		const world = createApplication(60, [
			{
				...owner,
				create: () => ({
					initial: null,
					shareUnchanged: mode === "shared",
					update({ emit }) {
						emit(mode === "event" ? decorated : 1);
						return mode === "event" ? 1 : decorated;
					},
				}),
			},
		]);
		const prior = world.readState();
		assert.throws(() => world.step(), /Fault in data/);
		assert.equal(world.readState(), prior);
		assert.equal(world.metrics().events, 0);
		world.dispose();
	}
}

// A getter runs synchronously while structuredClone reads the outer event.
for (const elapsed of [false, true]) {
	const app = createApplication(60, [
		{
			...probe("burst"),
			create: () => ({
				initial: null,
				update({ tick, emit }) {
					for (let i = 0; i < 65535; i++) emit(i);
					if (tick === 1) emit(65535);
					else
						emit({
							get value() {
								emit(65536);
								return 65535;
							},
						});
					return tick;
				},
			}),
		},
	]);
	const committed: number[] = [];
	app.onCommit((frame) => committed.push(frame.tick));
	if (!elapsed) app.step();
	assert.throws(
		() => (elapsed ? app.advance(2 / 60) : app.step()),
		/burst at tick 2/,
	);
	assert.deepEqual(committed, [1]);
	assert.equal(app.readState().events.length, 65536);
	assert.equal(app.readState().events.at(-1)?.event, 65535);
	assert.equal(app.metrics().events, 65536);
	assert.equal(app.metrics().faultContext?.stage, "update");
	app.dispose();
}

for (const operation of ["reset", "step", "enqueue"] as const) {
	for (const at of [1, recording.ticks]) {
		const target = makeQueue();
		let observed = 0;
		assert.throws(
			() =>
				replay(
					() => target,
					recording,
					(frame) => {
						observed++;
						if (frame.tick !== at) return;
						if (operation === "enqueue")
							target.enqueue({ tick: at + 1, target: "q", value: 42 });
						else target[operation]();
					},
				),
			new RegExp("Divergence at tick " + at),
		);
		assert.equal(observed, at);
		assert.throws(() => target.readState(), /Disposed/);
	}
}

for (const at of [1, recording.ticks]) {
	const target = makeQueue();
	target.onCommit(({ tick }) => {
		if (tick === at) target.enqueue({ tick: at + 1, target: "q", value: 42 });
	});
	assert.throws(
		() => verifyReplay(() => target, recording, reference),
		new RegExp("Divergence at tick " + at),
	);
	assert.throws(() => target.readState(), /Disposed/);
}

// Reject the commit after a private solver has advanced.
function failCommit(step: () => unknown) {
	const pipeline = createPipeline(1, new Uint8Array(2));
	const proto = Object.getPrototypeOf(pipeline);
	pipeline.free();
	const original = proto.commit;
	try {
		proto.commit = () => false;
		assert.throws(step, /Fault in commit/);
	} finally {
		proto.commit = original;
	}
}
{
	const sports = mechanics(sdk);
	const bag = sports.bag(35);
	bag.strike(36, 1.2, 0.04);
	bag.app.step();
	const dent = () => bag.displacement(-0.2, -0.2, 0);
	assert.ok(dent() !== 0);
	const held = bag.app.readState();
	failCommit(() => bag.app.step());
	assert.equal(bag.app.readState(), held);
	assert.throws(dent, /Fault in commit/);
	bag.app.reset();
	assert.equal(dent(), 0);
	bag.dispose();

	const shot = sports.shot(42, 98, "loose@1");
	const mark = () => shot.imprint(landing, 0);
	assert.equal(mark(), 0);
	for (let t = 0; t < 6; t++) shot.advance(1);
	assert.ok(mark() < 0);
	failCommit(() => shot.advance(1 / 60));
	assert.throws(mark, /Fault in commit/);
	shot.app.reset();
	assert.equal(mark(), 0);
	shot.dispose();
}
for (const method of ["begin", "commit"] as const) {
	const pipeline = createPipeline(1, new Uint8Array(2));
	const proto = Object.getPrototypeOf(pipeline);
	pipeline.free();
	const original = proto[method];
	const app = makeQueue();
	const prior = app.step();
	app.enqueue({ tick: 2, target: "q", value: 42 });
	const stage = method === "begin" ? "routing" : "commit";
	const failure = Error(method);
	try {
		proto[method] = () => {
			throw failure;
		};
		assert.throws(
			() => app.step(),
			(e) => e instanceof Error && e.cause === failure,
		);
	} finally {
		proto[method] = original;
	}
	assert.deepEqual(app.metrics().faultContext, {
		tick: 2,
		provider: null,
		phase: null,
		stage,
	});
	assert.equal(app.readState(), prior);
	assert.equal(app.metrics().commands, 0);
	assert.throws(() => app.step(), new RegExp(stage + " at tick 2"));
	app.reset();
	assert.equal(app.metrics().faultContext, null);
	assert.equal(app.step().tick, 1);
	app.dispose();
}

{
	const edges: [number, number, number][] = [[1, 0, 5]];
	assert.throws(() => supports(1, Array(1), edges), RangeError);
	assert.throws(() => supports(1, [0], Array(1)), RangeError);
	const anchors = [0];
	const plugin = supports(1, anchors, edges);
	const app = createApplication(60, [plugin]);
	const hit = () => {
		app.enqueue({ target: "supports", tick: 1, value: [0, 3, 4, 0] });
		return app.step();
	};
	const broken = hit();
	assert.equal(broken.events.length, 1);
	assert.equal(broken.state.supports, false);
	anchors[0] = 1;
	edges[0][2] = 6;
	const config = plugin.config as { anchors: number[]; links: number[][] };
	assert.equal(Reflect.set(config.links[0], 2, 6), false);
	assert.equal(Reflect.set(config.anchors, 0, 1), false);
	app.reset();
	assert.equal(app.readState().state.supports, true);
	assert.deepEqual(hit(), broken);
	app.dispose();
}
