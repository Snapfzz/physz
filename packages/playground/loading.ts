// What people see until the scene has drawn its first frame. build.tsx writes
// the panel and the size of every file the page fetches, so the bar counts
// real bytes. chrome.ts reports a failed start.
// Node checks import scene modules for their geometry and have no page.
const page = globalThis.document as Document | undefined;
const part = (name: string) => page?.querySelector(name) as HTMLElement;
const panel = part("#loading");
const label = part("#progress");
const bar = part("#loading .gz-progress");
const fill = part("#loading .gz-progress__fill");
const count = part("#loading .bytes");
const total = Number(panel?.dataset.bytes);
const megabytes = (bytes: number) => (bytes / 1e6).toFixed(1);
let done = 0;

function say(text: string) {
	if (label.textContent !== text) label.textContent = text;
}
function received(bytes: number) {
	done += bytes;
	const share = Math.min(1, done / total);
	// The sweep covers the steps that have no size.
	if (share < 1) delete bar.dataset.pending;
	else bar.dataset.pending = "true";
	fill.style.transform = share < 1 ? `translateX(${100 * share - 100}%)` : "";
	bar.ariaValueNow = String(Math.round(share * 100));
	count.textContent = `${megabytes(done)} of ${megabytes(total)} MB`;
	if (share === 1) say("Building the scene");
}
if (page) say("Starting physics");

/** Counts the bytes of a hosted file while it arrives, then loads it. A page in
 * one file holds its assets as data URLs. The frame around it may block or
 * replace `fetch` and refuse blob URLs, so only a hosted file needs either. */
export async function asset<T>(url: string, load: (file: Blob) => Promise<T>) {
	say("Loading scans");
	const parts: BlobPart[] = [];
	if (url.startsWith("data:"))
		parts.push(
			Uint8Array.from(atob(url.slice(url.indexOf(",") + 1)), (c) =>
				c.charCodeAt(0),
			),
		);
	else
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
	return load(new Blob(parts));
}

/** Decodes a picture without giving it an address, which a frame may refuse. */
export const bitmap = (file: Blob, imageOrientation?: ImageOrientation) =>
	createImageBitmap(file, {
		imageOrientation,
		premultiplyAlpha: "none",
		colorSpaceConversion: "none",
	});

const painted = () =>
	new Promise((next) => requestAnimationFrame(() => setTimeout(next)));

/** Names the next blocking step and waits until that name is on screen. */
export async function step(name: string) {
	say(name);
	await painted();
}

async function drawn(gl: WebGL2RenderingContext) {
	const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
	gl.flush();
	while (
		!gl.isContextLost() &&
		gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED
	)
		await painted();
	gl.deleteSync(fence);
}

/** Call after the first draw. Opens the page once the GPU has finished it. */
export async function shown() {
	await painted();
	const canvas = document.querySelector("canvas")!;
	const gl = canvas.getContext("webgl2");
	if (gl) await drawn(gl);
	else
		await canvas
			.getContext("webgpu")!
			.getConfiguration()!
			.device.queue.onSubmittedWorkDone();
	for (const node of document.querySelectorAll<HTMLElement>("main [inert]"))
		node.inert = false;
	document.querySelector("article")!.ariaBusy = "false";
	bar.role = null;
	say("Scene ready");
	delete document.body.dataset.loading;
}
