import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { notices } from "../packages/sdk/notices.ts";

const read = (f: string) => readFileSync(f, "utf8");
const json = (f: string) => JSON.parse(read(f));
const version = json("package.json").version;
const manifest = json("dist/sdk/package.json");
assert.equal(manifest.version, version);
assert.equal(manifest.version, json("packages/sdk/package.json").version);
assert.equal(manifest.private, true);
assert.equal(read("dist/sdk/LICENSE"), read("LICENSE"));
assert.equal(read("dist/sdk/THIRD_PARTY_NOTICES"), notices());
const dir = mkdtempSync(join(tmpdir(), "physz-offline-"));
const target = join(dir, "node_modules/@snapfzz/physz");
function install() {
	mkdirSync(target, { recursive: true });
	for (const file of [
		"package.json",
		...manifest.files.flatMap((f: string) =>
			f.startsWith("*")
				? Array.from(new Bun.Glob(f).scanSync({ cwd: "dist/sdk" }))
				: [f],
		),
	])
		cpSync(join("dist/sdk", file), join(target, file));
}
try {
	const input = read("benchmarks/fixtures/world.json");
	await Bun.write(join(dir, "package.json"), '{"type":"module"}');
	await Bun.write(
		join(dir, "consumer.ts"),
		`
 import {initialize} from "@snapfzz/physz"
 const sdk=await initialize()
 const world=sdk.create(${JSON.stringify(input)})
 let seen=0
 world.onEvent(()=>seen++)
 world.enqueue({tick:1,kind:'contact',link:'ab',value:false})
 world.step()
 if(seen!==1||world.readState().temperaturesK[0]!==350||world.recording().version!==${JSON.stringify(version)})throw Error('candidate mismatch')
 world.reset()
 world.dispose()
 `,
	);
	for (let i = 0; i < 2; i++) {
		install();
		execFileSync(
			resolve("node_modules/.bin/tsc"),
			["--strict", "--target", "es2022", "--module", "nodenext", "consumer.ts"],
			{ cwd: dir, stdio: "inherit" },
		);
		execFileSync("node", ["consumer.js"], { cwd: dir, stdio: "inherit" });
		rmSync(target, { recursive: true });
	}
	console.log("Candidate removal and offline reinstall passed");
} finally {
	rmSync(dir, { recursive: true, force: true });
}
