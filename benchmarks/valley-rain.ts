import assert from "node:assert/strict";
import { BoxGeometry } from "three";
import { drench, hillside, splash } from "../dist/sdk/environment.js";
import { rainSplashes, table } from "../packages/playground/splash.ts";
import { height, shoreM } from "../packages/playground/terrain.ts";
import { sandSurface } from "../packages/playground/valley.ts";
import {
	createValley,
	type Fire,
	hz,
	type Motion,
	pattern,
	plunges,
	type Rocks,
	rocks,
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

// The areas of lake and plot are prescribed. The cloth catches rain on its shadow.
function run(wind: number, fail: boolean) {
	const app = createValley();
	let depthM = 0,
		outletM3 = 0,
		clothLossKg = 0,
		caughtKg = 0;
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
			const { positions } = app.readState().state.cloth as {
				positions: [number, number, number][];
			};
			const { frame, sky } = app.step(input);
			const catching = drench({
				...sky,
				fallMps: sky.dropMps,
				positions,
				triangles: pattern.triangles,
			});
			// Hung silk of 2 m² shades the wind over the fall speed of the drops.
			assert(catching.shadowM2 < 0.1 + (2.5 * wind) / sky.dropMps);
			caughtKg += catching.caughtKg;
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
			close("cloth kg", fabric.water.retainedKg + clothLossKg, caughtKg);
			close("wet kg", fabric.wetKg, fabric.dryKg + fabric.water.retainedKg);
			if (frame.tick === 3)
				assert(
					basin.volumeM3 > 200 &&
						filmM3 > 0 &&
						poreM3 > 0 &&
						fabric.water.retainedKg > 0 === caughtKg > 0 &&
						(wind === 0 || caughtKg > 0),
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
const drainage = createValley();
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
// The renderer keeps 24 ticks of samples. Compare it with the full committed
// history in absolute time, during rain and until the last ring is gone.
const splashes = rainSplashes(
	splash({ ...table, gravityMps2: pattern.gravityMps2 }),
	8,
);
for (const fps of [30, 60, 120]) {
	for (const offset of [0, 0.25]) {
		splashes.reset();
		let added = 0;
		for (let time = 1 + offset; time <= 40; time += hz / fps) {
			for (; added < Math.floor(time); added++) {
				const rows = reference.history[added]?.basin.arrivals;
				const before = rows?.slice();
				if (rows) splashes.add(rows, 1e9, hz);
				assert.deepEqual(rows, before);
			}
			const alive = (born: number) =>
				time / hz >= born && time / hz < born + splashes.seconds;
			const expected = reference.history
				.slice(0, added)
				.flatMap(({ basin: { arrivals } }, k) =>
					Array.from({ length: arrivals[1] }, (_, i) =>
						arrivals.slice(5 + 8 * i, 9 + 8 * i),
					).map(([at, x, , z]) => [x, z, k / hz + at].map(Math.fround)),
				)
				.filter(([, , born]) => alive(born));
			const data = splashes.hit.array;
			const actual = Array.from({ length: splashes.hit.count }, (_, i) =>
				Array.from(data.slice(4 * i, 4 * i + 3)),
			).filter(([, , born]) => alive(born) && born > 0);
			const order = (a: number[], b: number[]) => a[2] - b[2];
			assert.deepEqual(actual.sort(order), expected.sort(order), `${fps} Hz`);
			if (time > 37) assert.equal(actual.length, 0);
		}
	}
}
// Light rain shows the counted drops, not every sample.
const [wetRow] = reference.history.flatMap(({ basin }) =>
	basin.arrivals[1] ? [basin.arrivals] : [],
);
splashes.reset();
splashes.add(wetRow, 288, hz);
assert.equal(
	Array.from(splashes.hit.array).filter((v, i) => i % 4 === 2 && v >= 0).length,
	32,
);
assert.deepEqual(run(0, true), reference);
const windy = run(2, false);
assert.notDeepEqual(
	windy.frames[11].state.waves,
	reference.frames[11].state.waves,
);
// Wind turns the rain into the hanging silk and leaves lake and plot alone.
const lakes = (run: typeof windy) => run.history.map(({ basin }) => basin);
assert.deepEqual(lakes(windy), lakes(reference));
const [caught, calm] = [windy, reference].map(
	(run) => run.history[11].water.retainedKg,
);
console.log("Silk holds", caught, "kg in wind and", calm, "kg in calm air");
assert(caught > 5 * calm);
console.log(
	"valley-rain-v1: 12 ticks, three independent receivers, rollback and wind comparison passed",
);

// Nothing but the wind moves the silk along or away from its beam.
function hang(wind: number) {
	const app = createValley();
	const mean = [0, 0];
	try {
		for (let tick = 1; tick <= 480; tick++) {
			const { frame } = app.step({ wind, rain: 0, heat: 0, actions: [] });
			if (tick <= 240) continue;
			const { positions } = frame.state.cloth as { positions: number[][] };
			for (const [x, , z] of positions) {
				mean[0] += x / positions.length / 240;
				mean[1] += z / positions.length / 240;
			}
		}
	} finally {
		app.dispose();
	}
	return mean;
}
const [still, blown] = [hang(0), hang(3)];
console.log("Silk centre x, z in m at 0 and 3 m/s", still, blown);
assert(Math.hypot(...still) < 0.01);
assert(blown[0] > 0.01 && blown[1] > 0.05);

// Drop rocks: each stone falls from the air, parts the drawn lake and comes to
// rest on the drawn ground. Recovery replays the same fall.
{
	const calm = { wind: 0, rain: 0, heat: 0 };
	const lake = createValley();
	try {
		assert.equal(lake.step({ ...calm, actions: [] }).frame.state.rocks, null);
		const seen: Rocks[] = [];
		for (let tick = 0; tick < 10 * hz; tick++) {
			const actions = tick ? [] : ["drop"];
			const { frame } = lake.step({ ...calm, actions });
			seen.push(frame.state.rocks as Rocks);
		}
		for (const [i, { x, z, radiusM, clearanceM }] of rocks.entries()) {
			const heights = seen.map(({ bodies }) => bodies[i].heightM);
			const wet = Math.ceil(plunges[i].contactS * hz);
			assert(heights[0] > clearanceM && heights[0] < clearanceM + radiusM);
			assert(heights[wet - 3] > radiusM && heights[wet + 3] < radiusM);
			assert(heights.every((h, k) => !k || h <= heights[k - 1]));
			const bed = height(x, z) - shoreM + radiusM;
			assert(Math.abs((heights.at(-1) as number) - bed) < 1e-9);
			const crest = Math.max(...plunges[i].heights.map((row) => row[128]));
			assert(crest > 0.01, `No wave 3.5 m from rock ${i}: ${crest} m`);
			console.log("Rock", i, "rests at", bed, "m, wave at 3.5 m", crest);
		}
		lake.step({ ...calm, actions: ["drop"] });
		const again = createValley(JSON.parse(JSON.stringify(lake.checkpoint())));
		assert.deepEqual(again.readState(), lake.readState());
		again.dispose();
	} finally {
		lake.dispose();
	}
}

// Rain weakens the campfire and its pot heats less. A downpour puts the flames
// out for good, until someone lights the wood again.
{
	const camp = (
		rain: number,
		seconds: number,
		act: Record<number, string> = {},
	) => {
		const app = createValley();
		try {
			let last = app.step({ wind: 1, rain, heat: 3200, actions: [] });
			const seen = [];
			for (let tick = 1; tick < seconds * hz; tick++) {
				const actions = act[tick] ? [act[tick]] : [];
				last = app.step({ wind: 1, rain, heat: 3200, actions });
				seen.push({ ...(last.frame.state.fire as Fire), hiss: last.camp.hiss });
			}
			const { log, frame } = JSON.parse(JSON.stringify(app.checkpoint()));
			const again = createValley({ log, frame });
			assert.deepEqual(again.readState(), app.readState());
			again.dispose();
			return { seen, pot: last.frame.state.pot as { c: number } };
		} finally {
			app.dispose();
		}
	};
	const dry = camp(0, 30),
		light = camp(10, 30),
		heavy = camp(90, 80, { [75 * hz]: "light" });
	assert(dry.seen.every((f) => f.potW === 3200 && f.wetness === 0));
	const weak = light.seen.at(-1) as Fire;
	assert(weak.potW < 3150 && weak.potW > 2500 && light.pot.c < dry.pot.c);
	assert(light.seen.every((f) => f.mistKg === 0));
	const out = heavy.seen.findIndex((f) => f.wetness === 1);
	console.log("Flames out after", out / hz, "s at 90 mm/h");
	assert(out > 50 * hz && out < 66 * hz);
	const dead = heavy.seen.slice(out, 75 * hz - 1);
	assert(dead.every((f) => f.releasedW === 0 && f.potW === 0 && f.emberW > 0));
	assert(dead.every((f, i) => !i || f.glow <= dead[i - 1].glow));
	assert(dead.every((f) => f.mistKg > 0 && f.hiss.steamKgPerS > 0));
	assert(heavy.seen[75 * hz].releasedW > 0);
}

const storm = { wind: 1, rain: 60, heat: 3200, actions: [] };
const continuous = createValley();
try {
	continuous.step({ ...storm, actions: ["gust", "drop", "hit", "throw"] });
	const strip = sandSurface(new BoxGeometry(10, 0.06, 1.3));
	assert.equal(continuous.imprint(6, 0), 0);
	const saved = JSON.parse(JSON.stringify(continuous.checkpoint()));
	const foreign = structuredClone(saved);
	foreign.log.identity = saved.log.identity.replace("[0.6,0.8]", "[0.8,0.6]");
	assert.notEqual(foreign.log.identity, saved.log.identity);
	assert.throws(() => createValley(foreign));
	const pending = structuredClone(saved);
	pending.log.commands[0].tick = 2;
	assert.throws(() => createValley(pending), /committed commands/);
	let resumed = createValley(saved);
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
			assert.equal(expected.sky.speedMps, tick <= 90 ? 4 : storm.wind);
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
				assert.throws(() => createValley(altered), /Recovery diverged/);
				resumed.dispose();
				resumed = createValley(impact);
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
