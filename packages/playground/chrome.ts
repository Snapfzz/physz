// Behaviour shared by every page. It runs before the scene, so navigation
// works while scans load and a failed start is reported.
import { audit } from "./audit.ts";

const about = document.getElementById("about")!;
const opener = document.getElementById("details")!;
function toggle(open: boolean) {
	if (!open && about.contains(document.activeElement)) opener.focus();
	about.hidden = !open;
	opener.setAttribute("aria-expanded", String(open));
}
opener.onclick = () => toggle(about.hidden);
document.getElementById("close")!.onclick = () => toggle(false);
// Every page's Download menu links to the model files here.
function models() {
	if (location.hash !== "#models") return;
	const files = document.querySelector<HTMLDetailsElement>("#models");
	if (!files) return;
	document.getElementById("get")!.hidePopover();
	toggle(true);
	files.open = true;
	files.scrollIntoView();
	history.replaceState(null, "", location.pathname);
}
window.addEventListener("hashchange", models);
models();
window.addEventListener("keydown", (event) => {
	if (event.key !== "Escape" || event.target instanceof HTMLSelectElement)
		return;
	if (!document.querySelector(":popover-open, dialog[open]")) toggle(false);
});

// The throw and boxing pages have no clock to stop.
audit(() => {
	const play = document.getElementById("play");
	if (play?.textContent === "Pause") play.click();
});

function failed() {
	if (!("loading" in document.body.dataset)) return;
	const alert = document.querySelector("[role=alert]")!;
	alert.textContent ||=
		"The scene could not start. Check that WebGL 2 and hardware acceleration are on, then reload.";
	document.body.dataset.loading = "failed";
	const live = document.getElementById("live");
	if (live) live.textContent = "NOT RUNNING";
}
document.getElementById("retry")!.onclick = () => location.reload();
window.addEventListener("error", failed);
window.addEventListener("unhandledrejection", failed);
