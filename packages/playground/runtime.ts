import { initializeThermal } from "../../dist/sdk/runtime.js";

const controller = new AbortController();
function unload(event: PageTransitionEvent) {
	if (!event.persisted) controller.abort();
}
window.addEventListener("pagehide", unload);
export const { sample, waterNetWatts } = await initializeThermal(
	controller.signal,
);
window.removeEventListener("pagehide", unload);
