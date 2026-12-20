import {
	Mesh,
	OrthographicCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	Vector2,
	WebGLRenderer,
} from "three";
import shader from "./elements.glsl" with { type: "text" };
import { sample } from "./runtime.ts";

const element = (id: string) => {
	const el = document.getElementById(id);
	if (!el) throw Error(id);
	return el;
};
const text = (id: string, v: string) => {
	element(id).textContent = v;
};
const canvas = document.querySelector("canvas")!;
const context = canvas.getContext("webgl2", { alpha: false, antialias: false });
if (!context) {
	text(
		"message",
		"WebGL 2 is required. Enable hardware acceleration or use another browser.",
	);
	throw Error("No WebGL 2 context");
}
const renderer = new WebGLRenderer({ canvas, context });
const scene = new Scene();
const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const uniforms = {
	resolution: { value: new Vector2() },
	t: { value: 0 },
	power: { value: 0 },
	water: { value: false },
	motion: { value: 0 },
	fill: { value: 1 },
	heat: { value: 0 },
};
scene.add(
	new Mesh(
		new PlaneGeometry(2, 2),
		new ShaderMaterial({
			uniforms,
			fragmentShader: shader,
			vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
		}),
	),
);
const make = (power: number, motion: number) => ({
	power,
	motion,
	amount: 1,
	kg: 1,
	c: 20,
	energy: 0,
	seconds: 0,
	time: 0,
	speed: 1,
	playing: !matchMedia("(prefers-reduced-motion: reduce)").matches,
});
const scenes = { fire: make(2800, 62), water: make(0, 42) };
let key: keyof typeof scenes = "fire",
	active = scenes.fire,
	last = performance.now();
function render() {
	const { power, motion, time, c, kg, energy, seconds } = active;
	const water = key === "water";
	uniforms.t.value = time;
	uniforms.water.value = water;
	uniforms.power.value = power / 5000;
	uniforms.motion.value = motion / 100;
	uniforms.fill.value = kg / 3;
	uniforms.heat.value = (c - 20) / 80;
	text("first", water ? (kg ? `${c.toFixed(1)} °C` : "Dry") : `${power} W`);
	text(
		"second",
		water ? `${Math.round(kg * 1000)} g` : `${(energy / 1000).toFixed(1)} kJ`,
	);
	text(
		"elapsed",
		`${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`,
	);
	text("play", active.playing ? "Pause" : "Play");
	(element("play") as HTMLButtonElement).disabled = water && !kg;
	canvas.style.opacity = String(water && !kg ? 0 : 1);
	renderer.render(scene, camera);
}
function controls() {
	text("watts", `${active.power} W`);
	text("kg", `${active.amount.toFixed(2)} kg`);
	text("level", `${active.motion}%`);
	render();
}
function select(id: keyof typeof scenes) {
	key = id;
	active = scenes[key];
	const water = key === "water";
	document.body.classList.toggle("water", water);
	for (const name of Object.keys(scenes))
		element(name).setAttribute("aria-pressed", String(name === id));
	for (const input of ["power", "motion", "speed", "amount"] as const)
		(element(input) as HTMLInputElement).value = String(active[input]);
	element("amountRow").hidden = !water;
	text("chapter", water ? "02　/　LIQUID" : "01　/　ENERGY");
	text("title", water ? "Water" : "Fire");
	text("left", water ? "Temperature" : "Delivered power");
	text("right", water ? "Water remaining" : "Energy delivered");
	text("effect", water ? "Surface roughness" : "Turbulence");
	text(
		"description",
		water
			? "A 20 °C sample heated in 20 °C air. Mass controls the illustrated water level. Waves and reflections are procedural. Changing initial mass restarts the sample."
			: "Power is prescribed heat output. Energy accumulates over simulation time. The flame and sparks illustrate that output without modelling fuel chemistry.",
	);
	last = performance.now();
	controls();
}
function reset() {
	Object.assign(active, {
		seconds: 0,
		energy: 0,
		time: 0,
		c: 20,
		kg: active.amount,
	});
	last = performance.now();
	controls();
}
element("fire").onclick = () => select("fire");
element("water").onclick = () => select("water");
element("reset").onclick = reset;
element("play").onclick = () => {
	active.playing = !active.playing;
	last = performance.now();
	render();
};
for (const id of ["power", "motion", "speed", "amount"] as const) {
	element(id).oninput = () => {
		active[id] = Number(
			(element(id) as HTMLInputElement | HTMLSelectElement).value,
		);
		if (id === "amount") reset();
		else controls();
	};
}
function resize() {
	const { clientWidth: w, clientHeight: h } = canvas;
	const scale = Math.min(devicePixelRatio, 1.5, Math.sqrt(950000 / (w * h)));
	renderer.setSize(w * scale, h * scale, false);
	renderer.getDrawingBufferSize(uniforms.resolution.value);
	render();
}
const observer = new ResizeObserver(resize);
observer.observe(canvas);
let frameId: number;
function frame(now: number) {
	const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
	last = now;
	if (active.playing && !document.hidden) {
		const seconds = dt * active.speed;
		active.time += dt;
		active.seconds += seconds;
		if (key === "water") {
			Object.assign(active, sample(active, active.power, 20, seconds));
			if (!active.kg) active.playing = false;
		} else active.energy += sample(active, active.power, 20, seconds).joules;
		render();
	}
	frameId = requestAnimationFrame(frame);
}
resize();
select("fire");
frameId = requestAnimationFrame(frame);
window.addEventListener("pagehide", (event) => {
	if (event.persisted) return;
	cancelAnimationFrame(frameId);
	observer.disconnect();
	for (const mesh of scene.children) {
		if (!(mesh instanceof Mesh)) continue;
		mesh.geometry.dispose();
		mesh.material.dispose();
	}
	renderer.dispose();
});
