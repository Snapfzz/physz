import { Object3D } from "three";
import { advanceGuidedBed } from "../packages/playground/guided-bed.ts";

export function guidedScene() {
	const packed = [1, 1, 4, 1000, 9.81, 120];
	const columns = Array.from({ length: 9 }, (_, i) => {
		const spheres = i === 2 || i === 6 ? [new Object3D()] : [];
		packed.push(2, 0, spheres.length);
		if (spheres.length) packed.push(0.5, 2.5, 0.5, 0.2, 80, 0);
		return { surface: new Object3D(), spheres };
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
