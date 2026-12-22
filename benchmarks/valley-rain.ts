import assert from "node:assert/strict";
import { BoxGeometry } from "three";
import { hillside } from "../dist/sdk/environment.js";
import { rainGlints, sandSurface } from "../packages/playground/valley.ts";
import {
	createValley,
	hz,
	type Motion,
	valleyLake,
} from "../packages/playground/world.ts";

type Basin = {
	masses: number[];
	exportedKg: number;
	detachedKg: number;
	depositedKg: number;
	arrivals: number[];
	surfaceM: number;
	volumeM3: number;
	outletM3: number;
	rechargeM3: number;
	evaporatedM3: number;
	filmM3: number;
	cells: number[];
};
type Fabric = {
	dryKg: number;
	wetKg: number;
	water: { retainedKg: number; runoffKg: number; evaporatedKg: number };
};

function close(label: string, actual: number, expected: number) {
	assert(
		Math.abs(actual - expected) <= 1e-10,
		label + " observed " + actual + " expected " + expected,
	);
}

// Receiver areas are independent prescribed inputs. Cloth has a 1 m² equivalent
// collection area, not the projected area of the deformed mesh.
function run(wind: number, fail: boolean) {
	const app = createValley(false);
	let depthM = 0,
		outletM3 = 0,
		clothLossKg = 0;
	const history = [];
	const frames = [];
	try {
		for (const rain of [0, 0, 60, 60, 90, 90, 0, 0, 0, 30, 0, 0]) {
			const input = { wind, rain, heat: 0, actions: [] };
			if (fail && history.length === 5) {
				const before = structuredClone(app.readState());
				assert.throws(() => app.step({ ...input, rain: -60 }));
				assert.deepEqual(structuredClone(app.readState()), before);
			}
			const { frame } = app.step(input);
			assert.equal(frame.tick, history.length + 1);
			const basin = frame.state.lake as Basin;
			const rows = basin.arrivals;
			assert.equal(rows[1], rain > 0 ? 64 : 0);
			let sampledM3 = rows[0];
			for (let j = 2; j < rows.length; j += 8) {
				const [receiver, tick, index, at, x, y, z, m3] = rows.slice(j, j + 8);
				assert.equal(receiver, 7);
				assert.equal(tick, frame.tick);
				assert.equal(index, (j - 2) / 8);
				assert(at > 0 && at < 1 / hz && x >= -5 && x < 5 && z >= -16 && z < -6);
				assert.equal(y, basin.surfaceM);
				sampledM3 += m3;
			}
			close(
				"direct rain samples",
				sampledM3,
				(rain * 100) / (1000 * 3600 * hz),
			);
			const fabric = frame.state.cloth as Fabric;
			depthM += rain / (1000 * 3600 * hz);
			outletM3 += basin.outletM3;
			clothLossKg += fabric.water.runoffKg + fabric.water.evaporatedKg;
			assert.equal(basin.cells.length, 160 * 3);
			let poreM3 = 0,
				filmM3 = 0;
			for (let i = 0; i < basin.cells.length; i += 3) {
				const film = basin.cells[i + 1],
					pore = basin.cells[i + 2];
				assert(film >= 0 && pore >= 0);
				filmM3 += film;
				poreM3 += pore;
			}
			close("film m³", filmM3, basin.filmM3);
			close("lake m³", basin.volumeM3 - 200, 100 * depthM + outletM3);
			close(
				"plot m³",
				poreM3 + filmM3 + outletM3 + basin.rechargeM3 + basin.evaporatedM3,
				40 * depthM,
			);
			close("cloth kg", fabric.water.retainedKg + clothLossKg, 1000 * depthM);
			close("wet kg", fabric.wetKg, fabric.dryKg + fabric.water.retainedKg);
			if (frame.tick === 3)
				assert(
					basin.volumeM3 > 200 &&
						filmM3 > 0 &&
						poreM3 > 0 &&
						fabric.water.retainedKg > 0,
				);
			frames.push(frame);
			history.push({ basin, water: fabric.water });
		}
		assert(outletM3 > 0, "No plot export exercised");
		return { history, frames };
	} finally {
		app.dispose();
	}
}
// Continue only the lake provider once all surface flow has stopped.
function dryDown(start: Basin, rate: number) {
	const provider = valleyLake().create(rate);
	let lake = start;
	const remaining =
		start.cells.reduce((sum, v, i) => (i % 3 === 2 ? sum + v : sum), 0) +
		start.evaporatedM3 +
		start.rechargeM3;
	for (let tick = 1; tick <= 1200 * rate; tick++) {
		const next = provider.update({
			tick,
			dt: 1 / rate,
			commands: [0],
			previous: { lake },
			input: () => assert.fail(),
			emit: () => assert.fail(),
		}) as Basin;
		assert.equal(next.volumeM3, start.volumeM3);
		assert.deepEqual(next.masses, start.masses);
		assert.equal(next.exportedKg, start.exportedKg);
		for (let i = 0; i < next.cells.length; i += 3)
			assert.equal(next.cells[i], start.cells[i]);
		assert.equal(next.outletM3, 0);
		assert.equal(next.filmM3, 0);
		let stored = 0;
		for (let i = 2; i < next.cells.length; i += 3) {
			assert(next.cells[i] >= 0 && next.cells[i] <= lake.cells[i]);
			stored += next.cells[i];
		}
		assert(
			next.evaporatedM3 >= lake.evaporatedM3 &&
				next.rechargeM3 >= lake.rechargeM3,
		);

		close(
			"drying balance",
			stored + next.evaporatedM3 + next.rechargeM3,
			remaining,
		);
		if (stored === 0 && lake.cells.every((v, i) => i % 3 !== 2 || v === 0)) {
			assert.deepEqual(next, lake);
			assert(
				next.evaporatedM3 > start.evaporatedM3 &&
					next.rechargeM3 > start.rechargeM3,
			);
			console.log("Drying", {
				rate,
				evaporatedM3: next.evaporatedM3,
				rechargeM3: next.rechargeM3,
			});
			return (tick - 1) / rate;
		}
		lake = next;
	}
	assert.fail("Soil retained water beyond the drying window");
}
// A rounded 0.000 mm readout alone cannot establish an empty surface.
const drainage = createValley(true);
try {
	const initial = drainage.readState().state.lake as Basin;
	const lowered = new Set<number>();
	let exported = 0;
	let lastFilm = 0;
	for (let tick = 1; tick <= 1800; tick++) {
		const rain = tick <= 600 ? 90 : 0;
		const lake = drainage.step({ rain, wind: 1.5, heat: 3200, actions: [] })
			.frame.state.lake as Basin;
		exported += lake.outletM3;
		let bedLoss = 0,
			suspended = 0;
		assert.equal(lake.masses.length, 320);
		for (let cell = 0; cell < 160; cell++) {
			const bed = lake.masses[2 * cell],
				load = lake.masses[2 * cell + 1];
			assert(bed >= 0 && load >= 0);
			const loss = initial.masses[2 * cell] - bed;
			const drop = initial.cells[3 * cell] - lake.cells[3 * cell];
			close("cell bed loss kg", drop * 1500 * 0.25, loss);
			bedLoss += loss;
			suspended += load;
			if (tick === 600 && drop > 1e-10) lowered.add(cell);
			if (tick === 1800 && lowered.has(cell)) assert(drop > 1e-10);
		}
		close("net detachment kg", bedLoss, lake.detachedKg - lake.depositedKg);
		close("sediment kg", bedLoss, suspended + lake.exportedKg);
		if (tick === 1800) {
			assert.deepEqual([...lowered], [152, 153, 154, 155, 156, 157, 158, 159]);
			assert(lake.exportedKg > 0);
		}
		let pore = 0,
			film = 0;
		for (let i = 0; i < lake.cells.length; i += 3) {
			film += lake.cells[i + 1];
			pore += lake.cells[i + 2];
		}
		const depth = (Math.min(tick, 600) * 90) / (3600000 * hz);
		close("storm film", film, lake.filmM3);
		close(
			"storm plot",
			film + pore + exported + lake.rechargeM3 + lake.evaporatedM3,
			40 * depth,
		);
		close("storm lake", lake.volumeM3 - 200, 100 * depth + exported);
		if (!rain) assert(film <= lastFilm);
		if (tick === 900) assert(film > 0 && lake.outletM3 > 0);
		if (tick === 1800) {
			assert.equal(film, 0);
			assert.equal(lake.outletM3, 0);
			assert(pore > 0);
			const coarse = dryDown(lake, 1),
				fine = dryDown(lake, 2);
			// After film depletion, the wettest cell drains last at 0.3 µm/s.
			const wettest = Math.max(...lake.cells.filter((_, i) => i % 3 === 2));
			const seconds = wettest / (0.25 * 3e-7);
			assert.equal(coarse, Math.ceil(seconds));
			assert.equal(fine, Math.ceil(seconds * 2) / 2);
			console.log(
				"Seconds to zero pore water after tick 1800 at 1 and 2 Hz",
				coarse,
				fine,
			);
		}
		lastFilm = film;
	}
} finally {
	drainage.dispose();
}
const reference = run(0, false);
const glints = rainGlints();
let prior: number[] = [];
for (const { basin } of reference.history) {
	const rows = basin.arrivals;
	glints.update(rows, prior, hz);
	const { count, instanceMatrix } = glints.mesh;
	assert.equal(count, rows[1] + (prior[1] ?? 0));
	const data = instanceMatrix.array;
	for (let i = 0; i < count; i++) {
		const source = i < rows[1] ? rows : prior;
		const j = 6 + 8 * (i % 64);
		assert.deepEqual(
			Array.from(data.slice(i * 16 + 12, i * 16 + 15)),
			source.slice(j, j + 3).map(Math.fround),
		);
		assert(data[i * 16] > 0 && data[i * 16] <= 1);
		if (i % 64) assert(data[i * 16] > data[(i - 1) * 16]);
	}
	const before = rows.slice();
	glints.update(rows, prior, hz, 0.5);
	let visible = 0;
	for (const source of [rows, prior]) {
		for (let j = 2; j < source.length; j += 8) {
			const age = (source === rows ? 1.5 : 2.5) - source[j + 3] * hz;
			if (age >= 2) continue;
			const scale = Math.sqrt(Math.min(1, source[j + 7] * 1e6) * (1 - age / 2));
			assert.equal(data[visible++ * 16], Math.fround(scale));
		}
	}
	assert.equal(glints.mesh.count, visible);
	assert.deepEqual(rows, before);
	prior = rows;
}
// Compare the two-frame renderer with the full committed history in absolute time.
for (const fps of [30, 60, 120]) {
	for (const offset of [0, 0.25]) {
		for (
			let time = 2 + offset;
			time <= reference.history.length;
			time += hz / fps
		) {
			const tick = Math.floor(time);
			const rows = reference.history[tick - 1].basin.arrivals;
			const previous = reference.history[tick - 2].basin.arrivals;
			glints.update(rows, previous, hz, time - tick);
			const expected = [];
			for (let k = tick - 1; k >= 0; k--) {
				const arrivals = reference.history[k].basin.arrivals;
				for (let j = 2; j < arrivals.length; j += 8) {
					const arrival = k + arrivals[j + 3] * hz;
					if (time >= arrival && time < arrival + 2)
						expected.push(arrivals.slice(j + 4, j + 7).map(Math.fround));
				}
			}
			const actual = Array.from({ length: glints.mesh.count }, (_, i) =>
				Array.from(
					glints.mesh.instanceMatrix.array.slice(16 * i + 12, 16 * i + 15),
				),
			);
			assert.deepEqual(actual, expected, `${fps} Hz at tick ${time}`);
		}
	}
}
assert.deepEqual(run(0, true), reference);
const windy = run(2, false);
assert.notDeepEqual(
	windy.frames[11].state.waves,
	reference.frames[11].state.waves,
);
assert.deepEqual(windy.history, reference.history);
console.log(
	"valley-rain-v1: 12 ticks, three independent receivers, rollback and wind comparison passed",
);

const storm = { wind: 1, rain: 60, heat: 3200, actions: [] };
const continuous = createValley(true);
try {
	continuous.step({ ...storm, actions: ["gust", "drop", "hit", "throw"] });
	const strip = sandSurface(new BoxGeometry(10, 0.06, 1.3));
	assert.equal(continuous.imprint(6, 0), 0);
	const saved = JSON.parse(JSON.stringify(continuous.checkpoint()));
	assert.throws(() => createValley(false, saved));
	const pending = structuredClone(saved);
	pending.log.commands[0].tick = 2;
	assert.throws(() => createValley(true, pending), /committed commands/);
	let resumed = createValley(true, saved);
	try {
		let bounced = false;
		let rolled = false;
		let stopped = false;
		for (let tick = 2; tick <= 900; tick++) {
			if (tick === 5) {
				const before = resumed.checkpoint();
				assert.throws(() => resumed.step({ ...storm, rain: -1 }));
				assert.deepEqual(resumed.checkpoint(), before);
			}
			const expected = continuous.step(storm);
			assert.equal(expected.wind, tick <= 90 ? 4 : storm.wind);
			assert.deepEqual(resumed.step(storm), expected);
			const dent = continuous.displacement(-0.18, -1.2, 0.04);
			if (tick === 2) assert(dent > 0);
			assert.equal(resumed.displacement(-0.18, -1.2, 0.04), dent);
			const { point } = expected.frame.state.motion as Motion;
			assert(point);
			if (!bounced && point.impacts && point.vy > 0) {
				assert(point.depth > 0 && point.firstContact !== null);
				bounced = true;
				const impact = JSON.parse(JSON.stringify(resumed.checkpoint()));
				const altered = structuredClone(impact);
				altered.frame.state.motion.point.vy *= -1;
				assert.throws(() => createValley(true, altered), /Recovery diverged/);
				resumed.dispose();
				resumed = createValley(true, impact);
				assert.equal(resumed.imprint(point.firstContact, 0), -point.depth);
				strip.stamp(resumed.imprint);
				const vertices = strip.geometry.attributes.position;
				let lowest = 0;
				for (let i = 0; i < vertices.count; i++) {
					const x = vertices.getX(i) - strip.origin.x;
					const y = continuous.imprint(x, vertices.getZ(i));
					assert.equal(vertices.getY(i), Math.fround(y));
					lowest = Math.min(lowest, y);
				}
				assert(Math.abs(lowest + point.depth) < 0.0002);
				strip.stamp();
				for (let i = 0; i < vertices.count; i++)
					assert.equal(vertices.getY(i), 0);
			}
			if (point.impacts && point.vy === 0 && point.vx > 0 && point.spin > 0)
				rolled = true;
			if (point.resting && tick >= 91) {
				assert(point.x + strip.origin.x + 0.06 < 5);
				stopped = true;
				console.log("Valley shot resting at tick", tick);
				break;
			}
		}
		assert(bounced && rolled && stopped);
	} finally {
		resumed.dispose();
	}
} finally {
	continuous.dispose();
}

// Sample the same V-shaped bed at cell centres, with the outlet at y = -0.0025 m.
if (process.argv.includes("--refine")) {
	const base = valleyLake().config as Parameters<typeof hillside>[0];
	for (const factor of [1, 2, 4]) {
		const columns = base.columns * factor;
		const pitchM = base.pitchM / factor;
		const bedM = Array.from(
			{ length: base.bedM.length * factor ** 2 },
			(_, i) => {
				const x = ((i % columns) + 0.5) * pitchM;
				const z = (Math.floor(i / columns) + 0.5) * pitchM;
				return 0.01 * (9.75 - z + Math.abs(x - 2));
			},
		);
		if (factor === 1) assert.deepEqual(bedM, base.bedM);
		const sediment = {
			...base.sediment!,
			availableKgPerCell: base.sediment!.availableKgPerCell / factor ** 2,
		};
		for (const rate of [60, 120]) {
			const provider = hillside({
				...base,
				bedM,
				columns,
				pitchM,
				sediment,
			}).create(rate);
			let lake = provider.initial as Basin;
			let discharge = 0;
			for (let tick = 1; tick <= 30 * rate; tick++) {
				lake = provider.update({
					tick,
					dt: 1 / rate,
					previous: { lake },
					commands: [tick <= 10 * rate ? 90 / (3600 * rate) : 0],
					input: () => assert.fail(),
					emit: () => assert.fail(),
				}) as Basin;
				discharge += lake.outletM3;
			}
			let stored = 0,
				loss = 0,
				suspended = 0,
				peak = 0;
			for (const [i, z] of bedM.entries()) {
				stored += lake.cells[3 * i + 1] + lake.cells[3 * i + 2];
				const drop = z - lake.cells[3 * i];
				peak = Math.max(peak, drop);
				loss += drop * pitchM ** 2 * sediment.densityKgM3;
				suspended += lake.masses[2 * i + 1];
			}
			close(
				"refined soil",
				stored + discharge + lake.rechargeM3 + lake.evaporatedM3,
				0.01,
			);
			close("refined lake", lake.volumeM3 - 200, 0.025 + discharge);
			close("refined bed", loss, lake.exportedKg + suspended);
			close("refined load", loss, lake.detachedKg - lake.depositedKg);
			console.log(
				JSON.stringify({
					protocol: "valley-refinement-v1",
					pitchM,
					rate,
					outletM3: discharge,
					peakM: peak,
					exportedKg: lake.exportedKg,
				}),
			);
		}
	}
}
