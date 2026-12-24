// The second call: the alley after rain. One sodium lamp lights it, walls pass that
// light on, and the wet ground mirrors the houses and the fire.
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {
	alley,
	alleySolids,
	type Built,
	build,
	end,
	lampAt,
	left,
	right,
	seats,
} from "./alley.ts";
import { file } from "./models.ts";
import { sheet } from "./rinse.ts";
import * as scan from "./scans.ts";
import { extend, type Loaded, loadScans, noise, place } from "./surfaces.ts";
import type { Setting } from "./yard.ts";

/** Colour of the lamp and of the sky over a city at night. */
const sodium = new T.Color(1, 0.6, 0.28);
const heaven = new T.Color(0.021, 0.026, 0.044);
const near = 5.4;
const tall = 7.4;

/** Light that reaches a point from all sides after one bounce, on a grid: from the
 * lamp in red and from the sky in green. Solved once, by tracing the large boxes. */
export function gather(blocks: T.Box3[], lamp: T.Vector3) {
	const cell = 0.3;
	const low = new T.Vector3(-5.4, -0.3, end - 1.2);
	const [nx, ny, nz] = [36, 42, 107];
	const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
	const solid = new Uint8Array(nx * ny * nz);
	for (const { min, max } of blocks) {
		const [a, b] = [min, max].map((v) => v.clone().sub(low).divideScalar(cell));
		for (const k of ["x", "y", "z"] as const) {
			// A thin slab still fills one layer.
			const lack = 1 - (b[k] - a[k]);
			if (lack > 0) {
				a[k] -= lack / 2;
				b[k] += lack / 2;
			}
		}
		for (
			let k = Math.max(0, Math.round(a.z));
			k < Math.min(nz, Math.round(b.z));
			k++
		)
			for (
				let j = Math.max(0, Math.round(a.y));
				j < Math.min(ny, Math.round(b.y));
				j++
			)
				for (
					let i = Math.max(0, Math.round(a.x));
					i < Math.min(nx, Math.round(b.x));
					i++
				)
					solid[at(i, j, k)] = 1;
	}
	for (let k = 0; k < nz; k++)
		for (let i = 0; i < nx; i++) solid[at(i, 0, k)] = 1;
	const source = lamp.clone().sub(low).divideScalar(cell);
	/** Walks from cell to cell. Returns the cell it stops in and the axis it came by.
	 * It runs for millions of rays before the first picture, so it makes no arrays. */
	const hit = { cell: -1, axis: 0, sign: 0 };
	const walk = (
		[px, py, pz]: number[],
		[dx, dy, dz]: number[],
		far: number,
	) => {
		let i = Math.floor(px);
		let j = Math.floor(py);
		let k = Math.floor(pz);
		const [si, sj, sk] = [dx > 0 ? 1 : -1, dy > 0 ? 1 : -1, dz > 0 ? 1 : -1];
		const [ex, ey, ez] = [Math.abs(1 / dx), Math.abs(1 / dy), Math.abs(1 / dz)];
		let x = (dx > 0 ? i + 1 - px : px - i) * ex;
		let y = (dy > 0 ? j + 1 - py : py - j) * ey;
		let z = (dz > 0 ? k + 1 - pz : pz - k) * ez;
		for (;;) {
			let axis = 2;
			if (x < y && x < z) {
				if (x > far) return false;
				axis = 0;
				i += si;
				x += ex;
			} else if (y < z) {
				if (y > far) return false;
				axis = 1;
				j += sj;
				y += ey;
			} else {
				if (z > far) return false;
				k += sk;
				z += ez;
			}
			if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz)
				return false;
			const cell = i + nx * (j + ny * k);
			if (!solid[cell]) continue;
			hit.cell = cell;
			hit.axis = axis;
			hit.sign = axis === 0 ? -si : axis === 1 ? -sj : -sk;
			return true;
		}
	};
	const known = new Map<number, number>();
	/** Lamp light on one face of a solid cell. */
	const lit = (index: number, axis: number, sign: number) => {
		const key = 6 * index + 2 * axis + Number(sign > 0);
		const old = known.get(key);
		if (old !== undefined) return old;
		const p = [
			index % nx,
			Math.floor(index / nx) % ny,
			Math.floor(index / nx / ny),
		];
		const from = p.map((v, k) => v + (k === axis ? 0.5 + 0.52 * sign : 0.5));
		const way = [source.x - from[0], source.y - from[1], source.z - from[2]];
		const long = Math.hypot(...way);
		const facing = (way[axis] * sign) / long;
		let light = 0;
		if (facing > 0) {
			const d = way.map((v) => v / long || 1e-6);
			if (!walk(from, d, long - 1.2)) light = facing / (long * cell) ** 2;
		}
		known.set(key, light);
		return light;
	};
	const rays = Array.from({ length: 40 }, (_, i) => {
		const y = 1 - (2 * i + 1) / 40;
		const r = Math.sqrt(1 - y * y);
		return [r, y, i * 2.39996];
	});
	const albedo = 0.42;
	let found = new Float32Array(2 * solid.length);
	for (let k = 0; k < nz; k++)
		for (let j = 0; j < ny; j++)
			for (let i = 0; i < nx; i++) {
				const index = at(i, j, k);
				if (solid[index]) continue;
				const spin = ((i * 7 + j * 13 + k * 29) % 16) * 0.3927;
				let lamplight = 0;
				let open = 0;
				for (const [r, y, a] of rays) {
					const d = [r * Math.cos(a + spin), y, r * Math.sin(a + spin)];
					if (walk([i + 0.5, j + 0.5, k + 0.5], d, 1e9)) {
						const { cell, axis, sign } = hit;
						lamplight += lit(cell, axis, sign);
						// A little sky comes back from the walls as well.
						open += 0.06;
					} else {
						open += y > 0 ? 1 : 0.25;
						// The street that the alley leaves has lamps of its own.
						if (d[2] > 0.3 && y < 0.6) lamplight += 0.035;
					}
				}
				found[2 * index] = (lamplight * albedo) / Math.PI / rays.length;
				found[2 * index + 1] = open / rays.length;
			}
	// Soften the noise, and carry the light half a cell into the walls so that
	// reading between cells does not draw a dark seam.
	const full = Uint8Array.from(solid, (v) => 1 - v);
	for (let pass = 0; pass < 3; pass++) {
		const next = found.slice();
		const filled = full.slice();
		for (let k = 1; k < nz - 1; k++)
			for (let j = 1; j < ny - 1; j++)
				for (let i = 1; i < nx - 1; i++) {
					const index = at(i, j, k);
					if (pass === 0 && !full[index]) continue;
					if (pass > 0 && full[index]) continue;
					let sum = 0;
					let [a, b] = [0, 0];
					for (const by of [0, 1, -1, nx, -nx, nx * ny, -nx * ny]) {
						const w = full[index + by] * (by ? 1 : 2);
						sum += w;
						a += w * found[2 * (index + by)];
						b += w * found[2 * (index + by) + 1];
					}
					if (!sum) continue;
					next[2 * index] = a / sum;
					next[2 * index + 1] = b / sum;
					filled[index] = 1;
				}
		found = next;
		full.set(filled);
	}
	const map = new T.Data3DTexture(
		Uint16Array.from(found, (v) => T.DataUtils.toHalfFloat(v)),
		nx,
		ny,
		nz,
	);
	map.format = T.RGFormat;
	map.type = T.HalfFloatType;
	map.minFilter = map.magFilter = T.LinearFilter;
	map.needsUpdate = true;
	return { map, low, size: new T.Vector3(nx, ny, nz).multiplyScalar(cell) };
}

const ambient = `precision highp sampler3D;uniform sampler3D volume;uniform vec3 volumeLow,volumeSize,lampGlow,skyGlow;uniform vec4 hearths[4];
vec3 around(vec3 p,vec3 n){vec2 v=texture(volume,(p+n*.27-volumeLow)/volumeSize).rg;vec3 sum=v.r*lampGlow+v.g*skyGlow;
// Firelight that the walls across throw back into the shadows.
for(int i=0;i<4;i++){vec3 d=p-hearths[i].xyz;sum+=vec3(1.,.5,.2)*hearths[i].w*.004/(1.+dot(d,d)*.05);}
return sum;}`;
/** The lamps of the fires are points, but a flame is as wide as a door: its shine
 * spreads out instead of burning one white spot into a wall. */
const soft =
	"reflectedLight.directSpecular/=1.+luminance(reflectedLight.directSpecular)/.22;";
/** Light from the grid in place of the same sky for every point. */
const { lights_fragment_maps } = T.ShaderChunk;
const byVolume = (mirror = "") => {
	const swap = (from: string, to: string, text: string) => {
		if (!text.includes(from)) throw Error("Unexpected three.js light chunk");
		return text.replace(from, to);
	};
	return swap(
		"radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );",
		mirror ||
			`${soft}radiance+=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness)*clamp(luminance(iblIrradiance)/PI/.035,.04,1.);`,
		swap(
			"iblIrradiance += getIBLIrradiance( geometryNormal );",
			"iblIrradiance+=PI*around(at,inverseTransformDirection(geometryNormal,viewMatrix));",
			lights_fragment_maps,
		),
	);
};

export const night: Setting = async ({ renderer, scene, camera, time }) => {
	const [scans, { scene: street }, { scene: bike }] = await Promise.all([
		loadScans({
			plaster: scan.plaster,
			concrete: scan.concrete,
			paving: scan.paving,
			rust: scan.rust,
			iron: scan.iron,
		}),
		file("asset:street.glb"),
		file("bob:bike"),
	]);
	let seed = 41;
	const rand = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const made = build(rand);
	const lampPlace = new T.Vector3(...lampAt);
	const power = 150;
	const volume = gather(made.blocks, lampPlace);
	const { cells } = alley;
	const spots = cells.map(
		({ at, size }) => new T.Vector4(...at, 0.4 + 0.5 * Math.max(...size)),
	);
	const states = cells.map(() => new T.Vector4());
	const planks = { takesKgPerM2: 0.5, takesS: 3, keepsM: 0 };
	const rows = Array.from({ length: 24 }, (): [number, number] => [
		tall / 24,
		1,
	]);
	const long = near - end;
	const walls = [
		sheet(96, long / 96, rows, planks),
		sheet(96, long / 96, rows, planks),
		sheet(28, 8 / 28, rows, planks),
	];
	const struck = { value: new T.Vector3(0, -50, 0) };
	const uniforms = {
		spots: { value: spots },
		states: { value: states },
		films: { value: walls.map(({ map }) => map) },
		time,
		struck,
		volume: { value: volume.map },
		volumeLow: { value: volume.low },
		volumeSize: { value: volume.size },
		lampGlow: { value: sodium.clone().multiplyScalar(power) },
		skyGlow: { value: heaven },
		hearths: {
			value: [
				new T.Vector4(-2.5, 1.9, -5),
				new T.Vector4(-2.4, 2.4, -11.5),
				new T.Vector4(2.4, 2.2, -7.5),
				new T.Vector4(0.4, 2.8, -20.5),
			],
		},
	};
	const burning = `uniform vec4 spots[${cells.length}],states[${cells.length}];uniform float time;uniform sampler2D films[3];
// Soot climbs, so what burns marks more of the wall above it than below.
vec3 fires(vec3 p){vec3 sum=vec3(0.);
for(int i=0;i<${cells.length};i++){vec4 s=spots[i];vec3 d=(p-s.xyz)/s.w;d.y*=d.y>0.?.52:1.2;
sum=max(sum,states[i].xyz*exp(-1.2*dot(d,d)));}return sum;}
vec2 filmed(vec3 p){float y=(${tall.toFixed(2)}-p.y)/${tall.toFixed(2)};if(y<0.)return vec2(0.);
if(p.z<${(end + 1.3).toFixed(2)}&&abs(p.x)<3.4)return texture2D(films[2],vec2((p.x+4.)/8.,y)).rg;
vec2 q=vec2((${near.toFixed(2)}-p.z)/${long.toFixed(2)},y);
return p.x<0.?texture2D(films[0],q).rg:texture2D(films[1],q).rg;}`;
	/** Years of rain, then the fire, then the water of the hose. */
	const weather = (kind: "wall" | "steel" | "wood") => `
vec3 up=normalize(facing);float side=at.x*step(.5,abs(up.z))+at.z*step(.5,abs(up.x));
float patchy=mottles(vec2(side*1.7,at.y*1.3)+at.z)-.5;
float flat_=smoothstep(.4,.8,up.y);
float ledge=min(mod(${(-3.35).toFixed(2)}+13.*3.1-at.y+.05,3.1),3.1);
float streak=mottles(vec2(side*4.3,at.y*.8+side))*.7+.3*mottles(vec2(side*11.,at.y*1.6));
float grime=${
		kind === "wall"
			? "smoothstep(.5,1.05,streak+.4*exp(-ledge*1.6)+.4*smoothstep(1.1,.0,at.y)+.5*patchy)"
			: "smoothstep(.5,.95,streak+.5*smoothstep(.7,.0,at.y)+.4*patchy)"
	};
diffuseColor.rgb*=mix(vec3(1.),${kind === "wall" ? "vec3(.3,.29,.26)" : "vec3(.42,.33,.26)"},grime*${kind === "wall" ? ".85" : ".8"});
float damp=max(flat_,smoothstep(.55,.0,at.y+.5*patchy)*.9);
vec3 burns=fires(at);
float soot=smoothstep(.1,.62,burns.y+.4*patchy+.12*(streak-.5));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.017,.015,.014)*(.6+streak)${kind === "steel" ? "+vec3(.05,.03,.02)*smoothstep(.55,.8,mottles(vec2(side*9.,at.y*9.)))" : ""},soot*.95);
vec2 rinse=filmed(at);
float wet=max(damp,max(smoothstep(.2,.55,burns.z+.35*patchy),smoothstep(.1,.45,rinse.x+.3*patchy)));
float lane=mottles(vec2(side*15.+.8*mottles(vec2(side*3.,at.y*2.2)),at.y*1.1+time*.9));
float runs=smoothstep(.00005,.0009,rinse.y)*smoothstep(.36,.7,lane+.22*smoothstep(.0004,.0016,rinse.y));
diffuseColor.rgb*=mix(1.,${kind === "steel" ? ".75" : ".5"},wet*(1.-.6*soot));
roughnessFactor=mix(mix(roughnessFactor,.95,soot*.7),${kind === "steel" ? ".16" : ".24"},wet);roughnessFactor=mix(roughnessFactor,.06,runs);`;
	const hotIron = `@
float glows=smoothstep(.45,.95,burns.x)*(1.-smoothstep(.1,.4,burns.z));
totalEmissiveRadiance+=vec3(1.,.12,.01)*glows*.9*pow(mottles(vec2(side*3.,at.y*3.)+time*.15),2.);`;
	const worldly: [string, string][] = [
		["common", "@\nvarying vec3 at,facing;"],
		["project_vertex", `${place[1][1]}\nfacing=mat3(modelMatrix)*normal;`],
	];
	/** A scan laid on every side of a part by its place in the world. */
	const skin = (
		name: string,
		{ color, detail }: Loaded,
		tile: number,
		kind: "wall" | "steel" | "wood",
		options: T.MeshStandardMaterialParameters,
		/** How far the scan colours the paint, from 0 to 1. */
		much = 1,
	) =>
		extend(
			new T.MeshStandardMaterial({ vertexColors: true, ...options }),
			`night-${name}`,
			{
				...uniforms,
				scanColor: { value: color },
				scanDetail: { value: detail },
			},
			worldly,
			[
				[
					"common",
					`@\nvarying vec3 at,facing;uniform sampler2D scanColor,scanDetail;uniform mat3 normalMatrix;${noise}${burning}${ambient}\nfloat scanRough;vec3 scanBump;`,
				],
				[
					"color_fragment",
					`@
vec3 side3=pow(abs(normalize(facing)),vec3(8.));side3/=side3.x+side3.y+side3.z;
vec3 q=at/${tile.toFixed(3)};q.x+=.37;
vec3 dx=texture2D(scanDetail,q.zy).rgb,dy=texture2D(scanDetail,q.xz).rgb,dz=texture2D(scanDetail,q.xy).rgb;
scanRough=dx.b*side3.x+dy.b*side3.y+dz.b*side3.z;
dx=dx*2.-1.;dy=dy*2.-1.;dz=dz*2.-1.;
scanBump=side3.x*vec3(0.,dx.y,dx.x)+side3.y*vec3(dy.x,0.,dy.y)+side3.z*vec3(dz.xy,0.);
vec3 seen=texture2D(scanColor,q.zy).rgb*side3.x+texture2D(scanColor,q.xz).rgb*side3.y+texture2D(scanColor,q.xy).rgb*side3.z;
diffuseColor.rgb*=mix(vec3(1.),seen*${kind === "wall" ? "1.9" : "2.4"},${much.toFixed(2)});`,
				],
				[
					"roughnessmap_fragment",
					`@\nroughnessFactor*=scanRough;${weather(kind)}`,
				],
				[
					"normal_fragment_maps",
					`normal=normalize(normal+mat3(viewMatrix)*scanBump*(1.-.8*runs)+runs*.1*(mottle(vec2(side*26.,at.y*30.+time*42.))-.5));`,
				],
				["lights_fragment_maps", byVolume()],
				["emissivemap_fragment", hotIron],
			],
		);
	const { piles } = made;
	// A wire is thinner than the lamp is wide: its shade is lost on the way down.
	const wires = piles.wires.mesh(
		new T.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.5 }),
	);
	wires.castShadow = false;
	const group = new T.Group().add(wires);
	group.add(
		piles.plaster.mesh(skin("plaster", scans.plaster, 2.3, "wall", {})),
		piles.concrete.mesh(skin("concrete", scans.concrete, 1.7, "wall", {})),
		piles.steel.mesh(
			skin("steel", scans.rust, 1.1, "steel", { metalness: 0.25 }, 0.6),
		),
		piles.dull.mesh(skin("dull", scans.rust, 0.7, "wood", {}, 0.35)),
		piles.iron.mesh(
			extend(
				new T.MeshStandardMaterial({
					vertexColors: true,
					map: scans.iron.color,
					roughnessMap: scans.iron.detail,
					metalness: 0.35,
					side: T.DoubleSide,
				}),
				"night-iron",
				uniforms,
				worldly,
				[
					["common", `@\nvarying vec3 at,facing;${noise}${burning}${ambient}`],
					[
						"roughnessmap_fragment",
						`${T.ShaderChunk.roughnessmap_fragment.replace(".g;", ".b;")}${weather("steel")}`,
					],
					["lights_fragment_maps", byVolume()],
					["emissivemap_fragment", hotIron],
				],
			),
		),
	);
	group.add(glass(made.panes, uniforms, burning));
	const seen = new Set<T.Material>();
	/** Lights a model from outside by the grid too. */
	const dress = (root: T.Object3D) =>
		root.traverse((part) => {
			if (!(part instanceof T.Mesh)) return;
			for (const material of [part.material].flat() as T.Material[]) {
				if (seen.has(material)) continue;
				seen.add(material);
				extend(material, "night-dress", uniforms, place, [
					["common", `@\nvarying vec3 at;${ambient}`],
					["lights_fragment_maps", byVolume()],
				]);
			}
		});
	// One bike in the paints of the neighbours.
	for (const [name, paint] of Object.entries({
		red: 0x6e1414,
		black: 0x0b0c0e,
		blue: 0x14264a,
		silver: 0x7b8084,
	})) {
		const one = bike.clone();
		one.name = name;
		one.traverse((part) => {
			if (!(part instanceof T.Mesh) || part.material.name !== "paint") return;
			part.material = part.material.clone();
			part.material.color.set(paint);
		});
		street.add(one);
	}
	dress(street);
	for (const [name, at, turn, size] of made.props) {
		const kind = street.getObjectByName(name);
		if (!kind) throw Error(`No scan ${name}`);
		const one = kind.clone();
		one.position.set(...at);
		one.rotation.y = turn;
		one.scale.setScalar(size);
		one.traverse((part) => {
			part.castShadow = part.receiveShadow = true;
		});
		group.add(one);
	}
	for (const sign of made.signs) group.add(board(sign, uniforms));
	scene.add(group);

	// The lamp, its bulb and the damp air that glows around it.
	const lamp = new T.PointLight(sodium, power, 0, 2);
	lamp.position.copy(lampPlace).y -= 0.12;
	lamp.castShadow = true;
	lamp.shadow.mapSize.setScalar(1024);
	lamp.shadow.camera.near = 0.2;
	lamp.shadow.camera.far = 30;
	lamp.shadow.bias = -0.002;
	lamp.shadow.normalBias = 0.02;
	lamp.shadow.radius = 2;
	lamp.shadow.autoUpdate = false;
	lamp.shadow.needsUpdate = true;
	const bulb = new T.Mesh(
		new T.SphereGeometry(0.1, 20, 12).scale(1.9, 0.42, 0.85),
		new T.MeshBasicMaterial({ color: sodium.clone().multiplyScalar(26) }),
	);
	bulb.position.copy(lampPlace);
	const halo = new T.Sprite(
		new T.SpriteMaterial({
			map: glow(),
			color: sodium.clone().multiplyScalar(0.42),
			blending: T.AdditiveBlending,
			depthWrite: false,
		}),
	);
	halo.scale.setScalar(6);
	halo.position.copy(lampPlace);
	scene.add(lamp, bulb, halo, heavens());

	// What the wet ground mirrors: the alley and, apart from it, the flames.
	const mirrored = new T.WebGLRenderTarget(1, 1, {
		type: T.HalfFloatType,
		depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
	});
	const flames = new T.WebGLRenderTarget(1, 1, {
		type: T.HalfFloatType,
		depthBuffer: false,
	});
	const eye = new T.PerspectiveCamera();
	eye.layers.enable(1);
	const project = new T.Matrix4();
	const ground = pavement(scans.paving, {
		...uniforms,
		mirrored: { value: mirrored.texture },
		flames: { value: flames.texture },
		project: { value: project },
	});
	scene.add(ground);

	// Metal and glass mirror this alley, not a borrowed sky.
	const pmrem = new T.PMREMGenerator(renderer);
	const first = pmrem.fromScene(new T.Scene().add(heavens()));
	scene.environment = first.texture;
	scene.environment = pmrem.fromScene(scene, 0, 0.1, 200, {
		position: new T.Vector3(0, 2.4, -9),
	}).texture;
	first.dispose();
	pmrem.dispose();

	const v = new T.Vector3();
	const size = new T.Vector2();
	let since = 0;
	let frames = 0;
	const lamps = [
		[0, 1, 2],
		[3, 4, 5, 6],
		[7, 8, 9, 10],
		[11, 12, 13],
	].map((cells, i) => {
		const light = new T.PointLight(0xff9a4a, 0, 26);
		const { x, y, z } = uniforms.hearths.value[i];
		light.position.set(x, y, z);
		return { light, cells, most: 260 };
	});
	const pending: Parameters<(typeof walls)[number]["step"]>[0][] = [[], [], []];
	return {
		place: { ...alley, solids: alleySolids(made.blocks) },
		// Under a sodium lamp only dark clothes still look like clothes.
		who: [4, 2],
		seats,
		states,
		dress,
		sun: lampPlace
			.clone()
			.sub(v.set(0, 1.5, -8))
			.normalize(),
		sunlight: sodium.clone().multiplyScalar(1.7),
		sky: new T.Color(0.05, 0.045, 0.045),
		exposure: 1.45,
		turn: 0.52,
		edge: { half: 0, at: [3, 0], columns: 1 },
		lamps,
		room: { x: [-1.9, 1.9], z: [-13, 1.2] },
		ground: () => 0,
		floor: () => 0,
		wets: {
			drips: [0],
			dry() {
				for (const wall of walls) wall.dry();
			},
			land({ stream }, kind) {
				const { path, staysKg, spreadM } = stream;
				const [x, y, z] = path[path.length - 1];
				if (kind === "ground") {
					struck.value.set(x, 0, z);
					return;
				}
				if (!staysKg || y > tall) return;
				const row = (24 * (tall - y)) / tall;
				if (z < end + 1.3)
					pending[2].push([((x + 4) * 28) / 8, row, spreadM, staysKg]);
				else
					pending[x < 0 ? 0 : 1].push([
						(96 * (near - z)) / long,
						row,
						spreadM,
						staysKg,
					]);
			},
			step(seconds) {
				since += seconds;
				if (since < 1 / 15) return;
				since = Math.min(since - 1 / 15, 1 / 15);
				for (const [i, wall] of walls.entries()) {
					wall.step(pending[i]);
					pending[i] = [];
					if (wall.wet) wall.show();
				}
			},
		},
		animate(seconds, _, incident, spraying) {
			for (const [i, { light }] of lamps.entries())
				uniforms.hearths.value[i].w = light.intensity;
			// host input: rings where the hose beats the ground fade in a second.
			const beaten = spraying && incident.hits === "ground";
			struck.value.y = T.MathUtils.damp(
				struck.value.y,
				Number(beaten),
				3,
				seconds,
			);
			// Only a crew on its way changes the shadows.
			frames++;
			if (
				frames < 3 ||
				(frames % 4 === 0 &&
					incident.people.some(({ state }) => state === "crew"))
			)
				lamp.shadow.needsUpdate = true;
		},
		mirror(gas) {
			renderer.getDrawingBufferSize(size);
			const [w, h] = [Math.ceil(size.x / 2), Math.ceil(size.y / 2)];
			if (mirrored.width !== w || mirrored.height !== h) {
				mirrored.setSize(w, h);
				flames.setSize(Math.ceil(w * 0.6), Math.ceil(h * 0.6));
			}
			// The camera under the ground sees what the ground mirrors.
			camera.getWorldPosition(v);
			eye.position.set(v.x, -v.y, v.z);
			camera.getWorldDirection(v);
			eye.up.set(0, 1, 0);
			eye.lookAt(
				eye.position.x + v.x,
				eye.position.y - v.y,
				eye.position.z + v.z,
			);
			eye.projectionMatrix.copy(camera.projectionMatrix);
			eye.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
			eye.near = camera.near;
			eye.far = camera.far;
			eye.updateMatrixWorld();
			project
				.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
				.multiply(eye.projectionMatrix)
				.multiply(eye.matrixWorldInverse);
			const { autoClear } = renderer;
			ground.visible = false;
			renderer.autoClear = true;
			renderer.setRenderTarget(mirrored);
			renderer.render(scene, eye);
			const { behind, screen } = gas.material.uniforms;
			behind.value = mirrored.depthTexture;
			screen.value.set(flames.width, flames.height);
			const alpha = renderer.getClearAlpha();
			renderer.setClearAlpha(0);
			renderer.setRenderTarget(flames);
			renderer.render(gas, eye);
			renderer.setClearAlpha(alpha);
			renderer.setRenderTarget(null);
			renderer.autoClear = autoClear;
			ground.visible = true;
		},
	};
};

/** Window glass, dark or with a curtain and a light behind it. */
function glass(
	panes: Built["panes"],
	uniforms: Record<string, T.IUniform>,
	burning: string,
) {
	const turned = { left: Math.PI / 2, right: -Math.PI / 2, end: 0 };
	const mesh = new T.Mesh(
		mergeGeometries(
			panes.map(({ at, size, side, lit }, i) => {
				const g = new T.PlaneGeometry(...size)
					.rotateY(turned[side])
					.translate(...at);
				const { uv } = g.attributes;
				const code = new Float32Array(3 * uv.count);
				for (let k = 0; k < uv.count; k++) {
					code.set([lit === "warm" ? 1 : lit ? 0.5 : 0, uv.getY(k), i], 3 * k);
					uv.setXY(k, (uv.getX(k) - 0.5) * size[0], uv.getY(k) * size[1]);
				}
				return g.setAttribute("code", new T.BufferAttribute(code, 3));
			}),
		),
		extend(
			new T.MeshStandardMaterial({ color: 0x050607, roughness: 0.07 }),
			"night-glass",
			uniforms,
			[
				...place.map(([mark, code]): [string, string] => [
					mark,
					mark === "common"
						? `${code}attribute vec3 code;varying vec3 kind;varying vec2 inside;`
						: `${code}\nkind=code;inside=uv;`,
				]),
			],
			[
				[
					"common",
					`@\nvarying vec3 at,kind;varying vec2 inside;${noise}${burning}${ambient}`,
				],
				["lights_fragment_maps", byVolume()],
				[
					"emissivemap_fragment",
					`@
// Two curtains that do not quite meet, brighter where the lamp of the room is.
float n=floor(kind.z+.5),x=inside.x+.05*sin(inside.y*2.+n),fold=mottles(vec2(x*13.+n*7.,inside.y*.25));
float parted=smoothstep(.05,.1,abs(x-.12*sin(n*3.)));
vec3 room=kind.x>.75?mix(vec3(1.,.62,.27),vec3(.95,.44,.22),fract(n*.37)):vec3(.62,.86,.8);
totalEmissiveRadiance+=step(.25,kind.x)*room*mix(1.5,(.25+.85*fold)*.5,parted)*mix(.45,1.1,kind.y);
vec3 burns=fires(at);
totalEmissiveRadiance+=vec3(1.,.3,.05)*3.*smoothstep(.12,.7,burns.x)*pow(mottles(vec2(inside.x*2.,inside.y*1.4-time*1.9)),1.6);`,
				],
			],
		),
	);
	return mesh;
}

/** Stencils, numbers and a sign: "#" is an enamel plate, "!" a lit box. */
function board(
	{ text, at, side, size }: Built["signs"][number],
	uniforms: Record<string, T.IUniform>,
) {
	const plate = text.startsWith("#");
	const box = text.startsWith("!");
	const canvas = document.createElement("canvas");
	canvas.width = 512;
	canvas.height = Math.round((512 * size[1]) / size[0]);
	const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
	const lines = text.replace(/^[#!]/, "").split("|");
	if (plate || box) {
		pen.fillStyle = plate ? "#1d3f7a" : "#d8cfae";
		pen.fillRect(0, 0, canvas.width, canvas.height);
	}
	pen.fillStyle = plate ? "#f2f0e6" : box ? "#a3261c" : "#1a2a55";
	pen.textAlign = "center";
	pen.textBaseline = "middle";
	const row = canvas.height / lines.length;
	lines.forEach((line, i) => {
		let high = row * 0.78;
		do pen.font = `700 ${high--}px "Arial Narrow",Arial,sans-serif`;
		while (pen.measureText(line).width > canvas.width * 0.92);
		pen.fillText(line, canvas.width / 2, (i + 0.52) * row);
	});
	const map = new T.CanvasTexture(canvas);
	map.colorSpace = T.SRGBColorSpace;
	map.anisotropy = 8;
	const material = new T.MeshStandardMaterial({
		map,
		transparent: !(plate || box),
		opacity: plate || box ? 1 : 0.8,
		roughness: plate ? 0.3 : 0.8,
		...(box
			? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.55 }
			: {}),
	});
	extend(material, `night-sign-${plate}-${box}`, uniforms, place, [
		["common", `@\nvarying vec3 at;${noise}${ambient}`],
		[
			"map_fragment",
			// Paint that came through a stencil years ago.
			`@\ndiffuseColor.a*=smoothstep(.2,.55,mottles(at.zy*14.+at.x*9.));`,
		],
		["lights_fragment_maps", byVolume()],
	]);
	const mesh = new T.Mesh(
		box ? new T.BoxGeometry(...size, 0.16) : new T.PlaneGeometry(...size),
		material,
	);
	mesh.position.set(...at);
	mesh.rotation.y = { left: Math.PI / 2, right: -Math.PI / 2, end: 0 }[side];
	mesh.castShadow = box;
	mesh.receiveShadow = true;
	return mesh;
}

/** The ground of the yard: worn concrete with a drain, still wet, with puddles. */
function pavement(
	{ color, detail }: Loaded,
	uniforms: Record<string, T.IUniform>,
) {
	const mesh = new T.Mesh(
		new T.PlaneGeometry(right - left + 1, 38)
			.rotateX(-Math.PI / 2)
			.translate(0, 0, end + 18),
		extend(
			new T.MeshStandardMaterial(),
			"night-ground",
			{
				...uniforms,
				scanColor: { value: color },
				scanDetail: { value: detail },
			},
			place,
			[
				[
					"common",
					`@\nvarying vec3 at;uniform sampler2D scanColor,scanDetail,mirrored,flames;uniform mat4 project;uniform vec3 struck;uniform float time;${noise}${ambient}
float pool;vec3 flat_;
// Drops still fall from wires and ledges into the puddles.
vec2 rings(vec2 p){vec2 sum=vec2(0.);
for(int k=0;k<2;k++){vec2 q=p*(.9+.5*float(k))+float(k)*5.3,cell=floor(q);float h=hash(cell),t=fract(time*(.23+.2*h)+h*7.);
vec2 c=fract(q)-.5-.5*(vec2(hash(cell+3.),hash(cell+8.))-.5);float r=length(c)+1e-4,w=r-t*.42;
sum+=c/r*cos(w*95.)*exp(-w*w*900.)*(1.-t)*(1.-t)*step(.55,hash(cell+floor(time*(.23+.2*h)+h*7.)));}return sum*.22;}`,
				],
				[
					"map_fragment",
					`vec2 p=at.xz;
vec3 near_=texture2D(scanColor,p/2.6).rgb,off=texture2D(scanColor,p.yx/4.1+.31).rgb;
diffuseColor.rgb*=mix(near_,off,.35)*1.5;
vec3 d=texture2D(scanDetail,p/2.6).rgb;
// Slabs of a drain run down the middle, and the concrete was poured in fields.
float drain=smoothstep(.235,.225,abs(p.x+.1)),lip=smoothstep(.02,.0,abs(abs(p.x+.1)-.235)),joint=smoothstep(.016,.004,abs(fract(p.y/.62)-.5)*.62)*drain;
float field=smoothstep(.014,.004,abs(fract(p.y/3.7+.2)-.5)*3.7)*(1.-drain);
diffuseColor.rgb*=1.-.75*max(max(lip,joint),field*.7);
diffuseColor.rgb*=mix(1.,.82,drain)*mix(.72,1.12,mottles(p*.7));
// Dirt gathers along the walls.
float edge=smoothstep(2.3,3.9,abs(p.x));diffuseColor.rgb*=mix(vec3(1.),vec3(.5,.47,.4),edge*mottles(p*2.1+9.));
float low=.62*mottles(p*.62+vec2(3.7,1.2))+.38*mottles(p*2.3+5.)-.1*exp(-p.x*p.x/.7)+.1*edge+.12*max(max(lip,joint),0.)*-1.;
pool=smoothstep(.46,.4,low);
flat_=vec3((d.xy*2.-1.)*vec2(1.,-1.),0.);
diffuseColor.rgb*=mix(.33,.14,pool);`,
				],
				[
					"roughnessmap_fragment",
					"@\nroughnessFactor=mix(mix(.1,.42,smoothstep(.3,.7,mottles(at.xz*1.1+7.)))+.14*(d.b-.5),.03,pool);",
				],
				[
					"normal_fragment_maps",
					`vec2 from=at.xz-struck.xz;float away=length(from),beat=max(0.,struck.y)*exp(-away*away/1.6);
vec2 slope=flat_.xy*mix(.55,.02,pool)+rings(at.xz)*pool;
if(beat>.004){vec2 c=from*5.-from/(away+.1)*time*6.,g=vec2(.12,0.);float m=mottles(c);slope+=beat*3.2*vec2(mottles(c+g)-m,mottles(c+g.yx)-m)/.12*.35;}
vec3 level=normalize(vec3(-slope.x,1.,-slope.y));normal=normalize(mat3(viewMatrix)*level);`,
				],
				[
					"lights_fragment_maps",
					byVolume(`
vec4 seen_=project*vec4(at,1.);vec2 uv_=seen_.xy/seen_.w;float range=length(cameraPosition-at);
uv_+=level.xz*vec2(.55,1.)*(.05+.5/(1.+range*.4));
float blur=mix(.04+.7*material.roughness,.01,pool),turn=6.2832*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))));
vec3 sum_=vec3(0.);
for(int i=0;i<14;i++){float r=sqrt((float(i)+.5)/14.),a=turn+2.39996*float(i);
vec2 w=uv_+vec2(cos(a)*.028,sin(a)*.2)*r*blur;w=1.-abs(1.-abs(w));
vec4 f=texture2D(flames,w);sum_+=min(texture2D(mirrored,w).rgb*(1.-f.a)+f.rgb,vec3(18.));}
radiance+=sum_/14.;`),
				],
			],
		),
	);
	mesh.receiveShadow = true;
	return mesh;
}

/** Cloud over a city: a little brighter and browner towards the roofs. */
function heavens() {
	const sky = new T.Mesh(
		new T.SphereGeometry(150, 32, 16),
		new T.ShaderMaterial({
			side: T.BackSide,
			depthWrite: false,
			vertexShader:
				"varying vec3 ray;void main(){ray=position;gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);}",
			fragmentShader: `varying vec3 ray;${noise}
void main(){vec3 d=normalize(ray);vec2 p=d.xz/(abs(d.y)+.25);
float cloud=mottles(p*1.3+4.)*.7+mottles(p*3.7)*.3;
vec3 c=mix(vec3(.036,.03,.034),vec3(.011,.014,.026),smoothstep(.05,.75,d.y))*(.45+1.1*cloud);
gl_FragColor=vec4(c,1.);}`,
		}),
	);
	sky.frustumCulled = false;
	sky.renderOrder = -1;
	return sky;
}
/** Soft light that falls off from the middle. */
function glow() {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 256;
	const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
	const image = pen.createImageData(256, 256);
	for (let i = 0; i < 65536; i++) {
		const r = Math.hypot((i % 256) - 127.5, Math.floor(i / 256) - 127.5) / 128;
		const v = 255 * Math.max(0, 1 - r) ** 2 * (0.12 + 0.88 / (1 + 180 * r * r));
		image.data.set([v, v, v, 255], 4 * i);
	}
	pen.putImageData(image, 0, 0);
	return new T.CanvasTexture(canvas);
}
