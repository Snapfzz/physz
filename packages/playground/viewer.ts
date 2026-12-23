import { fabricProfile } from "@snapfzz/physz/cloth.js";
import { gloss, splash } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { wornBag } from "./bag.ts";
import { drape, silkSheet } from "./drape.ts";
import { develop } from "./film.ts";
import { step as phase, shown } from "./loading.ts";
import { model, trail } from "./models.ts";
import { roof } from "./rain.ts";
import { table } from "./splash.ts";
import { valley } from "./valley.ts";
import {
	campfireAir,
	createValley,
	type Fire,
	gathered,
	hz,
	type Input,
	type Motion,
	type Pot,
	pattern,
	type Rocks,
	rocks,
	sheet,
	slopes,
} from "./world.ts";

const ui = (id: string) => document.getElementById(id) as HTMLInputElement;
const text = (id: string, v: string) => {
	ui(id).textContent = v;
};
const treeUrl = "tripo:birch";
const [bag, assets, stone, tree] = await Promise.all([
	model("bob:heavybag"),
	model("bob:alpine"),
	model("bob:shot"),
	treeUrl ? model(treeUrl) : null,
]);
function part(name: string) {
	const mesh = assets.getObjectByName(name);
	if (!(mesh instanceof T.Mesh)) throw Error("Missing Bob mesh " + name);
	return mesh.geometry.clone() as T.BufferGeometry;
}
const scene = new T.Scene(),
	camera = new T.PerspectiveCamera(49, 1, 0.035, 2200);
const canvas = document.querySelector("canvas")!;
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
renderer.info.autoReset = false;
const controls = new OrbitControls(camera, canvas);
controls.maxPolarAngle = Math.PI * 0.492;
controls.maxDistance = 19;
controls.minDistance = 0.8;
controls.enablePan = false;
const drop = splash({ ...table, gravityMps2: pattern.gravityMps2 });
const land = await valley(renderer, scene, part, tree, drop);
camera.layers.enable(1);
const film = develop(
	renderer,
	scene,
	camera,
	1.3,
	controls.target,
	land.fire.gas,
);
const focus = document.querySelector<HTMLSelectElement>("#focus")!;
focus.add(new Option("Runoff plot"));
if (tree) focus.add(new Option("Birch · Tripo3D"));
focus.add(new Option("Sand impact"));
const cameras = [
	[0, 2.05, 6.7, 0, 1.55, 0],
	[0.5, 1.2, -4.3, 0, 0.75, -9.6],
	[1.45, 1.32, 1.86, 0, 0.62, 0],
	[-1.46, 1.4, 2.4, -2.1, 0.91, 0],
	[2.4, 1.52, 3.25, 2, 1.1, 0],
	[0, 3, 9, 0, 1.4, 2],
	[7.5, 4, 7.5, 7.5, 0, 0],
	...(tree ? [[0, 3, 4, -4.65, 2.9, -2.5]] : []),
	[3.5, 0.98, 3.52, 3.5, 0.06, 2],
];
function aim(index: number) {
	focus.selectedIndex = index;
	focus.dispatchEvent(new Event("sync"));
	const [x, y, z, a, b, c] = cameras[index];
	camera.position.set(x, y, z);
	controls.target.set(a, b, c);
	if (camera.aspect < 1) camera.position.lerp(controls.target, -0.56);
	controls.update();
}
focus.onchange = () => aim(focus.selectedIndex);
function size() {
	const w = canvas.clientWidth,
		h = canvas.clientHeight;
	renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
	renderer.setSize(w, h, false);
	film.setSize(w, h);
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
}
size();
new ResizeObserver(size).observe(canvas);
aim(0);

const attr = new T.Float32BufferAttribute(pattern.positions.flat(), 3);
const geometry = new T.BufferGeometry()
	.setAttribute("position", attr)
	.setIndex(pattern.triangles.flat());
// Contact, Normals and Wireframe draw the solved mesh. Cinematic draws a
// smooth sheet through the same committed vertices.
const cloth = new T.Mesh(
	geometry,
	new T.MeshStandardMaterial({
		color: 0xe07034,
		side: T.DoubleSide,
		roughness: 0.88,
	}),
);
cloth.position.x = -2.1;
cloth.castShadow = cloth.receiveShadow = true;
const silk = silkSheet(land.scans.denim);
const dry = { color: silk.color.clone(), roughness: silk.roughness };
const garment = drape(
	silk,
	[sheet.columns],
	sheet.rows,
	pattern.pins,
	1.8,
	gathered,
	sheet.spacingM,
	false,
	pattern.positions,
);
garment.mesh.position.x = -2.1;
scene.add(garment.mesh);
scene.add(cloth);
for (const o of [garment.mesh, bag])
	o.traverse((part) => part.layers.enable(roof));
const wire = new T.MeshBasicMaterial({ wireframe: true, color: 0x91caba });
const normals = new T.MeshNormalMaterial({ side: T.DoubleSide });
const swing = new T.Group();
swing.position.set(2, 2.24, 0);
swing.add(bag);
wornBag(bag, land.scans.leather, land.wet);
const mount = bag.getObjectByName("mount")!;
scene.add(mount);
mount.position.add(swing.position);
scene.add(swing);
const skin = (bag.getObjectByName("bag") as T.Mesh).geometry.attributes
	.position;
const base = skin.clone();
scene.add(stone);
const path = trail(scene);
path.line.position.copy(land.strip.origin);
const { capacityKgPerKg: silkKgPerKg } = fabricProfile("silk");
let stamped = false;
const create = () => createValley();
let app = create();
let tick = 0,
	range = 0,
	dent = 0;
/** Longest run, ticks. A downpour needs over a minute to put out the fire. */
const end = 120 * hz;
let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches,
	replay = false;

const record: Input[] = [];
let actions: string[] = [];
function inputs() {
	return {
		wind: +ui("wind").value,
		rain: +ui("rain").value,
		heat: +ui("heat").value,
		actions,
	};
}
function readouts(v: Input) {
	const { potW, wetness } = app.readState().state.fire as Fire;
	text(
		"heatOut",
		wetness === 1
			? "Rained out"
			: potW && wetness > 0.005
				? Math.round(potW) + " of " + v.heat + " W"
				: v.heat + " W",
	);
	(ui("light") as unknown as HTMLButtonElement).disabled = wetness < 0.005;
	text("windOut", v.wind + " m/s");
	text("rainOut", v.rain + " mm/h");
}
for (const id of ["wind", "rain", "heat"])
	ui(id).oninput = () => readouts(inputs());
let rainPhase = 0;
// Ticks since the stones were released, 0 before.
let since = 0;
function present() {
	const { state } = app.readState();
	const soil = state.lake as {
		arrivals: number[];
		cells: number[];
		outletM3ps: number;
		riseM: number;
		saturation: number;
	};
	land.rainReceipts(soil.arrivals);
	const filmM = land.wetGround(
		soil.cells,
		(state.timber as { saturation: number }).saturation,
	);
	const falling = state.rocks as Rocks | null;
	for (const [i, mesh] of land.thrown.entries()) {
		mesh.visible = falling !== null;
		if (!falling) continue;
		const { x, z } = rocks[i];
		const { heightM } = falling.bodies[i];
		mesh.position.set(x, heightM, z);
		// The spin is drawn. It ends when the stone lies on the bed.
		mesh.rotation.set(1.7 * heightM, i, 0.9 * heightM);
	}
	since = falling?.ticks ?? 0;
	land.waterSlopes(slopes(state.waves as number[]));
	text(
		"soilOut",
		Math.round(100 * soil.saturation) +
			"% · " +
			(filmM * 1000).toFixed(3) +
			" mm film · " +
			(soil.outletM3ps * 1000).toFixed(4) +
			" L/s",
	);
	const water = state.pot as Pot;
	const s = state.cloth as {
		positions: number[][];
		dryKg: number;
		wetKg: number;
		water: { retainedKg: number };
	};
	// Water fills the gaps between threads: wet silk is darker and shines.
	const [{ wet: drenched }] = gloss([
		{ held: s.water.retainedKg, base: s.dryKg, capacity: silkKgPerKg },
	]);
	silk.color.copy(dry.color).multiplyScalar(1 - 0.5 * drenched);
	silk.roughness = T.MathUtils.lerp(dry.roughness, 0.3, drenched);
	if (garment.mesh.visible) garment.update(s.positions);
	else {
		attr.array.set(s.positions.flat());
		attr.needsUpdate = true;
		geometry.computeVertexNormals();
		geometry.computeBoundingSphere();
	}
	text("temp", water.kg ? water.c.toFixed(2) + " °C" : "Dry");
	text("level", (soil.riseM * 1000).toFixed(3) + " mm");
	text("mass", (1000 * s.wetKg).toFixed(2) + " g");
	text("clock", "TICK " + tick + "  /  " + (tick / hz).toFixed(2) + " s");
	text(
		"results",
		"Shot " +
			range.toFixed(2) +
			" m · Bag dent " +
			(dent * 1000).toFixed(1) +
			" mm",
	);
}
function status() {
	text(
		"live",
		replay
			? "REPLAY"
			: playing
				? "LIVE"
				: tick === end
					? "RUN COMPLETE"
					: "PAUSED",
	);
	text("play", playing ? "Pause" : "Play");
}
function reset(again = false) {
	text("error", "");
	app.dispose();
	app = create();
	tick = range = dent = 0;
	actions = [];

	stone.visible = false;
	path.reset();
	if (stamped) land.strip.stamp();
	stamped = false;
	debt = 0;
	skin.array.set(base.array);
	skin.needsUpdate = true;
	swing.rotation.z = bag.rotation.y = 0;
	land.lake.position.y = -0.25;
	rainPhase = 0;
	land.splashes.reset();
	const { heat, rain } = again ? record[0] : inputs();
	const camp = campfireAir({
		heatW: heat,
		rain,
		windMps: [0, 0, 0],
		beforeKg: 1,
		afterKg: 1,
	});
	land.animate(0, heat, camp, rain);
	if (!again) record.length = 0;
	replay = playing = again;
	status();
	present();
}
function advance() {
	const input = replay ? record[tick] : inputs();
	if (!input) return;
	let result: ReturnType<typeof app.step>;
	try {
		result = app.step(input);
		rainPhase = 0;
	} catch (error) {
		playing = false;
		debt = 0;
		actions = [];
		status();
		throw error;
	}
	text("error", "");

	const { frame, sky, camp } = result;
	tick = frame.tick;
	if (!replay) record.push(input);
	actions = [];
	const lake = frame.state.lake as {
		surfaceM: number;
		arrivals: number[];
		incomingRain: { equivalentDrops: number };
	};
	land.lake.position.y = lake.surfaceM;
	land.splashes.add(lake.arrivals, lake.incomingRain.equivalentDrops, hz);
	if (input.actions.includes("throw")) {
		stone.visible = true;
		path.reset();
		if (stamped) land.strip.stamp();
		stamped = false;
	}
	const p = frame.state.motion as Motion;
	swing.rotation.z = p.angle;
	bag.rotation.y = p.twist;
	if (p.dent !== dent) {
		for (let i = 0; i < skin.count; i++)
			skin.setX(
				i,
				base.getX(i) +
					app.displacement(base.getX(i), base.getY(i), base.getZ(i)),
			);
		skin.needsUpdate = true;
	}
	dent = p.dent;
	if (p.point) {
		const point = p.point;
		range = point.x;
		if (!stamped && point.firstContact !== null) {
			land.strip.stamp(app.imprint);
			stamped = true;
		}
		stone.position.set(range, point.y, 0).add(land.strip.origin);
		stone.rotation.z = point.rotationZ;
		if (!point.resting) path.add(range, point.y);
	}

	const { emberW } = frame.state.fire as Fire;
	land.animate(tick / hz, emberW, camp, input.rain);
	readouts({ ...input, wind: sky.speedMps });
	if ((replay && tick === record.length) || tick === end) {
		playing = replay = false;
		status();
	}
}
function step() {
	if (tick < end) {
		advance();
		present();
	}
}
for (const [i, id] of ["drop", "throw", "hit", "gust", "light"].entries())
	ui(id).onclick = () => {
		if (replay || tick === end) return;
		aim([1, 5, 4, 3, 2][i]);
		actions.push(id);
		playing = true;
		status();
	};
ui("play").onclick = () => {
	if (tick === end) reset();
	playing = !playing;
	status();
};
ui("reset").onclick = () => {
	reset();
	readouts(inputs());
};
ui("step").onclick = () => {
	playing = false;
	try {
		step();
	} catch (error) {
		text("error", String(error));
	}
	status();
};
ui("replay").onclick = () => {
	if (record.length) reset(true);
};
function view() {
	const mode = ui("view").value;
	scene.overrideMaterial =
		mode === "Wireframe" ? wire : mode === "Normals" ? normals : null;
	for (const layer of land.scenery) layer.visible = !scene.overrideMaterial;
	garment.mesh.visible = mode === "Cinematic";
	cloth.visible = mode !== "Cinematic";
	present();
	land.receipts.visible = cloth.material.wireframe = mode === "Contact";
	if (land.receipts.visible && focus.selectedIndex !== 1) aim(3);
}
ui("view").onchange = view;
let debt = 0;
const auto = playing;
await phase("Compiling shaders");
reset();
playing = auto;
status();
view();
readouts(inputs());
// Quantize absolute timestamps once. One tick costs 1,000,000 scaled units.
// Rounding each delta independently would accumulate drift at 60 and 120 Hz.
let lastUs = Math.round(performance.now() * 1000);

renderer.setAnimationLoop((now) => {
	try {
		const nowUs = Math.round(now * 1000);
		const elapsedUs = Math.max(0, Math.min(100_000, nowUs - lastUs));
		lastUs = nowUs;
		if (playing) {
			debt += elapsedUs * hz;
			// The two rounded endpoints can differ by up to one microsecond.
			// Carry that signed remainder into the next callback.
			while (playing && debt + hz >= 1_000_000) {
				advance();
				debt -= 1_000_000;
			}
			if (playing) rainPhase = Math.max(0, debt / 1_000_000);
			present();
		}

		renderer.info.reset();
		if (scene.overrideMaterial) renderer.render(scene, camera);
		else {
			land.splashes.render(
				renderer,
				camera,
				land.lake.position.y,
				(tick + rainPhase) / hz,
			);
			land.plunge.show(
				renderer,
				land.lake.position.y,
				since && (since + rainPhase) / hz,
			);
			land.shower.look(renderer, scene, camera);
			film.render(tick);
		}
		if (ui("view").value === "Cinematic")
			text(
				"stats",
				renderer.info.render.triangles.toLocaleString("en-US") +
					" triangles · all passes",
			);
	} catch (error) {
		playing = false;
		status();
		text("error", String(error));
		present();
	}
});
await shown();
