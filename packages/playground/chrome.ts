// Behaviour shared by every page. It runs before the scene, so navigation
// works while scans load and a failed start is reported.
import { audit } from "./audit.tsx";
import "./controls.tsx";

const about = document.getElementById("about")!;
const opener = document.getElementById("details")!;
function toggle(open: boolean) {
	if (!open && about.contains(document.activeElement)) opener.focus();
	about.hidden = !open;
	opener.setAttribute("aria-expanded", String(open));
}
opener.onclick = () => toggle(about.hidden);
document.getElementById("close")!.onclick = () => toggle(false);
// Other pages link to the model files here.
function models() {
	if (location.hash !== "#models") return;
	const files = document.querySelector<HTMLDetailsElement>("#models");
	if (!files) return;
	toggle(true);
	files.open = true;
	files.scrollIntoView();
	history.replaceState(null, "", location.pathname);
}
window.addEventListener("hashchange", models);
models();
window.addEventListener("keydown", (event) => {
	// A menu or dialog that closes on this key has claimed it.
	if (event.key !== "Escape" || event.defaultPrevented) return;
	if (!document.querySelector(":popover-open")) toggle(false);
});

// The throw and boxing pages have no clock to stop.
audit(() => {
	const play = document.getElementById("play");
	if (play?.textContent === "Pause") play.click();
});

function failed(event: ErrorEvent | PromiseRejectionEvent) {
	if (!("loading" in document.body.dataset)) return;
	const alert = document.querySelector("[role=alert]")!;
	alert.textContent ||=
		"The scene could not start. Check that WebGL 2 and hardware acceleration are on, then reload.";
	const cause = "reason" in event ? event.reason : event.error;
	alert.textContent += ` Reason: ${cause?.message ?? cause?.type ?? "unknown"}`;
	document.body.dataset.loading = "failed";
	const live = document.getElementById("live");
	if (live) live.textContent = "NOT RUNNING";
}
document.getElementById("retry")!.onclick = () => location.reload();
window.addEventListener("error", failed);
window.addEventListener("unhandledrejection", failed);
