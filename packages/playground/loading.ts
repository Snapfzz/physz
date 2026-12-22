// What people see until the scene has drawn its first frame. build.ts writes
// the panel and the size of every file the page fetches, so the bar counts
// real bytes. chrome.ts reports a failed start.
const panel = document.getElementById("loading")!;
const label = document.getElementById("progress")!;
const bar = panel.querySelector<HTMLElement>(".bar")!;
const count = panel.querySelector<HTMLElement>(".bytes")!;
const total = Number(panel.dataset.bytes);
const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1);
let done = 0;

function say(text: string) {
	if (label.textContent !== text) label.textContent = text;
}
function received(bytes: number) {
	done += bytes;
	const part = Math.min(1, done / total);
	bar.classList.toggle("known", part < 1);
	bar.style.setProperty("--value", String(part));
	bar.ariaValueNow = String(Math.round(part * 100));
	count.textContent = `${megabytes(done)} of ${megabytes(total)} MB`;
	if (part === 1) say("Building the scene");
}
say("Starting physics");

/** Counts the bytes of a hosted file while it arrives, then loads it. */
export async function asset<T>(url: string, load: (url: string) => Promise<T>) {
	if (url.startsWith("data:")) return load(url);
	say("Loading scans");
	const parts: BlobPart[] = [];
	try {
		const response = await fetch(url);
		if (!response.ok) throw Error(`${response.status} for ${url}`);
		const reader = response.body!.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			parts.push(value);
			received(value.length);
		}
	} catch (cause) {
		panel.querySelector("[role=alert]")!.textContent =
			"A scene file did not arrive. Check your connection, then try again.";
		throw Error("Could not load " + url, { cause });
	}
	const local = URL.createObjectURL(new Blob(parts));
	try {
		return await load(local);
	} finally {
		URL.revokeObjectURL(local);
	}
}

const painted = () =>
	new Promise((next) => requestAnimationFrame(() => setTimeout(next)));

/** Names the next blocking step and waits until that name is on screen. */
export async function step(name: string) {
	say(name);
	await painted();
}

/** Call after the first draw. Opens the page once the GPU has finished it. */
export async function shown() {
	await painted();
	const gl = document.querySelector("canvas")!.getContext("webgl2")!;
	const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
	gl.flush();
	while (
		!gl.isContextLost() &&
		gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED
	)
		await painted();
	gl.deleteSync(fence);
	for (const part of document.querySelectorAll<HTMLElement>("main > [inert]"))
		part.inert = false;
	document.querySelector("article")!.ariaBusy = "false";
	bar.role = null;
	say("Scene ready");
	delete document.body.dataset.loading;
}
