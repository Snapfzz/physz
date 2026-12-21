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
function pathStrain(
	nodes: number[][],
	first: number,
	step: number,
	count: number,
) {
	let length = 0;
	for (let k = 0; k < count; k++) {
		const j = first + k * step;
		const a = nodes[j],
			b = nodes[j + step];
		length += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
	}
	return cells * length - 1;
}
const half = 0.5 / cells;
assert.equal(
	pathStrain(
		[
			[0, 0, 0],
			[half, 0, 0],
			[half, half, 0],
		],
		0,
		1,
		2,
	),
	0,
);
assert.equal(
	pathStrain([[0, 0, 0], [], [half, 0, 0], [], [3 * half, 0, 0]], 0, 2, 2),
	0.5,
);
const six = process.argv.includes("--six-only");
assert.ok(
	["--six-only", "--fixed-only", "--refined-only"].filter((f) =>
		process.argv.includes(f),
	).length <= 1,
);
for (const refined of [false, true]) {
	if (six && refined) continue;
	if (process.argv.includes("--fixed-only") && refined) continue;
	if (process.argv.includes("--refined-only") && !refined) continue;
	const previous: { xyz: number[]; strain: number[]; paths: number[] }[] = [];
	for (const n of [17, 33, 65]) {
		const stride = (n - 1) / cells;
		const mesh = panel(n, n, "cotton", 1 / (n - 1));
		if (six) mesh.substeps = 6;
		if (refined) mesh.substeps *= stride;
		const plugin = fabricSystem(mesh);
		const app = createApplication(60, [plugin]);
		const pins = mesh.pins.map((i) => mesh.positions[i]);
		for (const [phase, z] of wind.entries()) {
			const xyz: number[] = [],
				strain: number[] = [],
				paths: number[] = [];
			const zones = [
				{ path: 0, fold: 0, count: 0, matched: 0, shortening: 0, omitted: 0 },
				{ path: 0, fold: 0, count: 0, matched: 0, shortening: 0, omitted: 0 },
			];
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
							const path = pathStrain(
								positions,
								i + start * stride,
								end - start,
								stride,
							);
							assert.ok(Number.isFinite(path) && path >= value - 1e-12);
							if (prior) {
								const zone = zones[y < 2 && (x < 2 || x >= cells - 2) ? 0 : 1];
								const diff = path - prior.paths[paths.length];
								zone.path += diff ** 2;
								zone.fold +=
									(diff - (value - prior.strain[strain.length])) ** 2;
								if (stride === 4) {
									const two = pathStrain(
										positions,
										i + start * stride,
										(end - start) * 2,
										2,
									);
									assert.ok(two >= value - 1e-12 && two <= path + 1e-12);
									const matched = two - prior.paths[paths.length];
									zone.matched += matched ** 2;
									zone.shortening +=
										(matched - (value - prior.strain[strain.length])) ** 2;
									zone.omitted += (path - two) ** 2;
								}
								zone.count++;
							}
							paths.push(path);
							strain.push(value);
						}
					}
			}
			assert.equal(xyz.length, ticks * points * 3);
			assert.equal(strain.length, ticks * cells * cells * 4);
			assert.ok(xyz.every(Number.isFinite) && strain.every(Number.isFinite));
			assert.ok(pinErrorM < 1e-10 && Number.isFinite(peak));
			if (prior)
				assert.deepEqual(
					zones.map((zone) => zone.count),
					[ticks * 8 * 4, ticks * 248 * 4],
				);
			const delta = prior
				? {
						twoSegments:
							stride === 4
								? zones.map((zone) => ({
										pathRms: rms(zone.matched, zone.count),
										foldRms: rms(zone.shortening, zone.count),
										omittedRms: rms(zone.omitted, zone.count),
									}))
								: null,
						pathAndFold: zones.map((zone) => ({
							pathRms: rms(zone.path, zone.count),
							foldRms: rms(zone.fold, zone.count),
						})),
						rmsM: rms(displacement, ticks * points),
						pinZoneRms: rms(near, ticks * 8 * 4),
						otherRms: rms(far, ticks * (cells * cells - 8) * 4),
					}
				: null;
			console.log(
				JSON.stringify({
					protocol: "cloth-refinement-v3",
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
			previous[phase] = { xyz, strain, paths };
		}
		app.dispose();
	}
}
