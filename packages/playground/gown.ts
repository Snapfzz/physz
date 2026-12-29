import type { Fabric, Limb, Pattern, Pose } from "@snapfzz/physz/cloth.js";

type Vec = [number, number, number];
/** What `bake-body.ts` stores beside the mannequin mesh. */
export type Body = {
	bodice: { y: number; points: [number, number][] }[];
	limbs: Limb[];
};
export const rows = 28;
export const spacing = 0.038;
/** Turntable height under the feet. */
export const standM = 0.06;

/** Half-circle skirt: the cone rises 30 degrees from the waist seam. */
export function gown(
	body: Body,
	fabric: Fabric,
	gravityMps2: number,
): Pattern & { bodice: Vec[]; cut: Vec[] } {
	const waist = body.bodice.at(-1)!;
	const [top] = body.bodice;
	const n = waist.points.length;
	const positions = Array.from({ length: rows * n }, (_, i): Vec => {
		const [x, z] = waist.points[i % n];
		const down = Math.floor(i / n) * spacing;
		const out = 1 + (0.5 * down) / Math.hypot(x, z);
		return [x * out, standM + waist.y - down * Math.cos(Math.PI / 6), z * out];
	});
	const triangles: Vec[] = [];
	for (let j = 0; j + 1 < rows; j++)
		for (let i = 0; i < n; i++) {
			const [a, b] = [j * n + i, j * n + ((i + 1) % n)];
			triangles.push([a, a + n, b], [b, a + n, b + n]);
		}
	// The neckline dips between the breasts and falls toward the back.
	const neck = top.points.map(([x, z]) => {
		const turn = Math.atan2(x, z);
		return (
			top.y -
			// host input: the cut of the neckline.
			0.026 * Math.exp(-((turn / 0.32) ** 2)) -
			0.055 * Math.sin(turn / 2) ** 4
		);
	});
	const seams = body.bodice.length - 1;
	const bodice = Array.from({ length: (seams + 1) * n }, (_, k): Vec => {
		const [i, j] = [k % n, Math.floor(k / n) - 1];
		// The first row is the edge, turned in.
		const y =
			j < 0 ? neck[i] - 0.012 : neck[i] + ((waist.y - neck[i]) * j) / seams;
		const at = ((top.y - y) / (top.y - waist.y)) * seams;
		const low = Math.min(seams - 1, Math.floor(at));
		const [[a, b], [c, d]] = [0, 1].map((s) => body.bodice[low + s].points[i]);
		const [x, z] = [a + (c - a) * (at - low), b + (d - b) * (at - low)];
		const out = j < 0 ? 1 - 0.009 / Math.hypot(x, z) : 1;
		return [x * out, standM + y, z * out];
	});
	const waistY = standM + waist.y;
	return {
		positions,
		triangles,
		pins: waist.points.map((_, i) => i),
		seams: [],
		fabric,
		gravityMps2,
		thicknessM: 0.004,
		substeps: 6,
		// Boned and fitted, so it moves with the body instead of being solved.
		bodice,
		// Its silk is cut 6% longer and gathered onto the bones.
		cut: bodice.map(([x, y, z]): Vec => [x, waistY + (y - waistY) * 1.06, z]),
	};
}
export const turned = ([x, y, z]: Vec, yaw: number): Vec => [
	x * Math.cos(yaw) + z * Math.sin(yaw),
	y,
	z * Math.cos(yaw) - x * Math.sin(yaw),
];
/** Host input: one full turn over 4 s, then 3 s of rest. */
export function yawAt(tick: number) {
	const seconds = Math.max(0, tick / 60 - 2.5);
	const t = Math.min(1, (seconds % 7) / 4);
	return 2 * Math.PI * (Math.floor(seconds / 7) + t * t * (3 - 2 * t));
}
export function dressed(
	body: Body,
	spec: Pattern,
	yaw: number,
	windMps: Vec,
): Pose {
	const place = ([x, y, z]: Vec) => turned([x, y + standM, z], yaw);
	return {
		windMps,
		sphere: null,
		pins: spec.pins.map((i) => turned(spec.positions[i], yaw)),
		limbs: body.limbs.map(({ from, to, radiusM: [a, b] }) => ({
			from: place(from),
			to: place(to),
			// Clear of the skin by more than the bow of one mesh edge.
			radiusM: [a + 0.006, b + 0.006],
		})),
	};
}
