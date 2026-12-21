import { initialize } from "@snapfzz/physz";
import { createApplication } from "@snapfzz/physz/application.js";
import { cape, fabricPose, fabricSystem } from "@snapfzz/physz/cloth.js";
import { waterBalance } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { audit } from "./audit.ts";
import { advanceGuidedBed } from "./guided-bed.ts";
import { model, trail } from "./models.ts";
import { valley } from "./valley.ts";

const ui = (id: string) => document.getElementById(id) as HTMLInputElement;
const text = (id: string, v: string) => {
	ui(id).textContent = v;
};
const treeUrl = "tripo:birch";
const [physz, bag, assets, stone, tree] = await Promise.all([
	initialize(),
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
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.87;
const controls = new OrbitControls(camera, canvas);
controls.maxPolarAngle = Math.PI * 0.492;
controls.maxDistance = 19;
controls.minDistance = 0.8;
controls.enablePan = false;
const land = valley(scene, part, tree);
const focus = document.querySelector<HTMLSelectElement>("#focus")!;
if (tree) focus.add(new Option("Birch · Tripo3D"));
const cameras = [
	[0, 2.05, 6.7, 0, 1.55, 0],
	[0, 1.6, -3.3, 0, 0.05, -5.6],
	[1.45, 1.32, 1.86, 0, 0.62, 0],
	[-1.46, 1.4, 2.4, -2.1, 0.91, 0],
	[2.4, 1.52, 3.25, 2, 1.1, 0],
	[0, 3, 9, 0, 1.4, 2],
	[0, 3, 4, -4.65, 2.9, -2.5],
];
function aim(index: number) {
	focus.selectedIndex = index;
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
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
}
size();
new ResizeObserver(size).observe(canvas);
aim(0);
const pattern = cape("denim");
const attr = new T.Float32BufferAttribute(pattern.positions.flat(), 3);
const geometry = part("fabric");
const rest = geometry.attributes.position.clone();
const links = Array.from(
	{ length: rest.count },
	(_, i) =>
		Math.round(rest.getX(i) / 0.09) - 7 * Math.round(rest.getY(i) / 0.09),
);
if (new Set(links).size !== 105) throw Error("Panel topology");
const weave = new Uint8Array(128 * 128 * 4);
for (let i = 0; i < 16384; i++) {
	const n =
		145 +
		55 * Math.sin(i * 1.57 + Math.floor(i / 128) * 1.57) +
		45 * Math.sin(i * 133.1);
	weave.set([n, n, n, 255], 4 * i);
}
const thread = new T.DataTexture(weave, 128, 128);
thread.wrapS = thread.wrapT = T.RepeatWrapping;
thread.minFilter = T.LinearMipmapLinearFilter;
thread.generateMipmaps = thread.needsUpdate = true;
const uv = [];
for (let i = 0; i < rest.count; i++)
	uv.push(rest.getX(i) * 4, rest.getY(i) * 4);
geometry.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
const cloth = new T.Mesh(
	geometry,
	new T.MeshStandardMaterial({
		color: 0xe07034,
		map: thread,
		bumpMap: thread,
		bumpScale: 0.002,
		side: T.DoubleSide,
		roughness: 0.88,
	}),
);
const other = new T.Mesh(geometry.clone(), cloth.material);
scene.add(other);
other.position.x = cloth.position.x = -2.1;
other.castShadow = other.receiveShadow = true;
cloth.castShadow = cloth.receiveShadow = true;
const collider = new T.Mesh(
	part("round").scale(0.24, 0.24, 0.24),
	new T.MeshBasicMaterial({ wireframe: true, color: 0x51ffda }),
);
collider.position.set(-2.1, 1.08, -0.17);
const seams = new T.Points(
	new T.BufferGeometry()
		.setAttribute("position", attr)
		.setIndex(pattern.seams.flat()),
	new T.PointsMaterial({ size: 0.025, color: 0xffdd37, depthTest: false }),
);
seams.position.x = -2.1;
seams.renderOrder = 9;
scene.add(cloth, collider, seams);
const wire = new T.MeshBasicMaterial({ wireframe: true, color: 0x91caba });
const normals = new T.MeshNormalMaterial({ side: T.DoubleSide });
const swing = new T.Group();
swing.position.set(2, 2.24, 0);
swing.add(bag);
const mount = bag.getObjectByName("mount")!;
scene.add(mount);
mount.position.add(swing.position);
scene.add(swing);
const skin = (bag.getObjectByName("bag") as T.Mesh).geometry.attributes
	.position;
const base = skin.clone();
scene.add(stone);
const path = trail(scene);
path.line.position.set(-3.6, 0.02, 2);
const cells = Array.from({ length: 9 }, (_, i) => {
	const group = new T.Group();
	group.position.set(i - 4.5, -2.25, -5.5);
	const surface = new T.Object3D();
	const spheres =
		i === 3 || i === 5
			? [
					new T.Mesh(
						part("round").scale(0.2, 0.2, 0.2),
						new T.MeshStandardMaterial({ color: 0x554940 }),
					),
				]
			: [];
	group.add(surface, ...spheres);
	scene.add(group);
	return { surface, spheres, group };
});
const values = [1, 1, 4, 1000, 9.81, 120];
for (const cell of cells) {
	values.push(2, 0, cell.spheres.length);
	if (cell.spheres.length) values.push(0.5, 2.5, 0.5, 0.2, 80, 0);
}
const bed = new Float64Array(values);
const create = () =>
	createApplication(60, [
		fabricSystem({
			...pattern,
			projectSphereSurface: ui("solver").value.startsWith("Surface"),
		}),
	]);
let app = create(),
	body = physz.suspendedBag(35);
let shot: ReturnType<typeof physz.launchOnSand> | undefined;
let water = { kg: 1, c: 20 },
	volume = 200,
	tick = 0,
	gust = 0,
	submerged = false,
	range = 0,
	dent = 0;
let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches,
	replay = false;
type Input = { wind: number; rain: number; heat: number; actions: string[] };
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
	text("heatOut", v.heat + " W");
	text("windOut", v.wind + " m/s");
	text("rainOut", v.rain + " mm/h");
}
for (const id of ["wind", "rain", "heat"])
	ui(id).oninput = () => readouts(inputs());
function present() {
	const s = app.readState().state.cloth as {
		positions: number[][];
		wetKg: number;
		seamGapM: number;
		surfacePenetrationM: number;
	};
	attr.array.set(s.positions.flat());
	attr.needsUpdate = true;
	for (const [side, g] of [geometry, other.geometry].entries()) {
		const a = g.attributes.position;
		for (const [i, id] of links.entries()) {
			const [x, y, z] = s.positions[id + side * 105];
			a.setXYZ(i, x, y, z + rest.getZ(i));
		}
		a.needsUpdate = true;
		g.computeVertexNormals();
		g.computeBoundingSphere();
	}
	text("temp", water.kg ? water.c.toFixed(2) + " °C" : "Dry");
	text("level", ((volume - 200) * 10).toFixed(3) + " mm");
	text("mass", (1000 * s.wetKg).toFixed(2) + " g");
	text("seam", (1000 * s.seamGapM).toFixed(3) + " mm");
	text("clip", (1000 * s.surfacePenetrationM).toFixed(4) + " mm");
	text("clock", "TICK " + tick + "  /  " + (tick / 60).toFixed(2) + " s");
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
	text("live", replay ? "REPLAY" : playing ? "● LIVE" : "PAUSED");
	text("play", playing ? "Pause" : "Play");
}
function reset(again = false) {
	app.dispose();
	body.dispose();
	shot?.dispose();
	shot = undefined;
	app = create();
	body = physz.suspendedBag(35);
	water = { kg: 1, c: 20 };
	volume = 200;
	tick = gust = range = dent = 0;
	actions = [];
	submerged = false;
	for (const cell of cells) cell.group.visible = false;
	stone.visible = false;
	path.reset();
	collider.position.x = -2.1;
	debt = 0;
	skin.array.set(base.array);
	skin.needsUpdate = true;
	swing.rotation.z = bag.rotation.y = 0;
	land.lake.position.y = -0.25;
	land.animate(0, inputs().heat, 0, 0);
	if (!again) record.length = 0;
	replay = playing = again;
	status();
	present();
}
function advance() {
	const input = replay ? record[tick] : inputs();
	if (!input) return;
	if (!replay) record.push(input);
	actions = [];
	for (const action of input.actions) {
		if (action === "hit") body.strike(36, 1.2, 0.04);
		if (action === "gust") gust = 90;
		if (action === "throw") {
			shot?.dispose();
			shot = physz.launchOnSand(36, 50, true);
			stone.visible = true;
			path.reset();
		}
		if (action === "drop") {
			bed.set(values);
			submerged = true;
			for (const cell of cells) cell.group.visible = true;
		}
	}
	const wind = gust > 0 ? 4 : input.wind;
	if (gust > 0) gust--;
	const dt = 1 / 60;
	const rainMm = (input.rain * dt) / 3600;
	volume = waterBalance({
		areaM2: 100,
		initialM3: volume,
		rainMm,
		upstreamM3: 0,
		runoffM3: 0,
		infiltrationM3: 0,
		evaporationM3: 0,
	}).finalM3!;
	land.lake.position.y = -0.25 + (volume - 200) / 100;
	if (submerged) for (let i = 0; i < 2; i++) advanceGuidedBed(bed, cells);
	water = physz.sample(water, input.heat, 20, dt, "water@2");
	const dx = 0.14 * Math.sin(tick / 80);
	app.enqueue({
		tick: tick + 1,
		target: "cloth",
		value: fabricPose({
			pins: pattern.pins.map((i) => {
				const [x, y, z] = pattern.positions[i];
				return [x + dx, y, z];
			}),
			windMps: [0, 0, wind],
			sphere: { center: [dx, 1.08, -0.17], radiusM: 0.24 },
			exposure: { rainKg: rainMm, heatJ: 0 },
		}),
	});
	app.step();
	collider.position.x = -2.1 + dx;
	const p = body.advance(dt);
	swing.rotation.z = p.angle;
	bag.rotation.y = p.twist;
	if (p.dent !== dent) {
		for (let i = 0; i < skin.count; i++)
			skin.setX(
				i,
				base.getX(i) +
					body.displacement(base.getX(i), base.getY(i), base.getZ(i)),
			);
		skin.needsUpdate = true;
	}
	dent = p.dent;
	if (shot) {
		const point = shot.advance(dt);
		range = point.x;
		stone.position.set(range - 3.6, point.y + 0.02, 2);
		stone.rotation.z = point.rotationZ;
		if (!point.resting) path.add(range, point.y);
	}
	tick++;
	land.animate(tick / 60, input.heat, input.rain, wind);
	readouts({ ...input, wind });
	if ((replay && tick === record.length) || tick === 3600) {
		playing = replay = false;
		status();
	}
}
function step() {
	if (tick < 3600) {
		advance();
		present();
	}
}
for (const [i, id] of ["drop", "throw", "hit", "gust"].entries())
	ui(id).onclick = () => {
		if (replay || tick === 3600) return;
		aim([1, 5, 4, 3][i]);
		actions.push(id);
		playing = true;
		status();
	};
ui("play").onclick = () => {
	if (tick === 3600) reset();
	playing = !playing;
	status();
};
ui("reset").onclick = () => {
	reset();
	readouts(inputs());
};
ui("step").onclick = () => {
	playing = false;
	step();
	status();
};
ui("replay").onclick = () => {
	if (record.length) reset(true);
};
ui("solver").onchange = () => reset();
function view() {
	const mode = ui("view").value;
	scene.overrideMaterial =
		mode === "Wireframe" ? wire : mode === "Normals" ? normals : null;
	land.sky.visible = !scene.overrideMaterial;
	collider.visible = seams.visible = mode === "Contact";
	cloth.material.wireframe = collider.visible;
	if (collider.visible) aim(3);
}
ui("view").onchange = view;
let debt = 0;
const auto = playing;
reset();
playing = auto;
status();
view();
readouts(inputs());
let last = performance.now(); // clock

renderer.setAnimationLoop((now) => {
	try {
		if (playing) {
			debt += Math.min(0.1, Math.max(0, (now - last) / 1000));
			while (playing && debt >= 1 / 60) {
				advance();
				debt -= 1 / 60;
			}
			present();
		}
		last = now;
		renderer.render(scene, camera);
		if (ui("view").value === "Cinematic")
			text(
				"stats",
				renderer.info.render.triangles.toLocaleString("en-US") +
					" triangles · camera pass",
			);
	} catch (error) {
		playing = false;
		status();
		text("error", String(error));
		throw error;
	}
});
audit(() => {
	if (playing) ui("play").click();
});
