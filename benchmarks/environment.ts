import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
	erosionStep,
	fieldSpectrum,
	fieldStep,
	pressureWaveBudget,
	pressureWaveStep,
	rainArrivals,
	rippleProfile,
	runoffStep,
	soilStep,
	wavesStep,
} from "../dist/sdk/bindings.js";
import {
	climate,
	climateRange,
	fieldTiles,
	flood,
	guidedBedStep,
	hillside,
	hydrostaticBasin,
	phaseChange,
	rainfall,
	soilPatch,
	visible,
	waterBalance,
	weather,
} from "../dist/sdk/environment.js";
import { advanceGuidedBed } from "../packages/playground/guided-bed.ts";
import { guidedScene } from "./guided-scene.ts";

const period = { location: "crossing", heightM: 2, startS: 0, endS: 7200 };
const rate = {
	...period,
	source: "station",
	kind: "rateMmPerHour" as const,
	value: 5,
};
const rain = rainfall(period, [rate]);
assert.equal(rain.mm, 10);
assert.equal(
	rainfall(period, [
		{ ...rate, endS: 3600 },
		{ ...rate, startS: 3600 },
	]).mm,
	10,
);
assert.equal(rainfall(period, [{ ...rate, endS: 3600 }]).mm, null);
assert.throws(() => rainfall(period, [rate, { ...rate, kind: "totalMm" }]));
assert.equal(rainfall(period, [{ ...rate, value: 0 }]).mm, 0);
assert.equal(rainfall(period, [{ ...rate, value: 0, startS: 1 }]).mm, null);
assert.throws(
	() => rainfall(period, [{ ...rate, kind: "totalMm", startS: -1 }]),
	/partial/,
);
const budget = {
	areaM2: 100,
	initialM3: 0,
	rainMm: rain.mm,
	upstreamM3: 0,
	runoffM3: 0.25,
	infiltrationM3: 0,
	evaporationM3: 0,
	observedEndM3: 0.75,
};
for (const row of readFileSync("benchmarks/fixtures/storage-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [
		areaM2,
		initialM3,
		rainMm,
		upstreamM3,
		runoffM3,
		infiltrationM3,
		evaporationM3,
		valid,
		end,
		delta,
	] = row.split(" ").map(Number);
	const run = () =>
		waterBalance({
			areaM2,
			initialM3,
			rainMm,
			upstreamM3,
			runoffM3,
			infiltrationM3,
			evaporationM3,
		});
	if (!valid) assert.throws(run, RangeError);
	else {
		const result = run();
		assert.ok(Math.abs(result.finalM3! - end) < 1e-12);
		assert.ok(Math.abs(result.changeM3! - delta) < 1e-12);
	}
}
const balance = waterBalance(budget);
assert.equal(balance.finalM3, 0.75);
assert.equal(balance.residualM3, 0);
assert.equal(waterBalance({ ...budget, runoffM3: null }).finalM3, null);
assert.equal(waterBalance({ ...budget, observedEndM3: 0.5 }).residualM3, 0.25);
assert.throws(() => waterBalance({ ...budget, areaM2: -1 }));
const bed = { datum: "river", elevationM: 0 },
	bank = { ...bed, elevationM: 3 };
const river = { ...budget, observedEndM3: undefined, upstreamM3: 320 };
assert.equal(
	flood("id", "bank", "dusk", river, bed, bank, 0).assessment.verdict,
	"plausible",
);
assert.equal(
	flood("id", "bank", "dusk", river, { ...bed, datum: "other" }, bank, 0)
		.assessment.verdict,
	"insufficient_evidence",
);
const start = { waterKg: 2, snowKg: 1, iceKg: 2 };
const melt = phaseChange(start, 501000, 334000)!;
assert.deepEqual(melt, { waterKg: 3.5, snowKg: 0, iceKg: 1.5, remainingJ: 0 });
const freeze = phaseChange(melt, -4 * 334000, 334000)!;
assert.equal(freeze.iceKg, 5);
assert.equal(freeze.remainingJ, -167000);
assert.equal(phaseChange(start, null, 334000), null);
const fog = {
	...period,
	windMps: 0,
	windFromDeg: null,
	temperatureC: -2,
	humidityPct: 95,
	visibilityM: 80,
	source: "station",
};
const obs = weather(period, [fog]);
assert.equal(obs.windMps.value, 0);
assert.equal(visible(81, obs.visibilityM.value), false);
assert.equal(visible(81, weather(period, []).visibilityM.value), null);
assert.equal(
	weather(period, [fog, { ...fog, windMps: 2 }]).windMps.conflict,
	true,
);
const early = { ...fog, endS: 3600, windMps: 2, windFromDeg: 360 };
const late = {
	...early,
	startS: 3600,
	endS: 8000,
	windFromDeg: 0,
	visibilityM: null,
};
const joined = weather(period, [late, early]);
assert.equal(joined.windMps.value, 2);
assert.equal(joined.windFromDeg.value, 0);
assert.equal(joined.visibilityM.value, null);
assert.deepEqual(joined.visibilityM.gaps, [{ startS: 3600, endS: 7200 }]);
const varying = weather(period, [early, { ...late, windMps: 3 }]).windMps;
assert.equal(varying.value, null);
assert.equal(varying.conflict, false);
assert.deepEqual(varying.gaps, []);
const partial = weather(period, [fog, { ...early, startS: 1 }]).windMps;
assert.equal(partial.conflict, true);
assert.equal(partial.value, null);
assert.equal(weather(period, [fog, { ...early, heightM: 5 }]).windMps.value, 0);
const base = {
	region: "valley",
	elevationM: 12,
	season: "winter",
	period: "1991–2020",
	calendar: "gregorian",
	revision: 1,
	kind: "historical" as const,
	lowerC: 0,
	upperC: 15,
	source: "fixture",
};
const alternative = { ...base, source: "alternative", lowerC: -5 };
const { source: _, ...unscoped } = base;
assert.equal(climate(unscoped, [base, alternative], -2).anomaly, null);
assert.equal(climate(base, [base, alternative], -2).anomaly, true);
assert.equal(climate(alternative, [base, alternative], -2).anomaly, false);
assert.throws(() => climate({ ...base, source: " " }, [base], -2));
assert.equal(
	climate(unscoped, [base, alternative], -2).reason,
	"ambiguous_profile",
);
assert.equal(climate(base, [alternative], -2).reason, "missing_profile");
assert.equal(climate(base, [base], null).reason, "missing_observation");
assert.equal(climate(base, [base], 0).reason, "compared");
const readings = Object.freeze([20, null, 0, 10, 30]);
const range = climateRange(base, readings, 0.25, 0.75);
assert.deepEqual(range.missing, [1]);
assert.equal(range.coverage, 0.8);
assert.ok(range.profile);
assert.equal(range.profile.lowerC, 7.5);
assert.equal(range.profile.upperC, 22.5);
assert.equal(climate(base, [range.profile], 7.5).anomaly, false);
assert.equal(climate(base, [range.profile], 23).anomaly, true);
assert.equal(climateRange(base, [null], 0, 1).profile, null);
assert.equal(climateRange(base, [0], 0, 1).profile?.upperC, 0);
assert.throws(() => climateRange(base, [], 0, 1));
assert.throws(() => climateRange(base, [NaN], 0, 1));
assert.throws(() => climateRange(base, [1], 0.8, 0.2));
assert.throws(() => climateRange(base, new Array(2), 0, 1));
const authored = { ...base, kind: "authored" as const, lowerC: -5 };
assert.equal(climate(base, [base, authored], -2).anomaly, true);
assert.equal(climate(authored, [base, authored], -2).anomaly, false);
assert.equal(climate({ ...base, revision: 2 }, [base], -2).anomaly, null);
console.log(
	"Environmental fixture: 1 catchment, 2 hours, residual",
	balance.residualM3,
	"m³",
);

import {
	createApplication,
	type Frame,
	observe,
	restoreApplication,
	type Transition,
	verifyReplay,
} from "../dist/sdk/application.js";
import {
	aboveElevation,
	correlatedField,
	pressureWaves,
	spectralField,
	storage,
} from "../dist/sdk/environment.js";

const site = {
	id: "reach",
	datum: "river",
	bedM: 0,
	areaM2: 100,
	initialM3: 99,
};
const create = () => createApplication(2, [storage(site)]);
const low = aboveElevation("bank", "reach", "river", 1);
const high = aboveElevation("door", "reach", "river", 1.02);
function interval(upstreamM3: number, runoffM3 = 0) {
	return {
		source: "gauge",
		rainMm: 0,
		upstreamM3,
		runoffM3,
		infiltrationM3: 0,
		evaporationM3: 0,
	};
}
const gauge = { location: period.location, heightM: 2, startS: 10 };
const measured = () =>
	createApplication(2, [storage({ ...site, rainGauge: gauge })]);
const measuredApp = measured();
const crossings: Transition[] = [];
observe(measuredApp, aboveElevation("bank", "reach", "river", 0.9900015), (e) =>
	crossings.push(e),
);
const { rainMm: ignoredRain, ...fluxes } = interval(0);
const sample = { ...rate, startS: 10, endS: 11, value: 7.2 };
const forcing = { ...fluxes, rain: [sample] };
const rainTrace = [1, 2].map((tick) => {
	measuredApp.enqueue({ target: "reach", tick, value: forcing });
	return measuredApp.step();
});
assert.deepEqual(
	crossings.map((e) => [e.kind, e.tick]),
	[["enter", 2]],
);
assert.ok(
	Math.abs(
		(rainTrace[1].state.reach as { volumeM3: number }).volumeM3 - 99.0002,
	) < 1e-10,
);
verifyReplay(measured, measuredApp.recording(), rainTrace);
measuredApp.dispose();
for (const bad of [
	{ ...forcing, rainMm: 0 },
	{ ...forcing, rain: [{ ...sample, heightM: 3 }] },
	{ ...forcing, rain: [{ ...sample, kind: "totalMm" }] },
	{ ...forcing, rain: [sample, sample] },
	interval(0),
]) {
	const invalid = measured();
	invalid.enqueue({ target: "reach", tick: 1, value: bad });
	assert.throws(() => invalid.step(), /Fault in reach/);
	assert.equal(invalid.readState().tick, 0);
	invalid.dispose();
}
// A late gap, duplicate or partial total cannot publish a partially updated reach.
for (const rain of [
	[{ ...sample, startS: 10.75, value: 0 }],
	[sample, sample],
	[{ ...sample, kind: "totalMm" }],
]) {
	const late = measured();
	late.enqueue({ target: "reach", tick: 1, value: forcing });
	const committed = late.step();
	late.enqueue({ target: "reach", tick: 2, value: { ...forcing, rain } });
	assert.throws(() => late.step(), /Fault in reach/);
	assert.equal(late.readState(), committed);
	late.dispose();
}
const series = [
	interval(2),
	interval(2),
	interval(0),
	interval(0, 3),
	interval(1),
	interval(0, 1),
];
function simulate(rules: (typeof low)[]) {
	const app = create();
	const trace: Frame[] = [],
		events: Transition[] = [];
	app.onCommit((f) => trace.push(f));
	for (const rule of rules) observe(app, rule, (e) => events.push(e));
	for (const [i, value] of series.entries())
		app.enqueue({ tick: i + 1, target: "reach", value });
	for (let i = 0; i < 3; i++) app.advance(1);
	const record = app.recording();
	app.dispose();
	return { trace, events, record };
}
const none = simulate([]),
	one = simulate([low]),
	both = simulate([low, high]);
for (const run of [one, both, simulate([high, low])]) {
	assert.deepEqual(run.trace, none.trace);
	assert.deepEqual(run.record, none.record);
}
verifyReplay(create, both.record, none.trace);
assert.deepEqual(
	both.events.map((e) => [e.id, e.tick, e.kind]),
	[
		["bank", 1, "enter"],
		["door", 2, "enter"],
		["bank", 4, "exit"],
		["door", 4, "exit"],
		["bank", 5, "enter"],
		["bank", 6, "exit"],
	],
);
assert.deepEqual(
	simulate([aboveElevation("other", "reach", "sea", 1)]).events,
	[],
);
assert.deepEqual(
	simulate([aboveElevation("gap", "reach", "river", 1, 0.015)]).events,
	[],
);
for (const row of readFileSync("benchmarks/fixtures/observation-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [a, b, level, tolerance, before, after, edge] = row
		.split(" ")
		.map(Number);
	const rule = aboveElevation("bank", "reach", "river", level, tolerance);
	const frame = (surfaceM: number, tick: number) => ({
		tick,
		state: { reach: { datum: "river", surfaceM } },
		events: [],
	});
	const previous = frame(a, 0);
	const current = frame(b, 1);
	assert.equal(rule.test(previous), before < 0 ? null : before === 1);
	assert.equal(rule.test(current), after < 0 ? null : after === 1);
	const events: string[] = [];
	observe(
		{
			onCommit(listener) {
				listener(current, previous);
				return () => {};
			},
		},
		rule,
		(event) => events.push(event.kind),
	);
	assert.deepEqual(events, edge ? [edge === 1 ? "enter" : "exit"] : []);
}
const attributed = create();
let idReads = 0;
attributed.enqueue({
	target: "reach",
	tick: 2,
	value: interval(0),
	cause: {
		...both.events[0],
		get id() {
			return ++idReads === 1 ? "bank" : "";
		},
	},
});
assert.equal(attributed.recording().commands[0].cause?.id, "bank");
assert.equal(idReads, 1);
attributed.dispose();
const controlled = create();
observe(controlled, low, (cause) => {
	if (cause.kind === "enter")
		controlled.enqueue({
			tick: cause.tick + 1,
			target: "reach",
			value: interval(0, 2),
			cause,
		});
});
const initial = controlled.readState().state;
controlled.enqueue({ tick: 1, target: "reach", value: interval(2) });
const physical = [controlled.step(), controlled.step()];
const record = controlled.recording();
assert.deepEqual(record.commands[1].cause, both.events[0]);
assert.ok(Object.isFrozen(record.commands[1].cause));
assert.deepEqual(physical[1].state.reach, initial.reach);
verifyReplay(create, JSON.parse(JSON.stringify(record)), physical);
for (const cause of [
	{ ...both.events[0], tick: 2 },
	{ ...both.events[0], revision: 0 },
]) {
	assert.throws(
		() =>
			verifyReplay(
				create,
				{
					...record,
					commands: [record.commands[0], { ...record.commands[1], cause }],
				},
				physical,
			),
		/Invalid intervention cause/,
	);
}
controlled.dispose();

const monitored = create();
const notices: Transition[] = [];
const stop = observe(monitored, low, (e) => notices.push(e));
const detach = observe(monitored, low, () => {
	throw Error("observer");
});
const addWater = () =>
	monitored.enqueue({ tick: 1, target: "reach", value: interval(2) });
addWater();
assert.throws(() => monitored.step(), AggregateError);
assert.deepEqual(monitored.readState(), none.trace[0]);
detach();
monitored.reset();
addWater();
monitored.step();
assert.equal(notices.length, 2);
stop();
monitored.reset();
addWater();
monitored.step();
assert.equal(notices.length, 2);
monitored.dispose();
for (const invalid of [
	[],
	[interval(1), interval(2)],
	[{ ...interval(1), rainMm: null }],
	[{ ...interval(1), flood: true }],
	[interval(0, 100)],
]) {
	const app = create();
	for (const value of invalid) app.enqueue({ tick: 1, target: "reach", value });
	assert.throws(() => app.step(), /Fault in reach/);
	assert.equal(app.readState().tick, 0);
	app.dispose();
}
console.log("Observer independence passed across six intervals");

// NOAA GHCN-Daily USW00014739, January 2024 TMAX. See benchmarks/README.md.
const station = {
	...base,
	region: "Boston",
	elevationM: 3.4,
	period: "2024-01",
	source: "GHCN-Daily/USW00014739/TMAX",
};
const january = climateRange(
	station,
	[
		33, 50, 61, 72, 11, 28, 28, 22, 67, 133, 72, 83, 156, 50, 0, 17, -27, -16,
		-16, -60, -21, 33, 44, 39, 111, 50, 39, 28, 22, 6, 17,
	].map((v) => v / 10),
	0.25,
	0.75,
);
assert.equal(january.observed, 31);
assert.equal(january.coverage, 1);
assert.ok(january.profile);
assert.ok(Math.abs(january.profile.lowerC - 1.4) < 1e-12);
assert.ok(Math.abs(january.profile.upperC - 5.55) < 1e-12);
assert.equal(climate(station, [january.profile], 3.3).anomaly, false);
assert.equal(
	climate({ ...station, period: "2024-02" }, [january.profile], 3.3).anomaly,
	null,
);

const winters: Record<string, number[]> = JSON.parse(
	readFileSync("benchmarks/fixtures/boston-winter-tmax.json", "utf8"),
);
const daily: number[] = [];
assert.equal(Object.keys(winters).length, 90);
for (let year = 1991; year <= 2020; year++) {
	for (const [y, m] of [
		[year - 1, 12],
		[year, 1],
		[year, 2],
	]) {
		const days = winters[String(y * 100 + m)];
		assert.equal(days.length, new Date(Date.UTC(y, m, 0)).getUTCDate());
		for (const value of days) {
			assert.ok(Number.isInteger(value) && value !== -9999);
			daily.push(value / 10);
		}
	}
}
const scope = { ...station, period: "DJF 1991–2020" };
const winterRange = climateRange(scope, daily, 0.25, 0.75);
assert.equal(winterRange.observed, 2708);
assert.equal(winterRange.coverage, 1);
assert.ok(winterRange.profile);
assert.equal(winterRange.profile.lowerC, 0.6);
assert.equal(winterRange.profile.upperC, 7.8);
assert.equal(climate(scope, [winterRange.profile], 3.9).anomaly, false);
const masked = daily.slice() as (number | null)[];
masked[0] = null;
assert.equal(climateRange(scope, masked, 0.25, 0.75).coverage, 2707 / 2708);
const alternate = { ...scope, kind: "authored" as const };
const profiles = [winterRange.profile, { ...alternate, lowerC: 4, upperC: 10 }];
assert.equal(climate(alternate, profiles, 3.9).anomaly, true);
assert.equal(
	climate({ ...alternate, revision: 2 }, profiles, 3.9).anomaly,
	null,
);
assert.equal(climate(scope, profiles, 3.9).anomaly, false);

for (const line of readFileSync(
	"benchmarks/fixtures/hydrostatic-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")) {
	const [size, ...row] = line.split(" ").map(Number);
	const [widthM, depthM, rimM, waterM3, densityKgM3, gravityMps2, ...data] =
		row.slice(0, size);
	const spheres = Array.from({ length: data.length / 4 }, (_, i) => ({
		centerM: [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]] as const,
		radiusM: data[i * 4 + 3],
	}));
	const solve = () =>
		hydrostaticBasin({
			widthM,
			depthM,
			rimM,
			waterM3,
			densityKgM3,
			gravityMps2,
			spheres,
		});
	if (row.length === size) {
		assert.throws(solve, RangeError);
		continue;
	}
	const b = solve();
	const actual = [
		b.levelM,
		b.displacedM3,
		b.retainedM3,
		b.spilledM3,
		b.retainedKg,
		b.reactionYN,
		...b.spheres.flatMap((s) => [s.displacedM3, s.buoyancyN]),
	];
	assert.equal(actual.length, row.length - size);
	for (const [i, x] of actual.entries())
		assert.ok(
			Math.abs(x - row[size + i]) <
				(i === 4 ? 1e-8 : i >= 5 && i % 2 ? 1e-7 : 1e-10),
		);
	assert.ok(
		Math.abs(b.levelM * widthM * depthM - b.displacedM3 - b.retainedM3) < 1e-10,
	);
	assert.ok(
		Math.abs(
			b.reactionYN + b.spheres.reduce((sum, s) => sum + s.buoyancyN, 0),
		) < 1e-7,
	);
}

for (const line of readFileSync("benchmarks/fixtures/guided-bed-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const [n, ...values] = line.split(" ").map(Number);
	const input = new Float64Array(values.slice(0, n));
	const expected = values.slice(n);
	if (!expected.length) {
		assert.throws(() => guidedBedStep(input));
	} else {
		const actual = guidedBedStep(input);
		assert.equal(actual.length, expected.length);
		for (const [i, x] of actual.entries())
			assert.ok(Math.abs(x - expected[i]) < 1e-9);
	}
	assert.deepEqual([...input], values.slice(0, n));
}

const { packed, columns, bedState } = guidedScene();
assert.throws(
	() => advanceGuidedBed(bedState, columns.slice(0, 8)),
	RangeError,
);
assert.deepEqual([...bedState], packed);
let supported = false;
for (let tick = 0; tick < 240; tick++) {
	const frame = advanceGuidedBed(bedState, columns);
	supported ||= frame[3] < 0;
	let volume = 0;
	let offset = 4;
	for (const [index, cell] of columns.entries()) {
		volume += frame[offset];
		assert.equal(bedState[offset + 2], frame[offset]);
		assert.equal(bedState[offset + 3], frame[offset + 1]);
		assert.equal(cell.surface.position.y, frame[offset + 2]);
		assert.ok(
			Math.abs(
				cell.surface.position.y - columns[8 - index].surface.position.y,
			) < 1e-9,
		);
		offset += 3;
		for (const sphere of cell.spheres) {
			assert.equal(bedState[offset + 7], frame[offset + 5]);
			assert.deepEqual(sphere.position.toArray(), [
				0.5,
				frame[offset + 1],
				0.5,
			]);
			offset += 6;
		}
	}
	assert.ok(Math.abs(volume - 18) < 1e-9);
}
assert.ok(supported);
assert.ok(Math.abs(columns[2].spheres[0].position.y - 0.2) < 1e-9);

for (const row of readFileSync("benchmarks/fixtures/soil-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const v = row.split(" ").map(Number);
	const solve = () => soilStep(new Float64Array(v.slice(0, 10)));
	if (v.length === 10) assert.throws(solve);
	else {
		const out = solve();
		assert.equal(out.length, 6);
		for (let i = 0; i < 6; i++) assert.ok(Math.abs(out[i] - v[10 + i]) < 1e-12);
	}
}

const patch = createApplication(60, [
	soilPatch({
		id: "soil",
		areaM2: 40,
		depthM: 0.002,
		porosity: 0.4,
		initialPoreM3: 0,
		intakeMps: 0.00001,
		drainMps: 2e-7,
		evaporationMps: 1e-7,
	}),
]);
for (let tick = 1; tick <= 7200; tick++) {
	patch.enqueue({ tick, target: "soil", value: tick <= 3600 ? 1 / 3600 : 0 });
	const cell = patch.step().state.soil as Record<string, number>;
	const total = cell.poreM3 + cell.filmM3 + cell.rechargeM3 + cell.evaporatedM3;
	assert.ok(Math.abs(total - 0.04 * Math.min(tick / 3600, 1)) < 1e-9);
	if (tick === 3601) assert.ok(cell.poreM3 > 0 && cell.filmM3 > 0);
}
patch.dispose();

for (const row of readFileSync("benchmarks/fixtures/runoff-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const v = row.split(" ").map(Number);
	const run = () => runoffStep(new Float64Array(v.slice(0, 17)));
	if (v.length === 17) assert.throws(run);
	else {
		const out = run();
		for (const [i, j] of [0, 5, 8].entries())
			assert.ok(Math.abs(out[j] - v[17 + i]) < 1e-12);
	}
}
for (const dx of [0.2, 0.1, 0.05]) {
	const columns = 4 / dx;
	const dt = dx / 2;
	const data = new Float64Array(11 + 3 * columns * (10 / dx));
	data.set([
		columns,
		dx,
		dt,
		0.035,
		-0.25,
		dt / 60000,
		0.002,
		0.4,
		0.00001,
		0.0000002,
		0.0000001,
	]);
	for (let i = 0; i < columns * (10 / dx); i++)
		data[11 + 3 * i] =
			dx *
			0.01 *
			(10 / dx -
				1 -
				Math.floor(i / columns) +
				Math.abs((i % columns) - (columns - 1) / 2));
	let exported = 0,
		loss = 0,
		arrival = 0,
		flow = 0;
	for (let tick = 1; tick <= 60 / dt; tick++) {
		const out = runoffStep(data);
		data.set(out.subarray(4), 11);
		if (!arrival && out[0] > 0) arrival = tick * dt;
		flow = out[0] / dt;
		exported += out[0];
		loss += out[1] + out[2];
	}
	let residual = 0.04 - exported - loss;
	for (let i = 11; i < data.length; i += 3)
		residual -= data[i + 1] + data[i + 2];
	assert.ok(Math.abs(residual) < 1e-9 && flow > 0 && arrival > 0);
	console.log(JSON.stringify({ dx, dt, arrival, flow, exported, residual }));
}

const plotConfig = {
	id: "lake",
	columns: 1,
	pitchM: 1,
	bedM: [1, 0],
	roughness: 1,
	depthM: 1,
	porosity: 0,
	intakeMps: 0,
	drainMps: 0,
	evaporationMps: 0,
	lakeAreaM2: 2,
	lakeBedM: -1,
	initialLakeM3: 2,
};
const slope = createApplication(60, [hillside(plotConfig)]);
slope.enqueue({ tick: 1, target: "lake", value: 1 });
const receipt = slope.step().state.lake as {
	outletM3: number;
	volumeM3: number;
	filmM3: number;
};
assert.ok(receipt.outletM3 > 0);
assert.ok(Math.abs(receipt.volumeM3 - 2.002 - receipt.outletM3) < 1e-12);
assert.ok(Math.abs(receipt.volumeM3 + receipt.filmM3 - 2.004) < 1e-12);
slope.dispose();
const receiverConfig = {
	seed: 613,
	receiver: 7,
	budget: 2,
	xM: 0,
	zM: 0,
	widthM: 2,
	lengthM: 1,
};
assert.throws(() =>
	hillside({ ...plotConfig, arrivals: { ...receiverConfig, widthM: 1 } }),
);
const sampledLake = () =>
	createApplication(60, [
		hillside({ ...plotConfig, arrivals: receiverConfig }),
	]);
const sampled = sampledLake();
sampled.enqueue({ tick: 1, target: "lake", value: 1 });
const { arrivals: arrivalRows, ...lakeState } = sampled.step().state.lake as {
	arrivals: number[];
	surfaceM: number;
};
assert.deepEqual(lakeState, receipt);
assert.equal(arrivalRows.length, 18);
assert.deepEqual(arrivalRows.slice(0, 6), [0, 2, 7, 1, 0, 1 / 240]);
assert.equal(arrivalRows[7], lakeState.surfaceM);
assert.equal(arrivalRows[9] + arrivalRows[17], 0.002);
assert.throws(() =>
	hillside({
		...plotConfig,
		arrivals: {
			...receiverConfig,
			stillAir: { diameterMm: 0.5, liquidKgM3: 1000 },
		},
	}),
);
for (const budget of [0, 2, 64]) {
	const probe = createApplication(60, [
		hillside({
			...plotConfig,
			arrivals: {
				...receiverConfig,
				budget,
				stillAir: { diameterMm: 2, liquidKgM3: 1000 },
			},
		}),
	]);
	try {
		for (const tick of [1, 2]) {
			probe.enqueue({ tick, target: "lake", value: 2 - tick });
			const state = probe.step().state.lake as {
				incomingRain: Record<string, number>;
				volumeM3: number;
			};
			const { speedMps, equivalentDrops, downwardKgMps, energyJ } =
				state.incomingRain;
			const kg = tick === 1 ? 2 : 0;
			assert(Math.abs(speedMps - 6.49) < 0.13);
			assert(Math.abs(equivalentDrops - (kg * 750000) / Math.PI) < 1e-8);
			assert.equal(downwardKgMps, kg * speedMps);
			assert.equal(energyJ, (kg * speedMps * speedMps) / 2);
			if (tick === 1) assert.equal(state.volumeM3, receipt.volumeM3);
		}
	} finally {
		probe.dispose();
	}
}
const bins = [
	{ diameterMm: 1, relativeCount: 1 },
	{ diameterMm: 2, relativeCount: 1 },
];
for (const budget of [0, 2, 64]) {
	const probe = createApplication(60, [
		hillside({
			...plotConfig,
			arrivals: {
				...receiverConfig,
				budget,
				stillAir: { bins, liquidKgM3: 1000 },
			},
		}),
	]);
	try {
		probe.enqueue({ tick: 1, target: "lake", value: 1 });
		const { incomingRain, arrivals, ...rest } = probe.step().state.lake as {
			incomingRain: Record<string, number>;
			arrivals: number[];
		};
		assert.deepEqual(rest, receipt);
		assert.equal(arrivals[1], budget);
		const [a, b] = [1, 2].map((d) => 9.65 - 10.3 * Math.exp(-0.6 * d));
		assert(Math.abs(incomingRain.speedMps - (a + 8 * b) / 9) < 1e-12);
		assert(Math.abs(incomingRain.energyJ - (a * a + 8 * b * b) / 9) < 1e-12);
		assert.equal(incomingRain.downwardKgMps, 2 * incomingRain.speedMps);
		probe.enqueue({ tick: 2, target: "lake", value: 0 });
		const dry = probe.step().state.lake as {
			incomingRain: Record<string, number>;
		};
		assert.equal(dry.incomingRain.energyJ, 0);
	} finally {
		probe.dispose();
	}
}
const lakeCheckpoint = sampled.readState();
const restoredLake = restoreApplication(
	sampledLake,
	sampled.recording(),
	lakeCheckpoint,
);
sampled.enqueue({ tick: 2, target: "lake", value: -1 });
assert.throws(() => sampled.step());
assert.deepEqual(sampled.readState(), lakeCheckpoint);
restoredLake.enqueue({ tick: 2, target: "lake", value: 0 });
assert.deepEqual(
	(restoredLake.step().state.lake as { arrivals: number[] }).arrivals,
	[0, 0],
);
restoredLake.dispose();
sampled.dispose();

for (const row of readFileSync("benchmarks/fixtures/erosion-v1.txt", "utf8")
	.trim()
	.split("\n")) {
	const v = row.split(" ").map(Number);
	const input = new Float64Array(v.slice(0, 20));
	const output = erosionStep(input);
	for (let i = 0; i < 5; i++)
		assert.ok(Math.abs(output[7 + i] - v[20 + i]) < 1e-12);
	input[2] = 0;
	assert.throws(() => erosionStep(input));
}

const mode = readFileSync("benchmarks/fixtures/waves-v1.txt", "utf8")
	.trim()
	.split(" ")
	.map(Number);
const grid = wavesStep(new Float64Array(mode.slice(0, 11)));
for (let i = 5; i < 11; i++) assert.ok(Math.abs(grid[i] - mode[i + 6]) < 1e-12);
assert.throws(() => wavesStep(new Float64Array(mode.slice(0, 10))));

// Phillips' minimum phase speed scale, independent of the lake's wind response.
const criticalK = Math.sqrt((9.81 * 1000) / 0.072);
const wavelength = (2 * Math.PI) / criticalK;
const speed = ((4 * 9.81 * 0.072) / 1000) ** 0.25;
assert.ok(Math.abs(wavelength - 0.017) < 0.0001);
const cycles = Math.round(6 / wavelength);
const ripple = new Float64Array([0, 2, 0, 1, 6, 128, cycles, 0, 0, 0, 0.0001]);
assert.throws(() => wavesStep(ripple));
ripple[4] = 16 * wavelength;
ripple[6] = 16;
const ripplePeriod = wavelength / speed;
for (let i = 1; i <= 40; i++) {
	ripple[0] = (i * ripplePeriod) / 4;
	const sample = wavesStep(ripple);
	const phase = (-Math.PI * i) / 2;
	assert.ok(Math.abs(sample[4] - ripple[10] * Math.exp(-ripple[0])) < 1e-14);
	assert.ok(Math.abs(sample[5] - sample[4] * Math.cos(phase)) < 1e-10);
	assert.ok(
		Math.abs(sample[6] + criticalK * sample[4] * Math.sin(phase)) < 1e-9,
	);
}
console.log({ wavelength, speed, ripplePeriod, cycles });

const pressureCase = readFileSync("benchmarks/fixtures/pressure-v1.txt", "utf8")
	.trim()
	.split(" ")
	.map(Number);
const responseModes = pressureWaveStep(
	new Float64Array(pressureCase.slice(0, 10)),
);
assert.equal(responseModes.length, 4);
for (let i = 0; i < 4; i++)
	assert.ok(Math.abs(responseModes[i] - pressureCase[10 + i]) < 1e-13);
assert.throws(() =>
	pressureWaveStep(new Float64Array(pressureCase.slice(0, 9))),
);

// Maintain a sinusoidal elevation at resonance by replacing viscous losses.
// Compare with the continuous solution while holding midpoint pressure.
const omegaRipple = (2 * Math.PI) / ripplePeriod;
const amplitudeM = 0.0001;
const viscosity = 1e-6;
let previousError = Infinity;
for (const rate of [60, 120, 240, 480]) {
	const a = new Float64Array([
		1 / rate,
		viscosity,
		criticalK,
		0,
		amplitudeM,
		0,
	]);
	let peakError = 0;
	for (let i = 0; i < rate; i++) {
		a[3] =
			4000 *
			viscosity *
			criticalK *
			amplitudeM *
			omegaRipple *
			Math.sin((omegaRipple * (i + 0.5)) / rate);
		a.set(pressureWaveStep(a), 4);
		const theta = (omegaRipple * (i + 1)) / rate;
		peakError = Math.max(
			peakError,
			Math.hypot(
				a[4] / amplitudeM - Math.cos(theta),
				a[5] / (omegaRipple * amplitudeM) + Math.sin(theta),
			),
		);
	}
	console.log({ rate, peakError });
	assert.ok(peakError < previousError / 3);
	previousError = peakError;
}
assert.ok(previousError < 0.001);

const receiptCase = readFileSync("benchmarks/fixtures/arrivals-v1.txt", "utf8")
	.trim()
	.split(/\s+/)
	.map(Number);
const receiptInput = new Float64Array(receiptCase.slice(0, 11));
const arrivals = rainArrivals(receiptInput);
assert.equal(arrivals.length, 18);
for (const [i, x] of arrivals.entries())
	assert(Math.abs(x - receiptCase[11 + i]) < 1e-14);
assert.throws(() => rainArrivals(receiptInput.subarray(0, 10)));
receiptInput[9] = -1;
assert.throws(() => rainArrivals(receiptInput));
const dropCase = readFileSync("benchmarks/fixtures/ripple-v1.txt", "utf8")
	.trim()
	.split(" ")
	.map(Number);
const singleBand = rippleProfile(new Float64Array(dropCase.slice(0, 9)));
assert.equal(singleBand.length, 4);
for (let i = 0; i < 4; i++)
	assert.ok(Math.abs(singleBand[i] - dropCase[9 + i]) < 1e-13);
assert.throws(() => rippleProfile(new Float64Array(dropCase.slice(0, 8))));
function ring(age: number, dk: number, angles: number) {
	return rippleProfile(
		new Float64Array([
			age,
			1e-6,
			0.00001,
			0.004,
			0.001,
			201,
			dk,
			1200 / dk,
			angles,
		]),
	);
}
for (const age of [0.72, 0.84]) {
	const a = ring(age, 4, 96),
		b = ring(age, 2, 128);
	let peak = 0,
		deviation = 0,
		radius = 0;
	for (let i = 60; i <= 200; i++) {
		const slope = Math.abs(b[2 * i + 1]);
		if (slope > peak) {
			peak = slope;
			radius = i;
		}
		deviation = Math.max(deviation, Math.abs(a[2 * i + 1] - b[2 * i + 1]));
	}
	console.log({ age, peak, radius, deviation });
	assert.ok(peak > 0 && deviation / peak < 0.01);
}

// Craeye et al. Fig. 3(a,c), visual estimates only. Compare the negative
// trough, not the largest absolute slope or the fitted prediction in (b).
for (const [age, observedMm] of [
	[0.72, 102],
	[0.84, 127],
]) {
	const troughs = [-0.04, 0, 0.04].map((offset) => {
		const profile = ring(age + offset, 4, 96);
		let mm = 60;
		for (let i = 61; i <= 200; i++)
			if (profile[2 * i + 1] < profile[2 * mm + 1]) mm = i;
		return [mm, profile[2 * mm + 1]];
	});
	console.log(JSON.stringify({ age, observedMm, troughs }));
}

const fieldCase = readFileSync("benchmarks/fixtures/field-v1.txt", "utf8")
	.trim()
	.split(" ")
	.map(Number);
const fieldInput = new Float64Array(fieldCase.slice(0, 16));
const fieldResult = fieldStep(fieldInput);
const bands = new Float64Array([
	...[613, 1, 0, 0.25, 2, 2],
	...[7, 1, Math.PI / 2, 0, 3, 1, 0],
	...[8, 1, 0, 1, 2, 0, 0],
	...fieldInput.slice(12),
]);
const combined = fieldSpectrum(bands);
assert.deepEqual(combined.slice(0, 2), fieldResult.slice(0, 2));
for (const i of [0, 1])
	assert.equal(combined[4 + i], fieldResult[2 + i] + 2 * combined[2]);
bands[13] = 7;
assert.throws(() => fieldSpectrum(bands));
assert.equal(fieldResult.length, 4);
for (let i = 0; i < 4; i++)
	assert.ok(Math.abs(fieldResult[i] - fieldCase[16 + i]) < 1e-12);
assert.throws(() => fieldStep(fieldInput.slice(0, 15)));
const checkpoint = JSON.stringify(Array.from(fieldInput));
fieldInput.set([1, 0, 0, 0], 12);
assert.deepEqual(
	fieldStep(fieldInput),
	new Float64Array([
		fieldResult[0],
		fieldResult[1],
		fieldResult[3],
		fieldResult[2],
	]),
);
assert.deepEqual(
	fieldStep(new Float64Array(JSON.parse(checkpoint))),
	fieldResult,
);
fieldInput[9] = 0;
assert.deepEqual(Array.from(fieldStep(fieldInput).slice(2)), [2, 2]);

const gustConfig = {
	id: "gust",
	unit: "Pa",
	seed: 613,
	stream: 7,
	tauS: 1,
	kxRadM: 1,
	kzRadM: -2,
	mean: 0,
	sd: 1,
};
const gustApp = () => createApplication(60, [correlatedField(gustConfig)]);
const gustReference = gustApp();
const gustTrace: Frame[] = [];
for (let tick = 1; tick <= 60; tick++) {
	gustReference.enqueue({ tick, target: "gust", value: [0, 0, 1, 2] });
	gustTrace.push(gustReference.step());
}
verifyReplay(
	gustApp,
	JSON.parse(JSON.stringify(gustReference.recording())),
	gustTrace,
);
gustReference.reset();
assert.deepEqual(gustReference.step().state.gust, {
	...(gustTrace[0].state.gust as object),
	values: [],
});
gustReference.dispose();
for (const fps of [30, 60, 120]) {
	const app = gustApp();
	const frames: Frame[] = [];
	app.onCommit((frame) => frames.push(frame));
	for (let tick = 1; tick <= 60; tick++)
		app.enqueue({ tick, target: "gust", value: [0, 0, 1, 2] });
	for (let i = 0; i < fps; i++) app.advance(1 / fps);
	assert.deepEqual(frames, gustTrace);
	app.dispose();
}
const checkpointAt = (frame: Frame) =>
	JSON.parse(JSON.stringify(frame.state.gust)).checkpoint;
const restoredField = createApplication(60, [
	correlatedField({ ...gustConfig, checkpoint: checkpointAt(gustTrace[19]) }),
]);
for (let i = 0; i < 19; i++) restoredField.step();
restoredField.enqueue({ tick: 20, target: "gust", value: [0, 0, 1, 2] });
assert.deepEqual(restoredField.step().state.gust, gustTrace[39].state.gust);
restoredField.dispose();
const failedField = createApplication(60, [
	correlatedField(gustConfig),
	{
		id: "fault",
		phase: "observation",
		revision: "1",
		config: null,
		create: () => ({
			initial: null,
			update({ tick }) {
				if (tick === 3) throw Error("late failure");
				return null;
			},
		}),
	},
]);
failedField.step();
const savedField = failedField.step();
assert.throws(() => failedField.step(), /Fault in fault/);
assert.deepEqual(failedField.readState(), savedField);
const retried = createApplication(60, [
	correlatedField({ ...gustConfig, checkpoint: checkpointAt(savedField) }),
]);
retried.enqueue({ tick: 1, target: "gust", value: [0, 0, 1, 2] });
assert.deepEqual(retried.step().state.gust, gustTrace[2].state.gust);
retried.dispose();
failedField.dispose();
for (const patch of [
	{ seed: 614 },
	{ stream: 8 },
	{ unit: "K" },
	{ tauS: 2 },
	{ id: "other" },
	{},
]) {
	const hz = Object.keys(patch).length ? 60 : 120;
	assert.throws(
		() =>
			createApplication(hz, [
				correlatedField({
					...gustConfig,
					...patch,
					checkpoint: checkpointAt(savedField),
				}),
			]),
		/checkpoint identity/,
	);
}

const createCoupled = () =>
	createApplication(60, [correlatedField(gustConfig), storage(site)]);
const uninterrupted = createCoupled();
for (const tick of [1, 3, 2]) {
	uninterrupted.enqueue({ tick, target: "reach", value: interval(tick) });
	uninterrupted.enqueue({ tick, target: "gust", value: [tick, 0] });
}
const committedFrame = uninterrupted.step();
const savedLog = JSON.parse(JSON.stringify(uninterrupted.recording()));
assert.throws(
	() =>
		restoreApplication(createCoupled, savedLog, { ...committedFrame, tick: 2 }),
	/diverged/,
);
const resumed = restoreApplication(
	createCoupled,
	savedLog,
	JSON.parse(JSON.stringify(committedFrame)),
);
assert.deepEqual(resumed.recording(), uninterrupted.recording());
for (let tick = 2; tick <= 3; tick++) {
	const frame = resumed.step();
	assert.deepEqual(frame, uninterrupted.step());
	const view = fieldTiles(checkpointAt(frame), 1, 1, 1);
	const expected = (frame.state.gust as { values: number[] }).values;
	assert.deepEqual(Array.from(view.read(tick, 0)), expected);
	view.read(-tick, 1);
	assert(!view.has(tick, 0));
	assert.deepEqual(Array.from(view.read(tick, 0)), expected);
	assert.equal(resumed.readState(), frame);
	assert.deepEqual(resumed.recording(), uninterrupted.recording());
}
resumed.dispose();
uninterrupted.dispose();

const tileApp = gustApp();
tileApp.enqueue({
	tick: 1,
	target: "gust",
	value: [-2, 0, -1, 0, -2, 1, -1, 1],
});
const tileFrame = tileApp.step();
for (const [index, value] of [
	[0, "field-v2"],
	[1, 3601],
	[2, ""],
	[3, " "],
	[4, -1],
	[5, 2 ** 32],
	[6, 0],
] as const) {
	const bad = checkpointAt(tileFrame);
	const identity = JSON.parse(bad.identity);
	identity[index] = value;
	bad.identity = JSON.stringify(identity);
	assert.throws(() => fieldTiles(bad, 1, 2, 2), RangeError);
}
const cache = fieldTiles(checkpointAt(tileFrame), 1, 2, 2);
const left = cache.read(-1, 0);
assert.deepEqual(
	Array.from(left),
	(tileFrame.state.gust as { values: number[] }).values,
);
cache.read(0, 0);
cache.read(-1, 0).fill(0);
cache.read(1, 0);
assert.equal(cache.has(0, 0), false);
assert.equal(cache.has(-1, 0), true);
assert.deepEqual(cache.read(-1, 0), left);
cache.read(0, 1);
cache.read(0, 2);
assert.equal(cache.has(-1, 0), false);
assert.equal(cache.resident, 2);
assert.deepEqual(cache.read(-1, 0), left);
assert.equal(tileApp.readState(), tileFrame);
assert.throws(() => cache.read(0.5, 0));
tileApp.dispose();

const spectralApp = (sd = 0.8) =>
	createApplication(60, [
		spectralField({
			id: "pressure",
			unit: "Pa",
			seed: 613,
			mean: 2,
			bands: [
				{ stream: 1, tauS: 1, kxRadM: 1, kzRadM: 0, sd: 0.6 },
				{ stream: 2, tauS: 0.5, kxRadM: 0, kzRadM: 1, sd },
			],
		}),
	]);
const whole = spectralApp();
const split = spectralApp();
try {
	for (const tick of [1, 2, 3]) {
		whole.enqueue({ tick, target: "pressure", value: [0, 0, 1, 2] });
		for (const value of [
			[0, 0],
			[1, 2],
		])
			split.enqueue({ tick, target: "pressure", value });
	}
	const frame = whole.step();
	assert.deepEqual(split.step(), frame);
	const log = JSON.parse(JSON.stringify(whole.recording()));
	assert.throws(() => restoreApplication(() => spectralApp(0.9), log, frame));
	const live = restoreApplication(spectralApp, log, frame);
	try {
		for (let i = 0; i < 2; i++) {
			const expected = whole.step();
			assert.deepEqual(split.step(), expected);
			assert.deepEqual(live.step(), expected);
		}
		const before = live.readState();
		live.enqueue({ tick: 4, target: "pressure", value: [1] });
		assert.throws(() => live.step());
		assert.deepEqual(live.readState(), before);
	} finally {
		live.dispose();
	}
} finally {
	whole.dispose();
	split.dispose();
}

// Orthogonal cosine modes averaged over a full common period, in J/m².
// Integrate velocity and squared velocity independently of endpoint storage.
for (const nu of [0, 1e-6]) {
	const dt = 0.0001;
	const modes = new Float64Array([
		dt,
		nu,
		100,
		0,
		0.0001,
		0.003,
		200,
		0,
		-0.00005,
		-0.006,
	]);
	const half = modes.slice();
	half[0] /= 2;
	const energy = (i: number) => {
		const k = modes[i];
		const w2 = 9.81 * k + 0.000072 * k ** 3;
		return (250 / k) * (modes[i + 3] ** 2 + w2 * modes[i + 2] ** 2);
	};
	const initial = [energy(2), energy(6)];
	const work = [0, 0];
	const loss = [0, 0];
	let supplied = false;
	let returned = false;
	for (let step = 0; step < 1200; step++) {
		modes[3] = step < 400 ? 1 : step < 800 ? -1 : 0;
		modes[7] = -0.5 * modes[3];
		half.set(modes.subarray(2), 2);
		const mid = pressureWaveStep(half);
		const end = pressureWaveStep(modes);
		const budget = pressureWaveBudget(modes);
		for (const j of [0, 1]) {
			const i = 2 + 4 * j;
			const a = modes[i + 3];
			const b = mid[2 * j + 1];
			const c = end[2 * j + 1];
			const input = (-modes[i + 1] * dt * (a + 4 * b + c)) / 12;
			supplied ||= input > 0;
			returned ||= input < 0;
			const offset = 6 * j;
			assert.equal(budget[offset], end[2 * j]);
			assert.equal(budget[offset + 1], c);
			assert(Math.abs(budget[offset + 2] - energy(i)) < 1e-12);
			assert(Math.abs(budget[offset + 4] - input) < 1e-12);
			work[j] += input;
			const dissipated =
				(1000 * nu * modes[i] * dt * (a * a + 4 * b * b + c * c)) / 3;
			assert(Math.abs(budget[offset + 5] - dissipated) < 1e-12);
			loss[j] += dissipated;
			modes.set(end.subarray(2 * j, 2 * j + 2), i + 2);
			assert(Math.abs(budget[offset + 3] - energy(i)) < 1e-12);
			const residual = initial[j] + work[j] - loss[j] - energy(i);
			assert(Math.abs(residual) < 1e-12);
		}
	}
	assert(supplied && returned);
	assert(loss.every((value) => (nu ? value > 0 : value === 0)));
	console.log({
		areaM2: Math.PI / 50,
		nu,
		initial,
		work,
		loss,
		final: [energy(2), energy(6)],
	});
}

const pressureApp = () =>
	createApplication(60, [
		pressureWaves({
			id: "waves",
			viscosityM2s: 1e-6,
			wavenumbersRadM: [100, 200],
		}),
	]);
const driven = pressureApp();
try {
	driven.enqueue({ tick: 1, target: "waves", value: [1, -2] });
	driven.enqueue({ tick: 2, target: "waves", value: [-1, 2] });
	const first = driven.step();
	const expected = pressureWaveBudget(
		new Float64Array([1 / 60, 1e-6, 100, 1, 0, 0, 200, -2, 0, 0]),
	);
	assert.deepEqual(first.state.waves, Array.from(expected));
	const resumed = restoreApplication(
		pressureApp,
		JSON.parse(JSON.stringify(driven.recording())),
		first,
	);
	try {
		assert.deepEqual(resumed.step(), driven.step());
		const free = driven.step();
		assert.deepEqual(resumed.step(), free);
		const rows = free.state.waves as number[];
		for (const j of [0, 6]) {
			assert(rows[j + 4] === 0 && rows[j + 5] > 0);
		}
	} finally {
		resumed.dispose();
	}
} finally {
	driven.dispose();
}

for (const batch of [
	[[1]],
	[[1, "2"]],
	[
		[1, 2],
		[1, 2],
	],
]) {
	const app = pressureApp();
	try {
		const before = app.readState();
		for (const value of batch) app.enqueue({ tick: 1, target: "waves", value });
		const pending = structuredClone(app.recording());
		assert.throws(() => app.step());
		assert.deepEqual(app.readState(), before);
		assert.deepEqual(app.recording(), pending);
	} finally {
		app.dispose();
	}
}

const coupledPressure = (mean = 2, unit = "Pa") =>
	createApplication(60, [
		spectralField({
			id: "air",
			unit,
			seed: 613,
			mean,
			waveViscosityM2s: 1e-6,
			bands: [{ stream: 1, tauS: 1, kxRadM: 3, kzRadM: 4, sd: 2 }],
		}),
	]);
assert.throws(() => coupledPressure(2, "m/s"));
const air = coupledPressure();
const shifted = coupledPressure(50);
try {
	const first = air.step();
	const restored = restoreApplication(
		() => coupledPressure(),
		JSON.parse(JSON.stringify(air.recording())),
		first,
	);
	try {
		let prior = new Array(12).fill(0);
		for (let i = 0; i < 5; i++) {
			const frame = i ? air.step() : first;
			if (i) assert.deepEqual(restored.step(), frame);
			const {
				coefficients: [a, b],
				waves,
			} = frame.state.air as { coefficients: number[]; waves: number[] };
			shifted.enqueue({ tick: i + 1, target: "air", value: [0, 0, 1, 2] });
			const sampled = shifted.step().state.air as {
				waves: number[];
				values: number[];
			};
			assert.deepEqual(sampled.waves, waves);
			assert.equal(sampled.values.length, 2);
			assert.equal(sampled.values[0], 50 + 2 * a);
			const expected = pressureWaveBudget(
				new Float64Array([
					1 / 60,
					1e-6,
					5,
					2 * a,
					prior[0],
					prior[1],
					5,
					2 * b,
					prior[6],
					prior[7],
				]),
			);
			assert.deepEqual(waves, Array.from(expected));
			assert(waves[3] + waves[9] > 0);
			prior = waves;
		}
	} finally {
		restored.dispose();
	}
} finally {
	air.dispose();
	shifted.dispose();
}
