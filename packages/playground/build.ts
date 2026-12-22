import { cp, mkdir, rm } from "node:fs/promises";
import { zipSync } from "three/addons/libs/fflate.module.js";

const archive: Record<string, Uint8Array> = {};
const site: Record<string, Uint8Array> = {};
const encode = (value: string) => new TextEncoder().encode(value);
const tree = Bun.file("dist/birch.glb");
const assets = ["alpine", "shot", "glove", "heavybag"];
const links = [];
for (const name of [...assets, ...((await tree.exists()) ? ["birch"] : [])]) {
	const path = "models/" + name + ".glb";
	const bytes = await (name === "birch"
		? tree
		: Bun.file(import.meta.dir + "/" + path)
	).bytes();
	archive[path] = bytes;
	await Bun.write("dist/" + path, bytes);
	links.push(
		`<a download href="${path}">${name}.glb, ${name === "birch" ? "Tripo3D" : "Bob"}</a>`,
	);
}
for (const name of [
	"rocks.glb",
	"grass.glb",
	"SOURCES.json",
	"hanken-OFL.txt",
]) {
	const path = `assets/${name}`;
	archive[path] = await Bun.file(`${import.meta.dir}/${path}`).bytes();
	await Bun.write(`dist/${path}`, archive[path]);
	if (name.endsWith("glb"))
		links.push(`<a download href="${path}">${name}, Poly Haven scan</a>`);
}
const { version } = await Bun.file("package.json").json();
const sdk = `snapfzz-physz-${version}.tgz`;
// Offline copies drop these links: nothing serves the files there.
const packages = `<p>Run it yourself: <a href="physz-playground.zip" download>playground ZIP</a>, all six scenes without a server, or the <a href="${sdk}" download>SDK package</a>, JavaScript and WebAssembly.</p>`;
const download =
	'<a id="download" class="button" href="physz-playground.zip" download>Download playground ZIP</a>';

// What each page's code viewer opens, first file first.
const listings: Record<string, string[]> = {
	world: ["world.ts", "viewer.ts", "guided-bed.ts"],
	playground: ["app.ts", "renderer.ts"],
	elements: ["elements.ts"],
	cloth: ["cloth.ts", "gown.ts", "drape.ts"],
	throw: ["throw.ts", "pose.ts"],
	boxing: ["boxing.ts"],
};
async function snapshot(page: string) {
	const sources: Record<string, string> = {};
	for (const file of listings[page])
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
	});
	if (!build.success) throw new AggregateError(build.logs);
	return (await build.outputs[0].text()).replaceAll("</script", "<\\/script");
}
const pages = [
	["world", "viewer", "world", "Alpine valley", "Weather, water and impacts"],
	["playground", "app", "index", "Campfire", "Boil a pot and let it cool"],
	["elements", "elements", "elements", "Fire and water", "Energy up close"],
	["cloth", "cloth", "cloth", "Cloth", "A silk gown, a panel and a cape"],
	["throw", "throw", "throw", "Shot put", "Three attempts into sand"],
	["boxing", "boxing", "boxing", "Heavy bag", "Punch it and watch it swing"],
];
const bar =
	(await Bun.file(`${dir}/nav.css`).text()) +
	pages
		.map(
			([name]) =>
				`.still-${name}{background-image:url("asset:still-${name}.webp")}`,
		)
		.join("");
const style = `<meta name="theme-color" content="#101314"><style>${bar}${await Bun.file(`${dir}/chrome.css`).text()}</style>`;
const chrome = `<script type="module">${await bundle("chrome")}</script>`;
const close =
	'<div class="brand"><span>Details</span><button id="close">Close</button></div>';
// Plain HTML, so it shows before any script arrives. loading.ts drives it.
const loading = (bytes: number) =>
	`<div id="loading" class="plate" data-bytes="${bytes}"><p id="progress" role="status">Loading the program</p><div class="bar" role="progressbar" aria-labelledby="progress"><i></i></div><p class="bytes" aria-hidden="true"></p><p role="alert"></p><button id="retry">Try again</button></div>`;
const github = "https://github.com/Snapfzz/physz";
// The one site bar. The product pages take it from dist/site/nav.html.
const nav = `<nav id="site" class="plate" aria-label="Site"><a class="home" href="/"><svg viewBox="122 82 278 376" aria-hidden="true"><path fill="#ff8a1f" d="M290 110 150 270h100l-40 160 160-200H260Z"/></svg>Snapfzz</a><a class="version" href="/physz">PhysZ ${version}</a><button popovertarget="menu">Menu</button><div id="menu" popover><div><button popovertarget="products-menu">Products</button><div id="products-menu" popover aria-label="Products"><a href="/physz"><b>PhysZ</b><span>Physics framework</span></a><a href="/hrlwm"><b>HRLWM</b><span>Historical world models</span></a></div></div><div><button popovertarget="scenes">Playground</button><div id="scenes" popover aria-label="Playground">${pages
	.map(
		([file, , , title, note]) =>
			`<a href="/${file}"><i class="still-${file}"></i><b>${title}</b><span>${note}</span></a>`,
	)
	.join(
		"",
	)}</div></div><a href="/#docs">Docs</a><a href="/#download">Download</a><a href="${github}">GitHub</a></div></nav>`;
const open =
	'<div class="open"><button id="audit">Code</button><button id="details" aria-controls="about" aria-expanded="false">Details</button></div>';
const credits = `<section><h2>About PhysZ</h2><p>Version ${version}, experimental. Physics in Rust and WebAssembly, drawn with Three.js.</p><p><a href="${github}">Source code</a>, Apache-2.0. <a href="/world#models">3D models</a></p>${packages}<p>Scans and skies by Poly Haven, CC0. Mannequin from GNM Body by Google, Apache-2.0. <a href="assets/SOURCES.json">Sources and authors</a></p><p>Typeface Hanken Grotesk, SIL Open Font License. <a href="assets/hanken-OFL.txt">Licence</a></p></section>`;
const viewer = (
	data: string,
) => `<dialog id="source" class="plate" aria-label="Source code of this page">
<form method="dialog"><h2>Source of this page, read only</h2><label class="pick"><span>File</span><select id="files"></select></label><select id="jump" aria-label="Jump to a PhysZ call"><option value="from &quot;@snapfzz/physz">SDK imports</option><option value="initialize()">Runtime</option><option value="createApplication(hz">Cloth · 60 Hz</option><option value="physz.launchOnSand(">Throw</option><option value="hillside({">Water</option><option value="physz.sample(">Heat</option><option value="app.step()">Simulation step</option><option value="pendulum.advance(dt)">Bag → Three.js</option></select><button>Close</button></form>
<div id="editor"></div></dialog>
<script id="snapshot" type="application/json">${data}</script>`;
for (const [name, entry, template] of pages) {
	let page = (await Bun.file(`${dir}/${template}.html`).text())
		.replace(
			"<!-- site -->",
			nav.replace(`href="/${name}"`, '$& aria-current="page"'),
		)
		.replace("<!-- open -->", open)
		.replace("<!-- close -->", close)
		.replace("<!-- credits -->", credits);
	const data = await snapshot(name);
	page = page.replace("<!-- app -->", (app) => `${viewer(data)}\n${app}`);
	for (const [file, code] of Object.entries(
		JSON.parse(data) as Record<string, string>,
	))
		archive["examples/" + file] = encode(code);
	if (name === "world")
		page = page
			.replace("<!-- models -->", links.join(""))
			.replace("<!-- download -->", download);
	const source = await bundle(entry);
	const grown = await tree.exists();
	const inlined = new Map<string, string>();
	const linked = new Map<string, string>();
	let bytes = 0;
	if (name === "world" && !grown) {
		inlined.set("tripo:birch", "");
		linked.set("tripo:birch", "");
	}
	for (const token of new Set(
		(style + source).match(
			/asset:[\w-]+\.(webp|glb|hdr|woff2)|plate:(embers|alpine)|(bob|tripo):[a-z]+/g,
		),
	)) {
		if (inlined.has(token)) continue;
		const [kind, id] = token.split(":");
		const path =
			kind === "asset"
				? `assets/${id}`
				: kind === "plate"
					? `assets/${id}.png`
					: `models/${id}.glb`;
		const from =
			kind === "tripo"
				? tree
				: Bun.file(`${dir}/${kind === "plate" ? `${id}.png` : path}`);
		const file = await from.bytes();
		if (source.includes(token)) bytes += file.length;
		const type = {
			glb: "model/gltf-binary",
			webp: "image/webp",
			png: "image/png",
			woff2: "font/woff2",
		}[path.split(".")[1]];
		inlined.set(
			token,
			`data:${type ?? "application/octet-stream"};base64,${Buffer.from(file).toString("base64")}`,
		);
		linked.set(token, path);
		site[path] = file;
	}
	const fill = (urls: Map<string, string>, bytes = 0) => {
		let code = source;
		let look = style;
		for (const [token, url] of urls) {
			code = code.replaceAll(token, url);
			look = look.replaceAll(token, url);
		}
		return page
			.replace("<!-- chrome -->", () => look)
			.replace("<article", '<article aria-busy="true"')
			.replace("</article>", `</article>${loading(bytes)}`)
			.replace(/class="plate dock"|class="picks"/g, "$& inert")
			.replace(
				"<!-- app -->",
				() =>
					`${chrome}<script type="module">/*${licenses.join("\n").replaceAll("*/", "* /").replaceAll("</script", "<\\/script")}*/\n${code}</script>`,
			);
	};
	if (!page.includes("<!-- app -->"))
		throw new Error("Missing playground entry point");
	// Files on a disk have no site around them.
	const html = fill(inlined).replace(/href="\/(\w*)([#"])/g, (_, path, end) =>
		pages.some(([file]) => file === path)
			? `href="${path}.html${end}`
			: `href="https://snapfzz.com/${path}${end}`,
	);
	await Bun.write(`dist/${name}.html`, html);
	archive[`${name}.html`] = encode(
		html.replace(download, "").replace(packages, ""),
	);
	// The hosted copy loads shared files once.
	site[`${name}.html`] = encode(fill(linked, bytes));
	console.log(`Open dist/${name}.html`);
}
archive["index.html"] = encode(
	'<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=world.html"><a href="world.html">Open PhysZ</a>',
);
for (const path of new Bun.Glob("vs/**/*").scanSync({
	cwd: "dist",
	onlyFiles: true,
}))
	archive[path] = await Bun.file("dist/" + path).bytes();
archive.LICENSE = await Bun.file("LICENSE").bytes();
archive["README.txt"] = encode(
	`PhysZ ${version}. Extract the entire ZIP, then open index.html in a WebGL 2 browser. No server or installation required. The HTML includes the runtime and embedded models. The models/ directory contains matching GLB references. The examples/ folder contains TypeScript excerpts for inspection, not a build workspace. Tripo3D assets, if included, are separate from the code license. Source code: https://github.com/Snapfzz/physz`,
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
await Bun.write("dist/site/nav.html", nav);
await Bun.write("dist/site/nav.css", bar.replaceAll("asset:", "assets/"));
