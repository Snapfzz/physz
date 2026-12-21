import { guidedBedStep } from "@snapfzz/physz/environment.js";
import type { Object3D } from "three";

// Each surface and its spheres share a cell-local parent at the bed.
export function simulateBed(state: Float64Array) {
	const frame = guidedBedStep(state);
	let i = 6;
	while (i < state.length) {
		state[i] = frame[i - 2];
		state[i + 1] = frame[i - 1];
		const count = state[i + 2];
		i += 3;
		for (let j = 0; j < count; j++, i += 6) {
			state[i + 1] = frame[i - 1];
			state[i + 5] = frame[i + 3];
		}
	}
	return frame;
}
export function advanceGuidedBed(
	state: Float64Array,
	cells: { surface: Object3D; spheres: Object3D[] }[],
) {
	let end = 6;
	for (const cell of cells) {
		if (state[end + 2] !== cell.spheres.length)
			throw RangeError("Sphere count mismatch");
		end += 3 + 6 * cell.spheres.length;
	}
	if (end !== state.length) throw RangeError("Cell count mismatch");

	const frame = simulateBed(state);
	presentBed(state, frame, cells);
	return frame;
}
export function presentBed(
	state: ArrayLike<number>,
	frame: ArrayLike<number>,
	cells: { surface: Object3D; spheres: Object3D[] }[],
) {
	let i = 6;
	for (const { surface, spheres } of cells) {
		surface.position.y = frame[i];
		i += 3;
		for (const sphere of spheres) {
			sphere.position.set(state[i], state[i + 1], state[i + 2]);
			i += 6;
		}
	}
}
