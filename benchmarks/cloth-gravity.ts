import assert from "node:assert/strict";
import { createApplication } from "../dist/sdk/application.js";
import { fabricSystem, panel } from "../dist/sdk/cloth.js";

const refine = process.argv.includes("--refine");
let previous: number[] = [];
// Revision 3 measured peaks under gravity alone.
for (const [n, prior] of [
	[17, 0.358974],
	[33, 2.370285],
	[65, 17.927625],
]) {
	const mesh = panel(n, n, "cotton", 1 / (n - 1));
	if (refine) mesh.substeps *= (n - 1) / 16;
	const app = createApplication(60, [fabricSystem(mesh)]);
	const samples: number[] = [];
	let peak = 0,
		away = 0,
		at = 0,
		edge = [0, 0];
	for (let tick = 1; tick <= 150; tick++) {
		const { positions } = app.step().state.cloth as { positions: number[][] };
		// Compare the same material points at every host tick on all three grids.
		const stride = (n - 1) / 16;
		for (let y = 0; y < n; y += stride)
			for (let x = 0; x < n; x += stride)
				samples.push(...positions[y * n + x]);
		for (const face of mesh.triangles)
			for (let k = 0; k < 3; k++) {
				const i = face[k],
					j = face[(k + 1) % 3];
				const a = positions[i],
					b = positions[j];
				const length = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
				const strain = Math.abs(
					(length * (n - 1)) /
						(Math.abs(i - j) === 1 || Math.abs(i - j) === n ? 1 : Math.SQRT2) -
						1,
				);
				if (!mesh.pins.includes(i) && !mesh.pins.includes(j))
					away = Math.max(away, strain);
				if (strain > peak) {
					peak = strain;
					at = tick;
					edge = [i, j];
				}
			}
	}
	app.dispose();
	assert.equal(samples.length, 150 * 17 * 17 * 3);
	assert.ok(samples.every(Number.isFinite));
	if (previous.length) {
		const squared = samples.reduce(
			(sum, value, i) => sum + (value - previous[i]) ** 2,
			0,
		);
		const rmsM = Math.sqrt(squared / (samples.length / 3));
		assert.ok(Number.isFinite(rmsM));
		console.log({ coarse: (n + 1) / 2, fine: n, rmsM });
	}
	previous = samples;
	console.log({ n, substeps: mesh.substeps, peak, at, edge, away });
	assert.ok(peak > 0 && peak < prior);
	if (refine) assert.ok(peak < 0.06);
}
