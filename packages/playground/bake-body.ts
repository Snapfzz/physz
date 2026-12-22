// Rebuild assets/mannequin.glb from the GNM Body preview (Google, Apache-2.0).
// bun packages/playground/bake-body.ts <gnm_body.npz>
// The figure is content under ADR-009. PhysZ receives only the limbs and pins.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { unzipSync } from "three/addons/libs/fflate.module.js";

const file = readFileSync(process.argv[2]);
const sha256 = createHash("sha256").update(file).digest("hex");
if (
	sha256 !== "262c7a3ff1a3b28926b3b251324a58c465eace7a8d1950c9da28f41db3556353"
)
	throw Error("Digest mismatch " + sha256);
const names = [
	"template_vertex_positions",
	"template_joint_positions",
	"joint_names",
	"joint_parent_indices",
	"skinning_weights",
	"triangles",
	"vertex_groups",
	"vertex_group_names",
].map((n) => n + ".npy");
const zip = unzipSync(new Uint8Array(file), {
	filter: (f) => names.includes(f.name),
});
const load = (name: string) => {
	const bytes = zip[name + ".npy"];
	const start =
		10 + new DataView(bytes.buffer, bytes.byteOffset).getUint16(8, true);
	return bytes.slice(start).buffer;
};
const floats = (name: string) => new Float32Array(load(name));
const words = (name: string) => {
	const codes = new Uint32Array(load(name));
	const header = new TextDecoder().decode(zip[name + ".npy"].slice(10, 40));
	const width = Number(header.match(/<U(\d+)/)![1]);
	return Array.from({ length: codes.length / width }, (_, i) =>
		String.fromCodePoint(
			...codes.slice(i * width, (i + 1) * width).filter(Boolean),
		),
	);
};
const at = floats("template_vertex_positions");
const joints = floats("template_joint_positions");
const parents = new Int32Array(load("joint_parent_indices"));
const joint = words("joint_names");
const weights = floats("skinning_weights");
const count = at.length / 3;
/** Weight of one joint and everything it carries, per vertex. */
function carried(name: string) {
	const root = joint.indexOf(name);
	const below = joint.map((_, j) => {
		while (j > root) j = parents[j];
		return j === root;
	});
	return Float32Array.from({ length: count }, (_, i) =>
		below.reduce((sum, on, j) => sum + (on ? weights[j * count + i] : 0), 0),
	);
}
// The template holds its arms at 45 degrees. Lower them beside the skirt.
const arms = new Float32Array(count);
for (const [name, side] of [
	["left_arm", -1],
	["right_arm", 1],
] as const) {
	const share = carried(name);
	const pivot = 3 * joint.indexOf(name);
	const [c, s] = [Math.cos(side * 0.4), Math.sin(side * 0.4)];
	for (let i = 0; i < count; i++) {
		const x = at[3 * i] - joints[pivot];
		const y = at[3 * i + 1] - joints[pivot + 1];
		at[3 * i] += share[i] * (c * x - s * y - x);
		at[3 * i + 1] += share[i] * (s * x + c * y - y);
		arms[i] += share[i];
	}
}

const round = (x: number) => Math.round(x * 1e4) / 1e4;
/** Torso and leg vertices within 15 mm of a height. */
const slice = (y: number) =>
	Array.from({ length: count }, (_, i) => i).filter(
		(i) => arms[i] < 0.5 && Math.abs(at[3 * i + 1] - y) < 0.015,
	);
type Point = [number, number];
/** Outline a taut cloth takes at a height: convex, evenly spaced, 6 mm clear. */
function ring(y: number, columns = 72): Point[] {
	const points = slice(y)
		.map((i): Point => [at[3 * i], at[3 * i + 2]])
		.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
	const half = (list: Point[]) => {
		const hull: Point[] = [];
		for (const p of list) {
			while (hull.length > 1) {
				const [a, b] = hull.slice(-2);
				if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0]))
					break;
				hull.pop();
			}
			hull.push(p);
		}
		return hull.slice(0, -1);
	};
	const hull = [...half(points), ...half(points.reverse())];
	const n = hull.length;
	const out = hull.map(([x, z]) => {
		const size = Math.hypot(x, z);
		return [x * (1 + 0.006 / size), z * (1 + 0.006 / size)];
	});
	const lengths = out.map(([x, z], i) => {
		const [u, v] = out[(i + 1) % n];
		return Math.hypot(u - x, v - z);
	});
	const total = lengths.reduce((a, b) => a + b);
	// Column 0 sits at the back of every ring.
	let start = 0;
	for (let i = 0, run = 0; i < n; run += lengths[i++]) {
		const [x, z] = out[i];
		const [u] = out[(i + 1) % n];
		if (z < 0 && x * u <= 0 && x !== u)
			start = run + (lengths[i] * x) / (x - u);
	}
	return Array.from({ length: columns }, (_, k) => {
		let rest = (start + (k * total) / columns) % total;
		let i = 0;
		while (rest > lengths[i]) rest -= lengths[i++];
		const [x, z] = out[i];
		const [u, v] = out[(i + 1) % n];
		const t = rest / lengths[i];
		return [round(x + (u - x) * t), round(z + (v - z) * t)];
	});
}
const girth = (y: number) => {
	const points = ring(y);
	return points.reduce((sum, [x, z], i) => {
		const [u, v] = points[(i + 1) % points.length];
		return sum + Math.hypot(u - x, v - z);
	}, 0);
};
const heights = Array.from({ length: 16 }, (_, i) => 1 + 0.01 * i);
const waist = heights.reduce((a, b) => (girth(b) < girth(a) ? b : a));
const top = 1.28;
const bodice = Array.from({ length: 9 }, (_, i) => {
	const y = round(top + ((waist - top) * i) / 8);
	return { y, points: ring(y) };
});

type Limb = { from: number[]; to: number[]; radiusM: [number, number] };
const limbs: Limb[] = [];
// Hips: a stack of level capsules, each as wide and deep as the body there.
for (let y = waist - 0.075; y > 0.8; y -= 0.045) {
	const ids = slice(y);
	const range = (k: number) => {
		const values = ids.map((i) => at[3 * i + k]);
		return [Math.min(...values), Math.max(...values)];
	};
	const [left, right] = range(0);
	const [back, front] = range(2);
	const radius = (front - back) / 2;
	const reach = Math.max(0, (right - left) / 2 - radius);
	const z = (front + back) / 2;
	limbs.push({
		from: [-reach, y, z].map(round),
		to: [reach, y, z].map(round),
		radiusM: [round(radius), round(radius)],
	});
}
// Legs: the narrowest taper that covers 98% of the vertices each bone moves.
for (const side of ["left", "right"])
	for (const [a, b] of [
		["leg", "knee"],
		["knee", "foot"],
		["foot", "toe_base"],
	]) {
		const [i, j] = [a, b].map((n) => joint.indexOf(`${side}_${n}`));
		const from = [...joints.slice(3 * i, 3 * i + 3)];
		const to = [...joints.slice(3 * j, 3 * j + 3)];
		const axis = to.map((v, k) => v - from[k]);
		const size = axis.reduce((sum, v) => sum + v * v, 0);
		const near: Point[] = [];
		for (let v = 0; v < count; v++) {
			if (weights[i * count + v] < 0.6) continue;
			const p = from.map((x, k) => at[3 * v + k] - x);
			const t = p.reduce((sum, x, k) => sum + x * axis[k], 0) / size;
			if (t < 0 || t > 1) continue;
			near.push([t, Math.hypot(...p.map((x, k) => x - t * axis[k]))]);
		}
		let best: [number, number] = [1, 1];
		for (let r = 0.02; r < 0.16; r += 0.002)
			for (let s = 0.02; s < 0.16; s += 0.002) {
				if (r + s >= best[0] + best[1]) continue;
				const out = near.filter(([t, d]) => d > r + (s - r) * t).length;
				if (out <= 0.02 * near.length) best = [r, s];
			}
		limbs.push({
			from: from.map(round),
			to: to.map(round),
			radiusM: [round(best[0]), round(best[1])],
		});
	}

// Keep what shows from outside: skin and the front of the eyes.
const groups = floats("vertex_groups");
const group = words("vertex_group_names");
const shown = ["skin_exterior", "eye_exteriors"].map((n) => group.indexOf(n));
const seen = (i: number) => shown.some((g) => groups[g * count + i] > 0.5);
const slot = new Map<number, number>();
const index: number[] = [];
const all = new Int32Array(load("triangles"));
for (let t = 0; t < all.length; t += 3) {
	const face = [...all.slice(t, t + 3)];
	if (!face.every(seen)) continue;
	for (const v of face) {
		if (!slot.has(v)) slot.set(v, slot.size);
		index.push(slot.get(v)!);
	}
}
// 16-bit positions over 2 m: 0.03 mm steps.
const scale = 2 / 65535;
const packed = new Uint16Array(slot.size * 4);
const low = [Infinity, Infinity, Infinity];
const high = [-Infinity, -Infinity, -Infinity];
for (const [v, i] of slot)
	for (let k = 0; k < 3; k++) {
		const q = Math.round((at[3 * v + k] + (k === 1 ? 0.01 : 1)) / scale);
		packed[4 * i + k] = q;
		low[k] = Math.min(low[k], q);
		high[k] = Math.max(high[k], q);
	}
const faces = new Uint16Array(index);
const pad = (b: Uint8Array, fill = 0) =>
	Buffer.concat([b, Buffer.alloc(-b.length & 3, fill)]);
const bytes = pad(
	Buffer.concat([new Uint8Array(packed.buffer), new Uint8Array(faces.buffer)]),
);
const json = pad(
	Buffer.from(
		JSON.stringify({
			asset: {
				version: "2.0",
				copyright:
					"GNM Body, Google, Apache-2.0. Arms lowered, 16-bit positions.",
			},
			extensionsUsed: ["KHR_mesh_quantization"],
			extensionsRequired: ["KHR_mesh_quantization"],
			scene: 0,
			scenes: [{ nodes: [0] }],
			nodes: [
				{
					mesh: 0,
					name: "mannequin",
					scale: [scale, scale, scale],
					translation: [-1, -0.01, -1],
					extras: { bodice, limbs },
				},
			],
			meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
			accessors: [
				{
					bufferView: 0,
					componentType: 5123,
					count: slot.size,
					type: "VEC3",
					min: low,
					max: high,
				},
				{
					bufferView: 1,
					componentType: 5123,
					count: index.length,
					type: "SCALAR",
				},
			],
			bufferViews: [
				{
					buffer: 0,
					byteLength: packed.byteLength,
					byteStride: 8,
					target: 34962,
				},
				{
					buffer: 0,
					byteOffset: packed.byteLength,
					byteLength: faces.byteLength,
					target: 34963,
				},
			],
			buffers: [{ byteLength: bytes.length }],
		}),
	),
	32,
);
const chunk = (data: Uint8Array, kind: string) => {
	const head = Buffer.alloc(8);
	head.writeUInt32LE(data.length);
	head.write(kind, 4);
	return Buffer.concat([head, data]);
};
const body = Buffer.concat([chunk(json, "JSON"), chunk(bytes, "BIN\0")]);
const head = Buffer.alloc(12);
head.write("glTF");
head.writeUInt32LE(2, 4);
head.writeUInt32LE(12 + body.length, 8);
const glb = Buffer.concat([head, body]);
writeFileSync(import.meta.dir + "/assets/mannequin.glb", glb);
console.log({
	bytes: glb.length,
	vertices: slot.size,
	waist,
	girthM: round(girth(waist)),
	limbs,
	back: bodice.map((r) => r.points[0]),
});
