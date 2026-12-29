import { Forest, initSync, Leaves } from "./forestbridge.js";
import { bytes } from "./forestbytes.js";

initSync({
	module: await WebAssembly.compile(
		Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0)),
	),
});
/** A forest from a description. See governances/docs/UNIVERSE.md. */
export { Forest };
/** Leaves that the rain of a forest strikes. Only a picture needs them. */
export { Leaves };
