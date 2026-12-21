import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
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
const files: string[] = [
	"package.json",
	...manifest.files.flatMap((f: string) =>
		f.startsWith("*")
			? Array.from(new Bun.Glob(f).scanSync({ cwd: "dist/sdk" }))
			: [f],
	),
].sort();
assert.equal(new Set(files).size, files.length);
const sizes = files.map((file) => {
	const data = readFileSync(join("dist/sdk", file));
	assert.ok(data.length, file);
	return { file, bytes: data.length, gzipBytes: gzipSync(data).length };
});
console.log(
	JSON.stringify({
		protocol: "sdk-distribution-v1",
		version,
		sha: execFileSync("git", ["rev-parse", "HEAD"], {
			encoding: "utf8",
		}).trim(),
		schema: 1,
		timestamp: new Date().toISOString(),
		dirty: !!execFileSync("git", ["status", "--porcelain"], {
			encoding: "utf8",
		}).trim(),
		samples: 1,
		runtime: Bun.version,
		platform: process.platform,
		arch: process.arch,
		files: sizes,
		individualGzipBytes: sizes.reduce((sum, f) => sum + f.gzipBytes, 0),
		baseline: "unreviewed",
	}),
);
function install() {
	mkdirSync(target, { recursive: true });
	for (const file of files) cpSync(join("dist/sdk", file), join(target, file));
}
try {
	const input = read("benchmarks/fixtures/world.json");
	await Bun.write(join(dir, "package.json"), '{"type":"module"}');
	await Bun.write(
		join(dir, "consumer.ts"),
		`
 import {supports} from "@snapfzz/physz/supports.js"
 import {thermal,mechanics} from "@snapfzz/physz/systems.js"
 import {panel,fabricSystem} from "@snapfzz/physz/cloth.js"
 import {initialize, initializeThermal} from "@snapfzz/physz"
 import {createWorld} from "@snapfzz/physz/world.js"
 import {storage} from "@snapfzz/physz/environment.js"
 import {createApplication} from "@snapfzz/physz/application.js"
 const sim=createWorld({id:"test",schemaVersion:2,profile:"earth-vacuum@1",mode:"simulation",clock:{hz:60,dispatch:"fixed"},modules:[{provider:"free-flight@1",config:{}}],entities:[]})
 if(sim.step().tick!==1)throw Error("world mismatch")
 sim.dispose()
 const basin=createApplication(1,[storage({id:"lake",datum:"local",bedM:0,areaM2:100,initialM3:0})])
 basin.enqueue({tick:1,target:"lake",value:{source:"fixture",rainMm:10,upstreamM3:0,runoffM3:0,infiltrationM3:0,evaporationM3:0}})
 const level=basin.step().state.lake
 if(!level || typeof level!=="object" || !("volumeM3" in level) || level.volumeM3!==1)throw Error("storage mismatch")
 basin.dispose()
 const heat=await initializeThermal()
 const single=heat.create(${JSON.stringify(input)})
 single.step()
 if(single.readState().tick!==1)throw Error("thermal-only mismatch")
 single.dispose()
 const sdk=await initialize()
 const combined=createApplication(60,[
   thermal(sdk,${JSON.stringify(input)}),
   supports(1,[2],[[1,2,5]]),
   fabricSystem(panel(3,3,"cotton")),
   {id:"audit",phase:"observation",revision:"1",config:{},requires:["supports","thermal","cloth"],
    create:()=>({initial:null,update:({input})=>[input("supports"),input("thermal"),input("cloth")]})}
 ])
 if(combined.readState().state.supports!==true)throw Error("missing anchor")
 combined.enqueue({tick:1,target:"supports",value:[0,3,4,0]})
 const audit=combined.step().state.audit
 if(!Array.isArray(audit)||audit[0]!==false||!(audit[1][0]<350)||audit[2].pinErrorM!==0)throw Error("provider mismatch")
 combined.reset()
 if(combined.readState().state.supports!==true)throw Error("reset mismatch")
 combined.dispose()
 const bag=mechanics(sdk).bag(35)
 bag.strike(36,1.2,0.04)
 if(!(bag.advance(1/240).dent>0))throw Error("mechanics mismatch")
 bag.dispose()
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
