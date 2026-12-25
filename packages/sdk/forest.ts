import { Forest, initSync } from "./forestbridge.js";
import { bytes } from "./forestbytes.js";

initSync({
	module: await WebAssembly.compile(
		Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)),
	),
});
/** A forest from a description. See governances/docs/UNIVERSE.md. */
export { Forest };
