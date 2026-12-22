import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { Water } from "three/addons/objects/Water.js";
import { cutBirch } from "./birch.ts";
import { campfire } from "./fire.ts";
import { model } from "./models.ts";
import {
	daylight,
	extend,
	groundMaterial,
	image,
	loadScans,
	noise as noiseCode,
	place,
	scanned,
	underwater,
} from "./surfaces.ts";

// Impostor cells baked from scanned trees: x, y and size in atlas pixels, then
// the cell height in metres. See bake-page.ts.
const firs = [21.265, 18.856, 21.374].flatMap((metres, i) =>
	[0, 1, 2, 3].map((k) => [(4 * i + k) * 341, 1408, 341, 1024, metres]),
);
const saplings = [9.353, 9.353, 7.777, 7.777, 7.704].map((metres, i) => [
	i * 819,
	0,
	819,
	1408,
	metres,
]);

export async function valley(
	renderer: T.WebGLRenderer,
	scene: T.Scene,
	part: (key: string) => T.BufferGeometry,
	tree: T.Group | null,
) {
	const [scans, day, rocks, tufts, blades] = await Promise.all([
		loadScans(),
		daylight(renderer),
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
	// Reflection only. The ground shader absorbs light under the surface.
	// Schlick reflectance for air and freshwater (n = 1.333). The 6 m patch is
	// sampled twice, the second time turned and enlarged, to hide its repeat.
	water.fragmentShader = `
uniform sampler2D mirrorSampler,normalSampler;uniform vec3 eye,sunColor,sunDirection;uniform float sunlit;
varying vec4 mirrorCoord,worldPosition;
#include <common>
#include <fog_pars_fragment>
#include <logdepthbuf_pars_fragment>
void main(){
#include <logdepthbuf_fragment>
vec2 p=worldPosition.xz/6.+.5/128.;
mat2 r=mat2(.76,.65,-.65,.76);
vec2 far=(texture2D(normalSampler,r*p*.31).xy)*r;
vec2 slope=texture2D(normalSampler,p).xy+.7*far;
vec3 view=eye-worldPosition.xyz;float range=length(view);view/=range;
vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
float facing=max(dot(n,view),.0);
float f=.02037+.97963*pow(1.-max(facing,.06),5.);
vec2 uv=mirrorCoord.xy/mirrorCoord.w;
// Reflected rays turn by twice the slope. Unresolved slopes stretch the image.
vec2 bend=n.xz*vec2(.9,1.5)*(.06+.9/(1.+range*.35));
vec3 seen=vec3(0.);float sum=0.;
float smear=.05*smoothstep(4.,45.,range);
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
		splat[4 * i + 1] =
			Math.max(camp, smoothstep(d, 1, 6)) * (1 - pebbles) * (1 - sand);
		splat[4 * i] =
			(1 - camp) * (1 - smoothstep(d, 1, 6)) * (1 - pebbles) * (1 - sand);
	}
	terrain.setAttribute("splat", new T.BufferAttribute(splat, 4));
	terrain.computeVertexNormals();
	const ground = new T.Mesh(terrain, groundMaterial(scans, shared));
	ground.receiveShadow = true;
	ground.frustumCulled = false;
	scene.add(ground);

	const dummy = new T.Object3D();
	const reserved = (x: number, z: number) =>
		pit(x, z) < 0.12 || bare(x, z) < 0.1;
	// Small plants and stones skip the mirror pass.
	const minor = (mesh: T.Object3D) => mesh.layers.set(1);
	function instances(geometry: T.BufferGeometry, material: T.Material) {
		const list: T.Matrix4[] = [],
			tints: T.Color[] = [];
		return {
			add(shade = 1) {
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
		const big = instances(geometry, skin),
			small = instances(geometry, skin);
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
		rock[width > 0.3 ? "big" : "small"].add(shade * (0.8 + 0.4 * rand()));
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

	// Billboards that carry the scanned tree's colour, normals and outline.
	{
		const atlas = scans.conifers;
		for (const map of [atlas.color, atlas.detail])
			map.wrapS = map.wrapT = T.ClampToEdgeWrapping;
		const uniforms = {
			crown: { value: atlas.color },
			outline: { value: atlas.detail },
			...shared,
		};
		const turned: [string, string][] = [
			[
				"common",
				"@\nattribute vec4 cell;varying vec2 leaf;varying vec3 toward;varying vec3 at;",
			],
			[
				"begin_vertex",
				`vec3 root=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
toward=isOrthographic?vec3(viewMatrix[0][2],0.,viewMatrix[2][2]):vec3(cameraPosition.x-root.x,0.,cameraPosition.z-root.z);
toward=normalize(toward);
vec3 transformed=vec3(toward.z,0.,-toward.x)*position.x+vec3(0.,position.y,0.);
leaf=mix(cell.xy,cell.zw,uv);`,
			],
			place[1],
		];
		const cut = `vec4 pack=texture2D(outline,leaf);
vec2 px=leaf*vec2(4096.,2432.);
float mip=max(0.,.5*log2(max(dot(dFdx(px),dFdx(px)),dot(dFdy(px),dFdy(px)))));
float cover=pack.b*(1.+.28*mip);`;
		const pars =
			"@\nuniform sampler2D crown,outline;varying vec2 leaf;varying vec3 toward;varying vec3 at;";
		const material = extend(
			new T.MeshStandardMaterial({
				roughness: 0.85,
				alphaTest: 0.5,
				alphaToCoverage: true,
				shadowSide: T.DoubleSide,
			}),
			"conifer",
			uniforms,
			turned,
			[
				["common", pars],
				[
					"map_fragment",
					cut +
						"\ndiffuseColor.rgb*=texture2D(crown,leaf).rgb*1.15;diffuseColor.a=cover;",
				],
				[
					"normal_fragment_maps",
					`vec2 m=pack.xy*2.-1.;vec3 face=normalize(toward);
vec3 bent=vec3(face.z,0.,-face.x)*m.x+vec3(0.,m.y,0.)+face*sqrt(max(.04,1.-dot(m,m)));
normal=normalize((viewMatrix*vec4(normalize(bent),0.)).xyz);`,
				],
				[
					"lights_fragment_end",
					`@
// Needles pass some low sun toward a camera that faces it.
float through=pow(max(0.,dot(-normalize(toward),directionalLights[0].direction*mat3(viewMatrix))),2.);
reflectedLight.directDiffuse+=diffuseColor.rgb*directionalLights[0].color*through*.05;`,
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
			turned,
			[
				["common", pars],
				["map_fragment", cut + "\ndiffuseColor.a=cover;"],
			],
		);
		const spots: [number, number, number[], number][] = [];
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
		for (let i = 0; spots.length < 1500 && i < 40000; i++) {
			const x = rand() * 230 - 115,
				z = rand() * 220 - 125,
				d = basin(x, z),
				r = Math.hypot(x, z);
			if (d > -2 || r < 19 || crowd(x, z)) continue;
			// Clearings keep the wood from reading as a wall.
			const open = noise.noise(x * 0.045, z * 0.045, 11);
			if (open < -0.3 + 0.3 * rand() || (r < 34 && rand() < 0.7)) continue;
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
		const mesh = new T.InstancedMesh(
			new T.PlaneGeometry(1, 1).translate(0, 0.5, 0),
			material,
			spots.length,
		);
		const cells = new Float32Array(spots.length * 4);
		for (const [i, [x, z, cell, scale]] of spots.entries()) {
			const [u, v, w, h, metres] = cell;
			dummy.position.set(x, height(x, z) - 0.1 * scale, z);
			dummy.rotation.set(0, 0, 0);
			dummy.scale.set(((metres * w) / h) * scale, metres * scale, 1);
			dummy.updateMatrix();
			mesh.setMatrixAt(i, dummy.matrix);
			const shade = 0.75 + 0.4 * rand();
			mesh.setColorAt(
				i,
				new T.Color(shade * (0.92 + 0.16 * rand()), shade, shade * 0.95),
			);
			const edges = [(u + 2) / 4096, (u + w - 2) / 4096];
			if (rand() < 0.5) edges.reverse();
			cells.set([edges[0], v / 2432, edges[1], (v + h - 2) / 2432], 4 * i);
		}
		mesh.geometry.setAttribute(
			"cell",
			new T.InstancedBufferAttribute(cells, 4),
		);
		mesh.customDepthMaterial = depth;
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.frustumCulled = false;
		scene.add(mesh);
		sky.userData.wood = mesh;
	}

	// Meadow
	const sway = { lean: { value: 0 }, time: shared.time };
	{
		const skin = (tufts.children[0] as T.Mesh)
			.material as T.MeshStandardMaterial;
		skin.alphaMap = blades;
		blades.flipY = false;
		blades.needsUpdate = true;
		skin.alphaTest = 0.42;
		skin.alphaToCoverage = true;
		skin.side = T.DoubleSide;
		skin.roughness = 0.75;
		extend(
			skin,
			"tuft",
			sway,
			[
				["common", "@\nuniform float lean,time;varying float lift;"],
				[
					"begin_vertex",
					`@
lift=clamp(position.y*4.,0.,1.);
vec2 root=instanceMatrix[3].xz;
transformed.xz+=lift*lift*(.012+.02*abs(lean))*vec2(sin(time*2.3+root.x*2.+root.y),cos(time*1.9+root.y*2.3));
transformed.x+=lift*lift*lean*.02;`,
				],
			],
			[
				["common", "@\nvarying float lift;"],
				["map_fragment", "@\ndiffuseColor.rgb*=mix(.6,1.9,lift);"],
				[
					"normal_fragment_maps",
					// Blades scatter light through, so both faces read the open sky.
					"normal=normalize(mix(normal*faceDirection,(viewMatrix*vec4(0.,1.,0.,0.)).xyz,.72));",
				],
			],
		);
		const clumps = tufts.children
			.map((o) => (o as T.Mesh).geometry)
			.filter((g) => g.index!.count < 2500)
			.sort((a, b) => a.index!.count - b.index!.count);
		// Distant clumps use the three lightest scans and cast no shadow.
		const groups = [clumps, clumps.slice(0, 3)].map((list) =>
			list.map((g) => instances(g, skin)),
		);
		for (let i = 0, placed = 0; placed < 11000 && i < 90000; i++) {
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
			const s = 1 + 1.2 * rand() ** 2;
			dummy.scale.set(s * 1.25, s * (0.8 + 0.45 * rand()), s * 1.25);
			const group = groups[r < 9 ? 0 : 1];
			group[Math.floor(rand() * group.length)].add(0.7 + 0.45 * rand());
			placed++;
		}
		for (const [i, group] of groups.entries())
			for (const clump of group) {
				const mesh = clump.build();
				mesh.castShadow = i === 0;
				minor(mesh);
			}
	}

	// Illustrative streaks around the camera. Committed samples only mark the
	// lake. Drop size and airborne motion are not simulated.
	const shower = new T.Mesh(
		new T.InstancedBufferGeometry(),
		new T.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			side: T.DoubleSide,
			uniforms: {
				time: shared.time,
				rate: { value: 0 },
				wind: { value: 0 },
			},
			vertexShader: `attribute vec4 drop;uniform float time,rate,wind;varying float fade;varying float side;
void main(){
vec3 box=vec3(14.,8.,14.),fall=vec3(wind*.55,-8.4,0.);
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
		new T.CylinderGeometry(0.007, 0.007, 0.006, 12),
		iron,
	);
	for (let i = 0; i < 16; i++) {
		dummy.position.set(-3.75 + 0.5 * i, 0.085, 2.68);
		dummy.rotation.set(0, 0, 0);
		dummy.scale.setScalar(1);
		nails.add();
	}
	nails.build();

	const charred = scanned(
		scans.bark,
		0.55,
		{ color: 0xc9b8a4 },
		`float core=1.-smoothstep(.02,.34,length(at.xz)),cracks=pow(mottles(vec2(atan(local.x,local.z)*5.,local.y*26.)),2.5);
float burnt=smoothstep(.46,.2,length(at.xz)+.12*(mottles(at.xz*14.)-.5));
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.018,.016,.015)+.1*smoothstep(.6,.8,mottles(local.xy*40.)),burnt);
totalEmissiveRadiance+=vec3(1.,.17,.02)*core*cracks*heat*22.*(.8+.2*sin(time*5.+at.x*30.));`,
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
	const glints = rainGlints();
	scene.add(glints.mesh);

	return {
		waterSlopes(field: Float64Array) {
			for (let i = 0; i < field.length / 3; i++)
				for (let j = 0; j < 2; j++)
					slopes[4 * i + j] = T.DataUtils.toHalfFloat(field[3 * i + j + 1]);
			tex.needsUpdate = true;
		},
		wetGround(cells: number[]) {
			let film = 0,
				soaked = 0;
			for (let i = 0; i < 160; i++) {
				const depth = cells[3 * i + 1] / 0.25,
					saturation = cells[3 * i + 2] / (0.25 * 0.002 * 0.4);
				film += depth / 160;
				soaked += saturation / 160;
				for (const [k, v] of [depth, saturation, cells[3 * i]].entries())
					cellData[4 * i + k] = T.DataUtils.toHalfFloat(v);
			}
			cellMap.needsUpdate = true;
			shared.soak.value.set(film, soaked);
		},
		lake,
		scans,
		receipts,
		glints,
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
		scenery: [sky, sky.userData.wood as T.Object3D, fire.group],
		animate(t: number, watts: number, wind: number, rain = 0, steam = 0) {
			const veil = 1 - Math.exp(-rain / 14);
			sky.material.uniforms.veil.value = veil;
			key.intensity = strength * (1 - 0.97 * veil);
			scene.environmentIntensity = 1 - 0.72 * veil;
			overcast.intensity = 1.5 * veil;
			fog.density = 0.0021 + 0.006 * veil;
			sunlit.value = 1 - veil;
			shower.visible = rain > 0;
			shower.material.uniforms.rate.value = rain / 90;
			shower.material.uniforms.wind.value = wind;
			shared.level.value = lake.position.y;
			shared.time.value = t;
			shared.heat.value = watts / 3200;
			sway.lean.value = wind;
			fire.animate(t, watts, wind, steam);
		},
	};
}

// Two committed ticks of exposure keep both sets of contacts visible at 30 Hz.
export function rainGlints() {
	const mesh = new T.InstancedMesh(
		new T.CircleGeometry(0.045, 8).rotateX(-Math.PI / 2),
		new T.MeshBasicMaterial({
			color: 0xb9ddee,
			transparent: true,
			blending: T.AdditiveBlending,
			opacity: 0.55,
			depthWrite: false,
			polygonOffset: true,
			polygonOffsetFactor: -1,
		}),
		128,
	);
	mesh.count = 0;
	mesh.frustumCulled = false;
	mesh.renderOrder = 2;
	const transform = new T.Matrix4();
	function update(
		current: number[],
		previous: number[],
		hz: number,
		phase = 0,
	) {
		mesh.count = 0;
		for (const rows of [current, previous]) {
			for (let i = 2; i < rows.length; i += 8) {
				const age = (rows === current ? 1 : 2) + phase - hz * rows[i + 3];
				if (age < 0 || age >= 2) continue;
				// Projected area encodes sample volume and age, never drop diameter.
				const scale = Math.sqrt(Math.min(1, rows[i + 7] * 1e6) * (1 - age / 2));
				transform.makeScale(scale, 1, scale);
				transform.setPosition(rows[i + 4], rows[i + 5], rows[i + 6]);
				mesh.setMatrixAt(mesh.count++, transform);
			}
		}
		mesh.instanceMatrix.needsUpdate = true;
	}
	return { mesh, update };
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
