import { cp, mkdir, rm } from "node:fs/promises";
import { renderToStaticMarkup } from "react-dom/server";
import { zipSync } from "three/addons/libs/fflate.module.js";
import { Nav, type Parts, pages, Scene } from "./pages.tsx";

const archive: Record<string, Uint8Array> = {};
const site: Record<string, Uint8Array> = {};
const encode = (value: string) => new TextEncoder().encode(value);
const tree = Bun.file("dist/birch.glb");
const assets = ["alpine", "shot", "glove", "heavybag"];
const models: Parts["models"] = [];
for (const name of [...assets, ...((await tree.exists()) ? ["birch"] : [])]) {
	const path = "models/" + name + ".glb";
	const bytes = await (name === "birch"
		? tree
		: Bun.file(import.meta.dir + "/" + path)
	).bytes();
	archive[path] = bytes;
	await Bun.write("dist/" + path, bytes);
	models.push([path, `${name}.glb, ${name === "birch" ? "Tripo3D" : "Bob"}`]);
}
for (const name of ["rocks.glb", "grass.glb", "SOURCES.json"]) {
	const path = `assets/${name}`;
	archive[path] = await Bun.file(`${import.meta.dir}/${path}`).bytes();
	await Bun.write(`dist/${path}`, archive[path]);
	if (name.endsWith("glb")) models.push([path, `${name}, Poly Haven scan`]);
}
// The interface kit: one style sheet, three of its fonts and their licence.
const kit = new URL(".", import.meta.resolve("@goozz-ui/ui/styles.css"))
	.pathname;
const licence = await Bun.file(`${kit}fonts/OFL-GoozzSans.txt`).bytes();
archive["assets/OFL-GoozzSans.txt"] = licence;
await Bun.write("dist/assets/OFL-GoozzSans.txt", licence);
const faces = (await Bun.file(`${kit}fonts.css`).text())
	.split("\n")
	.filter((line) => /Text-(Regular|SemiBold)\.|Display-SemiBold\./.test(line))
	.join("")
	.replaceAll("./fonts/", "asset:");
const { version } = await Bun.file("package.json").json();
const sdk = `snapfzz-physz-${version}.tgz`;
const zip = "physz-playground.zip";

async function snapshot(files: string[]) {
	const sources: Record<string, string> = {};
	for (const file of files)
		sources[file] = await Bun.file(import.meta.dir + "/" + file).text();
	return JSON.stringify(sources).replaceAll("<", "\\u003c");
}
for (const item of ["min/vs", "LICENSE", "ThirdPartyNotices.txt"])
	await cp(
		"node_modules/monaco-editor/" + item,
		item === "min/vs" ? "dist/vs" : "dist/vs/" + item,
		{ recursive: true },
	);

const dir = import.meta.dir;
const licenses = await Promise.all([
	Bun.file("LICENSE").text(),
	Bun.file(
		new URL("./THIRD_PARTY_NOTICES", import.meta.resolve("@snapfzz/physz")),
	).text(),
	Bun.file(new URL("../LICENSE", import.meta.resolve("three"))).text(),
]);
await mkdir("dist", { recursive: true });
async function bundle(entry: string) {
	const build = await Bun.build({
		entrypoints: [`${dir}/${entry}.ts`],
		target: "browser",
		minify: true,
		define: { "process.env.NODE_ENV": '"production"' },
	});
	if (!build.success) throw new AggregateError(build.logs);
	return (await build.outputs[0].text()).replaceAll("</script", "<\\/script");
}
const sheet = faces + (await Bun.file(`${kit}styles.css`).text());
const bar =
	(await Bun.file(`${dir}/nav.css`).text()) +
	pages
		.map(
			({ file }) =>
				`.still-${file}{background-image:url("asset:still-${file}.webp")}`,
		)
		.join("");
const style = bar + (await Bun.file(`${dir}/chrome.css`).text());
const owed = await Promise.all(
	["@goozz-ui/ui", "radix-ui", "react"].map(async (name) => {
		const [home] = Bun.resolveSync(name, kit).split("/dist/");
		return `${name}\n${await Bun.file(`${home.replace(/\/index.js$/, "")}/LICENSE`).text()}`;
	}),
);
const chrome = `/*${owed.join("\n")}*/\n${await bundle("chrome")}`;
const text = (value: string) =>
	value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
for (const page of pages) {
	const { file: name } = page;
	const data = await snapshot(page.sources);
	for (const [file, code] of Object.entries(
		JSON.parse(data) as Record<string, string>,
	))
		archive["examples/" + file] = encode(code);
	const source = await bundle(page.script);
	const grown = await tree.exists();
	const inlined = new Map<string, string>();
	const linked = new Map<string, string>();
	let bytes = 0;
	if (name === "world" && !grown) {
		inlined.set("tripo:birch", "");
		linked.set("tripo:birch", "");
	}
	for (const token of new Set(
		(sheet + style + source).match(
			/asset:[\w-]+\.(webp|glb|hdr|woff2)|(bob|tripo):[a-z\d-]+/g,
		),
	)) {
		if (inlined.has(token)) continue;
		const [kind, id] = token.split(":");
		const path = kind === "asset" ? `assets/${id}` : `models/${id}.glb`;
		const from =
			kind === "tripo"
				? tree
				: Bun.file(
						id.startsWith("Goozz") ? `${kit}fonts/${id}` : `${dir}/${path}`,
					);
		const file = await from.bytes();
		if (source.includes(token)) bytes += file.length;
		const type = {
			glb: "model/gltf-binary",
			webp: "image/webp",
			woff2: "font/woff2",
		}[path.split(".")[1]];
		inlined.set(
			token,
			`data:${type ?? "application/octet-stream"};base64,${Buffer.from(file).toString("base64")}`,
		);
		linked.set(token, path);
		site[path] = file;
	}
	const fill = (code: string, urls: Map<string, string>) => {
		for (const [token, url] of urls) code = code.replaceAll(token, url);
		return code;
	};
	const write = (parts: Partial<Parts>, urls: Map<string, string>) => {
		const hosted = urls === linked;
		return `<!doctype html><html lang="en" data-material="business" data-palette="black"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${page.title} · PhysZ</title>
<meta name="description" content="${text(page.description)}">
<meta name="theme-color" content="#141414">${hosted ? '<link rel="stylesheet" href="goozz.css">' : `<style>${fill(sheet, urls)}</style>`}<style>${fill(style, urls)}</style>
<body data-loading>${renderToStaticMarkup(<Scene page={page} parts={{ version, models, bytes: 0, ...parts }} />)}
<script id="snapshot" type="application/json">${data}</script>
${hosted ? '<script type="module" src="chrome.js"></script>' : `<script type="module">${chrome}</script>`}<script type="module">/*${licenses.join("\n").replaceAll("*/", "* /").replaceAll("</script", "<\\/script")}*/
${fill(source, urls)}</script></body></html>`;
	};
	// Files on a disk have no site around them.
	const offline = (html: string) =>
		html.replace(/href="\/(\w*)([#"])/g, (_, path, end) =>
			pages.some(({ file }) => file === path)
				? `href="${path}.html${end}`
				: `href="https://snapfzz.com/${path}${end}`,
		);
	await Bun.write(`dist/${name}.html`, offline(write({ zip, sdk }, inlined)));
	archive[`${name}.html`] = encode(offline(write({}, inlined)));
	// The hosted copy loads shared files once.
	site[`${name}.html`] = encode(write({ zip, sdk, bytes }, linked));
	console.log(`Open dist/${name}.html`);
}
site["goozz.css"] = encode(sheet.replaceAll("asset:", "assets/"));
site["chrome.js"] = encode(chrome);
archive["index.html"] = encode(
	'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=forest.html"><a href="forest.html">Open PhysZ</a>',
);
for (const path of new Bun.Glob("vs/**/*").scanSync({
	cwd: "dist",
	onlyFiles: true,
}))
	archive[path] = await Bun.file("dist/" + path).bytes();
archive.LICENSE = await Bun.file("LICENSE").bytes();
archive["README.txt"] = encode(
	`PhysZ ${version}. Extract the entire ZIP, then open index.html in a current browser. The forest draws with WebGPU, and slowly without it. The other pages need WebGL 2. No server or installation required. The HTML includes the runtime and embedded models. The models/ directory contains matching GLB references. The examples/ folder contains TypeScript excerpts for inspection, not a build workspace. Tripo3D assets, if included, are separate from the code license. Source code: https://github.com/Snapfzz/physz`,
);
await Bun.write("dist/physz-playground.zip", zipSync(archive, { level: 1 }));
// The hosted copy reuses every archived file that has no smaller version.
await rm("dist/site", { recursive: true, force: true });
for (const [path, bytes] of Object.entries({ ...archive, ...site }))
	if (path !== "README.txt") await Bun.write(`dist/site/${path}`, bytes);
// The host refuses files above 25 MiB, so its build splits the ZIP beside this
// folder. It also reads the version and commit from here.
const run = (cmd: string[], cwd = ".") => {
	const { success, stdout, stderr } = Bun.spawnSync(cmd, { cwd });
	if (!success) throw new Error(stderr.toString());
	return stdout.toString().trim();
};
run(
	["bun", "pm", "pack", "--ignore-scripts", "--destination", ".."],
	"dist/sdk",
);
await cp(`dist/${sdk}`, `dist/site/${sdk}`);
const [commit, date] = run(["git", "log", "-1", "--format=%H %cs"]).split(" ");
await Bun.write(
	"dist/site/version.json",
	JSON.stringify({ version, commit, date }),
);
await Bun.write(
	"dist/site/nav.html",
	renderToStaticMarkup(<Nav version={version} />),
);
await Bun.write("dist/site/nav.css", bar.replaceAll("asset:", "assets/"));
