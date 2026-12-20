import * as T from "three";
import { initialize } from "../../dist/sdk/runtime.js";
import { mechanics } from "../../dist/sdk/systems.js";
import { model, trail } from "./models.ts";

const bagURL = "bob:heavybag";
const gloveURL = "bob:glove";
const [sdk, bag, glove] = await Promise.all([
	initialize(),
	model(bagURL),
	model(gloveURL),
]);
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const scene = new T.Scene(),
	camera = new T.PerspectiveCamera(43, 1, 0.01, 45);
const renderer = new T.WebGLRenderer({
	canvas: document.querySelector("canvas")!,
	antialias: true,
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFShadowMap;
scene.background = new T.Color(0x101923);
scene.fog = new T.Fog(0x112333, 3, 12);
const key = new T.SpotLight(0xffe5bd, 65, 10, 0.84, 0.7);
key.position.set(-2, 1, 2);
key.target.position.y = -1.45;
key.castShadow = true;
const rim = new T.PointLight(0x75cfff, 20);
rim.position.set(1, 0, -1.5);
scene.add(new T.HemisphereLight(0xffffff, 0x485275, 1.4), key, key.target, rim);
function block(
	color: number,
	x: number,
	y: number,
	z: number,
	w: number,
	h: number,
	d: number,
) {
	const m = new T.Mesh(
		new T.BoxGeometry(w, h, d),
		new T.MeshStandardMaterial({ color, roughness: 0.76 }),
	);
	m.position.set(x, y, z);
	m.receiveShadow = true;
	scene.add(m);
	return m;
}
for (let i = -4; i <= 4; i++) {
	block(0x243443, i, -2.17, 0, 0.995, 0.08, 10);
	block(0x182533, i, -0.5, -4, 0.97, 5, 0.2);
	block(0x344456, i, 0.23, 0, 0.08, 0.12, 9);
	if (i % 2 === 0)
		block(0xffffff, i, 0.12, -2, 0.09, 0.04, 3).material.emissive.setHex(
			0xb9ebff,
		);
}
for (const x of [-2.3, 2.3]) {
	block(x < 0 ? 0x184b87 : 0x981f22, x, -1.3, -2, 0.16, 1.7, 0.16);
	block(0xe6c565, x, -2.12, 0, 0.045, 0.01, 4);
}
for (let i = 0; i < 4; i++)
	block(
		[0xb53026, 0xeee9da, 0xeee9da, 0x2364a3][i],
		0,
		-0.64 - i * 0.33,
		-2,
		4.6,
		0.035,
		0.035,
	);
block(0x364656, 0, 0.12, 0, 6, 0.12, 0.14);
const swing = new T.Group();
scene.add(swing);
swing.add(bag);
scene.add(bag.getObjectByName("mount")!);
const leather = bag.getObjectByName("bag") as T.Mesh;
const geo = leather.geometry;
const pos = geo.attributes.position,
	base = pos.clone();
const track = trail(scene);
const point = new T.Mesh(
	new T.SphereGeometry(0.022),
	new T.MeshBasicMaterial({ color: 0xffbe31 }),
);
const arrow = new T.ArrowHelper(
	new T.Vector3(1, 0, 0),
	new T.Vector3(),
	0.44,
	0xffca36,
);
bag.add(glove, point, arrow);
let previous = 0;
const physics = mechanics(sdk);
let body = physics.bag(35),
	peak = 0,
	last = performance.now(),
	since = 1,
	active = false;
function reset() {
	body.dispose();
	body = physics.bag(+input("mass").value);
	peak = 0;
	since = 1;
	active = false;
	track.reset();
	last = performance.now();
}
input("mass").onchange = reset;
input("restart").onclick = reset;
input("force").oninput = () => {
	input("value").value = input("force").value;
};
input("offset").oninput = () => {
	input("side").value = input("offset").value;
};
function punch() {
	if (since < 0.45) return;
	since = -0.16;
	peak = 0;
	active = true;
	last = performance.now();
}
input("action").disabled = false;
input("action").onclick = punch;
window.onkeydown = (e) => {
	if (e.code === "Space" && !(e.target instanceof HTMLButtonElement)) {
		e.preventDefault();
		if (!e.repeat) punch();
	}
};
window.onresize = () => {
	renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
	renderer.setSize(innerWidth, innerHeight);
	camera.aspect = innerWidth / innerHeight;
	camera.updateProjectionMatrix();
	camera.position.set(-1.55, -0.74, camera.aspect < 0.85 ? 3.7 : 3.05);
	camera.lookAt(0, camera.aspect < 0.85 ? -1.47 : -1.12, 0);
};
window.dispatchEvent(new Event("resize"));
document.onvisibilitychange = () => {
	last = performance.now();
};
renderer.setAnimationLoop(() => {
	if (document.hidden) return;
	const now = performance.now(),
		dt =
			Math.min(0.1, (now - last) / 1000) * (input("slow").checked ? 0.25 : 1);
	last = now;
	const windup = since < 0;
	since += dt;
	if (windup && since >= 0) {
		body.advance(dt - since);
		body.strike(
			+input("force").value,
			-input("height").value / 100,
			+input("offset").value / 100,
		);
	}
	const p = body.advance(windup && since >= 0 ? since : dt);
	if (since >= 0) peak = p.peak;
	swing.rotation.z = p.angle;
	bag.rotation.y = p.twist;
	const visible = input("trace").checked;
	track.line.visible = visible;
	if (active) track.add(p.x, p.y);
	const hit = since >= 0 && since < 0.45;
	const z = hit ? p.offset : +input("offset").value / 100;
	const y = hit ? -p.height : +input("height").value / 100;
	const x =
		-Math.sqrt(0.18 ** 2 - z * z) + (input("skin").checked ? p.dent : 0);
	glove.position.set(
		x - 0.112 - 0.39 * Math.min(1, since < 0 ? -since / 0.16 : since / 0.28),
		y,
		z,
	);
	point.position.set(x - 0.005, y, z);
	point.visible = visible;
	arrow.position.set(x - 0.46, y + 0.14, z);
	arrow.visible = visible && hit;
	arrow.setLength(+input("force").value * 0.009);
	const compression = input("skin").checked ? p.dent : 0;
	if (
		Math.abs(compression - previous) > 0.00001 ||
		(!compression && previous)
	) {
		previous = compression;
		for (let i = 0; i < pos.count; i++) {
			const bx = base.getX(i);
			pos.setX(
				i,
				bx +
					(compression ? body.displacement(bx, base.getY(i), base.getZ(i)) : 0),
			);
		}
		pos.needsUpdate = true;
		geo.computeVertexNormals();
	}
	input("score").textContent = ((p.angle * 180) / Math.PI).toFixed(1) + "°";
	input("peak").textContent = (peak * 1000).toFixed(1) + " mm";
	input("read").textContent =
		"Xoay " +
		((p.twist * 180) / Math.PI).toFixed(1) +
		"° · " +
		(p.dent * 1000).toFixed(1) +
		" mm";
	renderer.render(scene, camera);
});
