// Runs in Chrome under bake.ts. Presentation assets only.
import * as T from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Picture } from "./bake-trees.ts";

const renderer = new T.WebGLRenderer({ preserveDrawingBuffer: true });
renderer.outputColorSpace = T.LinearSRGBColorSpace;
async function put(name: string, body: Blob | ArrayBuffer) {
	const response = await fetch("/" + name, { method: "PUT", body });
	if (!response.ok) throw Error("Cannot store " + name);
	const size = body instanceof Blob ? body.size : body.byteLength;
	console.log(name, (size / 1e6).toFixed(2) + " MB");
}
async function encode(
	name: string,
	canvas: HTMLCanvasElement,
	quality: number,
) {
	const type = name.endsWith("webp") ? "image/webp" : "image/jpeg";
	const blob = await new Promise<Blob | null>((done) =>
		canvas.toBlob(done, type, quality),
	);
	await put(name, blob!);
}
function sheet(width: number, height: number) {
	const canvas = document.createElement("canvas");
	canvas.width = width;
	canvas.height = height;
	return [canvas, canvas.getContext("2d")!] as const;
}
const image = async (url: string) =>
	createImageBitmap(await (await fetch(url)).blob());

async function skies(list: Record<string, [string, (readonly number[])?]>) {
	for (const [name, [id, window]] of Object.entries(list)) {
		await put(`${name}.hdr`, await (await fetch(`${id}/1k.hdr`)).arrayBuffer());
		if (!window) continue;
		const map = await new HDRLoader()
			.setDataType(T.FloatType)
			.loadAsync(`${id}/8k.hdr`);
		const { data, width, height } = map.image as unknown as {
			data: Float32Array;
			width: number;
			height: number;
		};
		const [left, right] = window.slice(0, 2).map((v) => Math.round(v * width));
		const [top, bottom] = window.slice(2).map((v) => Math.round(v * height));
		// L / (1 + L) keeps the glow around lamps recoverable after 8-bit
		// compression.
		const [canvas, ctx] = sheet(right - left, bottom - top);
		const pixels = ctx.createImageData(canvas.width, canvas.height);
		for (let i = 0; i < canvas.width * canvas.height; i++) {
			const from =
				(top + Math.floor(i / canvas.width)) * width +
				left +
				(i % canvas.width);
			for (let k = 0; k < 3; k++) {
				const v = data[4 * from + k];
				pixels.data[4 * i + k] = 255 * (v / (1 + v)) ** (1 / 2.2) + 0.5;
			}
			pixels.data[4 * i + 3] = 255;
		}
		ctx.putImageData(pixels, 0, 0);
		await encode(`${name}.webp`, canvas, 0.96);
	}
}

async function surfaces(list: Record<string, [string, string, number]>) {
	for (const [name, [id, , size]] of Object.entries(list)) {
		const [color, normal, rough] = await Promise.all(
			["Diffuse", "nor_gl", "Rough"].map((m) => image(id + "/" + m + ".jpg")),
		);
		const [canvas, ctx] = sheet(size, size);
		ctx.drawImage(color, 0, 0, size, size);
		await encode(name + "-color.webp", canvas, 0.84);
		// Normal x and y with roughness in blue. The shader restores z.
		ctx.drawImage(rough, 0, 0, size, size);
		const r = ctx.getImageData(0, 0, size, size).data;
		ctx.drawImage(normal, 0, 0, size, size);
		const n = ctx.getImageData(0, 0, size, size);
		for (let i = 0; i < r.length; i += 4) n.data[i + 2] = r[i];
		ctx.putImageData(n, 0, 0);
		await encode(name + "-detail.webp", canvas, 0.88);
	}
}

async function load(id: string) {
	const root = (await new GLTFLoader().loadAsync(id + "/model.gltf")).scene;
	root.updateMatrixWorld(true);
	const meshes: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[] = [];
	root.traverse((o) => {
		if (o instanceof T.Mesh) meshes.push(o);
	});
	return { root, meshes };
}

/** Far pictures. A row of cells holds trees of a scan, each named by its place in it. */
async function trees(list: Record<string, [string, number][][]>) {
	for (const [name, rows] of Object.entries(list)) await portraits(name, rows);
}
async function portraits(name: string, rows: [string, number][][]) {
	const width = 4096,
		rowsAt = [0, 1024, 2432];
	const sum = new Float32Array(width * 2432 * 6);
	const depth = new Float32Array(width * 2432);
	const metres = new Float32Array(width * 2432);
	const over = 3;
	const scans = new Map<string, { root: T.Object3D; alphaMap: T.Texture }>();
	for (const id of new Set(rows.flat().map(([id]) => id))) {
		const alphaMap = await new T.TextureLoader().loadAsync(id + "/alpha.jpg");
		alphaMap.flipY = false;
		alphaMap.generateMipmaps = false;
		alphaMap.minFilter = T.LinearFilter;
		scans.set(id, { root: (await load(id)).root, alphaMap });
	}
	for (const [row, views] of rows.entries()) {
		const cellH = rowsAt[row + 1] - rowsAt[row],
			cellW = Math.floor(width / views.length);
		for (const [cell, [id, variant]] of views.entries()) {
			const { root, alphaMap } = scans.get(id)!;
			const plant = root.children[variant];
			const box = new T.Box3().setFromObject(plant);
			const x = plant.getWorldPosition(new T.Vector3()).x;
			const half = Math.max(
				x - box.min.x,
				box.max.x - x,
				-box.min.z,
				box.max.z,
			);
			const tall = Math.max(box.max.y + 0.1, (2 * half * cellH) / cellW);
			const wide = (tall * cellW) / cellH;
			console.log(
				name,
				row,
				cell,
				id,
				variant,
				"metres",
				tall.toFixed(3),
				"top",
				box.max.y.toFixed(2),
			);
			const target = new T.WebGLRenderTarget(cellW * over, cellH * over, {
				colorSpace: T.NoColorSpace,
			});
			const camera = new T.OrthographicCamera(
				-wide / 2,
				wide / 2,
				tall,
				0,
				1,
				60,
			);
			const angle = cell * 1.9;
			camera.position.set(x + 30 * Math.sin(angle), 0, 30 * Math.cos(angle));
			camera.lookAt(x, 0, 0);
			const scene = new T.Scene();
			const buffers = [0, 1].map((pass) => {
				scene.clear();
				plant.traverse((o) => {
					if (!(o instanceof T.Mesh)) return;
					o.userData.source ??= o.material;
					const source = o.userData.source as T.MeshStandardMaterial;
					const leafy = /twig|leaves/.test(source.name);
					o.material = new T.ShaderMaterial({
						side: T.DoubleSide,
						uniforms: {
							map: { value: source.map },
							alphaMap: { value: alphaMap },
							axis: { value: x },
							look: {
								value: new T.Vector3(Math.sin(angle), 0, Math.cos(angle)),
							},
							tall: { value: box.max.y },
						},
						vertexShader:
							"varying vec2 vUv;varying vec3 n,p;void main(){vUv=uv;n=normalMatrix*normal;vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}",
						fragmentShader:
							"uniform sampler2D map,alphaMap;uniform vec3 look;uniform float axis,tall;varying vec2 vUv;varying vec3 n,p;void main(){" +
							(leafy ? "if(texture2D(alphaMap,vUv).g<.5)discard;" : "") +
							(pass
								? "vec3 m=normalize(gl_FrontFacing?n:-n);gl_FragColor=vec4(m.xy*.5+.5,.5+dot(p-vec3(axis,0.,0.),look)/10.,1.);"
								: // Outer twigs receive more skylight than the interior.
									"float r=length(p.xz-vec2(axis,0.))/(.16*tall*(1.06-p.y/tall)+.25);gl_FragColor=vec4(sqrt(texture2D(map,vUv).rgb*mix(.38,1.,smoothstep(.05,.8,r))),1.);") +
							"}",
					});
				});
				const parent = plant.parent!;
				scene.add(plant);
				renderer.setRenderTarget(target);
				renderer.setClearColor(0, 0);
				renderer.clear();
				renderer.render(scene, camera);
				parent.add(plant);
				parent.children.sort((a, b) => a.name.localeCompare(b.name));
				const pixels = new Uint8Array(4 * target.width * target.height);
				renderer.readRenderTargetPixels(
					target,
					0,
					0,
					target.width,
					target.height,
					pixels,
				);
				return pixels;
			});
			target.dispose();
			for (let y = 0; y < target.height; y++)
				for (let px = 0; px < target.width; px++) {
					const s = 4 * (y * target.width + px);
					if (!buffers[0][s + 3]) continue;
					const d =
						6 *
						((rowsAt[row] + cellH - 1 - Math.floor(y / over)) * width +
							cell * cellW +
							Math.floor(px / over));
					for (let k = 0; k < 3; k++)
						sum[d + k] += (buffers[0][s + k] / 255) ** 2;
					sum[d + 3] += buffers[1][s];
					sum[d + 4] += buffers[1][s + 1];
					sum[d + 5] += 1;
					depth[d / 6] += buffers[1][s + 2] / 25.5;
					metres[d / 6] = cellH / tall;
				}
		}
	}
	// Foliage recessed behind its neighbours receives less skylight. Compare
	// each depth with the mean depth of a box around it at three scales.
	const light = new Float32Array(width * 2432).fill(1);
	const area = (values: (i: number) => number) => {
		const table = new Float64Array((width + 1) * 2433);
		for (let y = 0; y < 2432; y++) {
			let line = 0;
			for (let x = 0; x < width; x++) {
				line += values(y * width + x);
				table[(y + 1) * (width + 1) + x + 1] =
					table[y * (width + 1) + x + 1] + line;
			}
		}
		return (x0: number, y0: number, x1: number, y1: number) =>
			table[y1 * (width + 1) + x1] -
			table[y0 * (width + 1) + x1] -
			table[y1 * (width + 1) + x0] +
			table[y0 * (width + 1) + x0];
	};
	const depths = area((i) => depth[i]),
		covers = area((i) => sum[6 * i + 5]);
	for (let y = 0; y < 2432; y++)
		for (let x = 0; x < width; x++) {
			const i = y * width + x,
				n = sum[6 * i + 5];
			if (!n) continue;
			for (const [size, gain] of [
				[0.06, 1.6],
				[0.22, 0.9],
				[0.8, 0.4],
			]) {
				const h = Math.max(1, Math.round(size * metres[i]));
				const box = [
					Math.max(0, x - h),
					Math.max(0, y - h),
					Math.min(width, x + h + 1),
					Math.min(2432, y + h + 1),
				] as const;
				const behind = depths(...box) / covers(...box) - depth[i] / n;
				light[i] *= T.MathUtils.clamp(1 - gain * behind, 0.35, 1.25);
			}
		}
	for (let i = 0; i < light.length; i++)
		for (let k = 0; k < 3; k++) sum[6 * i + k] *= light[i];
	const [canvas, ctx] = sheet(width, 2432);
	const color = ctx.createImageData(width, 2432),
		detail = ctx.createImageData(width, 2432);
	const mean = [0, 0, 0, 0];
	for (let i = 0; i < sum.length; i += 6) {
		for (let k = 0; k < 3; k++) mean[k] += sum[i + k];
		mean[3] += sum[i + 5];
	}
	// Spread colour past the outline so mipmaps cannot pick up a dark fringe.
	const filled = new Float32Array(width * 2432 * 3);
	const level = (x: number, y: number) => {
		for (const r of [0, 2, 6]) {
			let w = 0;
			const c = [0, 0, 0];
			for (let v = -r; v <= r; v += Math.max(1, r / 2))
				for (let u = -r; u <= r; u += Math.max(1, r / 2)) {
					const s = 6 * ((y + v) * width + x + u);
					if (!(sum[s + 5] > 0)) continue;
					w += sum[s + 5];
					for (let k = 0; k < 3; k++) c[k] += sum[s + k];
				}
			if (w) return c.map((v) => v / w);
		}
		return mean.slice(0, 3).map((v) => v / mean[3]);
	};
	for (let y = 0; y < 2432; y++)
		for (let x = 0; x < width; x++)
			filled.set(level(x, y), 3 * (y * width + x));
	for (let i = 0; i < width * 2432; i++) {
		const n = sum[6 * i + 5];
		for (let k = 0; k < 3; k++)
			color.data[4 * i + k] = 255 * filled[3 * i + k] ** (1 / 2.2);
		detail.data[4 * i] = n ? sum[6 * i + 3] / n : 128;
		detail.data[4 * i + 1] = n ? sum[6 * i + 4] / n : 128;
		detail.data[4 * i + 2] = (255 * n) / (over * over);
		color.data[4 * i + 3] = detail.data[4 * i + 3] = 255;
	}
	ctx.putImageData(color, 0, 0);
	await encode(name + "-color.webp", canvas, 0.82);
	ctx.putImageData(detail, 0, 0);
	await encode(name + "-detail.webp", canvas, 0.86);
}

/** Twigs and branches that bake-trees.ts laid flat, each seen from above its card. */
async function twigs({
	high,
	pictures,
	maps,
}: {
	high: number;
	pictures: Picture[];
	/** Colour, normals and outline of each scan. */
	maps: Record<string, [string, string, string]>;
}) {
	const [wide, over] = [2048, 4];
	const [color, paint] = sheet(wide, high),
		[detail, ink] = sheet(wide, high);
	ink.fillStyle = "rgb(128,128,0)";
	ink.fillRect(0, 0, wide, high);
	const load = async (url: string) => {
		const map = await new T.TextureLoader().loadAsync(url);
		map.flipY = false;
		map.wrapS = map.wrapT = T.RepeatWrapping;
		map.anisotropy = 8;
		return map;
	};
	const skins = new Map<string, T.Texture[]>();
	for (const [scan, urls] of Object.entries(maps))
		skins.set(scan, await Promise.all(urls.map(load)));
	for (const [map] of skins.values()) map!.colorSpace = T.SRGBColorSpace;
	for (const { scan, box, place, at, uv, index } of pictures) {
		const [map, bump, outline] = skins.get(scan)!;
		const geometry = new T.BufferGeometry();
		geometry.setAttribute("position", new T.Float32BufferAttribute(at, 3));
		geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
		geometry.setIndex(index);
		geometry.computeVertexNormals();
		const [x, y, w, h] = place;
		const target = new T.WebGLRenderTarget(w * over, h * over);
		// Two pixels stay free around each picture.
		const pad = [2, 2].map(
			(v, k) => (v * (box[2 + k]! - box[k]!)) / (place[2 + k]! - 4),
		);
		const camera = new T.OrthographicCamera(
			box[0] - pad[0]!,
			box[2] + pad[0]!,
			box[3] + pad[1]!,
			box[1] - pad[1]!,
			-9,
			9,
		);
		const [seen, normal] = [0, 1].map((pass) => {
			const mesh = new T.Mesh(
				geometry,
				new T.ShaderMaterial({
					side: T.DoubleSide,
					uniforms: {
						map: { value: map },
						bump: { value: bump },
						outline: { value: outline },
					},
					vertexShader:
						"varying vec2 vUv;varying vec3 n,p;void main(){vUv=uv;n=normal;p=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
					fragmentShader: `uniform sampler2D map,bump,outline;varying vec2 vUv;varying vec3 n,p;void main(){
if(texture2D(outline,vUv).g<.5)discard;
${
	pass
		? `vec3 m=normalize(n);m*=m.z<0.?-1.:1.;vec2 t=texture2D(bump,vUv).xy*2.-1.;
vec3 a=dFdx(p),b=dFdy(p);vec2 u=dFdx(vUv),v=dFdy(vUv);
vec3 q=normalize(a*v.y-b*u.y+1e-9),r=normalize(b*u.x-a*v.x+1e-9);
m=normalize(m+t.x*q-t.y*r);gl_FragColor=vec4(m*.5+.5,1.);`
		: "gl_FragColor=vec4(sqrt(texture2D(map,vUv).rgb),1.);"
}}`,
				}),
			);
			const scene = new T.Scene().add(mesh);
			renderer.setRenderTarget(target);
			renderer.setClearColor(0, 0);
			renderer.clear();
			renderer.render(scene, camera);
			const pixels = new Uint8Array(4 * target.width * target.height);
			renderer.readRenderTargetPixels(
				target,
				0,
				0,
				target.width,
				target.height,
				pixels,
			);
			return pixels;
		});
		target.dispose();
		const colors = paint.createImageData(w, h),
			details = ink.createImageData(w, h);
		for (let row = 0; row < h; row++)
			for (let c = 0; c < w; c++) {
				const sum = [0, 0, 0, 0, 0, 0];
				for (let k = 0; k < over * over; k++) {
					const from =
						4 *
						(((h - 1 - row) * over + Math.floor(k / over)) * w * over +
							c * over +
							(k % over));
					if (!seen![from + 3]) continue;
					sum[5]!++;
					for (let j = 0; j < 3; j++) sum[j]! += (seen![from + j]! / 255) ** 2;
					for (let j = 0; j < 2; j++) sum[3 + j]! += normal![from + j];
				}
				const to = 4 * (row * w + c),
					n = sum[5]!;
				for (let j = 0; j < 3; j++)
					colors.data[to + j] = n ? 255 * (sum[j]! / n) ** (1 / 2.2) : 0;
				colors.data[to + 3] = n ? 255 : 0;
				details.data[to] = n ? sum[3]! / n : 128;
				details.data[to + 1] = n ? sum[4]! / n : 128;
				details.data[to + 2] = (255 * n) / over ** 2;
				details.data[to + 3] = 255;
			}
		paint.putImageData(colors, x, y);
		ink.putImageData(details, x, y);
	}
	await encode("branches-detail.webp", detail, 0.88);
	await bleed(color, paint);
	await encode("branches-color.webp", color, 0.86);
}

/** Let colour go on past its outline, so small copies keep no dark fringe. */
async function bleed(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D) {
	const { width, height } = canvas;
	const whole = await createImageBitmap(canvas);
	ctx.globalCompositeOperation = "destination-over";
	for (let part = 2; part <= 256; part *= 2) {
		const [small, brush] = sheet(width / part, height / part);
		brush.drawImage(whole, 0, 0, small.width, small.height);
		for (let k = 0; k < 6; k++) ctx.drawImage(small, 0, 0, width, height);
	}
	ctx.fillStyle = "#3f4c27";
	ctx.fillRect(0, 0, width, height);
	ctx.globalCompositeOperation = "source-over";
}

async function models(ids: string[]) {
	for (const [name, list] of [
		["rocks", ids.slice(0, 2)],
		["grass", ids.slice(2)],
	] as const) {
		const scene = new T.Scene();
		for (const id of list) {
			const { meshes } = await load(id);
			for (const mesh of meshes) {
				if (/tiny/.test(mesh.name)) continue;
				const { map, normalMap, roughnessMap } = mesh.material;
				for (const t of [map, normalMap, roughnessMap])
					if (t) t.userData.mimeType = "image/jpeg";
				const copy = new T.Mesh(
					mesh.geometry,
					new T.MeshStandardMaterial({ name: id, map, normalMap }),
				);
				copy.geometry.deleteAttribute("tangent");
				copy.name = mesh.name;
				scene.add(copy);
			}
			if (name === "grass") {
				const alpha = await image(id + "/alpha.jpg");
				const [canvas, ctx] = sheet(1024, 1024);
				ctx.drawImage(alpha, 0, 0, 1024, 1024);
				await encode("blades-alpha.webp", canvas, 0.8);
			}
		}
		const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
		await put(name + ".glb", glb as ArrayBuffer);
	}
}
/** A colour map whose alpha comes from the brightness of another picture. */
async function cutout(map: T.Texture, url: string, size: number) {
	const [canvas, ctx] = sheet(size, size);
	ctx.drawImage(await image(url), 0, 0, size, size);
	const outline = ctx.getImageData(0, 0, size, size).data;
	ctx.drawImage(map.image as CanvasImageSource, 0, 0, size, size);
	const picture = ctx.getImageData(0, 0, size, size);
	for (let i = 0; i < outline.length; i += 4) picture.data[i + 3] = outline[i];
	ctx.putImageData(picture, 0, 0);
	const made = new T.CanvasTexture(canvas);
	made.flipY = false;
	made.colorSpace = map.colorSpace;
	made.userData.mimeType = "image/png";
	return made;
}

/** Stem and leaves of a plant share one picture, so they become one mesh. */
function joined(meshes: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>[]) {
	const plants = new Map<unknown, typeof meshes>();
	for (const mesh of meshes) {
		// Parts of one plant hang together. Single plants hang on the scene.
		const key =
			mesh.parent instanceof T.Scene || !/LOD/.test(mesh.parent!.name)
				? mesh
				: mesh.parent;
		plants.set(key, [...(plants.get(key) ?? []), mesh]);
	}
	return [...plants.values()].map((parts) => {
		const { material, matrixWorld } = parts[0]!;
		const geometry = mergeGeometries(
			parts.map(({ geometry }) => {
				const g = geometry.clone();
				for (const name of Object.keys(g.attributes))
					if (!["position", "normal", "uv"].includes(name))
						g.deleteAttribute(name);
				return g;
			}),
		);
		return {
			geometry,
			material: parts.length > 1 ? meshes[0]!.material : material,
			matrixWorld,
		};
	});
}

/** Props in one file, one node each, on the ground around the origin. */
async function props(
	file: string,
	/** Plants keep the outline of their leaves in a file of its own. */
	plant: boolean,
	list: Record<string, [string, string, number]>,
) {
	const scene = new T.Scene();
	const shrink = (map: T.Texture | null, size: number, holes = false) => {
		if (!map) return null;
		const [canvas, ctx] = sheet(size, size);
		ctx.drawImage(map.image as CanvasImageSource, 0, 0, size, size);
		const small = new T.CanvasTexture(canvas);
		small.flipY = false;
		small.colorSpace = map.colorSpace;
		small.wrapS = small.wrapT = T.RepeatWrapping;
		small.userData.mimeType = holes ? "image/png" : "image/jpeg";
		return small;
	};
	for (const [name, [id, part, size]] of Object.entries(list)) {
		const { meshes } = await load(id);
		const kept = meshes.filter(
			({ name, parent }) =>
				new RegExp(part).test(name) ||
				(plant && new RegExp(part).test(parent!.name)),
		);
		const box = new T.Box3();
		for (const mesh of kept) box.expandByObject(mesh, true);
		const { min, max } = box;
		const home = new T.Matrix4().makeTranslation(
			-(min.x + max.x) / 2,
			-min.y,
			-(min.z + max.z) / 2,
		);
		const group = new T.Group();
		group.name = name;
		const skins = new Map<T.Material, T.MeshStandardMaterial>();
		const reach = max.clone().sub(min).length();
		for (const { geometry, material, matrixWorld } of plant
			? joined(kept)
			: kept) {
			let skin = skins.get(material);
			if (!skin) {
				skin = material.clone();
				skin.name = name;
				const holes = material.alphaTest > 0;
				skin.map = shrink(material.map, holes ? size / 2 : size, holes);
				// Some scans keep their outline in a file of its own.
				if (plant || id === "fern_02")
					skin.map = await cutout(material.map!, `${id}/alpha.jpg`, size);
				skin.transparent = false;
				skin.normalMap = shrink(material.normalMap, size);
				skin.roughnessMap = skin.metalnessMap = shrink(
					material.roughnessMap,
					size / 2,
				);
				skin.aoMap = null;
				skins.set(material, skin);
			}
			const g = geometry
				.clone()
				.applyMatrix4(home.clone().multiply(matrixWorld));
			for (const other of Object.keys(g.attributes))
				if (!["position", "normal", "uv"].includes(other))
					g.deleteAttribute(other);
			// 16 bits over the size of the prop are finer than a tenth of a millimetre.
			const { position, normal } = g.attributes;
			const small = new Int16Array(position.count * 3);
			const way = new Int8Array(position.count * 3);
			for (let i = 0; i < position.count; i++)
				for (let k = 0; k < 3; k++) {
					small[3 * i + k] = Math.round(
						(32767 * position.getComponent(i, k)) / reach,
					);
					way[3 * i + k] = Math.round(127 * normal.getComponent(i, k));
				}
			g.setAttribute("position", new T.BufferAttribute(small, 3, true));
			g.setAttribute("normal", new T.BufferAttribute(way, 3, true));
			const mesh = new T.Mesh(g, skin);
			mesh.scale.setScalar(reach);
			group.add(mesh);
		}
		scene.add(group);
	}
	const glb = await new GLTFExporter().parseAsync(scene, { binary: true });
	await put(file, glb as ArrayBuffer);
}
Object.assign(window, {
	bake: {
		skies,
		surfaces,
		trees,
		twigs,
		models,
		street: props.bind(null, "street.glb", false),
		woods: props.bind(null, "woods.glb", false),
		herbs: props.bind(null, "herbs.glb", true),
	},
});
