import type { Plugin } from "./application.js";
import "./bindings.js";
import { SupportGraph } from "./links.js";
import { tuple } from "./systems.js";

export {
	flightStep,
	massProperties,
	thermalPair,
	thermalProperties,
} from "./bindings.js";
export function supports(
	body: number,
	anchors: readonly number[],
	links: readonly (readonly [number, number, number])[],
): Plugin {
	const valid = (id: number) =>
		Number.isInteger(id) && id >= 0 && id <= 0xffffffff;
	const ids = Object.freeze([...anchors]);
	if (!valid(body) || !ids.every(valid))
		throw RangeError("Invalid support graph");
	const fixed = Uint32Array.from(ids);
	const edges = Object.freeze(
		Array.from(links, (link) => {
			if (!link || link.length !== 3) throw RangeError("Invalid support graph");
			const [a, b, n] = link;
			if (!valid(a) || !valid(b) || a === b || !Number.isFinite(n) || n <= 0)
				throw RangeError("Invalid support graph");
			return Object.freeze([a, b, n]);
		}),
	);
	return {
		id: "supports",
		revision: "1",
		phase: "contact",
		config: Object.freeze({ body, anchors: ids, links: edges }),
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
