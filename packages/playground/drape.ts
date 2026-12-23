import { wrinkles } from "@snapfzz/physz/cloth.js";
import * as T from "three";
import { sheet } from "./surfaces.ts";

// Uniform Catmull-Rom weights through committed vertices, clamped at the hems
// or wrapped around a closed tube.
function weights(rows: number, fine: number, closed = false) {
	const spans = closed ? rows : rows - 1;
	return Array.from({ length: spans * fine + 1 }, (_, i) => {
		const at = Math.min(Math.floor(i / fine), spans - 1),
			t = i / fine - at;
		const list = [
			[-1, (-t + 2 * t ** 2 - t ** 3) / 2],
			[0, (2 - 5 * t ** 2 + 3 * t ** 3) / 2],
			[1, (t + 4 * t ** 2 - 3 * t ** 3) / 2],
			[2, (-(t ** 2) + t ** 3) / 2],
		];
		return list.map(
			([k, w]) =>
				[
					closed
						? (at + k + rows) % rows
						: Math.max(0, Math.min(rows - 1, at + k)),
					w,
				] as const,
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
// Satin: long warp floats stretch a soft highlight across the threads. Light
// that returns through dyed fibre is coloured, so nothing reflects pure white.
// A narrow rolled hem replaces the stitching of heavier cloth.
export const silkSheet = (
	scan: Scan,
	/** Distance between the cords that carry the sheet, m. */
	pitchM = 0,
	/** How wet the sheet looks, 0 to 1. */
	wet: T.IUniform<number> = { value: 0 },
) =>
	sheet(
		scan,
		"silk" + pitchM,
		{
			map: null,
			side: T.DoubleSide,
			color: 0x7a0f20,
			roughness: 0.56,
			anisotropy: 0.85,
			anisotropyRotation: Math.PI / 2,
			specularIntensity: 0.5,
			specularColor: new T.Color(0xff5a5e),
			sheen: 0.4,
			sheenRoughness: 0.42,
			sheenColor: new T.Color(0x7d1f2c),
			normalScale: new T.Vector2(0.12, 0.12),
		},
		`vec2 inch=vNormalMapUv*.5;vec2 rim=min(inch,extent-inch);
float e=min(rim.x,rim.y);
// Uneven filaments, then a rolled hem with one row of thread.
diffuseColor.rgb*=.9+.2*mottle(vec2(inch.x*900.,inch.y*14.))*mottle(vec2(inch.x*11.,inch.y*700.)+3.);
diffuseColor.rgb*=1.-.45*smoothstep(.0125,.0105,e)*smoothstep(.0075,.0105,e);
diffuseColor.rgb*=1.-.3*smoothstep(.0105,.0095,e);
// Water fills the gaps between threads: wet silk is darker and shines. It
// spreads from patches and runs down.
soaked=smoothstep(-.14,.14,wet*1.28-.14-.65*mottles(inch*vec2(11.,3.))-.35*mottles(inch*37.));
diffuseColor.rgb*=1.-.58*soaked;`,
		0.5,
		"rumple(vNormalMapUv*.5)" +
			(pitchM ? `+tug(vNormalMapUv*.5,${pitchM.toFixed(3)})` : ""),
		0.03,
		{ wet },
	);
/** Half the width of the cloth that shades one point, m. */
const hollowM = 0.12;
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
	spacingM = 0.09,
	closed = false,
	/** Shape in which no thread is squeezed. */
	rest: readonly number[][] = [],
) {
	const fine = closed ? 3 : spacingM < 0.05 ? 3 : 6;
	const down = weights(rows, fine);
	const group = new T.Group();
	let first = 0;
	const panels = columns.map((n) => {
		const across = weights(n, fine, closed);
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
				// A tube has no side hems, so it starts far from either edge.
				((i % across.length) * spacingM * 2) / fine + (closed ? 2 : 0),
				(Math.floor(i / across.length) * spacingM * 2) / fine,
			);
			extent.set(
				[closed ? 1e3 : (n - 1) * spacingM, (rows - 1) * spacingM],
				2 * i,
			);
		}
		geometry.setAttribute("size", new T.BufferAttribute(extent, 2));
		geometry.setAttribute(
			"squeeze",
			new T.BufferAttribute(new Float32Array(uv.count * 3), 3),
		);
		const mesh = new T.Mesh(geometry, material);
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.frustumCulled = false;
		group.add(mesh);
		const start = first;
		first += n * rows;
		// A tube repeats its first column, so its texture has no jump.
		const cells = n + Number(closed);
		const at = Array.from({ length: cells * rows }, (_, i) => [
			i % cells,
			Math.floor(i / cells),
		]);
		const ids = at.map(([c, r]) => start + r * n + (c % n));
		const lost = wrinkles(
			ids.map((i) => rest[i]),
			at.map(([c, r]) => [c * spacingM, r * spacingM]),
			at.flatMap(([c, r], i) =>
				c && r
					? [
							[i - cells - 1, i - 1, i - cells],
							[i - cells, i - 1, i],
						]
					: [],
			),
		);
		return { geometry, across, n, start, ids, lost };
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
	// A brass eyelet holds each cord, set into the hem.
	const brass = new T.MeshStandardMaterial({
		color: 0xa98a4a,
		metalness: 1,
		roughness: 0.42,
	});
	const eyelets = pins.map(() => {
		const ring = new T.Mesh(new T.TorusGeometry(0.0095, 0.0026, 8, 24), brass);
		ring.castShadow = true;
		group.add(ring);
		return ring;
	});
	const up = new T.Vector3(0, 1, 0),
		ahead = new T.Vector3(0, 0, 1);
	let ties: T.Vector3[] | undefined;
	return {
		mesh: group,
		update(positions: number[][]) {
			for (const { geometry, across, n, start, ids, lost } of panels) {
				const { position, squeeze, normal } = geometry.attributes;
				const small = lost(ids.map((i) => positions[i]));
				const cells = n + Number(closed),
					wide = across.length;
				// Five channels per vertex: position, then the lost length, which
				// spreads over the smooth sheet like the vertices do. Columns first,
				// then rows. Both passes blend four neighbours.
				const half = new Float32Array(rows * wide * 5);
				for (let i = 0; i < wide; i++)
					for (const [c, u] of across[i])
						for (let r = 0; r < rows; r++) {
							const p = positions[start + r * n + c],
								to = 5 * (r * wide + i),
								from = 2 * (r * cells + c);
							half[to] += u * p[0];
							half[to + 1] += u * p[1];
							half[to + 2] += u * p[2];
							half[to + 3] += u * small[from];
							half[to + 4] += u * small[from + 1];
						}
				const at = position.array.fill(0),
					slope = squeeze.array.fill(0);
				for (let j = 0; j < down.length; j++)
					for (const [r, v] of down[j])
						for (let i = 0; i < wide; i++) {
							const to = j * wide + i,
								from = 5 * (r * wide + i);
							at[3 * to] += v * half[from];
							at[3 * to + 1] += v * half[from + 1];
							at[3 * to + 2] += v * half[from + 2];
							slope[3 * to] += v * half[from + 3];
							slope[3 * to + 1] += v * half[from + 4];
						}
				// Normals from central differences. Both sides of the joining column
				// of a tube see the same neighbours, so they share one normal.
				for (let j = 0; j < down.length; j++)
					for (let i = 0; i < wide; i++) {
						const left = i ? i - 1 : closed ? wide - 2 : 0,
							right = i < wide - 1 ? i + 1 : closed ? 1 : i;
						const a = 3 * (j * wide + left),
							b = 3 * (j * wide + right),
							c = 3 * (Math.max(j - 1, 0) * wide + i),
							d = 3 * (Math.min(j + 1, down.length - 1) * wide + i);
						const x = at[b] - at[a],
							y = at[b + 1] - at[a + 1],
							z = at[b + 2] - at[a + 2],
							u = at[c] - at[d],
							v = at[c + 1] - at[d + 1],
							w = at[c + 2] - at[d + 2];
						const nx = y * w - z * v,
							ny = z * u - x * w,
							nz = x * v - y * u;
						const size = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
						normal.setXYZ(j * wide + i, nx / size, ny / size, nz / size);
					}
				// How far each point lies behind the mean of the cloth around it.
				const row = 3 * (wide + 1),
					sums = new Float64Array(row * (down.length + 1));
				for (let j = 0; j < down.length; j++)
					for (let i = 0; i < 3 * wide; i++) {
						const to = (j + 1) * row + i + 3;
						sums[to] =
							at[3 * j * wide + i] +
							sums[to - 3] +
							sums[to - row] -
							sums[to - row - 3];
					}
				const near = Math.round((hollowM * fine) / spacingM);
				for (let j = 0; j < down.length; j++)
					for (let i = 0; i < wide; i++) {
						// The window shrinks at an edge and stays centred.
						const w = Math.min(near, i, wide - 1 - i),
							h = Math.min(near, j, down.length - 1 - j);
						const a = (j - h) * row + 3 * (i - w),
							b = (j + h + 1) * row + 3 * (i - w),
							span = 3 * (2 * w + 1),
							count = (2 * w + 1) * (2 * h + 1),
							to = 3 * (j * wide + i);
						let behind = 0;
						for (let k = 0; k < 3; k++)
							behind +=
								((sums[b + span + k] -
									sums[b + k] -
									sums[a + span + k] +
									sums[a + k]) /
									count -
									at[to + k]) *
								normal.array[to + k];
						slope[to + 2] = behind / hollowM;
					}
				position.needsUpdate = squeeze.needsUpdate = normal.needsUpdate = true;
			}
			const at = pins.map((pin) => new T.Vector3(...positions[pin]));
			ties ??= at.map((p) => new T.Vector3(p.x * gathered, beamM, 0));
			for (const [i, { cord, wrap }] of cords.entries()) {
				// The eyelet sits 11 mm inside the hem, flat in the cloth.
				const panel = panels.filter((p) => p.start <= pins[i]).at(-1)!;
				const { position, normal } = panel.geometry.attributes;
				const from = pins[i] - panel.start,
					wide = panel.across.length;
				const k =
					Math.floor(from / panel.n) * fine * wide + (from % panel.n) * fine;
				const along = new T.Vector3()
					.fromBufferAttribute(position, k + wide)
					.sub(at[i])
					.setLength(0.011);
				at[i].add(along);
				eyelets[i].position.copy(at[i]);
				eyelets[i].quaternion.setFromUnitVectors(
					ahead,
					new T.Vector3().fromBufferAttribute(normal, k),
				);
				const line = ties[i].clone().sub(at[i]);
				cord.position.copy(at[i]).addScaledVector(line, 0.5);
				cord.scale.y = line.length() + 0.02;
				cord.quaternion.setFromUnitVectors(up, line.normalize());
				wrap.position.copy(ties[i]).setY(beamM + 0.055);
			}
		},
	};
}
