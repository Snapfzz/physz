import { MathUtils } from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";

const { smoothstep } = MathUtils;
const noise = new ImprovedNoise();
/** What stands by the lake: the camp with its sand pit, or a cabin. */
export const site = { cabin: false };
/** Ground by the cabin that a hose can wet: x and z of its near left corner, its
 * cells and their size. */
export const plot = { x: -8, z: 11.4, columns: 64, rows: 50, cellM: 0.25 };
/** Still lake surface, m. */
export const shoreM = -0.25;
// Signed metres into the lake from its shore.
export const basin = (x: number, z: number) =>
	(1 - Math.hypot(x / 46, (z + 36) / 31.5)) * 31.5 +
	1.1 * noise.noise(x * 0.17, z * 0.17, 1) +
	0.35 * noise.noise(x * 0.8, z * 0.8, 3);
export const pit = (x: number, z: number) =>
	site.cabin ? 99 : Math.max(Math.abs(x) - 5, Math.abs(z - 2) - 0.65);
export const bare = (x: number, z: number) =>
	site.cabin
		? // The house, its porch and the path to it.
			Math.min(
				Math.max(Math.abs(x) - 3.7, Math.abs(z + 0.8) - 3.2),
				Math.max(Math.abs(x - 0.1 * z) - 0.7, Math.abs(z - 7) - 5),
			)
		: Math.max(Math.abs(x - 7.5) - 2, Math.abs(z - 1) - 5);
/** Ground and lake bed (m). The scene draws it and falling stones land on it. */
export function height(x: number, z: number) {
	const d = basin(x, z),
		r = Math.hypot(x, z - 1);
	let h =
		d > 0
			? -0.25 - Math.min(2.6, 0.2 * d + 0.012 * d * d)
			: -0.25 + 0.25 * smoothstep(-d, 0, 1.1);
	if (d < 0) {
		h +=
			smoothstep(r, 9, 80) *
			(7 +
				7 * noise.noise(x * 0.021, z * 0.021, 5) +
				2.2 * noise.noise(x * 0.075, z * 0.075, 14) +
				0.9 * noise.noise(x * 0.19, z * 0.19, 15)) *
			smoothstep(-d, 0, 26);
		h +=
			0.05 *
			noise.noise(x * 0.9, z * 0.9, 8) *
			smoothstep(-d, 0.2, 1.5) *
			smoothstep(r, 3, 6) *
			smoothstep(bare(x, z), 0, 0.8) *
			smoothstep(pit(x, z), 0.1, 0.5);
	}
	// Soil packed around each post.
	for (const post of site.cabin ? [] : [-2.9, -1.3, 3]) {
		// host input: the shape of soil around a post.
		h += 0.04 * Math.exp(-((x - post) ** 2 + z * z) / 0.016);
	}
	// The pit is dug into the ground and filled level with the sand track.
	return h - 0.05 * (1 - smoothstep(pit(x, z), -0.1, 0));
}
