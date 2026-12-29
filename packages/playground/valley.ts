import {
	gloss,
	physicalLaw,
	type splash,
	wetness,
} from "@snapfzz/physz/environment.js";
import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { Water } from "three/addons/objects/Water.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { cutBirch } from "./birch.ts";
import { campfire } from "./fire.ts";
import {
	conifers,
	firs,
	instances,
	lawn,
	type Spot,
	saplings,
	turf,
} from "./flora.ts";
import { coals, mirrored } from "./laws.ts";
import { model } from "./models.ts";
import { plungeGlsl, stoneSplash } from "./plunge.ts";
import { rainfall, roof } from "./rain.ts";
import * as scan from "./scans.ts";
import { rainSplashes } from "./splash.ts";
import {
	camp,
	disc,
	extend,
	groundMaterial,
	image,
	loadScans,
	noise as noiseCode,
	photograph,
	place,
	scanned,
	underwater,
} from "./surfaces.ts";
import { bare, basin, height, pit, plot, shoreM, site } from "./terrain.ts";
import { type campfireAir, rocks as dropped } from "./world.ts";

// three.js gives a lamp one shadow map. Let the first lamp use the second map inside
// its box and skip the second lamp, which only carries that map.
function closer() {
	const chunk = T.ShaderChunk.lights_fragment_begin;
	const lookup =
		/getShadow\( directionalShadowMap\[ i \][\s\S]*?vDirectionalShadowCoord\[ i \] \)/;
	const far = chunk.match(lookup)?.[0];
	const loop = "i < NUM_DIR_LIGHTS;",
		light = "directionalLightShadow = directionalLightShadows[ i ];";
	if (!far || !chunk.includes(loop) || !chunk.includes(light))
		throw Error("Unexpected three.js light chunk");
	const near = far
		.replaceAll("directionalLightShadow.", "directionalLightShadows[ 1 ].")
		.replaceAll("[ i ]", "[ 1 ]");
	return chunk
		.replace(loop, "i < 1;")
		.replace(
			light,
			`${light}vec3 box=abs(vDirectionalShadowCoord[ 1 ].xyz-.5);`,
		)
		.replace(far, `(max(box.x,max(box.y,box.z))<.49?${near}:${far})`);
}
export async function valley(
	renderer: T.WebGLRenderer,
	scene: T.Scene,
	part: (key: string) => T.BufferGeometry,
	tree: T.Group | null,
	drop: ReturnType<typeof splash>,
) {
	const { cabin } = site;
	// What belongs to the camp is left out of the picture beside a cabin.
	const camping = cabin ? new T.Scene() : scene;
	const [scans, day, rocks, tufts, blades] = await Promise.all([
		loadScans({
			grass: scan.grass,
			dirt: scan.dirt,
			pebbles: scan.pebbles,
			sand: scan.sand,
			timber: scan.timber,
			bark: scan.bark,
			denim: scan.denim,
			leather: scan.leather,
			conifers: scan.conifers,
		}),
		photograph(renderer, scan.alps),
		model("asset:rocks.glb"),
		model("asset:grass.glb"),
		image("asset:blades-alpha.webp", false, "from-image"),
	]);
	let seed = 125;
	const rand = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const noise = new ImprovedNoise();
	const { sun, sky } = day;
	scene.add(sky);
	scene.environment = day.environment;
	scene.environmentRotation.y = day.turn;
	const fog = new T.FogExp2(0x8fa6bb, physicalLaw("daylight", 0, 600)[0]);
	// Blue distance under a clear sky, the grey of the cloud deck in rain.
	const [blue, grey] = [fog.color.clone(), new T.Color(0.33, 0.355, 0.375)];
	scene.fog = fog;
	const strength = Math.max(...day.irradiance.toArray());
	const sunlight = new T.Color(
		...day.irradiance.clone().divideScalar(strength).toArray(),
	);
	const key = new T.DirectionalLight(sunlight, strength);
	key.position.copy(sun).multiplyScalar(60);
	key.castShadow = true;
	key.shadow.mapSize.set(4096, 4096);
	Object.assign(key.shadow.camera, {
		left: -17,
		right: 17,
		top: 17,
		bottom: -17,
		near: 1,
		far: 110,
	});
	disc(key);
	key.shadow.normalBias = 0.004;
	key.shadow.bias = -0.00035;
	// The same sun again for the camp alone, at 2 mm a texel instead of 8. It adds no
	// light: every material reads the first lamp through this map where it reaches.
	const close = key.clone();
	const wide = cabin ? 6.4 : 4.4;
	close.color.set(0);
	close.target.position.set(0, cabin ? 1.8 : 1, 0);
	close.position.copy(key.position).add(close.target.position);
	Object.assign(close.shadow.camera, {
		left: -wide,
		right: wide,
		top: wide,
		bottom: -wide,
	});
	disc(close);
	close.shadow.normalBias = 0.002;
	close.shadow.bias = -0.00004;
	T.ShaderChunk.lights_fragment_begin = closer();
	const overcast = new T.HemisphereLight(0xd9dee2, 0x6b675c, 0);
	// Little moves outside the camp, so the wide map is drawn every other frame.
	key.shadow.autoUpdate = false;
	// A cabin stands still too: its map follows the crew 20 times a second.
	close.shadow.autoUpdate = !cabin;
	let frames = 0;
	// The chunk above counts on this order.
	scene.add(key, close, close.target, overcast);

	// Committed PhysZ slopes on a 6 m periodic patch.
	const slopes = new Uint16Array(128 * 128 * 4);
	const tex = new T.DataTexture(
		slopes,
		128,
		128,
		T.RGBAFormat,
		T.HalfFloatType,
	);
	tex.generateMipmaps = true;
	tex.minFilter = T.LinearMipmapLinearFilter;
	tex.wrapS = tex.wrapT = T.RepeatWrapping;
	tex.magFilter = T.LinearFilter;
	tex.needsUpdate = true;
	// How wet each of the 8 by 20 runoff cells looks, its puddles and bed height.
	// Beside a cabin the cells are those that a hose can wet.
	const [columns, lines] = cabin ? [plot.columns, plot.rows] : [8, 20];
	const cellData = new Uint16Array(columns * lines * 4);
	const cellMap = new T.DataTexture(
		cellData,
		columns,
		lines,
		T.RGBAFormat,
		T.HalfFloatType,
	);
	cellMap.magFilter = cellMap.minFilter = T.LinearFilter;
	const shared = {
		level: { value: -0.25 },
		// 1 in full sun, 0 under a closed cloud deck.
		sunlit: { value: 1 },
		slopes: { value: tex },
		plot: { value: cellMap },
		tract: {
			value: cabin
				? new T.Vector4(
						plot.x,
						plot.z,
						plot.columns * plot.cellM,
						plot.rows * plot.cellM,
					)
				: camp,
		},
		soak: { value: new T.Vector2() },
		wet: { value: 0 },
		rings: { value: null as T.Texture | null },
		heat: { value: 0 },
		time: { value: 0 },
		wood: { value: null as T.Texture | null },
		mirror: { value: null as T.Texture | null },
		mirrored: { value: new T.Matrix4() },
		// x, z, reach and strength of the sky each prop hides from the ground.
		props: {
			value: [
				[-2.9, 0, 0.16, 0.55],
				[-1.3, 0, 0.16, 0.55],
				[3, 0, 0.2, 0.6],
				[-0.42, 0, 0.1, 0.5],
				[0.42, 0, 0.1, 0.5],
				[2, 0, 0.42, 0.4],
				[0, 0, 0.72, 0.5],
				...Array.from({ length: 9 }, () => [0, 0, 1, 0]),
			].map((v) => new T.Vector4(...v)),
		},
	};
	if (cabin)
		for (const [i, spot] of shared.props.value.entries())
			spot.set((i % 4) * 2 - 3, Math.floor(i / 4) * 1.4 - 3.2, 1.5, 0.5);

	const splashes = rainSplashes(drop);
	shared.rings.value = splashes.slopes;
	const lake = new Water(part("water").rotateX(Math.PI / 2), {
		textureWidth: 1024,
		textureHeight: 1024,
		waterNormals: tex,
		sunDirection: sun,
		sunColor: sunlight,
	});
	lake.rotation.x = -Math.PI / 2;
	if (cabin) {
		// The far shore in the mirror hardly changes from one picture to the next.
		const mirror = lake.onBeforeRender;
		lake.onBeforeRender = (...of) => {
			if (frames % 3 === 2 || frames < 3) mirror.apply(lake, of);
		};
	}
	const water = lake.material;
	water.transparent = water.premultipliedAlpha = true;
	water.uniforms.mirrorSampler.value.type = T.HalfFloatType;
	water.uniforms.sunColor.value.multiplyScalar(strength);
	water.uniforms.sunlit = shared.sunlit;
	water.uniforms.rings = { value: splashes.slopes };
	// Where hose water strikes the lake: x, z, and how much of it.
	const struck = { value: new T.Vector3() };
	water.uniforms.struck = struck;
	// Reflection only. The ground shader absorbs light under the surface.
	// Schlick reflectance for air and freshwater (n = 1.333). The 6 m patch is
	// sampled twice, the second time turned and enlarged, to hide its repeat.
	water.fragmentShader = `
${plungeGlsl}
uniform sampler2D mirrorSampler,normalSampler,rings;uniform vec3 eye,sunColor,sunDirection,struck;uniform float sunlit,time;
varying vec4 mirrorCoord,worldPosition;
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main(){
#include <logdepthbuf_fragment>
#ifndef PATCH
if(covered(worldPosition.xz))discard;
#endif
vec2 p=worldPosition.xz/6.+.5/128.;
mat2 r=mat2(.76,.65,-.65,.76);
vec2 far=(texture2D(normalSampler,r*p*.31).xy)*r;
vec3 pelt=texture2D(rings,worldPosition.xz/${splashes.repeat}).xyz;
// Ripples finer than the solved grid are drawn from the same field, scaled down.
mat2 q=mat2(.43,.9,-.9,.43);
vec2 fine=(texture2D(normalSampler,q*p*5.3).xy)*q+.6*(texture2D(normalSampler,r*p*13.7).xy)*r;
vec2 slope=texture2D(normalSampler,p).xy+.7*far+.55*fine+pelt.xy;
// Hose water beats the lake white where it falls and chops it up around that.
// host input: the shape of the beaten patch, drawn. Its strength is solved.
vec2 beat=worldPosition.xz-struck.xy;float near_=length(beat),chop=struck.z*exp(-near_*near_/5.);
if(chop>.004){vec2 c=beat*4.-beat/(near_+.1)*time*5.,g=vec2(.12,0.);float m=mottles(c);slope+=chop*3.4*vec2(mottles(c+g)-m,mottles(c+g.yx)-m)/.12*.35;}
vec3 stone=swell(worldPosition.xz);slope+=clamp(stone.yz,-1.6,1.6);
vec3 view=eye-worldPosition.xyz;float range=length(view);view/=range;
vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
float facing=max(dot(n,view),.0);
float f=${mirrored("max(facing,.06)")};
vec2 uv=mirrorCoord.xy/mirrorCoord.w;
// Reflected rays turn by twice the slope. Unresolved slopes stretch the image.
float turn=.06+.9/(1.+range*.35);
vec2 bend=n.xz*vec2(.9,1.5)*turn;
vec3 seen=vec3(0.);float sum=0.;
float smear=max(.05*smoothstep(4.,45.,range),1.5*turn*sqrt(max(0.,pelt.z-dot(pelt.xy,pelt.xy))));
for(int i=-3;i<=3;i++){
float k=float(i)/3.,w=1.-.75*k*k;
vec2 at=uv+bend+vec2(k*smear*.12,k*smear);
// The glint below stands for the sun, so its photographed disc is left out.
seen+=w*min(texture2D(mirrorSampler,1.-abs(1.-abs(at))).rgb,vec3(6.));sum+=w;}
seen/=sum;
vec3 h=normalize(view+sunDirection);
float a=.00035+.00002*range,c=dot(n,h);
float g=a/(3.14159*pow(c*c*(a-1.)+1.,2.));
vec3 glint=sunColor*sunlit*g*.25*${mirrored("max(dot(view,h),0.)")};
gl_FragColor=vec4(seen*f+min(glint,vec3(40.)),f);
// Raised water scatters light. Broken water is full of air and turns white.
float body=.4*smoothstep(.04,.35,stone.x);
gl_FragColor=mix(gl_FragColor,vec4(.05,.13,.13,1.),body*(1.-f));
float white=churn(worldPosition.xz,stone.x,mottles(worldPosition.xz*9.+stoneAge*.35)*.6+mottles(worldPosition.xz*27.-stoneAge*.5)*.4);
// host input: the shape of the beaten patch, drawn.
if(chop>.004)white=max(white,struck.z*smoothstep(.0,.3,1.25*exp(-near_*near_/.9)-mottles(beat*5.-beat/(near_+.1)*time*2.5)*.75));
if(white>0.)gl_FragColor=mix(gl_FragColor,vec4((sunColor*sunlit*.2*max(dot(n,sunDirection),0.)+vec3(.2,.27,.32))*(.55+.75*mottles(worldPosition.xz*14.+stoneAge)),1.),white*.93);
}`;
	shared.mirrored = water.uniforms.textureMatrix as typeof shared.mirrored;
	const plunge = stoneSplash(water);
	scene.add(lake, plunge.group);

	const { smoothstep } = T.MathUtils;
	// Dense rows near the camp, coarse rows by the far shore.
	const steps = 420;
	const terrain = new T.PlaneGeometry(2, 2, steps, steps).rotateX(-Math.PI / 2);
	const pos = terrain.attributes.position;
	const splat = new Float32Array(pos.count * 4);
	const spread = (t: number) => t * (11 + 170 * t ** 4);
	for (let i = 0; i < pos.count; i++) {
		const x = spread(pos.getX(i)),
			z = spread(pos.getZ(i)) - 1,
			d = basin(x, z);
		pos.setXYZ(i, x, height(x, z), z);
		const wander =
			noise.noise(x * 0.55, z * 0.55, 6) +
			0.5 * noise.noise(x * 1.9, z * 1.9, 2);
		const pebbles =
			// The far shore is a wide cobble beach.
			smoothstep(
				d + wander * 0.7,
				-1.7 - 2.6 * smoothstep(Math.hypot(x, z), 22, 40),
				-0.5,
			) *
			(1 - 0.75 * smoothstep(d, 3, 9));
		const camp = Math.max(
			cabin
				? 0
				: 1 - smoothstep(Math.hypot(x * 0.8, z - 0.6) + wander * 1.3, 2.7, 4.6),
			1 -
				smoothstep(
					bare(x, z) + wander * (cabin ? 0.9 : 0.4),
					0,
					cabin ? 1.6 : 0.7,
				),
			0.75 * smoothstep(wander, 0.45, 0.8),
		);
		const sand = 1 - smoothstep(pit(x, z) + wander * 0.09, 0.02, 0.24);
		splat[4 * i + 3] = sand;
		splat[4 * i + 2] = pebbles * (1 - sand);
		// Needles cover the ground where the wood stands.
		const litter =
			0.94 *
			smoothstep(noise.noise(x * 0.045, z * 0.045, 11), -0.65, -0.25) *
			smoothstep(Math.hypot(x, z), 19, 36) *
			smoothstep(-d, 3, 9);
		const soil = Math.max(camp, litter, smoothstep(d, 1, 6));
		splat[4 * i + 1] = soil * (1 - pebbles) * (1 - sand);
		splat[4 * i] = (1 - soil) * (1 - pebbles) * (1 - sand);
	}
	terrain.setAttribute("splat", new T.BufferAttribute(splat, 4));
	terrain.computeVertexNormals();
	const ground = new T.Mesh(terrain, groundMaterial(scans, shared));
	ground.receiveShadow = true;
	ground.frustumCulled = false;
	const mirror = water.uniforms.mirrorSampler.value as T.Texture;
	// The reflection pass draws the ground into the texture it would read.
	ground.onBeforeRender = () => {
		shared.mirror.value =
			renderer.getRenderTarget()?.texture === mirror ? null : mirror;
	};
	scene.add(ground);

	const dummy = new T.Object3D();
	const reserved = (x: number, z: number) =>
		pit(x, z) < 0.12 || bare(x, z) < 0.1;
	// Small plants and stones skip the mirror pass.
	const minor = (mesh: T.Object3D) => mesh.layers.set(1);
	const stoneSkins = new Map<T.Material, T.Material>();
	const stoneSkin = (material: T.Material, name: string, light = "") =>
		extend(material, name, shared, place, [
			[
				"common",
				`@\nvarying vec3 at;uniform vec2 soak;${noiseCode}${underwater}`,
			],
			[
				"roughnessmap_fragment",
				"@\nfloat damp=max(soak.x,smoothstep(.1,.0,at.y-level-.05*mottle(at.xz*7.)));diffuseColor.rgb*=mix(1.,.45,damp);roughnessFactor=at.y<level?1.:mix(roughnessFactor,.42+.35*mottle(at.xz*19.+at.y*23.),damp);",
			],
			[
				"opaque_fragment",
				`${light}outgoingLight=submerge(caustic(outgoingLight,at),at);\n@`,
			],
		]);
	const boulders = rocks.children.map((o) => {
		const { geometry, material } = o as T.Mesh<
			T.BufferGeometry,
			T.MeshStandardMaterial
		>;
		let skin = stoneSkins.get(material);
		if (!skin) {
			material.roughness = 0.88;
			skin = stoneSkin(material, "stone");
			stoneSkins.set(material, skin);
		}
		geometry.computeBoundingBox();
		const box = geometry.boundingBox!;
		const big = instances(scene, geometry, skin),
			small = instances(scene, geometry, skin);
		return {
			width: box.max.x - box.min.x,
			low: box.min.y,
			tall: box.max.y - box.min.y,
			big,
			small,
		};
	});
	// Falling stones are scans with the mean width of the solved spheres. The
	// roundest scans fit best.
	const above = new T.Group();
	above.position.y = shoreM;
	scene.add(above);
	const thrown = rocks.children
		.map((o) => {
			const { geometry, material } = o as T.Mesh;
			const size = geometry.boundingBox!.getSize(new T.Vector3());
			return { geometry, material, size };
		})
		.sort((a, b) => {
			const flat = ({ size: { x, y, z } }: typeof a) =>
				Math.max(x, y, z) / Math.min(x, y, z);
			return flat(a) - flat(b);
		})
		.slice(0, dropped.length)
		.map(({ geometry, material, size }, i) => {
			// Below them is the lake, not the meadow of the photographed sky.
			const skin = stoneSkin(
				(material as T.Material).clone(),
				"thrown",
				"outgoingLight*=mix(vec3(.42,.75,.95),vec3(1.),.5+.5*inverseTransformDirection(normal,viewMatrix).y);",
			);
			const mesh = new T.Mesh(geometry.clone().center(), skin);
			mesh.scale.setScalar(
				// host input: brings a scan of a rock to the solved radius.
				(2 * dropped[i].radiusM) / Math.cbrt(size.x * size.y * size.z),
			);
			mesh.castShadow = mesh.receiveShadow = true;
			mesh.visible = false;
			above.add(mesh);
			return mesh;
		});
	function stone(x: number, z: number, width: number, sink = 0.28, shade = 1) {
		const rock = boulders[Math.floor(rand() * boulders.length)];
		const scale = width / rock.width;
		// A stone on a slope rests on its lowest side, never on air.
		const r = width * 0.4;
		const bed = Math.min(
			height(x, z),
			height(x + r, z),
			height(x - r, z),
			height(x, z + r),
			height(x, z - r),
		);
		dummy.position.set(x, bed - scale * (rock.low + sink * rock.tall), z);
		dummy.rotation.set(rand() * 0.3, rand() * 6.28, rand() * 0.3);
		dummy.scale.setScalar(scale);
		rock[width > 0.3 ? "big" : "small"].add(
			dummy,
			shade * (0.8 + 0.4 * rand()),
		);
	}
	for (let i = 0; i < (cabin ? 0 : 15); i++) {
		const a = ((i + 0.6 * rand()) * 2 * Math.PI) / 15,
			r = 0.52 + 0.07 * rand();
		stone(
			r * Math.cos(a),
			r * Math.sin(a),
			0.16 + 0.12 * rand(),
			// Dug in to a different depth each.
			0.26 + 0.2 * rand(),
			0.6,
		);
	}
	for (let i = 0, placed = 0; placed < 64 && i < 4000; i++) {
		const x = rand() * 34 - 17,
			z = rand() * 12 - 9,
			d = basin(x, z);
		if (d < -1.1 || d > 2.4 || reserved(x, z)) continue;
		stone(x, z, 0.16 + 1.15 * rand() ** 4, 0.35);
		placed++;
	}
	for (let i = 0; i < 130; i++) {
		const x = rand() * 22 - 11,
			z = rand() * 14 - 5,
			d = basin(x, z);
		if (d > 1 || reserved(x, z) || Math.hypot(x, z) < 0.8) continue;
		stone(x, z, 0.035 + 0.13 * rand() ** 3, 0.3);
	}
	// Lumps with few faces, for stones across the lake and coals in the fire.
	const lumps = [1, 2, 3].map((k) => {
		const ball = new T.IcosahedronGeometry(1, 3);
		ball.deleteAttribute("uv");
		ball.deleteAttribute("normal");
		const g = mergeVertices(ball);
		const p = g.attributes.position;
		for (let i = 0; i < p.count; i++) {
			const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
			const s =
				1 +
				0.55 * noise.noise(a * 1.1 + 9 * k, b * 1.1, c * 1.1) +
				0.2 * noise.noise(a * 2.7, b * 2.7 + 5 * k, c * 2.7);
			p.setXYZ(i, a * s, b * s * 0.62, c * s * 0.8);
		}
		g.computeVertexNormals();
		return g;
	});
	{
		const skin = scanned(scans.dirt, 1.1, { color: 0xb9bcbd, roughness: 0.9 });
		const shapes = lumps.map((g) => instances(scene, g, skin));
		for (let i = 0, placed = 0; placed < 700 && i < 30000; i++) {
			const x = rand() * 110 - 55,
				z = rand() * 80 - 76,
				d = basin(x, z);
			if (d > 0.9 || d < -4.5 || Math.hypot(x, z) < 18) continue;
			dummy.position.set(x, height(x, z), z);
			dummy.rotation.set(0.3 * rand(), 6.28 * rand(), 0.3 * rand());
			dummy.scale.setScalar(0.1 + 0.75 * rand() ** 4);
			shapes[placed % 3].add(dummy, 0.65 + 0.6 * rand());
			placed++;
		}
		for (const shape of shapes) shape.build();
	}
	// Crumbs of soil, gravel and dropped twigs over the trodden camp.
	{
		const soil = scanned(scans.dirt, 0.35, { color: 0xd8cdbd, roughness: 1 });
		const crumbs = lumps.map((g) => instances(scene, g, soil));
		const twigs = instances(
			scene,
			new T.CylinderGeometry(0.5, 0.8, 1, 6, 4),
			scanned(scans.bark, 0.2, { color: 0xb8a288 }),
		);
		for (let i = 0; i < 1500; i++) {
			const post = [-2.9, -1.3, 3][i % 3];
			const foot = i < 210;
			const a = 6.28 * rand(),
				r = foot ? 0.07 + 0.16 * rand() : 0.7 + 5.5 * rand() ** 0.8;
			const x = (foot ? post : 0) + r * Math.cos(a) * (foot ? 1 : 1.2),
				z = (foot ? 0 : 0.3) + r * Math.sin(a);
			if (reserved(x, z) || basin(x, z) > -0.3) continue;
			dummy.position.set(x, height(x, z) + 0.001, z);
			if (i % 9 === 8) {
				const s = 0.0012 + 0.0025 * rand();
				dummy.rotation.set(Math.PI / 2, 0, 6.28 * rand());
				dummy.scale.set(s, 0.03 + 0.12 * rand() ** 2, s);
				dummy.position.y += 0.003;
				twigs.add(dummy, 0.6 + 0.6 * rand());
				continue;
			}
			dummy.rotation.set(rand(), 6.28 * rand(), rand());
			dummy.scale.setScalar(0.003 + 0.014 * rand() ** 3);
			crumbs[i % 3].add(dummy, 0.6 + 0.6 * rand());
		}
		for (const crumb of [...crumbs, twigs]) minor(crumb.build());
	}
	for (const { big, small } of boulders) {
		big.build().layers.enable(roof);
		const pebbles = small.build();
		minor(pebbles);
		pebbles.layers.enable(roof);
	}

	if (tree) {
		const trunk = tree.children[0];
		if (!(trunk instanceof T.Mesh)) throw Error("Missing birch mesh");
		tree.updateMatrixWorld();
		const geometry = trunk.geometry;
		const bounds = new T.Box3().setFromObject(tree, true);
		const center = bounds.getCenter(new T.Vector3());
		const scale = 1 / (bounds.max.y - bounds.min.y);
		const transform = new T.Matrix4()
			.makeScale(scale, scale, scale)
			.multiply(
				new T.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z),
			);
		transform.multiply(trunk.matrixWorld);
		const { leaves, plant } = cutBirch(trunk, transform);
		scene.add(leaves);
		trunk.material.side = T.DoubleSide;
		trunk.material.color.setRGB(2.6, 3.25, 2.1);
		trunk.material.normalScale?.setScalar(0.55);
		const birches = new T.InstancedMesh(geometry, trunk.material, 6);
		birches.castShadow = birches.receiveShadow = true;
		scene.add(birches);
		for (let i = 0; i < 6; i++) {
			const x = i < 2 ? 4.65 : 6 + ((i * 13) % 9) * 0.6;
			dummy.position.set(
				i % 2 ? (i === 1 ? x : 11) : -x,
				-0.06,
				i < 2 ? -2.5 : ((i * 7) % 11) - 3,
			);
			dummy.rotation.set(0, i * 2.4, 0);
			dummy.scale.setScalar(5.8 + (i % 5) * 0.48);
			dummy.updateMatrix();
			plant(dummy.matrix);
			birches.setMatrixAt(i, dummy.matrix.clone().multiply(transform));
		}
	}

	// Wood
	{
		const spots: Spot[] = [];
		const crowd = (x: number, z: number) =>
			spots.some(([u, v]) => Math.hypot(u - x, v - z) < 1.7);
		const plant = (x: number, z: number, cells: number[][], scale: number) =>
			spots.push([x, z, cells[Math.floor(rand() * cells.length)], scale]);
		for (const [x, z, scale] of [
			[-10.5, -3.2, 0.72],
			[-13, 0.5, 0.95],
			[-9.2, 5, 0.6],
			[12.6, -3.4, 0.8],
			[14.5, 1, 1],
			[12.4, 6, 0.66],
			[-15.5, -5.5, 1],
			[17, -6, 0.95],
		])
			plant(x, z, saplings, scale);
		for (let i = 0; spots.length < 3400 && i < 90000; i++) {
			const x = rand() * 230 - 115,
				z = rand() * 220 - 125,
				d = basin(x, z),
				r = Math.hypot(x, z);
			if (d > -2 || r < 19 || crowd(x, z)) continue;
			// Clearings keep the wood from reading as a wall.
			const open = noise.noise(x * 0.045, z * 0.045, 11);
			if (open < -0.62 + 0.25 * rand() || (r < 34 && rand() < 0.7)) continue;
			// Trees of one age stand together. Young ones close the edge of the wood.
			const age = 0.5 + 0.7 * noise.noise(x * 0.035, z * 0.035, 23);
			if (rand() < (d > -7 ? 0.68 : 0.3))
				plant(x, z, saplings, 0.4 + 1.1 * rand() ** 1.4);
			// host input: `age` is that of a tree, not a beat.
			else plant(x, z, firs, 0.42 + 0.5 * age + 0.42 * rand() ** 2);
		}
		// Low growth along the banks and the wood's edge.
		for (let i = 0, placed = 0; placed < 5200 && i < 90000; i++) {
			const x = rand() * 170 - 85,
				z = rand() * 150 - 105,
				d = basin(x, z);
			if (d > -1.2 || Math.hypot(x, z) < 17) continue;
			if (noise.noise(x * 0.11, z * 0.11, 17) < -0.25 + 0.4 * rand()) continue;
			plant(x, z, saplings, 0.07 + 0.36 * rand() ** 2);
			placed++;
		}
		const { mesh } = conifers(scans.conifers, shared, spots, height, rand);
		// The wood across the lake never shades the camp: leave it out of that map.
		const { count } = mesh;
		mesh.onBeforeShadow = (_, __, ___, lamp) => {
			mesh.count = lamp === close.shadow.camera ? 0 : count;
		};
		mesh.onAfterShadow = () => {
			mesh.count = count;
		};
		scene.add(mesh);
		sky.userData.wood = mesh;
		shared.wood.value = woodShade(spots, sun);
	}

	// Meadow
	const sway = { lean: { value: new T.Vector2() }, time: shared.time };
	{
		const { skin, clumps } = turf(tufts, blades, sway);
		// Distant clumps use the three lightest scans and cast no shadow.
		const groups = [clumps, clumps.slice(0, 3)].map((list) =>
			list.map((g) => instances(scene, g, skin)),
		);
		const roam = (x: number, z: number) =>
			noise.noise(x * 0.55, z * 0.55, 6) +
			0.5 * noise.noise(x * 1.9, z * 1.9, 2);
		// Trodden bare around the fire, grown over a few metres out.
		const grown = (x: number, z: number) =>
			cabin
				? smoothstep(bare(x, z) + roam(x, z) * 0.9, 0.1, 1.6)
				: smoothstep(Math.hypot(x * 0.8, z - 0.6) + roam(x, z) * 1.3, 3.1, 4.6);
		lawn(
			scene,
			rand,
			30000,
			() => {
				const a = 6.283 * rand(),
					r = 3 + 11 * rand() ** 0.8;
				const x = r * Math.cos(a) * 1.15,
					z = r * Math.sin(a) + 1;
				const keep =
					basin(x, z) < -0.5 &&
					!reserved(x, z) &&
					rand() < grown(x, z) * (0.2 + smoothstep(-roam(x, z), -0.6, 0.3));
				return keep ? [x, z] : undefined;
			},
			(x, z) => height(x, z) - 0.004,
			([x, z]) => 1 - (Math.hypot(x / 1.15, z - 1) / 14) ** 3,
		);
		for (let i = 0, placed = 0; placed < 15000 && i < 120000; i++) {
			const near = i % 3;
			const a = rand() * 6.28,
				r = near ? 3 + 8 * rand() : 11 + 12 * rand() ** 1.4;
			const x = r * Math.cos(a) * 1.15,
				z = r * Math.sin(a) + 1,
				d = basin(x, z);
			if (d > -0.35 || reserved(x, z)) continue;
			const wander = roam(x, z);
			if (rand() > grown(x, z) * (0.35 + 0.9 * smoothstep(-wander, -0.6, 0.3)))
				continue;
			dummy.position.set(x, height(x, z) - 0.006, z);
			dummy.rotation.set(0, rand() * 6.28, 0);
			// Short undergrowth between a few tall seed heads.
			const s = rand() < 0.6 ? 0.45 + 0.45 * rand() : 1 + 1.2 * rand() ** 2;
			dummy.scale.set(s + 0.35, s * (0.8 + 0.45 * rand()), s + 0.35);
			const group = groups[r < 9 ? 0 : 1];
			group[Math.floor(rand() * group.length)].add(dummy, 0.7 + 0.45 * rand());
			placed++;
		}
		for (const [i, group] of groups.entries())
			for (const clump of group) {
				const mesh = clump.build();
				mesh.castShadow = i === 0;
				minor(mesh);
			}
	}

	function object(
		g: T.BufferGeometry,
		material: T.Material,
		x: number,
		y: number,
		z: number,
	) {
		const m = new T.Mesh(g, material);
		m.position.set(x, y, z);
		m.castShadow = m.receiveShadow = true;
		camping.add(m);
		return m;
	}
	// Rain runs down the grain and leaves dry streaks under the edges.
	const soaked =
		"float runs=wet*smoothstep(.2,.55,mottles(vec2((at.x+at.z)*13.,at.y*1.7))+.3*step(.5,normalize(facing).y));diffuseColor.rgb*=1.-.56*runs;roughnessFactor=mix(roughnessFactor,.2,.75*runs);";
	const timber = scanned(scans.timber, 0.9, { color: 0xe9e2d6 }, soaked, {
		wet: shared.wet,
	});
	// Beams are cut along y so the grain follows their length.
	const beam = (
		x: number,
		y: number,
		z: number,
		length: number,
		w: number,
		flat = false,
		d = w,
		skin: T.Material = timber,
	) => {
		const piece = object(part("timber").scale(w, length, d), skin, x, y, z);
		if (flat) piece.rotation.z = Math.PI / 2;
		return piece;
	};
	// Splashed soil and rising damp stain the feet.
	const footed = scanned(
		scans.timber,
		0.9,
		{ color: 0xe9e2d6 },
		`float wetfoot=smoothstep(.34,.02,at.y+.2*(mottles(vec2(at.x+at.z,at.y*.4)*24.)-.5));
diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.42,.36,.3)+vec3(.02,.014,.008),wetfoot);${soaked}`,
		{ wet: shared.wet },
	);
	const brace = beam(2.74, 2.07, 0, 0.72, 0.085);
	const posts = [
		beam(-2.9, 0.86, 0, 1.96, 0.095, false, 0.095, footed),
		beam(-1.3, 0.86, 0, 1.96, 0.095, false, 0.095, footed),
		beam(-2.1, 1.855, 0, 1.95, 0.11, true, 0.09),
		beam(3, 1.13, 0, 2.52, 0.14, false, 0.14, footed),
		beam(2.42, 2.375, 0, 1.55, 0.14, true, 0.13),
		brace,
	];
	brace.rotation.z = Math.PI / 4;

	const trackBody = part("track").scale(1.25, 2, 1);
	const sandSkin = groundMaterial(scans, shared, true);
	const sand = object(trackBody, sandSkin, 0, 0, 2);
	const strip = sandSurface(trackBody);
	sand.position.y = strip.origin.y - strip.height;
	const top = new T.Mesh(strip.geometry, sandSkin);
	trackBody.setAttribute(
		"color",
		new T.BufferAttribute(
			new Float32Array(trackBody.attributes.position.count * 3).fill(1),
			3,
		),
	);
	top.position.y = strip.height;
	top.receiveShadow = true;
	sand.add(top);
	// Sleepers hold the pit. Nails mark every half metre along the front one.
	for (const z of [1.3, 2.7])
		for (const x of [-2.52, 2.52]) beam(x, 0.018, z, 5.06, 0.13, true, 0.11);
	for (const x of [-5.08, 5.08])
		beam(x, 0.018, 2, 1.3, 0.13).rotation.x = Math.PI / 2;
	const iron = new T.MeshStandardMaterial({
		color: 0x55504a,
		metalness: 1,
		roughness: 0.5,
	});
	const nails = instances(
		camping,
		new T.CylinderGeometry(0.007, 0.007, 0.006, 12),
		iron,
	);
	for (let i = 0; i < 16; i++) {
		dummy.position.set(-3.75 + 0.5 * i, 0.085, 2.68);
		dummy.rotation.set(0, 0, 0);
		dummy.scale.setScalar(1);
		nails.add(dummy);
	}
	nails.build();

	const charred = scanned(
		scans.bark,
		0.55,
		{ color: 0xc9b8a4 },
		`vec2 skin=abs(facing.y)>.8?local.xz:vec2(atan(local.x,local.z)*.035,local.y);
float core=1.-smoothstep(.04,.26,length(at.xz)),seam=1.-abs(2.*mottles(skin*vec2(52.,34.))-1.),split=1.-abs(2.*mottle(skin*vec2(120.,70.)+9.)-1.);
// Charred wood splits into blocks and glows in the cracks.
// The faces turned to the other logs and to the bed keep their heat.
vec3 inward=normalize(vec3(0.,.02,0.)-at);
float facing_=dot(normalize(vNormal*mat3(viewMatrix)),inward),kept=smoothstep(-.05,.85,facing_);
float coal=(smoothstep(.9,.995,seam)+.5*smoothstep(.93,.99,split))*(.12+kept)*mottles(skin*24.+5.)+kept*kept*smoothstep(.3,.75,mottles(skin*18.+3.));
float burnt=smoothstep(.5,.3,length(at.xz)+.12*(mottles(at.xz*14.)-.5));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.013,.012,.012)*(.6+.8*mottles(skin*vec2(40.,16.)))+vec3(.15,.145,.14)*smoothstep(.62,.85,mottles(skin*60.+7.))*smoothstep(.3,.7,mottles(skin*13.)),burnt);
totalEmissiveRadiance+=vec3(1.,.13,.012)*core*coal*heat*2.2*${coals.logs("at.x*30.")};`,
		{ heat: shared.heat, time: shared.time },
	);
	// One piece of firewood along y: bent, knotted, and eaten to a point at its upper end.
	const billet = (k: number, length: number, girth: number) => {
		const round = new T.CylinderGeometry(1, 1, 1, 36, 30);
		round.deleteAttribute("uv");
		round.deleteAttribute("normal");
		const g = mergeVertices(round);
		const p = g.attributes.position;
		const knot = [Math.cos(2.4 * k), Math.sin(2.4 * k), 0.2 + 0.4 * share(k)];
		for (let i = 0; i < p.count; i++) {
			const [a, b, t] = [p.getX(i), p.getZ(i), p.getY(i) + 0.5];
			const rough = (f: number, along: number, seed: number) =>
				noise.noise(a * f + 3.7 * k, b * f + seed, t * along);
			const burnt = T.MathUtils.smoothstep(t, 0.5, 1);
			const bump = Math.hypot(
				a - knot[0],
				b - knot[1],
				((t - knot[2]) * length) / (1.6 * girth),
			);
			const r =
				girth *
				(1.08 - 0.16 * t) *
				(1 +
					0.22 * rough(1.1, 3, 0) +
					0.1 * rough(2.6, 13, 5) +
					// host input: the shape of a knot, drawn.
					0.3 * Math.exp(-3 * bump * bump)) *
				(1 -
					burnt * T.MathUtils.clamp(0.55 + 0.9 * rough(1.5, 5, 9), 0.1, 0.9));
			const bow = 0.09 * length * Math.sin(Math.PI * t) * (share(k + 3) - 0.3);
			p.setXYZ(
				i,
				a * r + bow,
				(t - 0.5) * length + 0.9 * girth * burnt * rough(2.2, 0, 2),
				b * r + 0.6 * bow * rough(0, 2, 4),
			);
		}
		g.computeVertexNormals();
		return g;
	};
	const share = (k: number) => (k * 0.618) % 1;
	const lay = (g: T.BufferGeometry, a: number, tilt: number, out: number) => {
		const up = Math.cos(tilt);
		const log = object(
			g,
			charred,
			out * Math.cos(a),
			0.06 + 0.35 * up,
			out * Math.sin(a),
		);
		log.layers.enable(roof);
		log.quaternion.setFromUnitVectors(
			new T.Vector3(0, 1, 0),
			new T.Vector3(
				-Math.cos(a) * Math.sin(tilt),
				up,
				-Math.sin(a) * Math.sin(tilt),
			),
		);
		return log;
	};
	// Leaning logs that meet under the kettle.
	for (let i = 0; i < 7; i++) {
		const a = i * 0.9 + 0.25 * rand(),
			tilt = 0.97 + 0.3 * rand();
		const girth = 0.036 + 0.02 * share(i);
		lay(billet(i, 0.64 + 0.14 * share(3 * i), girth), a, tilt, 0.21);
	}
	// Thin sticks between them, then stubs that burnt through and fell in the bed.
	for (let i = 10; i < 19; i++)
		lay(
			billet(i, 0.36 + 0.26 * share(i), 0.007 + 0.009 * share(5 * i)),
			2.4 * i,
			0.75 + 0.5 * share(7 * i),
			0.13 + 0.09 * share(2 * i),
		);
	for (let i = 20; i < 26; i++)
		lay(
			billet(i, 0.1 + 0.12 * share(i), 0.018 + 0.016 * share(3 * i)),
			2.4 * i,
			1.45 + 0.2 * share(5 * i),
			0.1 + 0.2 * share(7 * i),
		);
	// A bed of charcoal: ash on top, glow where neighbours keep the heat in.
	{
		const skin = scanned(
			scans.bark,
			0.2,
			{ color: 0xffffff, roughness: 0.95 },
			`float top=normalize(vNormal*mat3(viewMatrix)).y,grain=mottles(at.xz*90.+at.y*70.);
diffuseColor.rgb=mix(vec3(.01),vec3(.13,.125,.12),smoothstep(.55,.95,top*.6+grain*.5));
float ember=(1.-smoothstep(.03,.3,length(at.xz)))*smoothstep(.55,-.35,top)*smoothstep(.35,.7,grain);
totalEmissiveRadiance+=vec3(1.,.19,.025)*ember*heat*5.*${coals.embers("at.x*50.+at.z*70.")};`,
			{ heat: shared.heat, time: shared.time },
		);
		const shapes = lumps.map((g) => instances(camping, g, skin));
		for (let i = 0; i < 1300; i++) {
			// The last ones were raked out between the stones.
			const spilt = i >= 900;
			const a = 6.28 * rand(),
				r = spilt ? 0.36 + 0.6 * rand() ** 2 : 0.36 * rand() ** 0.7;
			const [x, z] = [r * Math.cos(a), r * Math.sin(a)];
			dummy.position.set(
				x,
				spilt ? height(x, z) + 0.002 : 0.012 + 0.03 * (1 - r / 0.36) * rand(),
				z,
			);
			dummy.rotation.set(6.28 * rand(), 6.28 * rand(), 6.28 * rand());
			dummy.scale.setScalar((0.006 + 0.019 * rand() ** 2) * (spilt ? 0.6 : 1));
			shapes[i % 3].add(dummy);
		}
		for (const shape of shapes) minor(shape.build());
	}
	const fire = campfire(sun, sunlight.clone().multiplyScalar(strength));
	const shower = rainfall(shared.time, shared.level, rand);
	fire.group.add(shower.group);
	fire.group.traverse(minor);
	camping.add(fire.group);

	// Forged tripod bar and hook.
	const rod = (points: number[][], radius = 0.009) =>
		object(
			new T.TubeGeometry(
				new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p))),
				40,
				radius,
				12,
			),
			iron,
			0,
			0,
			0,
		);
	const rods = [-0.42, 0.42].map((x) =>
		rod([
			[x, -0.05, 0],
			[x, 0.7, 0],
			[x, 1.3, 0],
			[x * 0.97, 1.345, 0.022],
			[x * 1.05, 1.36, 0.01],
		]),
	);
	const bar = rod([
		[-0.5, 1.325, 0],
		[0, 1.318, 0],
		[0.5, 1.325, 0],
	]);
	const hook = rod(
		[
			[0.012, 1.3, 0],
			[0, 1.336, 0],
			[-0.012, 1.31, 0],
			[0, 1.24, 0],
			[0, 1.14, 0],
			[0.014, 1.105, 0],
			[0, 1.092, 0],
			[-0.014, 1.108, 0],
		],
		0.005,
	);
	const enamel = scanned(
		scans.leather,
		0.35,
		{ color: 0xffffff, metalness: 0.9, roughness: 1 },
		`// Flames lick up the side and leave soot in uneven tongues.
float grime=smoothstep(.17,.0,local.y-.05+.2*(mottles(vec2(atan(local.x,local.z)*2.6,local.y*5.))-.5)+.04*(mottles(local.xz*31.)-.5));
float worn=mottles(vec2(atan(local.x,local.z)*6.,local.y*30.));
diffuseColor.rgb=mix(vec3(.1,.1,.102)*(.6+.7*worn),vec3(.012),max(grime,.55*smoothstep(.45,.75,worn)));
metalnessFactor=mix(.95,0.,grime);roughnessFactor=mix(.34+.34*worn,.92,grime);
// Boiled over water dries to pale runs. Ash settles on what faces up.
float runs=smoothstep(.6,.8,mottles(vec2(atan(local.x,local.z)*13.,local.y*2.3)))*smoothstep(-.11,.06,local.y);
float ash=smoothstep(.5,1.,normalize(facing).y)*smoothstep(.3,.7,mottles(local.xz*27.));
float dust=.3*runs+.5*ash;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.2,.175,.145),dust);metalnessFactor*=1.-dust;roughnessFactor=mix(roughnessFactor,.95,dust);
normal=normalize(mix(normal,normalize(normalMatrix*normalize(facing)),.8));`,
	);
	Object.assign(enamel, { defines: { STANDARD: "", SHINY: "" } });
	// Belly, rim, lid and knob: the profile in alpine.pipe, drawn as curves.
	const profile = [
		[
			0, -0.12, 0.1, -0.12, 0.146, -0.118, 0.184, -0.104, 0.211, -0.07, 0.218,
			-0.02, 0.208, 0.042, 0.182, 0.08, 0.157, 0.095,
		],
		[0.157, 0.096, 0.158, 0.11, 0.1635, 0.1125, 0.164, 0.122, 0.16, 0.1235],
		[0.135, 0.125, 0.105, 0.136, 0.06, 0.146, 0.024, 0.149],
		[
			0.022, 0.152, 0.022, 0.162, 0.038, 0.169, 0.036, 0.185, 0.02, 0.189, 0,
			0.19,
		],
	];
	const body = new T.LatheGeometry(
		profile.flatMap((row) =>
			new T.SplineCurve(
				Array.from(
					{ length: row.length / 2 },
					(_, i) => new T.Vector2(row[2 * i], row[2 * i + 1]),
				),
			).getPoints(28),
		),
		96,
	);
	// A gooseneck that narrows to the mouth, where the steam starts.
	const neck = new T.CatmullRomCurve3(
		[
			[0.165, -0.05],
			[0.226, -0.036],
			[0.262, 0.03],
			[0.306, 0.104],
		].map(([x, y]) => new T.Vector3(x, y, 0)),
	);
	const spout = new T.TubeGeometry(neck, 36, 1, 20);
	{
		const p = spout.attributes.position,
			ring = new T.Vector3(),
			at = new T.Vector3();
		for (let i = 0; i < p.count; i++) {
			const u = Math.floor(i / 21) / 36;
			neck.getPointAt(u, ring);
			const wide =
				0.04 * (1 - u) ** 1.6 + 0.0145 + 0.003 * smoothstep(u, 0.93, 1);
			at.fromBufferAttribute(p, i).sub(ring).multiplyScalar(wide).add(ring);
			p.setXYZ(i, at.x, at.y, at.z);
		}
		spout.computeVertexNormals();
	}
	const kettle = [object(spout, enamel, 0, 0.84, 0)];
	const mouth = object(
		new T.CircleGeometry(0.0155, 24),
		new T.MeshStandardMaterial({ color: 0x050505, roughness: 1 }),
		0.3052,
		0.9428,
		0,
	);
	mouth.quaternion.setFromUnitVectors(
		new T.Vector3(0, 0, 1),
		neck.getTangentAt(1),
	);
	kettle.push(
		mouth,
		...[body, part("handle")].map((shape) => object(shape, enamel, 0, 0.84, 0)),
	);

	const marks = new T.BufferGeometry();
	const positions = new T.BufferAttribute(new Float32Array(64 * 3), 3);
	marks.setAttribute("position", positions);
	const receipts = new T.Points(
		marks,
		new T.PointsMaterial({
			size: 2,
			sizeAttenuation: false,
			color: 0xcbeeff,
			transparent: true,
			opacity: 0.8,
			depthWrite: false,
		}),
	);
	for (const o of [ground, sand, top, ...posts, ...rods, bar, hook, ...kettle])
		o.layers.enable(roof);
	receipts.frustumCulled = false;
	receipts.renderOrder = 2;
	scene.add(receipts);
	minor(splashes.above);
	for (const layer of splashes.above.children) minor(layer);
	scene.add(splashes.above);

	return {
		rocks,
		lumps,
		sun,
		sunlight: sunlight.clone().multiplyScalar(strength),
		waterSlopes(field: Float64Array) {
			for (let i = 0; i < field.length / 3; i++)
				for (let j = 0; j < 2; j++)
					slopes[4 * i + j] = T.DataUtils.toHalfFloat(field[3 * i + j + 1]);
			tex.needsUpdate = true;
		},
		/** How wet each cell beside the cabin looks, from the house towards the yard. */
		wetYard(looks: { wet: number; pooled: number }[]) {
			for (const [i, { wet, pooled }] of looks.entries()) {
				const row = lines - 1 - Math.floor(i / columns);
				const at = 4 * (row * columns + (i % columns));
				cellData[at] = T.DataUtils.toHalfFloat(wet);
				cellData[at + 1] = T.DataUtils.toHalfFloat(pooled);
			}
			cellMap.needsUpdate = true;
		},
		wetGround(cells: number[], timber: number) {
			const { filmM, saturation, rows } = wetness(0.5, 0.002, 0.4, cells);
			const [mean, skin, ...looks] = gloss([
				{ filmM, held: saturation },
				{ held: timber },
				...Array.from({ length: 160 }, (_, i) => ({
					filmM: rows[3 * i],
					held: rows[3 * i + 1],
				})),
			]);
			for (const [i, { wet, pooled }] of looks.entries())
				for (const [k, v] of [wet, pooled, cells[3 * i]].entries())
					cellData[4 * i + k] = T.DataUtils.toHalfFloat(v);
			cellMap.needsUpdate = true;
			shared.soak.value.set(mean.wet, mean.pooled);
			shared.wet.value = skin.wet;
			return filmM;
		},
		lake,
		shower,
		wet: shared.wet,
		scans,
		iron,
		fire,
		/** Leave only the campfire, with or without the bar and its kettle. */
		camp(hung: boolean, boiler: boolean) {
			for (const o of posts) o.visible = false;
			for (const o of [...rods, bar, hook]) o.visible = hung;
			for (const o of kettle) o.visible = boiler;
			fire.uniforms.vessel.value.set(
				...((boiler
					? [0.82, 0.215, 0.115]
					: hung
						? [0.835, 0.125, 0.09]
						: [0, 0, 0]) as [number, number, number]),
			);
			for (const [i, spot] of shared.props.value.entries())
				if (i !== 6) spot.w = hung && (i === 3 || i === 4) ? 0.5 : 0;
		},
		receipts,
		splashes,
		struck: struck.value,
		thrown,
		plunge,
		rainReceipts(rows?: number[]) {
			const count = rows?.[1] ?? 0;
			if (rows) {
				for (let i = 0; i < count; i++) {
					const offset = 6 + i * 8;
					positions.setXYZ(i, rows[offset], rows[offset + 1], rows[offset + 2]);
				}
				positions.needsUpdate = true;
			}
			marks.setDrawRange(0, count);
		},
		strip,
		// Photographic layers that have no diagnostic meaning.
		scenery: [
			sky,
			sky.userData.wood as T.Object3D,
			fire.group,
			splashes.above,
			plunge.group,
		],
		animate(
			t: number,
			watts: number,
			camp:
				| ReturnType<typeof campfireAir>
				| Pick<ReturnType<typeof campfireAir>, "windMps">,
			rain: number,
		) {
			const [x, , z] = camp.windMps;
			const wind = sway.lean.value.set(x, z);
			// The photographed mountains begin about 600 m away.
			const [extinction, veil, deck, sun, sky_, clouds, opens] = physicalLaw(
				"daylight",
				rain,
				600,
			);
			sky.material.uniforms.veil.value = veil;
			// A closed cloud deck hides the sun disc, so wet ground has no glare.
			key.intensity = strength * sun;
			key.shadow.needsUpdate = frames % (cabin ? 12 : 2) === 0;
			if (cabin) close.shadow.needsUpdate = frames % 3 === 1 || frames < 3;
			frames++;
			scene.environmentIntensity = sky_;
			overcast.intensity = clouds;
			// A camera opens up under cloud.
			renderer.toneMappingExposure = 1.3 * opens;
			fog.density = extinction;
			fog.color.lerpColors(blue, grey, deck);
			shared.sunlit.value = sun;
			// Wet ground reads the mirror even when the lake is out of view.
			lake.frustumCulled = rain === 0;
			shower.set(rain, camp.windMps);
			shared.level.value = lake.position.y;
			shared.time.value = t;
			shared.heat.value = cabin ? -1 : coals.heat(watts);
			if ("fire" in camp)
				fire.animate(t, camp.fire, camp.steam, camp.hiss, camp.airC, wind);
		},
	};
}

// Crowns laid along the sun's direction on a 240 m square of flat ground.
function woodShade(spots: Spot[], sun: T.Vector3) {
	const canvas = document.createElement("canvas");
	canvas.width = canvas.height = 1024;
	// Drawn by the CPU. A canvas blur filter here ran once per tree over the
	// whole canvas and stalled the GPU. Texture filtering softens the edges.
	const pen = canvas.getContext("2d", { willReadFrequently: true })!;
	const px = 1024 / 240;
	pen.fillRect(0, 0, 1024, 1024);
	pen.fillStyle = "rgba(255,255,255,.62)";
	const turn = Math.atan2(-sun.z, -sun.x),
		reach = Math.hypot(sun.x, sun.z) / sun.y;
	for (const [x, z, [, , w, h, metres], scale] of spots) {
		const tall = metres * scale,
			wide = (tall * w) / h;
		pen.setTransform(1, 0, 0, 1, (x + 120) * px, (z + 120) * px);
		pen.beginPath();
		pen.arc(0, 0, wide * 0.42 * px, 0, 7);
		pen.fill();
		pen.rotate(turn);
		pen.beginPath();
		pen.moveTo(tall * 0.18 * reach * px, -wide * 0.36 * px);
		pen.lineTo(tall * reach * px, 0);
		pen.lineTo(tall * 0.18 * reach * px, wide * 0.36 * px);
		pen.fill();
	}
	const map = new T.CanvasTexture(canvas);
	map.flipY = false;
	return map;
}

export function sandSurface(base: T.BufferGeometry) {
	base.computeBoundingBox();
	const bounds = base.boundingBox!;
	const { x, z } = bounds.getSize(new T.Vector3());
	const height = bounds.max.y;
	const index = base.getIndex()!;
	const sides = [];
	for (let i = 0; i < index.count; i += 3) {
		const face = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
		if (face.some((v) => base.attributes.position.getY(v) < height))
			sides.push(...face);
	}
	base.setIndex(sides);
	const geometry = new T.PlaneGeometry(x, z, 400, 52).rotateX(-Math.PI / 2);
	const vertices = geometry.attributes.position;
	const tint = new T.BufferAttribute(
		new Float32Array(vertices.count * 3).fill(1),
		3,
	);
	geometry.setAttribute("color", tint);
	const origin = new T.Vector3(-3.6, height + 0.03, 2);
	function stamp(imprint?: (x: number, z: number) => number) {
		for (let i = 0; i < vertices.count; i++) {
			const y = imprint?.(vertices.getX(i) - origin.x, vertices.getZ(i)) ?? 0;
			vertices.setY(i, y);
			const shade = 1 + Math.min(0, y) * 14;
			tint.setXYZ(i, shade, shade, shade);
		}
		tint.needsUpdate = vertices.needsUpdate = true;
		geometry.computeVertexNormals();
		geometry.computeBoundingSphere();
	}
	return { geometry, height, origin, stamp };
}
