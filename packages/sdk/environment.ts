import type { ObservationRule, Plugin, Value } from "./application.js";
import { assessScene } from "./scene.js";
import {
	erosionStep,
	fieldSpectrum,
	fieldStep,
	observedElevation,
	pressureWaveBudget,
	rainArrivals,
	rainSpectrum,
	runoffStep,
	sampleField,
	soilStep,
	solveBasin,
	spectralPressure,
	stillRain,
	storageBalance,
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
export function waterBalance(b: Budget) {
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
		return { missing, finalM3: null, residualM3: null, changeM3: null };
	const [finalM3, changeM3] = storageBalance(
		new Float64Array([
			b.areaM2,
			b.initialM3,
			b.rainMm!,
			b.upstreamM3!,
			b.runoffM3!,
			b.infiltrationM3!,
			b.evaporationM3!,
		]),
	);
	return {
		missing,
		finalM3,
		changeM3,
		residualM3:
			b.observedEndM3 === undefined ? null : finalM3 - b.observedEndM3,
	};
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
	const balance = waterBalance(b);
	labels(bank.datum);
	numbers(bank.elevationM);
	if (bed) {
		labels(bed.datum);
		numbers(bed.elevationM);
	}
	const level =
		bed && bank.datum === bed.datum && balance.finalM3 !== null
			? bed.elevationM + balance.finalM3 / b.areaM2
			: null;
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
	numbers(energyJ);
	const snow = Math.min(s.snowKg, Math.max(0, energyJ / fusionJPerKg));
	const ice = Math.max(
		-s.waterKg,
		Math.min(s.iceKg, energyJ / fusionJPerKg - snow),
	);
	const waterKg = s.waterKg + (snow + ice);
	const remainingJ = energyJ - (snow + ice) * fusionJPerKg;
	numbers(waterKg, s.iceKg - ice, remainingJ);
	return { waterKg, snowKg: s.snowKg - snow, iceKg: s.iceKg - ice, remainingJ };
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
	let through = period.startS,
		mm = 0,
		gap = false;
	const sources: string[] = [];
	for (const row of [...observations].sort((a, b) => a.startS - b.startS)) {
		interval(row);
		labels(row.source);
		positive(row.value);
		requireValue(
			row.kind === "rateMmPerHour" || row.kind === "totalMm",
			"precipitation unit",
		);
		if (
			!matching(period, row) ||
			row.endS <= period.startS ||
			row.startS >= period.endS
		)
			continue;
		const start = Math.max(period.startS, row.startS),
			end = Math.min(period.endS, row.endS);
		requireValue(start >= through, "overlapping precipitation");
		if (start > through) gap = true;
		if (row.kind === "totalMm")
			requireValue(
				start === row.startS && end === row.endS,
				"partial accumulated total",
			);
		mm +=
			row.kind === "totalMm" ? row.value : (row.value * (end - start)) / 3600;
		through = end;
		sources.push(row.source);
	}
	positive(mm);
	return { mm: gap || through !== period.endS ? null : mm, sources };
}

export type Weather = Interval & {
	source: string;
	windMps: number | null;
	windFromDeg: number | null;
	temperatureC: number | null;
	humidityPct: number | null;
	visibilityM: number | null;
};
export function weather(period: Interval, observations: readonly Weather[]) {
	interval(period);
	const matches = observations.filter((o) => {
		interval(o);
		labels(o.source);
		for (const [v, min, max] of [
			[o.windMps, 0, Infinity],
			[o.windFromDeg, 0, 360],
			[o.temperatureC, -273.15, Infinity],
			[o.humidityPct, 0, 100],
			[o.visibilityM, 0, Infinity],
		] as const) {
			if (v !== null)
				requireValue(
					Number.isFinite(v) && v >= min && v <= max,
					"weather measurement",
				);
		}
		return (
			matching(period, o) && o.startS < period.endS && o.endS > period.startS
		);
	});
	matches.sort((a, b) => a.startS - b.startS);
	function resolve(
		k:
			| "temperatureC"
			| "windMps"
			| "windFromDeg"
			| "humidityPct"
			| "visibilityM",
	) {
		const evidence = matches.flatMap((o) =>
			o[k] === null
				? []
				: [
						{
							value: o[k],
							source: o.source,
							startS: Math.max(period.startS, o.startS),
							endS: Math.min(period.endS, o.endS),
						},
					],
		);
		let through = period.startS,
			covering: number | null = null,
			conflict = false;
		const gaps = [];
		const values = new Set<number>();
		for (const row of evidence) {
			const value = k === "windFromDeg" && row.value === 360 ? 0 : row.value;
			values.add(value);
			if (row.startS > through)
				gaps.push({ startS: through, endS: row.startS });
			if (row.startS < through && value !== covering) conflict = true;
			if (row.endS > through) {
				through = row.endS;
				covering = value;
			}
		}
		if (through < period.endS)
			gaps.push({ startS: through, endS: period.endS });
		return {
			value: !gaps.length && values.size === 1 ? covering : null,
			conflict,
			gaps,
			evidence,
		};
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
	return distanceM <= visibilityM;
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
			numbers(value);
			requireValue(value >= -273.15, "temperature");
			values.push(value);
		}
	}
	values.sort((a, b) => a - b);
	function quantile(p: number) {
		const rank = (values.length - 1) * p;
		const i = Math.floor(rank);
		return values[i] + (values[Math.ceil(rank)] - values[i]) * (rank - i);
	}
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
		profile: values.length
			? { ...identity, lowerC: quantile(lower), upperC: quantile(upper) }
			: null,
	};
}

export function climate(
	scope: Region & { source?: string },
	profiles: readonly Climate[],
	temperatureC: number | null,
) {
	region(scope);
	if (scope.source !== undefined) labels(scope.source);
	if (temperatureC !== null) {
		numbers(temperatureC);
		requireValue(temperatureC >= -273.15, "temperature");
	}
	const matches = profiles.filter((p) => {
		region(p);
		labels(p.source);
		numbers(p.lowerC, p.upperC);
		requireValue(p.lowerC >= -273.15 && p.lowerC <= p.upperC, "climate range");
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
				: temperatureC < p.lowerC || temperatureC > p.upperC,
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
	function state(volumeM3: number) {
		const surfaceM = bedM + volumeM3 / areaM2;
		numbers(surfaceM);
		return { volumeM3, surfaceM, datum };
	}
	const initial = state(initialM3);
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
					const prior = previous[id] as ReturnType<typeof state>;
					const result = waterBalance({
						...budget,
						rainMm,
						areaM2,
						initialM3: prior.volumeM3,
					});
					requireValue(
						result.finalM3 !== null,
						"incomplete interval: " + result.missing.join(", "),
					);
					return state(result.finalM3);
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
	fieldSpectrum,
	fieldStep,
	guidedBedStep,
	pressureWaveBudget,
	pressureWaveStep,
	rainArrivals,
	rippleProfile,
	wavesStep,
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
	const capacity = areaM2 * depthM * porosity;
	requireValue(
		areaM2 > 0 &&
			depthM > 0 &&
			porosity <= 1 &&
			Number.isFinite(capacity) &&
			initialPoreM3 <= capacity,
		"soil capacity",
	);
	const initial = {
		filmM3: 0,
		poreM3: initialPoreM3,
		saturation: capacity ? initialPoreM3 / capacity : 0,
		rechargeM3: 0,
		evaporatedM3: 0,
		infiltratedM3: 0,
	};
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
				const [
					filmM3,
					poreM3,
					infiltratedM3,
					rechargeM3,
					evaporatedM3,
					saturation,
				] = soilStep(
					new Float64Array([
						areaM2,
						depthM,
						porosity,
						prior.filmM3,
						prior.poreM3,
						(rain * areaM2) / 1000,
						intakeMps,
						drainMps,
						evaporationMps * areaM2 * dt,
						dt,
					]),
				);
				return {
					filmM3,
					poreM3,
					saturation,
					rechargeM3: prior.rechargeM3 + rechargeM3,
					evaporatedM3: prior.evaporatedM3 + evaporatedM3,
					infiltratedM3: prior.infiltratedM3 + infiltratedM3,
				};
			},
		}),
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
			widthM * lengthM === lakeAreaM2 &&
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
	function incoming(volumeM3: number): Record<string, Record<string, number>> {
		if (receiver?.stillAir === undefined) return {};
		const air = receiver.stillAir;
		numbers(air.liquidKgM3);
		let result: Float64Array;
		if ("bins" in air) {
			requireValue(
				Array.isArray(air.bins) && !("diameterMm" in air),
				"rain bins",
			);
			const data = new Float64Array(2 + 2 * air.bins.length);
			data.set([air.liquidKgM3, volumeM3]);
			for (const [i, bin] of air.bins.entries()) {
				numbers(bin.diameterMm, bin.relativeCount);
				data.set([bin.diameterMm, bin.relativeCount], 2 + 2 * i);
			}
			result = rainSpectrum(data);
		} else {
			numbers(air.diameterMm);
			result = stillRain(
				new Float64Array([air.diameterMm, air.liquidKgM3, volumeM3]),
			);
		}
		const [speedMps, equivalentDrops, downwardKgMps, energyJ] = result;
		return {
			incomingRain: { speedMps, equivalentDrops, downwardKgMps, energyJ },
		};
	}
	const initial = {
		...incoming(0),
		...(receiver && { arrivals: [0, 0] }),
		...(material && {
			masses: bedM.flatMap(() => [material.availableKgPerCell, 0]),
			exportedKg: 0,
			detachedKg: 0,
			depositedKg: 0,
		}),
		cells: bedM.flatMap((z) => [z, 0, 0]),
		volumeM3: initialLakeM3,
		surfaceM: lakeBedM + initialLakeM3 / lakeAreaM2,
		saturation: 0,
		filmM3: 0,
		outletM3: 0,
		rechargeM3: 0,
		evaporatedM3: 0,
	};
	numbers(initial.surfaceM);
	return {
		id,
		revision: material ? "erosion-v1" : "hillside-v1",
		phase: "integration",
		config: { ...config, bedM: [...bedM] },
		create: () => ({
			initial,
			update({ commands, previous, dt, tick }) {
				const rainMm = commands[0];
				if (commands.length !== 1 || typeof rainMm !== "number")
					throw RangeError("Expected a single rainfall depth");
				const prior = previous[id] as typeof initial;
				const data = new Float64Array(11 + prior.cells.length);
				data.set([
					columns,
					pitchM,
					dt,
					roughness,
					prior.surfaceM,
					rainMm / 1000,
					depthM,
					porosity,
					intakeMps,
					drainMps,
					evaporationMps,
				]);
				data.set(prior.cells, 11);
				let result: Float64Array;
				let sediment = {};
				if (material) {
					const packed = new Float64Array(15 + 5 * bedM.length);
					packed.set([
						material.criticalPa,
						material.erodibilitySpM,
						material.densityKgM3,
						material.capacityKgM3,
					]);
					packed.set(data.subarray(0, 11), 4);
					for (let i = 0; i < bedM.length; i++) {
						packed.set(data.subarray(11 + 3 * i, 14 + 3 * i), 15 + 5 * i);
						packed[18 + 5 * i] = prior.masses![2 * i];
						packed[19 + 5 * i] = prior.masses![2 * i + 1];
					}
					const out = erosionStep(packed);
					const offset = 4 + prior.cells.length;
					result = out.subarray(0, offset);
					sediment = {
						masses: Array.from(out.subarray(offset + 3)),
						exportedKg: prior.exportedKg! + out[offset],
						detachedKg: prior.detachedKg! + out[offset + 1],
						depositedKg: prior.depositedKg! + out[offset + 2],
					};
				} else result = runoffStep(data);
				const [outletM3, recharge, evaporation, saturation] = result;
				const [volumeM3] = storageBalance(
					new Float64Array([
						lakeAreaM2,
						prior.volumeM3,
						rainMm,
						outletM3,
						0,
						0,
						0,
					]),
				);
				const surfaceM = lakeBedM + volumeM3 / lakeAreaM2;
				let samples = {};
				if (receiver) {
					// The outlet is already in storage. Only direct precipitation produces arrivals.
					const [direct] = storageBalance(
						new Float64Array([lakeAreaM2, 0, rainMm, 0, 0, 0, 0]),
					);
					const {
						seed,
						receiver: id,
						budget,
						xM,
						zM,
						widthM,
						lengthM,
					} = receiver;
					samples = {
						...incoming(direct),
						arrivals: Array.from(
							rainArrivals(
								new Float64Array([
									seed,
									id,
									tick,
									dt,
									xM,
									zM,
									widthM,
									lengthM,
									surfaceM,
									direct,
									budget,
								]),
							),
						),
					};
				}
				const cells = Array.from(result.subarray(4));
				let filmM3 = 0;
				for (let i = 1; i < cells.length; i += 3) filmM3 += cells[i];
				return {
					...sediment,
					...samples,
					cells,
					volumeM3,
					surfaceM,
					saturation,
					filmM3,
					outletM3,
					rechargeM3: prior.rechargeM3 + recharge,
					evaporatedM3: prior.evaporatedM3 + evaporation,
				};
			},
		}),
	};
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
					packed[6 + 2 * i] = (x * side + (i % side)) * pitchM;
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
