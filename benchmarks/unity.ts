// unity.ts: packaged player check. unity.ts scene <dir>: render the yard to PNG files.
import { execFileSync } from "node:child_process";
import {
	copyFileSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { mixedRows } from "./mixed.ts";

const editor = process.env.UNITY_EDITOR;
if (!editor || process.platform !== "darwin" || process.arch !== "arm64")
	throw Error("Set UNITY_EDITOR on macOS arm64");
execFileSync(
	"cargo",
	["build", "--locked", "--release", "-p", "physz-native"],
	{ stdio: "inherit" },
);
const scene = process.argv[2] === "scene";
const dir = resolve(scene ? "dist/UnityYard" : "dist/Unity");
for (const path of [
	"Assets/Plugins",
	"Assets/Resources",
	"Assets/Editor",
	"ProjectSettings",
	"Packages",
])
	mkdirSync(join(dir, path), { recursive: true });
// Without a version Unity takes the project for an old one and adds purchasing,
// analytics and forty other packages. The packages below ship inside the editor.
const version = execFileSync(editor, ["-version"], { encoding: "utf8" }).trim();
writeFileSync(
	join(dir, "ProjectSettings/ProjectVersion.txt"),
	`m_EditorVersion: ${version}\n`,
);
const dependencies: Record<string, string> = {
	"com.unity.modules.imageconversion": "1.0.0",
	"com.unity.modules.jsonserialize": "1.0.0",
	"com.unity.modules.physics": "1.0.0",
};
if (scene) dependencies["com.unity.render-pipelines.universal"] = "17.3.0";
writeFileSync(
	join(dir, "Packages/manifest.json"),
	JSON.stringify({ dependencies }),
);
const stage = (file: string, dest: string) =>
	copyFileSync(file, join(dir, "Assets", dest));
for (const file of readdirSync("packages/unity"))
	if (file.endsWith(".cs")) stage(`packages/unity/${file}`, file);
if (scene) {
	const yard = "benchmarks/unity/scene/";
	for (const file of readdirSync(yard))
		stage(
			yard + file,
			file === "YardBuild.cs"
				? "Editor/" + file
				: file.endsWith(".cs")
					? file
					: "Resources/" + file,
		);
	const assets = "packages/playground/assets/";
	for (const file of readdirSync(assets))
		if (/-(color|detail|alpha)\.webp$|^alps\.webp$/.test(file))
			execFileSync(
				"sips",
				["-s", "format", "png", assets + file, "--out"].concat(
					join(dir, "Assets/Resources", file.replace("webp", "png")),
				),
				{ stdio: ["ignore", "ignore", "inherit"] },
			);
	stage(assets + "alps.hdr", "Resources/probe.hdr");
	stage(assets + "grass.glb", "Resources/grass.bytes");
	stage(assets + "rocks.glb", "Resources/rocks.bytes");
	stage("packages/playground/models/shot.glb", "Resources/shot.bytes");
} else {
	writeFileSync(join(dir, "Assets/Resources/mixed.txt"), mixedRows());
	for (const file of [
		"field",
		"cloth-world",
		"waves",
		"ripple",
		"runoff",
		"erosion",
		"storage-world",
		"environment",
	])
		stage(`benchmarks/fixtures/${file}-v1.txt`, `Resources/${file}-v1.txt`);
	stage("benchmarks/unity/BuildCheck.cs", "Editor/BuildCheck.cs");
	stage("benchmarks/unity/PlayerCheck.cs", "PlayerCheck.cs");
	stage("benchmarks/fixtures/world.json", "Resources/world.json");
}
stage(
	resolve(
		process.env.CARGO_TARGET_DIR || "target",
		"release/libphysz_native.dylib",
	),
	"Plugins/libphysz_native.dylib",
);
execFileSync(
	editor,
	[
		"-batchmode",
		"-nographics",
		"-quit",
		"-projectPath",
		dir,
		"-executeMethod",
		scene ? "YardBuild.Run" : "BuildCheck.Run",
		"-logFile",
		join(dir, "build.log"),
	],
	{ stdio: "inherit", timeout: scene ? 1500000 : 300000 },
);
// A player with a broken shader still builds and runs.
const broken = readFileSync(join(dir, "build.log"), "utf8").match(
	/^Shader error.*$/gm,
);
if (broken) throw Error(broken.join("\n"));
const bin = join(dir, `Build/${scene ? "Yard" : "Check"}.app/Contents/MacOS`);
const player = join(bin, readdirSync(bin)[0]);
const log = join(dir, "player.log");
writeFileSync(log, "");
const shots = scene ? resolve(process.argv[3]) : "";
if (scene) mkdirSync(shots, { recursive: true });
execFileSync(
	player,
	[
		"-batchmode",
		scene ? "-shots" : "-nographics",
		...(scene ? [shots] : []),
	].concat("-logFile", log),
	{ stdio: "inherit", timeout: scene ? 600000 : 60000 },
);
const lines = readFileSync(log, "utf8").split("\n");
if (scene) {
	const drawn = lines.filter((line) => line.startsWith("PHYSZ_SCENE "));
	console.log(drawn.join("\n"));
	if (drawn.length !== 12) throw Error("The yard is incomplete");
} else {
	const result = lines.find((line) =>
		line.includes(
			"PHYSZ_PLAYER_PASS 100 worlds 30000 steps 2 bags schedule field-v1 reload 80 contacts cloth water soil sand",
		),
	);
	if (!result) throw Error("Player did not confirm completion");
	console.log(result);
}
