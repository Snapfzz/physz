import { initialize } from "@snapfzz/physz";
import {
	createApplication,
	type Frame,
	type Recording,
	restoreApplication,
} from "@snapfzz/physz/application.js";
import { fabricPose, fabricSystem, panel } from "@snapfzz/physz/cloth.js";
import {
	breezeModes,
	flame,
	forcing,
	hillside,
	plunge,
	steam,
	windWavesStep,
} from "@snapfzz/physz/environment.js";
import { height, shoreM } from "./terrain.ts";

/** Ticks since release and each stone's centre above the still lake. */
export type Rocks = {
	ticks: number;
	bodies: { heightM: number; speedMps: number }[];
};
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
function ties(tick: number): [number, number, number][] {
	const drawn = 1 - (1 - gathered) * Math.min(1, tick / hz);
	return pattern.pins.map((pin) => {
		const [x, y, z] = pattern.positions[pin];
		const fold = (pin / 5) % 2 ? 0.11 : -0.11;
		return [x * drawn, y, z + fold * (1 - drawn)];
	});
}
export type Input = {
	wind: number;
	rain: number;
	heat: number;
	actions: string[];
};
const physz = await initialize();
/** Seconds after release in which the lake still shows the stones' waves. */
export const entryS = 9;
/** Stones of the rock drop: place, size and gap to the still lake (m). The bed
 * under each is the ground that the scene draws. */
export const rocks = [
	{ x: -1.25, z: -9.9, radiusM: 0.13, clearanceM: 2.5 },
	{ x: 1.15, z: -9.2, radiusM: 0.095, clearanceM: 1.9 },
].map((rock) => ({
	...rock,
	densityKgM3: 2650,
	depthM: shoreM - height(rock.x, rock.z),
}));
/** Their fall and the waves they leave, solved once in Rust. */
export const plunges = rocks.map(
	({ radiusM, densityKgM3, clearanceM, depthM }) =>
		plunge({
			radiusM,
			densityKgM3,
			clearanceM,
			depthM,
			gravityMps2: pattern.gravityMps2,
			seconds: entryS,
			extentM: 7,
			times: entryS * hz + 1,
			radii: 256,
		}),
);
// The one wind of this valley, off the lake and to the right, along x and z.
// Cloth, water, smoke, rain and grass all receive it from `forcing`.
const heading = [0.6, 0.8] as const;
const modes = Array.from(breezeModes(613, 30, heading));
export function slopes(state: number[]) {
	return windWavesStep(0, 2, 0, 0, 1.2, 6, 128, state).subarray(state.length);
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
/** Heights in m above the fuel bed and the spout at which Rust reports the gas. */
export const samples = 64;
export const reach = { fire: 3, steam: 1.8 };
const heights = (top: number) =>
	Array.from({ length: samples }, (_, i) => (top * i) / (samples - 1));
const heightsM = { fire: heights(reach.fire), steam: heights(reach.steam) };
/** The air at the campfire, from the heat and the water its pot exchanged. The
 * shares, smoke, humidity and droplet size are inputs of this scene. */
export function campfireAir(input: {
	heatW: number;
	rain: number;
	windMps: [number, number, number];
	beforeKg: number;
	afterKg: number;
}) {
	const air = { airC: 20, windMps: input.windMps };
	return {
		...air,
		// Three-stone fires pass 14 to 15% to the pot and give 700 to 1400 mg of
		// smoke per MJ delivered (Jetter et al. 2012).
		fire: flame({
			...air,
			deliveredW: input.heatW,
			efficiency: 0.145,
			radiantShare: 0.2,
			bedRadiusM: 0.24,
			smokeKgPerJ: 1e-9,
			smokeM2PerKg: 8700,
			heightsM: heightsM.fire,
		}),
		steam: steam({
			...air,
			beforeKg: input.beforeKg,
			afterKg: input.afterKg,
			seconds: 1 / hz,
			humidity: input.rain > 0 ? 0.95 : 0.55,
			dropletRadiusM: 5e-6,
			heightsM: heightsM.steam,
		}),
	};
}
export function createValley(saved?: { log: Recording; frame: Frame }) {
	// The sky before the first tick: calm and dry, no gust left.
	const sky = (input: Input | null, gustLeftS: number) =>
		forcing({
			rainMmPerHour: input?.rain ?? 0,
			windMps: input?.wind ?? 0,
			heading,
			gustMps: 4,
			gustS: 1.5,
			gustLeftS,
			gustStarts: input?.actions.includes("gust") ?? false,
			dropMm: 2,
			seconds: 1 / hz,
		});
	type Sky = ReturnType<typeof forcing>;

	let imprint: (x: number, z: number) => number;
	let body: ReturnType<typeof physz.suspendedBag>;
	const create = () =>
		createApplication(hz, [
			valleyLake(),
			{
				id: "weather",
				revision: "forcing-v1",
				phase: "loads",
				config: { heading: [...heading] },
				create: () => ({
					initial: sky(null, 0),
					update({ commands }) {
						if (commands.length !== 1) throw Error("Missing weather");
						return commands[0];
					},
				}),
			},
			{
				id: "waves",
				revision: "linear-v2",
				phase: "integration",
				config: [2, 1.2, 6, ...heading, ...modes],
				create: () => ({
					initial: modes,
					update({ previous, commands, dt }) {
						const wind = commands[0];
						if (!Array.isArray(wind)) throw Error("Missing wind");
						const [x, , z] = wind as number[];
						return Array.from(
							windWavesStep(dt, 2, x, z, 1.2, 6, 0, previous.waves as number[]),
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
				id: "rocks",
				revision: "plunge-v1",
				phase: "integration",
				config: rocks,
				create: () => ({
					initial: null,
					update({ previous, commands }) {
						const prior = previous.rocks as Rocks | null;
						if (!prior && !commands.length) return null;
						const ticks = commands.length ? 1 : (prior as Rocks).ticks + 1;
						const row = Math.min(ticks, entryS * hz);
						return {
							ticks,
							bodies: plunges.map(({ stone }) => ({
								heightM: stone[row][0],
								speedMps: stone[row][1],
							})),
						};
					},
				}),
			},
			fabricSystem(pattern),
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
	function simulate(input: Input, now: Sky) {
		const tick = app.readState().tick;
		const next = tick + 1;
		app.enqueue({ tick: next, target: "weather", value: now });
		app.enqueue({ tick: next, target: "waves", value: now.windMps });
		app.enqueue({ tick: next, target: "lake", value: now.rainMm });
		for (const action of input.actions) {
			if (action === "gust") continue;
			app.enqueue({
				tick: next,
				target: action === "drop" ? "rocks" : "motion",
				value: action,
			});
		}
		app.enqueue({ tick: next, target: "pot", value: input.heat });
		app.enqueue({
			tick: tick + 1,
			target: "cloth",
			value: fabricPose({
				pins: ties(next),
				windMps: now.windMps,
				sphere: null,
				exposure: { rainKg: now.rainKgM2, heatJ: 0 },
			}),
		});
		return app.step();
	}

	function step(input: Input) {
		try {
			const { weather, pot } = app.readState().state;
			const { gustLeftS } = weather as Sky;
			const now = sky(input, gustLeftS);
			const frame = simulate(input, now);
			const camp = campfireAir({
				heatW: input.heat,
				rain: input.rain,
				windMps: now.windMps,
				beforeKg: (pot as Pot).kg,
				afterKg: (frame.state.pot as Pot).kg,
			});
			return { frame, sky: now, camp };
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
