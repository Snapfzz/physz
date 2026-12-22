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

// Two 7 by 15 panels sewn side by side, drawn as one smooth denim sheet each.
export function drape(
	scan: { color: T.Texture; detail: T.Texture },
	pins: number[],
) {
	const across = weights(7),
		down = weights(15);
	const count = across.length * down.length;
	const material = sheet(
		scan,
		"denim",
		{
			side: T.DoubleSide,
			color: 0xffffff,
			sheen: 0.35,
			sheenRoughness: 0.6,
			sheenColor: new T.Color(0x8fa9cf),
		},
		// Felled hems with two rows of thread, 12 and 18 mm from the edge.
		`vec2 inch=vMapUv*.5;vec2 rim=min(inch,vec2(.54,1.26)-inch);float e=min(rim.x,rim.y);
float run=rim.x<rim.y?inch.y:inch.x;
float stitch=max(smoothstep(.0011,.0006,abs(e-.012)),smoothstep(.0011,.0006,abs(e-.018)))*smoothstep(.25,.35,abs(fract(run/.0042)-.5)*2.);
diffuseColor.rgb*=1.-.28*smoothstep(.0225,.0205,e)*smoothstep(.0,.004,e);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.55,.26,.07),stitch);`,
	);
	const group = new T.Group();
	const panels = [0, 1].map(() => {
		const geometry = new T.PlaneGeometry(
			1,
			1,
			across.length - 1,
			down.length - 1,
		);
		const uv = geometry.attributes.uv;
		for (let i = 0; i < count; i++)
			uv.setXY(
				i,
				((i % across.length) * 0.09 * 2) / fine,
				(Math.floor(i / across.length) * 0.09 * 2) / fine,
			);
		const mesh = new T.Mesh(geometry, material);
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.frustumCulled = false;
		group.add(mesh);
		return geometry;
	});
	// Cords tie the pinned corners to the beam at 1.91 m.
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
	return {
		mesh: group,
		update(positions: number[][]) {
			for (const [i, { cord, wrap }] of cords.entries()) {
				const [x, y, z] = positions[pins[i]];
				cord.position.set(x, (y + 1.8) / 2, z);
				cord.scale.y = 1.8 - y + 0.02;
				wrap.position.set(x, 1.855, 0);
			}
			for (const [side, geometry] of panels.entries()) {
				const { position } = geometry.attributes;
				for (const [j, rows] of down.entries())
					for (const [i, columns] of across.entries()) {
						let x = 0,
							y = 0,
							z = 0;
						for (const [r, v] of rows)
							for (const [c, u] of columns) {
								const p = positions[r * 7 + c + side * 105];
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
