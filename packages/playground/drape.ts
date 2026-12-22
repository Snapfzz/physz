import * as T from "three";
import { sheet } from "./surfaces.ts";

const fine = 6;
// Uniform Catmull-Rom weights through committed vertices, clamped at the hems.
function weights(rows: number) {
	return Array.from({ length: (rows - 1) * fine + 1 }, (_, i) => {
		const at = Math.min(Math.floor(i / fine), rows - 2),
			t = i / fine - at;
		const list = [
			[-1, (-t + 2 * t ** 2 - t ** 3) / 2],
			[0, (2 - 5 * t ** 2 + 3 * t ** 3) / 2],
			[1, (t + 4 * t ** 2 - 3 * t ** 3) / 2],
			[2, (-(t ** 2) + t ** 3) / 2],
		];
		return list.map(
			([k, w]) => [Math.max(0, Math.min(rows - 1, at + k)), w] as const,
		);
	});
}

type Scan = Parameters<typeof sheet>[0];
// Felled hems with two rows of thread, 12 and 18 mm from the edge.
export const denimSheet = (scan: Scan) =>
	sheet(
		scan,
		"denim",
		{
			side: T.DoubleSide,
			sheen: 0.35,
			sheenRoughness: 0.6,
			sheenColor: new T.Color(0x8fa9cf),
		},
		hem("vec3(.55,.26,.07)"),
	);
// Satin: long warp floats stretch the highlight across the threads, and thin
// cloth lets the sun through.
export const silkSheet = (scan: Scan) =>
	sheet(
		scan,
		"silk",
		{
			map: null,
			side: T.DoubleSide,
			color: 0x8f1428,
			roughness: 0.42,
			anisotropy: 0.75,
			anisotropyRotation: Math.PI / 2,
			sheen: 0.35,
			sheenRoughness: 0.3,
			sheenColor: new T.Color(0xe08a98),
			specularColor: new T.Color(0xffb9b4),
			normalScale: new T.Vector2(0.05, 0.05),
		},
		hem("vec3(.42,.06,.1)"),
		0.45,
	);
export const hem = (thread: string) => `vec2 inch=vNormalMapUv*.5;
vec2 rim=min(inch,extent-inch);float e=min(rim.x,rim.y);
float run=rim.x<rim.y?inch.y:inch.x;
float stitch=max(smoothstep(.0011,.0006,abs(e-.012)),smoothstep(.0011,.0006,abs(e-.018)))*smoothstep(.25,.35,abs(fract(run/.0042)-.5)*2.);
diffuseColor.rgb*=1.-.28*smoothstep(.0225,.0205,e)*smoothstep(.0,.004,e);
diffuseColor.rgb=mix(diffuseColor.rgb,${thread},stitch);`;

// Panels of committed vertices sewn side by side, drawn as smooth sheets and
// tied to a beam above the pins.
export function drape(
	material: T.Material,
	columns: number[],
	rows: number,
	pins: number[],
	beamM = 1.8,
	gathered = 1,
) {
	const down = weights(rows);
	const group = new T.Group();
	let first = 0;
	const panels = columns.map((n) => {
		const across = weights(n);
		const geometry = new T.PlaneGeometry(
			1,
			1,
			across.length - 1,
			down.length - 1,
		);
		const { uv } = geometry.attributes;
		// Texture coordinates count half metres. The hem shader needs the size.
		const extent = new Float32Array(uv.count * 2);
		for (let i = 0; i < uv.count; i++) {
			uv.setXY(
				i,
				((i % across.length) * 0.09 * 2) / fine,
				(Math.floor(i / across.length) * 0.09 * 2) / fine,
			);
			extent.set([(n - 1) * 0.09, (rows - 1) * 0.09], 2 * i);
		}
		geometry.setAttribute("size", new T.BufferAttribute(extent, 2));
		const mesh = new T.Mesh(geometry, material);
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.frustumCulled = false;
		group.add(mesh);
		const start = first;
		first += n * rows;
		return { geometry, across, n, start };
	});
	const hemp = new T.MeshStandardMaterial({ color: 0x9c8a6a, roughness: 0.95 });
	const cords = pins.map(() => {
		const cord = new T.Mesh(new T.CylinderGeometry(0.0035, 0.0035, 1, 8), hemp);
		const wrap = new T.Mesh(
			new T.TorusGeometry(0.075, 0.0045, 8, 4).rotateY(Math.PI / 2),
			hemp,
		);
		wrap.rotation.x = Math.PI / 4;
		wrap.scale.set(1, 1.06, 1.06);
		cord.castShadow = wrap.castShadow = true;
		group.add(cord, wrap);
		return { cord, wrap };
	});
	const up = new T.Vector3(0, 1, 0);
	let ties: T.Vector3[] | undefined;
	return {
		mesh: group,
		update(positions: number[][]) {
			const at = pins.map((pin) => new T.Vector3(...positions[pin]));
			ties ??= at.map((p) => new T.Vector3(p.x * gathered, beamM, 0));
			for (const [i, { cord, wrap }] of cords.entries()) {
				const line = ties[i].clone().sub(at[i]);
				cord.position.copy(at[i]).addScaledVector(line, 0.5);
				cord.scale.y = line.length() + 0.02;
				cord.quaternion.setFromUnitVectors(up, line.normalize());
				wrap.position.copy(ties[i]).setY(beamM + 0.055);
			}
			for (const { geometry, across, n, start } of panels) {
				const { position } = geometry.attributes;
				for (const [j, vertical] of down.entries())
					for (const [i, horizontal] of across.entries()) {
						let x = 0,
							y = 0,
							z = 0;
						for (const [r, v] of vertical)
							for (const [c, u] of horizontal) {
								const p = positions[start + r * n + c];
								x += u * v * p[0];
								y += u * v * p[1];
								z += u * v * p[2];
							}
						position.setXYZ(j * across.length + i, x, y, z);
					}
				position.needsUpdate = true;
				geometry.computeVertexNormals();
			}
		},
	};
}
