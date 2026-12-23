import type { Plugin, Value } from "./application.js";
import {
	clothExposure,
	clothMoisture,
	createClothWorld,
	fabricValues,
	profileGravity,
	wrinklesRow,
} from "./shared.js";

type Vec = [number, number, number];
export type Fabric = "cotton" | "silk" | "denim" | "leather";
/** Order fixes the fabric index shared with Rust. */
const fabrics = ["cotton", "silk", "denim", "leather"];
export function fabricProfile(fabric: Fabric) {
	valid(fabrics.includes(fabric));
	const [
		kgPerM2,
		stretch,
		shear,
		bend,
		dampingPerS,
		friction,
		capacityKgPerKg,
	] = fabricValues(fabrics.indexOf(fabric));
	return {
		fabric,
		revision: 1,
		source: "PhysZ illustrative panel",
		calibrated: false,
		kgPerM2,
		stretch,
		shear,
		bend,
		dampingPerS,
		friction,
		capacityKgPerKg,
	};
}
type Exposure = { rainKg: number; heatJ: number };
export function moisture(
	fabric: Fabric,
	dryKg: number,
	retainedKg: number,
	temperatureC: number,
	load: Exposure,
) {
	valid(
		[dryKg, retainedKg, temperatureC, load.rainKg, load.heatJ].every(
			Number.isFinite,
		),
	);
	const [retained, absorbedKg, evaporatedKg, runoffKg, temperature, unusedJ] =
		clothMoisture(
			new Float64Array([
				fabricProfile(fabric).capacityKgPerKg,
				dryKg,
				retainedKg,
				temperatureC,
				load.rainKg,
				load.heatJ,
			]),
		);
	return {
		retainedKg: retained,
		absorbedKg,
		evaporatedKg,
		runoffKg,
		temperatureC: temperature,
		unusedJ,
	};
}
export function fireExposure(
	fabric: Fabric,
	fluxWPerM2: number,
	seconds: number,
) {
	valid(Number.isFinite(fluxWPerM2) && Number.isFinite(seconds));
	return {
		profile: fabricProfile(fabric),
		exposureJPerM2: clothExposure(new Float64Array([fluxWPerM2, seconds]))[0],
		ignition: "unsupported",
		damage: "unsupported",
	} as const;
}
export interface Pattern {
	/** Experimental end-of-substep sphere clearance for triangle interiors and edges. */
	projectSphereSurface?: boolean;
	/** Measure nonadjacent vertex-to-surface residuals at committed ticks. */
	measureSelfSurface?: boolean;
	/** Project free vertices against translating, fully pinned triangles. */
	sweepPinnedFaces?: boolean | "rounded";
	positions: Vec[];
	triangles: Vec[];
	pins: number[];
	seams: [number, number][];
	fabric: Fabric;
	gravityMps2: number;
	thicknessM: number;
	/** 1 to 16. Each takes four solver steps. */
	substeps: number;
}
export interface Pose {
	exposure?: Exposure;
	windMps: Vec | null;
	pins: Vec[];
	sphere: { center: Vec; radiusM: number } | null;
	/** Tapered capsules of a body, in the same order every tick. */
	limbs?: Limb[];
}
/** Radius runs linearly from `radiusM[0]` at `from` to `radiusM[1]` at `to`. */
export type Limb = {
	from: Vec;
	to: Vec;
	radiusM: [number, number];
};
function valid(ok: boolean): asserts ok {
	if (!ok) throw RangeError("Invalid fabric input");
}
function vec(v: Vec) {
	valid(Array.isArray(v) && v.length === 3 && v.every(Number.isFinite));
	valid(0 in v && 1 in v && 2 in v);
}
/** Pack without the coercion Float64Array applies to strings and null. */
function pack(...row: unknown[]) {
	valid(row.every(Number.isFinite));
	return new Float64Array(row as number[]);
}
function vectors(flat: ArrayLike<number>) {
	return Array.from(
		{ length: flat.length / 3 },
		(_, i): Vec => [flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]],
	);
}
export function panel(
	cols: number,
	rows: number,
	fabric: Fabric,
	spacingM = 0.09,
): Pattern {
	valid(
		Number.isInteger(cols) &&
			Number.isInteger(rows) &&
			cols >= 2 &&
			rows >= 2 &&
			cols * rows <= 4225 &&
			Number.isFinite(spacingM) &&
			spacingM > 0,
	);
	const positions: Vec[] = [],
		triangles: Vec[] = [];
	for (let j = 0; j < rows; j++)
		for (let i = 0; i < cols; i++) {
			const n = positions.length;
			// host input: rest layout of a rectangular panel.
			positions.push([(i - (cols - 1) / 2) * spacingM, 1.6 - j * spacingM, 0]);
			if (i && j)
				triangles.push([n - cols - 1, n - 1, n - cols], [n - cols, n - 1, n]);
		}
	return {
		positions,
		triangles,
		fabric,
		pins: [0, cols - 1],
		seams: [],
		gravityMps2: -profileGravity(new TextEncoder().encode("earth-vacuum@1"))!,
		thicknessM: 0.01,
		substeps: 3,
	};
}

// Two panels share a sewn centre line. Rest vertices remain distinct.
export function cape(fabric: Fabric): Pattern {
	const a = panel(7, 15, fabric);
	const b = panel(7, 15, fabric);
	const n = a.positions.length;
	for (const p of a.positions) p[0] -= 0.27;
	for (const p of b.positions) p[0] += 0.27;
	a.positions.push(...b.positions);
	for (const [x, y, z] of b.triangles) a.triangles.push([n + x, n + y, n + z]);
	a.pins = [0, n + 6];
	for (let j = 0; j < 15; j++) a.seams.push([7 * j + 6, n + 7 * j]);
	return a;
}
export function fabricSystem(input: Pattern): Plugin {
	const spec = structuredClone(input);
	valid(
		spec.projectSphereSurface === undefined ||
			typeof spec.projectSphereSurface === "boolean",
	);
	valid(
		spec.sweepPinnedFaces === undefined ||
			spec.sweepPinnedFaces === "rounded" ||
			typeof spec.sweepPinnedFaces === "boolean",
	);
	if (spec.sweepPinnedFaces) spec.measureSelfSurface = true;
	const { positions, triangles, pins, seams, fabric } = spec;
	valid(
		(spec.measureSelfSurface === undefined ||
			typeof spec.measureSelfSurface === "boolean") &&
			fabrics.includes(fabric) &&
			positions.length <= 4225 &&
			triangles.length <= 8192 &&
			seams.every((pair) => pair.length === 2),
	);
	positions.forEach(vec);
	triangles.forEach(vec);
	const pattern = pack(
		...fabricValues(fabrics.indexOf(fabric)),
		spec.gravityMps2,
		spec.thicknessM,
		spec.substeps,
		Number(!!spec.projectSphereSurface) +
			2 * Number(!!spec.measureSelfSurface) +
			4 * Number(!!spec.sweepPinnedFaces) +
			8 * Number(spec.sweepPinnedFaces === "rounded"),
		positions.length,
		triangles.length,
		pins.length,
		seams.length,
		...positions.flat(),
		...triangles.flat(),
		...pins,
		...seams.flat(),
	);
	function open() {
		try {
			return createClothWorld(pattern);
		} catch (error) {
			throw RangeError(String(error));
		}
	}
	const probe = open();
	spec.triangles = vectors(probe.triangles());
	probe.free();
	return {
		id: "cloth",
		phase: "deformation",
		revision: spec.projectSphereSurface
			? "27"
			: spec.sweepPinnedFaces === "rounded"
				? "26"
				: spec.sweepPinnedFaces
					? "25"
					: spec.measureSelfSurface
						? "24"
						: "23",
		config: {
			...structuredClone(spec),
			profile: fabricProfile(fabric),
			stepsPerSubstep: 4,
			predictor: "cloth-predict-v1",
			correction: "cloth-correct-v1",
			threads: "cloth-threads-v1",
		},
		create(hz) {
			valid(hz >= 30);
			const world = open();
			let airKnown = false;
			function snapshot() {
				const [
					dryKg,
					retainedKg,
					absorbedKg,
					evaporatedKg,
					runoffKg,
					temperatureC,
					unusedJ,
					maxStrain,
					pinErrorM,
					seamGapM,
					selfPenetrationM,
					selfSurfacePenetrationM,
					penetrationM,
					surfacePenetrationM,
					selfSurfaceOverlapSeconds,
					surfaceOverlapSeconds,
					sphereOverlapSeconds,
					selfOverlapSeconds,
					overlapSeconds,
				] = world.summary();
				return {
					positions: vectors(world.positions()),
					dryKg,
					water: {
						retainedKg,
						absorbedKg,
						evaporatedKg,
						runoffKg,
						temperatureC,
						unusedJ,
					},
					wetKg: world.wet_kg(),
					maxStrain,
					pinErrorM,
					seamGapM,
					selfPenetrationM,
					...(spec.measureSelfSurface
						? { selfSurfacePenetrationM, selfSurfaceOverlapSeconds }
						: {}),
					penetrationM,
					surfacePenetrationM,
					surfaceOverlapSeconds,
					sphereOverlapSeconds,
					selfOverlapSeconds,
					overlapSeconds,
					airKnown,
				};
			}
			return {
				// One checked copy per tick instead of a clone and a check.
				shareUnchanged: true,
				initial: snapshot(),
				update({ commands, dt }) {
					for (const command of commands) {
						const {
							windMps,
							pins,
							sphere,
							exposure,
							limbs = [],
						} = command as unknown as Pose;
						pins.forEach(vec);
						if (windMps !== null) vec(windMps);
						if (sphere !== null) vec(sphere.center);
						const row = pack(
							Number(windMps !== null),
							...(windMps ?? [0, 0, 0]),
							Number(sphere !== null),
							...(sphere ? [...sphere.center, sphere.radiusM] : [0, 0, 0, 0]),
							exposure ? exposure.rainKg : 0,
							exposure ? exposure.heatJ : 0,
							...pins.flat(),
						);
						for (const { from, to, radiusM } of limbs) {
							vec(from);
							vec(to);
							valid(radiusM.length === 2);
						}
						const body = pack(
							...limbs.flatMap(({ from, to, radiusM: [a, b] }) => [
								...from,
								a,
								...to,
								b,
							]),
						);
						try {
							world.limbs(body);
							world.stage(row);
						} catch (error) {
							throw RangeError(String(error));
						}
						airKnown = windMps !== null;
					}
					world.step(dt);
					return snapshot();
				},
				dispose() {
					world.free();
				},
			};
		},
	};
}
/** Wrinkles smaller than the mesh of a cloth, from the length its cells lost. `uv`
 * places each rest vertex in the texture. The returned function takes committed
 * positions and gives two values per vertex: the steepest slope of the wrinkles
 * (0 to 1) times the cosine and the sine of twice the angle across their crests.
 * They hold for one sine wave of any length. The renderer chooses the length. */
export function wrinkles(
	rest: readonly (readonly number[])[],
	uv: readonly (readonly number[])[],
	triangles: readonly (readonly number[])[],
) {
	valid(rest.length === uv.length);
	const row = pack(
		rest.length,
		...rest.flatMap((at, i) => [...at, ...uv[i], ...at]),
		...triangles.flat(),
	);
	valid(row.length === 1 + 8 * rest.length + 3 * triangles.length);
	return (positions: readonly (readonly number[])[]): Float64Array => {
		valid(positions.length === rest.length);
		for (const [i, at] of positions.entries()) row.set(at, 6 + 8 * i);
		return wrinklesRow(row);
	};
}
export function fabricPose(pose: Pose): Value {
	return { ...pose };
}
