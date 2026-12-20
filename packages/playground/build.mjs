import { mkdir } from "node:fs/promises";

const dir = import.meta.dir;
const build = await Bun.build({
	entrypoints: [`${dir}/app.mjs`],
	target: "browser",
});
if (!build.success) throw new AggregateError(build.logs);
const page = await Bun.file(`${dir}/index.html`).text();
const code = await build.outputs[0].text();
if (!page.includes("<!-- app -->"))
	throw new Error("Missing playground entry point");
await mkdir("dist", { recursive: true });
await Bun.write(
	"dist/playground.html",
	page.replace("<!-- app -->", () => `<script type="module">${code}</script>`),
);
console.log("Open dist/playground.html");
