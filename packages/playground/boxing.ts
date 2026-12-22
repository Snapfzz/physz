import { initialize } from "@snapfzz/physz";
import { mechanics } from "@snapfzz/physz/systems.js";
import * as T from "three";
import { develop } from "./film.ts";
import { shown, step } from "./loading.ts";
import { model, trail } from "./models.ts";
import { gym, leather, timber } from "./scans.ts";
import { hide, loadScans, photograph, scanned } from "./surfaces.ts";

const bagURL = "bob:heavybag";
const gloveURL = "bob:glove";
const [sdk, bag, glove] = await Promise.all([
	initialize(),
	model(bagURL),
	model(gloveURL),
]);
const input = (id: string) => document.getElementById(id) as HTMLInputElement;
const scene = new T.Scene(),
	camera = new T.PerspectiveCamera(43, 1, 0.05, 3000);
const canvas = document.querySelector("canvas")!;
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const film = develop(renderer, scene, camera, 1.15);
const [scans, day] = await Promise.all([
	loadScans({ leather, timber }),
	photograph(renderer, gym),
]);
scene.environment = day.environment;
scene.environmentRotation.y = day.turn;
scene.add(day.sky);
// The tubes in the photograph light the bag from above.
const strength = Math.max(...day.irradiance.toArray());
const key = new T.DirectionalLight(
	new T.Color(...day.irradiance.clone().divideScalar(strength).toArray()),
	strength,
);
key.position
	.copy(day.sun)
	.multiplyScalar(5)
	.add(new T.Vector3(0, -1, 0));
key.target.position.y = -1;
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, {
	left: -2,
	right: 2,
	top: 2,
	bottom: -2,
	near: 0.5,
	far: 9,
});
key.shadow.radius = 14;
key.shadow.normalBias = 0.01;
scene.add(key, key.target);
// The photographed mat only receives the shadow of the bag. It ends at the
// ropes, 3.7 m from the camera.
const mat = new T.Mesh(
	new T.CircleGeometry(3.7, 64).rotateX(-Math.PI / 2),
	new T.ShadowMaterial({ opacity: 0.55 }),
);
mat.receiveShadow = true;
const beam = new T.Mesh(
	new T.BoxGeometry(0.16, 7, 0.14),
	scanned(scans.timber, 0.9, { color: 0xe9e2d6 }),
);
beam.rotation.z = Math.PI / 2;
beam.position.y = 0.145;
beam.castShadow = beam.receiveShadow = true;
scene.add(mat, beam);
const swing = new T.Group();
scene.add(swing);
swing.add(bag);
scene.add(bag.getObjectByName("mount")!);
const shell = bag.getObjectByName("bag") as T.Mesh;
// Panels meet in a stitched seam. Years of gloves have scuffed the middle.
shell.material = hide(
	scans.leather,
	new T.Color(2.3, 1.7, 1.6),
	`float along=atan(local.z,local.x)*.18-.3;
float worn=mottles(vec2(along,local.y)*7.);
diffuseColor.rgb*=mix(.62,1.12,worn);roughnessFactor*=mix(1.15,.8,worn);
diffuseColor.rgb*=1.-.75*smoothstep(.003,.0006,abs(along));
float stitch=step(abs(abs(along)-.009),.0011)*step(fract(local.y*95.),.62);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.55,.48,.38),stitch);`,
);
for (const part of glove.children as T.Mesh<
	T.BufferGeometry,
	T.MeshStandardMaterial
>[])
	if (part.material.name === "leather")
		part.material = hide(scans.leather, 0x3d7dff);
const geo = shell.geometry;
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
	const other = "a,select,summary,button,[type=checkbox]";
	if (
		e.code === "Space" &&
		!(e.target instanceof Element && e.target.closest(other))
	) {
		e.preventDefault();
		if (!e.repeat) punch();
	}
};
function size() {
	const w = canvas.clientWidth,
		h = canvas.clientHeight;
	renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6));
	renderer.setSize(w, h, false);
	film.setSize(w, h);
	camera.aspect = w / h;
	camera.updateProjectionMatrix();
	camera.position.set(-1.55, -0.74, camera.aspect < 0.85 ? 3.7 : 3.05);
	mat.position.set(camera.position.x, -3.04, camera.position.z);
	camera.lookAt(0, camera.aspect < 0.85 ? -1.47 : -1.12, 0);
}
size();
new ResizeObserver(size).observe(canvas);
await step("Compiling shaders");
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
		"Twist " +
		((p.twist * 180) / Math.PI).toFixed(1) +
		"°, dent now " +
		(p.dent * 1000).toFixed(1) +
		" mm";
	film.render();
});
await shown();
