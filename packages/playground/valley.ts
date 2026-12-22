import { type splash, wetness } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { Water } from "three/addons/objects/Water.js";
import { cutBirch } from "./birch.ts";
import { campfire } from "./fire.ts";
import {
	conifers,
	firs,
	instances,
	type Spot,
	saplings,
	turf,
} from "./flora.ts";
import { model } from "./models.ts";
import * as scan from "./scans.ts";
import { rainSplashes } from "./splash.ts";
import {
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
import type { campfireAir } from "./world.ts";

export async function valley(
	renderer: T.WebGLRenderer,
	scene: T.Scene,
	part: (key: string) => T.BufferGeometry,
	tree: T.Group | null,
	drop: ReturnType<typeof splash>,
) {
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
		image("asset:blades-alpha.webp"),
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
	const fog = new T.FogExp2(0x8fa6bb, 0.0021);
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
	key.shadow.normalBias = 0.004;
	key.shadow.bias = -0.00035;
	const overcast = new T.HemisphereLight(0xd9dee2, 0x6b675c, 0);
	scene.add(key, overcast);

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
	// Film depth, saturation and bed height of the 8 by 20 runoff cells.
	const cellData = new Uint16Array(160 * 4);
	const cellMap = new T.DataTexture(
		cellData,
		8,
		20,
		T.RGBAFormat,
		T.HalfFloatType,
	);
	cellMap.magFilter = cellMap.minFilter = T.LinearFilter;
	const shared = {
		level: { value: -0.25 },
		slopes: { value: tex },
		plot: { value: cellMap },
		soak: { value: new T.Vector2() },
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

	const splashes = rainSplashes(drop);
	const lake = new Water(part("water").rotateX(Math.PI / 2), {
		textureWidth: 1024,
		textureHeight: 1024,
		waterNormals: tex,
		sunDirection: sun,
		sunColor: sunlight,
	});
	lake.rotation.x = -Math.PI / 2;
	const water = lake.material;
	water.transparent = water.premultipliedAlpha = true;
	water.uniforms.mirrorSampler.value.type = T.HalfFloatType;
	water.uniforms.sunColor.value.multiplyScalar(strength);
	const sunlit = { value: 1 };
	water.uniforms.sunlit = sunlit;
	water.uniforms.rings = { value: splashes.slopes };
	// Reflection only. The ground shader absorbs light under the surface.
	// Schlick reflectance for air and freshwater (n = 1.333). The 6 m patch is
	// sampled twice, the second time turned and enlarged, to hide its repeat.
	water.fragmentShader = `
uniform sampler2D mirrorSampler,normalSampler,rings;uniform vec3 eye,sunColor,sunDirection;uniform float sunlit;
varying vec4 mirrorCoord,worldPosition;
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main(){
#include <logdepthbuf_fragment>
vec2 p=worldPosition.xz/6.+.5/128.;
mat2 r=mat2(.76,.65,-.65,.76);
vec2 far=(texture2D(normalSampler,r*p*.31).xy)*r;
vec3 pelt=texture2D(rings,worldPosition.xz/${splashes.repeat}).xyz;
vec2 slope=texture2D(normalSampler,p).xy+.7*far+pelt.xy;
vec3 view=eye-worldPosition.xyz;float range=length(view);view/=range;
vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
float facing=max(dot(n,view),.0);
float f=.02037+.97963*pow(1.-max(facing,.06),5.);
vec2 uv=mirrorCoord.xy/mirrorCoord.w;
// Reflected rays turn by twice the slope. Unresolved slopes stretch the image.
float turn=.06+.9/(1.+range*.35);
vec2 bend=n.xz*vec2(.9,1.5)*turn;
vec3 seen=vec3(0.);float sum=0.;
float smear=max(.05*smoothstep(4.,45.,range),1.5*turn*sqrt(max(0.,pelt.z-dot(pelt.xy,pelt.xy))));
for(int i=-3;i<=3;i++){
float k=float(i)/3.,w=1.-.75*k*k;
seen+=w*texture2D(mirrorSampler,clamp(uv+bend+vec2(k*smear*.12,k*smear),.001,.999)).rgb;sum+=w;}
seen/=sum;
vec3 h=normalize(view+sunDirection);
float a=.00035+.00002*range,c=dot(n,h);
float g=a/(3.14159*pow(c*c*(a-1.)+1.,2.));
vec3 glint=sunColor*sunlit*g*.25*(.02+.98*pow(1.-max(dot(view,h),0.),5.));
gl_FragColor=vec4(seen*f+min(glint,vec3(40.)),f);
}`;
	shared.mirrored = water.uniforms.textureMatrix as typeof shared.mirrored;
	scene.add(lake);

	// Signed metres into the lake from its shore.
	const basin = (x: number, z: number) =>
		(1 - Math.hypot(x / 46, (z + 36) / 31.5)) * 31.5 +
		1.1 * noise.noise(x * 0.17, z * 0.17, 1) +
		0.35 * noise.noise(x * 0.8, z * 0.8, 3);
	const pit = (x: number, z: number) =>
		Math.max(Math.abs(x) - 5, Math.abs(z - 2) - 0.65);
	const bare = (x: number, z: number) =>
		Math.max(Math.abs(x - 7.5) - 2, Math.abs(z - 1) - 5);
	const { smoothstep } = T.MathUtils;
	function height(x: number, z: number) {
		const d = basin(x, z),
			r = Math.hypot(x, z - 1);
		let h =
			d > 0
				? -0.25 - Math.min(2.6, 0.2 * d + 0.012 * d * d)
				: -0.25 + 0.25 * smoothstep(-d, 0, 1.1);
		if (d < 0) {
			h +=
				smoothstep(r, 9, 80) *
				(7 + 7 * noise.noise(x * 0.021, z * 0.021, 5)) *
				smoothstep(-d, 0, 26);
			h +=
				0.05 *
				noise.noise(x * 0.9, z * 0.9, 8) *
				smoothstep(-d, 0.2, 1.5) *
				smoothstep(r, 3, 6) *
				smoothstep(bare(x, z), 0, 0.8) *
				smoothstep(pit(x, z), 0.1, 0.5);
		}
		// The pit is dug into the ground and filled level with the sand track.
		return h - 0.05 * (1 - smoothstep(pit(x, z), -0.1, 0));
	}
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
			smoothstep(d + wander * 0.7, -1.7, -0.5) *
			(1 - 0.75 * smoothstep(d, 3, 9));
		const camp = Math.max(
			1 - smoothstep(Math.hypot(x * 0.8, z - 0.6) + wander * 1.3, 2.7, 4.6),
			1 - smoothstep(bare(x, z) + wander * 0.4, 0, 0.7),
			0.75 * smoothstep(wander, 0.45, 0.8),
		);
		const sand = 1 - smoothstep(pit(x, z) + wander * 0.09, 0.02, 0.24);
		splat[4 * i + 3] = sand;
		splat[4 * i + 2] = pebbles * (1 - sand);
		// Needles cover the ground where the wood stands.
		const litter =
			0.72 *
			smoothstep(noise.noise(x * 0.045, z * 0.045, 11), -0.3, 0.1) *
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
	const boulders = rocks.children.map((o) => {
		const { geometry, material } = o as T.Mesh<
			T.BufferGeometry,
			T.MeshStandardMaterial
		>;
		let skin = stoneSkins.get(material);
		if (!skin) {
			material.roughness = 0.88;
			skin = extend(material, "stone", shared, place, [
				[
					"common",
					`@\nvarying vec3 at;uniform vec2 soak;${noiseCode}${underwater}`,
				],
				[
					"roughnessmap_fragment",
					"@\nfloat damp=max(sqrt(clamp(soak.y,0.,1.)),smoothstep(.1,.0,at.y-level-.05*mottle(at.xz*7.)));diffuseColor.rgb*=mix(1.,.45,damp);roughnessFactor=at.y<level?1.:mix(roughnessFactor,.3,damp);",
				],
				[
					"opaque_fragment",
					"outgoingLight=submerge(caustic(outgoingLight,at),at);\n@",
				],
			]);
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
	function stone(x: number, z: number, width: number, sink = 0.28, shade = 1) {
		const rock = boulders[Math.floor(rand() * boulders.length)];
		const scale = width / rock.width;
		dummy.position.set(
			x,
			height(x, z) - scale * (rock.low + sink * rock.tall),
			z,
		);
		dummy.rotation.set(rand() * 0.3, rand() * 6.28, rand() * 0.3);
		dummy.scale.setScalar(scale);
		rock[width > 0.3 ? "big" : "small"].add(
			dummy,
			shade * (0.8 + 0.4 * rand()),
		);
	}
	for (let i = 0; i < 15; i++) {
		const a = ((i + 0.3 * rand()) * 2 * Math.PI) / 15;
		stone(
			0.54 * Math.cos(a),
			0.54 * Math.sin(a),
			0.2 + rand() * 0.06,
			0.2,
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
	for (const { big, small } of boulders) {
		big.build();
		minor(small.build());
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
			spots.some(([u, v]) => Math.hypot(u - x, v - z) < 2);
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
		for (let i = 0; spots.length < 2100 && i < 60000; i++) {
			const x = rand() * 230 - 115,
				z = rand() * 220 - 125,
				d = basin(x, z),
				r = Math.hypot(x, z);
			if (d > -2 || r < 19 || crowd(x, z)) continue;
			// Clearings keep the wood from reading as a wall.
			const open = noise.noise(x * 0.045, z * 0.045, 11);
			if (open < -0.42 + 0.3 * rand() || (r < 34 && rand() < 0.7)) continue;
			if (rand() < (d > -9 ? 0.8 : 0.35))
				plant(x, z, saplings, 0.45 + 0.85 * rand());
			else plant(x, z, firs, 0.55 + 0.6 * rand());
		}
		// Low growth along the banks and the wood's edge.
		for (let i = 0, placed = 0; placed < 1500 && i < 40000; i++) {
			const x = rand() * 170 - 85,
				z = rand() * 150 - 105,
				d = basin(x, z);
			if (d > -1.2 || Math.hypot(x, z) < 17) continue;
			if (noise.noise(x * 0.11, z * 0.11, 17) < 0.05 + 0.4 * rand()) continue;
			plant(x, z, saplings, 0.07 + 0.2 * rand() ** 2);
			placed++;
		}
		const mesh = conifers(scans.conifers, shared, spots, height, rand);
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
		for (let i = 0, placed = 0; placed < 15000 && i < 120000; i++) {
			const near = i % 3;
			const a = rand() * 6.28,
				r = near ? 3 + 8 * rand() : 11 + 12 * rand() ** 1.4;
			const x = r * Math.cos(a) * 1.15,
				z = r * Math.sin(a) + 1,
				d = basin(x, z);
			if (d > -0.35 || reserved(x, z)) continue;
			const wander =
				noise.noise(x * 0.55, z * 0.55, 6) +
				0.5 * noise.noise(x * 1.9, z * 1.9, 2);
			const camp = smoothstep(
				Math.hypot(x * 0.8, z - 0.6) + wander * 1.3,
				3.1,
				4.6,
			);
			if (rand() > camp * (0.35 + 0.9 * smoothstep(-wander, -0.6, 0.3)))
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

	// Streaks around the camera fall and drift at the speed PhysZ gives for the
	// drop size. Their positions and number are illustrative.
	const shower = new T.Mesh(
		new T.InstancedBufferGeometry(),
		new T.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			side: T.DoubleSide,
			uniforms: {
				time: shared.time,
				rate: { value: 0 },
				wind: { value: new T.Vector2() },
				speed: { value: 0 },
			},
			vertexShader: `attribute vec4 drop;uniform float time,rate,speed;uniform vec2 wind;varying float fade;varying float side;
void main(){
vec3 box=vec3(14.,8.,14.),fall=vec3(wind.x,-speed,wind.y);
vec3 p=mod(drop.xyz*box+fall*time-cameraPosition+box*.5,box)-box*.5+cameraPosition;
vec3 along=normalize(fall),ahead=normalize(p-cameraPosition);
vec3 across=normalize(cross(along,ahead));
float range=distance(p,cameraPosition);
p+=along*position.y*(.16+.12*drop.w)+across*position.x*max(.0016,range*.0017);
side=position.x*2.;
fade=step(drop.w,rate)*smoothstep(.5,1.6,range)*smoothstep(7.,4.,range);
gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
			fragmentShader:
				"varying float fade,side;void main(){gl_FragColor=vec4(vec3(.75,.8,.85),.3*fade*max(0.,1.-side*side));}",
		}),
	);
	{
		const quad = new T.PlaneGeometry(1, 1);
		const geometry = shower.geometry as T.InstancedBufferGeometry;
		geometry.index = quad.index;
		geometry.setAttribute("position", quad.attributes.position);
		geometry.instanceCount = 5200;
		geometry.setAttribute(
			"drop",
			new T.InstancedBufferAttribute(
				Float32Array.from({ length: 5200 * 4 }, rand),
				4,
			),
		);
	}
	shower.frustumCulled = shower.visible = false;
	shower.renderOrder = 4;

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
		scene.add(m);
		return m;
	}
	const timber = scanned(scans.timber, 0.9, { color: 0xe9e2d6 });
	// Beams are cut along y so the grain follows their length.
	const beam = (
		x: number,
		y: number,
		z: number,
		length: number,
		w: number,
		flat = false,
		d = w,
	) => {
		const piece = object(part("timber").scale(w, length, d), timber, x, y, z);
		if (flat) piece.rotation.z = Math.PI / 2;
		return piece;
	};
	for (const x of [-2.9, -1.3]) beam(x, 0.86, 0, 1.96, 0.095);
	beam(-2.1, 1.855, 0, 1.95, 0.11, true, 0.09);
	beam(3, 1.13, 0, 2.52, 0.14);
	beam(2.42, 2.375, 0, 1.55, 0.14, true, 0.13);
	const brace = beam(2.74, 2.07, 0, 0.72, 0.085);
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
		scene,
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
		`vec2 skin=vec2(atan(local.x,local.z)*.035,local.y);
float core=1.-smoothstep(.02,.3,length(at.xz)),coal=smoothstep(.5,.78,.6*mottles(skin*45.)+.4*mottles(skin*110.));
float burnt=smoothstep(.46,.2,length(at.xz)+.12*(mottles(at.xz*14.)-.5));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.016,.015)+.16*smoothstep(.55,.8,mottles(skin*60.+7.)),burnt);
totalEmissiveRadiance+=vec3(1.,.17,.02)*core*coal*heat*7.*(.8+.2*sin(time*5.+at.x*30.));`,
		{ heat: shared.heat, time: shared.time },
	);
	// Leaning logs that meet under the kettle.
	for (let i = 0; i < 7; i++) {
		const a = i * 0.9 + 0.25 * rand(),
			tilt = 0.62 + 0.3 * rand();
		const log = object(
			part("logwood").scale(0.62, 0.92, 0.62),
			charred,
			0.21 * Math.cos(a),
			0.06 + 0.35 * Math.cos(tilt + 0.35),
			0.21 * Math.sin(a),
		);
		log.quaternion.setFromUnitVectors(
			new T.Vector3(0, 1, 0),
			new T.Vector3(
				-Math.cos(a) * Math.sin(tilt + 0.3),
				Math.cos(tilt + 0.3),
				-Math.sin(a) * Math.sin(tilt + 0.3),
			).normalize(),
		);
	}
	const fire = campfire(sun, sunlight.clone().multiplyScalar(strength));
	fire.group.add(shower);
	fire.group.traverse(minor);
	scene.add(fire.group);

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
	for (const x of [-0.42, 0.42])
		rod([
			[x, -0.05, 0],
			[x, 0.7, 0],
			[x, 1.3, 0],
			[x * 0.97, 1.345, 0.022],
			[x * 1.05, 1.36, 0.01],
		]);
	rod([
		[-0.5, 1.325, 0],
		[0, 1.318, 0],
		[0.5, 1.325, 0],
	]);
	rod(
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
		`float grime=smoothstep(.06,-.1,local.y+.07*(mottles(local.xz*13.+local.y*9.)-.5));
float worn=mottles(vec2(atan(local.x,local.z)*6.,local.y*30.));
diffuseColor.rgb=mix(vec3(.17,.175,.18)*(.75+.5*worn),vec3(.014),grime);
metalnessFactor=mix(.95,0.,grime);roughnessFactor=mix(.24+.28*worn,.92,grime);
normal=normalize(mix(normal,normalize(normalMatrix*normalize(facing)),.8));`,
	);
	const mouth = object(
		new T.CircleGeometry(0.0255, 24),
		new T.MeshStandardMaterial({ color: 0x050505, roughness: 1 }),
		0.3065,
		0.9443,
		0,
	);
	mouth.rotation.set(0, Math.PI / 2, 0);
	mouth.rotateX(-0.59);
	mouth.position.add(new T.Vector3(0.0008, 0.0006, 0));
	for (const id of ["kettle", "handle", "spout"])
		object(part(id), enamel, 0, 0.84, 0);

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
	receipts.frustumCulled = false;
	receipts.renderOrder = 2;
	scene.add(receipts);
	minor(splashes.above);
	for (const layer of splashes.above.children) minor(layer);
	scene.add(splashes.above);

	return {
		waterSlopes(field: Float64Array) {
			for (let i = 0; i < field.length / 3; i++)
				for (let j = 0; j < 2; j++)
					slopes[4 * i + j] = T.DataUtils.toHalfFloat(field[3 * i + j + 1]);
			tex.needsUpdate = true;
		},
		wetGround(cells: number[]) {
			const { filmM, saturation, rows } = wetness(0.5, 0.002, 0.4, cells);
			for (let i = 0; i < 160; i++)
				for (const [k, v] of [
					rows[3 * i],
					rows[3 * i + 1],
					cells[3 * i],
				].entries())
					cellData[4 * i + k] = T.DataUtils.toHalfFloat(v);
			cellMap.needsUpdate = true;
			shared.soak.value.set(filmM, saturation);
			return filmM;
		},
		lake,
		scans,
		receipts,
		splashes,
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
		scenery: [sky, sky.userData.wood as T.Object3D, fire.group, splashes.above],
		animate(
			t: number,
			watts: number,
			camp: ReturnType<typeof campfireAir>,
			rain: number,
			dropMps: number,
		) {
			const [x, , z] = camp.windMps;
			const wind = sway.lean.value.set(x, z);
			const veil = 1 - Math.exp(-rain / 14);
			sky.material.uniforms.veil.value = veil;
			// A closed cloud deck hides the sun disc, so wet ground has no glare.
			key.intensity = strength * (1 - veil);
			scene.environmentIntensity = 1 - 0.72 * veil;
			overcast.intensity = 1.5 * veil;
			fog.density = 0.0021 + 0.006 * veil;
			sunlit.value = 1 - veil;
			// Wet ground reads the mirror even when the lake is out of view.
			lake.frustumCulled = rain === 0;
			shower.visible = rain > 0;
			shower.material.uniforms.rate.value = rain / 90;
			shower.material.uniforms.wind.value.copy(wind);
			shower.material.uniforms.speed.value = dropMps;
			shared.level.value = lake.position.y;
			shared.time.value = t;
			shared.heat.value = watts / 3200;
			fire.animate(t, camp.fire, camp.steam, camp.airC, wind);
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
