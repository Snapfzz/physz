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
		`<a download href="${path}">${name === "birch" ? "tripo" : "bob"}:${name} → ${path}</a>`,
	);
}
for (const name of ["rocks.glb", "grass.glb", "SOURCES.json"]) {
	const path = `assets/${name}`;
	archive[path] = await Bun.file(`${import.meta.dir}/${path}`).bytes();
	await Bun.write(`dist/${path}`, archive[path]);
	if (name.endsWith("glb"))
		links.push(`<a download href="${path}">Poly Haven scan → ${path}</a>`);
}
const download =
	'<a id="download" href="physz-playground.zip" download>Download playground ZIP</a>';

async function snapshot() {
	const sources: Record<string, string> = {};
	for (const file of ["world.ts", "viewer.ts", "guided-bed.ts"])
		sources[file] = await Bun.file(import.meta.dir + "/" + file).text();
	for (const item of ["min/vs", "LICENSE", "ThirdPartyNotices.txt"])
		await cp(
			"node_modules/monaco-editor/" + item,
			item === "min/vs" ? "dist/vs" : "dist/vs/" + item,
			{ recursive: true },
		);
	return JSON.stringify(sources).replaceAll("<", "\\u003c");
}

const dir = import.meta.dir;
const licenses = await Promise.all([
	Bun.file("LICENSE").text(),
	Bun.file(
		new URL("./THIRD_PARTY_NOTICES", import.meta.resolve("@snapfzz/physz")),
	).text(),
	Bun.file(new URL("../LICENSE", import.meta.resolve("three"))).text(),
]);
await mkdir("dist", { recursive: true });
for (const [name, entry, template] of [
	["world", "viewer", "world"],
	["playground", "app", "index"],
	["elements", "elements", "elements"],
	["throw", "throw", "throw"],
	["boxing", "boxing", "boxing"],
	["cloth", "cloth", "cloth"],
]) {
	const build = await Bun.build({
		entrypoints: [`${dir}/${entry}.ts`],
		target: "browser",
		minify: true,
	});
	if (!build.success) throw new AggregateError(build.logs);
	let page = await Bun.file(`${dir}/${template}.html`).text();
	if (name === "world") {
		const data = await snapshot();
		page = page
			.replace("<!-- sources -->", () => data)
			.replace("<!-- models -->", links.join(""))
			.replace("<!-- download -->", download);
		for (const [name, code] of Object.entries(
			JSON.parse(data) as Record<string, string>,
		))
			archive["examples/" + name] = encode(code);
	}
	const source = await build.outputs[0].text();
	const grown = await tree.exists();
	const inlined = new Map<string, string>();
	const linked = new Map<string, string>();
	if (name === "world" && !grown) {
		inlined.set("tripo:birch", "");
		linked.set("tripo:birch", "");
	}
	for (const token of new Set(
		source.match(
			/asset:[\w-]+\.(webp|glb|hdr)|plate:(embers|alpine)|(bob|tripo):[a-z]+/g,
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
		const bytes = await from.bytes();
		const type = {
			glb: "model/gltf-binary",
			webp: "image/webp",
			png: "image/png",
		}[path.split(".")[1]];
		inlined.set(
			token,
			`data:${type ?? "application/octet-stream"};base64,${Buffer.from(bytes).toString("base64")}`,
		);
		linked.set(token, path);
		site[path] = bytes;
	}
	const fill = (urls: Map<string, string>) => {
		let code = source;
		for (const [token, url] of urls) code = code.replaceAll(token, url);
		return page.replace(
			"<!-- app -->",
			() =>
				`<script type="module">/*${licenses.join("\n").replaceAll("*/", "* /").replaceAll("</script", "<\\/script")}*/\n${code.replaceAll("</script", "<\\/script")}</script>`,
		);
	};
	if (!page.includes("<!-- app -->"))
		throw new Error("Missing playground entry point");
	const html = fill(inlined);
	await Bun.write(`dist/${name}.html`, html);
	archive[`${name}.html`] = encode(html.replace(download, ""));
	// The hosted copy loads shared files once. The ZIP is too large for the host.
	site[`${name}.html`] = encode(fill(linked).replace(download, ""));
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
	"Extract the entire ZIP, then open index.html in a WebGL 2 browser. No server or installation required. The HTML includes the runtime and embedded models. The models/ directory contains matching GLB references. The examples/ folder contains TypeScript excerpts for inspection, not a build workspace. Tripo3D assets, if included, are separate from the code license.",
);
await Bun.write("dist/physz-playground.zip", zipSync(archive, { level: 1 }));
// The hosted copy reuses every archived file that has no smaller version.
await rm("dist/site", { recursive: true, force: true });
for (const [path, bytes] of Object.entries({ ...archive, ...site }))
	if (path !== "README.txt") await Bun.write(`dist/site/${path}`, bytes);
