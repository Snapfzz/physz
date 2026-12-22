import { shown, step } from "./loading.ts";
import { show } from "./renderer.ts";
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
const make = (power: number, motion: number) => ({
	power,
	motion,
	amount: 1,
	kg: 1,
	c: 20,
	energy: 0,
	seconds: 0,

	speed: 1,
	playing: !matchMedia("(prefers-reduced-motion: reduce)").matches,
});
const scenes = { fire: make(2800, 62), water: make(0, 42) };
let waterModel: "water@1" | "water@2" = "water@1";
let key: keyof typeof scenes = "fire",
	active = scenes.fire,
	last = performance.now();
// Read unrounded state only when a replay observer requests it.
Object.defineProperty(canvas, "physicalSnapshot", {
	get() {
		const { power, kg, c, energy, seconds } = active;
		return { power, kg, c, energy, seconds };
	},
});
function render() {
	const { power, motion, c, kg, energy, seconds } = active;
	const water = key === "water";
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
	show(key, seconds, power, motion, kg, c);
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
	element("modelRow").hidden = !water;
	element("amountRow").hidden = !water;
	text("title", water ? "Water" : "Fire");
	text("left", water ? "Temperature" : "Delivered power");
	text("right", water ? "Water remaining" : "Energy delivered");
	text("effect", water ? "Surface roughness" : "Turbulence");
	element("description").replaceChildren(
		...(water
			? [
					"A 20 °C sample heated in 20 °C air.",
					"Mass controls the illustrated water level. Waves and reflections are procedural.",
					"Changing mass or heat capacity restarts the sample.",
				]
			: [
					"Power is prescribed heat output. Energy accumulates over simulation time.",
					"The flame and sparks illustrate that output without modelling fuel chemistry.",
				]
		).map((line) => {
			const item = document.createElement("li");
			item.textContent = line;
			return item;
		}),
	);
	last = performance.now();
	controls();
}
function reset() {
	Object.assign(active, {
		seconds: 0,
		energy: 0,

		c: 20,
		kg: active.amount,
	});
	last = performance.now();
	controls();
}
const model = element("model") as HTMLSelectElement;
model.onchange = () => {
	if (key !== "water" || model.value === waterModel) return;
	if (model.value !== "water@1" && model.value !== "water@2") return;
	waterModel = model.value;
	reset();
};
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
let frameId: number;
function frame(now: number) {
	const dt = Math.min(0.25, Math.max(0, (now - last) / 1000));
	last = now;
	if (active.playing && !document.hidden) {
		const seconds = dt * active.speed;

		active.seconds += seconds;
		if (key === "water") {
			Object.assign(
				active,
				sample(active, active.power, 20, seconds, waterModel),
			);
			if (!active.kg) active.playing = false;
		} else active.energy += sample(active, active.power, 20, seconds).joules;
		render();
	}
	frameId = requestAnimationFrame(frame);
}
await step("Compiling shaders");
select("fire");
frameId = requestAnimationFrame(frame);
window.addEventListener("pagehide", (event) => {
	if (event.persisted) return;
	cancelAnimationFrame(frameId);
});
await shown();
