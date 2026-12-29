// The first call: the timber cabin in the lake valley of the World page, with its
// sun, ground, trees and air.
import { splash } from "@snapfzz/physz/environment.js";
import * as T from "three";
import type { Seat } from "./blaze.ts";
import { buildCabin, cabin, cabinSolids, lowZ, wideM } from "./cabin.ts";
import { foam } from "./laws.ts";
import { model } from "./models.ts";
import { runoff } from "./rinse.ts";
import { table } from "./splash.ts";
import { random } from "./stream.ts";
import { basin, height, shoreM, site } from "./terrain.ts";
import { valley } from "./valley.ts";
import { pattern, ripple, slopes } from "./world.ts";
import type { Setting } from "./yard.ts";

const { clamp, damp, lerp } = T.MathUtils;

export const lakeside: Setting = async ({ renderer, scene, camera, time }) => {
	site.cabin = true;
	const assets = await model("bob:alpine");
	const land = await valley(
		renderer,
		scene,
		(name) => (assets.getObjectByName(name) as T.Mesh).geometry.clone(),
		null,
		splash({ ...table, gravityMps2: pattern.gravityMps2 }),
	);
	land.lake.position.y = shoreM;
	land.splashes.render(renderer, camera, shoreM, 0);
	const house = buildCabin(land.scans, land.rocks, random(3), time);
	scene.add(house.group);
	const { cells } = cabin;
	const seats = cells.map(({ at, normal, size, kind }): Seat => {
		const [x, y, z] = at;
		const flat = normal[1] > 0.5;
		const thin = Math.min(...size) < 0.3;
		return {
			foot: flat
				? [x, y - 0.06, z]
				: [x, y - size[1] * 0.46, z + (thin ? 0 : 0.12)],
			span: Math.max(0.02, size[0] / 2 - (thin ? 0.1 : 0.28)),
			along: [1, 0],
			deep: kind === "roof" ? 0.5 : thin ? 0.22 : 0.42,
			bed: flat
				? [size[1] * 0.36 * normal[1], normal[2] / normal[1]]
				: undefined,
			// The roof of the porch is 2.75 m up at the wall.
			lid: z < 1.5 && !flat ? [2.7 - (y - size[1] * 0.46), 1.95] : undefined,
		};
	});
	const where = (test: (x: number, kind: string) => boolean) =>
		[...cells.keys()].filter((i) => test(seats[i].foot[0], cells[i].kind));
	// Fire lights the yard from three places and the rooms from inside.
	const lamps = [
		{ at: [-2.2, 1.6, 2.7], cells: where((x) => x < -1.1) },
		{ at: [0, 1.6, 2.7], cells: where((x) => Math.abs(x) <= 1.1) },
		{ at: [2.2, 1.6, 2.7], cells: where((x) => x > 1.1) },
	].map(({ at, cells }) => {
		const light = new T.PointLight(0xffb070, 0, 22);
		light.position.set(at[0], at[1], at[2]);
		return { light, cells, most: 420 };
	});
	const hearth = new T.PointLight(0xffa868, 0, 9);
	hearth.position.set(-1.2, 1.5, -1.2);
	lamps.push({
		light: hearth,
		cells: where((_, kind) => kind === "window" || kind === "door"),
		most: 160,
	});
	let waves: number[] | undefined;
	return {
		place: { ...cabin, solids: cabinSolids(height, shoreM) },
		// Her light blouse shows behind the dark glass and in the glow.
		who: [3],
		seats,
		states: house.states,
		sun: land.sun,
		sunlight: land.sunlight,
		sky: new T.Color(0.34, 0.42, 0.52),
		exposure: 1.3,
		turn: 0.34,
		edge: { half: wideM, at: [2.62, lowZ], columns: 60 },
		lamps,
		room: { x: [-6, 6], z: [4.7, 11.5] },
		ground: (x, z) => (basin(x, z) < -0.5 ? height(x, z) : undefined),
		// Ground, steps or porch under a point.
		floor: (x, z) =>
			Math.abs(x) < 3.6 && z < 3.5
				? lerp(0.35, 0.05, clamp((z - 2.75) / 0.75, 0, 1))
				: height(x, z),
		wets: runoff(house.wet, land.wetYard),
		animate(seconds, now, incident, spraying) {
			// Foam stays a while where the hose last hit the lake.
			const [x, , z] = incident.stream.path[incident.stream.path.length - 1];
			const beaten = spraying && incident.hits === "lake";
			if (beaten) land.struck.set(x, z, land.struck.z);
			land.struck.z = damp(land.struck.z, Number(beaten), 1 / foam[6], seconds);
			const { windMps } = incident.call;
			if (!waves || seconds) waves = ripple(seconds, windMps, waves);
			land.waterSlopes(slopes(waves));
			land.animate(now, 0, { windMps }, 0);
		},
	};
};
