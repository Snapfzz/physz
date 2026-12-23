// The Code button: the sources of this page in a read-only editor.
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@goozz-ui/ui/dialog";
import type * as Monaco from "monaco-editor";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { behind, Choice, type Option } from "./ui.tsx";

const calls: Option[] = [
	['from "@snapfzz/physz', "SDK imports"],
	["initialize()", "Runtime"],
	["createApplication(hz", "Cloth · 60 Hz"],
	["physz.launchOnSand(", "Throw"],
	["hillside({", "Water"],
	["physz.sample(", "Heat"],
	["app.step()", "Simulation step"],
	["pendulum.advance(dt)", "Bag → Three.js"],
];
type Amd = {
	require: {
		config(options: object): void;
		(modules: string[], ready: () => void): void;
	};
	monaco: typeof Monaco;
};
let ready: Promise<typeof Monaco> | undefined;
const monaco = () => {
	ready ??= new Promise((done) => {
		const loader = document.createElement("script");
		loader.src = "./vs/loader.js";
		loader.onload = () => {
			const amd = window as unknown as Amd;
			const vs =
				location.protocol === "file:"
					? "./vs"
					: new URL("./vs", document.baseURI).href;
			amd.require.config({ paths: { vs } });
			amd.require(["vs/editor/editor.main"], () => done(amd.monaco));
		};
		document.head.append(loader);
	});
	return ready;
};

function Editor({ code, call }: { code: string; call: string }) {
	const host = useRef<HTMLDivElement>(null);
	const [editor, setEditor] =
		useState<Monaco.editor.IStandaloneCodeEditor | null>(null);
	useEffect(() => {
		let made: Monaco.editor.IStandaloneCodeEditor | undefined;
		let gone = false;
		void monaco().then(({ editor }) => {
			if (gone) return;
			made = editor.create(host.current!, {
				language: "typescript",
				theme: "vs-dark",
				readOnly: true,
				automaticLayout: true,
				minimap: { enabled: false },
				ariaLabel: "PhysZ SDK in Three.js",
			});
			setEditor(made);
		});
		return () => {
			gone = true;
			made?.getModel()?.dispose();
			made?.dispose();
		};
	}, []);
	useEffect(() => {
		editor?.setValue(code);
		editor?.setScrollTop(0);
	}, [editor, code]);
	useEffect(() => {
		const line = editor
			?.getModel()
			?.findMatches(call, false, false, true, null, false)[0]
			?.range.startLineNumber;
		if (!line) return;
		editor.setPosition({ lineNumber: line, column: 1 });
		editor.revealLineInCenter(line);
	}, [editor, call]);
	return (
		<div id="editor">
			{!editor && <pre>{code}</pre>}
			<div ref={host} />
		</div>
	);
}

function List(props: {
	id: string;
	name: string;
	value: string;
	options: Option[];
	set: (value: string) => void;
}) {
	const { id, name, value, options, set } = props;
	const by = `${id}-name`;
	return (
		<div className="pick">
			<span id={by} className="gz-sr-only">
				{name}
			</span>
			<select
				{...behind}
				id={id}
				value={value}
				onChange={(event) => set(event.target.value)}
			>
				{options.map(([key, text]) => (
					<option key={key} value={key}>
						{text ?? key}
					</option>
				))}
			</select>
			<Choice {...{ by, value, options, set }} />
		</div>
	);
}
function Source({ pause }: { pause: () => void }) {
	const [open, setOpen] = useState(false);
	const [sources] = useState<Record<string, string>>(() =>
		JSON.parse(document.getElementById("snapshot")!.textContent!),
	);
	const names = Object.keys(sources);
	const [file, setFile] = useState(names[0]);
	const [call, setCall] = useState(calls[0][0]);
	useEffect(() => {
		document.getElementById("audit")!.onclick = () => {
			pause();
			setOpen(true);
		};
	}, [pause]);
	return (
		<Dialog open={open} onOpenChange={setOpen}>
			<DialogContent id="source">
				<DialogHeader>
					<DialogTitle>Source of this page</DialogTitle>
					<DialogDescription>
						Read only. Download the ZIP to run and change it.
					</DialogDescription>
				</DialogHeader>
				<div className="row">
					<List
						id="files"
						name="File"
						value={file}
						options={names.map((name) => [name])}
						set={(name) => {
							setFile(name);
							setCall(calls[0][0]);
						}}
					/>
					{file === "world.ts" && (
						<List
							id="jump"
							name="Jump to a PhysZ call"
							value={call}
							options={calls}
							set={setCall}
						/>
					)}
				</div>
				<Editor code={sources[file]} call={call} />
			</DialogContent>
		</Dialog>
	);
}
export function audit(pause: () => void) {
	const root = document.createElement("div");
	document.body.append(root);
	createRoot(root).render(<Source pause={pause} />);
}
