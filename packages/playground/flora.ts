import * as T from "three";
import { extend, type Loaded, place } from "./surfaces.ts";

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

export type Spot = [x: number, z: number, cell: number[], scale: number];

export function instances(
	scene: T.Scene,
	geometry: T.BufferGeometry,
	material: T.Material,
) {
	const list: T.Matrix4[] = [],
		tints: T.Color[] = [];
	return {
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

// Billboards that carry the scanned tree's colour, normals and outline.
export function conifers(
	atlas: Loaded,
	shared: Record<string, T.IUniform>,
	spots: Spot[],
	height: (x: number, z: number) => number,
	rand: () => number,
) {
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
	const dummy = new T.Object3D();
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
	mesh.geometry.setAttribute("cell", new T.InstancedBufferAttribute(cells, 4));
	mesh.customDepthMaterial = depth;
	mesh.castShadow = mesh.receiveShadow = true;
	mesh.frustumCulled = false;
	return mesh;
}

// Scanned grass clumps, lightest first.
export function turf(
	tufts: T.Group,
	blades: T.Texture,
	sway: { lean: T.IUniform<T.Vector2>; time: T.IUniform<number> },
) {
	const skin = (tufts.children[0] as T.Mesh).material as T.MeshStandardMaterial;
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
			["common", "@\nuniform vec2 lean;uniform float time;varying float lift;"],
			[
				"begin_vertex",
				`@
lift=clamp(position.y*4.,0.,1.);
vec2 root=instanceMatrix[3].xz;
transformed.xz+=lift*lift*(.012+.02*length(lean))*vec2(sin(time*2.3+root.x*2.+root.y),cos(time*1.9+root.y*2.3));
// Clumps are turned at random. Undo that turn so all of them lean downwind.
vec3 downwind=vec3(lean.x,0.,lean.y)*mat3(instanceMatrix);
transformed.xz+=lift*lift*.02*downwind.xz/dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz);`,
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
	return { skin, clumps };
}
