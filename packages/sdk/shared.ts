import { bytes } from "./linkbytes.js";
import {
	apply_energy,
	arrivals,
	basin,
	bed_floor,
	blaze,
	breeze,
	ClothWorld,
	CommandTimeline,
	canopy_shares,
	canopy_stem,
	canopy_sway,
	cloth_endpoint_batch,
	cloth_exposure,
	cloth_fabric,
	cloth_face_batch,
	cloth_faces,
	cloth_mass,
	cloth_moisture,
	cloth_predict,
	cloth_project,
	cloth_reach,
	cloth_velocity,
	contact_planes,
	contact_step,
	contact_step_accelerated,
	dispatch,
	drench,
	entity_providers,
	erosion,
	face_sweep,
	field,
	field_sample,
	field_spectrum,
	flame,
	flight_batch,
	flight_step,
	forcing,
	friction,
	gloss,
	guided_bed,
	haze,
	hearth,
	hillside,
	hydrostatic,
	incandescence,
	initSync,
	jet,
	landscape,
	law,
	MotionBuffer,
	mass_properties,
	material,
	measurement,
	melt,
	motion_pairs,
	observed_elevation,
	observed_transition,
	overtopping,
	ParcelLedger,
	ProviderPipeline,
	patch,
	patter,
	periodic_pressure,
	plunge,
	pour,
	pressure,
	pressure_budget,
	profile_gravity,
	quantiles,
	rain_spectrum,
	rainfall,
	registry_edit,
	replay_frames,
	resolve_weather,
	rinse,
	ripple,
	route_regions,
	runoff,
	schedule,
	shifted_contact_planes,
	slope_balance,
	soil_step,
	solar_tick,
	sound,
	sound_conditions,
	spectral_pressure,
	sphere_pairs,
	splash,
	steam,
	still_rain,
	storage_balance,
	surface_depth,
	sweep_radius,
	sweep_sphere,
	thermal_pair,
	thermal_properties,
	translating_face,
	translating_triangle,
	valid_padding,
	valid_sand,
	wake_regions,
	waves,
	wetness,
	wind_waves,
	within,
	wrinkles,
} from "./links.js";

initSync({ module: Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)) });
// Keep generated WASM declarations out of the ES2022 consumer API.
export const entityProviders: (
	role: number,
	capabilities: number,
) => number | undefined = entity_providers;
export const bedFloor: (mm: number, radius: number) => number | undefined =
	bed_floor;
export const profileGravity: (profile: Uint8Array) => number | undefined =
	profile_gravity;
export const flightStep: (
	state: Float64Array,
	acceleration: number,
	hz: number,
) => void = flight_step;
function propertyCode(code: number) {
	if (!Number.isInteger(code) || code < 0 || code > 0xffffffff)
		throw RangeError("Expected unsigned property code");
	return code;
}
export function massProperties(
	shape: number,
	x: number,
	y: number,
	z: number,
	source: number,
	value: number,
	spin: boolean,
): Float64Array {
	if (typeof spin !== "boolean" || ![x, y, z, value].every(Number.isFinite))
		throw RangeError("Invalid solid properties");
	return mass_properties(
		propertyCode(shape),
		x,
		y,
		z,
		propertyCode(source),
		value,
		spin,
	);
}
export function thermalProperties(
	unit: number,
	t: number,
	source: number,
	value: number,
	mass: number,
): Float64Array {
	if (![t, value, mass].every(Number.isFinite))
		throw RangeError("Invalid thermal properties");
	return thermal_properties(
		propertyCode(unit),
		t,
		propertyCode(source),
		value,
		mass,
	);
}
export const thermalPair: (
	a: number,
	b: number,
	ca: number,
	cb: number,
	g: number,
	hz: number,
) => Float64Array = thermal_pair;
export const dispatchPlan: (
	hz: number,
	limit: number,
	fraction: number,
	seconds: number,
) => Float64Array = dispatch;
export function providerOrder(count: number, graph: Uint8Array): Uint32Array {
	if (
		!Number.isInteger(count) ||
		count < 1 ||
		count > 256 ||
		graph.length !== count * (count + 1)
	)
		throw RangeError("Invalid provider graph dimensions");
	return schedule(count, graph);
}

export const registryEdit: (serial: number, words: Uint32Array) => Uint32Array =
	registry_edit;

export const contactStep: (
	data: Float64Array,
	hz: number,
	maxPairs: number,
	accelerationY?: number,
) => void = (data, hz, maxPairs, accelerationY = 0) =>
	accelerationY === 0
		? contact_step(data, hz, maxPairs)
		: contact_step_accelerated(data, hz, maxPairs, accelerationY);
export const flightBatch: (data: Float64Array, hz: number) => void =
	flight_batch;

export function motionPairs(
	data: Float64Array,
	hz: number,
	limit: number,
): Uint32Array {
	if (!Number.isInteger(limit) || limit < 0 || limit > 0x7fffffff)
		throw RangeError("Invalid pair budget");
	return motion_pairs(data, hz, limit);
}

export const routeRegions: (words: Uint32Array) => Uint32Array = route_regions;

export const wakeRegions: (words: Uint32Array) => Uint32Array = wake_regions;

export const spherePairs: (data: Float64Array, limit: number) => Uint32Array =
	sphere_pairs;

export const sweepSphere: (
	x: number,
	y: number,
	z: number,
	u: number,
	v: number,
	w: number,
	r: number,
) => Float64Array = sweep_sphere;
export const sweepRadius: (row: Float64Array) => Float64Array = sweep_radius;
export const contactFriction: (row: Float64Array) => Float64Array = friction;
export const clothFaces: (row: Uint32Array) => Uint32Array = cloth_faces;
export const clothMass: (row: Float64Array) => Float64Array = cloth_mass;
export const clothExposure: (row: Float64Array) => Float64Array =
	cloth_exposure;
export const clothMoisture: (row: Float64Array) => Float64Array =
	cloth_moisture;
export const createClothWorld: (pattern: Float64Array) => {
	stage(pose: Float64Array): void;
	limbs(rows: Float64Array): void;
	step(seconds: number): void;
	positions(): Float64Array;
	triangles(): Uint32Array;
	summary(): Float64Array;
	wet_kg(): number;
	free(): void;
} = ClothWorld.create;
export const clothPredict: (row: Float64Array) => Float64Array = cloth_predict;
export const clothReach: (row: Float64Array) => Float64Array = cloth_reach;
export const clothVelocity: (row: Float64Array) => Float64Array =
	cloth_velocity;
export const clothProject: (row: Float64Array) => Float64Array = cloth_project;
export const shiftedContactPlanes: (input: Float64Array) => Float64Array =
	shifted_contact_planes;
export const contactPlanes: (input: Float64Array) => Float64Array =
	contact_planes;
export const translatingTriangle: (row: Float64Array) => Float64Array =
	translating_triangle;
export const translatingFace: (row: Float64Array) => Float64Array =
	translating_face;
export const surfaceDepth: (row: Float64Array) => number = surface_depth;
export const clothEndpointBatch: (input: Float64Array) => Float64Array =
	cloth_endpoint_batch;
export const clothFaceBatch: (input: Float64Array) => Float64Array =
	cloth_face_batch;
export const faceSweep: (row: Float64Array) => Float64Array = face_sweep;

export function observedElevation(
	surface: number,
	level: number,
	tolerance: number,
) {
	const code = observed_elevation(surface, level, tolerance);
	return code < 0 ? null : code === 1;
}
export function observedTransition(
	before: boolean | null,
	after: boolean | null,
) {
	const edge = observed_transition(
		before === null ? -1 : Number(before),
		after === null ? -1 : Number(after),
	);
	return edge === 0 ? null : edge === 1 ? "enter" : "exit";
}
/** Rust reports rejected input as text. Hosts expect a RangeError. */
const checked =
	(kernel: (input: Float64Array) => Float64Array) =>
	(...input: (number | readonly number[])[] | [Float64Array]): Float64Array => {
		try {
			const [row] = input;
			return kernel(
				row instanceof Float64Array
					? row
					: new Float64Array((input as (number | readonly number[])[]).flat()),
			);
		} catch (error) {
			if (typeof error !== "string") throw error;
			throw RangeError(error);
		}
	};
export const storageBalance = (input: Float64Array) =>
	checked(storage_balance)(Array.from(input));
// Packed rows of the interval, soil and evidence kernels are listed in physz.h.
export const basinStep = checked(basin);
export const meltStep = checked(melt);
export const patchStep = checked(patch);
export const hillsideStep = checked(hillside);
export const forcingStep = checked(forcing);
export const landscapeStep = checked(landscape);
/** Still wind modes for a 6 m tile: seed, pair count, heading x and z. */
export const breezeModes = checked(breeze);
/** As wavesStep, with wind along x and along z after the depth. */
export const windWavesStep = checked(wind_waves);
export const flameRow = checked(flame);
export const steamRow = checked(steam);
export const hearthRow = checked(hearth);
export const blazeRow = checked(blaze);
export const jetRow = checked(jet);
export const rinseRow = checked(rinse);
export const patterRow = checked(patter);
export const glossRow = checked(gloss);
export const hazeRow = checked(haze);
export const incandescenceRow = checked(incandescence);
export const pourRow = checked(pour);
export const drenchRow = checked(drench);
export const wrinklesRow = checked(wrinkles);
export const wetnessRow = checked(wetness);
export const splashRow = checked(splash);
export const plungeRow = checked(plunge);
export const rainDepth = checked(rainfall);
export const resolveWeather = checked(resolve_weather);
export const rankQuantiles = checked(quantiles);
export const validMeasurement: (kind: number, value: number) => boolean =
	measurement;
export const withinRange: (
	value: number,
	low: number,
	high: number,
) => boolean | undefined = within;
export const judgeOvertopping: (
	input: Float64Array,
) => Uint32Array | undefined = overtopping;
export const judgeSound: (
	model: number,
	yes: number,
	no: number,
) => Uint32Array | undefined = sound;
export const soundConditions: (model: number) => number = sound_conditions;
/** Coefficients of an exact Rust profile such as loose@1. */
export function materialProfile(key: string): Float64Array {
	const values = material(new TextEncoder().encode(key));
	if (!values) throw Error("Unknown material " + key);
	return values;
}
/** A law or a set of numbers for a picture, by name. `laws.rs` lists them. */
export function physicalLaw(
	name: string,
	...input: (number | readonly number[])[]
): Float64Array {
	const values = law(
		new TextEncoder().encode(name),
		new Float64Array(input.flat()),
	);
	if (!values) throw RangeError(`Unknown law ${name} or invalid input`);
	return values;
}
export function fabricValues(index: number): Float64Array {
	const values = cloth_fabric(index);
	if (!values) throw RangeError("Unknown fabric");
	return values;
}
export const solveBasin: (input: Float64Array) => Float64Array = hydrostatic;

export const createTimeline: () => {
	enqueue(tick: number): boolean;
	due(): Uint32Array;
	commit(tick: number, count: number): boolean;
	free(): void;
} = () => CommandTimeline.empty();

/** Rust decides when a tick starts, finishes and commits. The host stages data. */
export const createPipeline: (
	count: number,
	graph: Uint8Array,
) => {
	enqueue(tick: number): boolean;
	begin(): Uint32Array | undefined;
	emit(): boolean;
	complete(provider: number): boolean;
	commit(): boolean;
	abort(retry: boolean): boolean;
	/** Committed tick, commands and events, then 0 idle, 1 running, 2 stopped. */
	status(): Float64Array;
	free(): void;
} = (count, graph) => ProviderPipeline.create(count, graph);

export function replayFrames(
	ticks: number,
	host: { frame(tick: number): boolean },
): number {
	if (!Number.isInteger(ticks) || ticks < 0 || ticks > 0xffffffff)
		throw RangeError("Invalid tick count");
	return replay_frames(ticks, host);
}

export interface MotionState {
	checkpoint(tick: number): Float64Array;
	split(tick: number, words: Uint32Array): MotionState;
	pairs(rows: Float64Array | undefined): Float64Array;
	stage_beds(
		rows: Float64Array | undefined,
		hz: number,
		beds: Float64Array,
	): Float64Array;
	stage(rows: Float64Array | undefined, hz: number): Float64Array;
	commit(): boolean;
	free(): void;
}
export const createMotion: () => MotionState = () => MotionBuffer.empty();

/** Transfer a committed buffer. A synchronous posting error leaves the sender live. */
export function sendMotion(
	buffer: MotionState,
	tick: number,
	port: { postMessage(value: ArrayBuffer, transfer: ArrayBuffer[]): void },
) {
	const data = buffer.checkpoint(tick).buffer as ArrayBuffer;
	port.postMessage(data, [data]);
	if (data.byteLength !== 0) throw Error("Motion buffer was not transferred");
	buffer.free();
}

/** Accept a dedicated transfer once. A rejected packet remains available for retry. */
export function receiveMotion(data: ArrayBuffer, tick: number): MotionState {
	if (
		!(data instanceof ArrayBuffer) ||
		data.byteLength < 32 ||
		data.byteLength % 8
	)
		throw RangeError("Invalid motion packet");
	const result = MotionBuffer.restore(tick, new Float64Array(data));
	try {
		structuredClone(data, { transfer: [data] });
		return result;
	} catch (error) {
		result.free();
		throw error;
	}
}

export function createParcelLedger(initial: BigInt64Array) {
	const ledger = ParcelLedger.create(initial);
	function id(value: bigint) {
		if (typeof value !== "bigint" || value <= 0n || value > 0x7fffffffffffffffn)
			throw RangeError("Invalid parcel ID");
		return value;
	}
	return {
		counts() {
			const words = ledger.counts();
			const total = (i: number) => words[i] | (words[i + 1] << 64n);
			return Object.freeze({
				bodies: total(0),
				droplets: total(2),
				particles: total(4),
				meshElements: total(6),
				cells: total(8),
			});
		},
		read(parcel: bigint): BigInt64Array {
			return ledger.read(id(parcel));
		},
		slide(ids: BigInt64Array, plane: Float64Array, hz: number): BigInt64Array {
			return ledger.slide(ids, plane, hz);
		},
		detach(ids: BigInt64Array, factor: number): BigInt64Array {
			return ledger.detach(ids, factor);
		},
		loweredBed(
			parcel: bigint,
			bed: bigint,
			area: number,
			density: number,
			depth: number,
		) {
			if (typeof bed !== "bigint" || BigInt.asIntN(64, bed) !== bed)
				throw RangeError("Invalid bed elevation");
			return ledger.lowered_bed(id(parcel), bed, area, density, depth);
		},
		porePressure(ids: BigInt64Array, params: Float64Array): number {
			return ledger.pore_pressure(ids, params);
		},
		manning(ids: BigInt64Array, geometry: Float64Array, hz: number): bigint {
			return ledger.manning(ids, geometry, hz);
		},
		catchment(words: BigInt64Array): BigInt64Array {
			return ledger.catchment(words);
		},
		canopy(
			words: BigInt64Array,
			hz: number,
			density: number,
			area: number,
			crowns = new Float64Array(0),
		): BigInt64Array {
			return ledger.canopy(words, hz, density, area, crowns);
		},
		regional(config: BigInt64Array, samples?: BigInt64Array): BigInt64Array {
			return ledger.regional(config, samples);
		},
		route(ids: BigInt64Array, geometry: Float64Array): BigInt64Array {
			return ledger.route(ids, geometry);
		},
		basin(
			parcel: bigint,
			owner: bigint,
			geometry: Float64Array,
		): BigInt64Array {
			return ledger.basin(id(parcel), id(owner), geometry);
		},
		commit: (words: BigInt64Array): BigInt64Array => ledger.commit(words),
		free: () => ledger.free(),
	};
}
export const solarTick: (
	input: Float64Array,
	heights: Float64Array,
	hz: number,
	automatic: boolean,
) => Float64Array = solar_tick;
export const applyEnergy: (
	k: number,
	capacity: number,
	joules: number,
) => number = apply_energy;
export const canopyShares: (
	trees: BigInt64Array,
	totals: BigInt64Array,
) => BigInt64Array = canopy_shares;
export const canopyStem: (
	material: Float64Array,
	impulse: BigInt64Array,
	hz: number,
) => Float64Array = canopy_stem;
export const canopySway: (
	state: Float64Array,
	target: Float64Array,
	height: number,
	frequency: number,
	damping: number,
	hz: number,
) => Float64Array = canopy_sway;
export const slopeBalance: (values: Float64Array) => Float64Array =
	slope_balance;

export const validSand: (
	r: number,
	f: number,
	rolling: number,
	stopping: number,
) => boolean = valid_sand;
export const validPadding: (spring: number, damping: number) => boolean =
	valid_padding;

export const guidedBedStep: (input: Float64Array) => Float64Array = guided_bed;

export const soilStep: (input: Float64Array) => Float64Array = soil_step;

export const runoffStep: (input: Float64Array) => Float64Array = runoff;

export const erosionStep: (input: Float64Array) => Float64Array = erosion;
export const wavesStep: (input: Float64Array) => Float64Array = waves;
/** Per mode: height, speed, initial and final energy, work, signed remainder (J/m²). */
export const pressureWaveBudget: (input: Float64Array) => Float64Array =
	pressure_budget;
export const pressureWaveStep: (input: Float64Array) => Float64Array = pressure;
export const rainSpectrum: (input: Float64Array) => Float64Array =
	rain_spectrum;
export const stillRain: (input: Float64Array) => Float64Array = still_rain;
export const rainArrivals: (input: Float64Array) => Float64Array = arrivals;
export const rippleProfile: (input: Float64Array) => Float64Array = ripple;
export const fieldSpectrum: (input: Float64Array) => Float64Array =
	field_spectrum;
export const fieldStep: (input: Float64Array) => Float64Array = field;
export const sampleField: (input: Float64Array) => Float64Array = field_sample;

export const spectralPressure: (input: Float64Array) => Float64Array =
	spectral_pressure;

export const periodicPressure: (input: Float64Array) => Float64Array =
	periodic_pressure;
