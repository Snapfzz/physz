import * as T from "three";
import { NEAR } from "./flora.ts";
import { extend, type Loaded, noise, place } from "./surfaces.ts";

// Limbs with scanned twigs, for the few trees near the camera. Farther trees are the
// pictures of flora.ts. The places of the limbs are drawn, the stems are solved.
/** Twigs in the picture: left, top, width and height in pixels, and the foot of the
 * stem from the left. Turned over as bake-page.ts leaves them. */
const twigs = [
	[260, 746, 686, 774, 358],
	[926, 856, 668, 774, 320],
	[964, 10, 588, 676, 320],
	[14, 22, 496, 548, 242],
] as const;
const [wide, high] = [1624, 1644];
/** Trees with limbs at once, and the farthest one, m. From above the wood few trees
 * are near, so they reach further there for the same work. */
const MOST = 26,
	FAR = 40;

const [side, at, way, up] = Array.from({ length: 4 }, () => new T.Vector3());

/** One limb, 1 long along x with its upper side along y. */
function limb(rand: () => number) {
	const position: number[] = [],
		normal: number[] = [],
		uv: number[] = [],
		color: number[] = [],
		index: number[] = [];
	const point = (p: T.Vector3, n: T.Vector3, u: number, v: number) => {
		position.push(...p.toArray());
		normal.push(...n.toArray());
		uv.push(u, v);
		// Needles deep in the crown get less sky.
		const lit = 0.22 + 0.78 * T.MathUtils.smoothstep(p.x, 0.1, 0.95);
		color.push(lit, lit, lit);
		return position.length / 3 - 1;
	};
	const odd = 6 * rand();
	/** The limb sags under its needles and rises at the end. */
	const spine = (x: number, to: T.Vector3) =>
		to.set(
			x,
			0.32 * x * x * x -
				0.24 * x * x -
				0.03 * x +
				0.008 * Math.sin(17 * x + odd),
			0.05 * x * x + 0.012 * Math.sin(11 * x + 2 * odd),
		);
	const tube = (from: T.Vector3, to: T.Vector3, a: number, b: number) => {
		way.subVectors(to, from).normalize();
		side.set(-way.z, 0, way.x).normalize();
		up.crossVectors(side, way);
		const first = position.length / 3;
		for (const [end, r] of [
			[from, a],
			[to, b],
		] as const)
			for (let k = 0; k < 4; k++) {
				const turn = (k * Math.PI) / 2;
				const n = side
					.clone()
					.multiplyScalar(Math.cos(turn))
					.addScaledVector(up, Math.sin(turn));
				point(end.clone().addScaledVector(n, r), n, -1, -1);
			}
		for (let k = 0; k < 4; k++) {
			const [i, j] = [first + k, first + ((k + 1) % 4)];
			index.push(i, i + 4, j, j, i + 4, j + 4);
		}
	};
	/** A twig from a foot along a way, folded a little along its stem. */
	const twig = (foot: T.Vector3, along: T.Vector3, long: number) => {
		const [left, top, w, h, stem] = twigs[Math.floor(rand() * twigs.length)]!;
		const roll = 0.9 * (rand() - 0.5),
			fold = 0.12 + 0.3 * rand(),
			flip = rand() < 0.5 ? -1 : 1;
		const across = new T.Vector3(-along.z, 0, along.x).normalize();
		const over = new T.Vector3().crossVectors(across, along).normalize();
		if (over.y < 0) over.negate();
		const flat = across
			.clone()
			.multiplyScalar(Math.cos(roll))
			.addScaledVector(over, Math.sin(roll));
		const face = over
			.clone()
			.multiplyScalar(Math.cos(roll))
			.addScaledVector(across, -Math.sin(roll));
		const rows = [0, 1].map((t) =>
			[0, stem, w].map((x) => {
				const off = ((x - stem) / h) * long * flip;
				const p = foot
					.clone()
					.addScaledVector(along, t * long)
					.addScaledVector(flat, off)
					// The edges and the tip hang.
					.addScaledVector(face, -fold * Math.abs(off));
				p.y -= 0.1 * long * t * t;
				const n = face
					.clone()
					.addScaledVector(flat, (0.8 * off) / long)
					.add(new T.Vector3(0.25, 0.5, 0))
					.normalize();
				return point(p, n, (left + x) / wide, 1 - (top + h * (1 - t)) / high);
			}),
		);
		for (let i = 0; i < 2; i++) {
			const [a, b] = [rows[0]![i]!, rows[0]![i + 1]!];
			const [c, d] = [rows[1]![i]!, rows[1]![i + 1]!];
			index.push(a, b, c, c, b, d);
		}
	};
	for (let k = 0; k < 7; k++)
		tube(
			spine(k / 7, new T.Vector3()),
			spine((k + 1) / 7, new T.Vector3()),
			0.007 * (1 - k / 8),
			0.007 * (1 - (k + 1) / 8),
		);
	for (let x = 0.1, hand = 1; x < 0.97; x += 0.032, hand = -hand) {
		const long =
			(0.1 + 0.3 * Math.min(1, 1.5 * (1 - x))) * (0.7 + 0.5 * rand());
		const foot = spine(x, new T.Vector3());
		const turn = hand * (0.75 + 0.35 * rand());
		const along = new T.Vector3(
			Math.cos(turn),
			0.16 * (rand() - 0.75),
			Math.sin(turn),
		).normalize();
		const tip = foot.clone().addScaledVector(along, long * 0.8);
		tube(foot, tip, 0.0035, 0.0012);
		// Twigs sit along the shoot, each over the foot of the next.
		const size = 0.15;
		for (let t = 0; t < long - 0.05; t += 0.075) {
			const bend = along.clone();
			const lean = (rand() < 0.5 ? -1 : 1) * (0.25 + 0.4 * rand());
			bend
				.applyAxisAngle(up.set(0, 1, 0), t + 0.1 > long ? 0 : lean)
				.normalize();
			twig(
				foot.clone().addScaledVector(along, t),
				bend,
				size * (0.8 + 0.4 * rand()),
			);
		}
	}
	// Short ones on top hide the wood.
	for (let x = 0.2; x < 1; x += 0.06) {
		const a = 1.2 * (rand() - 0.5);
		twig(
			spine(x, new T.Vector3()),
			new T.Vector3(Math.cos(a), 0.35 * rand(), Math.sin(a)).normalize(),
			0.13,
		);
	}
	const geometry = new T.BufferGeometry();
	for (const [name, list, size] of [
		["position", position, 3],
		["normal", normal, 3],
		["color", color, 3],
		["uv", uv, 2],
	] as const)
		geometry.setAttribute(name, new T.Float32BufferAttribute(list, size));
	geometry.setIndex(index);
	return geometry;
}

/** The stem above the solid trunk, 1 tall and 1 wide at the foot. */
function spar() {
	const geometry = new T.CylinderGeometry(0.03, 0.5, 1, 8, 1, true).translate(
		0,
		0.5,
		0,
	);
	const { count } = geometry.attributes.position!;
	geometry.setAttribute(
		"color",
		new T.Float32BufferAttribute(new Float32Array(3 * count).fill(0.6), 3),
	);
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
};

export function boughs(
	needles: Loaded,
	rand: () => number,
	height: (x: number, z: number) => number,
) {
	const material = extend(
		new T.MeshStandardMaterial({
			roughness: 0.75,
			vertexColors: true,
			side: T.DoubleSide,
			alphaToCoverage: true,
		}),
		"boughs",
		{ twigC: { value: needles.color }, twigD: { value: needles.detail } },
		[
			[
				"common",
				"@\nattribute float share;varying float shown;varying vec2 leaf;varying vec3 at;",
			],
			["begin_vertex", "@\nshown=share;leaf=uv;"],
			place[1]!,
		],
		[
			[
				"common",
				`@\nuniform sampler2D twigC,twigD;varying float shown;varying vec2 leaf;varying vec3 at;${noise}`,
			],
			[
				"map_fragment",
				`float odds=hash(gl_FragCoord.xy);
// Limbs that touch the lens give way.
if(odds>shown||length(vViewPosition)<.3+.4*odds)discard;
bool wood=leaf.x<0.;vec4 pack=vec4(.5,.5,1.,1.);
if(wood)diffuseColor.rgb*=vec3(.07,.05,.03)*(.35+1.3*mottle(at.xz*90.+at.y*70.));
else{pack=texture2D(twigD,leaf);
// Thin needles fade in small copies of the picture, so widen what is left.
vec2 px=leaf*vec2(${wide}.,${high}.);float mip=max(0.,.5*log2(max(dot(dFdx(px),dFdx(px)),dot(dFdy(px),dFdy(px)))));
float cover=pack.b*(1.+.3*mip);
diffuseColor.a=clamp((cover-.45)/max(fwidth(cover),.15)+.5,0.,1.);
if(diffuseColor.a<.15)discard;
diffuseColor.rgb*=texture2D(twigC,leaf).rgb*vec3(1.25,1.3,.9);}`,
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
if(!wood)reflectedLight.directDiffuse+=diffuseColor.rgb*directLight.color*(.04+.3*through);`,
			],
		],
	);
	const kinds = [limb(rand), limb(rand), limb(rand), spar()].map((geometry) => {
		const most = MOST * (geometry.index!.count > 100 ? 44 : 1);
		const mesh = new T.InstancedMesh(geometry, material, most);
		const share = new T.InstancedBufferAttribute(new Float32Array(most), 1);
		geometry.setAttribute("share", share);
		mesh.setColorAt(0, new T.Color());
		mesh.receiveShadow = true;
		mesh.layers.set(NEAR);
		mesh.frustumCulled = false;
		mesh.count = 0;
		return { mesh, share };
	});
	const matrix = new T.Matrix4(),
		tint = new T.Color(),
		out = new T.Vector3(),
		tip = new T.Vector3(),
		level = new T.Vector3();
	const put = (
		{ mesh, share }: (typeof kinds)[number],
		x: T.Vector3,
		y: T.Vector3,
		size: [number, number, number],
		shown: number,
		shade: number,
	) => {
		if (mesh.count === share.count) return;
		matrix
			.makeBasis(x, y, level.crossVectors(x, y))
			.scale(tip.set(...size))
			.setPosition(at);
		mesh.setMatrixAt(mesh.count, matrix);
		mesh.setColorAt(mesh.count, tint.setScalar(shade));
		share.setX(mesh.count++, shown);
	};
	return {
		group: new T.Group().add(...kinds.map(({ mesh }) => mesh)),
		material,
		/** Grow limbs on the trees near the eye. Returns the share of each tree that
		 * its limbs show, from 0 far to 1 near. */
		grow(trees: Tree[], eye: T.Vector3) {
			const shares = new Float32Array(trees.length);
			const list = trees
				.map(({ foot, stem, tall }, i) => {
					const t = T.MathUtils.clamp(
						at.subVectors(eye, foot).dot(stem),
						0.2 * tall,
						tall,
					);
					return [at.addScaledVector(stem, -t).length(), i] as const;
				})
				.filter(([far]) => far < FAR)
				.sort((a, b) => a[0] - b[0]);
			// The first tree without limbs sets where they end, so none appears at once.
			const end = list[MOST]?.[0] ?? FAR;
			list.length = Math.min(list.length, MOST);
			for (const { mesh } of kinds) mesh.count = 0;
			for (const [far, i] of list) {
				const { foot, stem, tall, width } = trees[i]!;
				const shown = 1 - T.MathUtils.smoothstep(far, 0.85 * end, end);
				shares[i] = shown;
				// The same tree always grows the same limbs.
				let seed = 7919 * (i + 1);
				const odd = () => {
					seed = (seed * 16807) % 2147483647;
					return seed / 2147483647;
				};
				const lies = stem.y < 0.985;
				const [east, south] = [new T.Vector3(), new T.Vector3()];
				east.set(1, 0, 0).addScaledVector(stem, -stem.x);
				if (east.lengthSq() < 0.05) east.set(0, 0, 1);
				east.addScaledVector(stem, -east.dot(stem)).normalize();
				south.crossVectors(east, stem);
				const young = tall < 10;
				const from = young ? 0.08 : 0.3,
					many = young ? 60 : 120;
				at.copy(foot).addScaledVector(stem, 0.3 * tall);
				put(
					kinds[3]!,
					east,
					stem,
					[0.8 * width, 0.7 * tall, 0.8 * width],
					shown,
					1,
				);
				for (let k = 0; k < many; k++) {
					const y = from + (0.985 - from) * ((k + odd()) / many) ** 0.9;
					const turn = 2.39996 * k + odd();
					const long = (0.16 * tall * (1.06 - y) + 0.25) * (0.8 + 0.4 * odd());
					// Low limbs hang, high ones rise.
					const rise = -0.25 + 1.1 * y * y + 0.25 * (odd() - 0.5);
					at.copy(foot).addScaledVector(stem, y * tall);
					out
						.copy(east)
						.multiplyScalar(Math.cos(turn))
						.addScaledVector(south, Math.sin(turn))
						.addScaledVector(stem, rise)
						.normalize();
					if (lies) {
						// Limbs under a fallen stem spread over the ground.
						tip.copy(at).addScaledVector(out, long);
						const under = height(tip.x, tip.z) + 0.1 - tip.y;
						if (under > 0) {
							out.y += under / long;
							out.normalize();
						}
					}
					way.copy(stem).addScaledVector(out, -stem.dot(out)).normalize();
					const thick = long * (0.9 + 0.3 * odd());
					put(
						kinds[k % 3]!,
						out,
						way,
						[long, thick, thick * (odd() < 0.5 ? -1 : 1)],
						shown,
						0.75 + 0.45 * odd(),
					);
				}
			}
			for (const { mesh, share } of kinds) {
				mesh.visible = mesh.count > 0;
				mesh.instanceMatrix.needsUpdate = true;
				mesh.instanceColor!.needsUpdate = true;
				share.needsUpdate = true;
			}
			return shares;
		},
	};
}
