// The opening of a call: what burns, where it is, who waits, and the time that
// is left. It is filmed in the live scene, so its last frame is the first frame
// of play. Directed with Cinetic v3: one line at a time and one place to read.
import type { Vec } from "./calls.ts";

/** Where the camera stands, what it looks at and its field of view. */
export type Pose = { at: Vec; to: Vec; fov: number };
type Shot = {
	/** Seconds. */
	long: number;
	from: Pose;
	/** Where the shot ends. Without it, where the player stands. */
	to?: Pose;
	line: string;
	/** Seconds into the shot. */
	reads: number;
	/** Share of the time before the engine that has passed at the end. */
	aged?: number;
	sound?: "ignite" | "hit" | "wind";
};
const pose = (at: Vec, to: Vec, fov: number): Pose => ({ at, to, fov });

export const overtures: Record<string, Shot[]> = {
	house: [
		{
			long: 2,
			from: pose([-3.3, 1.42, 2.15], [-2.05, 1.78, 0.4], 34),
			to: pose([-3.0, 1.5, 3.0], [-1.95, 1.95, 0.4], 38),
			line: "One spark",
			reads: 0.35,
			aged: 0.35,
			sound: "ignite",
		},
		{
			long: 2.5,
			from: pose([-6.5, 1.5, 14], [0.8, 3.6, 0], 40),
			to: pose([-5.6, 2.9, 16.5], [0.8, 4.4, 0], 40),
			line: "Nobody else for miles",
			reads: 0.15,
			aged: 1,
			sound: "wind",
		},
		{
			long: 1.7,
			from: pose([1.5, 1.66, 3.1], [1.95, 1.98, 0.3], 34),
			to: pose([1.56, 1.68, 2.7], [1.92, 2.01, 0.3], 32),
			line: "One person inside",
			reads: 0.08,
			sound: "hit",
		},
		{
			long: 1.8,
			from: pose([1.7, 1.9, 6.4], [0.5, 2.1, 0], 46),
			line: "#",
			reads: 0.05,
		},
	],
	alley: [
		{
			// The fire shows in the wet ground first, then on the house.
			long: 2.1,
			from: pose([-0.9, 0.42, -2.6], [-3, -0.55, -5], 36),
			to: pose([-0.75, 0.5, -2.3], [-3.3, 1.25, -5], 40),
			line: "Everyone is asleep",
			reads: 0.35,
			aged: 0.45,
			sound: "ignite",
		},
		{
			long: 2.4,
			from: pose([0.5, 8.2, 1.6], [-0.3, 1.5, -13], 46),
			to: pose([0.4, 5.9, 0.6], [-0.3, 2.2, -14], 46),
			line: "One way in",
			reads: 0.12,
			aged: 1,
			sound: "wind",
		},
		{
			long: 1.8,
			from: pose([0.6, 5.05, -8.9], [-3.4, 4.85, -11.35], 30),
			to: pose([0.3, 5.1, -9.05], [-3.4, 4.9, -11.35], 27),
			line: "Two people above",
			reads: 0.08,
			sound: "hit",
		},
		{
			long: 1.8,
			from: pose([1.1, 1.9, 1.3], [0.2, 2.3, -10], 46),
			line: "#",
			reads: 0.05,
		},
	],
};

export type Film = {
	pose: Pose;
	line: string;
	/** Seconds since the line came in. Negative before it. */
	read: number;
	aged: number;
	sound?: Shot["sound"];
	/** The last shot shows the time that is left. */
	last: boolean;
	left: number;
};
const mix = (a: number, b: number, s: number) => a + (b - a) * s;
const blend = (a: Vec, b: Vec, s: number) =>
	a.map((v, i) => mix(v, b[i], s)) as Vec;
/** Fast at first, then a long settle. */
const settle = (s: number) => 1 - (1 - s) ** 3;

export function overture(id: string, home: () => Pose) {
	const shots = overtures[id];
	const total = shots.reduce((sum, { long }) => sum + long, 0);
	let heard = -1;
	return {
		total,
		at(time: number): Film | undefined {
			if (time >= total) return;
			let i = 0;
			let t = time;
			while (t >= shots[i].long) t -= shots[i++].long;
			const { long, from, to, line, reads, aged, sound } = shots[i];
			const share = t / long;
			const end = to ?? home();
			const s = to ? share : settle(share);
			const before = shots.slice(0, i).reduce((v, q) => q.aged ?? v, 0);
			const first = heard !== i;
			heard = i;
			return {
				pose: {
					at: blend(from.at, end.at, s),
					to: blend(from.to, end.to, s),
					fov: mix(from.fov, end.fov, s),
				},
				line,
				read: t - reads,
				aged: aged ? mix(before, aged, share) : before,
				sound: first ? sound : undefined,
				last: i === shots.length - 1,
				left: total - time,
			};
		},
	};
}
