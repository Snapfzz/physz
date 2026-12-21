import { mkdir } from "node:fs/promises";

const dir = import.meta.dir;
await mkdir("dist", { recursive: true });
for (const [name, entry, template] of [
	["world", "world", "world"],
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
	const page = await Bun.file(`${dir}/${template}.html`).text();
	let code = await build.outputs[0].text();
	for (const name of ["embers", "alpine"]) {
		const marker = "plate:" + name;
		if (code.includes(marker))
			code = code.replaceAll(
				marker,
				"data:image/png;base64," +
					Buffer.from(
						await Bun.file(dir + "/" + name + ".png").arrayBuffer(),
					).toString("base64"),
			);
	}
	for (const asset of ["alpine", "shot", "glove", "heavybag"]) {
		const token = "bob:" + asset;
		if (code.includes(token))
			code = code.replaceAll(
				token,
				"data:model/gltf-binary;base64," +
					Buffer.from(
						await Bun.file(dir + "/models/" + asset + ".glb").arrayBuffer(),
					).toString("base64"),
			);
	}
	if (!page.includes("<!-- app -->"))
		throw new Error("Missing playground entry point");
	const licenses = await Promise.all(
		["LICENSE", "dist/sdk/THIRD_PARTY_NOTICES"].map((f) => Bun.file(f).text()),
	);
	const notice = await Bun.file("node_modules/three/LICENSE").text();
	await Bun.write(
		`dist/${name}.html`,
		page.replace(
			"<!-- app -->",
			() =>
				`<script type="module">/*${[...licenses, notice].join("\n").replaceAll("*/", "* /").replaceAll("</script", "<\\/script")}*/\n${code.replaceAll("</script", "<\\/script")}</script>`,
		),
	);
	console.log(`Open dist/${name}.html`);
}
