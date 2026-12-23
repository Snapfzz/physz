import { expect, test } from "bun:test";
import { alley, alleySolids, build } from "../packages/playground/alley.ts";
import {
	buy,
	Incident,
	recall,
	rookie,
	settle,
} from "../packages/playground/brigade.ts";
import { cabin, cabinSolids } from "../packages/playground/cabin.ts";
import {
	calls,
	items,
	type Place,
	prices,
	type Vec,
} from "../packages/playground/calls.ts";
import { height, shoreM } from "../packages/playground/terrain.ts";

const places = Object.fromEntries(
	await Promise.all(
		calls
			.slice(2)
			.map(async ({ id }) => [
				id,
				(await Bun.file(
					new URL(`../packages/playground/models/${id}.json`, import.meta.url),
				).json()) as Place,
			]),
	),
) as Record<string, Place>;
places.house = { ...cabin, solids: cabinSolids(height, shoreM) };
places.alley = { ...alley, solids: alleySolids(build(() => 0.5).blocks) };
// The other places are not built yet. Until then each burning surface stops water
// with an upright panel of its own size.
for (const place of Object.values(places))
	place.solids ??= {
		faces: place.cells.flatMap(({ at: [x, y, z], size }) => {
			const [w, h] = [size[0] / 2, size[1] / 2];
			const [a, b, c, d] = [
				[x - w, y - h, z],
				[x + w, y - h, z],
				[x + w, y + h, z],
				[x - w, y + h, z],
			];
			return [...a, ...b, ...c, 0, ...a, ...c, ...d, 0];
		}),
		kinds: place.cells.flatMap(() => ["wall", "wall"] as const),
	};

/** Plays a call: water on the nearest fire to a person, crews as soon as they can go. */
function play(level: number, step: number, idle = false) {
	const career = rookie();
	for (const item of items) career.gear[item] = step;
	const call = calls[level];
	const incident = new Incident(call, places[call.id], career);
	let target: Vec = places[call.id].cells[0].at;
	let k = 0;
	while (!incident.result) {
		if (!idle && k++ % 8 === 0) {
			incident.people.forEach((_, i) => {
				incident.send(i);
			});
			const waiting = incident.people.filter(({ state }) => state !== "safe");
			let best = Infinity;
			incident.fuels.forEach(({ atM, heated }, i) => {
				if (heated < 1) return;
				const near = Math.min(
					...waiting.map(({ at }) =>
						Math.hypot(at[0] - atM[0], at[1] - atM[1], at[2] - atM[2]),
					),
					50,
				);
				const rank = near + 20 * incident.fuels[i].wetness;
				if (rank < best) {
					best = rank;
					target = [atM[0], atM[1], atM[2]];
				}
			});
		}
		incident.step(target, !idle && incident.burning > 0, 0.1);
	}
	return incident;
}

// The least equipment that each call is meant for.
const fits = { house: 0, alley: 1, villa: 1, tower: 2, forest: 2 };
// The forest is locked and unbuilt: there the panels hide the fires behind them.
for (const [level, { id }] of calls.entries())
	(id === "forest" ? test.failing : test)(
		`${id} is lost without water and won with matching equipment`,
		() => {
			const idle = play(level, 0, true);
			expect(idle.result).toBe("lost");
			expect(idle.score().stars).toBe(0);
			const step = fits[id as keyof typeof fits];
			const run = play(level, step);
			expect(run.result).toBe("won");
			expect(run.saved).toBe(run.people.length);
			expect(run.score().stars).toBeGreaterThan(0);
			if (step) expect(play(level, 0).result).toBe("lost");
		},
	);

test("money buys the next step and only better stars add reputation", () => {
	const career = rookie();
	expect(buy(career, "pump")).toBe(false);
	const run = play(0, 0);
	const first = settle(career, run);
	expect(first.pay).toBeGreaterThanOrEqual(prices[1]);
	expect(career.fame).toBe(first.fame);
	// One finished house opens the alley.
	expect(career.fame).toBeGreaterThanOrEqual(calls[1].needs);
	expect(settle(career, run).fame).toBe(0);
	const { money } = career;
	expect(buy(career, "pump")).toBe(true);
	expect(career.gear.pump).toBe(1);
	expect(career.money).toBe(money - prices[1]);
});

test("a stored career survives and a damaged one starts over", () => {
	const career = rookie();
	settle(career, play(0, 0));
	expect(recall(JSON.stringify(career))).toEqual(career);
	for (const bad of [null, "", "{", "[]", '{"money":-1}', '{"money":"9"}'])
		expect(recall(bad)).toEqual(rookie());
});
