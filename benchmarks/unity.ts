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
const dir = resolve("dist/Unity");
for (const path of [
	"Assets/Plugins",
	"Assets/Resources",
	"Assets/Editor",
	"ProjectSettings",
	"Packages",
])
	mkdirSync(join(dir, path), { recursive: true });
writeFileSync(join(dir, "Packages/manifest.json"), '{"dependencies":{}}');
const stage = (file: string, dest: string) =>
	copyFileSync(file, join(dir, "Assets", dest));
stage("packages/unity/SphereContacts.cs", "SphereContacts.cs");
writeFileSync(join(dir, "Assets/Resources/mixed.txt"), mixedRows());
stage("packages/unity/FieldFrame.cs", "FieldFrame.cs");
stage("benchmarks/fixtures/field-v1.txt", "Resources/field-v1.txt");
stage("packages/unity/ProviderSchedule.cs", "ProviderSchedule.cs");
stage("packages/unity/SuspendedBag.cs", "SuspendedBag.cs");
stage("packages/unity/ThermalWorld.cs", "ThermalWorld.cs");
for (const file of ["ClothWorld", "SphereShot", "Surfaces"])
	stage(`packages/unity/${file}.cs`, `${file}.cs`);
for (const file of [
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
		"BuildCheck.Run",
		"-logFile",
		join(dir, "build.log"),
	],
	{ stdio: "inherit", timeout: 300000 },
);
const bin = join(dir, "Build/Check.app/Contents/MacOS");
const player = join(bin, readdirSync(bin)[0]);
const log = join(dir, "player.log");
writeFileSync(log, "");
execFileSync(player, ["-batchmode", "-nographics", "-logFile", log], {
	stdio: "inherit",
	timeout: 60000,
});
const result = readFileSync(log, "utf8")
	.split("\n")
	.find((line) =>
		line.includes(
			"PHYSZ_PLAYER_PASS 100 worlds 30000 steps 2 bags schedule field-v1 reload 80 contacts cloth water soil sand",
		),
	);
if (!result) throw Error("Player did not confirm completion");
console.log(result);
