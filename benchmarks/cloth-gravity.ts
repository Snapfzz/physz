import assert from "node:assert/strict";
import { createApplication } from "../dist/sdk/application.js";
import { fabricSystem, panel } from "../dist/sdk/cloth.js";

const refine = process.argv.includes("--refine");
// Revision 3 measured peaks under gravity alone.
for (const [n, prior] of [
	[17, 0.358974],
	[33, 2.370285],
	[65, 17.927625],
]) {
	const mesh = panel(n, n, "cotton", 1 / (n - 1));
	if (refine) mesh.substeps *= (n - 1) / 16;
	const app = createApplication(60, [fabricSystem(mesh)]);
	let peak = 0,
		away = 0,
		at = 0,
		edge = [0, 0];
	for (let tick = 1; tick <= 150; tick++) {
		const { positions } = app.step().state.cloth as { positions: number[][] };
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
	console.log({ n, substeps: mesh.substeps, peak, at, edge, away });
	assert.ok(peak > 0 && peak < prior);
	if (refine) assert.ok(peak < 0.06);
}
