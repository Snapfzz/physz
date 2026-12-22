import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { audit } from "./audit.ts";
import { drape } from "./drape.ts";
import { presentBed } from "./guided-bed.ts";
import { model, trail } from "./models.ts";
import { scanned } from "./surfaces.ts";
import { valley } from "./valley.ts";
import {
	type Bed,
	createValley,
	hz,
	type Input,
	type Motion,
	type Pot,
	pattern,
	slopes,
	stones,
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
renderer.toneMapping = T.AgXToneMapping;
renderer.toneMappingExposure = 1.3;
renderer.info.autoReset = false;
const controls = new OrbitControls(camera, canvas);
controls.maxPolarAngle = Math.PI * 0.492;
controls.maxDistance = 19;
controls.minDistance = 0.8;
controls.enablePan = false;
const land = await valley(renderer, scene, part, tree);
camera.layers.enable(1);
// Film response: linear light until the last pass, then a little lens falloff.
const composer = new EffectComposer(
	renderer,
	new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 }),
);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new T.Vector2(), 0.09, 0.55, 1.6));
const print = new ShaderPass({
	uniforms: { tDiffuse: { value: null }, grain: { value: 0 } },
	vertexShader:
		"varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}",
	fragmentShader: `uniform sampler2D tDiffuse;uniform float grain;varying vec2 at;
void main(){
gl_FragColor=vec4(texture2D(tDiffuse,at).rgb,1.);
vec2 c=at-.5;gl_FragColor.rgb*=1.-.55*dot(c,c);
#include <tonemapping_fragment>
vec3 g=gl_FragColor.rgb;
g=mix(vec3(dot(g,vec3(.2126,.7152,.0722))),g,1.14);
g=mix(g,g*g*(3.-2.*g),.62);
gl_FragColor.rgb=max(g,0.);
#include <colorspace_fragment>
float n=fract(sin(dot(gl_FragCoord.xy+grain,vec2(12.9898,78.233)))*43758.5453);
gl_FragColor.rgb+=(n-.5)*.018;
}`,
});
composer.addPass(print);
const focus = document.querySelector<HTMLSelectElement>("#focus")!;
focus.add(new Option("Runoff plot"));
if (tree) focus.add(new Option("Birch · Tripo3D"));
focus.add(new Option("Sand impact"));
const cameras = [
	[0, 2.05, 6.7, 0, 1.55, 0],
	[0, 1.05, -3.3, 0, 0.05, -7.3],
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
	composer.setPixelRatio(renderer.getPixelRatio());
	composer.setSize(w, h);
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
}
size();
new ResizeObserver(size).observe(canvas);
aim(0);

const attr = new T.Float32BufferAttribute(pattern.positions.flat(), 3);
const geometry = part("fabric");
const rest = geometry.attributes.position.clone();
const links = Array.from(
	{ length: rest.count },
	(_, i) =>
		Math.round(rest.getX(i) / 0.09) - 7 * Math.round(rest.getY(i) / 0.09),
);
if (new Set(links).size !== 105) throw Error("Panel topology");
// Contact, Normals and Wireframe draw the solved panels. Cinematic draws a
// smooth sheet through the same committed vertices.
const cloth = new T.Mesh(
	geometry,
	new T.MeshStandardMaterial({
		color: 0xe07034,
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
const garment = drape(land.scans.denim, pattern.pins);
garment.mesh.position.x = -2.1;
scene.add(garment.mesh);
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
const hide = scanned(
	land.scans.leather,
	0.3,
	{ color: 0xff8a78, roughness: 0.75 },
	"",
	{},
	2,
);
(bag.getObjectByName("bag") as T.Mesh).material = hide;
scene.add(stone);
const path = trail(scene);
path.line.position.copy(land.strip.origin);
let stamped = false;
const cells = stones.map((stoneHere, i) => {
	const group = new T.Group();
	group.position.set(i - 4.5, -2.25, -5.5);
	const surface = new T.Object3D();
	const spheres = stoneHere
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
const create = () => createValley(ui("solver").value.startsWith("Surface"));
let app = create();
let tick = 0,
	range = 0,
	dent = 0;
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
	text("heatOut", v.heat + " W");
	text("windOut", v.wind + " m/s");
	text("rainOut", v.rain + " mm/h");
}
for (const id of ["wind", "rain", "heat"])
	ui(id).oninput = () => readouts(inputs());
let steamKg = 1;
let rainPhase = 0;
let previousRain: number[] = [];
function present() {
	const { state } = app.readState();
	const soil = state.lake as {
		arrivals: number[];
		cells: number[];
		outletM3: number;
		saturation: number;
		filmM3: number;
	};
	land.rainReceipts(soil.arrivals);
	land.glints.update(soil.arrivals, previousRain, hz, rainPhase);
	land.wetGround(soil.cells);
	land.waterSlopes(slopes(state.waves as number[]));
	text(
		"soilOut",
		Math.round(100 * soil.saturation) +
			"% · " +
			(soil.filmM3 * 25).toFixed(3) +
			" mm film · " +
			(soil.outletM3 * hz * 1000).toFixed(4) +
			" L/s",
	);
	const water = state.pot as Pot;
	const { volumeM3: volume } = state.lake as { volumeM3: number };
	const s = state.cloth as {
		positions: number[][];
		wetKg: number;
		seamGapM: number;
		surfacePenetrationM: number;
	};
	attr.array.set(s.positions.flat());
	attr.needsUpdate = true;
	garment.update(s.positions);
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
	text("live", replay ? "REPLAY" : playing ? "● LIVE" : "PAUSED");
	text("play", playing ? "Pause" : "Play");
}
function reset(again = false) {
	text("error", "");
	app.dispose();
	app = create();
	tick = range = dent = 0;
	actions = [];

	for (const cell of cells) cell.group.visible = false;
	stone.visible = false;
	path.reset();
	if (stamped) land.strip.stamp();
	stamped = false;
	collider.position.x = -2.1;
	debt = 0;
	skin.array.set(base.array);
	skin.needsUpdate = true;
	swing.rotation.z = bag.rotation.y = 0;
	land.lake.position.y = -0.25;
	rainPhase = 0;
	steamKg = 1;
	previousRain = [];
	land.animate(0, inputs().heat, 0, inputs().rain);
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
		const lake = app.readState().state.lake as { arrivals: number[] };
		result = app.step(input);
		rainPhase = 0;
		previousRain = lake.arrivals;
	} catch (error) {
		playing = false;
		debt = 0;
		actions = [];
		status();
		throw error;
	}
	text("error", "");

	const { frame, wind, dx } = result;
	tick = frame.tick;
	if (!replay) record.push(input);
	actions = [];
	land.lake.position.y = (frame.state.lake as { surfaceM: number }).surfaceM;
	const bed = frame.state.bed as Bed | null;
	if (bed) {
		if (input.actions.includes("drop"))
			for (const cell of cells) cell.group.visible = true;
		presentBed(bed.state, bed.frame, cells);
	}
	if (input.actions.includes("throw")) {
		stone.visible = true;
		path.reset();
		if (stamped) land.strip.stamp();
		stamped = false;
	}
	collider.position.x = -2.1 + dx;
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

	const before = steamKg;
	steamKg = (frame.state.pot as Pot).kg;
	// Committed evaporation in grams per second sets the visible steam.
	land.animate(
		tick / hz,
		input.heat,
		wind,
		input.rain,
		Math.min(2, Math.max(0, before - steamKg) * hz * 1000),
	);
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
ui("solver").onchange = () => reset();
function view() {
	const mode = ui("view").value;
	scene.overrideMaterial =
		mode === "Wireframe" ? wire : mode === "Normals" ? normals : null;
	for (const layer of land.scenery) layer.visible = !scene.overrideMaterial;
	garment.mesh.visible = mode === "Cinematic";
	cloth.visible = other.visible = mode !== "Cinematic";
	land.glints.mesh.visible = mode === "Cinematic";
	land.receipts.visible = collider.visible = seams.visible = mode === "Contact";
	cloth.material.wireframe = collider.visible;
	if (collider.visible && focus.selectedIndex !== 1) aim(3);
}
ui("view").onchange = view;
let debt = 0;
const auto = playing;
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
			print.uniforms.grain.value = tick % 61;
			composer.render();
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
audit(() => {
	if (playing) ui("play").click();
});
