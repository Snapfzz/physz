import type { Plugin } from "./application.js";
import { bytes } from "./linkbytes.js";
import {
	flight_step,
	initSync,
	mass_properties,
	SupportGraph,
	thermal_pair,
	thermal_properties,
} from "./links.js";
import { tuple } from "./systems.js";

initSync({ module: Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)) });
// Keep generated WASM declarations out of the ES2022 consumer API.
export const flightStep: (
	state: Float64Array,
	acceleration: number,
	hz: number,
) => void = flight_step;
export const massProperties: (
	shape: number,
	x: number,
	y: number,
	z: number,
	source: number,
	value: number,
	spin: boolean,
) => Float64Array = mass_properties;
export const thermalProperties: (
	unit: number,
	t: number,
	source: number,
	value: number,
	mass: number,
) => Float64Array = thermal_properties;
export const thermalPair: (
	a: number,
	b: number,
	ca: number,
	cb: number,
	g: number,
	hz: number,
) => Float64Array = thermal_pair;
export function supports(
	body: number,
	anchors: readonly number[],
	links: readonly (readonly [number, number, number])[],
): Plugin {
	const valid = (id: number) =>
		Number.isInteger(id) && id >= 0 && id <= 0xffffffff;
	if (
		!valid(body) ||
		!anchors.every(valid) ||
		links.some(
			([a, b, n]) =>
				!valid(a) || !valid(b) || a === b || !Number.isFinite(n) || n <= 0,
		)
	)
		throw RangeError("Invalid support graph");
	const fixed = Uint32Array.from(anchors);
	const edges = links.map((e) => [...e]);
	return {
		id: "supports",
		revision: "1",
		phase: "contact",
		config: { body, anchors: Array.from(fixed), links: edges },
		create() {
			const graph = SupportGraph.empty();
			try {
				for (const [a, b, n] of edges) graph.connect(a, b, n);
				return {
					initial: graph.supported(body, fixed),
					dispose: () => graph.free(),
					update({ commands, emit }) {
						for (const c of commands) {
							const [id, x, y, z] = tuple(c, 4);
							if (!valid(id) || id >= edges.length)
								throw RangeError("Unknown link");
							if (graph.hit(id, x, y, z)) emit({ kind: "break", id });
						}
						return graph.supported(body, fixed);
					},
				};
			} catch (e) {
				graph.free();
				throw e;
			}
		},
	};
}
