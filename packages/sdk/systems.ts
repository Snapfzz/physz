import {
	type Application,
	createApplication,
	type Plugin,
	type Value,
} from "./application.js";
import { decodeWorldPreset } from "./preset.js";
import type { initialize } from "./runtime.js";
import {
	materialProfile,
	spherePairs,
	validPadding,
	validSand,
} from "./shared.js";

export * from "./application.js";

type SDK = Awaited<ReturnType<typeof initialize>>;
type Material = {
	id: string;
	revision: number;
	source: string;
	illustrative: boolean;
} & (
	| {
			kind: "sand";
			restitution: number;
			friction: number;
			rolling: number;
			stoppingMps2: number;
	  }
	| { kind: "bag"; springPerS2: number; dampingPerS: number }
);
const sample = { revision: 1, source: "PhysZ demo", illustrative: true };
function sand(id: string): Material {
	const [restitution, friction, rolling, stoppingMps2] = materialProfile(
		id + "@1",
	);
	return {
		...sample,
		id,
		kind: "sand",
		restitution,
		friction,
		rolling,
		stoppingMps2,
	};
}
const [springPerS2, dampingPerS] = materialProfile("leather@1");
const defaults: Material[] = [
	sand("loose"),
	sand("packed"),
	{ ...sample, id: "leather", kind: "bag", springPerS2, dampingPerS },
];
export function materials(profiles: readonly Material[] = defaults) {
	const entries = new Map<string, Readonly<Material>>();
	for (const profile of profiles) {
		const p = Object.freeze({ ...profile });
		const key = p.id + "@" + p.revision;
		const coefficients =
			p.kind === "sand"
				? ([p.restitution, p.friction, p.rolling, p.stoppingMps2] as const)
				: ([p.springPerS2, p.dampingPerS] as const);
		if (
			typeof p.id !== "string" ||
			!p.id.trim() ||
			typeof p.source !== "string" ||
			!p.source.trim() ||
			typeof p.illustrative !== "boolean" ||
			!Number.isSafeInteger(p.revision) ||
			p.revision < 1 ||
			entries.has(key) ||
			!coefficients.every(Number.isFinite) ||
			!(p.kind === "sand"
				? validSand(p.restitution, p.friction, p.rolling, p.stoppingMps2)
				: p.kind === "bag" && validPadding(p.springPerS2, p.dampingPerS))
		)
			throw RangeError("Invalid profile " + key);
		entries.set(key, p);
	}
	return (key: string) => {
		const entry = entries.get(key);
		if (!entry) throw Error("Unknown material " + key);
		return entry;
	};
}
export function tuple(value: Value, n: number): number[] {
	if (
		!Array.isArray(value) ||
		value.length !== n ||
		!value.every(Number.isFinite)
	)
		throw TypeError("Invalid command");
	return value;
}

/** Supply one pair of XYZR samples in metres per tick. */
export function sphereContact(id: string): Plugin {
	return {
		id,
		revision: "sphere-contact@1",
		phase: "loads",
		config: null,
		create: () => ({
			initial: null,
			update({ commands }) {
				if (commands.length !== 1) throw TypeError("Expected one sphere pair");
				return (
					spherePairs(new Float64Array(tuple(commands[0], 8)), 1).length !== 0
				);
			},
		}),
	};
}

export function thermal(
	sdk: Pick<SDK, "create">,
	json: string,
	contact?: { provider: string; link: string },
): Plugin {
	const binding =
		contact === undefined
			? undefined
			: { provider: contact.provider, link: contact.link };
	if (
		binding &&
		(typeof binding.provider !== "string" ||
			!binding.provider.trim() ||
			!decodeWorldPreset(json).links.some((l) => l.id === binding.link))
	)
		throw TypeError("Invalid thermal contact binding");
	return {
		id: "thermal",
		phase: "integration",
		revision: binding ? "2" : "1",
		requires: binding ? [binding.provider] : [],
		config: binding ? { json, ...binding } : json,
		create(hz) {
			if (JSON.parse(json).hz !== hz) throw Error("Thermal clock mismatch");
			const world = sdk.create(json);
			const read = () => Array.from(world.readState().temperaturesK);
			return {
				initial: read(),
				dispose: world.dispose,
				update({ commands, tick, emit, input, previous }) {
					if (binding) {
						const { provider, link } = binding;
						const value = input(provider);
						if (typeof value !== "boolean")
							throw TypeError("Expected boolean contact");
						if (tick === 1 || previous[provider] !== value) {
							const change = { kind: "contact", link, value } as const;
							world.enqueue({ tick, ...change });
							emit(change);
						}
					}
					for (const c of commands) {
						if (
							!c ||
							typeof c !== "object" ||
							!("link" in c) ||
							typeof c.link !== "string" ||
							!("kind" in c) ||
							!("value" in c)
						)
							throw TypeError("Invalid thermal input");
						if (c.kind === "contact" && c.link === binding?.link)
							throw TypeError("Contact controlled by provider");
						if (c.kind === "contact" && typeof c.value === "boolean")
							world.enqueue({
								tick,
								kind: c.kind,
								value: c.value,
								link: c.link,
							});
						else if (c.kind === "conductance" && typeof c.value === "number")
							world.enqueue({
								tick,
								kind: c.kind,
								value: c.value,
								link: c.link,
							});
						else throw TypeError("Invalid thermal command");
					}
					world.step();
					for (const c of commands) emit(c);
					return read();
				},
			};
		},
	};
}

/** A stopped world's private solver may be ahead of its published frame. */
function requireCommitted(app: Application) {
	const { fault } = app.metrics();
	if (fault) throw Error("Fault in " + fault);
}

export function mechanics(sdk: SDK, resolve = materials()) {
	function shot(angleDegrees: number, impulseNs: number, key: string) {
		const material = materials([resolve(key)])(key);
		if (material.kind !== "sand") throw Error("Expected sand");
		const surface = material;
		let model: ReturnType<SDK["launchOnSand"]>;
		const app = createApplication(120, [
			{
				id: "shot",
				revision: "1",
				phase: "integration",
				config: { angleDegrees, impulseNs, material },
				create() {
					model = sdk.launchOnSand(angleDegrees, impulseNs, false, surface);
					let impacts = 0;
					return {
						initial: model.advance(0),
						dispose: model.dispose,
						update({ dt, emit, commands }) {
							if (commands.length) throw Error("Shot is launch-only");
							const p = model.advance(dt);
							if (p.impacts !== impacts) {
								impacts = p.impacts;
								emit({ kind: "impact", impacts });
							}
							return p;
						},
					};
				},
			},
		]);
		return {
			app,
			dispose: app.dispose,
			imprint(x: number, z: number) {
				requireCommitted(app);
				return model.imprint(x, z);
			},
			advance: (dt: number) =>
				app.advance(dt).state.shot as ReturnType<typeof model.advance>,
		};
	}
	function bag(massKg: number, key = "leather@1") {
		const material = materials([resolve(key)])(key);
		if (material.kind !== "bag") throw Error("Expected padding");
		const padding = material;
		let model: ReturnType<SDK["suspendedBag"]>;
		const app = createApplication(240, [
			{
				id: "bag",
				revision: "2",
				phase: "deformation",
				config: { material, massKg },
				create() {
					model = sdk.suspendedBag(
						massKg,
						padding.springPerS2,
						padding.dampingPerS,
					);
					return {
						dispose: model.dispose,
						initial: model.advance(0),
						update({ commands, dt, emit }) {
							for (const c of commands) {
								const [impulse, height, offset] = tuple(c, 3);
								model.strike(impulse, height, offset);
								emit({ kind: "strike", impulse });
							}
							return model.advance(dt);
						},
					};
				},
			},
		]);
		return {
			app,
			dispose: app.dispose,
			displacement(x: number, y: number, z: number) {
				requireCommitted(app);
				return model.displacement(x, y, z);
			},
			strike: (...args: Parameters<typeof model.strike>) =>
				app.enqueue({
					target: "bag",
					tick: app.readState().tick + 1,
					value: args,
				}),
			advance: (dt: number) =>
				app.advance(dt).state.bag as ReturnType<typeof model.advance>,
		};
	}
	return { shot, bag };
}
