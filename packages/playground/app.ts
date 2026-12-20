import { loss } from "./model.ts";
import { sample as advance } from "./runtime.ts";

const $ = (id: string) => {
	const el = document.getElementById(id);
	if (!el) throw Error(id);
	return el;
};
const number = (id: string) => ($(id) as HTMLInputElement).valueAsNumber;
const text = (id: string, value: string) => {
	$(id).textContent = value;
};
const shapes = (id: string, count: number, fn: (i: number) => string) => {
	$(id).innerHTML = Array.from({ length: count }, (_, i) => fn(i)).join("");
	return [...$(id).children];
};
shapes(
	"stars",
	64,
	(i) =>
		`<circle cx="${(i * 197) % 800}" cy="${(i * i * 17) % 143}" r="${(i % 3) * 0.4 + 0.5}"/>`,
);
shapes(
	"ripples",
	45,
	(i) =>
		`<path d="M${(i * 97) % 800} ${225 + ((i * 23) % 65)}h${(i % 6) * 9 + 12}"/>`,
);
shapes("trees", 18, (i) => {
	const x = i % 2 ? 800 - i * 12 : i * 12;
	const s = 1.65 - i * 0.06 + ((i * 17) % 7) * 0.07;
	return `<use href="#pine" transform="translate(${x} ${270 + i * 2 - 140 * s}) scale(${s})"/>`;
});
const flames = shapes(
	"flames",
	13,
	(i) =>
		`<path fill="${["#fa5828", "#ff9626", "#ffe882"][Math.floor(i / 5)]}"/>`,
);
const steam = shapes("steam", 3, () => "<path/>");
const bubbles = shapes("bubbles", 10, () => '<circle r="3"/>');
let state: { kg: number; c: number },
	elapsed: number,
	trace: number[],
	running = !matchMedia("(prefers-reduced-motion: reduce)").matches;
let last = performance.now();
function reset() {
	state = { kg: number("amount"), c: 20 };
	elapsed = 0;
	fraction = 0;
	trace = [20];
	last = performance.now();
	draw();
}
function tick(seconds: number) {
	while (seconds > 0 && state.kg) {
		const dt = Math.min(seconds, 1);
		state = advance(state, number("power"), number("air"), dt);
		elapsed += dt;
		seconds -= dt;
		trace.push(state.c);
		if (trace.length > 301) trace.shift();
	}
	if (!state.kg) running = false;
	draw();
}
function draw() {
	const { kg, c } = state,
		power = number("power"),
		air = number("air");
	const net = power - loss * (c - air);
	const boiling = c === 100 && net > 0 && kg > 0;
	text(
		"status",
		!kg
			? "Dry · reset"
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
	).disabled = !kg;
	$("curve").setAttribute(
		"points",
		trace.map((v, i) => `${i},${105 - v}`).join(" "),
	);
	$("water").style.opacity = String(kg ? 1 : 0);
	$("water").setAttribute("transform", `translate(0 ${250 - kg * 25})`);
	$("bubbles").style.opacity = String(boiling ? 1 : 0);
	$("steam").style.opacity = String(boiling ? 0.7 : 0);
	$("fire").style.opacity = String(power ? 0.5 + power / 10000 : 0);
	animate(elapsed);
}
function animate(t: number) {
	const strength = Math.sqrt(number("power") / 5000);
	flames.forEach((f, i) => {
		const x = 400 + ((i % 5) - 2) * 24 + (i > 9 ? 24 : 0);
		const h =
			(135 - 27 * Math.floor(i / 5) + 20 * Math.sin(t * 6 + i * 8)) * strength;
		f.setAttribute(
			"d",
			`M${x - 22} 328 q-4 -28 22 -${h} q44 ${h * 0.78} 22 ${h}Z`,
		);
	});
	steam.forEach((p, i) => {
		p.setAttribute(
			"d",
			`M${360 + i * 40} 145 q${17 * Math.sin(t * 3 + i)} -17 0 -35 t0 -35`,
		);
	});
	bubbles.forEach((b, i) => {
		b.setAttribute("cx", String(i * 14 - 63));
		b.setAttribute("cy", String((i * 7 + 30 - ((t * 12) % 30)) % 30));
	});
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
function frame(now: number) {
	if (running && !document.hidden) {
		fraction +=
			(Math.max(0, Math.min(now - last, 250)) *
				Number(($("speed") as HTMLSelectElement).value)) /
			1000;
		if (fraction >= 1) {
			const n = Math.floor(fraction);
			fraction -= n;
			tick(n);
		}
		animate(now / 1000);
	}
	last = now;
	requestAnimationFrame(frame);
}
reset();
requestAnimationFrame(frame);
