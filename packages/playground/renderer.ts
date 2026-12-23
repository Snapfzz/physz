import { splash } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { develop } from "./film.ts";
import { model } from "./models.ts";
import { pot } from "./pot.ts";
import { sample } from "./runtime.ts";
import { table } from "./splash.ts";
import { shoreM } from "./terrain.ts";
import { valley } from "./valley.ts";
import { breeze, campfireAir, hz, pattern, ripple, slopes } from "./world.ts";

// The campfire of the Alpine valley, seen close. The page owns heat and water.
// This file turns them into gas, light and a level with the valley's functions.
const canvas = document.querySelector("canvas")!;
const context = canvas.getContext("webgl2", { alpha: false });
if (!context) {
	document.querySelector("[role=alert]")!.textContent =
		"WebGL 2 is required. Enable hardware acceleration or use another browser.";
	throw Error("No WebGL 2 context");
}
const renderer = new T.WebGLRenderer({ canvas, context, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const assets = await model("bob:alpine");
const scene = new T.Scene(),
	camera = new T.PerspectiveCamera(42, 1, 0.035, 2200);
camera.layers.enable(1);
const land = await valley(
	renderer,
	scene,
	(name) => (assets.getObjectByName(name) as T.Mesh).geometry.clone(),
	null,
	splash({ ...table, gravityMps2: pattern.gravityMps2 }),
);
const vessel = pot(land.scans, land.iron);
scene.add(vessel.group);
land.lake.position.y = shoreM;
land.splashes.render(renderer, camera, shoreM, 0);
const controls = new OrbitControls(camera, canvas);
const film = develop(
	renderer,
	scene,
	camera,
	1.3,
	controls.target,
	land.fire.gas,
);
controls.enablePan = false;
controls.minDistance = 0.7;
controls.maxDistance = 5;
controls.maxPolarAngle = Math.PI * 0.492;

export type View = "camp" | "water" | "fire";
const views: Record<View, number[]> = {
	camp: [1.05, 1.15, 2.05, 0, 0.66, 0],
	fire: [0.8, 0.72, 1.9, 0, 0.5, 0],
	// Across the wind, clear of the steam.
	water: [-0.4, 1.36, 0.3, 0, 0.8, 0],
};
let shown: View | undefined;
function aim(key: View) {
	const [x, y, z, a, b, c] = views[key];
	camera.position.set(x, y, z);
	controls.target.set(a, b, c);
	if (camera.aspect < 1) camera.position.lerp(controls.target, -0.45);
	shown = key;
	land.camp(key !== "fire", key === "camp");
	vessel.group.visible = key === "water";
	controls.update();
}

let clock = 0;
let waves: number[] | undefined;
const paint = () => film.render(Math.round(clock * hz));
/** Draw one state. `time` counts drawn seconds, `windMps` is the steady wind. */
export function show(
	key: View,
	time: number,
	power: number,
	windMps: number,
	kg: number,
	c: number,
	airC = 20,
) {
	const wind = breeze(windMps);
	if (time < clock || !waves) waves = ripple(0, wind);
	else waves = ripple(time - clock, wind, waves);
	clock = time;
	land.waterSlopes(slopes(waves));
	// The next sixtieth of a second tells how much water boils off.
	const after = kg ? sample({ kg, c }, power, airC, 1 / hz).kg : 0;
	const air = campfireAir({
		heatW: power,
		rain: 0,
		windMps: wind,
		beforeKg: key === "fire" ? 0 : kg,
		afterKg: key === "fire" ? 0 : after,
		// Without a pot the prescribed power is all the heat the fire gives.
		potShare: key === "fire" ? 1 : undefined,
	});
	const top = vessel.show(time, kg, c, Number(after < kg), windMps);
	land.fire.steamFrom(key === "water" ? vessel.radius * 0.8 : 0, top);
	land.animate(time, power, air, 0);
	if (key !== shown) aim(key);
	paint();
}
function resize() {
	const { clientWidth: w, clientHeight: h } = canvas;
	renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
	renderer.setSize(w, h, false);
	film.setSize(w, h);
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
	if (shown) paint();
}
resize();
new ResizeObserver(resize).observe(canvas);
controls.addEventListener("change", () => shown && paint());
