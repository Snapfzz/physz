import * as T from "three";
import { advanceGuidedBed } from "../packages/playground/guided-bed.ts";

export function guidedScene() {
	const packed = [1, 1, 4, 1000, 9.81, 120];
	const columns = Array.from({ length: 9 }, (_, i) => {
		const spheres = i === 2 || i === 6 ? [new T.Object3D()] : [];
		packed.push(2, 0, spheres.length);
		if (spheres.length) packed.push(0.5, 2.5, 0.5, 0.2, 80, 0);
		return { surface: new T.Object3D(), spheres };
	});
	const bedState = new Float64Array(packed);
	return { packed, columns, bedState };
}

export function guidedTrace() {
	const { columns, bedState } = guidedScene();
	const trace: number[] = [];
	for (let tick = 0; tick < 240; tick++) {
		trace.push(...advanceGuidedBed(bedState, columns));
		for (const { surface, spheres } of columns) {
			trace.push(surface.position.y);
			for (const sphere of spheres) trace.push(...sphere.position.toArray());
		}
	}
	return trace;
}

export function guidedPixels() {
	const { columns, bedState } = guidedScene();
	const renderer = new T.WebGLRenderer();
	renderer.setSize(1800, 600);
	const gl = renderer.getContext();
	const scene = new T.Scene();
	const camera = new T.OrthographicCamera(0, 9, 3, 0, 0.1, 10);
	camera.position.z = 5;
	const water = new T.Mesh(
		new T.PlaneGeometry(1, 3).translate(0.5, -1.5, 0),
		new T.MeshBasicMaterial({ color: 0x0000ff }),
	);
	const ball = new T.Mesh(
		new T.SphereGeometry(0.2),
		new T.MeshBasicMaterial({ color: 0xff0000 }),
	);
	for (const [i, { surface, spheres }] of columns.entries()) {
		const cell = new T.Group();
		cell.position.x = i;
		scene.add(cell);
		cell.add(surface, ...spheres);
		surface.add(water.clone());
		for (const sphere of spheres) sphere.add(ball.clone());
	}
	const pixels = new Uint8Array(600 * 4);
	function top(x: number, channel: number) {
		gl.readPixels(x, 0, 1, 600, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
		for (let y = 599; y >= 0; y--)
			if (pixels[4 * y + channel] > 200) return y + 1;
		throw Error("Missing rendered column");
	}
	const samples = [];
	try {
		for (let tick = 1; tick <= 240; tick++) {
			const frame = advanceGuidedBed(bedState, columns);
			if (![1, 40, 60, 240].includes(tick)) continue;
			renderer.render(scene, camera);
			const level = top(570, 2);
			const height = top(500, 0);
			if (
				Math.abs(level - frame[12] * 200) > 1 ||
				Math.abs(height - (frame[14] + frame[16]) * 200) > 1
			)
				throw Error("Raster position differs from WASM");
			samples.push([level, height]);
		}
		return samples;
	} finally {
		for (const mesh of [water, ball]) {
			mesh.geometry.dispose();
			mesh.material.dispose();
		}
		renderer.dispose();
	}
}
