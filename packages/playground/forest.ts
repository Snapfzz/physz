import { Forest } from "@snapfzz/physz/forest.js";
import * as T from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import description from "../replay/universes/forest-0.3.json";
import { develop } from "./film.ts";
import { draws } from "./gpu.ts";
import { step as phase, shown } from "./loading.ts";
import { gather, woodland } from "./woodland.ts";

// A forest that runs from its description. The page passes time, sets the rain and
// the river, digs, and draws what the forest publishes.
const ui = (id: string) => document.getElementById(id) as HTMLInputElement;
const say = (id: string, value: string) => {
	if (ui(id).textContent !== value) ui(id).textContent = value;
};
const canvas = document.querySelector("canvas")!;
const { renderer, slow } = await draws(canvas);
ui("slow").hidden = !slow;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(42, 1, 0.05, 3200);
camera.layers.enable(1);
const controls = new OrbitControls(camera, canvas);
controls.enablePan = false;
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.49;
const parts = await gather(renderer);
await phase("Laying the ground");
let forest = Forest.open(JSON.stringify(description));
await phase("Planting");
const land = woodland(parts, scene, forest);
const film = develop(renderer, scene, camera, 1.5, controls.target, land.mist);
land.take(forest, true);

type View = "river" | "valley" | "close";
/** Metres of river that the moving camera has left behind. */
let gone = 0;
let view: View = "river";
const seat = new T.Vector3();
/** Where the moving camera stands and what it looks at. */
function glide(at: T.Vector3, to: T.Vector3) {
	const [, long] = land.size;
	const z = long - 34 - (gone % (long - 90));
	const place = (into: T.Vector3, z: number, up: number) => {
		const [x, level] = land.river(z);
		into.set(x, level + up, z);
	};
	place(at, z, 1.35);
	place(to, z - 11, 0.35);
}
function aim(next: View) {
	view = next;
	const [wide, long] = land.size;
	camera.userData.apertureM = next === "valley" ? 0 : 0.006;
	if (next === "valley") {
		const [x, level] = land.river(long * 0.62);
		controls.target.set(x, level + 2, long * 0.62);
		camera.position.set(x + wide * 0.13, level + 30, long * 0.62 + 62);
	} else if (next === "close") {
		const z = long * 0.52,
			[x, level] = land.river(z);
		controls.target.set(x + 1.6, level + 0.1, z);
		camera.position.set(x - 1.4, level + 0.85, z + 2.2);
	} else glide(camera.position, controls.target);
	controls.minDistance = next === "valley" ? 20 : 0.6;
	controls.maxDistance = next === "valley" ? 130 : 16;
	seat.copy(controls.target);
	controls.update();
}

const hz = 10;
let playing = !matchMedia("(prefers-reduced-motion: reduce)").matches,
	clock = 0,
	owed = 0,
	deck = forest.read("cloud")!,
	haze = forest.read("haze")!,
	last = performance.now();
function readings() {
	const read = (name: string) => forest.read(name)!;
	// host input: hours to the seconds of a clock face.
	const s = Math.round(read("hour") * 3600);
	say("tick", new Date(s * 1000).toISOString().slice(11, 19));
	say("under", `${read("warmthUnder").toFixed(1)} °C`);
	say("over", `${read("warmthOver").toFixed(1)} °C`);
	say("mist", `${Math.round(read("mist")).toLocaleString("en")} kg`);
	say("inflow", `${read("inflow").toFixed(1)} m³/s`);
	say("outflow", `${read("outflow").toFixed(1)} m³/s`);
	say("ground", `${Math.round(read("groundWater")).toLocaleString("en")} m³`);
}
/** Milliseconds that the laws took, and the ticks they passed in them. */
let spent = 0,
	passed = 0;
function pass(ticks: number) {
	const from = performance.now();
	try {
		forest.pass(ticks);
	} catch {
		// The state is lost, so time stops until the visitor resets.
		play(false);
		say("play", "Reset first");
		return;
	}
	spent += performance.now() - from;
	passed += ticks;
	if (passed >= 5 * hz) {
		say("cost", `${((spent / passed) * hz).toFixed(1)} ms`);
		spent = passed = 0;
	}
	land.take(forest);
	readings();
}
function paint(seconds: number) {
	clock += seconds;
	// The picture follows the sky slowly.
	const soon = Math.min(1, seconds * 0.8);
	deck += (forest.read("cloud")! - deck) * soon;
	haze += (forest.read("haze")! - haze) * soon;
	land.weather(deck, haze, forest.read("pelt")!);
	if (view === "river" && playing) {
		gone += seconds * 0.55;
		// The camera keeps the turn that the visitor gave it.
		const [at, to] = [new T.Vector3(), new T.Vector3()];
		glide(at, to);
		const moved = to.clone().sub(seat);
		controls.target.add(moved);
		camera.position.add(moved);
		seat.copy(to);
	}
	controls.update();
	// Stay over the ground and the water.
	const { x, y, z } = camera.position;
	const least =
		Math.max(land.height(x, z), land.river(z)[1]) +
		(view === "close" ? 0.12 : 0.5);
	if (y < least) camera.position.y = least;
	land.uniforms.time.value = clock;
	land.look(renderer, camera, controls.target, Math.min(1, owed));
	renderer.toneMappingExposure = 1.5 * land.opens();
	film.render(Math.round(clock * 60));
}
/** Pixels of the picture per pixel of the page. A slow machine gets fewer. */
let sharp = Math.min(1.5, devicePixelRatio);
const times: number[] = [];
function pace(ms: number) {
	// A pause of the page says nothing about the machine, and in fast time the laws
	// take the time that a smaller picture would not give back.
	if (ms > 250 || ui("pace").value !== "1" || times.push(ms) < 45) return;
	const usual = times.sort((a, b) => a - b)[22];
	times.length = 0;
	say("frames", `${Math.round(1000 / usual)} per second`);
	if (usual < 20 || sharp <= 0.75) return;
	sharp = Math.max(0.75, sharp * 0.85);
	resize();
}
function frame(now: number) {
	requestAnimationFrame(frame);
	pace(now - last);
	const seconds = Math.min(0.1, (now - last) / 1000);
	last = now;
	if (!document.hidden) run(seconds);
}
function run(seconds: number) {
	if (playing) {
		owed += seconds * hz * Number(ui("pace").value);
		const ticks = Math.floor(owed);
		if (ticks) {
			owed -= ticks;
			pass(ticks);
		}
	}
	paint(playing ? seconds : 0);
}

const act = (name: string, ...values: number[]) =>
	forest.act(name, Float64Array.from(values));
ui("rain").addEventListener("input", () => {
	act("rain", ui("rain").valueAsNumber);
	say("rate", ui("rain").value);
});
ui("river").addEventListener("input", () => {
	act("inflow", ui("river").valueAsNumber);
	say("feed", ui("river").value);
});
/** Wind that the visitor set. */
let blows: [number, number] | undefined;
ui("wind").addEventListener("input", () => {
	const speed = ui("wind").valueAsNumber;
	blows = [0.55 * speed, 0.835 * speed];
	act("wind", ...blows);
	say("gust", ui("wind").value);
});
ui("dig").addEventListener("click", () => {
	const { x, z } = controls.target;
	act("dig", x, z, 3, 0.8);
	land.take(forest, true);
});
/** A strong shove by one person, N s. */
const SHOVE = 400;
/** A stone that a hand throws, kg and m/s. */
const THROWN = [3, 9] as const;
/** How far a hand presses plants over, as a sine. */
const PRESS = 0.9;
/** The hole of a spade or two, radius and depth in m. */
const SPADE = [0.9, 0.3] as const;
function push(stone: Float32Array | null) {
	if (!stone) return;
	const [x, , z, , kg] = stone;
	const way = controls.target.clone().sub(camera.position).setY(0).normalize();
	act("push", x, z, SHOVE * way.x, SHOVE * way.z);
	say("stone", `${Math.round(kg).toLocaleString("en")} kg`);
}
ui("push").addEventListener("click", () => push(land.beside(controls.target)));
ui("fell").addEventListener("click", () => {
	const at = land.tree(controls.target);
	if (!at) return;
	// It falls over the place that the camera looks at.
	const [east, south] = [controls.target.x - at[0], controls.target.z - at[1]];
	act("fell", ...at, east || 1, south);
	land.take(forest, true);
});
let pressed = [0, 0];
canvas.addEventListener("pointerdown", (e) => {
	pressed = [e.clientX, e.clientY];
});
canvas.addEventListener("pointerup", (e) => {
	// A drag turns the camera.
	if (Math.hypot(e.clientX - pressed[0], e.clientY - pressed[1]) > 4) return;
	const box = canvas.getBoundingClientRect();
	const way = new T.Vector3(
		(2 * (e.clientX - box.left)) / box.width - 1,
		1 - (2 * (e.clientY - box.top)) / box.height,
		0.5,
	)
		.unproject(camera)
		.sub(camera.position)
		.normalize();
	const met = land.touch(camera.position, way);
	if (met?.kind === "stone") push(met.stone);
	else if (met?.kind === "wood") {
		const to = way.clone().setY(0).normalize().multiplyScalar(SHOVE);
		act("push", met.x, met.z, to.x, to.z);
	} else if (met?.kind === "tree") act("fell", met.x, met.z, way.x || 1, way.z);
	else if (met?.kind === "water") act("toss", met.x, met.z, ...THROWN);
	else if (met?.kind === "plant") {
		const to = way.clone().setY(0).normalize().multiplyScalar(PRESS);
		act("brush", met.x, met.z, to.x, to.z);
	} else if (met) act("dig", met.x, met.z, ...SPADE);
	if (met && met.kind !== "plant")
		land.take(forest, true, met.kind === "ground");
});
function play(on: boolean) {
	playing = on;
	say("play", on ? "Pause" : "Play");
}
play(playing);
ui("play").addEventListener("click", () => play(!playing));
ui("reset").addEventListener("click", () => {
	forest.free();
	forest = Forest.open(JSON.stringify(description));
	act("rain", ui("rain").valueAsNumber);
	act("inflow", ui("river").valueAsNumber);
	if (blows) act("wind", ...blows);
	land.take(forest, true);
	readings();
	play(playing);
});
ui("view").addEventListener("change", () => aim(ui("view").value as View));
function resize() {
	// WebGPU cannot draw into a picture without pixels, and the film halves this one often.
	const w = Math.max(64, canvas.clientWidth);
	const h = Math.max(64, canvas.clientHeight);
	renderer.setPixelRatio(sharp);
	renderer.setSize(w, h, false);
	film.setSize(w, h);
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
}
resize();
new ResizeObserver(resize).observe(canvas);
aim("river");
readings();
await phase("Drawing the first frame");
paint(0);
await shown();
last = performance.now();
// A check draws its own moments: open the page with #hold.
if (location.hash === "#hold")
	Object.assign(window, {
		forestPage: { pass, paint, run, aim, camera, controls, scene, land, act },
	});
else requestAnimationFrame(frame);
