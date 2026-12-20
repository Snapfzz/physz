import { mkdir } from "node:fs/promises";

const dir = import.meta.dir;
await mkdir("dist", { recursive: true });
for (const [name, entry, template] of [
	["playground", "app", "index"],
	["elements", "elements", "elements"],
	["throw", "throw", "throw"],
]) {
	const build = await Bun.build({
		entrypoints: [`${dir}/${entry}.ts`],
		target: "browser",
		minify: true,
	});
	if (!build.success) throw new AggregateError(build.logs);
	const page = await Bun.file(`${dir}/${template}.html`).text();
	const code = await build.outputs[0].text();
	if (!page.includes("<!-- app -->"))
		throw new Error("Missing playground entry point");
	const licenses = await Promise.all(
		["LICENSE", "dist/sdk/THIRD_PARTY_NOTICES"].map((f) => Bun.file(f).text()),
	);
	if (name === "throw")
		licenses.push(await Bun.file("node_modules/cannon-es/LICENSE").text());
	const notice =
		name !== "playground"
			? await Bun.file("node_modules/three/LICENSE").text()
			: "";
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
