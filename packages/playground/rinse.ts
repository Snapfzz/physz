// Where hose water goes after it lands on the cabin: over the roofs, down the wall
// and into the ground. PhysZ moves it, this file lays out the sheets and packs what
// they hold for the shaders.
import { gloss, physicalLaw, rinse } from "@snapfzz/physz/environment.js";
import * as T from "three";
import type { Incident } from "./brigade.ts";
import { lowZ, ridgeZ, roofRows, wall, wideM } from "./cabin.ts";
import { spatter } from "./stream.ts";
import { plot } from "./terrain.ts";

/** One step of the sheets, s. */
const tick = 1 / 15;

type Splash = [column: number, row: number, radiusM: number, kg: number];
export function sheet(
	columns: number,
	cellM: number,
	rows: [number, number][],
	/** What takes up the water, as `soaks` in Rust names it. */
	surface: string,
) {
	const [takesKgPerM2, takesS, keepsM] = physicalLaw(`soaks/${surface}`);
	const data = new Uint16Array(2 * columns * rows.length);
	const map = new T.DataTexture(
		data,
		columns,
		rows.length,
		T.RGFormat,
		T.HalfFloatType,
	);
	map.minFilter = map.magFilter = T.LinearFilter;
	map.needsUpdate = true;
	const self = {
		map,
		cells: new Float64Array(2 * columns * rows.length),
		wet: false,
		step(splashes: Splash[]) {
			if (!self.wet && !splashes.length) return new Float64Array(columns);
			self.wet = true;
			const next = rinse({
				columns,
				cellM,
				seconds: tick,
				takesKgPerM2,
				takesS,
				keepsM,
				rows,
				splashes,
				cells: self.cells,
			});
			self.cells = next.cells;
			return next.drainedKg;
		},
		show() {
			// The shader reads the share taken up first, then the film.
			for (let i = 0; i < data.length; i += 2) {
				data[i] = T.DataUtils.toHalfFloat(self.cells[i + 1]);
				data[i + 1] = T.DataUtils.toHalfFloat(self.cells[i]);
			}
			map.needsUpdate = true;
		},
		dry() {
			self.cells.fill(0);
			self.wet = false;
			self.show();
		},
	};
	return self;
}

export function runoff(
	into: { value: (T.Texture | null)[] },
	ground: (looks: { wet: number; pooled: number }[]) => void,
) {
	const wide = (2 * wideM) / 60;
	const roof = sheet(60, wide, roofRows(34), "timber");
	const face = sheet(
		56,
		(2 * wall.half) / 56,
		Array.from({ length: 20 }, () => [(wall.top - wall.foot) / 20, 1]),
		"timber",
	);
	const soil = sheet(
		plot.columns,
		plot.cellM,
		Array.from({ length: plot.rows }, () => [plot.cellM, 0]),
		"trodden-soil",
	);
	into.value = [roof.map, face.map];
	const land = () =>
		ground(
			gloss(
				Array.from({ length: plot.columns * plot.rows }, (_, i) => ({
					filmM: soil.cells[2 * i],
					held: soil.cells[2 * i + 1],
				})),
			),
		);
	let since = 0;
	const pending = {
		roof: [] as Splash[],
		face: [] as Splash[],
		soil: [] as Splash[],
	};
	/** Water that lands on the ground around x and z. */
	const wets = (x: number, z: number, radiusM: number, kg: number) => {
		pending.soil.push([
			(x - plot.x) / plot.cellM,
			(z - (plot.z - plot.rows * plot.cellM)) / plot.cellM,
			radiusM,
			kg,
		]);
	};
	return {
		/** Water that runs off the lower roof, kg per step and column. */
		drips: new Float64Array(60),
		dry() {
			for (const one of [roof, face, soil]) one.dry();
			land();
		},
		/** Takes the water of one step of the call to the sheets. */
		land({ stream }: Incident, kind: string) {
			const { path, normal, staysKg, splatteredKg, spreadM } = stream;
			if (!staysKg || kind === "room" || kind === "lake") return;
			const [x, y, z] = path[path.length - 1];
			const { awayM, radiusM } = spatter(stream, false);
			if (kind === "ground") {
				wets(x, z, Math.max(0.3, spreadM), staysKg);
				wets(x, z, radiusM, splatteredKg);
				return;
			}
			// The floor of the porch sheds it all over its front edge.
			if (kind !== "roof" && normal[1] > 0.5) {
				for (const kg of [staysKg, splatteredKg])
					wets(x, Math.max(z, 3.1), 0.9, kg);
				return;
			}
			if (kind === "roof") {
				if (z > ridgeZ)
					pending.roof.push([
						(x + wideM) / wide,
						(34 * (z - ridgeZ)) / (lowZ - ridgeZ),
						spreadM,
						staysKg,
					]);
			} else
				pending.face.push([
					(28 * (x + wall.half)) / wall.half,
					(20 * (wall.top - y)) / (wall.top - wall.foot),
					spreadM,
					staysKg,
				]);
			// What flies back falls to the ground in front.
			wets(x, Math.max(z + awayM, 1.6), radiusM, splatteredKg);
		},
		step(seconds: number) {
			since += seconds;
			if (since < tick) return;
			since = Math.min(since - tick, tick);
			this.drips = roof.step(pending.roof);
			this.drips.forEach((kg, i) => {
				if (kg > 1e-5) wets(-wideM + (i + 0.5) * wide, lowZ + 0.05, 0.3, kg);
			});
			face.step(pending.face).forEach((kg, i) => {
				if (kg > 1e-4)
					wets(-wall.half + ((i + 0.5) * wall.half) / 28, 2.9, 0.35, kg);
			});
			soil.step(pending.soil);
			pending.roof = [];
			pending.face = [];
			pending.soil = [];
			if (roof.wet) roof.show();
			if (face.wet) face.show();
			if (soil.wet) land();
		},
	};
}
