import { type Forest, Leaves } from "@snapfzz/physz/forest.js";
import * as T from "three";
import type { crowd } from "./flora.ts";

// Leaves of the plants near the camera, struck by rain. Rust says how far each one bends
// and twists and where drops land. This finds the leaves in the scan and draws them.
/** What counts as a leaf in a scan: at least so long and broad, m, so broad for its
 * length, with so much surface in its outline, and at most so many times as long as the
 * middle one. Stems and twigs are not. */
const LONG = 0.015,
	WIDE = 0.012,
	BROAD = 0.15,
	FULL = 0.24,
	USUAL = 2.5;
/** Leaves in a row of the picture that holds their bends. */
const ROW = 256;

/** Bends a vertex about the foot of its leaf, as `Blade::point` in leaf.rs does. */
export const leafGlsl = `if(dot(tip,tip)>0.){
mat3 grow=mat3(instanceMatrix);vec3 mid=grow*tip;float far=length(mid);mid/=far;
int leaf=int(blade.w+stand+.5);vec2 bend=texelFetch(shaken,ivec2(leaf%${ROW},leaf/${ROW}),0).xy;
vec3 off=grow*(transformed-blade.xyz),face=grow*objectNormal,level=cross(mid,vec3(0.,-1.,0.));
float flat_=length(level),share=clamp(dot(off,mid)/far,0.,1.);
off=spun(off,mid,bend.y);face=spun(face,mid,bend.y);
if(flat_>1e-4){level/=flat_;off=spun(off,level,bend.x*share);face=spun(face,level,bend.x*share);}
transformed=blade.xyz+inside(instanceMatrix,off);
vNormal=normalize(mat3(viewMatrix)*face);}
`;
export const leafAttributes = `attribute vec4 blade;attribute vec3 tip;attribute float stand;uniform highp sampler2D shaken;
vec3 spun(vec3 v,vec3 about,float turn){return v*cos(turn)+cross(about,v)*sin(turn)+about*dot(about,v)*(1.-cos(turn));}
`;

/** Find the leaves of a scan and tell each of its vertices which one it is part of.
 * Returns foot, tip and side of each leaf, m. */
export function bladed(geometry: T.BufferGeometry) {
	const { position } = geometry.attributes as { position: T.BufferAttribute };
	const at = (i: number) => new T.Vector3().fromBufferAttribute(position, i);
	// Vertices at one place are one, whatever their picture.
	const same = new Map<string, number>();
	const root = Array.from({ length: position.count }, (_, i) => {
		const key = at(i)
			.toArray()
			.map((v) => Math.round(v * 1e5))
			.join();
		if (!same.has(key)) same.set(key, i);
		return same.get(key)!;
	});
	const top = (i: number): number => {
		while (root[i] !== i) i = root[i] = root[root[i]!]!;
		return i;
	};
	const { index } = geometry;
	const corner = (k: number) => index?.getX(k) ?? k;
	for (let k = 0; k < (index?.count ?? position.count); k += 3)
		for (const j of [1, 2]) root[top(corner(k + j))] = top(corner(k));
	/** Twice the surface of each piece, m². */
	const cover = new Map<number, number>();
	for (let k = 0; k < (index?.count ?? position.count); k += 3) {
		const [a, b, c] = [0, 1, 2].map((j) => at(corner(k + j)));
		const key = top(corner(k));
		const more = b!.sub(a!).cross(c!.sub(a!)).length();
		cover.set(key, (cover.get(key) ?? 0) + more);
	}
	const pieces = new Map<number, number[]>();
	for (let i = 0; i < position.count; i++) {
		const key = top(i);
		pieces.set(key, [...(pieces.get(key) ?? []), i]);
	}
	const blade = new Float32Array(4 * position.count),
		tip = new Float32Array(3 * position.count);
	const rows: number[][] = [];
	const wood: T.Vector3[] = [];
	const likely: {
		of: number[];
		long: number;
		ends: T.Vector3[];
		side: T.Vector3;
	}[] = [];
	for (const [key, of] of pieces) {
		const points = of.map(at);
		const pair = (from: T.Vector3[]) => {
			// The farthest from any point is one end, and the farthest from that the other.
			const last = (p: T.Vector3) =>
				from.reduce((a, b) => (b.distanceTo(p) > a.distanceTo(p) ? b : a));
			const a = last(from[0]!);
			return [a, last(a)] as const;
		};
		const [a, b] = pair(points);
		const way = b.clone().sub(a);
		const long = way.length();
		way.normalize();
		const across = pair(
			points.map((p) =>
				p.clone().addScaledVector(way, -p.clone().sub(a).dot(way)),
			),
		);
		const side = across[1].clone().sub(across[0]).multiplyScalar(0.5);
		const broad = 2 * side.length();
		const leaf =
			long > LONG &&
			broad > Math.max(WIDE, BROAD * long) &&
			cover.get(key)! > 2 * FULL * long * broad;
		if (leaf) likely.push({ of, long, ends: [a, b], side });
		else wood.push(...points);
	}
	const middle = likely.map((l) => l.long).sort((a, b) => a - b)[
		likely.length >> 1
	];
	const found = likely.filter((l) => l.long < USUAL * middle!);
	for (const l of likely) if (!found.includes(l)) wood.push(...l.of.map(at));
	// Fronds of a fern have no twig. They meet over the middle of the scan.
	if (!wood.length) wood.push(new T.Vector3());
	for (const { of, ends, side } of found) {
		// It hangs on the end that is nearer to a twig.
		const near = (p: T.Vector3) =>
			wood.reduce((d, q) => Math.min(d, q.distanceToSquared(p)), 1e9);
		if (near(ends[0]!) > near(ends[1]!)) ends.reverse();
		const [foot, end] = ends as [T.Vector3, T.Vector3];
		const way = end.clone().sub(foot);
		for (const i of of) {
			blade.set([...foot.toArray(), rows.length], 4 * i);
			tip.set(way.toArray(), 3 * i);
		}
		rows.push([...foot.toArray(), ...way.toArray(), ...side.toArray()]);
	}
	geometry.setAttribute("blade", new T.BufferAttribute(blade, 4));
	geometry.setAttribute("tip", new T.BufferAttribute(tip, 3));
	return rows;
}

/** The leaves of all plants. Each kind has its scan and its copies. */
export function foliage(
	kinds: { geometry: T.BufferGeometry; set: ReturnType<typeof crowd> }[],
	shaken: T.IUniform<T.DataTexture>,
	seed: number,
) {
	const grown = kinds.map(({ geometry }) => bladed(geometry));
	const blades = grown.flatMap((rows, kind) =>
		rows.flatMap((row) => [kind, ...row]),
	);
	/** Where the plants of each kind begin in the list of all. */
	const first: number[] = [];
	const plants = kinds.flatMap(({ set: { places } }, kind) => {
		first.push(
			(first.at(-1) ?? 0) + (kinds[kind - 1]?.set.places.length ?? 0) / 16,
		);
		return Array.from({ length: places.length / 16 }, (_, i) => {
			const m = places.slice(16 * i, 16 * i + 16);
			return [0, 4, 8, 12].flatMap((k) => m.slice(k, k + 3));
		}).flatMap((row) => [kind, ...row]);
	});
	const kindOf = (plant: number) =>
		first.filter((from) => from <= plant).length - 1;
	const leaves = Leaves.grow(
		Float64Array.from(blades),
		Float64Array.from(plants),
		seed,
	);
	const rows = Math.ceil(leaves.most() / ROW);
	shaken.value.dispose();
	const bends = new Float32Array(4 * ROW * rows);
	shaken.value = new T.DataTexture(bends, ROW, rows, T.RGBAFormat, T.FloatType);
	const stands = kinds.map(({ geometry, set }) => {
		const stand = new T.InstancedBufferAttribute(
			new Float32Array(set.places.length / 16),
			1,
		);
		geometry.setAttribute("stand", stand);
		return stand;
	});
	const seen = new T.Vector3(1e9, 0, 0);
	return {
		/** Let them move for `seconds` around the eye. `sorted` tells that other copies are
		 * drawn than before. Returns the drops that land on them. */
		look(forest: Forest, eye: T.Vector3, seconds: number, sorted: boolean) {
			let other = sorted;
			if (eye.distanceTo(seen) > 0.5) {
				seen.copy(eye);
				other = leaves.near(forest, eye.x, eye.y, eye.z) || other;
			}
			if (other) {
				/** Where the leaves of each plant begin. */
				const own = new Map<number, number>();
				let from = 0;
				const shared = [...leaves.rows()].map((plant, i) => {
					const at = from;
					if (i >= kinds.length) own.set(plant, at);
					from += grown[kindOf(plant)]!.length;
					return at;
				});
				for (const [kind, { set }] of kinds.entries()) {
					for (const [k, i] of set.full.entries())
						stands[kind]!.array[k] = own.get(first[kind]! + i) ?? shared[kind]!;
					stands[kind]!.needsUpdate = true;
				}
			}
			leaves.pass(forest, seconds);
			const now = leaves.bends();
			for (let i = 0; i < now.length / 2; i++) {
				bends[4 * i] = now[2 * i]!;
				bends[4 * i + 1] = now[2 * i + 1]!;
			}
			shaken.value.needsUpdate = true;
			const drops = leaves.drops();
			return Array.from({ length: drops.length / 9 }, (_, i) => {
				const [plant, x, y, z, ...rest] = drops.subarray(9 * i, 9 * i + 9);
				// The ground may have carried the plant along since it was planted.
				const kind = kindOf(plant!);
				const at = 16 * (plant! - first[kind]!) + 12;
				const { places } = kinds[kind]!.set;
				return [
					x! + places[at]!,
					y! + places[at + 1]!,
					z! + places[at + 2]!,
					...rest,
				];
			});
		},
	};
}
