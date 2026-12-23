// The page of First Due: input, readings, station and sound. The rules are in
// brigade.ts and the picture is in yard.ts.
import * as T from "three";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { buy, Incident, recall, settle } from "./brigade.ts";
import { calls, gear, items, prices, type Vec } from "./calls.ts";
import { lakeside } from "./lakeside.ts";
import { asset, shown, step } from "./loading.ts";
import { night } from "./night.ts";
import { type Film, overture } from "./overture.ts";
import { type Setting, yard } from "./yard.ts";

const get = <E extends HTMLElement>(id: string) =>
	document.getElementById(id) as E;
const canvas = document.querySelector("canvas")!;
/** Pictures of the calls on their cards. */
const cards: Record<string, string> = {
	house: "asset:house-fire.webp",
	alley: "asset:alley-fire.webp",
	villa: "asset:villa-fire.webp",
	tower: "asset:tower-fire.webp",
	forest: "asset:forest-fire.webp",
};
/** Places that stand. The others are being built. */
const settings: Record<string, Setting> = { house: lakeside, alley: night };
const photos: Record<string, string> = {
	pump: "asset:item-pump.webp",
	nozzle: "asset:item-nozzle.webp",
	hose: "asset:item-hose.webp",
	tank: "asset:item-tank.webp",
	foam: "asset:item-foam.webp",
	suit: "asset:item-suit.webp",
	ladder: "asset:item-ladder.webp",
};

const kept = (url: string) =>
	asset(url, async (local) =>
		URL.createObjectURL(await (await fetch(local)).blob()),
	);
const file = (url: string) =>
	new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
const solid = async (url: string) => (await file(url)).scene;
const troupe = async (url: string) => {
	const { scene, animations } = await file(url);
	return { cast: scene, clips: animations };
};

const name = "first-due";
let stored: string | null = null;
try {
	stored = localStorage.getItem(name);
} catch {}
const career = recall(stored);
const stands = (i: number) => calls[i].id in settings;
const ready = (i: number) => stands(i) && career.fame >= calls[i].needs;
/** One page holds one place. A call elsewhere opens a page of its own. */
const asked = calls.findIndex(
	({ id }) => id === new URLSearchParams(location.search).get("call"),
);
const travelled = asked >= 0 && ready(asked);
let level = travelled ? asked : 0;
const here = calls[level].id;

const [shots, stock, monitors, people, crew] = await Promise.all([
	Promise.all(calls.map(({ id }) => kept(cards[id]))),
	Promise.all(items.map((item) => kept(photos[item]))),
	Promise.all(
		["bob:monitor-1", "bob:monitor-2", "bob:monitor-3"].map(async (url) =>
			solid(await kept(url)),
		),
	),
	kept("bob:people").then(troupe),
	kept("bob:firefighter").then(troupe),
]);
const ground = await yard(canvas, { people, crew, monitors }, settings[here]);
items.forEach((item, i) => {
	get<HTMLImageElement>(`photo-${item}`).src = stock[i];
});

calls.forEach(({ id }, i) => {
	get(`shot-${id}`).style.backgroundImage = `url("${shots[i]}")`;
});

const save = () => {
	try {
		localStorage.setItem(name, JSON.stringify(career));
	} catch {}
};
const dollars = (n: number) => `$${n.toLocaleString("en-US")}`;
const write = (id: string, text: string) => {
	const node = get(id);
	if (node.textContent !== text) node.textContent = text;
};

let incident!: Incident;
let running = false;
let spraying = false;
let settled = false;
let wait = 0;
let target: Vec = [0, 0, 0];
const aim = new T.Vector2();
const station = get("station");
const play = get<HTMLButtonElement>("play");
const marks = [
	...document.querySelectorAll<HTMLButtonElement>("#marks button"),
];

function restock() {
	write("money", dollars(career.money));
	write("fame", String(career.fame));
	write("purse", dollars(career.money));
	write("renown", String(career.fame));
	calls.forEach(({ id, needs }, i) => {
		const stars = career.stars[id] ?? 0;
		get<HTMLButtonElement>(`call-${id}`).disabled = !ready(i);
		write(
			`stars-${id}`,
			ready(i)
				? stars
					? `${"★".repeat(stars)}${"☆".repeat(3 - stars)}`
					: "New call"
				: stands(i)
					? `Needs ${needs} reputation`
					: "Being built in 3D",
		);
	});
	for (const item of items) {
		const step = career.gear[item];
		const price = prices[step + 1];
		const button = get<HTMLButtonElement>(`buy-${item}`);
		write(`step-${item}`, gear[item].steps[step]);
		button.disabled = price === undefined || price > career.money;
		button.textContent =
			price === undefined
				? "Best there is"
				: `${gear[item].steps[step + 1]} · ${dollars(price)}`;
	}
}
function pause(stop: boolean) {
	running = !stop && !incident.result;
	if (!running) spraying = false;
	play.textContent = running ? "Pause" : "Resume";
}
function open(show: boolean) {
	station.hidden = !show;
	// A finished call has nothing to resume.
	play.disabled = show || settled;
	if (show) restock();
	pause(show);
}
function begin(next: number, opening = true) {
	const { id, name, brief, limit } = calls[next];
	if (id !== here) return location.assign(`?call=${id}`);
	level = next;
	const place = ground.open(Math.min(2, career.gear.nozzle));
	incident = new Incident(calls[next], place, career);
	settled = false;
	wait = 0;
	target = [...place.cells[0].at];
	aim.set(0, 0);
	write("case", name);
	write("tip", brief);
	get("result").hidden = true;
	marks.forEach((mark, i) => {
		mark.hidden = !incident.people[i];
	});
	get("go").hidden = true;
	open(false);
	last = clock(limit);
	if (!opening || calm.matches) return arrive();
	pause(true);
	play.disabled = true;
	film = overture(id, ground.stand);
	filmed = 0;
	document.body.dataset.film = "on";
	get("skip").hidden = false;
}
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const clock = (seconds: number) =>
	`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
let film: ReturnType<typeof overture> | undefined;
let filmed = 0;
let last = "";
const line = get("line");
/** The engine is there. Play starts from the picture that is on screen. */
function arrive() {
	film = undefined;
	delete document.body.dataset.film;
	get("skip").hidden = true;
	line.textContent = "";
	line.removeAttribute("style");
	incident.arrive();
	play.disabled = false;
	pause(false);
}
/** The line of the opening. Its last words fly to the clock in the bar. */
function speak({ line: words, read, last: ends, left }: Film) {
	const text = read < 0 ? "" : ends ? last : words;
	if (line.textContent !== text) line.textContent = text;
	const come = Math.min(1, Math.max(0, read) / 0.2);
	const rest = (1 - come) ** 3;
	line.style.filter = rest > 0.01 ? `blur(${3 * rest}px)` : "";
	line.toggleAttribute("data-big", ends);
	let move = `translateY(${10 * rest}px)`;
	const fly = ends ? 1 - Math.min(1, left / 0.6) : 0;
	if (fly > 0) {
		const s = fly * fly * (3 - 2 * fly);
		line.style.transform = "";
		const from = line.getBoundingClientRect();
		const to = get("time").getBoundingClientRect();
		const small = 1 + (to.height / from.height - 1) * s;
		move = `translate(${(to.left - from.left) * s}px,${(to.top - from.top) * s}px) scale(${small})`;
	}
	line.style.transform = move;
}
function finish() {
	settled = true;
	const { stars, pay, fame, spared } = settle(career, incident);
	save();
	const won = incident.result === "won";
	write("verdict", won ? "Everyone is out. Fire is out." : "Time ran out");
	write(
		"tally",
		won
			? `${"★".repeat(stars)}${"☆".repeat(3 - stars)} ${dollars(pay)} earned, ${fame} reputation, ${Math.round(100 * spared)} % of the property untouched, ${Math.floor(incident.left)} s left.`
			: `${incident.saved} of ${incident.people.length} people reached safety, ${incident.burning} fires still burning.`,
	);
	get("again").textContent = won ? "Do it better" : "Try again";
	get("onward").hidden = !(won && calls[level + 1] && ready(level + 1));
	get("result").hidden = false;
	open(true);
	get("result").scrollIntoView({ block: "nearest" });
	get(get("onward").hidden ? "again" : "onward").focus();
}

calls.forEach(({ id }, i) => {
	get(`call-${id}`).onclick = () => begin(i);
});
for (const item of items)
	get(`buy-${item}`).onclick = () => {
		if (buy(career, item)) save();
		restock();
	};
play.onclick = () => pause(running);
get("restart").onclick = () => begin(level, false);
get("again").onclick = () => begin(level, false);
get("onward").onclick = () => begin(level + 1);
get("base").onclick = () => {
	if (film) arrive();
	open(station.hidden);
};
get("skip").onclick = arrive;
const go = () => {
	loud.checked = true;
	hear();
	begin(level);
};
get("go").onclick = go;
const send = (i: number) => {
	const person = incident.people[i];
	if (!running || !person) return;
	if (!incident.send(i))
		write(
			"tip",
			person.state === "hot"
				? "Too hot for the crew. Cool the fire next to them first."
				: person.state === "waits"
					? "Your crew is already out."
					: "Your crew is on it.",
		);
};
marks.forEach((mark, i) => {
	mark.onclick = () => send(i);
});

const point = (event: PointerEvent) => {
	const { left, top, width, height } = canvas.getBoundingClientRect();
	aim.set(
		T.MathUtils.clamp((2 * (event.clientX - left)) / width - 1, -1, 1),
		T.MathUtils.clamp(1 - (2 * (event.clientY - top)) / height, -1, 1),
	);
};
canvas.onpointermove = point;
canvas.onpointerdown = (event) => {
	// A page that opened by itself may only make a sound after the first touch.
	if (sound && loud.checked) sound.all.resume();
	if (film) return arrive();
	point(event);
	canvas.setPointerCapture(event.pointerId);
	spraying = running;
};
canvas.onpointerup = canvas.onpointercancel = () => {
	spraying = false;
};
const spray = get<HTMLButtonElement>("spray");
spray.onpointerdown = () => {
	spraying = running;
};
spray.onpointerup =
	spray.onpointerleave =
	spray.onpointercancel =
		() => {
			spraying = false;
		};
const held = new Set<string>();
// Without a keyboard these two walk while they are held.
for (const [id, key] of [
	["near", "w"],
	["back", "s"],
]) {
	const step = get<HTMLButtonElement>(id);
	step.onpointerdown = () => held.add(key);
	step.onpointerup =
		step.onpointerleave =
		step.onpointercancel =
			() => held.delete(key);
}
const typing = () =>
	document.activeElement?.closest("#station,aside,#source,[role=dialog]");
window.addEventListener("keydown", (event) => {
	if (film && ["Escape", "Enter", " "].includes(event.key)) {
		event.preventDefault();
		return arrive();
	}
	if (!running || typing()) return;
	const digit = Number(event.key);
	if (digit >= 1 && digit <= 5) send(digit - 1);
	if (event.key === " ") {
		const at = document.activeElement;
		if (at instanceof HTMLButtonElement && at !== spray) return;
		event.preventDefault();
		spraying = true;
	} else if (event.key.startsWith("Arrow")) {
		event.preventDefault();
		held.add(event.key);
	} else if (!event.metaKey && !event.ctrlKey)
		held.add(event.key.toLowerCase());
});
window.addEventListener("keyup", ({ key }) => {
	held.delete(key);
	held.delete(key.toLowerCase());
	if (key === " ") spraying = false;
});
window.addEventListener("blur", () => {
	held.clear();
	spraying = false;
});
document.addEventListener("visibilitychange", () => {
	if (document.hidden && running) pause(true);
});

// Noise through filters: the roar of the fire, the hiss of the hose and the
// single sounds of the opening.
type Sound = {
	all: AudioContext;
	fire: GainNode;
	hose: GainNode;
	/** Noise swept from one pitch to another, or a tone without a filter. */
	burst(
		type: BiquadFilterType | "tone",
		hz: [number, number],
		loud: number,
		rise: number,
		fall: number,
		after?: number,
	): void;
};
let sound: Sound | undefined;
const loud = get<HTMLInputElement>("sound");
function hear() {
	if (!sound) {
		const all = new AudioContext();
		const buffer = all.createBuffer(1, all.sampleRate * 3, all.sampleRate);
		const wave = buffer.getChannelData(0);
		for (let i = 0; i < wave.length; i++) wave[i] = Math.random() * 2 - 1;
		const noise = (type: BiquadFilterType) => {
			const source = all.createBufferSource();
			const filter = all.createBiquadFilter();
			source.buffer = buffer;
			source.loop = true;
			filter.type = type;
			source.connect(filter);
			return { source, filter };
		};
		const voice = (type: BiquadFilterType, hz: number) => {
			const { source, filter } = noise(type);
			const gain = all.createGain();
			filter.frequency.value = hz;
			gain.gain.value = 0;
			filter.connect(gain).connect(all.destination);
			source.start();
			return gain;
		};
		sound = {
			all,
			fire: voice("lowpass", 260),
			hose: voice("bandpass", 2600),
			burst(type, [from, to], loud, rise, fall, after = 0) {
				const at = all.currentTime + after;
				const end = at + rise + fall;
				const gain = all.createGain();
				let source: AudioScheduledSourceNode;
				let pitch: AudioParam;
				if (type === "tone") {
					const tone = all.createOscillator();
					source = tone;
					pitch = tone.frequency;
					tone.connect(gain);
				} else {
					const made = noise(type);
					source = made.source;
					pitch = made.filter.frequency;
					made.filter.connect(gain);
				}
				pitch.setValueAtTime(from, at);
				pitch.exponentialRampToValueAtTime(to, end);
				gain.gain.setValueAtTime(0.0001, at);
				gain.gain.exponentialRampToValueAtTime(loud, at + rise);
				gain.gain.exponentialRampToValueAtTime(0.0001, end);
				gain.connect(all.destination);
				source.start(at);
				source.stop(end);
			},
		};
	}
	if (loud.checked) sound.all.resume();
	else sound.all.suspend();
}
loud.onchange = hear;
function cue(name: NonNullable<Film["sound"]>) {
	const burst = sound?.burst;
	if (!burst || !loud.checked) return;
	if (name === "ignite") {
		burst("lowpass", [180, 1100], 0.5, 0.35, 0.9, 0.25);
		burst("highpass", [3000, 5200], 0.05, 0.02, 0.18, 0.25);
	} else if (name === "hit") {
		burst("tone", [72, 36], 0.7, 0.01, 0.75);
		burst("lowpass", [900, 120], 0.35, 0.005, 0.22);
	} else burst("bandpass", [260, 900], 0.6, 0.9, 1.4);
}

const ring = get("ring");
const words = {
	waits: "Send crew",
	hot: "Too hot",
	crew: "Crew on the way",
	safe: "Safe",
};
function readings() {
	const { left, people, tankKg, stream, call } = incident;
	const s = Math.max(0, Math.ceil(left));
	write("time", `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`);
	get("time").toggleAttribute("data-low", left < call.limit / 4);
	write("saved", `${incident.saved} of ${people.length}`);
	write("fires", String(incident.burning));
	write("water", `${Math.round(tankKg / 10) * 10} L`);
	const [x, y] = ground.spot(target);
	ring.style.translate = `${x * canvas.clientWidth}px ${y * canvas.clientHeight}px`;
	ring.toggleAttribute("data-far", !stream.reaches);
	const { clientWidth: wide, clientHeight: high } = canvas;
	const placed: { x: number; y: number; w: number }[] = [];
	people.forEach((person, i) => {
		const mark = marks[i];
		const [a, b, c, h] = [...person.at, incident.place.people[i].height];
		const [u, v] = ground.spot([a, b + h + 0.35, c]);
		// Someone out of view keeps their label at the edge, below one that is there.
		const { offsetWidth: w, offsetHeight: t } = mark;
		const x = T.MathUtils.clamp(u * wide - w / 2, 4, wide - 4 - w);
		let y = T.MathUtils.clamp(v * high - t, 4, high - 4 - t);
		for (const seen of placed)
			if (
				x < seen.x + seen.w + 4 &&
				seen.x < x + w + 4 &&
				Math.abs(y - seen.y) < t + 4
			)
				y = seen.y + t + 4;
		placed.push({ x, y, w });
		mark.style.translate = `${x}px ${y}px`;
		mark.dataset.state = person.state;
		const text =
			person.state === "crew" && person.carrying
				? "Coming out"
				: words[person.state];
		if (mark.textContent !== text) mark.textContent = text;
	});
}

const tick = 1 / 30;
let before = 0;
let debt = 0;
let warned = "";
/** Whether every fire is further to the side or back than the head can turn. */
const unseen = () => {
	const [nx, , nz] = incident.place.nozzle;
	const fires = incident.fuels.filter(({ heated }) => heated === 1);
	return (
		fires.length > 0 &&
		fires.every(({ atM: [x, , z] }) => Math.abs(x - nx) > 1.6 * (nz - z))
	);
};
function advance() {
	const reach = 1.1 * tick;
	if (held.has("ArrowLeft")) aim.x -= reach;
	if (held.has("ArrowRight")) aim.x += reach;
	if (held.has("ArrowUp")) aim.y += reach;
	if (held.has("ArrowDown")) aim.y -= reach;
	aim.clampScalar(-1, 1);
	const pace = 2.2 * tick;
	ground.walk(
		pace * (Number(held.has("d")) - Number(held.has("a"))),
		pace * (Number(held.has("w")) - Number(held.has("s"))),
	);
	// A crew swings a monitor, it does not jump.
	const wish = ground.aim(aim.x, aim.y);
	target = target.map((v, i) => v + (wish[i] - v) * 0.3) as Vec;
	incident.step(target, spraying, tick);
	ground.wets(incident, spraying, tick);
	const word = !spraying
		? unseen()
			? "Something burns behind you. Step back."
			: ""
		: incident.tankKg < 20
			? "The tank is almost empty. Let it refill, or buy a bigger one."
			: incident.stream.reaches
				? unseen()
					? "Something burns behind you. Step back."
					: ""
				: "Out of reach. Walk closer. More pressure or a bigger nozzle also throws further.";
	if (word !== warned) write("tip", word || incident.call.brief);
	warned = word;
}
function frame(now: number) {
	requestAnimationFrame(frame);
	const seconds = Math.min(0.1, (now - before) / 1000);
	before = now;
	// The first picture moves while it waits for the player.
	const live =
		running || film || (!settled && (incident.result || !get("go").hidden));
	if (!live && !station.hidden) return;
	filmed += seconds;
	const shot = film?.at(filmed);
	if (shot) {
		incident.arrive(shot.aged);
		speak(shot);
		if (shot.last) document.body.dataset.film = "ends";
		if (shot.sound) cue(shot.sound);
	} else if (film) arrive();
	if (running) {
		debt += seconds;
		while (debt >= tick) {
			debt -= tick;
			advance();
		}
	}
	if (incident.result && !settled) {
		running = spraying = false;
		wait += seconds;
		if (wait > 2.8) finish();
	}
	ground.draw(live ? seconds : 0, incident, spraying, shot);
	readings();
	if (sound) {
		const at = sound.all.currentTime;
		sound.fire.gain.setTargetAtTime(
			live ? Math.min(0.5, incident.burning * 0.06) : 0,
			at,
			0.3,
		);
		sound.hose.gain.setTargetAtTime(spraying ? 0.09 : 0, at, 0.06);
	}
}
const fit = () => ground.resize(canvas.clientWidth, canvas.clientHeight);
new ResizeObserver(fit).observe(canvas);

await step("Building the scene");
fit();
begin(level, false);
pause(true);
play.disabled = true;
get("go").hidden = false;
restock();
ground.draw(0.6, incident, false);
readings();
await shown();
if (travelled) go();
requestAnimationFrame((now) => {
	before = now;
	frame(now);
});
