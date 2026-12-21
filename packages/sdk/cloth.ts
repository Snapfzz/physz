import type { Plugin, Value } from "./application.js";
import {
	clothEndpointBatch,
	clothExposure,
	clothFaceBatch,
	clothMass,
	clothMoisture,
	clothProject,
	contactFriction,
	shiftedContactPlanes,
	surfaceDepth,
	sweepRadius,
	sweepSphere,
	translatingFace,
	translatingTriangle,
} from "./shared.js";

type Vec = [number, number, number];
export type Fabric = "cotton" | "silk" | "denim" | "leather";
const profiles = {
	cotton: [0.18, 0.84, 0.5, 0.09, 1.4, 0.4, 0.65],
	silk: [0.08, 0.72, 0.42, 0.035, 0.9, 0.24, 0.3],
	denim: [0.42, 0.92, 0.7, 0.22, 1.8, 0.52, 0.8],
	leather: [0.8, 0.96, 0.76, 0.38, 2.1, 0.61, 0.18],
} as const;
export function fabricProfile(fabric: Fabric) {
	valid(Object.hasOwn(profiles, fabric));
	const [
		kgPerM2,
		stretch,
		shear,
		bend,
		dampingPerS,
		friction,
		capacityKgPerKg,
	] = profiles[fabric];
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
	substeps: number;
}
export interface Pose {
	exposure?: Exposure;
	windMps: Vec | null;
	pins: Vec[];
	sphere: { center: Vec; radiusM: number } | null;
}
function valid(ok: boolean): asserts ok {
	if (!ok) throw RangeError("Invalid fabric input");
}
function vec(v: Vec) {
	valid(Array.isArray(v) && v.length === 3 && v.every(Number.isFinite));
	valid(0 in v && 1 in v && 2 in v);
}
function sub(a: Vec, b: Vec): Vec {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function length(v: Vec) {
	return Math.hypot(...v);
}
function add(a: Vec, v: Vec, t: number) {
	for (let k = 0; k < 3; k++) a[k] += v[k] * t;
}
function sweep(start: Vec, end: Vec, r0: number, r1: number, position: Vec) {
	const correction =
		r0 === r1
			? sweepSphere(...start, ...end, r1)
			: sweepRadius(new Float64Array([...start, ...end, r0, r1]));
	for (let i = 0; i < 3; i++) position[i] += correction[i];
}
function normal(a: Vec, b: Vec, c: Vec): Vec {
	const [x, y, z] = sub(b, a),
		[u, v, w] = sub(c, a);
	return [y * w - z * v, z * u - x * w, x * v - y * u];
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
		gravityMps2: 9.81,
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
	const {
		positions: rest,
		triangles,
		pins,
		seams,
		fabric,
		gravityMps2,
		thicknessM,
		substeps,
	} = spec;
	valid(
		(spec.measureSelfSurface === undefined ||
			typeof spec.measureSelfSurface === "boolean") &&
			Object.hasOwn(profiles, fabric) &&
			rest.length >= 3 &&
			rest.length <= 4225 &&
			triangles.length > 0 &&
			triangles.length <= 8192 &&
			Number.isFinite(gravityMps2) &&
			Number.isFinite(thicknessM) &&
			thicknessM > 0 &&
			Number.isInteger(substeps) &&
			substeps >= 1 &&
			substeps <= 16,
	);
	const [density, stretch, shear, bend, damping, friction] = profiles[fabric];
	const index = (i: number) => Number.isInteger(i) && i >= 0 && i < rest.length;
	for (const point of rest) vec(point);
	valid(pins.every(index) && new Set(pins).size === pins.length);
	const pinned = new Set(pins);
	// Normalize the copied mesh before mass accumulation, constraints and replay.
	for (const tri of triangles)
		valid(tri.length === 3 && index(tri[0]) && index(tri[1]) && index(tri[2]));
	let packed: Float64Array;
	try {
		packed = clothMass(
			new Float64Array([
				density,
				rest.length,
				...rest.flat(),
				...triangles.flat(),
			]),
		);
	} catch (error) {
		if (typeof error !== "string") throw error;
		throw RangeError("Invalid fabric input");
	}
	const dryKg = packed[0];
	const mass = packed.subarray(1, 1 + rest.length);
	const ordered = packed.subarray(1 + rest.length);
	for (let i = 0; i < triangles.length; i++)
		triangles[i] = [ordered[3 * i], ordered[3 * i + 1], ordered[3 * i + 2]];
	const constraints: [number, number, number, number][] = [];
	const adjacent = rest.map(() => new Set<number>());
	const opposites = new Map<number, number>();
	function connect(a: number, b: number, d: number, k: number) {
		constraints.push([a, b, d, k]);
		adjacent[a].add(b);
		adjacent[b].add(a);
	}
	for (const tri of triangles) {
		const [a, b, c] = tri;
		for (const [i, j, k] of [
			[a, b, c],
			[b, c, a],
			[c, a, b],
		]) {
			const key = Math.min(i, j) * rest.length + Math.max(i, j);
			const other = opposites.get(key);
			if (other === undefined) {
				const delta = sub(rest[i], rest[j]);
				connect(
					i,
					j,
					length(delta),
					delta.filter((n) => Math.abs(n) > 1e-9).length > 1 ? shear : stretch,
				);
				opposites.set(key, k);
			} else {
				valid(other >= 0);
				connect(k, other, length(sub(rest[k], rest[other])), bend);
				opposites.set(key, -1);
			}
		}
	}
	for (const pair of seams) {
		const [a, b] = pair;
		valid(
			pair.length === 2 &&
				index(a) &&
				index(b) &&
				a !== b &&
				!adjacent[a].has(b),
		);
		connect(a, b, 0, 1);
	}
	// A path along mesh edges bounds extension without pulling folded layers together.
	const anchors = rest.map((_, i) => (pinned.has(i) ? i : -1));
	const reach = rest.map(() => 0);
	const queue = [...pins];
	for (const i of queue) {
		for (const j of adjacent[i]) {
			if (
				anchors[j] !== -1 ||
				!opposites.has(Math.min(i, j) * rest.length + Math.max(i, j))
			)
				continue;
			anchors[j] = anchors[i];
			reach[j] = reach[i] + length(sub(rest[i], rest[j]));
			queue.push(j);
		}
	}
	const inverse = mass.map((m, i) => (pinned.has(i) ? 0 : 1 / m));
	return {
		id: "cloth",
		phase: "deformation",
		revision: spec.projectSphereSurface
			? "22"
			: spec.sweepPinnedFaces === "rounded"
				? "21"
				: spec.sweepPinnedFaces
					? "17"
					: spec.measureSelfSurface
						? "16"
						: "15",
		config: {
			...structuredClone(spec),
			profile: fabricProfile(fabric),
			iterations: 4,
		},
		create(hz) {
			valid(hz >= 30);
			const positions = structuredClone(rest),
				velocity = rest.map((): Vec => [0, 0, 0]),
				windDelta = rest.map((): Vec => [0, 0, 0]);
			let pose: Pose = {
				windMps: null,
				pins: pins.map((i) => rest[i]),
				sphere: null,
			};
			let selfSurfaceOverlapSeconds = 0,
				overlapSeconds = 0,
				sphereOverlapSeconds = 0,
				surfaceOverlapSeconds = 0,
				selfOverlapSeconds = 0;
			const count = rest.length;
			const faces = new Float64Array(6 + 7 * count + 3 * triangles.length);
			faces[0] = count;
			faces.set(inverse, 6);
			for (const [i, tri] of triangles.entries())
				faces.set(tri, 6 + 7 * count + 3 * i);
			const surface = new Float64Array(1 + 9 * triangles.length);
			let water = moisture(fabric, dryKg, 0, 20, { rainKg: 0, heatJ: 0 });

			const fixedFaces = spec.sweepPinnedFaces
				? triangles.filter((face) => face.every((i) => pinned.has(i)))
				: [];
			const pinIndex = new Map(pins.map((i, j) => [i, j]));
			const projectPinned =
				spec.sweepPinnedFaces === "rounded"
					? translatingTriangle
					: translatingFace;
			function sweepPinned(before: Vec[]) {
				const size = 2 * thicknessM;
				const obstacles = fixedFaces.map((tri) => {
					const [a, b, c] = tri;
					const ab = sub(before[b], before[a]),
						ac = sub(before[c], before[a]);
					const low = ab.map((v, k) => Math.min(0, v, ac[k]) - size);
					const high = ab.map((v, k) => Math.max(0, v, ac[k]) + size);
					return { tri, a, ab, ac, low, high };
				});
				for (let i = 0; i < count; i++) {
					if (!inverse[i]) continue;
					const contacts: number[] = [];
					const predicted = positions[i];
					let candidate = predicted;
					for (let pass = 0; ; pass++) {
						const oldCount = contacts.length;
						for (const { tri, a, ab, ac, low, high } of obstacles) {
							if (tri.some((j) => adjacent[i].has(j))) continue;
							const start = sub(before[i], before[a]),
								end = sub(candidate, positions[a]);
							if (
								start.some(
									(v, k) =>
										Math.min(v, end[k]) > high[k] ||
										Math.max(v, end[k]) < low[k],
								)
							)
								continue;
							const correction = projectPinned(
								new Float64Array([size, ...start, ...end, ...ab, ...ac]),
							);
							if (spec.sweepPinnedFaces === "rounded") {
								if (Math.hypot(...correction) > 1e-11)
									contacts.push(...correction, ...sub(candidate, predicted));
							} else
								for (let k = 0; k < 3; k++) positions[i][k] += correction[k];
						}
						if (contacts.length === oldCount) break;
						if (pass >= 16) throw RangeError("Unresolved pinned face contacts");
						const delta =
							contacts.length === 6
								? contacts
								: shiftedContactPlanes(new Float64Array(contacts));
						candidate = [
							predicted[0] + delta[0],
							predicted[1] + delta[1],
							predicted[2] + delta[2],
						];
						if (obstacles.length === 1) break;
					}
					positions[i] = candidate;
				}
			}
			function selfSurfaceDepth() {
				const order = positions
					.map((_, i) => i)
					.sort((i, j) => positions[i][0] - positions[j][0]);
				const row = new Float64Array(10);
				const size = 2 * thicknessM;
				row[0] = size;
				let depth = 0;
				for (const tri of triangles) {
					const [a, b, c] = tri.map((i) => positions[i]);
					const lo = a.map((v, k) => Math.min(v, b[k], c[k]) - size);
					const hi = a.map((v, k) => Math.max(v, b[k], c[k]) + size);
					let left = 0,
						right = order.length;
					while (left < right) {
						const mid = (left + right) >>> 1;
						if (positions[order[mid]][0] < lo[0]) left = mid + 1;
						else right = mid;
					}
					for (let j = left; j < order.length; j++) {
						const i = order[j],
							p = positions[i];
						if (p[0] > hi[0]) break;
						if (p[1] < lo[1] || p[1] > hi[1] || p[2] < lo[2] || p[2] > hi[2])
							continue;
						if (tri.includes(i) || tri.some((k) => adjacent[i].has(k)))
							continue;
						let offset = 1;
						for (const k of tri)
							for (let axis = 0; axis < 3; axis++)
								row[offset++] = positions[k][axis] - p[axis];
						depth = Math.max(depth, surfaceDepth(row));
					}
				}
				return depth;
			}
			function snapshot() {
				let maxStrain = 0,
					seamGapM = 0,
					penetrationM = 0;
				for (const [i, j, d] of constraints) {
					const gap = length(sub(positions[i], positions[j]));
					if (d > 0) maxStrain = Math.max(maxStrain, Math.abs(gap / d - 1));
				}
				for (const [i, j] of seams)
					seamGapM = Math.max(
						seamGapM,
						length(sub(positions[i], positions[j])),
					);
				const sphere = pose.sphere;
				if (sphere)
					for (const p of positions)
						penetrationM = Math.max(
							penetrationM,
							sphere.radiusM + thicknessM - length(sub(p, sphere.center)),
						);
				let surfacePenetrationM = 0;
				if (sphere) {
					surface[0] = sphere.radiusM + thicknessM;
					let offset = 1;
					for (const triangle of triangles)
						for (const i of triangle)
							for (let k = 0; k < 3; k++)
								surface[offset++] = positions[i][k] - sphere.center[k];
					surfacePenetrationM = surfaceDepth(surface);
				}
				const pinErrorM = pins.reduce(
					(v, i, j) => Math.max(v, length(sub(positions[i], pose.pins[j]))),
					0,
				);
				return {
					positions,
					dryKg,
					water,
					wetKg: dryKg + water.retainedKg,
					maxStrain,
					pinErrorM,
					seamGapM,
					selfPenetrationM: selfContact(false),
					...(spec.measureSelfSurface
						? {
								selfSurfacePenetrationM: selfSurfaceDepth(),
								selfSurfaceOverlapSeconds,
							}
						: {}),
					penetrationM,
					surfacePenetrationM,
					surfaceOverlapSeconds,
					sphereOverlapSeconds,
					selfOverlapSeconds,
					overlapSeconds,
					airKnown: pose.windMps !== null,
				};
			}
			const batch = new Float64Array(
				1 + 4 * (positions.length + constraints.length),
			);
			batch[0] = positions.length;
			batch.set(inverse, 1 + 3 * positions.length);
			batch.set(constraints.flat(), 1 + 4 * positions.length);
			function project() {
				for (let i = 0; i < positions.length; i++)
					batch.set(positions[i], 1 + 3 * i);
				const out = clothProject(batch);
				for (let i = 0; i < positions.length; i++)
					for (let k = 0; k < 3; k++) positions[i][k] = out[3 * i + k];
			}
			function separate(i: number, j: number, size: number) {
				const out = clothProject(
					new Float64Array([
						2,
						...positions[i],
						...positions[j],
						inverse[i],
						inverse[j],
						0,
						1,
						size,
						1,
					]),
				);
				for (let k = 0; k < 3; k++) {
					positions[i][k] = out[k];
					positions[j][k] = out[3 + k];
				}
			}
			function selfContact(resolve = true) {
				let depth = 0;
				// Skip empty slabs without changing the u/v/w or insertion order.
				const bins = new Map<number, Map<number, Map<number, number[]>>>();
				const size = 2 * thicknessM;
				for (let i = 0; i < positions.length; i++) {
					const x = Math.floor(positions[i][0] / size);
					const y = Math.floor(positions[i][1] / size);
					const z = Math.floor(positions[i][2] / size);
					for (let u = -1; u <= 1; u++) {
						const slab = bins.get(x + u);
						if (!slab) continue;
						for (let v = -1; v <= 1; v++) {
							const column = slab.get(y + v);
							if (!column) continue;
							for (let w = -1; w <= 1; w++) {
								const nearby = column.get(z + w);
								if (nearby)
									for (const j of nearby)
										if (
											!adjacent[i].has(j) &&
											length(sub(positions[i], positions[j])) < size
										) {
											if (resolve) separate(i, j, size);
											else
												depth = Math.max(
													depth,
													size - length(sub(positions[i], positions[j])),
												);
										}
							}
						}
					}
					let slab = bins.get(x);
					if (!slab) {
						slab = new Map();
						bins.set(x, slab);
					}
					let column = slab.get(y);
					if (!column) {
						column = new Map();
						slab.set(y, column);
					}
					const group = column.get(z);
					if (group) group.push(i);
					else column.set(z, [i]);
				}
				return depth;
			}
			return {
				initial: snapshot(),
				update({ commands, dt }) {
					const prev = pose;
					const load = { rainKg: 0, heatJ: 0 };
					for (const c of commands) {
						const next = c as unknown as Pose;
						valid(next.pins.length === pins.length);
						next.pins.forEach(vec);
						for (const [a, b, c] of fixedFaces) {
							const origin = next.pins[pinIndex.get(a)!];
							for (const j of [b, c]) {
								const edge = sub(rest[j], rest[a]);
								const current = sub(next.pins[pinIndex.get(j)!], origin);
								valid(
									length(sub(current, edge)) <=
										1e-12 * Math.max(1, length(edge)),
								);
							}
						}
						if (next.windMps !== null) vec(next.windMps);
						if (next.sphere !== null) {
							vec(next.sphere.center);
							valid(
								Number.isFinite(next.sphere.radiusM) && next.sphere.radiusM > 0,
							);
						}
						if (next.exposure !== undefined) {
							const { rainKg, heatJ } = next.exposure;
							valid(
								Number.isFinite(rainKg) &&
									rainKg >= 0 &&
									Number.isFinite(heatJ) &&
									heatJ >= 0,
							);
							load.rainKg += rainKg;
							load.heatJ += heatJ;
						}
						pose = next;
					}
					water = moisture(
						fabric,
						dryKg,
						water.retainedKg,
						water.temperatureC,
						load,
					);
					const wetScale = dryKg / (dryKg + water.retainedKg);
					const h = dt / substeps;
					let previousSphere = prev.sphere;
					for (let step = 1; step <= substeps; step++) {
						const before = positions.map((p) => [...p] as Vec);
						const wind = pose.windMps;
						if (wind) {
							// All faces must sample the same pre-load velocities.
							for (const delta of windDelta) delta.fill(0);
							for (const [a, b, c] of triangles) {
								const n = normal(positions[a], positions[b], positions[c]);
								const size = length(n);
								if (size < 1e-12) continue;
								const speed =
									n.reduce(
										(v, x, k) =>
											v +
											x *
												(wind[k] -
													(velocity[a][k] + velocity[b][k] + velocity[c][k]) /
														3),
										0,
									) / size;
								for (const i of [a, b, c])
									add(
										windDelta[i],
										n,
										0.1 * speed * Math.abs(speed) * h * inverse[i] * wetScale,
									);
							}
							for (let i = 0; i < positions.length; i++)
								add(velocity[i], windDelta[i], 1);
						}
						for (let i = 0; i < positions.length; i++)
							if (inverse[i]) {
								velocity[i][1] -= gravityMps2 * h;
								add(positions[i], velocity[i], h);
							}
						for (const [j, i] of pins.entries()) {
							positions[i] = [...prev.pins[j]];
							add(
								positions[i],
								sub(pose.pins[j], prev.pins[j]),
								step / substeps,
							);
						}
						let sphere = pose.sphere;
						if (sphere && prev.sphere && step < substeps) {
							const center: Vec = [...prev.sphere.center];
							add(center, sub(sphere.center, center), step / substeps);
							sphere = {
								center,
								radiusM:
									prev.sphere.radiusM +
									((sphere.radiusM - prev.sphere.radiusM) * step) / substeps,
							};
						}
						for (let iteration = 0; iteration < 4; iteration++) {
							for (const i of queue) {
								if (!inverse[i]) continue;
								const delta = sub(positions[anchors[i]], positions[i]);
								const r = length(delta);
								if (r > reach[i]) add(positions[i], delta, (r - reach[i]) / r);
							}
							const motion: Vec =
								sphere && previousSphere
									? sub(sphere.center, previousSphere.center)
									: [0, 0, 0];
							project();
							if (iteration === 3) selfContact();
							if (sphere && previousSphere) {
								if (iteration === 0) {
									faces[1] = previousSphere.radiusM + thicknessM;
									faces[2] = sphere.radiusM + thicknessM;
									faces.set(sphere.center, 3);
									for (let i = 0; i < count; i++)
										for (let k = 0; k < 3; k++)
											faces[6 + count + 3 * i + k] =
												before[i][k] - previousSphere.center[k];
								}
								for (let i = 0; i < count; i++)
									faces.set(positions[i], 6 + 4 * count + 3 * i);
								const corrected = clothFaceBatch(faces);
								for (let i = 0; i < count; i++)
									for (let k = 0; k < 3; k++)
										positions[i][k] = corrected[3 * i + k];
							}
							if (sphere)
								for (let i = 0; i < positions.length; i++)
									if (inverse[i]) {
										const prior: Vec = [...positions[i]];
										let n = sub(positions[i], sphere.center);
										if (previousSphere) {
											sweep(
												sub(before[i], previousSphere.center),
												n,
												previousSphere.radiusM + thicknessM,
												sphere.radiusM + thicknessM,
												positions[i],
											);
										}
										n = sub(positions[i], sphere.center);
										const r = length(n);
										if (r < sphere.radiusM + thicknessM) {
											if (!r) n[2] = 1;
											add(
												positions[i],
												n,
												(sphere.radiusM + thicknessM - r) / (r || 1),
											);
										}
										const projection = sub(positions[i], prior);
										if (projection.some((x) => x !== 0)) {
											const slip = sub(sub(prior, before[i]), motion);
											const drag = contactFriction(
												new Float64Array([...slip, ...projection, friction]),
											);
											for (let axis = 0; axis < 3; axis++)
												positions[i][axis] += drag[axis];
										}
									}
						}
						if (fixedFaces.length) sweepPinned(before);
						if (spec.projectSphereSurface && sphere) {
							faces[2] = sphere.radiusM + thicknessM;
							faces.set(sphere.center, 3);
							for (let i = 0; i < count; i++)
								faces.set(positions[i], 6 + 4 * count + 3 * i);
							const corrected = clothEndpointBatch(faces);
							for (let i = 0; i < count; i++)
								for (let k = 0; k < 3; k++)
									positions[i][k] = corrected[3 * i + k];
						}
						previousSphere = sphere;
						for (let i = 0; i < positions.length; i++) {
							const scale = Math.exp(-damping * h) / h;
							velocity[i] = sub(positions[i], before[i]).map(
								(x) => x * scale,
							) as Vec;
						}
					}
					const result = snapshot();
					const faceDepth = result.selfSurfacePenetrationM ?? 0;
					if (spec.measureSelfSurface) {
						selfSurfaceOverlapSeconds =
							faceDepth > 1e-6 ? selfSurfaceOverlapSeconds + dt : 0;
						result.selfSurfaceOverlapSeconds = selfSurfaceOverlapSeconds;
					}
					overlapSeconds =
						Math.max(
							result.surfacePenetrationM,
							result.penetrationM,
							result.selfPenetrationM,
							faceDepth,
						) > 1e-6
							? overlapSeconds + dt
							: 0;
					sphereOverlapSeconds =
						result.penetrationM > 1e-6 ? sphereOverlapSeconds + dt : 0;
					surfaceOverlapSeconds =
						result.surfacePenetrationM > 1e-6 ? surfaceOverlapSeconds + dt : 0;
					selfOverlapSeconds =
						result.selfPenetrationM > 1e-6 ? selfOverlapSeconds + dt : 0;
					return {
						...result,
						surfaceOverlapSeconds,
						overlapSeconds,
						sphereOverlapSeconds,
						selfOverlapSeconds,
					};
				},
			};
		},
	};
}
export function fabricPose(pose: Pose): Value {
	return { ...pose };
}
