// The rules of First Due: calls, equipment, crews, pay and reputation. It draws
// nothing. Fire, heat and water come from the PhysZ core.
import { blaze, type Fuel, ignition, jet } from "@snapfzz/physz/environment.js";

import {
	type Call,
	calls,
	type Gear,
	gear,
	items,
	type Place,
	prices,
	type Solid,
	type Vec,
} from "./calls.ts";

type Kind = keyof typeof kinds;
/** Authored fires: peak W, growth W/s², heat J. A room behind a window burns as
 * more than its opening. */
const kinds = {
	window: [2.8e6, 420, 5e8],
	door: [2.4e6, 420, 4e8],
	balcony: [2.4e6, 420, 4e8],
	roof: [1.6e6, 300, 3e8],
	beam: [8e5, 300, 1.2e8],
	wood: [1.8e6, 500, 4e8],
	cabin: [3e6, 420, 6e8],
	shrub: [1.2e6, 900, 5e7],
	grass: [9e5, 900, 4e7],
	tree: [4e6, 1200, 4e8],
} satisfies Record<string, [number, number, number]>;
const wood = ignition("southern-pine@1");
const radiantShare = 0.3;
const footprintM = 0.8;

export type Career = {
	money: number;
	fame: number;
	gear: Record<Gear, number>;
	/** Stars per call. */
	stars: Record<string, number>;
};
export const rookie = (): Career => ({
	money: 0,
	fame: 0,
	gear: Object.fromEntries(items.map((item) => [item, 0])) as Career["gear"],
	stars: {},
});
/** A stored career. Anything that this version could not have written starts over. */
export function recall(text: string | null): Career {
	const fresh = rookie();
	try {
		const old = JSON.parse(text ?? "");
		const whole = (v: unknown, most: number) =>
			Number.isInteger(v) && (v as number) >= 0 && (v as number) <= most;
		if (!whole(old.money, 1e9) || !whole(old.fame, 1e6)) return fresh;
		if (!items.every((item) => whole(old.gear?.[item], 3))) return fresh;
		fresh.money = old.money;
		fresh.fame = old.fame;
		for (const item of items) fresh.gear[item] = old.gear[item];
		for (const { id } of calls)
			if (whole(old.stars?.[id], 3)) fresh.stars[id] = old.stars[id];
	} catch {}
	return fresh;
}
/** Buys the next step of an item. False without the money or at the top. */
export function buy(career: Career, item: Gear) {
	const price = prices[career.gear[item] + 1];
	if (price === undefined || career.money < price) return false;
	career.money -= price;
	career.gear[item]++;
	return true;
}

const walking = 2.6;
const climbing = 0.75;
export type Person = {
	at: Vec;
	/** `hot` keeps the crew away. `safe` counts. */
	state: "waits" | "hot" | "crew" | "safe";
	/** Points the crew passes, and how far along it is. The way back is the same. */
	route: Vec[];
	leg: number;
	along: number;
	carrying: boolean;
};
const between = (a: Vec, b: Vec, s: number) =>
	a.map((v, i) => v + (b[i] - v) * s) as Vec;
const apart = (a: Vec, b: Vec) => Math.hypot(...a.map((v, i) => v - b[i]));

export class Incident {
	readonly fuels: Fuel[];
	readonly people: Person[];
	/** What the last step showed of each fire. */
	fires: ReturnType<typeof blaze>["fuels"] = [];
	/** Heat at each person, W/m². */
	heat: number[] = [];
	stream!: ReturnType<typeof jet>;
	readonly burnt: boolean[];
	/** Heat in each fuel before the fire. */
	readonly fullJ: number[];
	/** Fires that water put out stay wet to the eye. */
	readonly soaked: number[];
	readonly boreM: number;
	left: number;
	tankKg: number;
	result?: "won" | "lost";
	private readonly value: (item: Gear) => number;
	private readonly crews: number;
	private hidden = 0;
	private aged = 0;

	constructor(
		readonly call: Call,
		readonly place: Place,
		career: Career,
	) {
		this.value = (item) => gear[item].values[career.gear[item]];
		this.crews = career.gear.ladder === 3 ? 2 : 1;
		this.left = call.limit;
		this.tankKg = this.value("tank");
		this.fuels = place.cells.map(({ kind, at, size, start }) => {
			const [peakW, growthWPerS2, heatJ] = kinds[kind as Kind].map(
				(value) => value * call.fury,
			);
			return {
				atM: at,
				areaM2: size[0] * size[1],
				peakW,
				growthWPerS2,
				heatJ,
				burnoutS: 60,
				ignition: wood,
				heated: start ? 1 : 0,
				dryW: 0,
				wetness: 0,
			};
		});
		this.fullJ = this.fuels.map(({ heatJ }) => heatJ);
		this.soaked = this.fuels.map(() => 0);
		this.boreM = this.value("nozzle");
		this.burnt = this.fuels.map(({ heated }) => heated === 1);
		this.people = place.people.map(({ at, ladder, way }) => {
			// Crews come from beside the camera.
			const from: Vec = [
				place.camera.position[0] + (at[0] < 0 ? -2.6 : 2.6),
				0,
				place.camera.position[2] - 2.5,
			];
			return {
				at,
				state: "waits",
				route: ladder
					? [from, ladder.foot, ladder.top]
					: [from, place.entry, ...(way ?? [between(place.entry, at, 0.4)])],
				leg: 0,
				along: 0,
				carrying: false,
			};
		});
		this.aim(place.cells[0].at, false, 0.1);
	}

	/** Lets the fire burn until the engine is there, or a part of that time. */
	arrive(share = 1) {
		for (; this.aged < this.call.late * share; this.aged++)
			this.burn(1, [0, 0, 0], 0);
	}
	/** Water and the arc for one step. The arc is right even with the valve shut. */
	aim(targetM: Vec, open: boolean, seconds: number) {
		const { call, place } = this;
		this.stream = jet({
			pumpPa: this.value("pump"),
			hoseM: call.hoseM,
			hoseBoreM: this.value("hose"),
			nozzleBoreM: this.value("nozzle"),
			nozzleM: place.nozzle,
			targetM,
			windMps: call.windMps,
			groundM: Math.min(place.solids ? -3 : 0, place.nozzle[1]),
			points: 33,
			tankKg: this.tankKg,
			tankSizeKg: this.value("tank"),
			supplyKgPerS: 5,
			open,
			seconds,
			// A crew raises the nozzle a little for the fall of the water.
			liftRad: 0.08,
			solids: place.solids?.faces,
		});
		this.tankKg = this.stream.tankKg;
	}
	/** Rooms are not modelled. While anything burns, fire comes out of the nearest
	 * dry opening at a set pace. */
	private spread(seconds: number) {
		if (!this.burning) return;
		this.hidden += seconds;
		if (this.hidden < this.call.breaks) return;
		this.hidden = 0;
		let least = Infinity;
		let next: Fuel | undefined;
		for (const a of this.fuels)
			for (const b of this.fuels) {
				if (a.heated < 1 || b.heated === 1 || b.wetness > 0.3) continue;
				const gap = apart(a.atM as Vec, b.atM as Vec);
				if (gap < least) [least, next] = [gap, b];
			}
		if (next) next.heated = 1;
	}
	private burn(seconds: number, hitM: Vec, waterKg: number) {
		this.spread(seconds);
		const next = blaze({
			seconds,
			airC: this.call.airC,
			windMps: this.call.windMps,
			radiantShare,
			actingShare: this.value("foam"),
			waterKg,
			hitM,
			footprintM,
			fuels: this.fuels,
			pointsM: this.people.map(({ at }) => at),
		});
		this.fires = next.fuels;
		this.heat = next.fluxesWPerM2;
		next.fuels.forEach(({ heatJ, heated, dryW, wetness }, i) => {
			Object.assign(this.fuels[i], { heatJ, heated, dryW, wetness });
			this.burnt[i] ||= heated === 1;
			this.soaked[i] = Math.max(this.soaked[i], wetness);
		});
	}
	/** Sends a crew. False while every crew is out or this person is not waiting. */
	send(index: number) {
		const person = this.people[index];
		const out = this.people.filter(({ state }) => state === "crew").length;
		if (this.result || person.state !== "waits" || out >= this.crews)
			return false;
		person.state = "crew";
		return true;
	}
	/** What the water ends on. */
	get hits(): Solid {
		const { solid } = this.stream;
		return this.place.solids?.kinds[solid] ?? "ground";
	}
	get burning() {
		return this.fuels.filter(({ heated }) => heated === 1).length;
	}
	get saved() {
		return this.people.filter(({ state }) => state === "safe").length;
	}
	step(targetM: Vec, open: boolean, seconds: number) {
		if (this.result) return;
		this.arrive();
		this.aim(targetM, open, seconds);
		this.burn(seconds, this.stream.path.at(-1) as Vec, this.stream.thrownKg);
		this.people.forEach((person, i) => {
			const hot = this.heat[i] > this.value("suit");
			if (person.state === "waits" && hot) person.state = "hot";
			else if (person.state === "hot" && !hot) person.state = "waits";
			if (person.state === "crew") this.walk(person, hot, seconds);
		});
		this.left -= seconds;
		if (this.saved === this.people.length && this.burning === 0)
			this.result = "won";
		else if (this.left <= 0) this.result = "lost";
	}
	private walk(person: Person, hot: boolean, seconds: number) {
		const { route, carrying } = person;
		const last = route.length - 2;
		// The heat stops a crew at the door or the ladder, not once it is past it.
		if (hot && !carrying && person.leg === 1 && person.along === 0) return;
		const [a, b] = [route[person.leg], route[person.leg + 1]];
		const climbs = b[1] - a[1] > 1.5;
		const pace = climbs ? climbing * this.value("ladder") : walking;
		person.along +=
			((carrying ? -0.7 : 1) * pace * seconds) / Math.max(0.1, apart(a, b));
		if (person.along >= 1) {
			if (person.leg === last) {
				person.carrying = true;
				person.along = 1;
			} else {
				person.leg++;
				person.along = 0;
			}
		} else if (person.along <= 0 && carrying) {
			if (person.leg === 0) person.state = "safe";
			else {
				person.leg--;
				person.along = 1;
			}
		}
	}
	/** Where the crew of a person is. */
	crewAt({ route, leg, along }: Person) {
		return between(route[leg], route[leg + 1], along);
	}
	/** Stars and pay. One star for the job, one for time in hand, one for what still stands. */
	score() {
		const spared =
			this.burnt.filter((burnt) => !burnt).length / this.burnt.length;
		const early = this.left / this.call.limit;
		const stars =
			this.result === "won"
				? 1 + Number(early > 0.25) + Number(spared > 0.4)
				: 0;
		const pay = stars
			? Math.round((this.call.pay * (1 + 0.5 * early + 0.5 * spared)) / 10) * 10
			: 0;
		return {
			stars,
			pay,
			fame: Math.round((this.call.fame * stars) / 3),
			spared,
		};
	}
}
/** Books a finished call. A repeated call pays, but only better stars add fame. */
export function settle(career: Career, incident: Incident) {
	const { stars, pay, spared } = incident.score();
	const { id, fame } = incident.call;
	const share = (n: number) => Math.round((fame * n) / 3);
	const before = career.stars[id] ?? 0;
	const gained = Math.max(0, share(stars) - share(before));
	career.money += pay;
	career.fame += gained;
	career.stars[id] = Math.max(before, stars);
	return { stars, pay, fame: gained, spared };
}
