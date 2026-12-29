import { physicalLaw } from "@snapfzz/physz/environment.js";
// The dead-end alley: narrow houses with steel shutters, balconies and tangled
// wires around a wet concrete yard. Every slat, bar and bracket is a part of its own.
// What burns, chars or is wet comes from the page, the light from night.ts.
import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Seat } from "./blaze.ts";
import type { Place, Solid, Vec } from "./calls.ts";

/** Facades left and right of the yard, and of the house that closes it. */
export const left = -4;
export const right = 4;
export const end = -24;
/** Heights of the floors. */
export const floors = [0, 3.35, 6.45, 9.45];
/** The lamp of the yard. */
export const lampAt: Vec = [2.05, 6.02, -12.7];

/** Parts of one material, merged. Their places are the places in the world. */
export function pile() {
	const parts: T.BufferGeometry[] = [];
	return {
		add(shape: T.BufferGeometry, at: T.Matrix4, tint: T.Color) {
			const g = shape.index ? shape.toNonIndexed() : shape.clone();
			const { count } = g.getAttribute("position");
			const color = new Float32Array(3 * count);
			for (let i = 0; i < count; i++) tint.toArray(color, 3 * i);
			g.setAttribute("color", new T.BufferAttribute(color, 3));
			parts.push(g.applyMatrix4(at));
		},
		mesh(material: T.Material) {
			const mesh = new T.Mesh(mergeGeometries(parts), material);
			mesh.castShadow = mesh.receiveShadow = true;
			for (const part of parts) part.dispose();
			return mesh;
		},
	};
}
type Pile = ReturnType<typeof pile>;
type Piles = Record<
	"plaster" | "concrete" | "steel" | "iron" | "dull" | "wires",
	Pile
>;

const box = new T.BoxGeometry(1, 1, 1);
const rod = new T.CylinderGeometry(1, 1, 1, 10, 1);
const steels = {
	green: 0x5f7f6c,
	teal: 0x5f8a8a,
	cream: 0xb7ab8d,
	grey: 0x8d9291,
	blue: 0x5d748c,
	brown: 0x7a5a45,
	white: 0xc9c8c0,
	dark: 0x34383a,
};
type Steel = keyof typeof steels;

/** Draws on one facade: u runs along it to the right, y up and w out of it. */
function facade(
	piles: Piles,
	blocks: T.Box3[],
	at: [x: number, z: number],
	side: "left" | "right" | "end",
	rand: () => number,
) {
	const out: Vec = { left: [1, 0, 0], right: [-1, 0, 0], end: [0, 0, 1] }[
		side
	] as Vec;
	const w = new T.Vector3(...out);
	const y = new T.Vector3(0, 1, 0);
	const u = new T.Vector3().crossVectors(y, w);
	const turn = new T.Quaternion().setFromRotationMatrix(
		new T.Matrix4().makeBasis(u, y, w),
	);
	const m = new T.Matrix4();
	const spin = new T.Quaternion();
	const size = new T.Vector3();
	const spot = (a: number, b: number, c: number) =>
		new T.Vector3(at[0], 0, at[1])
			.addScaledVector(u, a)
			.addScaledVector(y, b)
			.addScaledVector(w, c);
	const tint = new T.Color();
	const self = {
		out: [out[0], out[2]] as [number, number],
		along: [u.x, u.z] as [number, number],
		spot: (a: number, b: number, c: number): Vec =>
			spot(a, b, c).toArray() as Vec,
		/** A box around a middle. A large one also stops light and water. */
		box(
			into: Pile,
			[a, b, c]: Vec,
			[du, dy, dw]: Vec,
			color: T.ColorRepresentation,
			{
				round = 0,
				lean = 0,
				roll = 0,
				vary = 0.1,
				solid = false,
				shape = undefined as T.BufferGeometry | undefined,
			} = {},
		) {
			spin.setFromEuler(new T.Euler(lean, 0, roll)).premultiply(turn);
			const made =
				shape ?? (round ? new RoundedBoxGeometry(du, dy, dw, 2, round) : box);
			if (round || shape) size.set(1, 1, 1);
			else size.set(du, dy, dw);
			m.compose(spot(a, b, c), spin, size);
			tint.set(color).multiplyScalar(1 + vary * (rand() - 0.5));
			into.add(made, m, tint);
			if (round) made.dispose();
			if (solid)
				blocks.push(
					new T.Box3().setFromPoints([
						spot(a - du / 2, b - dy / 2, c - dw / 2),
						spot(a + du / 2, b + dy / 2, c + dw / 2),
					]),
				);
		},
		/** A round bar from one point to another. */
		bar(
			into: Pile,
			from: Vec,
			to: Vec,
			radius: number,
			color: T.ColorRepresentation,
		) {
			const [p, q] = [spot(...from), spot(...to)];
			const way = q.clone().sub(p);
			const long = way.length();
			m.compose(
				p.add(q).multiplyScalar(0.5),
				spin.setFromUnitVectors(y, way.divideScalar(long)),
				size.set(radius, long, radius),
			);
			into.add(rod, m, tint.set(color));
		},
	};
	return self;
}
type Facade = ReturnType<typeof facade>;

type Hole = {
	/** Middle along the facade, width, foot and top. */
	u: number;
	wide: number;
	low: number;
	high: number;
	fill: "folding" | "roller" | "gate" | "window" | "door";
	steel?: Steel;
	/** Light behind the curtain of a window. */
	lit?: "warm" | "cool";
};
type House = {
	side: "left" | "right" | "end";
	/** Along the facade from its left end, looking at it. */
	at: [x: number, z: number];
	wide: number;
	high: number;
	wall: number;
	holes: Hole[];
	balconies?: {
		u: number;
		wide: number;
		floor: number;
		deep: number;
		rail: "bars" | "cage" | "wall";
		steel: Steel;
	}[];
	awnings?: { u: number; wide: number; y: number; deep: number }[];
	coolers?: [u: number, y: number, w: number][];
	pipes?: number[];
};

const thick = 0.24;
export const houses: House[] = [
	// Left, from the street to the back.
	{
		side: "left",
		at: [left - 0.05, 5.4],
		wide: 7.6,
		high: 7.4,
		wall: 0xc9b795,
		holes: [
			{
				u: 1.9,
				wide: 2.9,
				low: 0.12,
				high: 2.75,
				fill: "roller",
				steel: "grey",
			},
			{
				u: 5.5,
				wide: 3,
				low: 0.12,
				high: 2.75,
				fill: "folding",
				steel: "cream",
			},
			{
				u: 5.4,
				wide: 1.7,
				low: 4.3,
				high: 5.75,
				fill: "window",
				steel: "dark",
			},
		],
		balconies: [
			{ u: 5.4, wide: 3.6, floor: 1, deep: 0.9, rail: "wall", steel: "dark" },
		],
		pipes: [7.35],
	},
	{
		side: "left",
		at: [left, -2.2],
		wide: 5.6,
		high: 7.2,
		wall: 0xd9b278,
		holes: [
			{
				u: 2.75,
				wide: 3.5,
				low: 0.12,
				high: 2.8,
				fill: "folding",
				steel: "green",
			},
			{
				u: 1.75,
				wide: 1.5,
				low: 4.25,
				high: 5.8,
				fill: "window",
				steel: "green",
			},
			{ u: 4, wide: 0.95, low: 3.42, high: 5.7, fill: "door", steel: "green" },
		],
		balconies: [
			{ u: 2.8, wide: 4.7, floor: 1, deep: 1.05, rail: "bars", steel: "white" },
		],
		coolers: [[4.95, 5.95, 0.32]],
		pipes: [0.2],
	},
	{
		side: "left",
		at: [left - 0.12, -7.8],
		wide: 5.5,
		high: 10.3,
		wall: 0xa9c2b2,
		holes: [
			{
				u: 2.6,
				wide: 3.3,
				low: 0.12,
				high: 2.8,
				fill: "roller",
				steel: "blue",
			},
			{ u: 3.7, wide: 1.5, low: 4.3, high: 5.8, fill: "window", lit: "warm" },
			{
				u: 1.5,
				wide: 0.95,
				low: 3.42,
				high: 5.7,
				fill: "door",
				steel: "brown",
			},
			{ u: 2.6, wide: 2.4, low: 7.3, high: 8.8, fill: "window", steel: "dark" },
		],
		balconies: [
			{ u: 2.7, wide: 4.4, floor: 1, deep: 1.05, rail: "bars", steel: "teal" },
			{ u: 2.6, wide: 3.4, floor: 2, deep: 0.7, rail: "cage", steel: "dark" },
		],
		pipes: [5.3],
	},
	{
		side: "left",
		at: [left + 0.05, -13.3],
		wide: 5.2,
		high: 10.1,
		wall: 0xe0c489,
		holes: [
			{
				u: 2.2,
				wide: 2.8,
				low: 0.12,
				high: 2.75,
				fill: "folding",
				steel: "teal",
			},
			{
				u: 4.45,
				wide: 0.9,
				low: 0.12,
				high: 2.3,
				fill: "door",
				steel: "brown",
			},
			{
				u: 2.5,
				wide: 2.6,
				low: 4.2,
				high: 5.8,
				fill: "window",
				steel: "green",
			},
			{ u: 2.5, wide: 1.6, low: 7.3, high: 8.8, fill: "window", lit: "cool" },
		],
		awnings: [{ u: 2.4, wide: 4.2, y: 3.05, deep: 1.15 }],
		coolers: [[4.4, 5, 0.3]],
		pipes: [0.15],
	},
	{
		side: "left",
		at: [left + 0.5, -18.5],
		wide: 5.5,
		high: 9.4,
		wall: 0xcdbfa6,
		holes: [
			{
				u: 2.6,
				wide: 3,
				low: 0.12,
				high: 2.75,
				fill: "folding",
				steel: "cream",
			},
			{ u: 2.6, wide: 1.8, low: 4.3, high: 5.8, fill: "window", steel: "dark" },
			{ u: 2.6, wide: 1.8, low: 7.3, high: 8.6, fill: "window", steel: "dark" },
		],
		balconies: [
			{ u: 2.6, wide: 3.2, floor: 1, deep: 0.75, rail: "cage", steel: "dark" },
		],
	},
	// Right, from the back to the street.
	{
		side: "right",
		at: [right - 0.35, -24],
		wide: 5.2,
		high: 10.4,
		wall: 0xb9b3a4,
		holes: [
			{
				u: 2.6,
				wide: 2.9,
				low: 0.12,
				high: 2.75,
				fill: "folding",
				steel: "green",
			},
			{ u: 2.6, wide: 2, low: 4.3, high: 5.8, fill: "window", steel: "dark" },
			{ u: 2.6, wide: 2, low: 7.3, high: 8.8, fill: "window", lit: "warm" },
		],
		awnings: [{ u: 2.6, wide: 3.8, y: 3.05, deep: 1.1 }],
	},
	{
		side: "right",
		at: [right, -18.8],
		wide: 5.3,
		high: 10.2,
		wall: 0xd4c39c,
		holes: [
			{
				u: 2.7,
				wide: 3.1,
				low: 0.12,
				high: 2.8,
				fill: "folding",
				steel: "grey",
			},
			{ u: 2.7, wide: 2.4, low: 4.2, high: 5.8, fill: "window", steel: "teal" },
			{ u: 2.7, wide: 1.6, low: 7.3, high: 8.8, fill: "window", steel: "dark" },
		],
		balconies: [
			{ u: 2.7, wide: 4, floor: 1, deep: 0.8, rail: "wall", steel: "dark" },
			{ u: 2.7, wide: 3.4, floor: 2, deep: 0.7, rail: "bars", steel: "dark" },
		],
		coolers: [[4.8, 6.9, 0.3]],
		pipes: [0.2],
	},
	{
		side: "right",
		at: [right + 0.08, -13.5],
		wide: 5.4,
		high: 7.3,
		wall: 0xc8a48f,
		holes: [
			{ u: 2.2, wide: 3, low: 0.12, high: 2.8, fill: "folding", steel: "teal" },
			{
				u: 4.55,
				wide: 0.95,
				low: 0.12,
				high: 2.35,
				fill: "door",
				steel: "green",
			},
			{ u: 2.3, wide: 1.5, low: 4.3, high: 5.8, fill: "window", lit: "cool" },
			{ u: 4.3, wide: 0.95, low: 3.42, high: 5.7, fill: "door", steel: "teal" },
		],
		balconies: [
			{ u: 2.9, wide: 4.6, floor: 1, deep: 1, rail: "bars", steel: "grey" },
		],
		pipes: [5.25],
	},
	{
		side: "right",
		at: [right - 0.04, -8.1],
		wide: 5.2,
		high: 10.2,
		wall: 0xcfc9ba,
		holes: [
			{
				u: 2.6,
				wide: 3.4,
				low: 0.12,
				high: 2.8,
				fill: "folding",
				steel: "green",
			},
			{ u: 2.6, wide: 2.2, low: 4.3, high: 5.8, fill: "window", steel: "dark" },
			{ u: 2.6, wide: 1.6, low: 7.3, high: 8.8, fill: "window", steel: "dark" },
		],
		awnings: [{ u: 2.6, wide: 4.6, y: 3.1, deep: 1.35 }],
		coolers: [[0.75, 4.6, 0.3]],
	},
	{
		side: "right",
		at: [right + 0.05, -2.9],
		wide: 8.3,
		high: 7.6,
		wall: 0xd8caa6,
		holes: [
			{
				u: 2.1,
				wide: 3,
				low: 0.12,
				high: 2.75,
				fill: "folding",
				steel: "cream",
			},
			{ u: 6, wide: 3, low: 0.12, high: 2.75, fill: "roller", steel: "grey" },
			{ u: 2.2, wide: 1.6, low: 4.3, high: 5.8, fill: "window", steel: "dark" },
		],
		balconies: [
			{ u: 2.3, wide: 3.8, floor: 1, deep: 0.95, rail: "bars", steel: "dark" },
		],
	},
	{
		side: "end",
		at: [-3.7, end],
		wide: 7.5,
		high: 9.6,
		wall: 0xd6bd90,
		holes: [
			{ u: 3.75, wide: 3.3, low: 0.1, high: 2.6, fill: "gate", steel: "teal" },
			{
				u: 6.35,
				wide: 0.95,
				low: 0.12,
				high: 2.3,
				fill: "door",
				steel: "brown",
			},
			{
				u: 2.4,
				wide: 1.9,
				low: 4.2,
				high: 5.8,
				fill: "window",
				steel: "white",
			},
			{
				u: 5.1,
				wide: 1.5,
				low: 4.2,
				high: 5.8,
				fill: "window",
				steel: "white",
			},
			{ u: 2.6, wide: 2.2, low: 7.2, high: 8.6, fill: "window", lit: "cool" },
			{ u: 5.2, wide: 1.4, low: 7.2, high: 8.6, fill: "window", steel: "dark" },
		],
		balconies: [
			{ u: 3.75, wide: 6.6, floor: 1, deep: 1, rail: "bars", steel: "white" },
			{ u: 3.75, wide: 6.6, floor: 2, deep: 1.1, rail: "wall", steel: "dark" },
		],
		coolers: [[6.45, 4.9, 0.3]],
		pipes: [0.25, 7.2],
	},
];

const facing = { left: [1, 0, 0], right: [-1, 0, 0], end: [0, 0, 1] } as const;
/** A point of a house in the world. */
function on({ side, at }: House, u: number, y: number, w: number): Vec {
	if (side === "left") return [at[0] + w, y, at[1] - u];
	if (side === "right") return [at[0] - w, y, at[1] + u];
	return [at[0] + u, y, at[1] + w];
}
type Cell = Place["cells"][number] & { house: House };
const opening = (name: string, house: House, hole: number, start = false) => {
	const { u, wide, low, high, fill } = house.holes[hole];
	return {
		name,
		kind: fill === "window" ? "window" : "door",
		at: on(house, u, (low + high) / 2, 0.02),
		normal: [...facing[house.side]] as Vec,
		size: [wide, high - low] as [number, number],
		house,
		...(start ? { start } : {}),
	};
};
const terrace = (name: string, house: House, which: number) => {
	const { u, wide, floor, deep } = house.balconies![which];
	return {
		name,
		kind: "balcony",
		at: on(house, u, floors[floor] + 0.7, deep - 0.25),
		normal: [...facing[house.side]] as Vec,
		size: [wide * 0.8, 1.2] as [number, number],
		house,
	};
};
const [, l1, l2, l3, , , r3, r2, r1, , last] = houses;
const cells: Cell[] = [
	opening("left shutter", l1, 0, true),
	terrace("left balcony", l1, 0),
	opening("left window", l1, 1),
	opening("blue shutter", l2, 0),
	terrace("middle balcony", l2, 0),
	opening("left far shutter", l3, 0),
	opening("left far window", l3, 2),
	opening("right near shutter", r1, 0),
	opening("right near window", r1, 1),
	opening("right shutter", r2, 0),
	terrace("right balcony", r2, 0),
	opening("right far window", r3, 1),
	opening("gate", last, 0),
	opening("end window", last, 2),
];

const middle = l2.balconies![0];
const back = last.balconies![0];
/** On a balcony, by its rail, with the ladder at it. */
const waits = (spot: string, house: House, u: number, deep: number) => {
	const top = floors[1] + 1.12;
	return {
		spot,
		at: on(house, u, floors[1], deep - 0.42),
		height: 1.64,
		ladder: {
			foot: on(house, u, 0, deep + 1.38),
			top: on(house, u, top, deep + 0.06),
		},
	};
};
export const alley: Place = {
	camera: { position: [0.35, 1.68, 0.4], target: [-0.15, 2.5, -14], fovY: 44 },
	nozzle: [0.5, 1.2, -0.4],
	entry: [0, 0, -20],
	people: [
		waits("middle balcony", l2, middle.u + 0.9, middle.deep),
		waits("balcony of the end house", last, back.u + 0.5, back.deep),
	],
	cells: cells.map(({ house: _, ...cell }) => cell),
};
export const seats: Seat[] = cells.map(({ house, kind, at, size, normal }) => {
	const [x, y, z] = at;
	const foot = y - size[1] * 0.48;
	const upright = kind === "door";
	// A balcony or an awning over the opening turns the flames out into the yard.
	const over = [
		...(house.balconies ?? []).map(({ floor, deep }) => [floors[floor], deep]),
		...(house.awnings ?? []).map(({ y, deep }) => [y, deep]),
	]
		.filter(([y]) => y > at[1])
		.sort((a, b) => a[0] - b[0])[0];
	const out = kind === "balcony" ? -0.1 : 0.14;
	return {
		foot: [x + normal[0] * out, foot, z + normal[2] * out],
		span: Math.max(0.1, size[0] / 2 - 0.35),
		along: house.side === "end" ? [1, 0] : [0, 1],
		outward: [normal[0], normal[2]],
		deep: upright ? 0.45 : 0.4,
		lid:
			over && over[0] - foot < 4.5
				? [over[0] - foot, over[1] + 0.15]
				: undefined,
	};
});

export type Built = {
	group: T.Group;
	piles: Piles;
	/** Large boxes that stop light and water. */
	blocks: T.Box3[];
	panes: {
		at: Vec;
		size: [number, number];
		side: House["side"];
		lit?: "warm" | "cool";
	}[];
	/** Where scans stand: name, place, turn about y and size. */
	props: [string, Vec, number, number][];
	/** Pictures on walls. */
	signs: {
		text: string;
		at: Vec;
		side: House["side"];
		size: [number, number];
	}[];
};

export function build(rand: () => number): Built {
	const piles: Piles = {
		plaster: pile(),
		concrete: pile(),
		steel: pile(),
		iron: pile(),
		dull: pile(),
		wires: pile(),
	};
	const blocks: T.Box3[] = [];
	const panes: Built["panes"] = [];
	const props: Built["props"] = [];
	const signs: Built["signs"] = [];
	for (const house of houses) {
		const f = facade(piles, blocks, house.at, house.side, rand);
		raise(house, f, piles, panes, props, rand);
	}
	yardParts(piles, blocks, props, signs, rand);
	return { group: new T.Group(), piles, blocks, panes, props, signs };
}

function raise(
	house: House,
	f: Facade,
	piles: Piles,
	panes: Built["panes"],
	props: Built["props"],
	rand: () => number,
) {
	const { wide, high, wall, holes, side } = house;
	const { plaster, concrete, steel, iron, dull } = piles;
	const grey = 0xb4aea2;
	// The wall between the openings, storey by storey.
	const levels = [...floors.filter((y) => y < high - 0.5), high];
	for (let i = 0; i + 1 < levels.length; i++) {
		const [low, top] = [levels[i], levels[i + 1]];
		const cuts = holes
			.filter(({ low: y }) => y >= low - 0.01 && y < top)
			.sort((a, b) => a.u - b.u);
		let from = 0;
		const brick = (a: number, b: number, y0: number, y1: number) => {
			if (b - a > 0.01 && y1 - y0 > 0.01)
				f.box(
					plaster,
					[(a + b) / 2, (y0 + y1) / 2, -thick / 2],
					[b - a, y1 - y0, thick],
					wall,
					{ vary: 0, solid: true },
				);
		};
		for (const { u, wide: w, low: y0, high: y1 } of cuts) {
			brick(from, u - w / 2, low, top);
			brick(u - w / 2, u + w / 2, low, y0);
			brick(u - w / 2, u + w / 2, y1, top);
			from = u + w / 2;
		}
		brick(from, wide, low, top);
		// A ledge at every floor, stained by the rain.
		if (i)
			f.box(concrete, [wide / 2, low, 0.05], [wide - 0.02, 0.13, 0.2], grey, {
				round: 0.012,
			});
	}
	// Piers between the houses stand out a little.
	for (const u of [0.11, wide - 0.11])
		f.box(plaster, [u, high / 2, 0.03], [0.22, high, 0.12], wall, {
			round: 0.012,
			vary: 0.12,
		});
	f.box(
		concrete,
		[wide / 2, high + 0.05, -0.02],
		[wide + 0.06, 0.12, 0.42],
		grey,
		{
			round: 0.015,
		},
	);
	// Nothing is seen through an opening but dark.
	f.box(dull, [wide / 2, high / 2, -0.62], [wide, high, 0.05], 0x070707, {
		solid: true,
	});
	f.box(concrete, [wide / 2, 0.06, 0.12], [wide - 0.3, 0.12, 0.75], 0x9d978b, {
		round: 0.02,
		solid: true,
	});

	for (const hole of holes) fillHole(hole, house, f, piles, panes, rand);

	for (const b of house.balconies ?? []) {
		const y = floors[b.floor];
		const paint = steels[b.steel];
		const [u0, u1] = [b.u - b.wide / 2, b.u + b.wide / 2];
		f.box(concrete, [b.u, y - 0.08, b.deep / 2], [b.wide, 0.16, b.deep], grey, {
			round: 0.015,
			solid: true,
		});
		f.box(concrete, [b.u, y - 0.03, b.deep], [b.wide + 0.05, 0.2, 0.09], grey, {
			round: 0.012,
		});
		for (const u of [u0 + 0.25, u1 - 0.25])
			f.box(
				concrete,
				[u, y - 0.26, b.deep * 0.4],
				[0.16, 0.24, b.deep * 0.8],
				grey,
				{ round: 0.012 },
			);
		// Three sides of rail: the two ends and the front.
		const runs: [Vec, Vec][] = [
			[
				[u0 + 0.04, y, 0.02],
				[u0 + 0.04, y, b.deep - 0.04],
			],
			[
				[u0 + 0.04, y, b.deep - 0.04],
				[u1 - 0.04, y, b.deep - 0.04],
			],
			[
				[u1 - 0.04, y, b.deep - 0.04],
				[u1 - 0.04, y, 0.02],
			],
		];
		const foot = b.rail === "wall" ? 0.62 : 0.06;
		const top = b.rail === "cage" ? 2.35 : 1.0;
		if (b.rail === "wall") {
			const half = 0.31;
			f.box(
				plaster,
				[b.u, y + half, b.deep - 0.05],
				[b.wide, 0.62, 0.1],
				wall,
				{
					solid: true,
				},
			);
			for (const u of [u0 + 0.05, u1 - 0.05])
				f.box(plaster, [u, y + half, b.deep / 2], [0.1, 0.62, b.deep], wall);
		}
		for (const [p, q] of runs) {
			const long = Math.hypot(q[0] - p[0], q[2] - p[2]);
			const at = (s: number, h: number): Vec => [
				p[0] + (q[0] - p[0]) * s,
				y + h,
				p[2] + (q[2] - p[2]) * s,
			];
			for (const h of b.rail === "cage"
				? [foot, 0.95, 1.62, top]
				: [foot, top - 0.16, top])
				f.bar(steel, at(0, h), at(1, h), h === top ? 0.022 : 0.013, paint);
			const count = Math.max(1, Math.round(long / 0.115));
			for (let k = 0; k <= count; k++)
				f.bar(
					steel,
					at(k / count, foot),
					at(k / count, top),
					k % 9 && k !== count ? 0.0075 : 0.016,
					paint,
				);
			// Rings between the two upper rails.
			if (b.rail === "bars")
				for (let k = 0; k < count; k += 2) {
					const ring = new T.TorusGeometry(0.056, 0.006, 5, 14);
					if (p[0] === q[0]) ring.rotateY(Math.PI / 2);
					f.box(steel, at((k + 0.5) / count, top - 0.08), [1, 1, 1], paint, {
						shape: ring,
						vary: 0,
					});
					ring.dispose();
				}
		}
		if (b.rail === "cage") {
			const roof = wave(b.wide + 0.3, b.deep + 0.35);
			f.box(iron, [b.u, y + 2.5, b.deep / 2 + 0.05], [1, 1, 1], 0xb0aba2, {
				shape: roof,
				lean: 0.16,
			});
			roof.dispose();
		}
		// What people keep on a balcony.
		const drop = (name: string, u: number, w: number, size: number) =>
			props.push([name, f.spot(u, y, w), rand() * 6.28, size]);
		if (b.floor === 1 && b.rail !== "cage") {
			drop("spiky", u0 + 0.4, b.deep - 0.24, 1);
			drop("leafy", u1 - 0.42, b.deep - 0.34, 0.62);
			if (rand() > 0.4) drop("bush", u0 + 0.9, b.deep - 0.3, 0.8);
		} else drop("leafy", b.u + 0.5, b.deep - 0.35, 0.55);
	}
	for (const { u, wide: w, y, deep } of house.awnings ?? []) {
		const lean = 0.24;
		const sheet = wave(w, deep / Math.cos(lean));
		const drop = Math.tan(lean) * deep;
		f.box(iron, [u, y - drop / 2 + 0.05, deep / 2], [1, 1, 1], 0xa89f92, {
			shape: sheet,
			lean,
		});
		sheet.dispose();
		blocksUnder(f, dull, u, y - drop / 2, w, deep);
		for (const s of [-0.46, -0.15, 0.15, 0.46]) {
			f.bar(
				steel,
				[u + s * w, y, 0],
				[u + s * w, y - drop, deep],
				0.014,
				0x4a4038,
			);
			f.bar(
				steel,
				[u + s * w, y - 0.75, 0],
				[u + s * w, y - drop * 0.75, deep * 0.75],
				0.011,
				0x4a4038,
			);
		}
		f.bar(
			steel,
			[u - w / 2, y - drop, deep],
			[u + w / 2, y - drop, deep],
			0.016,
			0x4a4038,
		);
	}
	for (const [u, y, w] of house.coolers ?? []) {
		const turned = { left: Math.PI / 2, right: -Math.PI / 2, end: 0 }[side];
		props.push(["cooler", f.spot(u, y, w), turned, 0.95]);
		for (const s of [-0.28, 0.28])
			f.bar(
				steel,
				[u + s, y - 0.02, 0],
				[u + s, y - 0.02, 0.55],
				0.015,
				0x4a4038,
			);
		// Its hose drips down the wall.
		f.bar(
			dull,
			[u + 0.42, y, 0.04],
			[u + 0.42, Math.max(0.2, y - 3.4), 0.03],
			0.011,
			0xa9a69c,
		);
	}
	for (const u of house.pipes ?? []) {
		f.bar(dull, [u, 0.1, 0.13], [u, high - 0.1, 0.13], 0.045, 0x8f8c84);
		for (let y = 1; y < high; y += 1.55)
			f.bar(dull, [u, y, 0.13], [u, y + 0.09, 0.13], 0.056, 0x7d7a72);
	}
	// On the roof.
	if (rand() > 0.35) {
		const u = wide * (0.3 + 0.4 * rand());
		const tank = new T.CapsuleGeometry(0.46, 1.1, 8, 20).rotateZ(Math.PI / 2);
		f.box(steel, [u, high + 1.15, -1.1], [1, 1, 1], 0xd8dcdc, { shape: tank });
		tank.dispose();
		for (const s of [-0.5, 0.5])
			f.box(steel, [u + s, high + 0.4, -1.1], [0.05, 0.75, 0.8], 0x5a5148);
	}
	const u = wide * rand();
	f.bar(steel, [u, high, -0.6], [u, high + 1.9, -0.6], 0.012, 0x77736b);
	for (let k = 0; k < 6; k++)
		f.bar(
			steel,
			[u - 0.32 + k * 0.02, high + 1.75, -0.95 + k * 0.13],
			[u + 0.32 - k * 0.02, high + 1.75, -0.95 + k * 0.13],
			0.005,
			0x8f8b82,
		);
}
/** The awning stops light and water too. */
function blocksUnder(
	f: Facade,
	into: Pile,
	u: number,
	y: number,
	wide: number,
	deep: number,
) {
	f.box(into, [u, y, deep / 2], [wide, 0.012, deep * 0.9], 0x15130f, {
		solid: true,
		lean: 0.24,
	});
}
/** A sheet of corrugated iron, waves running down its slope. */
function wave(wide: number, deep: number) {
	const steps = Math.round(wide / 0.0127);
	const g = new T.PlaneGeometry(wide, deep, steps, 1).rotateX(-Math.PI / 2);
	const { position, uv } = g.attributes;
	for (let i = 0; i < position.count; i++) {
		const x = position.getX(i);
		position.setY(i, 0.009 * Math.sin((x * 2 * Math.PI) / 0.076));
		uv.setXY(i, x / 1.2, position.getZ(i) / 1.2);
	}
	g.computeVertexNormals();
	return g;
}

function fillHole(
	{ u, wide, low, high, fill, steel: name = "dark", lit }: Hole,
	{ side }: House,
	f: Facade,
	{ concrete, steel, dull }: Piles,
	panes: Built["panes"],
	rand: () => number,
) {
	const paint = steels[name];
	const tall = high - low;
	const y = (low + high) / 2;
	const [a, b] = [u - wide / 2, u + wide / 2];
	if (fill === "folding") {
		// A folding gate: channels of sheet that overlap, on a rail, with a lattice.
		const head = 0.42;
		const top = high - head;
		const leaf = 0.092;
		const count = Math.round(wide / leaf);
		const gap = 0.5 + 0.35 * rand();
		for (let k = 0; k < count; k++) {
			const x = a + (k + 0.5) * (wide / count);
			const deep = k % 2 ? -0.1 : -0.075;
			f.box(
				steel,
				[x, (low + top) / 2, deep],
				[leaf * 0.94, top - low, 0.012],
				paint,
				{
					vary: 0.22,
				},
			);
			if (k % 2 === 0)
				f.box(
					steel,
					[x - leaf * 0.46, (low + top) / 2, deep + 0.012],
					[0.012, top - low, 0.034],
					paint,
				);
		}
		for (const h of [0.03, 0.97])
			f.box(
				steel,
				[u, low + (top - low) * h, -0.055],
				[wide, 0.045, 0.03],
				paint,
			);
		f.box(
			steel,
			[u + (gap - 0.5) * 0.3, low + 1.05, -0.05],
			[0.035, 0.2, 0.05],
			0x55504a,
		);
		// Vents over the gate.
		f.box(concrete, [u, top + 0.035, -0.09], [wide, 0.07, 0.16], 0xa39c8f);
		const bars = Math.round(wide / 0.13);
		for (let k = 0; k <= bars; k++)
			f.box(
				steel,
				[a + (k * wide) / bars, top + 0.25, -0.1],
				[0.014, 0.36, 0.014],
				paint,
			);
		for (const h of [0.16, 0.3])
			f.box(steel, [u, top + h, -0.1], [wide, 0.016, 0.02], paint);
	} else if (fill === "roller") {
		const slat = 0.082;
		const count = Math.floor((tall - 0.26) / slat);
		for (let k = 0; k < count; k++)
			f.box(
				steel,
				[u, low + (k + 0.5) * slat, -0.1],
				[wide - 0.05, slat * 0.98, 0.014],
				paint,
				{ lean: 0.2, vary: 0.05 },
			);
		f.box(steel, [u, high - 0.12, -0.05], [wide, 0.26, 0.2], paint, {
			round: 0.012,
		});
		for (const x of [a + 0.025, b - 0.025])
			f.box(steel, [x, y, -0.07], [0.055, tall, 0.09], paint);
		f.box(steel, [u, low + 0.05, -0.08], [wide - 0.06, 0.1, 0.05], paint);
	} else if (fill === "gate") {
		// Two leaves: sheet below, bars above.
		for (const s of [-1, 1]) {
			const m = u + (s * wide) / 4;
			const w = wide / 2 - 0.03;
			const cut = low + tall * 0.6;
			f.box(steel, [m, (low + cut) / 2, -0.08], [w, cut - low, 0.016], paint, {
				vary: 0.12,
			});
			for (const x of [m - w / 2 + 0.03, m, m + w / 2 - 0.03])
				f.box(steel, [x, y, -0.06], [0.05, tall, 0.045], paint);
			for (const h of [low + 0.05, low + tall * 0.3, cut, high - 0.04])
				f.box(steel, [m, h, -0.058], [w, 0.05, 0.045], paint);
			for (let k = 1; k < 13; k++)
				f.bar(
					steel,
					[m - w / 2 + (k * w) / 13, cut, -0.07],
					[m - w / 2 + (k * w) / 13, high, -0.07],
					0.009,
					paint,
				);
		}
		f.box(steel, [u + 0.09, low + 1.05, -0.02], [0.12, 0.05, 0.03], 0x3c3936);
		panes.push({ at: f.spot(u, y, -0.24), size: [wide, tall], side });
	} else {
		const door = fill === "door";
		const wood = 0x6d5b48;
		const trim = name === "dark" ? wood : paint;
		for (const x of [a + 0.03, b - 0.03])
			f.box(dull, [x, y, -0.08], [0.06, tall, 0.09], trim);
		for (const h of [low + 0.03, high - 0.03])
			f.box(dull, [u, h, -0.08], [wide, 0.06, 0.09], trim);
		if (door) {
			// Two leaves of louvres.
			for (const s of [-1, 1]) {
				const m = u + (s * (wide - 0.12)) / 4;
				const w = (wide - 0.14) / 2;
				for (const x of [m - w / 2 + 0.035, m + w / 2 - 0.035])
					f.box(dull, [x, y, -0.12], [0.07, tall - 0.12, 0.035], trim);
				for (const h of [low + 0.12, y - 0.1, high - 0.12])
					f.box(dull, [m, h, -0.12], [w, 0.1, 0.035], trim);
				for (let h = low + 0.22; h < high - 0.2; h += 0.05)
					f.box(dull, [m, h, -0.125], [w - 0.12, 0.045, 0.01], trim, {
						lean: 0.6,
					});
			}
			return;
		}
		f.box(
			concrete,
			[u, low - 0.05, 0.05],
			[wide + 0.24, 0.08, 0.26],
			0xb4aea2,
			{
				round: 0.01,
			},
		);
		f.box(concrete, [u, high + 0.1, 0.1], [wide + 0.3, 0.07, 0.4], 0xb4aea2, {
			round: 0.01,
		});
		const sashes = Math.max(2, Math.round(wide / 0.62));
		for (let k = 0; k <= sashes; k++)
			f.box(
				dull,
				[a + 0.05 + (k * (wide - 0.1)) / sashes, y, -0.1],
				[0.05, tall - 0.1, 0.04],
				trim,
			);
		f.box(dull, [u, high - 0.42, -0.1], [wide - 0.1, 0.045, 0.04], trim);
		panes.push({ at: f.spot(u, y, -0.115), size: [wide, tall], side, lit });
		// Burglar bars in front.
		const bars = Math.round(wide / 0.12);
		for (let k = 0; k <= bars; k++)
			f.bar(
				steel,
				[a + (k * wide) / bars, low, 0.02],
				[a + (k * wide) / bars, high, 0.02],
				0.0065,
				0x4c4a46,
			);
		for (const h of [0.06, 0.34, 0.66, 0.94])
			f.bar(
				steel,
				[a, low + h * tall, 0.02],
				[b, low + h * tall, 0.02],
				0.008,
				0x4c4a46,
			);
		// Shutters stand open against the wall.
		if (name !== "dark" && name !== "white")
			for (const s of [-1, 1]) {
				const w = Math.min(0.46, wide * 0.26);
				const m = u + s * (wide / 2 + w / 2 + 0.03);
				for (const x of [m - w / 2 + 0.03, m + w / 2 - 0.03])
					f.box(dull, [x, y, 0.035], [0.06, tall, 0.035], paint);
				for (const h of [low + 0.04, y, high - 0.04])
					f.box(dull, [m, h, 0.035], [w, 0.08, 0.035], paint);
				for (let h = low + 0.12; h < high - 0.1; h += 0.05)
					f.box(dull, [m, h, 0.032], [w - 0.1, 0.045, 0.01], paint, {
						lean: 0.6,
					});
			}
	}
}

/** A wire that hangs between two points. */
function wire(into: Pile, p: Vec, q: Vec, sag: number, radius: number) {
	const from = new T.Vector3(...p);
	const to = new T.Vector3(...q);
	const line = new T.CatmullRomCurve3(
		Array.from(physicalLaw("hang", 11), (hangs, i) => {
			const at = from.clone().lerp(to, i / 10);
			at.y -= sag * hangs;
			return at;
		}),
	);
	const tube = new T.TubeGeometry(line, 22, radius, 5);
	into.add(tube, new T.Matrix4(), new T.Color(0x141414));
	tube.dispose();
}

function yardParts(
	piles: Piles,
	blocks: T.Box3[],
	props: Built["props"],
	signs: Built["signs"],
	rand: () => number,
) {
	const { concrete, steel, dull, wires } = piles;
	const world = facade(piles, blocks, [0, 0], "end", rand);
	// The pole with its meters, coils and the lamp.
	const pole: Vec = [3.12, 0, lampAt[2]];
	const mast = new T.CylinderGeometry(0.105, 0.16, 8.6, 18);
	world.box(concrete, [pole[0], 4.3, pole[2]], [1, 1, 1], 0xa8a298, {
		shape: mast,
	});
	mast.dispose();
	blocks.push(
		new T.Box3(
			new T.Vector3(pole[0] - 0.13, 0, pole[2] - 0.13),
			new T.Vector3(pole[0] + 0.13, 8.6, pole[2] + 0.13),
		),
	);
	for (const y of [7.2, 7.85])
		world.box(steel, [pole[0], y, pole[2]], [1.5, 0.07, 0.07], 0x6d6a63);
	for (const y of [7.2, 7.85])
		for (const s of [-0.65, -0.3, 0.3, 0.65])
			world.bar(
				concrete,
				[pole[0] + s, y + 0.03, pole[2]],
				[pole[0] + s, y + 0.19, pole[2]],
				0.035,
				0x7b4a35,
			);
	const arm = new T.TubeGeometry(
		new T.CatmullRomCurve3([
			new T.Vector3(pole[0], 5.5, pole[2]),
			new T.Vector3(pole[0] - 0.25, 5.98, pole[2]),
			new T.Vector3(pole[0] - 0.65, 6.14, pole[2]),
			new T.Vector3(lampAt[0] + 0.1, 6.12, pole[2]),
		]),
		20,
		0.024,
		8,
	);
	world.box(steel, [0, 0, 0], [1, 1, 1], 0x77756e, { shape: arm });
	arm.dispose();
	const hood = new T.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
	hood.scale(0.3, 0.1, 0.12);
	world.box(
		steel,
		[lampAt[0] - 0.05, lampAt[1] + 0.05, lampAt[2]],
		[1, 1, 1],
		0x9a978f,
		{
			shape: hood,
		},
	);
	hood.dispose();
	// Meters in glass-fronted boxes, and coils of spare cable.
	for (const [k, y] of [3, 3.42, 3.84, 3, 3.42].entries()) {
		const s = k < 3 ? -1 : 1;
		world.box(
			dull,
			[pole[0] + s * 0.17, y, pole[2] + 0.17],
			[0.27, 0.36, 0.17],
			0x9b9a92,
			{ round: 0.018 },
		);
	}
	for (let k = 0; k < 9; k++) {
		const coil = new T.TorusGeometry(0.19 + 0.09 * rand(), 0.007, 5, 26);
		world.box(
			wires,
			[
				pole[0] - 0.16 + 0.1 * rand(),
				4.6 + 0.5 * rand(),
				pole[2] + 0.18 + 0.06 * rand(),
			],
			[1, 1, 1],
			0x141414,
			{ shape: coil, lean: 0.4 * (rand() - 0.5), roll: rand() },
		);
		coil.dispose();
	}
	// Bundles that follow the right houses, then single wires to every door.
	const tie: Vec = [pole[0], 4.9, pole[2]];
	const near = (p: Vec, by: number): Vec =>
		p.map((v) => v + (rand() - 0.5) * by) as Vec;
	for (let k = 0; k < 15; k++) {
		const y = 4.55 + 0.75 * rand();
		wire(
			wires,
			near([tie[0], y, tie[2]], 0.14),
			near([3.35, y + 0.35, 7], 0.5),
			0.35 + 0.4 * rand(),
			0.007 + 0.008 * rand(),
		);
	}
	for (let k = 0; k < 7; k++) {
		const y = 4.7 + 0.7 * rand();
		wire(
			wires,
			near([tie[0], y, tie[2]], 0.14),
			near([2.9, y + 0.4, end + 0.1], 0.6),
			0.25 + 0.3 * rand(),
			0.006 + 0.006 * rand(),
		);
	}
	for (const [k, z] of [
		-3.2, -6.4, -8, -11.2, -13.9, -16.8, -19.5, -9.6, -15.2,
	].entries())
		wire(
			wires,
			near([tie[0] - 0.05, 5 + 0.4 * rand(), tie[2]], 0.12),
			[left + 0.1, 3.3 + (k % 3) * 1.35 + 0.4 * rand(), z],
			0.3 + 0.45 * rand(),
			0.006 + 0.004 * rand(),
		);
	for (let k = 0; k < 5; k++)
		wire(
			wires,
			near([tie[0] - 0.6 + 0.3 * k, 7.95, tie[2]], 0.02),
			[-1.6 + 0.8 * k, 7.6 + 0.3 * rand(), end + 0.1],
			0.35,
			0.007,
		);
	for (let k = 0; k < 4; k++)
		wire(
			wires,
			near([tie[0] - 0.6 + 0.4 * k, 7.95, tie[2]], 0.02),
			[1 + 0.8 * k, 8, 9],
			0.5,
			0.008,
		);

	// Along the walls. The middle stays free for the crew.
	props.push(
		["tree", [3.35, 0.5, -10.3], 0.4, 0.95],
		["pot", [3.35, 0.13, -10.3], 0, 1.7],
		["bush", [3.42, 0.44, -9.5], 2, 1],
		["pot", [3.42, 0.13, -9.5], 1, 1.45],
		["leafy", [3.3, 0.13, -8.75], 1.2, 0.95],
		["leafy", [3.35, 0.13, -11.2], 4, 0.8],
		["spiky", [3.15, 0.13, -8.3], 0, 1.2],
		["red", [-2.95, 0, -9.9], 0.12, 1],
		["black", [-3, 0, -12.2], Math.PI + 0.1, 1],
		["silver", [2.55, 0, -17.9], -2.2, 1],
		["black", [2.6, 0, -18.7], -2.15, 1],
		["blue", [2.55, 0, -19.5], -2.25, 1],
		["red", [2.6, 0, -20.4], -2.1, 1],
		["blue", [-2.55, 0, -16.6], 1.9, 1],
		["black", [-2.5, 0, -17.6], 2, 1],
		["chair", [-3.35, 0.13, -8], 1.25, 1],
		["chair", [3.3, 0.13, -2.2], -1.5, 1],
		["stool", [3.42, 0.13, -1.4], 0.4, 0.8],
		["crate", [3.35, 0.13, -14.5], 0.2, 1],
		["crate", [3.33, 0.385, -14.52], 0.35, 1],
		["bag", [3.2, 0, -15.3], 0, 1.1],
		["bag", [2.95, 0, -15.8], 2, 0.9],
		["bin", [3.2, 0, -16.6], 0.6, 1],
		["gas", [-3.35, 0.13, -13.6], 0.5, 0.9],
		["gas", [-3.3, 0.13, -14.1], 2.5, 0.9],
		["tyre", [-3.62, 0.3, -18.2], 0, 0.9],
		["leafy", [-3.1, 0, -20.6], 2, 1],
		["tree", [-2.95, 0.37, -22.9], 1, 1.05],
		["pot", [-2.95, 0, -22.9], 1, 1.7],
		["bush", [2.75, 0.31, -22.9], 1, 1.15],
		["pot", [2.75, 0, -22.9], 1, 1.45],
		["leafy", [-3.35, 0.13, -1.7], 3, 0.85],
	);
	signs.push(
		{
			text: "KHOAN CẮT BÊ TÔNG|0900 000 000",
			at: [left + 0.103, 1.75, -7.93],
			side: "left",
			size: [0.34, 0.34],
		},
		{
			text: "#12/7",
			at: [left + 0.1, 2.3, -7.55],
			side: "left",
			size: [0.17, 0.11],
		},
		{
			text: "#12/9",
			at: [right - 0.02, 2.55, -13.2],
			side: "right",
			size: [0.17, 0.11],
		},
		{
			text: "RÚT HẦM CẦU|GIÁ RẺ",
			at: [-3.35, 1.9, end + 0.105],
			side: "end",
			size: [0.42, 0.3],
		},
		{
			text: "!TẠP HÓA|CÔ BA",
			at: [right - 0.22, 3.72, -6.4],
			side: "right",
			size: [1.7, 0.5],
		},
	);
}

/** What stops the water of a hose: every large box, then the ground. */
export function alleySolids(blocks: T.Box3[]) {
	const faces: number[] = [];
	const kinds: Solid[] = [];
	const quad = (kind: Solid, a: Vec, b: Vec, c: Vec, d: Vec) => {
		faces.push(...a, ...b, ...c, 0, ...a, ...c, ...d, 0);
		kinds.push(kind, kind);
	};
	for (const { min, max } of blocks) {
		const [x0, y0, z0] = min.toArray();
		const [x1, y1, z1] = max.toArray();
		// Only the faces that a stream from the yard can meet.
		if (x1 < 3)
			quad("wall", [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
		if (x0 > -3)
			quad("wall", [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
		quad("wall", [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
		quad("wall", [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
		if (y0 > 0.5)
			quad("wall", [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
	}
	// Openings are shut: their fill stops the water at the face of the wall.
	for (const { side, at, holes, ...rest } of houses)
		for (const { u, wide, low, high } of holes) {
			const house = { side, at, holes, ...rest };
			quad(
				"wall",
				on(house, u - wide / 2, low, -0.07),
				on(house, u + wide / 2, low, -0.07),
				on(house, u + wide / 2, high, -0.07),
				on(house, u - wide / 2, high, -0.07),
			);
		}
	quad("ground", [-6, 0, 10], [6, 0, 10], [6, 0, end - 1], [-6, 0, end - 1]);
	return { faces, kinds };
}
