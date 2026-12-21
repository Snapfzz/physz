import type { Object3D } from "three";
import { guidedBedStep } from "../../dist/sdk/environment.js";

// Each surface and its spheres share a cell-local parent at the bed.
export function advanceGuidedBed(
	state: Float64Array,
	cells: { surface: Object3D; spheres: Object3D[] }[],
) {
	const frame = guidedBedStep(state);
	let end = 6;
	for (const cell of cells) {
		if (state[end + 2] !== cell.spheres.length)
			throw RangeError("Sphere count mismatch");
		end += 3 + 6 * cell.spheres.length;
	}
	if (end !== state.length) throw RangeError("Cell count mismatch");

	let i = 6;
	for (const { surface, spheres } of cells) {
		state[i] = frame[i - 2];
		state[i + 1] = frame[i - 1];
		surface.position.y = frame[i];
		i += 3;
		for (const sphere of spheres) {
			state[i + 1] = frame[i - 1];
			state[i + 5] = frame[i + 3];
			sphere.position.fromArray(state, i);
			i += 6;
		}
	}
	return frame;
}
