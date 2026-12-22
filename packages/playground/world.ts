import { initialize } from "@snapfzz/physz";
import {
	createApplication,
	type Frame,
	type Recording,
	restoreApplication,
} from "@snapfzz/physz/application.js";
import { fabricPose, fabricSystem, panel } from "@snapfzz/physz/cloth.js";
import { hillside, wavesStep } from "@snapfzz/physz/environment.js";
import { simulateBed } from "./guided-bed.ts";
export type Bed = { state: number[]; frame: number[] };
export type Pot = { kg: number; c: number };
export type Motion = {
	angle: number;
	twist: number;
	dent: number;
	point: ReturnType<ReturnType<typeof physz.launchOnSand>["advance"]> | null;
};
export const hz = 60;
// One sheet of silk, 1.6 m wide, drawn to 1.09 m along its beam by nine ties.
export const sheet = { columns: 41, rows: 32, spacingM: 0.04 };
export const pattern = {
	...panel(sheet.columns, sheet.rows, "silk", sheet.spacingM),
	pins: Array.from({ length: 9 }, (_, i) => 5 * i),
	thicknessM: 0.008,
};
export const gathered = 0.68;
/** Tie positions while the sheet is drawn along its beam in the first second. */
function ties(tick: number, dx: number): [number, number, number][] {
	const drawn = 1 - (1 - gathered) * Math.min(1, tick / hz);
	return pattern.pins.map((pin) => {
		const [x, y, z] = pattern.positions[pin];
		const fold = (pin / 5) % 2 ? 0.11 : -0.11;
		return [x * drawn + dx, y, z + fold * (1 - drawn)];
	});
}
export const stones = Array.from({ length: 9 }, (_, i) => i === 3 || i === 5);
export type Input = {
	wind: number;
	rain: number;
	heat: number;
	actions: string[];
};
const physz = await initialize();
// Prescribed response for a 6 m periodic patch, not a wind forecast.
let seed = 613;
function sample() {
	seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
	return seed / 4294967296;
}
const modes = Array.from({ length: 30 }, (_, i) => {
	const x = 3 + Math.floor(i * 1.55 + sample()),
		z = Math.round((sample() - 0.5) * x * 1.6);
	const gain = 0.015 / (x * Math.sqrt(1 + (x * x) / 140));
	return [
		x,
		z,
		gain,
		sample() * Math.PI * 2,
		0,
		-x,
		z,
		gain,
		sample() * Math.PI * 2,
		0,
	];
}).flat();
export function slopes(state: number[]) {
	return wavesStep(new Float64Array([0, 2, 0, 1.2, 6, 128, ...state])).subarray(
		state.length,
	);
}
export function valleyLake() {
	return hillside({
		id: "lake",
		columns: 8,
		pitchM: 0.5,
		roughness: 0.035,
		sediment: {
			criticalPa: 0.1,
			erodibilitySpM: 0.001,
			densityKgM3: 1500,
			capacityKgM3: 5,
			availableKgPerCell: 3.75,
		},
		bedM: Array.from(
			{ length: 160 },
			(_, i) => 0.005 * (19 - Math.floor(i / 8) + Math.abs((i % 8) - 3.5)),
		),

		depthM: 0.002,
		porosity: 0.4,
		intakeMps: 0.00001,
		drainMps: 0.0000002,
		evaporationMps: 0.0000001,
		lakeBedM: -2.25,
		lakeAreaM2: 100,
		arrivals: {
			seed: 613,
			receiver: 7,
			budget: 64,
			xM: -5,
			zM: -16,
			widthM: 10,
			lengthM: 10,
			stillAir: { diameterMm: 2, liquidKgM3: 1000 },
		},
		initialLakeM3: 200,
	});
}
export function createValley(
	surface: boolean,
	saved?: { log: Recording; frame: Frame },
) {
	const gustTicks = 90;
	const values = [1, 1, 4, 1000, pattern.gravityMps2, 120];
	for (const stone of stones) {
		values.push(2, 0, Number(stone));
		if (Number(stone)) values.push(0.5, 2.5, 0.5, 0.2, 80, 0);
	}

	let imprint: (x: number, z: number) => number;
	let body: ReturnType<typeof physz.suspendedBag>;
	const create = () =>
		createApplication(hz, [
			valleyLake(),
			{
				id: "gust",
				revision: "1",
				phase: "loads",
				config: { gustTicks },
				create: () => ({
					initial: 0,
					update({ previous, commands }) {
						return commands.length
							? gustTicks - 1
							: Math.max(0, (previous.gust as number) - 1);
					},
				}),
			},
			{
				id: "waves",
				revision: "linear-v1",
				phase: "integration",
				config: [2, 1.2, 6, ...modes],
				create: () => ({
					initial: modes,
					update({ previous, commands, dt }) {
						const wind = commands[0];
						if (typeof wind !== "number") throw Error("Missing wind");
						return Array.from(
							wavesStep(
								new Float64Array([
									dt,
									2,
									wind,
									1.2,
									6,
									0,
									...(previous.waves as number[]),
								]),
							),
						);
					},
				}),
			},
			{
				id: "pot",
				revision: "1",
				phase: "integration",
				config: "water@2",
				create: () => ({
					initial: { kg: 1, c: 20 },
					update({ previous, commands, dt }) {
						const heat = commands[0];
						if (typeof heat !== "number") throw Error("Missing heat input");
						return physz.sample(previous.pot as Pot, heat, 20, dt, "water@2");
					},
				}),
			},
			{
				id: "bed",
				revision: "1",
				phase: "integration",
				config: values,
				create: () => ({
					initial: null,
					update({ previous, commands }) {
						const prior = previous.bed as Bed | null;
						if (!prior && !commands.length) return null;
						const state = new Float64Array(
							prior && !commands.length ? prior.state : values,
						);
						simulateBed(state);
						const frame = simulateBed(state);
						return { state: Array.from(state), frame: Array.from(frame) };
					},
				}),
			},
			fabricSystem({
				...pattern,
				projectSphereSurface: surface,
			}),
			{
				id: "motion",
				revision: "2",
				phase: "deformation",
				config: { bagKg: 35 },
				create() {
					const pendulum = physz.suspendedBag(35);
					body = pendulum;
					let shot: ReturnType<typeof physz.launchOnSand> | undefined;
					imprint = (x, z) => shot?.imprint(x, z) ?? 0;
					return {
						initial: null,
						dispose() {
							pendulum.dispose();
							shot?.dispose();
						},
						update({ commands, dt }) {
							for (const action of commands) {
								if (action === "hit") pendulum.strike(36, 1.2, 0.04);
								if (action === "throw") {
									shot?.dispose();
									shot = physz.launchOnSand(36, 50, true);
								}
							}
							const p = pendulum.advance(dt);
							return {
								angle: p.angle,
								twist: p.twist,
								dent: p.dent,
								point: shot?.advance(dt) ?? null,
							};
						},
					};
				},
			},
		]);
	if (saved?.log.commands.some((c) => c.tick > saved.log.ticks))
		throw RangeError("Valley checkpoints require committed commands");
	let app = saved
		? restoreApplication(create, saved.log, saved.frame)
		: create();
	// Recreate private WASM handles only on failure. The playground has no commit
	// listeners and schedules commands for the next tick only.
	function recover() {
		const before = app.readState();
		const log = app.recording();
		const priorBody = body;
		const priorImprint = imprint;
		let restored: typeof app;
		try {
			// This viewer discards the rejected tick so users can correct its inputs.
			restored = restoreApplication(
				create,
				{ ...log, commands: log.commands.filter((c) => c.tick <= before.tick) },
				before,
			);
		} catch (error) {
			body = priorBody;
			imprint = priorImprint;
			throw error;
		}
		const failed = app;
		app = restored;
		failed.dispose();
	}
	function simulate(input: Input, wind: number, dx: number) {
		const tick = app.readState().tick;
		const next = tick + 1;
		app.enqueue({ tick: next, target: "waves", value: wind });
		const rainMm = input.rain / hz / 3600;
		app.enqueue({ tick: next, target: "lake", value: rainMm });
		for (const action of input.actions) {
			if (action === "gust")
				app.enqueue({ tick: next, target: "gust", value: action });
			else
				app.enqueue({
					tick: next,
					target: action === "drop" ? "bed" : "motion",
					value: action,
				});
		}
		app.enqueue({ tick: next, target: "pot", value: input.heat });
		app.enqueue({
			tick: tick + 1,
			target: "cloth",
			value: fabricPose({
				pins: ties(next, dx),
				windMps: [0, 0, wind],
				sphere: { center: [dx, 1.08, -0.17], radiusM: 0.24 },
				exposure: { rainKg: rainMm, heatJ: 0 },
			}),
		});
		return app.step();
	}

	function step(input: Input) {
		const tick = app.readState().tick;
		const remaining = input.actions.includes("gust")
			? gustTicks
			: (app.readState().state.gust as number);
		const wind = remaining > 0 ? 4 : input.wind;
		const dx = 0.14 * Math.sin(tick / 80);
		try {
			const frame = simulate(input, wind, dx);
			return { frame, wind, dx };
		} catch (error) {
			try {
				recover();
			} catch (recovery) {
				throw new AggregateError(
					[error, recovery],
					"World recovery failed. Reset required.",
				);
			}
			throw error;
		}
	}
	return {
		step,
		readState: () => app.readState(),
		checkpoint: () => ({ log: app.recording(), frame: app.readState() }),
		dispose: () => app.dispose(),
		imprint: (x: number, z: number) => imprint(x, z),
		displacement: (x: number, y: number, z: number) =>
			body.displacement(x, y, z),
	};
}
