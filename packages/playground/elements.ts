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
const make = (power: number, wind: number) => ({
	power,
	wind,
	amount: 1,
	kg: 1,
	c: 20,
	energy: 0,
	seconds: 0,
	// Flames, steam and ripples move in real time at every simulation speed.
	drawn: 0,
	speed: 1,
	playing: !matchMedia("(prefers-reduced-motion: reduce)").matches,
});
const scenes = { fire: make(5000, 0.8), water: make(2400, 0.8) };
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
	const { power, wind, c, kg, energy, seconds, drawn } = active;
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
	show(key, drawn, power, wind, kg, c);
}
function controls() {
	text("watts", `${active.power} W`);
	text("kg", `${active.amount.toFixed(2)} kg`);
	text("level", `${active.wind.toFixed(1)} m/s`);
	render();
}
function select(id: keyof typeof scenes) {
	key = id;
	active = scenes[key];
	const water = key === "water";
	document.body.classList.toggle("water", water);
	for (const name of Object.keys(scenes)) {
		element(name).setAttribute("aria-pressed", String(name === id));
		element(name).dataset.state = name === id ? "on" : "off";
	}
	for (const input of ["power", "wind", "speed", "amount"] as const) {
		(element(input) as HTMLInputElement).value = String(active[input]);
		element(input).dispatchEvent(new Event("sync"));
	}
	element("modelRow").hidden = !water;
	element("amountRow").hidden = !water;
	text("title", water ? "Water" : "Fire");
	text("left", water ? "Temperature" : "Delivered power");
	text("right", water ? "Water remaining" : "Energy delivered");
	element("description").replaceChildren(
		...(water
			? [
					"A 20 °C sample heated in 20 °C air.",
					"PhysZ gives the water level from the mass and the steam from the water boiled off. Ripples and bubbles are drawn.",
					"Wind moves the picture. It does not cool the water.",
					"Changing mass or heat capacity restarts the sample.",
				]
			: [
					"Power is prescribed heat output. Energy accumulates over simulation time.",
					"PhysZ gives the height, temperature, speed and lean of the flame from that power and the wind. Tongues, sparks and embers are drawn. Fuel chemistry is not modelled.",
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
		drawn: 0,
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
for (const id of ["power", "wind", "speed", "amount"] as const) {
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
		active.drawn += dt;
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
