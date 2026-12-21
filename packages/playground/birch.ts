import * as T from "three";
// Attach petioles only where a retained triangle meets removed foliage.
export function splitCanopy(
	index: T.BufferAttribute,
	green: Uint8Array,
	position: T.BufferGeometry["attributes"][string],
) {
	const bark: number[] = [];
	const removed = new Set<number>();
	for (let i = 0; i < index.count; i += 3) {
		const a = index.getX(i),
			b = index.getX(i + 1),
			c = index.getX(i + 2);
		if (green[a] + green[b] + green[c] < 2) bark.push(a, b, c);
		else removed.add(a).add(b).add(c);
	}
	// Join UV seams by position while keeping the original textured indices.
	const points = new Map<string, number>();
	const parent = Int32Array.from(green, (_, i) => i);
	function root(i: number) {
		while (parent[i] !== i) {
			parent[i] = parent[parent[i]];
			i = parent[i];
		}
		return i;
	}
	if (!bark.length) throw Error("No shared birch attachment vertices");
	let base = bark[0];
	for (const i of bark) {
		const key = [position.getX(i), position.getY(i), position.getZ(i)].join(
			",",
		);
		const other = points.get(key);
		if (other === undefined) points.set(key, i);
		else parent[root(i)] = root(other);
		if (position.getY(i) < position.getY(base)) base = i;
	}
	for (let i = 0; i < bark.length; i += 3) {
		const first = root(bark[i]);
		parent[root(bark[i + 1])] = first;
		parent[root(bark[i + 2])] = first;
	}
	const trunk = root(base);
	const connected = bark.filter((i) => root(i) === trunk);
	const anchors = [...new Set(connected)].filter((i) => removed.has(i));
	if (!anchors.length) throw Error("No shared birch attachment vertices");
	return { bark: connected, anchors };
}

// Tripo baked foliage and bark into one texture. Sample at vertices before
// removing green faces, so adjacent islands in the UV atlas stay separate.
export function cutBirch(
	mesh: T.Mesh<T.BufferGeometry, T.MeshStandardMaterial>,
	transform: T.Matrix4,
) {
	const geometry = mesh.geometry;
	const { position, uv } = geometry.attributes;
	const texture = mesh.material.map!;
	const image = texture.image as ImageBitmap;
	const canvas = document.createElement("canvas");
	canvas.width = image.width;
	canvas.height = image.height;
	const ctx = canvas.getContext("2d")!;
	ctx.drawImage(image, 0, 0);
	const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
	const green = new Uint8Array(position.count);
	for (let i = 0; i < green.length; i++) {
		const x = Math.round(uv.getX(i) * (image.width - 1));
		const y = Math.round(uv.getY(i) * (image.height - 1));
		const k = 4 * (x + y * image.width);
		green[i] = Number(
			pixels[k + 1] > pixels[k] * 0.96 && pixels[k + 1] > pixels[k + 2] * 1.18,
		);
	}
	const { bark, anchors: indices } = splitCanopy(
		geometry.index!,
		green,
		position,
	);
	const anchors = indices.map((i) =>
		new T.Vector3().fromBufferAttribute(position, i).applyMatrix4(transform),
	);
	geometry.setIndex(bark);
	const blade = new T.BufferGeometry();
	blade.setAttribute(
		"position",
		new T.Float32BufferAttribute(
			[
				-0.012, 0, 0, 0.012, 0, 0, -0.012, 0.22, 0, 0.012, 0.22, 0, -0.31, 0.42,
				0.08, 0, 0.42, 0, 0.31, 0.42, 0.08, -0.2, 0.72, 0.04, 0, 0.72, -0.01,
				0.2, 0.72, 0.04, 0, 1, -0.14,
			],
			3,
		),
	);
	blade.setIndex([
		0, 1, 2, 2, 1, 3, 2, 3, 5, 2, 5, 4, 3, 6, 5, 4, 5, 7, 5, 8, 7, 5, 6, 8, 6,
		9, 8, 7, 8, 10, 8, 9, 10,
	]);
	blade.computeVertexNormals();
	const uvBlade = [];
	const vertices = blade.attributes.position;
	for (let i = 0; i < vertices.count; i++)
		uvBlade.push(vertices.getX(i) + 0.5, vertices.getY(i));
	blade.setAttribute("uv", new T.Float32BufferAttribute(uvBlade, 2));
	const veins = document.createElement("canvas");
	veins.width = veins.height = 512;
	const pen = veins.getContext("2d")!;
	const shade = pen.createLinearGradient(0, 0, 512, 0);
	shade.addColorStop(0, "#a2b581");
	shade.addColorStop(0.5, "#ebf7db");
	shade.addColorStop(1, "#a2b581");
	pen.fillStyle = shade;
	pen.fillRect(0, 0, 512, 512);
	pen.lineCap = "round";
	function vein(x: number, y: number, u: number, v: number, width: number) {
		pen.beginPath();
		pen.moveTo(x, y);
		pen.quadraticCurveTo((x + u) / 2, y + (v - y) * 0.35, u, v);
		pen.strokeStyle = "#50643588";
		pen.lineWidth = width + 1;
		pen.stroke();
		pen.strokeStyle = "#faffbe";
		pen.lineWidth = width;
		pen.stroke();
	}
	for (const side of [-1, 1])
		for (let i = 0; i < 9; i++) {
			const y = 390 - i * 37,
				span = side * (180 - i * 15);
			vein(256, y, 256 + span, y - 108, 2.5 - i * 0.18);
			for (let j = 1; j < 7; j++) {
				const t = j / 7;
				vein(
					256 + span * t,
					y - 108 * t * (0.7 + 0.3 * t),
					256 + span * (t + 0.12),
					y - 108 * t - 40,
					0.85,
				);
			}
		}
	vein(256, 511, 256, 15, 5);
	const map = new T.CanvasTexture(veins);
	map.colorSpace = T.SRGBColorSpace;
	const material = new T.MeshStandardMaterial({
		side: T.DoubleSide,
		map,
		bumpMap: map,
		bumpScale: 0.0004,
		roughness: 0.46,
		emissive: 0x132304,
	});
	const leaves = new T.InstancedMesh(blade, material, anchors.length * 6);
	material.onBeforeCompile = (shader) => {
		shader.fragmentShader = shader.fragmentShader
			.replace(
				"#include <color_fragment>",
				`#include <color_fragment>
if (!gl_FrontFacing) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.43,0.54,0.27),0.43);
float rib=texture2D(map,vMapUv).g;
diffuseColor.rgb+=vec3(0.26,0.26,0.08)*smoothstep(0.935,1.0,rib);`,
			)
			.replace(
				"#include <roughnessmap_fragment>",
				`#include <roughnessmap_fragment>
if(!gl_FrontFacing) roughnessFactor=0.96;`,
			);
	};
	leaves.count = 0;
	leaves.castShadow = leaves.receiveShadow = true;
	const leaf = new T.Object3D();
	function plant(matrix: T.Matrix4) {
		for (const [i, p] of anchors.entries()) {
			leaf.position.copy(p);
			leaf.rotation.set(Math.sin(i * 17) * 1.25, i * 2.4, i * 3.71);
			leaf.scale.setScalar(0.021 + 0.006 * Math.sin(i * 31));
			leaf.updateMatrix();
			leaves.setMatrixAt(leaves.count, leaf.matrix.premultiply(matrix));
			leaves.setColorAt(
				leaves.count++,
				new T.Color([0x649132, 0x769c34, 0x466d20, 0x97b540][i % 4]),
			);
		}
	}
	return { leaves, plant };
}
