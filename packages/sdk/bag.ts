import { initSync, SuspendedBag } from "./bagbridge.js";
import { bytes } from "./bagbytes.js";

initSync({ module: Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)) });

export const createBag: (
	mass: number,
	spring?: number,
	damping?: number,
) => {
	strike(impulse: number, height: number, offset: number): void;
	displacement(x: number, y: number, z: number): number;
	elapse(seconds: number): Float64Array;
	free(): void;
} = SuspendedBag.create;

// Physical pendulum about the swivel, axial torsion and a damped local compression mode.
export function suspendedBag(
	massKg: number,
	spring?: number,
	damping?: number,
) {
	let raw: ReturnType<typeof createBag>;
	try {
		raw = createBag(massKg, spring, damping);
	} catch (error) {
		throw RangeError(String(error));
	}
	let disposed = false;
	return {
		strike(impulseNs: number, belowPivotM: number, offsetM: number) {
			try {
				raw.strike(impulseNs, belowPivotM, offsetM);
			} catch (error) {
				throw RangeError(String(error));
			}
		},
		displacement(x: number, y: number, z: number) {
			return raw.displacement(x, y, z);
		},
		advance(dt: number) {
			let state: Float64Array;
			try {
				state = raw.elapse(dt);
			} catch (error) {
				throw typeof error === "string" ? RangeError(error) : error;
			}
			const [angle, twist, dent, peak, x, y, height, offset] = state;
			return { angle, twist, dent, peak, x, y, height, offset };
		},
		dispose() {
			if (!disposed) raw.free();
			disposed = true;
		},
	};
}
