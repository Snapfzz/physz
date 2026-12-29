import * as T from "three";
import { NEAR } from "./flora.ts";
import plan from "./models/branches.json";
import { extend, type Loaded, noise, place } from "./surfaces.ts";
import { blown } from "./sway.ts";

// Branches of the trees near the camera. bake-trees.ts found them in scanned trees, and
// each stands where the scan has it. Farther trees are the pictures of flora.ts.
/** A stem below this height of its unit vector counts as fallen. */
const LIES = 0.985;
/** Farthest tree with branches, m, and most branches at once. */
const FAR = 46,
	MOST = 60000;
/** Branches this close together part the water as one, m. */
const CLUMP = 0.4;
/** Up to here a branch is made of its twigs, m. Farther on it is one bent picture. */
const CLOSE = 11;

export const species = {
	fir: { tall: "fir_tree_01", young: "fir_sapling_medium" },
	pine: { tall: "pine_tree_01", young: "pine_sapling_medium" },
	broad: { tall: "tree_small_02", young: "tree_small_02" },
} as const;
export type Species = keyof typeof species;
/** Colour of the leaves against that of the scan, and how much light they pass. */
const looks: Record<Species, [T.Color, number]> = {
	fir: [new T.Color(0.62, 0.72, 0.52), 0.8],
	pine: [new T.Color(0.6, 0.78, 0.5), 0.7],
	// Leaves are young in spring.
	broad: [new T.Color(1.2, 1.05, 0.5), 2.4],
};

type Card = { place: number[]; card: number[]; wide: number };
/** Cards of a branch with its foot at the origin. */
function leafy(cards: Card[], [x, y, z]: number[]) {
	const position: number[] = [],
		uv: number[] = [],
		index: number[] = [];
	for (const { place, card, wide } of cards) {
		const [left, top, w, h] = place as [number, number, number, number];
		const first = position.length / 3;
		for (let i = 0; i < card.length / 3; i++) {
			const [row, column] = [Math.floor(i / wide), i % wide];
			position.push(
				card[3 * i]! - x!,
				card[3 * i + 1]! - y!,
				card[3 * i + 2]! - z!,
			);
			uv.push(left + (w * column) / (wide - 1), 1 - top - h * (1 - row / 2));
			if (!row || !column) continue;
			const at = first + i;
			index.push(at - wide - 1, at - wide, at - 1, at - 1, at - wide, at);
		}
	}
	const geometry = new T.BufferGeometry();
	geometry.setAttribute("position", new T.Float32BufferAttribute(position, 3));
	geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
	geometry.setIndex(index);
	geometry.computeVertexNormals();
	return geometry;
}
/** A limb or the top of a stem, 1 long along x and 1 thick at the foot. */
function wood() {
	const geometry = new T.CylinderGeometry(1, 1, 1, 6, 1, true)
		.translate(0, 0.5, 0)
		.rotateZ(-Math.PI / 2);
	(geometry.attributes.uv!.array as Float32Array).fill(-1);
	return geometry;
}

export type Tree = {
	/** Foot of the stem and the way it points. */
	foot: T.Vector3;
	stem: T.Vector3;
	tall: number;
	/** Of the trunk at the foot, m. */
	width: number;
	species: Species;
};
/** What a tree adds to the list of each kind of branch. */
type Grown = { matrix: Float32Array; hang: Float32Array; tint: Float32Array }[];

export function boughs(
	sheet: Loaded,
	height: (x: number, z: number) => number,
	/** Of the wind and of the water. */
	moves: Record<string, T.IUniform>,
	/** Reads the water: `smoothly`, `plain` and `parted`. */
	waterGlsl: string,
) {
	const material = extend(
		new T.MeshStandardMaterial({
			roughness: 1,
			side: T.DoubleSide,
			alphaToCoverage: true,
		}),
		"branches",
		{ twigC: { value: sheet.color }, twigD: { value: sheet.detail } },
		[
			[
				"common",
				"@\nattribute vec4 share;varying vec4 shown;varying vec2 leaf;varying vec3 at;",
			],
			[
				"begin_vertex",
				"@\nshown=share;leaf=uv;transformed*=share.z;if(uv.x<0.)transformed.yz*=mix(1.,share.w,position.x);",
			],
			place[1]!,
		],
		[
			[
				"common",
				`@\nuniform sampler2D twigC,twigD;varying vec4 shown;varying vec2 leaf;varying vec3 at;${noise}`,
			],
			[
				"map_fragment",
				`float odds=hash(gl_FragCoord.xy);
// Limbs that touch the lens give way.
if(odds<shown.x||odds>=shown.y||length(vViewPosition)<.3+.4*odds)discard;
bool wood=leaf.x<0.;vec4 pack=vec4(.5,.5,1.,1.);
if(wood)diffuseColor.rgb*=vec3(.1,.088,.07)*(.35+1.3*mottle(at.xz*90.+at.y*70.));
else{pack=texture2D(twigD,leaf,-.8);
// Small copies of the picture know the share of a pixel that needles cover, so they
// stay as open as the twig is.
vec2 px=leaf*vec2(textureSize(twigD,0));float mip=max(0.,.5*log2(max(dot(dFdx(px),dFdx(px)),dot(dFdy(px),dFdy(px)))));
diffuseColor.a=mix(clamp((pack.b-.45)/max(fwidth(pack.b),.15)+.5,0.,1.),clamp(pack.b*1.7-.2,0.,1.),smoothstep(.8,2.2,mip));
if(diffuseColor.a<.06)discard;
diffuseColor.rgb*=texture2D(twigC,leaf,-.8).rgb;}`,
			],
			[
				"normal_fragment_begin",
				// Both faces of a twig share the light of the crown around it.
				"float faceDirection=1.;vec3 normal=normalize(vNormal);vec3 nonPerturbedNormal=normal;",
			],
			[
				"normal_fragment_maps",
				`vec2 m=pack.xy*2.-1.;
vec3 dp=dFdx(-vViewPosition),dq=dFdy(-vViewPosition);vec2 du=dFdx(leaf),dv=dFdy(leaf);
vec3 tu=normalize(dp*dv.y-dq*du.y+1e-9),tv=normalize(dq*du.x-dp*dv.x+1e-9);
if(!wood)normal=normalize(normal+.8*(m.x*tu+m.y*tv));`,
			],
			[
				"lights_fragment_end",
				`@
// Needles pass some of the light that falls on their far side.
float through=pow(max(0.,dot(-geometryViewDir,directLight.direction)),2.);
if(!wood)reflectedLight.directDiffuse+=diffuseColor.rgb*directLight.color*(.04+.3*through)*shown.w;`,
			],
		],
	);
	// Limbs go with their stem and bend more toward their tips, as a beam does.
	blown(
		material,
		moves,
		`vec4 sways=swayed(hang.x);vec2 at_=hang.yz+run*position.x;
float beat=1.+beats(limby,hang.y*91.,hang.y*57.+hang.z*3.);
vec3 off_=vec3(sways.x,0.,sways.y)*at_.x*at_.x+vec3(sways.z,0.,sways.w)*at_.y*at_.y/abs(hang.w)*beat;
// Limbs of a fallen tree trail in the stream where they are under water.
if(hang.w<0.){vec3 spot=(instanceMatrix*vec4(transformed,1.)).xyz;vec4 flows=smoothly(live,spot.xz);
float fast=length(flows.yz);
off_.xz+=flows.yz/max(fast,1e-3)*parted(fast).x*at_.y*at_.y/abs(hang.w)*smoothstep(-.02,.15,flows.x+plain(spot.z)-spot.y)*(1.+beats(tugged,hang.y*91.,hang.y*57.+hang.z*3.));}
// The twigs of a branch shake more than the branch.
float loose=length(sways.zw)*length(position)*length(instanceMatrix[0].xyz);
off_+=loose*twiggy.x*vec3(sin(time*twiggy.y+hang.y*133.+position.x*9.),sin(time*twiggy.z+hang.y*71.+position.z*9.),cos(time*twiggy.w+hang.z*31.+position.y*9.))*(1.-step(1e-4,dot(run,run)));
transformed+=inside(instanceMatrix,off_);`,
		`attribute vec4 hang;attribute vec2 run;${waterGlsl}`,
	);
	const turn = new T.Matrix4(),
		copy = new T.Matrix4(),
		[east, south, from, to, way, side, up] = Array.from(
			{ length: 7 },
			() => new T.Vector3(),
		);
	/** Foot of each branch in the space of its scan. */
	const feet = plan.branches.map(({ whole: { card, wide } }) => {
		const i = 3 * Math.floor(wide / 2);
		return card.slice(i, i + 3);
	});
	/** The middle of its far end from there. */
	const tips = plan.branches.map(({ whole: { card, wide } }, n) => {
		const i = card.length - 3 * Math.ceil(wide / 2);
		return new T.Vector3().fromArray(card, i).sub(from.fromArray(feet[n]!));
	});
	/** Across its middle. */
	const spans = plan.branches.map(({ whole: { card, wide } }) =>
		from
			.fromArray(card, 3 * wide)
			.distanceTo(to.fromArray(card, 3 * (2 * wide - 1))),
	);
	const crowd = (geometry: T.BufferGeometry, most: number) => {
		const mesh = new T.InstancedMesh(geometry, material, most);
		const row = (name: string, size: number) => {
			const list = new T.InstancedBufferAttribute(
				new Float32Array(size * most),
				size,
			);
			geometry.setAttribute(name, list);
			return list;
		};
		const [share, hang, run] = [row("share", 4), row("hang", 4), row("run", 2)];
		mesh.setColorAt(0, new T.Color());
		mesh.receiveShadow = true;
		mesh.layers.set(NEAR);
		mesh.frustumCulled = false;
		mesh.count = 0;
		return { mesh, share, hang, run };
	};
	/** Of each branch, its twigs for near trees and its one picture for the rest. */
	const kinds = plan.branches.map(({ twigs, whole }, i) => [
		crowd(leafy(twigs, feet[i]!), 4000),
		crowd(leafy([whole], feet[i]!), 12000),
	]);
	const bare = crowd(wood(), 24000);
	const all = [...kinds.flat(), bare];

	const over = new T.Quaternion();
	const scans = (tree: Tree) => {
		const { tall, young } = species[tree.species];
		return plan.trees.filter(
			({ id }) => id === (tree.tall < 10 ? young : tall),
		);
	};
	/** The space of a tree in that of the wood. The same tree always grows the same. */
	const stand = (tree: Tree, i: number) => {
		const list = scans(tree);
		const scan = list[i % list.length]!;
		const { stem, foot } = tree;
		const spin = 2.39996 * i;
		// Leant over the shortest way, so no way to lie flattens a tree.
		east
			.set(Math.cos(spin), 0, Math.sin(spin))
			.applyQuaternion(over.setFromUnitVectors(T.Object3D.DEFAULT_UP, stem));
		south.crossVectors(east, stem);
		const size = tree.tall / scan.tall;
		turn
			.makeBasis(east, stem, south)
			.scale(from.setScalar(size))
			.setPosition(foot);
		return { scan, size };
	};
	/** Lists of the branches of a tree. */
	const branch = (tree: Tree, i: number): Grown => {
		const { scan } = stand(tree, i);
		const lies = tree.stem.y < LIES;
		const [hue] = looks[tree.species];
		const wide = 0.16 * scan.tall;
		const lists: number[][][] = plan.branches.map(() => [[], [], []]);
		let odd = 7919 * (i + 1);
		const rand = () => {
			odd = (odd * 16807) % 2147483647;
			return odd / 2147483647;
		};
		const shade = 0.8 + 0.35 * rand(),
			warm = 0.9 + 0.2 * rand();
		for (const [n, ...m] of scan.copies as number[][]) {
			copy.set(
				...(m as [
					number,
					number,
					number,
					number,
					number,
					number,
					number,
					number,
					number,
					number,
					number,
					number,
				]),
				0,
				0,
				0,
				1,
			);
			from.fromArray(feet[n!]!).applyMatrix4(copy);
			const [out, high] = [Math.hypot(from.x, from.z), from.y / scan.tall];
			copy.setPosition(from).premultiply(turn);
			if (lies) {
				// Branches under a fallen stem spread over the ground.
				const e = copy.elements;
				e[13] = Math.max(e[13]!, height(e[12]!, e[14]!) + 0.08);
			}
			const [matrix, hang, tint] = lists[n!]!;
			matrix!.push(...copy.elements);
			// Below zero where the river can reach it.
			hang!.push(i, high, out, lies ? -wide : wide);
			// Needles deep in the crown and low in it get less sky.
			const lit =
				shade *
				(0.16 + 0.84 * T.MathUtils.smoothstep(out / wide, 0.1, 0.9)) *
				(0.65 + 0.45 * high) *
				(0.85 + 0.3 * rand());
			tint!.push(hue.r * lit * warm, hue.g * lit, hue.b * lit);
		}
		return lists.map(([matrix, hang, tint]) => ({
			matrix: Float32Array.from(matrix!),
			hang: Float32Array.from(hang!),
			tint: Float32Array.from(tint!),
		}));
	};
	const kept = new Map<
		number,
		{ foot: T.Vector3; stem: T.Vector3; grown: Grown }
	>();
	const lists = (tree: Tree, i: number) => {
		const was = kept.get(i);
		if (was?.stem.equals(tree.stem) && was.foot.equals(tree.foot))
			return was.grown;
		const grown = branch(tree, i);
		kept.set(i, { foot: tree.foot.clone(), stem: tree.stem.clone(), grown });
		return grown;
	};
	/** Put the first part of a list of branches at the end of what is drawn. */
	const add = (
		{ mesh, share, hang }: (typeof kinds)[number][number],
		list: Grown[number],
		part: number,
		looks: [number, number, number, number],
	) => {
		const room = share.count - mesh.count;
		const count = Math.min(room, Math.ceil((part * list.hang.length) / 4));
		const at = mesh.count;
		mesh.instanceMatrix.array.set(list.matrix.subarray(0, 16 * count), 16 * at);
		mesh.instanceColor!.array.set(list.tint.subarray(0, 3 * count), 3 * at);
		hang.array.set(list.hang.subarray(0, 4 * count), 4 * at);
		for (let i = at; i < at + count; i++) share.array.set(looks, 4 * i);
		mesh.count += count;
	};
	/** A limb between two places in the space of the tree. Like the twigs, those under a
	 * fallen stem spread over the ground. */
	const stick = (
		i: number,
		stem: T.Vector3,
		tall: number,
		ends: number[],
		/** Of its foot, m. */
		thick: number,
		/** Of the tip, against that of the foot. */
		taper: number,
		shown: number,
	) => {
		if (bare.mesh.count === bare.share.count) return;
		from.fromArray(ends);
		to.fromArray(ends, 3);
		const run = [
			from.y,
			Math.hypot(from.x, from.z),
			to.y,
			Math.hypot(to.x, to.z),
		];
		for (const end of [from, to]) {
			end.applyMatrix4(turn);
			if (stem.y < LIES) end.y = Math.max(end.y, height(end.x, end.z) + 0.05);
		}
		way.copy(to).sub(from);
		side.set(way.z, 0, -way.x);
		if (side.lengthSq() < 1e-6) side.set(0, 0, 1);
		side.normalize();
		up.crossVectors(side, way).normalize();
		copy
			.makeBasis(way, up.multiplyScalar(thick), side.multiplyScalar(thick))
			.setPosition(from);
		const at = bare.mesh.count++;
		bare.mesh.setMatrixAt(at, copy);
		bare.mesh.instanceColor!.setXYZ(at, 0.7, 0.7, 0.7);
		bare.share.setXYZW(at, 0, shown, 1, taper);
		const wide = (stem.y < LIES ? -0.16 : 0.16) * tall;
		bare.hang.setXYZW(at, i, run[0]! / tall, run[1]!, wide);
		bare.run.setXY(at, (run[2]! - run[0]!) / tall, run[3]! - run[1]!);
	};
	return {
		group: new T.Group().add(...all.map(({ mesh }) => mesh)),
		material,
		/** Grow branches on the trees near the eye. Returns the share of each tree that
		 * they show, from 0 far to 1 near. */
		grow(trees: Tree[], eye: T.Vector3) {
			const shares = new Float32Array(trees.length);
			const near = trees
				.map(({ foot, stem, tall }, i) => {
					const t = T.MathUtils.clamp(
						way.subVectors(eye, foot).dot(stem),
						0.2 * tall,
						tall,
					);
					return [way.addScaledVector(stem, -t).length(), i] as const;
				})
				.filter(([far]) => far < FAR)
				.sort((a, b) => a[0] - b[0]);
			/** Share of its branches that a tree at a distance shows, each one larger. */
			const thin = (far: number) => T.MathUtils.clamp(9 / far, 0.18, 1);
			// The first tree past what fits sets where they end, so none appears at once.
			let room = MOST,
				end = FAR;
			const list = near.filter(([far, i]) => {
				const tree = trees[i]!;
				const all = scans(tree);
				room -= thin(far) * all[i % all.length]!.copies.length;
				if (room < 0) end = Math.min(end, far);
				return room >= 0;
			});
			for (const { mesh } of all) mesh.count = 0;
			for (const [far, i] of list) {
				const tree = trees[i]!;
				const shown = 1 - T.MathUtils.smoothstep(far, 0.9 * end, end);
				const close = 1 - T.MathUtils.smoothstep(far, 0.75 * CLOSE, CLOSE);
				shares[i] = shown;
				const part = thin(far);
				const [size, soft] = [part ** -0.5, looks[tree.species][1]];
				for (const [n, list] of lists(tree, i).entries()) {
					const [twigs, whole] = kinds[n]!;
					if (close > 0) add(twigs!, list, part, [0, close, size, soft]);
					if (close < 1) add(whole!, list, part, [close, shown, size, soft]);
				}
				const { scan, size: grown } = stand(tree, i);
				const wide = tree.width / grown;
				if (tree.species !== "broad")
					stick(
						i,
						tree.stem,
						scan.tall,
						[0, 0.3 * scan.tall, 0, 0, 0.99 * scan.tall, 0],
						0.4 * wide * grown,
						0.2,
						shown,
					);
				// Any first part of the list hangs together.
				const most = Math.ceil(scan.limbs.length * Math.min(1, (9 / far) ** 2));
				for (const limb of scan.limbs.slice(0, Math.max(60, most)))
					stick(
						i,
						tree.stem,
						scan.tall,
						limb,
						limb[6]! * grown,
						limb[7]! / limb[6]!,
						shown,
					);
			}
			if (kept.size > 400)
				for (const i of kept.keys()) if (!shares[i]) kept.delete(i);
			for (const { mesh, share, hang, run } of all) {
				mesh.visible = mesh.count > 0;
				for (const list of [
					mesh.instanceMatrix,
					mesh.instanceColor!,
					share,
					hang,
					run,
				]) {
					// Only what is drawn goes to the graphics card.
					list.clearUpdateRanges();
					list.addUpdateRange(0, list.itemSize * mesh.count);
					list.needsUpdate = true;
				}
			}
			return shares;
		},
		/** Where fallen trees near the eye come through the water: east, south, half the
		 * width and the tree, for each clump of branches and each part of a stem. */
		pierce(trees: Tree[], level: (x: number, z: number) => number) {
			const found: number[] = [];
			for (const [i, { grown, stem }] of kept) {
				const tree = trees[i];
				if (!tree || tree.stem.y >= LIES || !stem.equals(tree.stem)) continue;
				const clumps = new Map<string, number[]>();
				/** A thing between two places, this wide to each side. */
				const cross = (half: number) => {
					const part =
						(level(from.x, from.z) - from.y) / (to.y - from.y || 1e-9);
					if (!(part > 0 && part < 1)) return;
					from.lerp(to, part);
					const cell = `${Math.floor(from.x / CLUMP)},${Math.floor(from.z / CLUMP)}`;
					const was = clumps.get(cell);
					// The widest stands for all of them.
					if (!was || was[2]! < half)
						clumps.set(cell, [from.x, from.z, Math.min(half, CLUMP), i]);
				};
				for (const [n, { matrix }] of grown.entries())
					for (let k = 0; k < matrix.length; k += 16) {
						copy.fromArray(matrix, k);
						from.setFromMatrixPosition(copy);
						to.copy(tips[n]!).applyMatrix4(copy);
						// Twigs leave gaps, so half of a branch parts the water.
						cross(
							0.25 * spans[n]! * side.setFromMatrixColumn(copy, 0).length(),
						);
					}
				for (let k = 0; k < bare.mesh.count; k++) {
					if (bare.hang.getX(k) !== i) continue;
					bare.mesh.getMatrixAt(k, copy);
					from.setFromMatrixPosition(copy);
					to.setFromMatrixColumn(copy, 0).add(from);
					cross(2 * side.setFromMatrixColumn(copy, 1).length());
				}
				for (const clump of clumps.values()) found.push(...clump);
				for (let far = 0; far < tree.tall; far += CLUMP) {
					from.copy(tree.foot).addScaledVector(tree.stem, far);
					const r = 0.5 * tree.width * (1 - far / tree.tall);
					const off = Math.abs(from.y - level(from.x, from.z));
					if (off < r) found.push(from.x, from.z, Math.max(0.5 * CLUMP, r), i);
				}
			}
			return found;
		},
	};
}
