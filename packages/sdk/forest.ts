import { Forest, initSync } from "./bridge.js";
import { bytes } from "./embedded.js";

// The page may already run the thermal core, which is the same module.
initSync({
	module: await WebAssembly.compile(
		Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)),
	),
});
/** A forest from a description. See governances/docs/UNIVERSE.md. */
export { Forest };
