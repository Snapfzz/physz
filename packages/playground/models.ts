import * as T from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { asset, bitmap } from "./loading.ts";

export const file = (url: string) =>
	asset(url, async (blob) =>
		new GLTFLoader()
			.setMeshoptDecoder(MeshoptDecoder)
			.register((parser) => {
				// three.js would fetch these pictures from a blob URL.
				parser.loadImageSource = async (index: number) => {
					const { bufferView, mimeType: type } = parser.json.images[index];
					const bytes = await parser.getDependency("bufferView", bufferView);
					const map = new T.Texture(await bitmap(new Blob([bytes], { type })));
					map.needsUpdate = true;
					return map;
				};
				return { name: "pictures" };
			})
			.parseAsync(await blob.arrayBuffer(), ""),
	);
export async function model(url: string) {
	const root = (await file(url)).scene;
	for (const obj of [...root.children]) {
		if (!(obj instanceof T.Mesh)) root.remove(obj);
		else {
			obj.castShadow = true;
			obj.receiveShadow = true;
		}
	}
	return root;
}
export function trail(scene: T.Scene) {
	const points: T.Vector3[] = [];
	const line = new T.Line(
		new T.BufferGeometry(),
		new T.LineBasicMaterial({ color: 0xffab26 }),
	);
	scene.add(line);
	return {
		line,
		reset() {
			points.length = 0;
			line.geometry.dispose();
			line.geometry = new T.BufferGeometry();
		},
		add(x: number, y: number) {
			points.push(new T.Vector3(x, y, 0));
			if (points.length > 600) points.shift();
			line.geometry.dispose();
			line.geometry = new T.BufferGeometry().setFromPoints(points);
		},
	};
}
