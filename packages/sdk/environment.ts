import type { ObservationRule, Plugin, Value } from "./application.js";
import { assessScene } from "./scene.js";
import {
	basinStep,
	blazeRow,
	drenchRow,
	fieldSpectrum,
	fieldStep,
	flameRow,
	forcingStep,
	glossRow,
	hazeRow,
	hearthRow,
	incandescenceRow,
	jetRow,
	landscapeStep,
	materialProfile,
	meltStep,
	observedElevation,
	patchStep,
	patterRow,
	plungeRow,
	pourRow,
	pressureWaveBudget,
	rainDepth,
	rankQuantiles,
	resolveWeather,
	rinseRow,
	sampleField,
	solveBasin,
	spectralPressure,
	splashRow,
	steamRow,
	validMeasurement,
	wetnessRow,
	withinRange,
} from "./shared.js";

function requireValue(ok: boolean, name: string): asserts ok {
	if (!ok) throw RangeError("Invalid " + name);
}
function numbers(...values: number[]) {
	requireValue(values.every(Number.isFinite), "quantity");
}
function positive(...values: number[]) {
	numbers(...values);
	requireValue(
		values.every((v) => v >= 0),
		"nonnegative quantity",
	);
}
const known = (value: number) => (Number.isNaN(value) ? null : value);
function labels(...values: string[]) {
	requireValue(
		values.every((v) => typeof v === "string" && !!v.trim()),
		"scope",
	);
}
export interface Budget {
	areaM2: number;
	initialM3: number;
	rainMm: number | null;
	upstreamM3: number | null;
	runoffM3: number | null;
	infiltrationM3: number | null;
	evaporationM3: number | null;
	observedEndM3?: number;
}
function balanceOn(b: Budget, bedM: number) {
	positive(b.areaM2, b.initialM3);
	requireValue(b.areaM2 > 0, "area");
	if (b.observedEndM3 !== undefined) positive(b.observedEndM3);
	const missing = [];
	for (const k of [
		"rainMm",
		"upstreamM3",
		"runoffM3",
		"infiltrationM3",
		"evaporationM3",
	] as const) {
		const v = b[k];
		if (v === null) missing.push(k);
		else positive(v);
	}
	if (missing.length)
		return {
			missing,
			finalM3: null,
			residualM3: null,
			changeM3: null,
			surfaceM: null,
		};
	const [finalM3, changeM3, surfaceM, residualM3] = basinStep(
		bedM,
		b.observedEndM3 ?? NaN,
		b.areaM2,
		b.initialM3,
		b.rainMm!,
		b.upstreamM3!,
		b.runoffM3!,
		b.infiltrationM3!,
		b.evaporationM3!,
	);
	return {
		missing,
		finalM3,
		changeM3,
		surfaceM: known(surfaceM),
		residualM3: known(residualM3),
	};
}
export function waterBalance(b: Budget) {
	const { surfaceM: _, ...balance } = balanceOn(b, NaN);
	return balance;
}

/** Constant horizontal cross section only. Never infer channel geometry from rain. */
export function flood(
	claimId: string,
	location: string,
	time: string,
	b: Budget,
	bed: { datum: string; elevationM: number } | null,
	bank: { datum: string; elevationM: number },
	toleranceM: number,
) {
	labels(bank.datum);
	numbers(bank.elevationM);
	if (bed) {
		labels(bed.datum);
		numbers(bed.elevationM);
	}
	const { surfaceM: level, ...balance } = balanceOn(
		b,
		bed && bank.datum === bed.datum ? bed.elevationM : NaN,
	);
	return {
		balance,
		assessment: assessScene({
			claimId,
			scope: { location, time, datum: bank.datum },
			model: "bank_overtopping",
			version: 1,
			toleranceM,
			facts: [
				{
					id: "bank",
					quantity: "bankElevation",
					unit: "m",
					range: [bank.elevationM, bank.elevationM],
				},
				{
					id: "storage",
					quantity: "waterLevel",
					unit: "m",
					range: level === null ? null : [level, level],
				},
			],
			assumptions: [],
		}),
	};
}

/** Phase boundary only. At the melting point, excess energy is returned to the caller. */
export function phaseChange(
	s: { waterKg: number; snowKg: number; iceKg: number },
	energyJ: number | null,
	fusionJPerKg: number,
) {
	positive(s.waterKg, s.snowKg, s.iceKg, fusionJPerKg);
	requireValue(fusionJPerKg > 0, "fusion heat");
	if (energyJ === null) return null;
	const [waterKg, snowKg, iceKg, remainingJ] = meltStep(
		s.waterKg,
		s.snowKg,
		s.iceKg,
		energyJ,
		fusionJPerKg,
	);
	return { waterKg, snowKg, iceKg, remainingJ };
}

type Interval = {
	location: string;
	heightM: number;
	startS: number;
	endS: number;
};
function interval(p: Interval) {
	labels(p.location);
	numbers(p.heightM, p.startS, p.endS);
	requireValue(p.endS > p.startS, "interval");
}
export type Rain = Interval & {
	source: string;
	kind: "rateMmPerHour" | "totalMm";
	value: number;
};
function matching(a: Interval, b: Interval) {
	return a.location === b.location && a.heightM === b.heightM;
}
export function rainfall(period: Interval, observations: readonly Rain[]) {
	interval(period);
	for (const row of observations) {
		interval(row);
		labels(row.source);
		positive(row.value);
		requireValue(
			row.kind === "rateMmPerHour" || row.kind === "totalMm",
			"precipitation unit",
		);
	}
	const rows = observations.filter((row) => matching(period, row));
	const [mm, ...used] = rainDepth(
		period.startS,
		period.endS,
		rows.flatMap((row) => [
			Number(row.kind === "totalMm"),
			row.value,
			row.startS,
			row.endS,
		]),
	);
	return { mm: known(mm), sources: used.map((i) => rows[i].source) };
}

export type Weather = Interval & {
	source: string;
	windMps: number | null;
	windFromDeg: number | null;
	temperatureC: number | null;
	humidityPct: number | null;
	visibilityM: number | null;
};
/** Order fixes the measurement code shared with Rust. */
const measurements = [
	"windMps",
	"windFromDeg",
	"temperatureC",
	"humidityPct",
	"visibilityM",
] as const;
const celsius = measurements.indexOf("temperatureC");
export function weather(period: Interval, observations: readonly Weather[]) {
	interval(period);
	for (const o of observations) {
		interval(o);
		labels(o.source);
		for (const [kind, k] of measurements.entries())
			requireValue(
				o[k] === null || validMeasurement(kind, o[k]),
				"weather measurement",
			);
	}
	function resolve(k: (typeof measurements)[number]) {
		const rows = observations.flatMap((o) =>
			o[k] === null || !matching(period, o) ? [] : [{ ...o, value: o[k] }],
		);
		const kind = measurements.indexOf(k);
		const [value, conflict, count, ...rest] = resolveWeather(
			period.startS,
			period.endS,
			rows.flatMap((o) => [kind, o.value, o.startS, o.endS]),
		);
		const gaps = [];
		for (let i = 0; i < 2 * count; i += 2)
			gaps.push({ startS: rest[i], endS: rest[i + 1] });
		const evidence = [];
		for (let i = 2 * count; i < rest.length; i += 3) {
			const { value, source } = rows[rest[i]];
			evidence.push({
				value,
				source,
				startS: rest[i + 1],
				endS: rest[i + 2],
			});
		}
		return { value: known(value), conflict: conflict === 1, gaps, evidence };
	}
	return {
		temperatureC: resolve("temperatureC"),
		windMps: resolve("windMps"),
		windFromDeg: resolve("windFromDeg"),
		humidityPct: resolve("humidityPct"),
		visibilityM: resolve("visibilityM"),
	};
}
export function visible(distanceM: number, visibilityM: number | null) {
	positive(distanceM);
	if (visibilityM === null) return null;
	positive(visibilityM);
	return withinRange(distanceM, 0, visibilityM)!;
}
type Region = {
	region: string;
	elevationM: number;
	season: string;
	calendar: string;
	period: string;
	kind: "historical" | "authored";
	revision: number;
};
export type Climate = Region & {
	source: string;
	lowerC: number;
	upperC: number;
};
function region(r: Region) {
	labels(r.region, r.season, r.calendar, r.period);
	numbers(r.elevationM);
	requireValue(
		(r.kind === "historical" || r.kind === "authored") &&
			Number.isSafeInteger(r.revision) &&
			r.revision > 0,
		"climate profile",
	);
}
/** One equally weighted slot per expected observation. Null denotes a gap. */
export function climateRange(
	scope: Region & { source: string },
	slots: readonly (number | null)[],
	lower: number,
	upper: number,
) {
	region(scope);
	labels(scope.source);
	numbers(lower, upper);
	requireValue(lower >= 0 && lower < upper && upper <= 1, "quantiles");
	requireValue(Array.isArray(slots) && slots.length > 0, "climate slots");
	const values: number[] = [];
	const missing: number[] = [];
	for (const [index, value] of slots.entries()) {
		if (value === null) missing.push(index);
		else {
			requireValue(validMeasurement(celsius, value), "temperature");
			values.push(value);
		}
	}
	const [lowerC, upperC] = values.length
		? rankQuantiles(lower, upper, values)
		: [];
	const {
		region: area,
		elevationM,
		season,
		calendar,
		period,
		kind,
		revision,
		source,
	} = scope;
	const identity = {
		region: area,
		elevationM,
		season,
		calendar,
		period,
		kind,
		revision,
		source,
	};
	return {
		scope: identity,
		method: "linear-rank-v1",
		lower,
		upper,
		observed: values.length,
		expected: slots.length,
		missing,
		coverage: values.length / slots.length,
		profile: values.length ? { ...identity, lowerC, upperC } : null,
	};
}

export function climate(
	scope: Region & { source?: string },
	profiles: readonly Climate[],
	temperatureC: number | null,
) {
	region(scope);
	if (scope.source !== undefined) labels(scope.source);
	requireValue(
		temperatureC === null || validMeasurement(celsius, temperatureC),
		"temperature",
	);
	const matches = profiles.filter((p) => {
		region(p);
		labels(p.source);
		numbers(p.lowerC, p.upperC);
		requireValue(
			validMeasurement(celsius, p.lowerC) && p.lowerC <= p.upperC,
			"climate range",
		);
		return (
			(
				[
					"region",
					"elevationM",
					"season",
					"calendar",
					"period",
					"kind",
					"revision",
				] as const
			).every((k) => p[k] === scope[k]) &&
			(scope.source === undefined || scope.source === p.source)
		);
	});
	const p = matches.length === 1 ? matches[0] : null;
	return {
		profiles: matches.map((m) => ({ ...m })),
		reason: !matches.length
			? "missing_profile"
			: !p
				? "ambiguous_profile"
				: temperatureC === null
					? "missing_observation"
					: "compared",
		temperatureC,
		anomaly:
			!p || temperatureC === null
				? null
				: !withinRange(temperatureC, p.lowerC, p.upperC),
	};
}

export type Basin = {
	id: string;
	datum: string;
	bedM: number;
	areaM2: number;
	initialM3: number;
	rainGauge?: Pick<Interval, "location" | "heightM" | "startS">;
};
export type IntervalBudget = Omit<
	Budget,
	"areaM2" | "initialM3" | "observedEndM3"
> & { source: string };

export type GaugeBudget = Omit<IntervalBudget, "rainMm"> & {
	rain: readonly Rain[];
};
/** Fixed plan area. A configured gauge replaces the per-tick rain total. */
export function storage({
	id,
	datum,
	bedM,
	areaM2,
	initialM3,
	rainGauge,
}: Basin): Plugin {
	const gauge =
		rainGauge === undefined ? undefined : Object.freeze({ ...rainGauge });
	if (gauge) {
		labels(gauge.location);
		numbers(gauge.heightM, gauge.startS);
	}
	labels(id, datum);
	positive(areaM2, initialM3);
	numbers(bedM);
	requireValue(areaM2 > 0, "area");
	const [volumeM3, , surfaceM] = basinStep(
		bedM,
		NaN,
		areaM2,
		initialM3,
		[0, 0, 0, 0, 0],
	);
	const initial = { volumeM3, surfaceM, datum };
	return {
		id,
		revision: gauge ? "2" : "1",
		phase: "integration",
		config: {
			datum,
			bedM,
			areaM2,
			initialM3,
			...(gauge && { rainGauge: gauge }),
		},
		create(hz) {
			return {
				initial,
				update({ commands, previous, tick }) {
					requireValue(commands.length === 1, "interval count");
					const input = commands[0];
					requireValue(
						!!input && typeof input === "object" && !Array.isArray(input),
						"interval",
					);
					const fields = [
						gauge ? "rain" : "rainMm",
						"upstreamM3",
						"runoffM3",
						"infiltrationM3",
						"evaporationM3",
						"source",
					];
					requireValue(
						Object.keys(input).length === fields.length &&
							fields.every((k) => Object.hasOwn(input, k)),
						"budget fields",
					);
					const budget = input as IntervalBudget | GaugeBudget;
					let rainMm: number | null;
					if (gauge) {
						requireValue(
							"rain" in budget && Array.isArray(budget.rain),
							"rain observations",
						);
						rainMm = rainfall(
							{
								...gauge,
								startS: gauge.startS + (tick - 1) / hz,
								endS: gauge.startS + tick / hz,
							},
							budget.rain,
						).mm;
					} else {
						requireValue("rainMm" in budget, "rain total");
						rainMm = budget.rainMm;
					}
					labels(budget.source);
					const prior = previous[id] as typeof initial;
					const result = balanceOn(
						{ ...budget, rainMm, areaM2, initialM3: prior.volumeM3 },
						bedM,
					);
					requireValue(
						result.finalM3 !== null,
						"incomplete interval: " + result.missing.join(", "),
					);
					return {
						volumeM3: result.finalM3,
						surfaceM: result.surfaceM!,
						datum,
					};
				},
			};
		},
	};
}

export function aboveElevation(
	id: string,
	scope: string,
	datum: string,
	elevationM: number,
	toleranceM = 0,
): ObservationRule {
	labels(id, scope, datum);
	numbers(elevationM);
	positive(toleranceM);
	return {
		id,
		scope,
		revision: 1,
		test({ state }) {
			const sample = state[scope];
			if (
				!sample ||
				typeof sample !== "object" ||
				!("datum" in sample) ||
				sample.datum !== datum ||
				!("surfaceM" in sample) ||
				typeof sample.surfaceM !== "number"
			)
				return null;
			return observedElevation(sample.surfaceM, elevationM, toleranceM);
		},
	};
}

/** Experimental fixed-position spheres in still water. Y up from the tank floor. */
export function hydrostaticBasin(tank: {
	widthM: number;
	depthM: number;
	rimM: number;
	waterM3: number;
	densityKgM3: number;
	gravityMps2: number;
	spheres: readonly {
		centerM: readonly [number, number, number];
		radiusM: number;
	}[];
}) {
	const header = [
		tank.widthM,
		tank.depthM,
		tank.rimM,
		tank.waterM3,
		tank.densityKgM3,
		tank.gravityMps2,
	];
	numbers(...header);
	requireValue(Array.isArray(tank.spheres), "spheres");
	const data = new Float64Array(6 + tank.spheres.length * 4);
	data.set(header);
	for (const [i, s] of tank.spheres.entries()) {
		requireValue(
			Array.isArray(s?.centerM) && s.centerM.length === 3,
			"centerM",
		);
		numbers(...s.centerM, s.radiusM);
		data.set(s.centerM, 6 + i * 4);
		data[9 + i * 4] = s.radiusM;
	}
	try {
		const result = solveBasin(data);
		const [levelM, displacedM3, retainedM3, spilledM3, retainedKg, reactionYN] =
			result;
		return {
			levelM,
			displacedM3,
			retainedM3,
			spilledM3,
			retainedKg,
			reactionYN,
			spheres: tank.spheres.map((_, i) => ({
				displacedM3: result[6 + i * 2],
				buoyancyN: result[7 + i * 2],
			})),
		};
	} catch (error) {
		if (typeof error !== "string") throw error;
		throw RangeError(error);
	}
}

export {
	breezeModes,
	fieldSpectrum,
	fieldStep,
	guidedBedStep,
	physicalLaw,
	pressureWaveBudget,
	pressureWaveStep,
	rainArrivals,
	rippleProfile,
	wavesStep,
	windWavesStep,
} from "./shared.js";

/** Bare patch with one direct rainfall input per tick. No canopy or lateral exchange. */
export function soilPatch(config: {
	id: string;
	areaM2: number;
	depthM: number;
	porosity: number;
	intakeMps: number;
	drainMps: number;
	evaporationMps: number;
	initialPoreM3: number;
}): Plugin {
	const {
		id,
		areaM2,
		depthM,
		porosity,
		intakeMps,
		drainMps,
		evaporationMps,
		initialPoreM3,
	} = config;
	positive(
		areaM2,
		depthM,
		porosity,
		intakeMps,
		drainMps,
		evaporationMps,
		initialPoreM3,
	);
	const read = (stores: number[], rainMm: number, seconds: number) => {
		const [
			filmM3,
			poreM3,
			saturation,
			rechargeM3,
			evaporatedM3,
			infiltratedM3,
		] = patchStep(
			areaM2,
			depthM,
			porosity,
			intakeMps,
			drainMps,
			evaporationMps,
			stores,
			rainMm,
			seconds,
		);
		return {
			filmM3,
			poreM3,
			saturation,
			rechargeM3,
			evaporatedM3,
			infiltratedM3,
		};
	};
	const initial = read([0, initialPoreM3, 0, 0, 0], 0, 0);
	return {
		id,
		revision: "soil-v1",
		phase: "integration",
		config: { ...config },
		create: () => ({
			initial,
			update({ previous, commands, dt }) {
				const rain = commands[0];
				if (commands.length !== 1 || typeof rain !== "number")
					throw RangeError("Expected one direct rainfall depth in mm");
				const prior = previous[id] as typeof initial;
				return read(
					[
						prior.filmM3,
						prior.poreM3,
						prior.rechargeM3,
						prior.evaporatedM3,
						prior.infiltratedM3,
					],
					rain,
					dt,
				);
			},
		}),
	};
}

/** Film depth (m), saturation and water surface (m) for (bed, film, pore) cells. */
export function wetness(
	pitchM: number,
	depthM: number,
	porosity: number,
	cells: readonly number[],
) {
	const [filmM, saturation, ...rows] = wetnessRow(
		pitchM,
		depthM,
		porosity,
		cells,
	);
	return { filmM, saturation, rows };
}

/**
 * One raindrop (1 to 3 mm) entering deep calm water (20 C) at terminal speed. `heights`
 * holds one row of elevations (m) per time, from the centre to `extentM`.
 * `spray` holds distance and height (m) per time and is airborne while its
 * height is not negative. Rebound, swell shape and spray are estimates.
 */
export function splash(options: {
	diameterMm: number;
	seconds: number;
	extentM: number;
	times: number;
	radii: number;
	gravityMps2: number;
}) {
	const { diameterMm, gravityMps2, seconds, extentM, times, radii } = options;
	const out = splashRow(
		diameterMm,
		gravityMps2,
		seconds,
		extentM,
		times,
		radii,
	);
	const [
		speedMps,
		froude,
		weber,
		cavityM,
		openedS,
		reboundM,
		reboundS,
		sprayOutMps,
		sprayUpMps,
	] = out;
	const rows = Array.from({ length: times }, (_, i) =>
		out.subarray(9 + i * (radii + 2), 9 + (i + 1) * (radii + 2)),
	);
	return {
		speedMps,
		froude,
		weber,
		cavityM,
		openedS,
		reboundM,
		reboundS,
		sprayOutMps,
		sprayUpMps,
		spray: rows.map((row) => row.subarray(0, 2)),
		heights: rows.map((row) => row.subarray(2)),
	};
}

/**
 * One sphere-like stone falling into calm water (20 C). `clearanceM` is the gap
 * under it at release. Rows run from release to `seconds`. `stone` holds the
 * height of its centre above the still surface (m) and its upward speed (m/s),
 * `spray` distance and height (m), airborne while the height is not negative,
 * and `heights` elevations (m) from the centre to `extentM`. `landedS` is null
 * if it has not reached the bed. Rebound, swell and spray are estimates.
 */
export function plunge(options: {
	radiusM: number;
	densityKgM3: number;
	clearanceM: number;
	depthM: number;
	seconds: number;
	extentM: number;
	times: number;
	radii: number;
	gravityMps2: number;
}) {
	const { times, radii } = options;
	const out = plungeRow(
		options.radiusM,
		options.densityKgM3,
		options.clearanceM,
		options.depthM,
		options.gravityMps2,
		options.seconds,
		options.extentM,
		times,
		radii,
	);
	const [
		speedMps,
		contactS,
		froude,
		pinchM,
		pinchS,
		landedS,
		surfaceJ,
		cavityM,
		openedS,
		reboundM,
		reboundS,
		sprayOutMps,
		sprayUpMps,
	] = out;
	const rows = Array.from({ length: times }, (_, i) =>
		out.subarray(13 + i * (radii + 4), 13 + (i + 1) * (radii + 4)),
	);
	return {
		speedMps,
		contactS,
		froude,
		pinchM,
		pinchS,
		landedS: landedS < 0 ? null : landedS,
		surfaceJ,
		cavityM,
		openedS,
		reboundM,
		reboundS,
		sprayOutMps,
		sprayUpMps,
		stone: rows.map((row) => row.subarray(0, 2)),
		spray: rows.map((row) => row.subarray(2, 4)),
		heights: rows.map((row) => row.subarray(4)),
	};
}

/** Bare square cells with a common vertical datum and a one-way lake boundary. */
export function hillside(options: {
	/** Optional planar receiver for passive arrivals-v1 records. */
	arrivals?: {
		/** Terminal fall at reference air density, diagnostic only. */
		stillAir?:
			| { diameterMm: number; liquidKgM3: number }
			| {
					bins: { diameterMm: number; relativeCount: number }[];
					liquidKgM3: number;
			  };
		seed: number;
		receiver: number;
		budget: number;
		xM: number;
		zM: number;
		widthM: number;
		lengthM: number;
	};
	sediment?: {
		criticalPa: number;
		erodibilitySpM: number;
		densityKgM3: number;
		capacityKgM3: number;
		availableKgPerCell: number;
	};
	id: string;
	columns: number;
	pitchM: number;
	bedM: number[];
	roughness: number;
	depthM: number;
	porosity: number;
	intakeMps: number;
	drainMps: number;
	evaporationMps: number;
	lakeAreaM2: number;
	lakeBedM: number;
	initialLakeM3: number;
}): Plugin {
	const config = structuredClone(options);
	const {
		id,
		columns,
		pitchM,
		bedM,
		roughness,
		depthM,
		porosity,
		intakeMps,
		drainMps,
		evaporationMps,
		lakeAreaM2,
		lakeBedM,
		initialLakeM3,
	} = config;
	positive(
		pitchM,
		roughness,
		depthM,
		porosity,
		intakeMps,
		drainMps,
		evaporationMps,
		lakeAreaM2,
		initialLakeM3,
	);
	requireValue(
		Number.isInteger(columns) &&
			columns > 0 &&
			bedM.length > 0 &&
			bedM.length % columns === 0 &&
			Array.from(bedM).every(Number.isFinite) &&
			pitchM > 0 &&
			roughness > 0 &&
			depthM > 0 &&
			porosity <= 1 &&
			lakeAreaM2 > 0,
		"hillside",
	);
	const material = config.sediment;
	if (material) {
		positive(
			material.criticalPa,
			material.erodibilitySpM,
			material.densityKgM3,
			material.capacityKgM3,
			material.availableKgPerCell,
		);
		requireValue(material.densityKgM3 > 0, "dry bulk density");
	}
	const receiver = config.arrivals;
	if (receiver !== undefined) {
		requireValue(
			receiver !== null && typeof receiver === "object",
			"arrival receiver",
		);
		const { seed, receiver: id, budget, xM, zM, widthM, lengthM } = receiver;
		numbers(seed, id, budget, xM, zM, widthM, lengthM);
		requireValue(
			widthM > 0 &&
				lengthM > 0 &&
				Number.isInteger(budget) &&
				budget >= 0 &&
				budget <= 4096 &&
				[seed, id].every(
					(n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff,
				),
			"arrival receiver",
		);
	}
	const air = receiver?.stillAir;
	let bins: { diameterMm: number; relativeCount: number }[] = [];
	if (air) {
		requireValue(!("bins" in air && "diameterMm" in air), "rain bins");
		bins =
			"bins" in air
				? air.bins
				: [{ diameterMm: air.diameterMm, relativeCount: 1 }];
		requireValue(Array.isArray(bins) && bins.length > 0, "rain bins");
		numbers(
			air.liquidKgM3,
			...bins.flatMap((b) => [b.diameterMm, b.relativeCount]),
		);
	}
	const header = [
		receiver?.seed ?? 0,
		receiver?.receiver ?? 0,
		receiver?.budget ?? 0,
		receiver?.xM ?? 0,
		receiver?.zM ?? 0,
		receiver?.widthM ?? 0,
		receiver?.lengthM ?? 0,
		initialLakeM3,
		air?.liquidKgM3 ?? 0,
		bins.length,
		...bins.flatMap((b) => [b.diameterMm, b.relativeCount]),
	];
	const count = bedM.length;
	type Lake = {
		volumeM3: number;
		surfaceM: number;
		saturation: number;
		filmM3: number;
		outletM3: number;
		/** Flow into the lake and its rise since the start, ready to show. */
		outletM3ps: number;
		riseM: number;
		rechargeM3: number;
		evaporatedM3: number;
		exportedKg?: number;
		detachedKg?: number;
		depositedKg?: number;
		cells: number[];
		masses?: number[];
		incomingRain?: Record<string, number>;
		arrivals?: number[];
	};
	function read(
		prior: Partial<Lake>,
		rainMm: number,
		tick: number,
		seconds: number,
	): Lake {
		const out = Array.from(
			landscapeStep(
				tick,
				header,
				lakeBedM,
				lakeAreaM2,
				prior.volumeM3!,
				rainMm,
				prior.rechargeM3 ?? 0,
				prior.evaporatedM3 ?? 0,
				prior.exportedKg ?? 0,
				prior.detachedKg ?? 0,
				prior.depositedKg ?? 0,
				material
					? [
							1,
							material.criticalPa,
							material.erodibilitySpM,
							material.densityKgM3,
							material.capacityKgM3,
						]
					: [0, 0, 0, 0, 0],
				columns,
				pitchM,
				seconds,
				roughness,
				depthM,
				porosity,
				intakeMps,
				drainMps,
				evaporationMps,
				prior.cells!,
				prior.masses ?? [],
			),
		);
		const [volumeM3, surfaceM, saturation, filmM3, outletM3] = out;
		const [rechargeM3, evaporatedM3, exportedKg, detachedKg, depositedKg] =
			out.slice(5);
		const end = 11 + (material ? 5 : 3) * count;
		const [
			outletM3ps,
			riseM,
			speedMps,
			equivalentDrops,
			downwardKgMps,
			energyJ,
		] = out.slice(end);
		return {
			...(air && {
				incomingRain: { speedMps, equivalentDrops, downwardKgMps, energyJ },
			}),
			...(receiver && { arrivals: out.slice(end + 6) }),
			...(material && {
				masses: out.slice(11 + 3 * count, end),
				exportedKg,
				detachedKg,
				depositedKg,
			}),
			cells: out.slice(11, 11 + 3 * count),
			volumeM3,
			surfaceM,
			saturation,
			filmM3,
			outletM3,
			outletM3ps,
			riseM,
			rechargeM3,
			evaporatedM3,
		};
	}
	const initial = read(
		{
			volumeM3: initialLakeM3,
			cells: bedM.flatMap((z) => [z, 0, 0]),
			masses: material
				? bedM.flatMap(() => [material.availableKgPerCell, 0])
				: [],
		},
		0,
		0,
		0,
	);
	return {
		id,
		revision: material ? "erosion-v2" : "hillside-v2",
		phase: "integration",
		config: { ...config, bedM: [...bedM] },
		create: () => ({
			initial,
			update({ commands, previous, dt, tick }) {
				const rainMm = commands[0];
				if (commands.length !== 1 || typeof rainMm !== "number")
					throw RangeError("Expected a single rainfall depth");
				return read(previous[id] as Lake, rainMm, tick, dt);
			},
		}),
	};
}

/** Weather of one tick. Rust times the gust, converts the rain rate and turns the
 * heading into one wind vector. Give that vector to everything the wind moves. */
export function forcing(input: {
	rainMmPerHour: number;
	windMps: number;
	/** Where the wind blows to, along x and z. Any length. */
	heading: readonly [number, number];
	gustMps: number;
	gustS: number;
	gustLeftS: number;
	gustStarts: boolean;
	dropMm: number;
	seconds: number;
}) {
	const [speedMps, x, z, rainMm, rainKgM2, gustLeftS, dropMps] = forcingStep(
		input.rainMmPerHour,
		input.windMps,
		input.heading,
		input.gustMps,
		input.gustS,
		input.gustLeftS,
		Number(input.gustStarts),
		input.dropMm,
		input.seconds,
	);
	const windMps: [number, number, number] = [x, 0, z];
	return { speedMps, windMps, rainMm, rainKgM2, gustLeftS, dropMps };
}

/** Mean gas at one height above a fire or a spout. */
export type Gas = {
	/** Time since the gas left the source. Move noise by it, not by a constant. */
	ageS: number;
	driftM: [number, number];
	speedMps: number;
	gasC: number;
	/** Where the temperature rise falls to 1/e. */
	radiusM: number;
	/** Smoke or condensed water on the axis. */
	extinctionPerM: number;
};
const gases = (row: ArrayLike<number>, header: number): Gas[] =>
	Array.from({ length: (row.length - header) / 7 }, (_, i) => {
		const [ageS, x, z, speedMps, gasC, radiusM, extinctionPerM] = Array.from(
			{ length: 7 },
			(_, k) => row[header + 7 * i + k],
		);
		return { ageS, driftM: [x, z], speedMps, gasC, radiusM, extinctionPerM };
	});

/** Flame and smoke over an open fire, from the heat its pot receives. */
export function flame(input: {
	deliveredW: number;
	/** Share of the released heat that reaches the pot. */
	efficiency: number;
	radiantShare: number;
	bedRadiusM: number;
	airC: number;
	windMps: readonly [number, number, number];
	/** Smoke per joule into the pot. */
	smokeKgPerJ: number;
	smokeM2PerKg: number;
	heightsM: readonly number[];
}) {
	const [x, , z] = input.windMps;
	const row = flameRow(
		input.deliveredW,
		input.efficiency,
		input.radiantShare,
		input.bedRadiusM,
		input.airC,
		x,
		z,
		input.smokeKgPerJ,
		input.smokeM2PerKg,
		input.heightsM,
	);
	const [releasedW, radiatedW, coreM, tipM, puffHz] = row;
	return { releasedW, radiatedW, coreM, tipM, puffHz, column: gases(row, 5) };
}

/** Visible steam over a spout, from the water that boiled off. */
export function steam(input: {
	beforeKg: number;
	afterKg: number;
	seconds: number;
	airC: number;
	/** Relative humidity, 0 to 1. */
	humidity: number;
	windMps: readonly [number, number, number];
	dropletRadiusM: number;
	heightsM: readonly number[];
}) {
	const [x, , z] = input.windMps;
	const row = steamRow(
		input.beforeKg,
		input.afterKg,
		input.seconds,
		input.airC,
		input.humidity,
		x,
		z,
		input.dropletRadiusM,
		input.heightsM,
	);
	return { steamKgPerS: row[0], column: gases(row, 1) };
}

/** A wood fire by exact revision, for {@link flame} and {@link hearth}. */
export function fireMaterial(profile = "campfire@1") {
	const row = materialProfile(profile);
	requireValue(row.length === 4, "fire material");
	const [potShare, radiantShare, smokeKgPerJ, smokeM2PerKg] = row;
	return { potShare, radiantShare, smokeKgPerJ, smokeM2PerKg };
}

/** Rain on a wood fire. Pass the returned wetness and glow to the next step. At
 * wetness 1 the flames are out. Light the fire again with wetness 0 and glow 1.
 * `emberW` is the heat that the glowing bed still stands for. `mistKg` is the
 * part of the steam that condenses into view, for {@link steam}. */
export function hearth(input: {
	/** Heat the dry fire puts into its pot. */
	potW: number;
	/** The part of the released heat that `potW` is, up to 1. */
	potShare: number;
	bedRadiusM: number;
	/** Rain that fell in this step. */
	rainKgM2: number;
	wetness: number;
	glow: number;
	seconds: number;
}) {
	const [releasedW, potW, emberW, wetness, glow, steamKg, mistKg] = hearthRow(
		input.potW,
		input.potShare,
		input.bedRadiusM,
		input.rainKgM2,
		input.wetness,
		input.glow,
		input.seconds,
	);
	return { releasedW, potW, emberW, wetness, glow, steamKg, mistKg };
}

type Point = readonly [x: number, y: number, z: number];
/** One piece of fuel for {@link blaze}. The last three are its state. */
export type Fuel = {
	atM: Point;
	areaM2: number;
	/** What it releases at most. */
	peakW: number;
	/** Release grows as this times the square of the time. */
	growthWPerS2: number;
	heatJ: number;
	/** Seconds in which the last heat burns off. */
	burnoutS: number;
	ignition: { leastWPerM2: number; slope: number };
	/** 0 to 1. At 1 it burns: pass 1 to light it. */
	heated: number;
	dryW: number;
	/** 0 to 1. At 1 the flames are out. */
	wetness: number;
};
/** Ignition of a wood species by exact revision, for {@link Fuel}. */
export function ignition(profile = "southern-pine@1") {
	const row = materialProfile(profile);
	requireValue(row.length === 2, "ignition material");
	return { leastWPerM2: row[0], slope: row[1] };
}

/** Fire that spreads between separate pieces of fuel in at most one second, and
 * the water that lands on them. Pass each returned state to the next step.
 * `pointsM` are places where only the heat flux is wanted. */
export function blaze(input: {
	seconds: number;
	airC: number;
	windMps: Point;
	radiantShare: number;
	/** Share of the water that acts on the fuel. */
	actingShare: number;
	waterKg: number;
	hitM: Point;
	footprintM: number;
	fuels: readonly Fuel[];
	pointsM: readonly Point[];
}) {
	const { fuels } = input;
	const [x, , z] = input.windMps;
	const row = blazeRow(
		input.seconds,
		input.airC,
		x,
		z,
		input.radiantShare,
		input.actingShare,
		input.waterKg,
		input.hitM,
		input.footprintM,
		fuels.length,
		...fuels.map((f) => [
			...f.atM,
			f.areaM2,
			f.peakW,
			f.growthWPerS2,
			f.heatJ,
			f.burnoutS,
			f.ignition.leastWPerM2,
			f.ignition.slope,
			f.heated,
			f.dryW,
			f.wetness,
		]),
		...input.pointsM,
	);
	return {
		fuels: fuels.map((_, i) => {
			const [heatJ, heated, dryW, wetness, releasedW, ...rest] = row.subarray(
				10 * i,
				10 * i + 10,
			);
			const [fluxWPerM2, steamKg, tipM, leanX, leanZ] = rest;
			return {
				heatJ,
				heated,
				dryW,
				wetness,
				releasedW,
				/** From the other fires. */
				fluxWPerM2,
				steamKg,
				/** Height of the visible flame and how far the wind leans its tip. */
				tipM,
				leanM: [leanX, leanZ] as [number, number],
			};
		}),
		fluxesWPerM2: Array.from(row.subarray(10 * fuels.length)),
	};
}

/** A fire hose that aims at a point, and the first thing its water hits. A target
 * that needs the nozzle raised by more than `liftRad` is missed. */
export function jet(input: {
	pumpPa: number;
	hoseM: number;
	hoseBoreM: number;
	nozzleBoreM: number;
	nozzleM: Point;
	targetM: Point;
	windMps: Point;
	groundM: number;
	points: number;
	tankKg: number;
	tankSizeKg: number;
	supplyKgPerS: number;
	open: boolean;
	seconds: number;
	/** How far the nozzle may point above the line to the target. */
	liftRad: number;
	/** Ten numbers per triangle in the way: three corners, then 1 where the water
	 * flies on into a room. */
	solids?: readonly number[];
}) {
	const [x, , z] = input.windMps;
	const row = jetRow(
		input.pumpPa,
		input.hoseM,
		input.hoseBoreM,
		input.nozzleBoreM,
		input.nozzleM,
		input.targetM,
		x,
		z,
		input.groundM,
		input.points,
		input.tankKg,
		input.tankSizeKg,
		input.supplyKgPerS,
		Number(input.open),
		input.seconds,
		input.liftRad,
		input.solids ?? [],
	);
	const [flowKgPerS, nozzlePa, speedMps, pushN, reaches] = row;
	return {
		flowKgPerS,
		nozzlePa,
		speedMps,
		pushN,
		/** False when the target is too far for this hose or this lift. */
		reaches: reaches === 1,
		/** Where the nozzle points: up from level, and from -z towards +x. */
		elevationRad: row[5],
		headingRad: row[6],
		airborneS: row[7],
		thrownKg: row[8],
		tankKg: row[9],
		/** The triangle that stops the water, or -1 for the ground. */
		solid: row[10],
		/** Of the surface there, towards the water. */
		normal: [row[11], row[12], row[13]] as [number, number, number],
		hitMps: row[14],
		/** Share that splatters. The rest covers a disc of this radius, then drains. */
		splatterShare: row[15],
		spreadM: row[16],
		/** Water of this step that stays on the surface and that splatters. */
		staysKg: row[17],
		splatteredKg: row[18],
		path: Array.from(
			{ length: input.points },
			(_, i) =>
				Array.from(row.subarray(19 + 3 * i, 22 + 3 * i)) as [
					number,
					number,
					number,
				],
		),
	};
}

/** Water on a sheet of cells, top row first: it soaks in, runs down a slope and
 * spreads over level ground. Pass `cells` of one step to the next. */
export function rinse(input: {
	columns: number;
	cellM: number;
	seconds: number;
	/** What the surface takes up at most, and how fast. */
	takesKgPerM2: number;
	takesS: number;
	/** Depth that level ground keeps before it runs on. */
	keepsM: number;
	/** Length down the slope and its sine, per row. */
	rows: readonly (readonly [lengthM: number, sine: number])[];
	splashes: readonly (readonly [
		column: number,
		row: number,
		radiusM: number,
		kg: number,
	])[];
	/** Depth of the film in m and share taken up, per cell. */
	cells: Float64Array;
}) {
	const { columns, rows, splashes, cells } = input;
	const head = [
		columns,
		rows.length,
		input.cellM,
		input.seconds,
		input.takesKgPerM2,
		input.takesS,
		input.keepsM,
		splashes.length,
		...rows.flat(),
		...splashes.flat(),
	];
	const packed = new Float64Array(head.length + cells.length);
	packed.set(head);
	packed.set(cells, head.length);
	const row = rinseRow(packed);
	return {
		cells: row.slice(0, cells.length),
		/** What each column gives off at the bottom. */
		drainedKg: row.slice(cells.length, cells.length + columns),
		/** What left the sheet at its other sides. */
		lostKg: row[row.length - 1],
	};
}

/** One raindrop on a thin film of water. `drift` is how far the wind carries the
 * drop along x and z per metre of fall. A bead height of -1 means none is up. */
export function patter(input: {
	diameterMm: number;
	filmM: number;
	gravityMps2: number;
	windMps: readonly [number, number, number];
	seconds: number;
	times: number;
}) {
	const [x, , z] = input.windMps;
	const row = patterRow(
		input.diameterMm,
		input.filmM,
		input.gravityMps2,
		x,
		z,
		input.seconds,
		input.times,
	);
	return {
		fallMps: row[0],
		drift: [row[1], row[2]] as [number, number],
		splashNumber: row[3],
		splashThreshold: row[4],
		/** Ring radius, bead distance and bead height, m. */
		path: Array.from(
			{ length: input.times },
			(_, i) =>
				Array.from(row.subarray(5 + 3 * i, 8 + 3 * i)) as [
					number,
					number,
					number,
				],
		),
	};
}

/** Rain that a sheet catches in one tick, for the exposure of a cloth, and the
 * level area that it shades. Drops slant with the open wind. Layers behind another
 * one stay dry. Other things that shelter the sheet are left out. */
export function drench(input: {
	rainKgM2: number;
	fallMps: number;
	windMps: readonly [number, number, number];
	positions: readonly (readonly [number, number, number])[];
	triangles: readonly (readonly [number, number, number])[];
}) {
	const [x, , z] = input.windMps;
	const { positions, triangles } = input;
	const row = new Float64Array(5 + 3 * (positions.length + triangles.length));
	row.set([input.rainKgM2, input.fallMps, x, z, positions.length]);
	// A cloth has thousands of these and this runs every tick, so no `flat`.
	let at = 5;
	for (const rows of [positions, triangles])
		for (const [a, b, c] of rows) {
			row[at++] = a;
			row[at++] = b;
			row[at++] = c;
		}
	const [caughtKg, shadowM2] = drenchRow(row);
	return { caughtKg, shadowM2 };
}

/** How wet a surface looks (0 to 1) and the share that standing water covers. */
export function gloss(
	surfaces: readonly {
		filmM?: number;
		/** Water inside, what holds it, and how much one unit of that can hold. */
		held?: number;
		base?: number;
		capacity?: number;
	}[],
) {
	const row = glossRow(
		surfaces.flatMap(({ filmM = 0, held = 0, base = 1, capacity = 1 }) => [
			filmM,
			held,
			base,
			capacity,
		]),
	);
	return surfaces.map((_, i) => ({ wet: row[2 * i], pooled: row[2 * i + 1] }));
}

/** Extinction of visible light in rain, and the share of the view lost at each
 * distance. */
export function haze(rainMmPerHour: number, distancesM: readonly number[]) {
	const [extinctionPerM, ...veil] = hazeRow(rainMmPerHour, distancesM);
	return { extinctionPerM, veil };
}

/** Thermal glow as red, green and blue for each temperature. Red is 1 at the
 * reference temperature. */
export function incandescence(referenceK: number, kelvins: readonly number[]) {
	const row = incandescenceRow(referenceK, kelvins);
	return kelvins.map(
		(_, i) =>
			Array.from(row.subarray(3 * i, 3 * i + 3)) as [number, number, number],
	);
}

/** Depth and density of water in a round vessel. */
export function pour(radiusM: number, massKg: number, waterC: number) {
	const [depthM, densityKgM3] = pourRow(radiusM, massKg, waterC);
	return { depthM, densityKgM3 };
}

/** One Fourier component. Commands are flat x,z point pairs in metres.
 * A checkpoint resumes this field only. Application ticks restart at one. */
export function correlatedField(config: {
	id: string;
	unit: string;
	seed: number;
	stream: number;
	tauS: number;
	kxRadM: number;
	kzRadM: number;
	mean: number;
	sd: number;
	checkpoint?: { identity: string; tick: number; a: number; b: number };
}): Plugin {
	const { id, unit, seed, stream, tauS, kxRadM, kzRadM, mean, sd } = config;
	labels(id, unit);
	numbers(seed, stream, tauS, kxRadM, kzRadM, mean, sd);
	const saved = config.checkpoint ? { ...config.checkpoint } : null;
	if (saved) {
		numbers(saved.tick, saved.a, saved.b);
		requireValue(
			Number.isInteger(saved.tick) &&
				saved.tick >= 0 &&
				saved.tick < 4294967295,
			"field checkpoint",
		);
	}
	const params = {
		id,
		unit,
		seed,
		stream,
		tauS,
		kxRadM,
		kzRadM,
		mean,
		sd,
		checkpoint: saved,
	};
	return {
		id,
		revision: "field-v1",
		phase: "loads",
		config: params,
		create(hz) {
			const identity = JSON.stringify([
				"field-v1",
				hz,
				id,
				unit,
				seed,
				stream,
				tauS,
				kxRadM,
				kzRadM,
				mean,
				sd,
			]);
			if (saved)
				requireValue(saved.identity === identity, "field checkpoint identity");
			const sample = (
				tick: number,
				a: number,
				b: number,
				points: readonly number[],
			) => {
				const out = fieldStep(
					new Float64Array([
						seed,
						stream,
						tick,
						0,
						1 / hz,
						tauS,
						kxRadM,
						kzRadM,
						mean,
						sd,
						a,
						b,
						...points,
					]),
				);
				return {
					checkpoint: { identity, tick, a: out[0], b: out[1] },
					values: Array.from(out.subarray(2)),
				};
			};
			const base = sample(0, 0, 0, []);
			return {
				initial: saved ? { checkpoint: saved, values: [] } : base,
				update({ previous, commands }) {
					const prior = (previous[id] as typeof base).checkpoint;
					const points = fieldPoints(commands);
					return sample(prior.tick + 1, prior.a, prior.b, points);
				},
			};
		},
	};
}

/** Bounded LRU for one committed field. Integer tile indices locate regular
 * x,z grids. Discard this view when the field advances. */
export function fieldTiles(
	checkpoint: { identity: string; tick: number; a: number; b: number },
	pitchM: number,
	side: number,
	limit: number,
) {
	const { identity, tick, a, b } = checkpoint;
	const params = JSON.parse(identity);
	requireValue(
		Array.isArray(params) && params.length === 11 && params[0] === "field-v1",
		"field identity",
	);
	const [, hz, id, unit, seed, stream, tau, kx, kz, mean, sd] = params;
	labels(id, unit);
	numbers(tau);
	requireValue(
		Number.isInteger(hz) &&
			hz >= 1 &&
			hz <= 3600 &&
			tau > 0 &&
			[seed, stream].every(
				(n) => Number.isInteger(n) && n >= 0 && n <= 0xffffffff,
			),
		"field identity",
	);
	numbers(a, b, kx, kz, mean, sd, pitchM);
	requireValue(
		Number.isSafeInteger(tick) &&
			tick >= 0 &&
			tick <= 4294967295 &&
			sd >= 0 &&
			pitchM > 0 &&
			Number.isInteger(side) &&
			side >= 1 &&
			side <= 1024 &&
			Number.isSafeInteger(limit) &&
			limit > 0,
		"tile parameters",
	);
	const tiles = new Map<string, Float64Array>();
	return {
		get resident() {
			return tiles.size;
		},
		read(x: number, z: number) {
			requireValue(
				[x, z].every(
					(i) =>
						Number.isSafeInteger(i) &&
						Number.isSafeInteger(i * side) &&
						Number.isSafeInteger(i * side + side - 1),
				),
				"tile index",
			);
			const key = x + "," + z;
			let data = tiles.get(key);
			if (data) tiles.delete(key);
			else {
				const packed = new Float64Array(6 + 2 * side * side);
				packed.set([kx, kz, mean, sd, a, b]);
				for (let i = 0; i < side * side; i++) {
					// host input: sample positions.
					packed[6 + 2 * i] = (x * side + (i % side)) * pitchM;
					// host input: sample positions.
					packed[7 + 2 * i] = (z * side + Math.floor(i / side)) * pitchM;
				}
				data = sampleField(packed);
				if (tiles.size === limit) tiles.delete(tiles.keys().next().value!);
			}
			tiles.set(key, data);
			return data.slice();
		},
		has(x: number, z: number) {
			return tiles.has(x + "," + z);
		},
	};
}

function fieldPoints(commands: readonly Value[]) {
	const points: number[] = [];
	for (const batch of commands) {
		if (!Array.isArray(batch) || batch.length % 2)
			throw RangeError("Expected coordinate pairs");
		for (const coordinate of batch) {
			if (typeof coordinate !== "number" || !Number.isFinite(coordinate))
				throw RangeError("Invalid coordinate");
			points.push(coordinate);
		}
	}
	return points;
}

/** Independent Fourier bands on a single clock. Restore with restoreApplication. */
export function spectralField(options: {
	id: string;
	unit: string;
	waveViscosityM2s?: number;
	seed: number;
	mean: number;
	bands: {
		stream: number;
		tauS: number;
		kxRadM: number;
		kzRadM: number;
		sd: number;
	}[];
}): Plugin {
	const config = structuredClone(options);
	const { id, unit, seed, mean, bands } = config;
	const nu = config.waveViscosityM2s;
	if (nu !== undefined) {
		requireValue(unit === "Pa", "wave pressure unit");
		positive(nu);
	}
	labels(id, unit);
	numbers(seed, mean);
	requireValue(Array.isArray(bands) && bands.length > 0, "field bands");
	const header = 6 + 7 * bands.length;
	const params = new Float64Array(header);
	params.set([seed, 0, 0, 0, mean, bands.length]);
	for (const [i, band] of bands.entries()) {
		const { stream, tauS, kxRadM, kzRadM, sd } = band;
		numbers(stream, tauS, kxRadM, kzRadM, sd);
		params.set([stream, tauS, kxRadM, kzRadM, sd], 6 + 7 * i);
	}
	return {
		id,
		revision: nu === undefined ? "field-spectrum-v1" : "pressure-spectrum-v1",
		phase: "loads",
		config: structuredClone(config),
		create(hz) {
			function sample(
				tick: number,
				prior: number[],
				points: number[],
				waves?: number[],
			) {
				const input = new Float64Array(header + points.length);
				input.set(params);
				input[1] = tick;
				input[3] = 1 / hz;
				for (let j = 0; j < prior.length; j += 2) {
					const start = 11 + 7 * (j / 2);
					input[start] = prior[j];
					input[start + 1] = prior[j + 1];
				}
				input.set(points, header);
				const out = fieldSpectrum(input);
				const split = 2 * bands.length;
				const field = {
					coefficients: Array.from(out.subarray(0, split)),
					values: Array.from(out.subarray(split)),
				};
				if (nu === undefined) return field;
				const packed = new Float64Array(2 + 9 * bands.length);
				packed.set([tick === 0 ? 0 : 1 / hz, nu]);
				for (const [j, band] of bands.entries()) {
					const offset = 12 * j;
					packed.set(
						[
							band.kxRadM,
							band.kzRadM,
							band.sd,
							out[2 * j],
							out[2 * j + 1],
							waves?.[offset] ?? 0,
							waves?.[offset + 1] ?? 0,
							waves?.[offset + 6] ?? 0,
							waves?.[offset + 7] ?? 0,
						],
						2 + 9 * j,
					);
				}
				return { ...field, waves: Array.from(spectralPressure(packed)) };
			}
			const initial = sample(0, [], []);
			return {
				initial,
				update({ tick, commands, previous }) {
					const prior = previous[id] as typeof initial;
					return sample(
						tick,
						prior.coefficients,
						fieldPoints(commands),
						"waves" in prior ? (prior.waves as number[]) : undefined,
					);
				},
			};
		},
	};
}

/** One prescribed Pa vector per tick, defaulting to zero. No mean mode. */
export function pressureWaves(options: {
	id: string;
	viscosityM2s: number;
	wavenumbersRadM: number[];
}): Plugin {
	const config = structuredClone(options);
	const { id, viscosityM2s, wavenumbersRadM: ks } = config;
	labels(id);
	positive(viscosityM2s);
	requireValue(Array.isArray(ks) && ks.length > 0, "pressure modes");
	for (const k of ks) numbers(k);
	return {
		id,
		revision: "pressure-waves-v1",
		phase: "integration",
		config: structuredClone(config),
		create(hz) {
			const rows = new Float64Array(2 + 4 * ks.length);
			rows.set([1 / hz, viscosityM2s]);
			for (const [i, k] of ks.entries()) rows[2 + 4 * i] = k;
			const initial = Array.from(pressureWaveBudget(rows));
			return {
				initial,
				update({ commands, previous }) {
					const forcing = commands.length ? commands[0] : [];
					requireValue(
						commands.length <= 1 &&
							Array.isArray(forcing) &&
							(!commands.length || forcing.length === ks.length),
						"pressure vector",
					);
					const prior = previous[id] as number[];
					for (let i = 0; i < ks.length; i++) {
						const p = commands.length ? forcing[i] : 0;
						numbers(p);
						rows[3 + 4 * i] = p;
						rows[4 + 4 * i] = prior[6 * i];
						rows[5 + 4 * i] = prior[6 * i + 1];
					}
					return Array.from(pressureWaveBudget(rows));
				},
			};
		},
	};
}
