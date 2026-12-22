import type * as Monaco from "monaco-editor";

export function audit(pause: () => void) {
	const dialog = document.querySelector<HTMLDialogElement>("#source")!;
	const files = document.querySelector<HTMLSelectElement>("#files")!;
	const jump = document.querySelector<HTMLSelectElement>("#jump")!;
	const host = document.getElementById("editor")!;
	let initialized = false;
	document.getElementById("audit")!.onclick = () => {
		pause();
		dialog.showModal();
		if (initialized) return;
		initialized = true;
		const sources: Record<string, string> = JSON.parse(
			document.getElementById("snapshot")!.textContent!,
		);
		files.replaceChildren(
			...Object.keys(sources).map((path) => new Option(path, path)),
		);
		let show = () => {
			host.textContent = sources[files.value];
		};
		const fits = () => {
			jump.hidden = files.value !== "world.ts";
		};
		fits();
		files.onchange = () => {
			fits();
			jump.selectedIndex = 0;
			show();
		};
		show();
		const loader = document.createElement("script");
		loader.src = "./vs/loader.js";
		loader.onload = () => {
			const amd = window as unknown as {
				require: {
					config(options: object): void;
					(modules: string[], ready: () => void): void;
				};
				monaco: typeof Monaco;
			};
			amd.require.config({
				paths: {
					vs:
						location.protocol === "file:"
							? "./vs"
							: new URL("./vs", document.baseURI).href,
				},
			});
			amd.require(["vs/editor/editor.main"], () => {
				host.replaceChildren();
				const api = amd.monaco.editor;
				const editor = api.create(host, {
					language: "typescript",
					theme: "vs-dark",
					readOnly: true,
					automaticLayout: true,
					minimap: { enabled: false },
					ariaLabel: "PhysZ SDK in Three.js",
				});
				show = () => {
					editor.setValue(sources[files.value]);
					editor.setScrollTop(0);
				};
				jump.onchange = () => {
					const line = editor
						.getModel()!
						.findMatches(jump.value, false, false, true, null, false)[0]
						?.range.startLineNumber;
					if (line) {
						editor.setPosition({ lineNumber: line, column: 1 });
						editor.revealLineInCenter(line);
						editor.focus();
					}
				};
				show();
			});
		};
		document.head.append(loader);
	};
}
