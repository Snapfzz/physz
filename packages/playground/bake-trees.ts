// Take scanned trees apart. A scan of a tree is some branches put down hundreds of times,
// turned and scaled. This finds each such branch and where its copies stand, so the page
// can draw the branch once and put it back where the scan has it.
/// <reference lib="es2024.collection" />
import { readFileSync } from "node:fs";

type Part = {
	material: string;
	at: Float32Array;
	uv: Float32Array;
	index: Uint32Array;
};
/** A connected piece: a needle, a leaf or a stick. */
type Piece = {
	part: Part;
	kind: string;
	points: number[];
	middle: Point;
	size: number;
};
type Point = [number, number, number];
/** Three rows of four: a turn with a scale, and a shift. */
export type Matrix = number[];
export type Branch = {
	key: string;
	/** Corners of the piece that finds the copies. */
	mark: Point[];
	pieces: Piece[];
};
export type Tree = {
	id: string;
	variant: number;
	tall: number;
	/** Of each copy, its branch and where it stands. */
	copies: [number, Matrix][];
	/** Limbs: foot, tip and radius, m. */
	limbs: number[][];
};

function* open(folder: string) {
	const file = JSON.parse(readFileSync(folder + "/model.gltf", "utf8"));
	const all = readFileSync(`${folder}/${file.buffers[0].uri}`);
	const read = (i: number) => {
		const {
			bufferView,
			byteOffset = 0,
			componentType,
			count,
			type,
		} = file.accessors[i];
		const view = file.bufferViews[bufferView];
		const from = all.byteOffset + (view.byteOffset ?? 0) + byteOffset;
		const [Kind, bytes] =
			componentType === 5126
				? ([Float32Array, 4] as const)
				: componentType === 5125
					? ([Uint32Array, 4] as const)
					: ([Uint16Array, 2] as const);
		const wide = { SCALAR: 1, VEC2: 2, VEC3: 3 }[type as string]!;
		return new Kind(all.buffer.slice(from, from + count * wide * bytes));
	};
	for (const node of file.nodes) {
		if (node.mesh === undefined) continue;
		yield file.meshes[node.mesh].primitives
			.filter(({ attributes }: any) => attributes.TEXCOORD_0 !== undefined)
			.map(
				({ attributes, indices, material }: any): Part => ({
					material: file.materials[material].name,
					at: read(attributes.POSITION) as Float32Array,
					uv: read(attributes.TEXCOORD_0) as Float32Array,
					index: Uint32Array.from(read(indices)),
				}),
			) as Part[];
	}
}

function pieces(part: Part): Piece[] {
	const { at, uv, index } = part;
	const root = Uint32Array.from({ length: at.length / 3 }, (_, i) => i);
	const find = (i: number) => {
		while (root[i] !== i) i = root[i] = root[root[i]!]!;
		return i;
	};
	for (let k = 0; k < index.length; k += 3) {
		const a = find(index[k]!);
		root[find(index[k + 1]!)] = a;
		root[find(index[k + 2]!)] = a;
	}
	const lists = new Map<number, number[]>();
	for (let i = 0; i < root.length; i++) {
		const r = find(i);
		const list = lists.get(r);
		if (list) list.push(i);
		else lists.set(r, [i]);
	}
	return [...lists.values()].map((points) => {
		const low = [9, 9, 9, 9, 9].fill(1e9),
			high = [0, 0, 0, 0, 0].fill(-1e9),
			middle: Point = [0, 0, 0];
		for (const i of points)
			for (let k = 0; k < 5; k++) {
				const v = k < 3 ? at[3 * i + k]! : uv[2 * i + k - 3]!;
				low[k] = Math.min(low[k]!, v);
				high[k] = Math.max(high[k]!, v);
				if (k < 3) middle[k]! += v / points.length;
			}
		const size = Math.hypot(...[0, 1, 2].map((k) => high[k]! - low[k]!));
		const cut = [...low.slice(3), ...high.slice(3)].map((v) => v.toFixed(3));
		return {
			part,
			kind: `${part.material.replace(/^.*_/, "")} ${points.length} ${cut}`,
			points,
			middle,
			size,
		};
	});
}
const corners = ({ part, points }: Piece) =>
	points.map((i): Point => [...part.at.subarray(3 * i, 3 * i + 3)] as Point);

export const move = (m: Matrix, [x, y, z]: Point): Point =>
	[0, 4, 8].map(
		(r) => m[r]! * x + m[r + 1]! * y + m[r + 2]! * z + m[r + 3]!,
	) as Point;
/** A point off the plane of a flat piece, so that a turn about it is known too. */
function above(list: Point[], [a, b, c]: number[]): Point {
	const [o, p, q] = [list[a!]!, list[b!]!, list[c!]!];
	const [u, v] = [p, q].map((w) => w.map((x, k) => x - o[k]!));
	const n = [0, 1, 2].map((k) => {
		const [i, j] = [(k + 1) % 3, (k + 2) % 3];
		return u![i]! * v![j]! - u![j]! * v![i]!;
	});
	const long = Math.sqrt(Math.hypot(...n)) || 1;
	return o.map((x, k) => x + n[k]! / long) as Point;
}
function spread(list: Point[]) {
	const far = (off: (p: Point) => number) =>
		list.reduce((best, p, i) => (off(p) > off(list[best]!) ? i : best), 0);
	const apart = (p: Point, q: Point) =>
		Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
	const b = far((p) => apart(p, list[0]!));
	return [0, b, far((p) => Math.min(apart(p, list[0]!), apart(p, list[b]!)))];
}
/** The matrix that takes one list of points to another, if there is one. */
function onto(start: Point[], end: Point[]): Matrix | undefined {
	const three = spread(start);
	const from = [...start, above(start, three)],
		to = [...end, above(end, three)];
	const rows = Array.from({ length: 4 }, () => new Float64Array(7));
	// Points far from the origin would hide a thin stick in the rounding.
	const [o, q] = [from[0]!, to[0]!];
	for (const [i, p] of from.entries()) {
		const a = [p[0] - o[0], p[1] - o[1], p[2] - o[2], 1];
		for (let r = 0; r < 4; r++) {
			for (let c = 0; c < 4; c++) rows[r]![c]! += a[r]! * a[c]!;
			for (let c = 0; c < 3; c++)
				rows[r]![4 + c]! += a[r]! * (to[i]![c]! - q[c]!);
		}
	}
	for (let i = 0; i < 4; i++) {
		let best = i;
		for (let r = i; r < 4; r++)
			if (Math.abs(rows[r]![i]!) > Math.abs(rows[best]![i]!)) best = r;
		[rows[i], rows[best]] = [rows[best]!, rows[i]!];
		if (Math.abs(rows[i]![i]!) < 1e-14) return;
		for (let r = 0; r < 4; r++) {
			if (r === i) continue;
			const f = rows[r]![i]! / rows[i]![i]!;
			for (let c = i; c < 7; c++) rows[r]![c]! -= f * rows[i]![c]!;
		}
	}
	const m = [0, 1, 2].flatMap((c) => {
		const line = [0, 1, 2, 3].map((r) => rows[r]![4 + c]! / rows[r]![r]!);
		line[3]! += q[c]! - line[0]! * o[0] - line[1]! * o[1] - line[2]! * o[2];
		return line;
	});
	const off = from.reduce((s, p, i) => {
		const [x, y, z] = move(m, p);
		return (
			s + (x - to[i]![0]) ** 2 + (y - to[i]![1]) ** 2 + (z - to[i]![2]) ** 2
		);
	}, 0);
	return Math.sqrt(off / from.length) < 1e-3 ? m : undefined;
}

/** Take the trees of one scan apart. Branches that earlier scans had are used again. */
export function split(folder: string, id: string, branches: Branch[]): Tree[] {
	const trees: Tree[] = [];
	for (const parts of open(folder)) {
		const list = parts
			.filter(({ material }) => !/trunk|dead/.test(material))
			.flatMap(pieces);
		const kinds = Map.groupBy(list, ({ kind }) => kind);
		const cell = 4e-3;
		const key = (kind: string, p: number[]) => `${kind}|${p}`;
		const places = new Map<string, Piece>();
		for (const piece of list)
			places.set(
				key(
					piece.kind,
					piece.middle.map((v) => Math.round(v / cell)),
				),
				piece,
			);
		/** The piece of this kind at a place, if there is one. */
		const there = (kind: string, p: Point) => {
			const [x, y, z] = p.map((v) => Math.round(v / cell));
			for (let a = -1; a < 2; a++)
				for (let b = -1; b < 2; b++)
					for (let c = -1; c < 2; c++) {
						const got = places.get(key(kind, [x! + a, y! + b, z! + c]));
						if (got) return got;
					}
		};
		const used = new Set<Piece>();
		const tree: Tree = {
			id,
			variant: trees.length,
			tall: Math.max(
				...parts.map(({ at }) =>
					at.reduce((m, v, i) => (i % 3 === 1 ? Math.max(m, v) : m), 0),
				),
			),
			copies: [],
			limbs: [],
		};
		const copy = (n: number) => {
			const { mark, key: kind, pieces } = branches[n]!;
			let count = 0;
			for (const piece of kinds.get(kind) ?? []) {
				if (used.has(piece)) continue;
				const m = onto(mark, corners(piece));
				if (!m) continue;
				const all = pieces.map((p) => there(p.kind, move(m, p.middle)));
				if (all.filter((p) => p && !used.has(p)).length < 0.8 * all.length)
					continue;
				for (const p of all) if (p) used.add(p);
				tree.copies.push([n, m]);
				count++;
			}
			return count;
		};
		for (const n of branches.keys()) copy(n);
		// Large sticks first, as they have the most around them.
		const marks = [...kinds]
			.filter(
				([, all]) => all.length > 5 && all.length < 20000 && all[0]!.size > 0.1,
			)
			.sort((a, b) => b[1][0]!.size - a[1][0]!.size);
		for (const [kind, all] of marks) {
			for (let tries = 0; tries < 6; tries++) {
				const free = all.filter((p) => !used.has(p));
				if (free.length < 6) break;
				const first = free[Math.floor((tries * free.length) / 6)]!;
				const mark = corners(first);
				const near = list.filter(
					(p) =>
						!used.has(p) &&
						Math.hypot(...p.middle.map((v, k) => v - first.middle[k]!)) < 1.8,
				);
				let best: Piece[] = [];
				for (const other of free.slice(0, 9)) {
					const m = other === first ? undefined : onto(mark, corners(other));
					if (!m) continue;
					const same = near.filter((p) => there(p.kind, move(m, p.middle)));
					if (same.length > best.length && same.length < near.length)
						best = same;
				}
				// The leaves of some scans hang on their twig in one piece.
				const leafy = /leaves/.test(kind);
				const ways = leafy ? [[first]] : [best];
				for (const pieces of ways) {
					// A branch has many needles and one of each stick.
					const same = pieces.filter((p) => p.kind === kind).length;
					if (pieces.length > 1 ? pieces.length < 4 || same > 2 : !leafy)
						continue;
					const before = new Set(used);
					branches.push({ key: kind, mark, pieces });
					if (copy(branches.length - 1) > 4) break;
					branches.pop();
					tree.copies = tree.copies.filter(([n]) => n < branches.length);
					for (const p of used) if (!before.has(p)) used.delete(p);
				}
			}
		}
		console.log(
			id,
			tree.variant,
			tree.tall.toFixed(1),
			"m, copies",
			tree.copies.length,
			"cover",
			(used.size / list.length).toFixed(3),
			"of",
			list.length,
		);
		// The sticks of branches are in their pictures. Of the rest, most trees have a
		// straight stem, and the page has a trunk for it.
		const sticks = [
			...list.filter(
				(p) => /bark|branch/.test(p.part.material) && !used.has(p),
			),
			...parts
				.filter(({ material }) => /small.*trunk/.test(material))
				.flatMap(pieces),
		];
		tree.limbs = sticks
			.filter(({ size }) => size > 0.3)
			.sort((a, b) => b.size - a.size)
			.filter(held())
			.flatMap(limb)
			.sort((a, b) => b[6]! - a[6]!);
		if (/small/.test(id)) tree.limbs.push(...forks(tree.limbs));
		tree.limbs = borne(tree.limbs);
		trees.push(tree);
	}
	return trees;
}
/** Tells a limb that grows on the stem or a longer limb from one that hangs in the air
 * once the needles around it are gone. */
function held() {
	const cells = new Set<string>();
	const cell = (p: Point, off = [0, 0, 0]) =>
		p.map((v, k) => Math.floor(v / 0.12) + off[k]!).join();
	return (piece: Piece) => {
		const all = corners(piece);
		const foot = all.reduce((a, b) =>
			Math.hypot(b[0], b[2]) < Math.hypot(a[0], a[2]) ? b : a,
		);
		const near = [-1, 0, 1];
		const holds =
			Math.hypot(foot[0], foot[2]) < 0.3 ||
			near.some((x) =>
				near.some((y) => near.some((z) => cells.has(cell(foot, [x, y, z])))),
			);
		if (holds) for (const p of all) cells.add(cell(p));
		return holds;
	};
}
/** The thickest limbs first, each one after the limb that it grows on, so that the first
 * part of the list hangs together. A foot that falls short of its limb is drawn up to it. */
export function borne(limbs: number[][]) {
	// The stem bears those that start near the axis. Then the closest one joins each time.
	const grown = limbs.map((limb) => ({
		limb,
		foot: limb.slice(0, 3),
		gap: Math.hypot(limb[0]!, limb[2]!),
		bears: limb[6]!,
		after: 0,
		on: undefined as unknown,
	}));
	type Limb = (typeof grown)[number];
	const left = new Set(grown);
	while (left.size) {
		const next = [...left].reduce((a, b) => (b.gap < a.gap ? b : a));
		left.delete(next);
		next.after = grown.length - left.size;
		const [a, b, c, d, e, f] = [...next.foot, ...next.limb.slice(3)] as Six;
		const [u, v, w] = [d - a, e - b, f - c];
		for (const one of left) {
			const [x, y, z] = one.limb as Six;
			const k = Math.min(
				1,
				Math.max(
					0,
					((x - a) * u + (y - b) * v + (z - c) * w) /
						(u * u + v * v + w * w || 1),
				),
			);
			const at = [a + k * u, b + k * v, c + k * w] as Point;
			const gap = Math.hypot(at[0] - x, at[1] - y, at[2] - z);
			if (gap < one.gap) Object.assign(one, { gap, foot: at, on: next });
		}
	}
	for (const { bears, on } of grown)
		for (let k = on as Limb | undefined; k; k = k.on as Limb | undefined)
			k.bears = Math.max(k.bears, bears);
	return grown
		.sort((a, b) => b.bears - a.bears || a.after - b.after)
		.map(({ foot, limb }) => [...foot, ...limb.slice(3)]);
}
type Six = [number, number, number, number, number, number];
/** Where a stem forks, its arms are pieces of their own that start a little above. */
function forks(limbs: number[][]) {
	const arms = limbs.filter((l) => l[6]! > 0.024);
	const gap = (a: number[], b: number[]) =>
		Math.hypot(a[0]! - b[3]!, a[1]! - b[4]!, a[2]! - b[5]!);
	return arms.flatMap((arm) => {
		const below = arms
			.filter((other) => other !== arm && other[4]! < arm[1]! + 0.05)
			.sort((a, b) => gap(arm, a) - gap(arm, b))[0];
		if (!below || gap(arm, below) < 0.01 || gap(arm, below) > 0.5) return [];
		return [[...below.slice(3, 6), ...arm.slice(0, 3), below[7]!, arm[6]!]];
	});
}
/** A stem or limb that bends and forks, as straight parts from ring to ring: both ends
 * and how thick it is there. */
function limb(piece: Piece): number[][] {
	const { part, points, size } = piece;
	const at = (i: number) =>
		part.at.subarray(3 * i, 3 * i + 3) as unknown as Point;
	const apart = (p: Point, q: Point) =>
		Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
	// Stems start on the ground and limbs at their stem.
	const low = (i: number) =>
		/trunk/.test(part.material) ? at(i)[1] : Math.hypot(at(i)[0], at(i)[2]);
	const start = at(points.reduce((a, b) => (low(b) < low(a) ? b : a)));
	const step = Math.max(0.28, size / 5);
	const band = (i: number) => Math.floor(apart(at(i), start) / step);
	const root = new Map(points.map((i) => [i, i]));
	const find = (i: number) => {
		while (root.get(i) !== i) i = root.get(i)!;
		return i;
	};
	const links: [number, number][] = [];
	const faces = facesOf(part);
	for (const i of points)
		for (const k of faces.get(i) ?? [])
			for (let c = 0; c < 3; c++) {
				const [a, b] = [part.index[k + c]!, part.index[k + ((c + 1) % 3)]!];
				if (band(a) === band(b)) root.set(find(a), find(b));
				else links.push(band(a) < band(b) ? [a, b] : [b, a]);
			}
	const rings = new Map(
		[...Map.groupBy(points, find)].map(([key, list]) => {
			const all = list.map(at);
			const middle = [0, 1, 2].map(
				(k) => all.reduce((sum, p) => sum + p[k]!, 0) / all.length,
			) as Point;
			return [key, { middle, all }] as const;
		}),
	);
	const made = new Map<string, number[]>();
	for (const [a, b] of links) {
		const [from, to] = [find(a), find(b)];
		const [foot, tip] = [rings.get(from)!, rings.get(to)!];
		if (made.has(`${from} ${to}`) || apart(foot.middle, tip.middle) < 0.02)
			continue;
		const way = unit(tip.middle.map((v, k) => v - foot.middle[k]!) as Point);
		// A bend makes the far side of a ring look thick.
		const thick = ({ middle, all }: typeof foot) =>
			all
				.map((p) =>
					Math.hypot(...cross(p.map((v, k) => v - middle[k]!) as Point, way)),
				)
				.sort((a, b) => a - b)[Math.floor(all.length * 0.4)]!;
		// A ring around a fork is wider than the limb.
		const stem =
			/trunk/.test(part.material) ||
			[foot, tip].every(({ middle: [x, , z] }) => Math.hypot(x, z) < 0.2);
		const wide = Math.min(thick(foot), stem ? 1 : 0.022);
		made.set(`${from} ${to}`, [
			...foot.middle,
			...tip.middle,
			wide,
			Math.min(wide, Math.max(thick(tip), 0.4 * wide)),
		]);
	}
	return [...made.values()];
}

/** What one picture shows, flat on its card: across, along and off it, m. */
export type Picture = {
	scan: string;
	/** Edges of the card, m, and its place in the sheet, pixels. */
	box: [number, number, number, number];
	place: [number, number, number, number];
	at: number[];
	uv: number[];
	index: number[];
	/** Rows of corners in the space of the branch. */
	card: number[];
	/** Corners across. */
	wide: number;
};
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [
	a[1] * b[2] - a[2] * b[1],
	a[2] * b[0] - a[0] * b[2],
	a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Point) => a.map((v) => v / Math.hypot(...a)) as Point;
/** Way in which points spread most, once these ways are taken out. */
function widest(all: Point[], without: Point[]): Point {
	let way = unit([0.31, 0.52, 0.79]);
	for (let turn = 0; turn < 60; turn++) {
		const sum: Point = [0, 0, 0];
		for (const p of all) {
			const d = dot(p, way);
			for (let k = 0; k < 3; k++) sum[k]! += d * p[k]!;
		}
		for (const no of without) {
			const d = dot(sum, no);
			for (let k = 0; k < 3; k++) sum[k]! -= d * no[k]!;
		}
		way = unit(sum);
	}
	return way;
}

/** Triangles of a part by their first corner. */
const known = new WeakMap<Part, Map<number, number[]>>();
function facesOf(part: Part) {
	let faces = known.get(part);
	if (!faces) {
		faces = new Map();
		for (let k = 0; k < part.index.length; k += 3) {
			const list = faces.get(part.index[k]!);
			if (list) list.push(k);
			else faces.set(part.index[k]!, [k]);
		}
		known.set(part, faces);
	}
	return faces;
}

/** Lay pieces flat on a card that follows how they bend. */
function picture(
	scan: string,
	all: Piece[],
	stick: Piece,
	wide: number,
): Picture {
	const points = all.flatMap(corners);
	const foot = corners(stick)[0]!;
	const off = (list: Point[]) =>
		list.map((p) => p.map((v, k) => v - foot[k]!) as Point);
	const spine = off(corners(stick));
	const mean = [0, 1, 2].map(
		(k) => spine.reduce((sum, p) => sum + p[k]!, 0) / spine.length,
	) as Point;
	let along = widest(
		spine.map((p) => p.map((v, k) => v - mean[k]!) as Point),
		[],
	);
	// The foot of a stick is its thick end, where the scan starts to count.
	if (dot(along, mean) < 0) along = along.map((v) => -v) as Point;
	const flat = off(points);
	let across = widest(flat, [along]);
	let face = cross(across, along);
	if (face[1] < 0) {
		across = across.map((v) => -v) as Point;
		face = cross(across, along);
	}
	const laid = flat.map((p) => [dot(p, across), dot(p, along), dot(p, face)]);
	const edge = (k: number, pick: (...v: number[]) => number) =>
		laid.reduce((best, p) => pick(best, p[k]!), laid[0]![k]!);
	const box = [
		edge(0, Math.min),
		edge(1, Math.min),
		edge(0, Math.max),
		edge(1, Math.max),
	] as Picture["box"];
	const card: number[] = [];
	for (let row = 0; row < 3; row++)
		for (let c = 0; c < wide; c++) {
			const x = box[0] + ((box[2] - box[0]) * c) / (wide - 1),
				y = box[1] + ((box[3] - box[1]) * row) / 2;
			// Corners with nothing near them take the height of what is next.
			const reach = 0.3 * Math.max(box[2] - box[0], box[3] - box[1]);
			let sum = 0,
				share = 0;
			for (const [a, b, h] of laid) {
				const w =
					Math.exp(-((a! - x) ** 2 + (b! - y) ** 2) / reach ** 2) + 1e-9;
				sum += w * h!;
				share += w;
			}
			for (let k = 0; k < 3; k++)
				card.push(
					foot[k]! + across[k]! * x + along[k]! * y + (face[k]! * sum) / share,
				);
		}
	const uv: number[] = [],
		index: number[] = [];
	let from = 0;
	for (const { part, points } of all) {
		const to = new Map(points.map((i, k) => [i, from + k]));
		for (const i of points) uv.push(part.uv[2 * i]!, part.uv[2 * i + 1]!);
		from += points.length;
		const faces = facesOf(part);
		for (const i of points)
			for (const k of faces.get(i) ?? [])
				for (let c = 0; c < 3; c++) index.push(to.get(part.index[k + c]!)!);
	}
	return {
		scan,
		box,
		place: [0, 0, 0, 0],
		at: laid.flat(),
		uv,
		index,
		card,
		wide,
	};
}

/** Pictures of each twig of a branch, and one of the whole. */
export function pictures(scan: string, { key, pieces }: Branch) {
	const sticks = pieces
		.filter(
			({ kind, size }) =>
				kind === key ||
				(size > 0.1 && pieces.filter((p) => p.kind === kind).length < 3),
		)
		.sort((a, b) => b.size - a.size);
	const gap = (a: Piece, b: Piece) => {
		let least = 1e9;
		const all = corners(b);
		for (const p of corners(a))
			for (const q of all)
				least = Math.min(
					least,
					Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]),
				);
		return least;
	};
	// By chance a copy also hits needles of its neighbours. They do not touch it.
	const whole = sticks.splice(0, 1);
	for (let more = true; more; ) {
		const next = sticks.findIndex((s) => whole.some((t) => gap(s, t) < 0.06));
		more = next >= 0;
		if (more) whole.push(...sticks.splice(next, 1));
	}
	const own = new Map(whole.map((s) => [s, [s]]));
	if (/fir/.test(scan))
		for (const [stick, all] of own) all.push(...sprigs(stick, whole));
	else
		for (const piece of pieces) {
			if (own.has(piece)) continue;
			const [far, best] = whole
				.map((s) => [gap(piece, s), s] as const)
				.reduce((a, b) => (b[0] < a[0] ? b : a));
			if (far < 0.05) own.get(best)!.push(piece);
		}
	return {
		twigs: [...own].map(([stick, all]) => picture(scan, all, stick, 2)),
		whole: picture(scan, [...own.values()].flat(), whole[0]!, 3),
	};
}

/** Twigs in the picture of the young fir, 2048 pixels wide: left, top, width and height,
 * and the foot of the stem from the left. The last one is a single shoot. */
const shoots = [
	[630, 816, 686, 774, 358],
	[1334, 80, 588, 676, 320],
	[384, 92, 496, 548, 242],
	[1096, 196, 112, 280, 48],
] as const;
let seed = 5;
const rand = () => {
	seed = (seed * 16807) % 2147483647;
	return seed / 2147483647;
};
/** The needles of the scanned fir are few and as long as a finger. The same scan has
 * pictures of its twigs with all their needles, so those go on its sticks. */
function sprigs(stick: Piece, branch: Piece[]): Piece[] {
	const all = corners(stick);
	const mean = (list: Point[]) =>
		[0, 1, 2].map(
			(k) => list.reduce((sum, p) => sum + p[k]!, 0) / list.length,
		) as Point;
	const from = (list: Point[], o: Point) =>
		list.map((p) => p.map((v, k) => v - o[k]!) as Point);
	const middle = mean(all),
		cloud = branch.flatMap(corners);
	let along = widest(from(all, middle), []);
	if (dot(along, from([all[0]!], middle)[0]!) > 0)
		along = along.map((v) => -v) as Point;
	const main = widest(from(cloud, mean(cloud)), []);
	let face = cross(main, widest(from(cloud, mean(cloud)), [main]));
	if (face[1] < 0) face = face.map((v) => -v) as Point;
	const run = from(all, middle)
		.map((p) => dot(p, along))
		.sort((a, b) => a - b);
	const [low, high] = [run[0]!, run.at(-1)!];
	/** Middle of the stick at a distance along it. */
	const spine = (t: number): Point => {
		const sum: Point = [0, 0, 0];
		let share = 0;
		for (const p of all) {
			const d = dot(from([p], middle)[0]!, along) - t;
			const w = Math.exp(-((d / 0.06) ** 2)) + 1e-9;
			share += w;
			for (let k = 0; k < 3; k++) sum[k]! += w * p[k]!;
		}
		return sum.map((v) => v / share) as Point;
	};
	const made: Piece[] = [];
	const put = (t: number, turn: number, kind: number, long: number) => {
		const foot = spine(t),
			next = spine(t + 0.03);
		const way = unit(from([next], foot)[0]!);
		const side = unit(cross(way, face)),
			up = cross(side, way);
		const out = way.map(
			(v, k) => v * Math.cos(turn) + side[k]! * Math.sin(turn),
		) as Point;
		const roll = 0.8 * (rand() - 0.5),
			lift = 0.25 * (rand() - 0.6);
		const over = cross(out, up);
		const flat = over.map(
			(v, k) => v * Math.cos(roll) + up[k]! * Math.sin(roll),
		) as Point;
		const [left, top, w, h, stem] = shoots[kind]!;
		const flip = rand() < 0.5 ? -1 : 1;
		const at: number[] = [],
			uv: number[] = [];
		for (const y of [1, 0])
			for (const x of [0, w]) {
				const off = (flip * (x - stem) * long) / h;
				for (let k = 0; k < 3; k++)
					at.push(
						foot[k]! +
							out[k]! * y * long +
							up[k]! * lift * y * long +
							flat[k]! * off,
					);
				uv.push((left + x) / 2048, (top + (1 - y) * h) / 2048);
			}
		const part: Part = {
			material: stick.part.material,
			at: Float32Array.from(at),
			uv: Float32Array.from(uv),
			index: Uint32Array.from([0, 2, 1, 1, 2, 3]),
		};
		made.push({
			part,
			kind: "sprig",
			points: [0, 1, 2, 3],
			middle: foot,
			size: long,
		});
	};
	for (let t = low + 0.05, hand = 1; t < high; t += 0.035, hand = -hand) {
		// Twigs near the tip are younger and shorter.
		const young = Math.min(1, 0.45 + (1.4 * (high - t)) / (high - low));
		put(
			t,
			hand * (0.65 + 0.35 * rand()),
			Math.floor(3 * rand()),
			0.19 * young * (0.8 + 0.4 * rand()),
		);
		put(t, 0.5 * (rand() - 0.5), 3, 0.075);
	}
	put(high - 0.06, 0, Math.floor(3 * rand()), 0.13);
	return made;
}

/** Give each picture a place in rows on a sheet of this width. Returns its height. */
export function pack(
	all: Picture[],
	width: number,
	perMetre: (p: Picture) => number,
) {
	const size = (p: Picture) =>
		[p.box[2] - p.box[0], p.box[3] - p.box[1]].map(
			(v) => Math.ceil(v * perMetre(p)) + 4,
		) as [number, number];
	let x = 0,
		y = 0,
		high = 0;
	for (const p of [...all].sort((a, b) => size(b)[1] - size(a)[1])) {
		const [w, h] = size(p);
		if (x + w > width) [x, y, high] = [0, y + high, 0];
		p.place = [x, y, w, h];
		x += w;
		high = Math.max(high, h);
	}
	return y + high;
}
/** Width of the sheet of pictures, pixels. */
export const WIDE = 2048;
/** Take all scans apart. Gives what the page draws and what it takes the pictures of. */
export function describe(folder: string, ids: string[]) {
	const branches: Branch[] = [],
		of: string[] = [],
		scans: Tree[] = [];
	for (const id of ids) {
		scans.push(...split(`${folder}/${id}`, id, branches));
		while (of.length < branches.length) of.push(id);
	}
	const drawn = branches.map((b, i) => pictures(of[i]!, b));
	const all = drawn.flatMap(({ twigs, whole }) =>
		twigs.length > 1 ? [...twigs, whole] : [whole],
	);
	const high = pack(all, WIDE, (p) =>
		/small/.test(p.scan)
			? 1500
			: drawn.some(({ twigs, whole }) => whole === p && twigs.length > 1)
				? 330
				: 620,
	);
	const round = (list: number[], to = 1e4) =>
		list.map((v) => Math.round(v * to) / to);
	const card = ({ place: [x, y, w, h], card, wide }: Picture) => ({
		place: round([
			(x + 2) / WIDE,
			(y + 2) / high,
			(w - 4) / WIDE,
			(h - 4) / high,
		]),
		card: round(card),
		wide,
	});
	return {
		high,
		pictures: all,
		page: {
			branches: drawn.map(({ twigs, whole }) => ({
				twigs: (twigs.length > 1 ? twigs : [whole]).map(card),
				whole: card(whole),
			})),
			trees: scans.map(({ id, tall, copies, limbs }) => ({
				id,
				tall: round([tall], 1e2)[0],
				// Any first part of the list stands for the whole tree.
				copies: copies
					.map((c) => [rand(), c] as const)
					.sort((a, b) => a[0] - b[0])
					.map(([, [n, m]]) => [n, ...round(m, 1e3)]),
				limbs: limbs.map((l) => round(l, 1e3)),
			})),
		},
	};
}
