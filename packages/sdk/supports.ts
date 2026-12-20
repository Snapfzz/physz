export { mass_properties } from "./links.js";

import type { Plugin } from "./application.js";
import { bytes } from "./linkbytes.js";
import { initSync, SupportGraph } from "./links.js";
import { tuple } from "./systems.js";

initSync({ module: Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)) });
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
