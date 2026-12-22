import { shown, step } from "./loading.ts";
import { show } from "./renderer.ts";
import { sample as advance, waterNetWatts } from "./runtime.ts";

const $ = (id: string) => {
	const el = document.getElementById(id);
	if (!el) throw Error(id);
	return el;
};
const number = (id: string) => ($(id) as HTMLInputElement).valueAsNumber;
const text = (id: string, value: string) => {
	$(id).textContent = value;
};
const models = ["water@1", "water@2"] as const;
const selector = $("profile") as HTMLSelectElement;
let samples: { kg: number; c: number; trace: number[] }[];
let elapsed: number;
let running = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let last = performance.now();
function reset() {
	samples = models.map(() => ({ kg: number("amount"), c: 20, trace: [20] }));
	elapsed = 0;
	fraction = drawn = 0;
	last = performance.now();
	draw();
}
function dry() {
	return samples.every((s) => !s.kg);
}
function tick(seconds: number) {
	const power = number("power"),
		air = number("air");
	while (seconds > 0 && !dry()) {
		const dt = Math.min(seconds, 1);
		for (const [i, state] of samples.entries()) {
			if (elapsed >= 300) state.trace.shift();
			if (!state.kg) continue;
			const next = advance(state, power, air, dt, models[i]);
			state.c = next.c;
			state.kg = next.kg;
			if (state.kg) state.trace.push(state.c);
		}
		elapsed += dt;
		seconds -= dt;
	}
	if (dry()) running = false;
	draw();
}
selector.onchange = draw;
function draw() {
	for (const [i, s] of samples.entries()) {
		text(
			"reading" + i,
			s.kg ? `${s.c.toFixed(3)} °C · ${(s.kg * 1000).toFixed(2)} g` : "Dry",
		);
	}
	const { kg, c, trace } = samples[selector.selectedIndex],
		power = number("power"),
		air = number("air");
	const net = kg ? waterNetWatts({ kg, c }, power, air) : 0;
	const boiling = c === 100 && net > 0 && kg > 0;
	text(
		"status",
		!kg
			? dry()
				? "Dry · reset"
				: "Dry"
			: boiling
				? "Boiling"
				: Math.abs(net) < 0.5
					? "Steady"
					: net > 0
						? "Heating"
						: "Cooling",
	);
	text(
		"clock",
		`${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`,
	);
	text("heat", `${power} W`);
	text("vol", `${number("amount").toFixed(2)} kg`);
	text("ambient", `${air} °C`);
	text("temp", kg ? `${c.toFixed(1)} °C` : "—");
	text("mass", `${(kg * 1000).toFixed(0)} g`);
	text("net", kg ? `${Math.round(net)} W` : "—");
	text("play", running ? "Pause" : "Play");
	($("step") as HTMLButtonElement).disabled = (
		$("play") as HTMLButtonElement
	).disabled = dry();
	$("curve").setAttribute(
		"points",
		trace.map((v, i) => `${i},${105 - v}`).join(" "),
	);
	show("camp", drawn, power, 1.2, kg, c, air);
}
$("play").onclick = () => {
	running = !running;
	last = performance.now();
	draw();
};
$("reset").onclick = $("amount").oninput = reset;
$("step").onclick = () => {
	running = false;
	tick(30);
};
$("power").oninput = $("air").oninput = draw;
let fraction = 0;
// Flames and steam move in real time at every speed of the clock above.
let drawn = 0;
function frame(now: number) {
	if (running && !document.hidden) {
		const passed = Math.max(0, Math.min(now - last, 250)) / 1000;
		drawn += passed;
		fraction += passed * Number(($("speed") as HTMLSelectElement).value);
		if (fraction >= 1) {
			const n = Math.floor(fraction);
			fraction -= n;
			tick(n);
		} else {
			const { kg, c } = samples[selector.selectedIndex];
			show("camp", drawn, number("power"), 1.2, kg, c, number("air"));
		}
	}
	last = now;
	requestAnimationFrame(frame);
}
await step("Compiling shaders");
reset();
requestAnimationFrame(frame);
await shown();
