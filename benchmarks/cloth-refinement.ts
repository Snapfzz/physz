import assert from "node:assert/strict";
import { createApplication } from "../dist/sdk/application.js";
import { fabricPose, fabricSystem, panel } from "../dist/sdk/cloth.js";

const wind = [0, 2, -2, 0];
const ticks = 150;
const cells = 16;
const points = (cells + 1) ** 2;
function rms(sum: number, count: number) {
	const result = Math.sqrt(sum / count);
	assert.ok(Number.isFinite(result));
	return result;
}
for (const refined of [false, true]) {
	const previous: { xyz: number[]; strain: number[] }[] = [];
	for (const n of [17, 33, 65]) {
		const stride = (n - 1) / cells;
		const mesh = panel(n, n, "cotton", 1 / (n - 1));
		if (refined) mesh.substeps *= stride;
		const plugin = fabricSystem(mesh);
		const app = createApplication(60, [plugin]);
		const pins = mesh.pins.map((i) => mesh.positions[i]);
		for (const [phase, z] of wind.entries()) {
			const xyz: number[] = [],
				strain: number[] = [];
			const prior = previous[phase];
			let displacement = 0,
				near = 0,
				far = 0,
				peak = 0,
				pinErrorM = 0;
			app.enqueue({
				tick: phase * ticks + 1,
				target: "cloth",
				value: fabricPose({ pins, sphere: null, windMps: [0, 0, z] }),
			});
			for (let t = 1; t <= ticks; t++) {
				const frame = app.step();
				assert.equal(frame.tick, phase * ticks + t);
				const {
					positions,
					maxStrain,
					pinErrorM: error,
				} = frame.state.cloth as {
					positions: number[][];
					maxStrain: number;
					pinErrorM: number;
				};
				peak = Math.max(peak, maxStrain);
				pinErrorM = Math.max(pinErrorM, error);
				for (let y = 0; y <= cells; y++)
					for (let x = 0; x <= cells; x++) {
						const i = (y * n + x) * stride;
						const a = positions[i];
						for (const value of a) {
							if (prior) displacement += (value - prior.xyz[xyz.length]) ** 2;
							xyz.push(value);
						}
						if (x === cells || y === cells) continue;
						// Equal cell weights, including both outer pin columns.
						for (const [start, end] of [
							[0, 1],
							[0, n],
							[1, n + 1],
							[n, n + 1],
						]) {
							const u = positions[i + start * stride];
							const b = positions[i + end * stride];
							const value =
								cells * Math.hypot(u[0] - b[0], u[1] - b[1], u[2] - b[2]) - 1;
							if (prior) {
								const delta = (value - prior.strain[strain.length]) ** 2;
								if (y < 2 && (x < 2 || x >= cells - 2)) near += delta;
								else far += delta;
							}
							strain.push(value);
						}
					}
			}
			assert.equal(xyz.length, ticks * points * 3);
			assert.equal(strain.length, ticks * cells * cells * 4);
			assert.ok(xyz.every(Number.isFinite) && strain.every(Number.isFinite));
			assert.ok(pinErrorM < 1e-10 && Number.isFinite(peak));
			const delta = prior
				? {
						rmsM: rms(displacement, ticks * points),
						pinZoneRms: rms(near, ticks * 8 * 4),
						otherRms: rms(far, ticks * (cells * cells - 8) * 4),
					}
				: null;
			console.log(
				JSON.stringify({
					protocol: "cloth-refinement-v1",
					revision: plugin.revision,
					refined,
					n,
					substeps: mesh.substeps,
					phase,
					z,
					peak,
					pinErrorM,
					delta,
				}),
			);
			previous[phase] = { xyz, strain };
		}
		app.dispose();
	}
}
