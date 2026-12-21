import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { Sky } from "three/addons/objects/Sky.js";
import { Water } from "three/addons/objects/Water.js";
import { cutBirch } from "./birch.ts";

export function valley(
	scene: T.Scene,
	part: (key: string) => T.BufferGeometry,
	tree: T.Group | null,
) {
	let seed = 125;
	const rand = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const noise = new ImprovedNoise();
	const sun = new T.Vector3(-0.65, 0.27, -1).normalize();
	const sky = new Sky();
	sky.scale.setScalar(1400);
	const skyU = sky.material.uniforms;
	skyU.sunPosition.value.copy(sun);
	skyU.turbidity.value = 2;
	skyU.rayleigh.value = 1.6;
	scene.add(sky);
	scene.fog = new T.FogExp2(0xb4c8d3, 0.016);
	const key = new T.DirectionalLight(0xffdda3, 3.4);
	key.position.copy(sun).multiplyScalar(28);
	key.castShadow = true;
	key.shadow.mapSize.set(1536, 1536);
	Object.assign(key.shadow.camera, {
		left: -11,
		right: 11,
		top: 11,
		bottom: -11,
		near: 1,
		far: 55,
	});
	key.shadow.normalBias = 0.012;
	scene.add(key, new T.HemisphereLight(0xddefff, 0x997056, 1.55));
	const normals = new Uint8Array(128 * 128 * 4);
	const tex = new T.DataTexture(normals, 128, 128);
	tex.generateMipmaps = true;
	tex.minFilter = T.LinearMipmapLinearFilter;
	tex.wrapS = tex.wrapT = T.RepeatWrapping;
	tex.magFilter = T.LinearFilter;
	tex.needsUpdate = true;
	const lake = new Water(part("water").rotateX(Math.PI / 2), {
		textureWidth: 512,
		textureHeight: 512,
		waterNormals: tex,
		sunDirection: sun,
		sunColor: 0xffead2,
		waterColor: 0x07525b,
		distortionScale: 0.65,
		alpha: 1,
	});
	lake.rotation.x = -Math.PI / 2;
	lake.material.transparent = true;
	// Texels store signed PhysZ slopes. Sample at cell centres in world metres.
	// Schlick normal-incidence reflectance for air and freshwater (n = 1.333).
	const shader = lake.material.fragmentShader
		.replace("float rf0 = 0.3;", "float rf0 = 0.02037;")
		.replace(
			"sunColor * diffuseLight * 0.3 + scatter",
			"waterColor * (0.35 + diffuseLight)",
		);
	const start = shader.indexOf("vec4 noise = getNoise(");
	const end = shader.indexOf(
		";",
		shader.indexOf("vec3 surfaceNormal =", start),
	);
	if (start < 0 || end < start)
		throw Error("Incompatible Three.js Water shader");
	lake.material.fragmentShader =
		shader.slice(0, start) +
		`vec2 slope = (texture2D(normalSampler,worldPosition.xz/6.0+0.5/128.0).rg*255.0-128.0)/256.0;
vec3 surfaceNormal=normalize(vec3(-slope.x,1.0,-slope.y))` +
		shader.slice(end);
	scene.add(lake);
	const terrain = part("ridge");
	const levels = new Map<number, number>();
	const keyAt = (x: number, z: number) => Math.round(x) * 512 + Math.round(z);
	function height(x: number, z: number) {
		return levels.get(keyAt(x, z)) ?? 0;
	}
	const pos = terrain.attributes.position,
		colors = [];
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i),
			z = pos.getZ(i),
			r = Math.hypot(x, z),
			shore = z + 4 + Math.sin(x * 0.73) * 0.45 + Math.cos(x * 2) * 0.12,
			h =
				pos.getY(i) < -1.4
					? -4
					: r < 27
						? Math.max(-3, Math.min(0, shore, 14 - r) * 0.52) *
							Math.min(1, (27 - r) / 4)
						: pos.getY(i) * 0.52;
		levels.set(keyAt(x, z), Math.max(h, levels.get(keyAt(x, z)) ?? -4));
		pos.setY(i, h);
		const c = new T.Color(
			h > 13 + noise.noise(x * 0.11, z * 0.11, 2) * 12
				? 0xe6edf3
				: h > 4
					? 0x746f68
					: h > 0
						? 0x445335
						: 0x99805b,
		);
		colors.push(...c.multiplyScalar(0.71 + rand() * 0.44).toArray());
	}
	terrain.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
	const uv = new Float32Array(pos.count * 2);
	for (let i = 0; i < pos.count; i++) {
		uv[i * 2] = pos.getX(i) / 320;
		uv[i * 2 + 1] = pos.getZ(i) / 320;
	}
	terrain.setAttribute("uv", new T.BufferAttribute(uv, 2));
	terrain.computeVertexNormals();
	const grit = new Uint8Array(512 * 512 * 4);
	for (let i = 0; i < 512 * 512; i++) {
		const x = i % 512,
			z = Math.floor(i / 512);
		const n =
			155 +
			65 * noise.noise(x / 42, z / 42, 0) +
			50 * noise.noise(x / 9, z / 9, 1) +
			80 * (rand() - 0.5);
		grit.set([n, n, n, 255], i * 4);
	}
	const soil = new T.DataTexture(grit, 512, 512);
	soil.wrapS = soil.wrapT = T.RepeatWrapping;
	soil.repeat.set(96, 96);
	soil.magFilter = T.LinearFilter;
	soil.minFilter = T.LinearMipmapLinearFilter;
	soil.generateMipmaps = true;
	soil.needsUpdate = true;
	const ground = new T.Mesh(
		terrain,
		new T.MeshStandardMaterial({
			vertexColors: true,
			map: soil,
			bumpMap: soil,
			bumpScale: 0.02,
		}),
	);
	ground.receiveShadow = true;
	scene.add(ground);
	const dummy = new T.Object3D();
	const canopy = document.createElement("canvas");
	canopy.width = canopy.height = 512;
	const ctx = canopy.getContext("2d")!;
	for (let i = 0; i < 6800; i++) {
		const x = rand() * 512,
			y = rand() * 512;
		const shade = 75 + rand() * 135 + 45 * noise.noise(x * 0.024, y * 0.024, 4);
		ctx.fillStyle = "rgb(" + shade + "," + shade + "," + shade + ")";
		ctx.beginPath();
		ctx.ellipse(
			x,
			y,
			6 + rand() * 7,
			2 + rand() * 3,
			rand() * Math.PI,
			0,
			2 * Math.PI,
		);
		ctx.fill();
	}
	const foliage = new T.CanvasTexture(canopy);
	foliage.wrapS = foliage.wrapT = T.RepeatWrapping;
	function scatter(geo: T.BufferGeometry, count: number, leafy = false) {
		if (leafy || count === 2700) {
			const a = geo.attributes.position,
				uv = [];
			for (let i = 0; i < a.count; i++) {
				const x = a.getX(i),
					y = a.getY(i),
					z = a.getZ(i);
				const n = noise.noise(x * 9, y * 9, z * 9);
				if (leafy)
					a.setXYZ(
						i,
						x + n * 0.04,
						y + noise.noise(z * 10, x * 10, y * 10) * 0.07,
						z + n * 0.05,
					);
				else
					a.setXYZ(
						i,
						x * (1 + n * 0.2),
						y * (1 + n * 0.22),
						z * (1 + n * 0.24),
					);
				uv.push(
					(x + z * 0.65) * (leafy ? 2 : 0.018),
					(y + z * 0.27) * (leafy ? 2 : 0.018),
				);
			}
			geo.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
			geo.computeVertexNormals();
		}
		const mesh = new T.InstancedMesh(
			geo,
			new T.MeshStandardMaterial({
				roughness: 0.95,
				side: T.DoubleSide,
				...(leafy
					? { map: foliage, alphaTest: 0.74 }
					: count === 2700
						? { map: soil, bumpMap: soil, bumpScale: 0.075 }
						: {}),
			}),
			count,
		);
		mesh.count = 0;
		mesh.castShadow = mesh.receiveShadow = true;
		scene.add(mesh);
		return (
			x: number,
			y: number,
			z: number,
			w: number,
			h: number,
			d: number,
			color: number,
			angle = 0,
			yaw = rand() * 6.28,
		) => {
			dummy.position.set(x, y, z);
			dummy.rotation.set(0, yaw, angle);
			dummy.scale.set(w, h, d);
			dummy.updateMatrix();
			mesh.setMatrixAt(mesh.count, dummy.matrix);
			mesh.setColorAt(
				mesh.count++,
				new T.Color(color).multiplyScalar(0.55 + 0.75 * rand()),
			);
		};
	}
	const reserved = (x: number, z: number) =>
		(Math.abs(x - 7.5) < 2.5 && Math.abs(z - 1) < 5.5) ||
		(Math.abs(x) < 5.15 && Math.abs(z - 2) < 0.85);
	const rock = scatter(part("rock"), 2700);
	for (let i = 0; i < 2600; i++) {
		const x = rand() * 22 - 11,
			z = rand() * 13 - 5;
		const r = 0.018 + rand() ** 5 * (z < -2.6 ? 0.58 : 0.078);
		if (!reserved(x, z))
			rock(x, height(x, z), z, r, r * 0.7, r * 0.75, 0x776e60);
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
	const wood = scatter(part("branches"), 950);
	const leaves = scatter(part("crown"), 950, true);
	const sprig = scatter(part("sprig"), 950 * 96, true);
	const tips = part("crown").attributes.position;
	for (let i = tree ? 6 : 0; i < 930; i++) {
		const a = rand() * 6.28,
			r = 25 + rand() * 42;
		const x =
			i < 22
				? (i % 2 ? 1 : -1) * (4.9 + rand() * 6)
				: Math.round(r * Math.cos(a));
		const z = i < 22 ? rand() * 10 - 3 : Math.round(r * Math.sin(a));
		const y = height(x, z);
		if (reserved(x, z) || y < -0.05 || y > 8) continue;
		const h = 2 + rand() * 4.3,
			w = h * (0.64 + 0.5 * rand()),
			yaw = rand() * 6.28;
		const tone = [0x668037, 0x46682b, 0x43643b, 0x768738, 0x87914e][i % 5];
		wood(x, y, z, w, h, w, 0x574230, 0, yaw);
		leaves(x, y, z, w, h, w, tone, 0, yaw);
		for (let j = 0; j < (r < 34 || i < 22 ? 96 : 28); j++) {
			const v = Math.floor(rand() * tips.count);
			const u = tips.getX(v) * w,
				d = tips.getZ(v) * w;
			sprig(
				x + u * Math.cos(yaw) + d * Math.sin(yaw),
				y + tips.getY(v) * h,
				z + d * Math.cos(yaw) - u * Math.sin(yaw),
				w,
				h,
				w,
				tone,
				rand() - 0.5,
			);
		}
	}
	const grass = scatter(part("blade"), 19000);
	for (let i = 0; i < 18500; i++) {
		const x = rand() * 18 - 9,
			z = rand() * 12 - 4;
		if (reserved(x, z)) continue;
		if (Math.abs(x) < 3.9 && z < 3 && z > -2.1) continue;
		const h = 0.06 + 0.29 * rand();
		grass(
			x,
			height(x, z) + h * 0.35,
			z,
			0.014,
			h,
			0.014,
			rand() < 0.6 ? 0x807532 : 0x697636,
			rand() - 0.5,
		);
	}
	function object(
		g: T.BufferGeometry,
		color: number,
		x: number,
		y: number,
		z: number,
	) {
		const m = new T.Mesh(
			g,
			new T.MeshStandardMaterial({ color, roughness: 0.8 }),
		);
		m.position.set(x, y, z);
		m.castShadow = m.receiveShadow = true;
		scene.add(m);
		return m;
	}
	const bark = soil.clone();
	bark.repeat.set(2, 0.08);
	const beam = (x: number, y: number, z: number, w: number, h: number) => {
		const g = part("timber");
		const a = g.attributes.position,
			uv = [];
		for (let i = 0; i < a.count; i++) uv.push(a.getX(i) + a.getZ(i), a.getY(i));
		g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
		const piece = object(g.scale(w, h, 0.085), 0xaf8056, x, y, z);
		piece.material.map = piece.material.bumpMap = bark;
		piece.material.bumpScale = 0.004;
		return piece;
	};
	for (const x of [-2.9, -1.3]) beam(x, 0.9, 0, 0.08, 1.8);
	beam(-2.1, 1.8, 0, 1.78, 0.09);
	beam(3, 1.17, 0, 0.11, 2.34);
	beam(2.47, 2.31, 0, 1.2, 0.12);
	const trackBody = part("track").scale(1.25, 2, 1);
	const sand = object(trackBody, 0xceab77, 0, 0, 2);
	const strip = sandSurface(trackBody);
	sand.position.y = strip.origin.y - strip.height;
	const track = soil.clone();
	track.repeat.set(4, 1);
	sand.material.map = track;
	sand.material.bumpMap = track;
	sand.material.bumpScale = 0.008;
	const top = new T.Mesh(strip.geometry, sand.material.clone());
	top.material.vertexColors = true;
	top.position.y = strip.height;
	top.receiveShadow = true;
	sand.add(top);
	for (let i = 0; i < 16; i++) beam(-3.75 + 0.5 * i, 0.021, 2.56, 0.034, 0.01);
	for (let i = 0; i < 15; i++) {
		const a = (i * 2 * Math.PI) / 15;
		rock(
			0.55 * Math.cos(a),
			0.085,
			0.55 * Math.sin(a),
			0.13 + rand() * 0.06,
			0.12 + rand() * 0.08,
			0.13 + rand() * 0.06,
			0x474138,
		);
	}
	for (let i = 0; i < 6; i++) {
		const log = object(part("logwood"), 0x3b251b, 0, 0.08 + i * 0.046, 0);
		log.rotation.set(Math.PI / 2, i * 1.4, 0, "YXZ");
	}
	const light = new T.PointLight(0xff740f, 8, 4);
	light.position.y = 0.58;
	scene.add(light);
	const fire = new T.Group();
	scene.add(fire);
	for (let i = 0; i < 21; i++) {
		const flame = new T.Mesh(
			part("flame"),
			new T.MeshBasicMaterial({
				color: i % 3 ? 0xff6d09 : 0xffd52c,
				transparent: true,
				opacity: 0.28,
				blending: T.AdditiveBlending,
				depthWrite: false,
			}),
		);
		const vertices = flame.geometry.attributes.position;
		for (let j = 0; j < vertices.count; j++)
			vertices.setX(
				j,
				vertices.getX(j) + 0.036 * Math.sin(vertices.getY(j) * 40 + i),
			);
		flame.position.set((rand() - 0.5) * 0.54, 0.36, (rand() - 0.5) * 0.54);
		fire.add(flame);
	}
	for (const x of [-0.36, 0.36]) beam(x, 0.67, 0, 0.036, 1.34);
	beam(0, 1.32, 0, 0.76, 0.035);
	beam(0, 1.215, 0, 0.016, 0.21);
	const pot = object(part("kettle"), 0x333b40, 0, 0.84, 0);
	for (const id of ["handle", "spout"]) object(part(id), 0x34332f, 0, 0.84, 0);
	pot.material.metalness = 0.55;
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
	const plot = new T.PlaneGeometry(4.5, 10.5, 9, 21).rotateX(-Math.PI / 2);
	const tint = new T.BufferAttribute(
		new Float32Array(plot.attributes.position.count * 4),
		4,
	);
	const uvPlot = plot.attributes.uv;
	for (let i = 0; i < uvPlot.count; i++) {
		uvPlot.setXY(
			i,
			(plot.attributes.position.getX(i) + 7.5) / 320,
			(plot.attributes.position.getZ(i) + 1) / 320,
		);
	}
	const sheet = plot.clone();
	const opacity = new T.BufferAttribute(new Float32Array(tint.count * 4), 4);
	sheet.setAttribute("color", opacity);
	const filmMesh = new T.Mesh(
		sheet,
		new T.MeshStandardMaterial({
			transparent: true,
			vertexColors: true,
			depthWrite: false,
			roughness: 0.15,
			polygonOffset: true,
			polygonOffsetFactor: -1,
			polygonOffsetUnits: -1,
		}),
	);
	filmMesh.receiveShadow = true;
	plot.setAttribute("color", tint);
	const patch = new T.Mesh(plot, ground.material.clone());
	patch.material.transparent = true;
	filmMesh.renderOrder = 1;
	patch.position.set(7.5, 0, 1);
	patch.receiveShadow = true;
	patch.add(filmMesh);
	scene.add(patch);
	const dry = new T.Color(0x99805b);
	const damp = new T.Color(0x53412e);
	const color = new T.Color();
	return {
		waterSlopes(field: Float64Array) {
			for (let i = 0; i < field.length / 3; i++) {
				for (let j = 0; j < 2; j++)
					normals[4 * i + j] = T.MathUtils.clamp(
						Math.round(128 + 256 * field[3 * i + j + 1]),
						0,
						255,
					);
			}
			tex.needsUpdate = true;
		},
		wetGround(cells: number[]) {
			const pos = plot.attributes.position;
			filmMesh.visible = false;
			for (let i = 0; i < pos.count; i++) {
				const row = Math.floor(i / 10),
					col = i % 10;
				// Outer ring joins the half-cell margins to the surrounding terrain.
				const edge = row === 0 || row === 21 || col === 0 || col === 9;
				const k =
					3 *
					((20 - T.MathUtils.clamp(row, 1, 20)) * 8 +
						T.MathUtils.clamp(col, 1, 8) -
						1);
				const film = cells[k + 1] / 0.25;
				// Display response only. Keep the measured sheet height in metres.
				const sheen = Math.sqrt(Math.min(1, film / 0.001));
				const saturation = cells[k + 2] / (0.25 * 0.002 * 0.4);
				pos.setY(i, edge ? 0.001 : cells[k]);
				sheet.attributes.position.setY(i, edge ? 0.001 : cells[k] + film);
				if (!edge && film > 0) filmMesh.visible = true;
				opacity.setXYZW(i, 0.14, 0.19, 0.19, edge ? 0 : 0.55 * sheen);
				color.copy(dry).lerp(damp, Math.min(1, Math.sqrt(saturation)));
				color.multiplyScalar(1 - 0.65 * sheen);
				tint.setXYZW(i, color.r, color.g, color.b, edge ? 0 : 1);
			}
			pos.needsUpdate = tint.needsUpdate = true;
			plot.computeVertexNormals();
			plot.computeBoundingSphere();
			if (filmMesh.visible) {
				sheet.attributes.position.needsUpdate = opacity.needsUpdate = true;
				sheet.computeVertexNormals();
				sheet.computeBoundingSphere();
			}
		},
		lake,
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
		sky,
		animate(t: number, watts: number, wind: number) {
			light.intensity = watts * 0.003;
			fire.visible = watts > 0;
			for (const [i, f] of fire.children.entries()) {
				f.scale.y =
					((1.9 + Math.sin(t * 11 + i * 7) + 0.5 * Math.sin(t * 23 + i)) *
						watts) /
					2800;
				f.position.y = 0.26 + 0.075 * f.scale.y;
				f.rotation.x = wind * 0.1 + Math.sin(t * 9 + i) * 0.16;
			}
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
