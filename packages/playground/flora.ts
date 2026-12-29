import * as T from "three";
import { sways } from "./laws.ts";
import { extend, type Loaded, noise, place } from "./surfaces.ts";
import { swayGlsl } from "./sway.ts";

// Impostor cells baked from scanned trees: x, y and size in atlas pixels, then
// the cell height in metres. See bake-page.ts.
export const firs = [21.265, 18.856, 21.374].flatMap((metres, i) =>
	[0, 1, 2, 3].map((k) => [(4 * i + k) * 341, 1408, 341, 1024, metres]),
);
export const saplings = [9.353, 9.353, 7.777, 7.777, 7.704].map((metres, i) => [
	i * 819,
	0,
	819,
	1408,
	metres,
]);

/** Cells of the second sheet: height in the sheet, metres it shows and metres of tree. */
const mixed = (
	row: number,
	column: number,
	metres: number,
	top: number,
	hue: number[],
) => {
	const [from, wide, high] = row ? [0, 819, 1408] : [1408, 341, 1024];
	return [
		column * wide,
		from,
		wide,
		Math.round((high * top) / metres),
		top,
		...hue,
	];
};
const needled = [1.15, 1.2, 0.95];
export const pines = [
	[26.923, 20.29],
	[24.441, 14.79],
	[26.041, 17.45],
].flatMap(([metres, top], i) =>
	[0, 1, 2, 3].map((k) => mixed(0, 4 * i + k, metres!, top!, needled)),
);
export const youngPines = [
	[11.389, 11.29],
	[9.801, 8.91],
	[6.9, 6.8],
].map(([metres, top], i) => mixed(1, i, metres!, top!, needled));
export const broadleaves = [3, 4].map((i) =>
	mixed(1, i, 10.005, 4.53, [2.4, 1.9, 0.9]),
);

export type Spot = [x: number, z: number, cell: number[], scale: number];

export function instances(
	scene: T.Scene,
	geometry: T.BufferGeometry,
	material: T.Material,
) {
	const list: T.Matrix4[] = [],
		tints: T.Color[] = [];
	return {
		material,
		add(dummy: T.Object3D, shade = 1) {
			dummy.updateMatrix();
			list.push(dummy.matrix.clone());
			tints.push(new T.Color(shade, shade, shade));
		},
		build() {
			const mesh = new T.InstancedMesh(geometry, material, list.length);
			for (const [i, m] of list.entries()) {
				mesh.setMatrixAt(i, m);
				mesh.setColorAt(i, tints[i]);
			}
			mesh.castShadow = mesh.receiveShadow = true;
			scene.add(mesh);
			return mesh;
		},
	};
}

/** Layer of what the mirror of the water leaves out. */
export const NEAR = 1;
/** Pictures of a tree that lies, and most trees that lie at once in full. */
const LYING = 7,
	MOST = 60;

// Billboards that carry the scanned tree's colour, normals and outline.
export function conifers(
	atlas: Loaded,
	shared: Record<string, T.IUniform>,
	spots: Spot[],
	height: (x: number, z: number) => number,
	rand: () => number,
	/** Of each spot, the tree in the texture of sway.ts that it moves with. */
	whos?: number[],
) {
	for (const map of [atlas.color, atlas.detail])
		map.wrapS = map.wrapT = T.ClampToEdgeWrapping;
	const uniforms = {
		crown: { value: atlas.color },
		outline: { value: atlas.detail },
		/** Zero in the mirror of the water, which shows every tree as a picture. */
		limbs: { value: 1 },
		...shared,
	};
	const turned = (blown?: number[]): [string, string][] => [
		[
			"common",
			`@\n${blown ? swayGlsl : ""}attribute vec4 cell,habit;varying float droop;attribute vec4 stem;attribute vec2 near;uniform float limbs;flat varying float gone;flat varying vec4 part,grown;varying vec2 spot;varying vec3 toward,axis;varying vec3 at;varying float rise;flat varying float lies;`,
		],
		[
			"begin_vertex",
			`vec3 root=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
// The picture turns about its stem, which leans when the tree falls.
vec2 size_=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));axis=stem.xyz;lies=step(.01,stem.w);
toward=isOrthographic?vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]):cameraPosition-root;
toward=normalize(toward-axis*dot(toward,axis));
// A tree that lies would look flat, so it is several pictures that stay put.
if(stem.w>0.){vec3 level=normalize(cross(axis,vec3(0.,1.,0.))),stay=cos(stem.w)*level+sin(stem.w)*cross(axis,level);
toward=stay*(dot(stay,toward)<0.?-1.:1.);}
vec3 transformed=(cross(axis,toward)*position.x*size_.x+axis*position.y*size_.y)/vec3(size_,1.);
part=cell;grown=habit;gone=near.x*limbs;spot=vec2(position.x+.5,position.y);rise=position.y*size_.y;droop=0.;
${blown ? "vec4 sways=swayed(near.y);transformed+=vec3(sways.x,0.,sways.y)*position.y*position.y/vec3(size_,1.);vec3 over_=cross(axis,toward);droop=dot(sways.zw,over_.xz)*(1.+beats(crowny,habit.w*5.,habit.w*9.+position.y*9.));" : ""}`,
		],
		place[1],
	];
	// Seventeen scans make thousands of trees, so each one tapers, leans, bows and
	// loses twigs in its own way.
	// host input: the bow of a stem, a shape.
	const cut = `float up=spot.y,side=(spot.x-.5)*(1.+grown.x*up*up)+grown.y*up*(1.-up)*(1.+.8*sin(up*9.+grown.w));
// Limbs bend with the wind, most at their tips.
side-=2.*droop*side*side;
vec2 leaf=mix(part.xy,part.zw,vec2(clamp(side+.5,0.,1.),up));
vec4 pack=texture2D(outline,leaf);
vec2 px=leaf*vec2(4096.,2432.);
float mip=max(0.,.5*log2(max(dot(dFdx(px),dFdx(px)),dot(dFdy(px),dFdy(px)))));
float cover=pack.b*(1.+.28*mip),far=smoothstep(0.,1.2,mip);
if(cover<.05||abs(side)>.5)discard;
vec2 twig=vec2(side*9.,up*26.)+grown.w*13.;
if(mip<4.)cover-=grown.z*smoothstep(.05,.16,abs(side))*smoothstep(.42,.75,.65*mottle(twig)+.35*mottle(twig*3.1));
cover*=step(abs(side),.5);`;
	const pars =
		"@\nuniform sampler2D crown,outline;varying float droop;flat varying float gone;flat varying vec4 part,grown;varying vec2 spot;varying vec3 toward,axis;varying vec3 at;varying float rise;flat varying float lies;" +
		noise;
	const material = extend(
		new T.MeshStandardMaterial({
			roughness: 0.85,
			alphaTest: 0.5,
			alphaToCoverage: true,
			side: T.DoubleSide,
			shadowSide: T.DoubleSide,
		}),
		whos ? "conifer-blown" : "conifer",
		uniforms,
		[
			...turned(whos),
			[
				// The picture that the sun sees cuts this one along the stem and would leave
				// half of it black. Look for shadows from the sunny side of the crown.
				"shadowmap_vertex",
				`#if defined(USE_SHADOWMAP)&&NUM_DIR_LIGHT_SHADOWS>0
worldPosition.xyz-=normalize(vec3(directionalShadowMatrix[0][0][2],directionalShadowMatrix[0][1][2],directionalShadowMatrix[0][2][2]))*size_.x*.5;
#endif
@`,
			],
		],
		[
			["common", pars],
			[
				"map_fragment",
				// Near trees show the limbs of boughs.ts in place of their picture.
				"if(gone>0.&&hash(gl_FragCoord.xy)<=gone)discard;" +
					cut +
					`
// A blurred outline tells how deep a needle lies in the crown and in the wood.
float deep=smoothstep(.25,.95,.6*textureLod(outline,leaf,5.5).b+.4*textureLod(outline,leaf,3.).b),low=1.-smoothstep(1.,9.,rise);
diffuseColor.rgb*=texture2D(crown,leaf).rgb*vec3(.72,.8,.78)*mix(1.45,.25,max(deep,.75*low));diffuseColor.rgb*=mix(vec3(1.),vec3(.8,.72,.5),lies);diffuseColor.a=cover;`,
			],
			[
				// Far away the filtered outline tells the share of the pixel it covers.
				"alphatest_fragment",
				"diffuseColor.a=clamp((cover-.5)*mix(1./max(fwidth(cover),.2),1.6,far)+.5,0.,1.);if(diffuseColor.a<.1)discard;",
			],
			[
				"normal_fragment_maps",
				`vec2 m=pack.xy*2.-1.;vec3 face=normalize(toward);
vec3 bent=cross(axis,face)*m.x+axis*m.y+face*sqrt(max(.04,1.-dot(m,m)));
// The pictures of a tree that lies share the light of one round crown.
bent=mix(bent,cross(axis,face)*(spot.x-.5)*3.+axis*m.y*.4+vec3(0.,.5,0.),lies);
// A crown is round, whatever its picture says.
bent+=(1.-lies)*(cross(axis,face)*side*2.6+axis*.35);
normal=normalize((viewMatrix*vec4(normalize(bent),0.)).xyz);`,
			],
			[
				"lights_fragment_end",
				`@
// Needles pass some low sun toward a camera that faces it.
float through=pow(max(0.,dot(-normalize(toward),directionalLights[0].direction*mat3(viewMatrix))),2.);
reflectedLight.directDiffuse+=diffuseColor.rgb*directionalLights[0].color*through*(.03+.3*(1.-deep)*(1.-low));`,
			],
		],
	);
	const depth = extend(
		new T.MeshDepthMaterial({
			depthPacking: T.RGBADepthPacking,
			alphaTest: 0.5,
		}),
		"conifer-depth",
		uniforms,
		// Shadows are drawn seldom, so they stay where the trees rest.
		turned(),
		[
			["common", pars],
			["map_fragment", cut + "\ndiffuseColor.a=cover;"],
		],
	);
	const dummy = new T.Object3D(),
		tint = new T.Color();
	const mesh = new T.InstancedMesh(
		new T.PlaneGeometry(1, 1, 1, whos ? 4 : 1).translate(0, 0.5, 0),
		material,
		spots.length + (LYING - 1) * MOST,
	);
	const cells = new Float32Array(mesh.count * 4),
		habits = new Float32Array(mesh.count * 4),
		stems = new Float32Array(mesh.count * 4);
	/** Where each picture lies in the lists below, which are kept near to far. */
	const slot = Uint32Array.from(cells.subarray(0, mesh.count), (_, i) => i);
	/** First of the further pictures of each tree that lies. */
	const lying = new Map<number, number>();
	mesh.count = spots.length;
	for (const [i, [x, z, cell, scale]] of spots.entries()) {
		stems[4 * i + 1] = 1;
		const [u, v, w, h, metres, red = 1, green = 1, blue = 1] = cell;
		dummy.position.set(x, height(x, z) - 0.1 * scale, z);
		dummy.rotation.set(0, 0, 0);
		dummy.scale.set(
			((metres * w) / h) * scale * (0.8 + 0.4 * rand()),
			metres * scale * (0.9 + 0.2 * rand()),
			1,
		);
		dummy.updateMatrix();
		mesh.setMatrixAt(i, dummy.matrix);
		const shade = 0.6 + 0.6 * rand();
		mesh.setColorAt(
			i,
			new T.Color(
				red * shade * (0.84 + 0.34 * rand()),
				green * shade,
				blue * shade * (0.8 + 0.3 * rand()),
			),
		);
		const edges = [(u + 2) / 4096, (u + w - 2) / 4096];
		if (rand() < 0.5) edges.reverse();
		cells.set([edges[0], v / 2432, edges[1], (v + h - 2) / 2432], 4 * i);
		// Taper of the crown, bow of the trunk, lost twigs and a seed.
		habits.set(
			[1.4 * rand(), 0.16 * (rand() - 0.5), 0.2 + 0.8 * rand(), 9 * rand()],
			4 * i,
		);
	}
	mesh.geometry.setAttribute("cell", new T.InstancedBufferAttribute(cells, 4));
	mesh.geometry.setAttribute(
		"habit",
		new T.InstancedBufferAttribute(habits, 4),
	);
	// The share of the picture that near limbs hide, and the tree it moves with. They
	// share a buffer, because WebGPU takes eight.
	const nears = new T.InstancedBufferAttribute(
		new Float32Array(cells.length / 2),
		2,
	);
	for (const [i, who] of whos?.entries() ?? []) nears.setY(i, who);
	mesh.geometry.setAttribute("near", nears);
	const stem = new T.InstancedBufferAttribute(stems, 4);
	mesh.geometry.setAttribute("stem", stem);
	mesh.customDepthMaterial = depth;
	mesh.castShadow = mesh.receiveShadow = true;
	mesh.frustumCulled = false;
	mesh.onBeforeRender = (_renderer, _scene, camera) => {
		uniforms.limbs.value = camera.layers.isEnabled(NEAR) ? 1 : 0;
	};
	return {
		mesh,
		/** Draw near trees first, so that they hide the ones behind before those cost. */
		sort(eye: T.Vector3) {
			const at = mesh.instanceMatrix.array;
			const far = Float32Array.from(slot, (j) =>
				Math.hypot(at[16 * j + 12]! - eye.x, at[16 * j + 14]! - eye.z),
			);
			const order = Array.from({ length: mesh.count }, (_, i) => i).sort(
				(a, b) => far[a]! - far[b]!,
			);
			const { cell, habit } = mesh.geometry.attributes;
			for (const row of [
				mesh.instanceMatrix,
				mesh.instanceColor!,
				cell as T.InstancedBufferAttribute,
				habit as T.InstancedBufferAttribute,
				stem,
				nears,
			]) {
				const was = row.array.slice(),
					w = row.itemSize;
				for (const [to, i] of order.entries())
					row.array.set(was.subarray(slot[i]! * w, slot[i]! * w + w), to * w);
				row.needsUpdate = true;
			}
			for (const [to, i] of order.entries()) slot[i] = to;
		},
		/** Hide this share of the picture of each tree from the front of the list. */
		fade(shares: Float32Array) {
			const to = nears.array as Float32Array;
			for (const [i, share] of shares.entries()) to[2 * slot[i]!] = share;
			for (const [i, more] of lying)
				for (let k = 0; k < LYING - 1; k++)
					to[2 * slot[more + k]!] = shares[i] ?? 0;
			nears.needsUpdate = true;
		},
		/** Put the foot of a tree of this length at a height and its stem along a way. */
		stand(i: number, foot: T.Vector3, tall: number, along: T.Vector3) {
			const to = mesh.instanceMatrix.array;
			const at = slot[i]!;
			to[16 * at + 5] = tall;
			foot.toArray(to, 16 * at + 12);
			const leans = along.y < 0.985;
			stems.set([...along.toArray(), leans ? 0.4 : 0], 4 * at);
			if (leans && !lying.has(i) && lying.size < MOST) {
				lying.set(i, mesh.count);
				for (let k = 1; k < LYING; k++, mesh.count++) {
					mesh.setColorAt(
						mesh.count,
						tint.fromArray(mesh.instanceColor!.array, 3 * at),
					);
					for (const row of [cells, habits])
						row.copyWithin(4 * mesh.count, 4 * at, 4 * at + 4);
					habits[4 * mesh.count + 3] += k;
					nears.setY(mesh.count, whos?.[i] ?? i);
				}
				mesh.instanceColor!.needsUpdate = true;
				for (const name of ["cell", "habit"])
					mesh.geometry.attributes[name].needsUpdate = true;
				nears.needsUpdate = true;
			}
			const more = lying.get(i);
			if (more !== undefined)
				for (let k = 1; k < LYING; k++) {
					const j = slot[more + k - 1]!;
					to.copyWithin(16 * j, 16 * at, 16 * at + 16);
					// Upright again after a reset, they hide in the first one.
					if (!leans) to.fill(0, 16 * j, 16 * j + 12);
					stems.set([...along.toArray(), 0.4 + (k * Math.PI) / LYING], 4 * j);
				}
			mesh.instanceMatrix.needsUpdate = true;
			stem.needsUpdate = true;
		},
	};
}

// Scanned grass clumps, lightest first.
export function turf(
	tufts: T.Group,
	blades: T.Texture,
	/** Left out where sway.ts moves the blades. */
	sway?: { lean: T.IUniform<T.Vector2>; time: T.IUniform<number> },
) {
	const skin = (tufts.children[0] as T.Mesh).material as T.MeshStandardMaterial;
	skin.alphaMap = blades;
	skin.alphaTest = 0.42;
	skin.alphaToCoverage = true;
	skin.side = T.DoubleSide;
	skin.roughness = 0.75;
	extend(
		skin,
		sway ? "tuft" : "turf",
		sway ?? {},
		[
			[
				"common",
				`@\n${sway ? "uniform vec2 lean;uniform float time;" : ""}varying float lift;`,
			],
			[
				"begin_vertex",
				sway
					? `@
lift=clamp(position.y*4.,0.,1.);
vec2 root=instanceMatrix[3].xz;
transformed.xz+=lift*lift*(${sways[0]}+${sways[1]}*length(lean))*vec2(sin(time*${sways[2]}+root.x*2.+root.y),cos(time*${sways[3]}+root.y*2.3));
// Clumps are turned at random. Undo that turn so all of them lean downwind.
vec3 downwind=vec3(lean.x,0.,lean.y)*mat3(instanceMatrix);
transformed.xz+=lift*lift*.02*downwind.xz/dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz);`
					: "@\nlift=clamp(position.y*4.,0.,1.);",
			],
		],
		[
			["common", "@\nvarying float lift;"],
			["map_fragment", "@\ndiffuseColor.rgb*=mix(.6,1.9,lift);"],
			[
				"normal_fragment_maps",
				// Blades scatter light through, so both faces read the open sky.
				"vec3 open=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;normal=dot(normal,normal)>.5?normalize(mix(normal*faceDirection,open,.72)):open;",
			],
		],
	);
	const clumps = tufts.children
		.map((o) => (o as T.Mesh).geometry)
		.filter((g) => g.index!.count < 2500)
		.sort((a, b) => a.index!.count - b.index!.count);
	return { skin, clumps };
}

/** Short meadow: tufts of curved blades that close over the ground scan. */
export function lawn(
	scene: T.Scene,
	random: () => number,
	count: number,
	spot: () => readonly [number, number] | undefined,
	groundY: (x: number, z: number) => number,
	/** Height factor that lowers the grass to nothing at the edge. */
	fade: (at: readonly [number, number]) => number,
) {
	const skin = extend(
		new T.MeshStandardMaterial({
			vertexColors: true,
			side: T.DoubleSide,
			roughness: 1,
		}),
		"lawn",
		{},
		[],
		[
			[
				"normal_fragment_maps",
				// Blades scatter light through, so both faces read the open sky.
				"normal=normalize(mix(normal*faceDirection,(viewMatrix*vec4(0.,1.,0.,0.)).xyz,.6));",
			],
		],
	);
	const root = new T.Color(0x1c230f),
		green = new T.Color(0x4c5c28),
		straw = new T.Color(0x857a4c);
	const shapes = [0, 1, 2].map(() => {
		const at: number[] = [],
			hue: number[] = [],
			face: number[] = [],
			index: number[] = [];
		for (let b = 0; b < 46; b++) {
			const a = 6.283 * random(),
				r = 0.085 * Math.sqrt(random()),
				turn = 6.283 * random();
			const tall = 0.035 + 0.075 * random() ** 1.6,
				bend = tall * (0.15 + 0.7 * random()),
				wide = 0.0011 + 0.0013 * random();
			const tip = green.clone().lerp(straw, random() ** 3);
			const first = at.length / 3;
			for (const [t, w] of [
				[0, 1],
				[0.55, 0.85],
				[1, 0],
			]) {
				const lean = bend * t * t;
				for (const side of w ? [-1, 1] : [0]) {
					at.push(
						r * Math.cos(a) +
							lean * Math.cos(turn) -
							side * w * wide * Math.sin(turn),
						tall * t * (1 - 0.25 * t * (bend / tall)),
						r * Math.sin(a) +
							lean * Math.sin(turn) +
							side * w * wide * Math.cos(turn),
					);
					// Each blade leans its light toward the side it bends to.
					face.push(0.7 * Math.cos(turn), 0.7, 0.7 * Math.sin(turn));
					hue.push(
						...root
							.clone()
							.lerp(tip, Math.min(1, 0.15 + t))
							.toArray(),
					);
				}
			}
			index.push(first, first + 1, first + 2, first + 1, first + 3, first + 2);
			index.push(first + 2, first + 3, first + 4);
		}
		const g = new T.BufferGeometry();
		g.setAttribute("position", new T.Float32BufferAttribute(at, 3));
		g.setAttribute("color", new T.Float32BufferAttribute(hue, 3));
		g.setAttribute("normal", new T.Float32BufferAttribute(face, 3));
		g.setIndex(index);
		return instances(scene, g, skin);
	});
	const pose = new T.Object3D();
	for (let i = 0; i < count; i++) {
		const at = spot();
		if (!at) continue;
		pose.position.set(at[0], groundY(...at), at[1]);
		pose.rotation.y = 6.283 * random();
		pose.scale.set(1, (0.5 + 0.8 * random()) * fade(at), 1);
		shapes[i % 3].add(pose, 0.75 + 0.4 * random());
	}
	for (const shape of shapes) {
		const mesh = shape.build();
		mesh.castShadow = false;
		// The mirror pass skips it.
		mesh.layers.set(1);
	}
}

/** A coarse copy: corners in one of `cells` across become one. Corners that lie
 * together keep one place, and stay apart where the picture on them is cut. */
function crude(from: T.BufferGeometry, cells: number) {
	const { position, normal, uv } = from.attributes;
	from.computeBoundingBox();
	const { min, max } = from.boundingBox!;
	const side = Math.max(...max.clone().sub(min).toArray()) / cells;
	const heaps = new Map<string, number[]>();
	const corners = new Map<string, number>();
	const at: number[][] = [],
		of: number[] = [],
		flat: number[] = [],
		up: T.Vector3[] = [];
	for (let i = 0; i < position.count; i++) {
		const p = new T.Vector3().fromBufferAttribute(position, i);
		const cell = p
			.clone()
			.sub(min)
			.divideScalar(side)
			.toArray()
			.map(Math.floor)
			.join();
		const heap = heaps.get(cell) ?? [0, 0, 0, 0];
		heaps.set(cell, heap);
		for (const [k, v] of [...p.toArray(), 1].entries()) heap[k] += v;
		const [u, v] = [uv.getX(i), uv.getY(i)];
		const key = `${cell}/${Math.floor(u * 7)},${Math.floor(v * 7)}`;
		const corner = corners.get(key) ?? at.length;
		if (corner === at.length) {
			corners.set(key, corner);
			at.push(heap);
			flat.push(u, v);
			up.push(new T.Vector3());
		}
		up[corner].add(p.fromBufferAttribute(normal, i));
		of.push(corner);
	}
	const index: number[] = [];
	for (let i = 0; i < (from.index?.count ?? position.count); i += 3) {
		const [a, b, c] = [0, 1, 2].map(
			(k) => of[from.index?.getX(i + k) ?? i + k],
		);
		if (at[a] !== at[b] && at[b] !== at[c] && at[c] !== at[a])
			index.push(a, b, c);
	}
	const list = (values: number[], size: number) =>
		new T.Float32BufferAttribute(values, size);
	const made = new T.BufferGeometry();
	const places = at.flatMap(([x, y, z, n]) => [x / n, y / n, z / n]);
	made.setAttribute("position", list(places, 3));
	const sides = up.flatMap((v) => v.normalize().toArray());
	made.setAttribute("normal", list(sides, 3));
	made.setAttribute("uv", list(flat, 2));
	made.setIndex(index);
	return made;
}

/** Many copies of a scan. The near ones are drawn in full, the others from a
 * coarse copy, and those smaller than a few pixels not at all. */
export function crowd(
	scene: T.Scene,
	geometry: T.BufferGeometry,
	material: T.Material,
	cells = 14,
	/** Farthest copy that is drawn, in sizes of the scan. */
	most = 500,
	/** One more layer that shows them. */
	layer = 0,
) {
	geometry.computeBoundingSphere();
	const reach = geometry.boundingSphere!.radius;
	const places: number[] = [],
		shades: number[] = [];
	const pair = (count: number) =>
		[geometry, crude(geometry, cells)].map((shape) => {
			const mesh = new T.InstancedMesh(shape, material, count);
			mesh.setColorAt(0, new T.Color());
			mesh.castShadow = mesh.receiveShadow = true;
			mesh.layers.enable(layer);
			// Copies come and go, so the box of the first ones would be wrong.
			mesh.frustumCulled = false;
			scene.add(mesh);
			return mesh;
		});
	let meshes: T.InstancedMesh[] = [];
	const full: number[] = [];
	return {
		/** The copies that are drawn in full now, in the order of their mesh. */
		full,
		/** Matrix of each copy, 16 numbers. */
		places,
		add(dummy: T.Object3D, shade = 1) {
			dummy.updateMatrix();
			places.push(...dummy.matrix.elements);
			shades.push(shade);
		},
		look(eye: T.Vector3) {
			if (!shades.length) return;
			if (!meshes.length) meshes = pair(shades.length);
			for (const mesh of meshes) mesh.count = 0;
			full.length = 0;
			for (let i = 0; i < shades.length; i++) {
				const m = 16 * i;
				const size =
					2 * reach * Math.hypot(places[m], places[m + 1], places[m + 2]);
				const far = Math.hypot(
					places[m + 12] - eye.x,
					places[m + 13] - eye.y,
					places[m + 14] - eye.z,
				);
				if (far > most * size) continue;
				const mesh = meshes[far > 9 * size ? 1 : 0];
				const k = mesh.count++;
				if (mesh === meshes[0]) full.push(i);
				for (let j = 0; j < 16; j++)
					mesh.instanceMatrix.array[16 * k + j] = places[m + j];
				mesh.instanceColor!.array.fill(shades[i], 3 * k, 3 * k + 3);
			}
			for (const mesh of meshes) {
				mesh.visible = mesh.count > 0;
				mesh.instanceMatrix.needsUpdate = true;
				mesh.instanceColor!.needsUpdate = true;
			}
		},
	};
}
