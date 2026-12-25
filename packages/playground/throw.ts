import { mechanics } from "@snapfzz/physz/systems.js";

const shotUrl = "bob:shot";

import { initialize } from "@snapfzz/physz";
import * as T from "three";
import { develop } from "./film.ts";
import { instances, lawn, turf } from "./flora.ts";
import { shown, step } from "./loading.ts";
import { model, trail } from "./models.ts";
import * as scan from "./scans.ts";
import {
	disc,
	dryGround,
	groundMaterial,
	image,
	loadScans,
	photograph,
	scanned,
} from "./surfaces.ts";

const sdk = mechanics(await initialize());
const get = (id: string) => document.getElementById(id)!;
const angle = get("angle") as HTMLInputElement;
const action = get("action") as HTMLButtonElement;
const canvas = document.querySelector("canvas")!;
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
const scene = new T.Scene(),
	camera = new T.PerspectiveCamera(53, 1, 0.05, 3000);
camera.layers.enable(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
const target = new T.Vector3();
const film = develop(renderer, scene, camera, 1.3, target);
const [scans, day, tufts, blades] = await Promise.all([
	loadScans({
		grass: scan.grass,
		dirt: scan.dirt,
		sand: scan.sand,
		timber: scan.timber,
	}),
	photograph(renderer, { ...scan.alps, turn: 0.8 }),
	model("asset:grass.glb"),
	image("asset:blades-alpha.webp", false, "from-image"),
]);
scene.environment = day.environment;
scene.environmentRotation.y = day.turn;
scene.fog = new T.FogExp2(0x8fa6bb, 0.0013);
const strength = Math.max(...day.irradiance.toArray());
const sun = new T.DirectionalLight(
	new T.Color(...day.irradiance.clone().divideScalar(strength).toArray()),
	strength,
);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, {
	left: -9,
	right: 9,
	top: 9,
	bottom: -9,
	near: 1,
	far: 70,
});
disc(sun);
sun.shadow.normalBias = 0.004;
sun.shadow.bias = -0.0003;
scene.add(day.sky, sun, sun.target);
// Follow the shot in whole metres so the shadow edges do not crawl.
function shade(x: number) {
	sun.target.position.set(Math.round(x), 0, 0);
	sun.position.copy(day.sun).multiplyScalar(35).add(sun.target.position);
}
let seed = 7;
function random() {
	seed = (seed * 16807) % 2147483647;
	return seed / 2147483647;
}
const neutral = dryGround();
const wood = scanned(scans.timber, 0.9, { color: 0xe9e2d6 });
const paint = new T.MeshStandardMaterial({ color: 0xd9d6cc, roughness: 0.7 });
function box(
	material: T.Material,
	x: number,
	y: number,
	z: number,
	w: number,
	h: number,
	d: number,
) {
	// Grain runs along the local y axis, so a long plank is built upright.
	const long = material === wood && w > h;
	const m = new T.Mesh(
		long ? new T.BoxGeometry(h, w, d) : new T.BoxGeometry(w, h, d),
		material,
	);
	if (long) m.rotation.z = Math.PI / 2;
	m.position.set(x, y, z);
	m.castShadow = m.receiveShadow = true;
	scene.add(m);
	return m;
}
{
	// The field stops at the sector, so a deep crater never shows grass.
	const rim = (left: number, right: number, half: number) =>
		[
			[left, -half],
			[right, -half],
			[right, half],
			[left, half],
		].map(([x, z]) => new T.Vector2(x, z));
	const outline = new T.Shape(rim(-200, 200, 200));
	outline.holes.push(new T.Path(rim(-3.98, 33.98, 7.98)));
	const field = new T.ShapeGeometry(outline).rotateX(-Math.PI / 2);
	const splat = new Float32Array(4 * field.attributes.position.count);
	for (let i = 0; i < splat.length; i += 4) splat[i] = 1;
	field.setAttribute("splat", new T.BufferAttribute(splat, 4));
	const ground = new T.Mesh(
		field,
		groundMaterial({ ...scans, pebbles: scans.dirt }, neutral),
	);
	ground.position.y = -0.03;
	ground.receiveShadow = true;
	scene.add(ground);
	const sway = { lean: { value: new T.Vector2(0.5, 0) }, time: neutral.time };
	const { skin, clumps } = turf(tufts, blades, sway);
	const sets = clumps.slice(0, 4).map((g) => instances(scene, g, skin));
	const at = new T.Object3D();
	for (let i = 0; i < 7000; i++) {
		// The border of the sector grows thick, the field behind it is mown.
		const x = -8 + random() * 46,
			z = -(8.2 + 14 * random() ** 2.2) * (random() < 0.85 ? 1 : -1);
		at.position.set(x, -0.036, z);
		at.rotation.y = random() * 6.28;
		at.scale.setScalar(1.3 + 1.6 * random() ** 2);
		sets[Math.floor(random() * sets.length)].add(at, 0.7 + 0.45 * random());
	}
	for (const set of sets) {
		const mesh = set.build();
		mesh.castShadow = false;
		mesh.layers.set(1);
	}
	lawn(
		scene,
		random,
		18000,
		() => [-7 + 44 * random(), -(8.1 + 16 * random() ** 1.7)],
		() => -0.036,
		([, z]) => 1 - ((-8.1 - z) / 16) ** 3,
	);
}
const sand = new T.Mesh(
	new T.PlaneGeometry(38, 16, 1140, 160).rotateX(-Math.PI / 2),
	groundMaterial(scans, neutral, true),
);
sand.position.x = 15;
sand.receiveShadow = true;
scene.add(sand);
const positions = sand.geometry.attributes.position;
const tint = new T.BufferAttribute(
	new Float32Array(positions.count * 3).fill(1),
	3,
);
sand.geometry.setAttribute("color", tint);
// Densify the landing strip without tessellating the entire stadium at grain scale.
for (let i = 0; i < positions.count; i++) {
	const z = positions.getZ(i);
	positions.setZ(i, (z * Math.abs(z)) / 8);
}
function imprint() {
	for (let i = 0; i < positions.count; i++) {
		const z = positions.getZ(i);
		if (Math.abs(z) < 0.65)
			positions.setY(
				i,
				shot && showDent.checked ? shot.imprint(positions.getX(i) + 15, z) : 0,
			);
		const shade = 1 + Math.min(0, positions.getY(i)) * 14;
		tint.setXYZ(i, shade, shade, shade);
	}
	positions.needsUpdate = true;
	tint.needsUpdate = true;
	sand.geometry.computeVertexNormals();
}
const surface = get("surface") as HTMLSelectElement;
const showDent = get("dent") as HTMLInputElement;
showDent.onchange = imprint;
const path = trail(scene);
const overlays = get("overlays") as HTMLInputElement;
const velocity = new T.ArrowHelper(
	new T.Vector3(1, 0, 0),
	new T.Vector3(),
	1,
	0x007dad,
);
scene.add(velocity);
overlays.onchange = () => {
	path.line.visible = overlays.checked;
	arc.visible = overlays.checked && state === "ready";
	mark.material.visible = overlays.checked;
	velocity.visible = overlays.checked && state === "air";
};
for (const side of [-1, 1]) {
	for (let i = 0; i < 8; i++)
		box(wood, -1.6 + i * 4.75, 0.01, side * 8, 4.74, 0.12, 0.14);
	const boundary = box(paint, 16.7, 0.004, side * 3.95, 35, 0.012, 0.05);
	boundary.rotation.y = -side * 0.206;
}
// Printed distance boards beside the sector.
for (let x = 5; x <= 30; x += 5) {
	box(paint, x, 0.003, 0, 0.05, 0.01, 2 + x * 0.417);
	const tag = document.createElement("canvas");
	tag.width = 320;
	tag.height = 160;
	const ctx = tag.getContext("2d")!;
	ctx.fillStyle = "#e6e2d6";
	ctx.fillRect(0, 0, 320, 160);
	ctx.strokeStyle = ctx.fillStyle = "#1d2a33";
	ctx.lineWidth = 6;
	ctx.strokeRect(9, 9, 302, 142);
	ctx.font = "bold 104px system-ui";
	ctx.textAlign = "center";
	ctx.fillText(`${x} m`, 160, 118);
	const map = new T.CanvasTexture(tag);
	map.colorSpace = T.SRGBColorSpace;
	map.anisotropy = 8;
	const z = -(1.55 + x * 0.21);
	const board = box(wood, x, 0.4, z, 0.62, 0.32, 0.025);
	const face = new T.Mesh(
		new T.PlaneGeometry(0.58, 0.29),
		new T.MeshStandardMaterial({ map, roughness: 0.6 }),
	);
	face.position.z = 0.0135;
	face.rotation.z = -Math.PI / 2;
	board.add(face);
	for (const dx of [-0.24, 0.24])
		box(wood, x + dx, 0.2, z - 0.03, 0.045, 0.72, 0.03);
}
const circle = new T.Mesh(
	new T.CylinderGeometry(1.0675, 1.0675, 0.06, 96),
	scanned(scans.dirt, 2.3, { color: 0xb9bcc0 }),
);
circle.position.set(-1.1, 0.002, 0);
circle.receiveShadow = true;
const ring = new T.Mesh(
	new T.TorusGeometry(1.07, 0.012, 12, 128).rotateX(Math.PI / 2),
	new T.MeshStandardMaterial({ color: 0x9a9a98, metalness: 1, roughness: 0.4 }),
);
ring.position.set(-1.1, 0.034, 0);
scene.add(circle, ring);
box(paint, 0.03, 0.06, 0, 0.114, 0.1, 1.21);
const stone = await model(shotUrl);
// Turned iron that has been thrown often: dull, scuffed and dusty.
const worn = (map: T.Texture) => {
	const copy = map.clone();
	copy.wrapS = copy.wrapT = T.RepeatWrapping;
	copy.repeat.set(2, 1);
	return copy;
};
const iron = new T.MeshStandardMaterial({
	color: 0x8a857e,
	map: worn(scans.dirt.color),
	bumpMap: worn(scans.dirt.color),
	bumpScale: 0.6,
	metalness: 0.45,
	roughness: 0.58,
});
stone.traverse((part) => {
	if (!(part instanceof T.Mesh)) return;
	part.geometry.computeBoundingSphere();
	part.geometry = new T.SphereGeometry(
		part.geometry.boundingSphere!.radius,
		96,
		64,
	);
	part.material = iron;
	part.castShadow = part.receiveShadow = true;
});
scene.add(stone);
const mark = new T.Mesh(
	new T.TorusGeometry(0.26, 0.004, 8, 64),
	new T.MeshBasicMaterial({ color: 0xff802c }),
);
mark.position.y = 0.009;
scene.add(mark);
mark.rotation.x = Math.PI / 2;
mark.material.visible = path.line.visible = overlays.checked;
const arc = new T.Line(
	new T.BufferGeometry(),
	new T.LineDashedMaterial({ color: 0xffffff, dashSize: 0.23, gapSize: 0.16 }),
);
scene.add(arc);
const results: (number | null)[] = [];
let state: "ready" | "charge" | "air" | "landed" = "ready";
let started = 0,
	power = 0,
	shot: ReturnType<typeof sdk.shot> | undefined;
let view = 0,
	landing: number | null = null;
const viewButton = get("view");
viewButton.onclick = () => {
	view = (view + 1) % 3;
	viewButton.textContent = "Camera: " + ["follow", "landing", "overview"][view];
	place(stone.position.x, stone.position.y);
};
const cameraPoint = new T.Vector3();
function place(x: number, y: number) {
	stone.position.set(x, y, 0);
	shade(x);
	cameraPoint.set(
		x - 1.1,
		Math.max(0.86, y + 0.49),
		canvas.clientWidth < 650 ? 3.25 : 2.3,
	);
	target.set(x + 0.18, Math.max(0.12, y - 0.12), 0);
	if (view === 1 && landing !== null) {
		cameraPoint.set(landing - 0.42, 0.64, 0.61);
		target.set(landing, 0, 0);
	} else if (view === 2) {
		const span = Math.max(6, x);
		cameraPoint.set(
			span / 2,
			5,
			Math.max(11, (span * 1.22) / camera.aspect, span * 0.7),
		);
		target.set(span / 2, 2, 0);
	}
	camera.position.copy(cameraPoint);
	camera.lookAt(target);
}
function preview() {
	get("degrees").textContent = angle.value + "°";
	const a = (Number(angle.value) * Math.PI) / 180;
	arc.geometry.dispose();
	arc.geometry = new T.BufferGeometry().setFromPoints(
		[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(
			(i) =>
				new T.Vector3(0.44 * i * Math.cos(a), 1.96 + 0.44 * i * Math.sin(a), 0),
		),
	);
	arc.computeLineDistances();
}
angle.oninput = preview;
function meter(value: number) {
	power = value;
	get("needle").style.left = value * 100 + "%";
	get("power").textContent = Math.round(value * 100) + "%";
}
function ready() {
	state = "ready";
	angle.disabled = false;
	shot?.dispose();
	landing = null;
	shot = undefined;
	surface.disabled = false;
	path.reset();
	imprint();
	velocity.visible = false;
	action.disabled = false;
	action.textContent = "Hold to throw";
	get("round").textContent = "Attempt " + (results.length + 1) + " of 3";
	get("phase").textContent = "7.26 kg shot";
	get("reading").textContent = "Ready";
	get("stats").textContent = "";
	mark.visible = false;
	arc.visible = overlays.checked;
	meter(0);
	stone.rotation.z = 0;
	place(0, 1.96);
	preview();
}
function reset() {
	results.length = 0;
	get("score").textContent = get("log").textContent = "—";
	ready();
}
get("restart").onclick = reset;
function finish(distance: number | null) {
	state = "landed";
	results.push(distance);
	const best = Math.max(...results.map((v) => v ?? 0));
	get("score").textContent = best ? best.toFixed(2) + " m" : "—";
	get("log").textContent = results
		.map((v) => (v === null ? "Foul" : v.toFixed(2)))
		.join(" · ");
	get("phase").textContent =
		results.length === 3 ? "Match over" : "Attempt over";
	get("reading").textContent =
		distance === null ? "Foul" : distance.toFixed(2) + " m";
	if (distance === null)
		get("stats").textContent = "Let go earlier, in the green part.";
	if (!matchMedia("(prefers-reduced-motion: reduce)").matches)
		get("reading").animate(
			{ translate: ["0 0.14em", "0 0"], opacity: [0, 1] },
			{ duration: 455, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
		);
	action.disabled = false;
	action.textContent = results.length === 3 ? "New match" : "Next attempt";
}
function press() {
	if (state === "landed") {
		if (results.length === 3) reset();
		else ready();
		return;
	}
	if (state !== "ready") return;
	started = performance.now();
	state = "charge";
	angle.disabled = true;
	action.textContent = "Let go to throw";
}
function release() {
	if (state !== "charge") return;
	meter(Math.min(1, (performance.now() - started) / 1700));
	if (power >= 0.94) {
		finish(null);
		return;
	}
	surface.disabled = true;
	shot = sdk.shot(
		Number(angle.value),
		32 + 76 * power,
		surface.value === "loose" ? "loose@1" : "packed@1",
	);
	path.add(0, 1.96);
	started = performance.now();
	state = "air";
	action.disabled = true;
	action.textContent = "In flight";
	arc.visible = false;
	get("phase").textContent =
		shot.advance(0).speed.toFixed(2) + " m/s · " + angle.value + "°";
	get("reading").textContent = "In flight";
}
action.onpointerdown = (e) => {
	if (e.button !== 0) return;
	action.setPointerCapture(e.pointerId);
	press();
};
action.onpointerup = release;
action.onpointercancel = () => {
	if (state === "charge") ready();
};
window.onkeydown = (e) => {
	const other = "a,select,summary,button:not(#action),[type=checkbox]";
	if (
		e.code === "Space" &&
		!e.defaultPrevented &&
		!(e.target instanceof Element && e.target.closest(other))
	) {
		e.preventDefault();
		if (!e.repeat) press();
	}
	if (e.code === "Escape" && state === "charge") ready();
};
window.onkeyup = (e) => {
	if (e.code === "Space") release();
};
let hiddenAt = 0;
window.onblur = () => {
	if (state === "charge") ready();
};
document.onvisibilitychange = () => {
	if (document.hidden) hiddenAt = performance.now();
	else if (state === "air") started += performance.now() - hiddenAt;
};
function size() {
	const w = canvas.clientWidth,
		h = canvas.clientHeight;
	renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
	renderer.setSize(w, h, false);
	film.setSize(w, h);
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
	place(stone.position.x, stone.position.y);
}
size();
new ResizeObserver(size).observe(canvas);
ready();
await step("Compiling shaders");
renderer.setAnimationLoop(() => {
	if (document.hidden) return;
	const now = performance.now();
	const elapsed = Math.max(0, (now - started) / 1000);
	if (state === "charge") {
		meter(Math.min(1, elapsed / 1.7));
		if (power >= 0.94) finish(null);
	}
	if (state === "air" && shot) {
		const pt = shot.advance(
			Math.min(1, elapsed) *
				((get("slow") as HTMLInputElement).checked ? 0.25 : 1),
		);
		started = now;
		place(pt.x, pt.y);
		stone.rotation.z = pt.rotationZ;
		path.add(pt.x, pt.y);
		velocity.visible = overlays.checked && !pt.resting;
		velocity.position.copy(stone.position);
		if (!pt.resting) {
			const v = new T.Vector3(pt.vx, pt.vy, 0);
			velocity.setLength(v.length() * 0.06);
			velocity.setDirection(v.normalize());
		}
		if (pt.impacts && !mark.visible) {
			landing = pt.firstContact;
			imprint();
			place(pt.x, pt.y);
		}

		if (pt.firstContact !== null) {
			mark.visible = true;
			mark.position.x = pt.firstContact;
			get("reading").textContent = pt.firstContact.toFixed(2) + " m";
			get("stats").textContent =
				"At " +
				pt.x.toFixed(2) +
				" m, impacts " +
				pt.impacts +
				", dent " +
				(pt.depth * 1000).toFixed(0) +
				" mm";
			action.textContent = pt.vy === 0 ? "Rolling" : "Bouncing";
			get("phase").textContent = "First contact";
			if (pt.resting) finish(pt.firstContact);
		}
	}
	film.render();
});
await shown();
