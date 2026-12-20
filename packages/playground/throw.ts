import * as T from "three";
import { initialize } from "../../dist/sdk/runtime.js";

const sdk = await initialize();
const get = (id: string) => document.getElementById(id)!;
const angle = get("angle") as HTMLInputElement;
const action = get("action") as HTMLButtonElement;
const renderer = new T.WebGLRenderer({
	canvas: document.querySelector("canvas")!,
	antialias: true,
});
const scene = new T.Scene(),
	camera = new T.PerspectiveCamera(53, 1, 0.05, 350);
scene.background = new T.Color(0x9edbf4);
scene.fog = new T.FogExp2(0xc2e5ee, 0.009);
scene.add(new T.HemisphereLight(0xfff9e6, 0x728994, 1.9));
const sun = new T.DirectionalLight(0xffefd0, 2.1);
sun.position.set(-30, 55, -50);
scene.add(sun);
const materials = new Map<number, T.MeshStandardMaterial>();
function mesh(
	shape: T.BufferGeometry,
	color: number,
	x: number,
	y: number,
	z: number,
) {
	let mat = materials.get(color);
	if (!mat) {
		mat = new T.MeshStandardMaterial({ color, flatShading: true });
		materials.set(color, mat);
	}
	const m = new T.Mesh(shape, mat);
	m.position.set(x, y, z);
	scene.add(m);
	return m;
}
const cube = new T.BoxGeometry();
function box(
	c: number,
	x: number,
	y: number,
	z: number,
	w: number,
	h: number,
	d: number,
) {
	const m = mesh(cube, c, x, y, z);
	m.scale.set(w, h, d);
	return m;
}
const cone = new T.ConeGeometry(1, 1, 7);
let seed = 7;
function random() {
	seed = (seed * 16807) % 2147483647;
	return seed / 2147483647;
}
for (let i = 0; i < 40; i++) {
	const a = i * 0.157;
	const h = 12 + random() * 24,
		r = 92 + random() * 45;
	const x = r * Math.cos(a),
		z = r * Math.sin(a);
	mesh(cone, i % 2 ? 0x486982 : 0x638398, x, h / 2 - 5, z).scale.set(33, h, 33);
	mesh(cone, 0xf1faff, x, h * 0.86 - 5, z).scale.set(9.35, h * 0.28, 9.35);
}
box(0x32765e, 30, -0.24, 0, 240, 0.4, 200);
for (let i = 0; i < 125; i++) {
	const x = -30 + random() * 138,
		z = (i % 2 ? 1 : -1) * (24 + random() * 24);
	const h = 4 + random() * 8;
	mesh(cone, i % 3 ? 0x135347 : 0x246551, x, h * 0.5, z).scale.set(
		h * 0.26,
		h,
		h * 0.26,
	);
}
for (let i = -2; i <= 14; i++)
	box(i % 2 ? 0x55a457 : 0x62b260, i * 5 + 2.5, -0.055, 0, 5, 0.11, 32);
for (const side of [-1, 1]) {
	box(0xc55240, 31, 0, side * 18, 88, 0.08, 4);
	for (let j = 0; j < 4; j++)
		box(0xffdac2, 31, 0.05, side * (16 + j), 88, 0.015, 0.045);
	const boundary = box(0xfffcdb, 33, 0.025, side * 7.6, 68, 0.025, 0.095);
	boundary.rotation.y = -side * 0.206;
	for (let i = 0; i < 8; i++) {
		const x = i * 9,
			z = side * (2 + i * 1.9);
		box(0xf6f6e8, x, 1, z, 0.045, 2, 0.045);
		box(i % 2 ? 0xff6b28 : 0x12446c, x + 0.43, 1.72, z, 0.88, 0.54, 0.04);
	}
	for (let j = 0; j < 6; j++)
		box(
			j % 2 ? 0x305a74 : 0x1a4058,
			24,
			j * 0.58,
			side * (21 + j),
			62,
			0.7,
			1.2,
		);
	box(0x16334b, 24, 7, side * 23, 64, 0.32, 7);
	for (let i = 0; i < 7; i++)
		box(0x36485d, i * 10 - 6, 3.5, side * 25, 0.19, 7, 0.19);
}
for (let x = 5; x <= 130; x += 5) {
	box(0xd9f7cc, x, 0.015, 0, 0.06, 0.018, 2 + x * 0.417);
	const tag = document.createElement("canvas");
	tag.width = 160;
	tag.height = 80;
	const ctx = tag.getContext("2d")!;
	ctx.fillStyle = "#103149";
	ctx.fillRect(0, 0, 160, 80);
	ctx.fillStyle = "white";
	ctx.font = "bold 54px system-ui";
	ctx.textAlign = "center";
	ctx.fillText(x + "m", 80, 60);
	const map = new T.CanvasTexture(tag);
	map.colorSpace = T.SRGBColorSpace;
	const label = new T.Sprite(new T.SpriteMaterial({ map }));
	label.scale.set(1.5, 0.75, 1);
	label.position.set(x, 0.43, 1.9 + x * 0.21);
	scene.add(label);
}
mesh(new T.CylinderGeometry(2, 2, 0.1, 64), 0xe5d6be, -1.7, 0.03, 0);
box(0xff7a1e, 0, 0.11, 0, 0.18, 0.18, 3.8);
const stone = mesh(new T.IcosahedronGeometry(0.25, 2), 0x434455, 0, 1.6, 0);

const ring = mesh(new T.TorusGeometry(0.24, 0.025, 8, 32), 0xffa21e, 0, 0, 0);
stone.add(ring);
ring.rotation.x = 1.15;
const shadow = mesh(new T.CircleGeometry(0.26, 32), 0x264931, 0, 0.095, 0);
shadow.rotation.x = -Math.PI / 2;
const mark = mesh(new T.TorusGeometry(0.68, 0.09, 6, 50), 0xff802c, 0, 0.1, 0);
mark.rotation.x = Math.PI / 2;
const arc = new T.Line(
	new T.BufferGeometry(),
	new T.LineDashedMaterial({ color: 0xffffff, dashSize: 0.23, gapSize: 0.16 }),
);
scene.add(arc);
const results: (number | null)[] = [];
let state: "ready" | "charge" | "air" | "landed" = "ready";
let started = 0,
	power = 0,
	shot: ReturnType<typeof sdk.launchSphere> | undefined;
const cameraPoint = new T.Vector3(),
	target = new T.Vector3();
function place(x: number, y: number) {
	stone.position.set(x, y, 0);
	shadow.position.x = x;
	cameraPoint.set(x - 3, Math.max(2.6, y + 1.2), innerWidth < 650 ? 9 : 6);
	target.set(x + 0.6, Math.max(0.65, y - 0.5), 0);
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
				new T.Vector3(0.44 * i * Math.cos(a), 1.85 + 0.44 * i * Math.sin(a), 0),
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
	shot = undefined;
	action.disabled = false;
	action.textContent = "Giữ để lấy lực";
	get("round").textContent = "Lượt " + (results.length + 1) + " / 3";
	get("phase").textContent = "Đá 2 kg · 120 Hz";
	get("reading").textContent = "Ném xa nhất";
	get("stats").textContent = "";
	mark.visible = false;
	arc.visible = true;
	meter(0);
	stone.rotation.z = 0;
	place(0, 1.85);
	preview();
}
function reset() {
	results.length = 0;
	get("score").textContent = "— m";
	get("log").textContent = "—　—　—";
	ready();
}
get("restart").onclick = reset;
function finish(distance: number | null) {
	state = "landed";
	results.push(distance);
	const best = Math.max(...results.map((v) => v ?? 0));
	get("score").textContent = best ? best.toFixed(2) + " m" : "— m";
	get("log").textContent = results
		.map((v) => (v === null ? "×" : v.toFixed(2)))
		.join("　");
	get("phase").textContent =
		results.length === 3 ? "Kết thúc · 3 lượt" : "Lượt " + results.length;
	get("reading").textContent =
		distance === null ? "Phạm lỗi" : distance.toFixed(2) + " m";
	if (distance === null) get("stats").textContent = "Thả sớm hơn ở vùng xanh";
	action.disabled = false;
	action.textContent = results.length === 3 ? "Thi lại" : "Lượt tiếp theo";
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
	action.textContent = "Thả để ném";
}
function release() {
	if (state !== "charge") return;
	meter(Math.min(1, (performance.now() - started) / 1700));
	if (power >= 0.94) {
		finish(null);
		return;
	}
	shot = sdk.launchSphere({
		angleDegrees: Number(angle.value),
		massKg: 2,
		radiusM: 0.25,
		heightM: 1.6,
		gravity: 9.81,
		restitution: 0.38,
		friction: 0.46,
		rolling: 0.4,
		impulseNs: 12 + 36 * power,
	});
	started = performance.now();
	state = "air";
	action.disabled = true;
	action.textContent = "Đang bay…";
	arc.visible = false;
	get("phase").textContent =
		shot.advance(0).speed.toFixed(2) + " m/s · " + angle.value + "°";
	get("reading").textContent = "Đang bay";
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
	if (e.code === "Space" && document.activeElement !== get("restart")) {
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
window.onresize = () => {
	renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
	renderer.setSize(innerWidth, innerHeight);
	camera.aspect = innerWidth / innerHeight;
	camera.updateProjectionMatrix();
	place(stone.position.x, stone.position.y);
};
window.dispatchEvent(new Event("resize"));
ready();
renderer.setAnimationLoop(() => {
	if (document.hidden) return;
	const now = performance.now();
	const elapsed = Math.max(0, (now - started) / 1000);
	if (state === "charge") {
		meter(Math.min(1, elapsed / 1.7));
		if (power >= 0.94) finish(null);
	}
	if (state === "air" && shot) {
		const pt = shot.advance(Math.min(1, elapsed));
		started = now;
		place(pt.x, pt.y);
		stone.rotation.z = pt.rotationZ;
		if (pt.firstContact !== null) {
			mark.visible = true;
			mark.position.x = pt.firstContact;
			get("reading").textContent = pt.firstContact.toFixed(2) + " m";
			get("stats").textContent =
				"Vị trí " + pt.x.toFixed(2) + " m · " + pt.impacts + " va chạm";
			action.textContent = pt.vy === 0 ? "Đang lăn…" : "Đang nảy…";
			get("phase").textContent = "Chạm đất lần đầu";
			if (pt.resting) finish(pt.firstContact);
		}
	}
	renderer.render(scene, camera);
});
