// Rebuild packages/playground/assets from Poly Haven CC0 scans.
// PLAYWRIGHT_HOST=<dir> bun packages/playground/bake.ts <cache dir>
// Downloads about 700 MB on the first run. Every file is checked against the
// digest published by Poly Haven and listed in assets/SOURCES.json.
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { describe } from "./bake-trees.ts";
import { alps, gym } from "./scans.ts";

const cache = resolve(process.argv[2] ?? "dist/scans");
const out = import.meta.dir + "/assets/";
const agent = { headers: { "User-Agent": "asset-fetch/1.0" } };
const surface = ["Diffuse", "nor_gl", "Rough"];
// Destination, texture size in pixels.
const surfaces: Record<string, [string, string, number]> = {
	grass: ["forrest_ground_01", "2k", 1536],
	dirt: ["coast_sand_01", "2k", 1536],
	pebbles: ["ganges_river_pebbles", "2k", 1536],
	sand: ["gravelly_sand", "2k", 1024],
	timber: ["rough_wood", "2k", 1024],
	bark: ["bark_brown_02", "1k", 768],
	denim: ["denmin_fabric_02", "2k", 1024],
	leather: ["leather_red_02", "1k", 768],
	plaster: ["worn_mossy_plasterwall", "2k", 1024],
	concrete: ["dirty_concrete", "2k", 1024],
	paving: ["concrete_floor_02", "2k", 1536],
	rust: ["rusty_metal_04", "2k", 1024],
	iron: ["worn_corrugated_iron", "2k", 1024],
	litter: ["brown_mud_leaves_01", "2k", 1536],
	moss: ["forest_leaves_02", "2k", 1536],
};
// Without a window only the light is kept.
const skies: Record<string, [string, (readonly number[])?]> = {
	monbach: ["monbachtal_riverbank"],
	alps: ["alps_field", alps.window],
	gym: ["basement_boxing_ring", gym.window],
};
const models = ["rock_moss_set_01", "rock_moss_set_02", "grass_medium_01"];
// What stands in the alley: a scan, the parts of it, and its texture size in pixels.
const street: Record<string, [string, string, number]> = {
	leafy: ["potted_plant_02", "pot$|leaves", 1024],
	spiky: ["potted_plant_04", "", 512],
	tree: ["pachira_aquatica_01", "_d$", 1024],
	bush: ["pachira_aquatica_01", "_c$", 1024],
	pot: ["planter_pot_clay", "", 512],
	cooler: ["exterior_aircon_unit", "rusted", 1024],
	chair: ["plastic_monobloc_chair_01", "", 512],
	stool: ["painted_wooden_stool", "", 512],
	crate: ["plastic_crate_02", "", 512],
	bin: ["metal_trash_can", "can(_handle.*)?$", 512],
	bag: ["trashbag", "", 512],
	gas: ["small_lpg_tank", "", 512],
	tyre: ["old_tyre", "", 512],
};
// What lies and grows on the ground of the forest.
const woods: typeof street = {
	fern: ["fern_02", "", 1024],
	log: ["dead_tree_trunk", "", 1024],
	snag: ["dead_tree_trunk_02", "", 1024],
	stump: ["tree_stump_01", "", 1024],
	branch: ["dry_branches_medium_01", "", 1024],
};
const herbs: typeof street = {
	bush: ["searsia_lucida", "_[fg]_", 1024],
	shrub: ["shrub_03", "_[ac]$", 512],
	nettle: ["nettle_plant", "tall_a", 512],
	celandine: ["celandine_01", "_[abe]_", 512],
	dandelion: ["dandelion_01", "_[cd]_", 512],
};
/** Trees of the far pictures, in cells of two rows: a scan and the tree in it. */
const row = (id: string, trees: number[]) =>
	trees.map((tree): [string, number] => [id, tree]);
const trees = {
	conifers: [
		row("fir_tree_01", [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]),
		row("fir_sapling_medium", [0, 0, 1, 1, 2]),
	],
	mixed: [
		row("pine_tree_01", [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2]),
		[...row("pine_sapling_medium", [0, 1, 2]), ...row("tree_small_02", [0, 0])],
	],
};
/** Scans that bake-trees.ts takes apart. A tree may use the branches of one before it. */
const grown = [
	"fir_sapling_medium",
	"fir_tree_01",
	"pine_sapling_medium",
	"pine_tree_01",
	"tree_small_02",
];

const props = new Map(
	Object.entries({ street, woods, herbs }).flatMap(([file, list]) =>
		Object.values(list).map(([id]) => [id, file]),
	),
);

type Entry = { url: string; md5: string; size: number };
const sources: Record<string, unknown>[] = [];
async function save(entry: Entry, path: string) {
	const file = resolve(cache, path);
	const digest = (b: Uint8Array) => createHash("md5").update(b).digest("hex");
	if (!existsSync(file) || digest(readFileSync(file)) !== entry.md5) {
		const bytes = await (await fetch(entry.url, agent)).bytes();
		if (digest(bytes) !== entry.md5) throw Error("Digest mismatch " + path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, bytes);
	}
	return { url: entry.url, md5: entry.md5 };
}
async function pull(
	id: string,
	pick: (files: any) => Record<string, Entry>,
	used: string,
) {
	const api = "https://api.polyhaven.com/";
	const [files, info] = await Promise.all([
		fetch(api + "files/" + id, agent).then((r) => r.json()),
		fetch(api + "info/" + id, agent).then((r) => r.json()),
	]);
	const saved = [];
	for (const [path, entry] of Object.entries(pick(files)))
		saved.push(await save(entry, id + "/" + path));
	sources.push({
		id,
		used,
		page: "https://polyhaven.com/a/" + id,
		authors: Object.keys(info.authors),
		license: "CC0-1.0",
		files: saved,
	});
}
await Promise.all([
	...Object.entries(skies).map(([name, [id, window]]) =>
		pull(
			id,
			(f) => ({
				...(window && { "8k.hdr": f.hdri["8k"].hdr }),
				"1k.hdr": f.hdri["1k"].hdr,
			}),
			name,
		),
	),
	...Object.entries(surfaces).map(([name, [id, size]]) =>
		pull(
			id,
			(f) =>
				Object.fromEntries(
					surface.map((map) => [
						map + ".jpg",
						(f[map] ?? f.coll1 ?? f.col_01)[size].jpg,
					]),
				),
			name,
		),
	),
	...[...models, ...grown, ...props.keys()].map((id) =>
		pull(
			id,
			(f) => {
				const { include, ...main } = f.gltf["1k"].gltf;
				const alpha =
					f.twig_alpha ?? f.twigs_alpha ?? f.leaves_alpha ?? f.Alpha;
				return {
					"model.gltf": main,
					...include,
					...(alpha ? { "alpha.jpg": alpha["1k"].jpg } : {}),
				};
			},
			grown.includes(id) ? "trees" : (props.get(id) ?? id),
		),
	),
]);
sources.sort((a, b) => String(a.id).localeCompare(String(b.id)));
mkdirSync(out, { recursive: true });
// Assets from elsewhere, such as the mannequin of bake-body.ts, keep their entry.
sources.push(
	...JSON.parse(readFileSync(out + "SOURCES.json", "utf8")).filter(
		(s: { page: string }) => !s.page.startsWith("https://polyhaven.com/"),
	),
);
writeFileSync(out + "SOURCES.json", JSON.stringify(sources, null, "\t") + "\n");

const page = await Bun.build({
	entrypoints: [import.meta.dir + "/bake-page.ts"],
	target: "browser",
});
if (!page.success) throw new AggregateError(page.logs);
const code = await page.outputs[0].text();
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	maxRequestBodySize: 2 ** 28,
	async fetch(request) {
		const path = decodeURIComponent(new URL(request.url).pathname).slice(1);
		if (request.method === "PUT") {
			if (!/^[a-z-]+\.(webp|jpg|hdr|glb)$/.test(path))
				return new Response("name", { status: 400 });
			await Bun.write(out + path, await request.bytes());
			return new Response("ok");
		}
		if (!path)
			return new Response(
				"<!doctype html><script type=module src=/page.js></script>",
				{
					headers: { "content-type": "text/html" },
				},
			);
		if (path === "page.js")
			return new Response(code, {
				headers: { "content-type": "text/javascript" },
			});
		const file = Bun.file(resolve(cache, path));
		return (await file.exists()) && file.name!.startsWith(cache)
			? new Response(file)
			: new Response("missing", { status: 404 });
	},
});
const { chromium } = createRequire(
	resolve(process.env.PLAYWRIGHT_HOST!, "package.json"),
)("playwright");
const browser = await chromium.launch({ channel: "chrome" });
try {
	const tab = await browser.newPage();
	tab.on("console", (m: { text(): string }) => console.log(m.text()));
	tab.on("pageerror", (e: Error) => console.log(e.stack));
	await tab.goto(server.url.href);
	await tab.waitForFunction("window.bake");
	const jobs = process.argv[3]?.split(",") ?? [
		"skies",
		"surfaces",
		"trees",
		"twigs",
		"models",
		"street",
		"woods",
		"herbs",
	];
	const twigs = () => {
		const { high, pictures, page } = describe(cache, grown);
		writeFileSync(
			import.meta.dir + "/models/branches.json",
			JSON.stringify(page),
		);
		const maps = Object.fromEntries(
			grown.map((id) => {
				const files = readdirSync(`${cache}/${id}/textures`);
				const map = (kind: string) =>
					`${id}/textures/${files.find((f) => /twig|leaves/.test(f) && f.includes(kind))}`;
				return [id, [map("diff"), map("nor_gl"), `${id}/alpha.jpg`]];
			}),
		);
		return { high, pictures, maps };
	};
	const inputs: Record<string, unknown> = {
		skies,
		surfaces,
		trees,
		models,
		street,
		woods,
		herbs,
	};
	for (const job of jobs)
		await tab.evaluate(
			([name, input]: [string, unknown]) => (window as any).bake[name](input),
			[job, job === "twigs" ? twigs() : inputs[job]],
		);
} finally {
	await browser.close();
	server.stop(true);
}
