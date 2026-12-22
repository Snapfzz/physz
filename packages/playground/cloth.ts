import {
	type Application,
	createApplication,
	type Frame,
} from "@snapfzz/physz/application.js";
import {
	cape,
	type Fabric,
	fabricPose,
	fabricSystem,
	type Pattern,
	type Pose,
	panel,
} from "@snapfzz/physz/cloth.js";
import * as T from "three";
import { denimSheet, drape, hem } from "./drape.ts";
import { develop } from "./film.ts";
import { instances, turf } from "./flora.ts";
import { model } from "./models.ts";
import { alps, denim, grass, leather, timber } from "./scans.ts";
import {
	dryGround,
	groundMaterial,
	hide,
	image,
	loadScans,
	photograph,
	scanned,
	sheet,
} from "./surfaces.ts";

const ui = (id: string) => document.getElementById(id) as HTMLInputElement;
const label = (id: string, value: string) => {
	ui(id).textContent = value;
};
const canvas = document.querySelector("canvas")!;
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(40, 1, 0.03, 3000);
const film = develop(renderer, scene, camera);
const [scans, day, tufts, blades] = await Promise.all([
	loadScans({ denim, grass, leather, timber }),
	// Turned so the sun rakes across the weave.
	photograph(renderer, { ...alps, turn: 0.9 }),
	model("asset:grass.glb"),
	image("asset:blades-alpha.webp"),
]);
scene.environment = day.environment;
scene.environmentRotation.y = day.turn;
const strength = Math.max(...day.irradiance.toArray());
const light = new T.DirectionalLight(
	new T.Color(...day.irradiance.clone().divideScalar(strength).toArray()),
	strength,
);
light.position.copy(day.sun).multiplyScalar(8);
light.castShadow = true;
light.shadow.mapSize.set(2048, 2048);
Object.assign(light.shadow.camera, {
	left: -2.6,
	right: 2.6,
	top: 2.6,
	bottom: -2.6,
	near: 1,
	far: 16,
});
light.shadow.normalBias = 0.006;
scene.add(day.sky, light);
{
	const field = new T.PlaneGeometry(120, 120).rotateX(-Math.PI / 2);
	const splat = new Float32Array(16);
	for (const i of [0, 4, 8, 12]) splat[i] = 1;
	field.setAttribute("splat", new T.BufferAttribute(splat, 4));
	const ground = new T.Mesh(
		field,
		groundMaterial(
			{ ...scans, dirt: scans.grass, pebbles: scans.grass, sand: scans.grass },
			dryGround(),
		),
	);
	ground.receiveShadow = true;
	const wood = scanned(scans.timber, 0.9, { color: 0xe9e2d6 });
	const beam = (x: number, y: number, w: number, h: number) => {
		const piece = new T.Mesh(new T.BoxGeometry(w, h, w), wood);
		piece.position.set(x, y, 0);
		piece.castShadow = piece.receiveShadow = true;
		scene.add(piece);
		return piece;
	};
	for (const x of [-0.95, 0.95]) beam(x, 0.86, 0.1, 1.96);
	beam(0, 1.88, 0.11, 2.15).rotation.z = Math.PI / 2;
	scene.add(ground);
	let seed = 11;
	const random = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const { skin, clumps } = turf(tufts, blades, {
		lean: { value: 0.5 },
		time: { value: 0 },
	});
	const sets = clumps.slice(0, 4).map((g) => instances(scene, g, skin));
	const at = new T.Object3D();
	for (let i = 0; i < 5200; i++) {
		const far = 9 * random() ** 0.7,
			turn = random() * 6.28;
		at.position.set(far * Math.cos(turn), -0.006, far * Math.sin(turn) - 2);
		at.rotation.y = random() * 6.28;
		at.scale.setScalar(0.6 + 0.7 * random() ** 2);
		sets[Math.floor(random() * sets.length)].add(at, 0.7 + 0.45 * random());
	}
	for (const set of sets) set.build().castShadow = false;
}
const plain = (
	name: string,
	color: number,
	thread: string,
	thin: number,
	options: T.MeshPhysicalMaterialParameters,
) =>
	sheet(
		scans.denim,
		name,
		{ map: null, color, side: T.DoubleSide, ...options },
		hem(thread),
		thin,
	);
const looks: Record<Fabric, T.Material> = {
	denim: denimSheet(scans.denim),
	cotton: plain("cotton", 0xb5a68a, "vec3(.42,.34,.24)", 0.4, {
		sheen: 0.3,
		sheenRoughness: 0.8,
		sheenColor: new T.Color(0xfff4e0),
		normalScale: new T.Vector2(0.3, 0.3),
	}),
	silk: plain("silk", 0x7a1838, "vec3(.36,.1,.18)", 0.18, {
		roughness: 0.62,
		sheen: 0.5,
		sheenRoughness: 0.35,
		sheenColor: new T.Color(0xd98aa6),
		specularIntensity: 0.55,
		specularColor: new T.Color(0xf07a9c),
		normalScale: new T.Vector2(0.12, 0.12),
	}),
	leather: sheet(
		scans.leather,
		"hide",
		{ side: T.DoubleSide, color: 0xffffff },
		hem("vec3(.62,.45,.26)"),
	),
};
// Show mesh draws the solved triangles instead of the smooth sheet.
const material = new T.MeshBasicMaterial({ color: 0x79ffd9, wireframe: true });
let garment: ReturnType<typeof drape> | undefined;
const cloth = new T.Mesh(new T.BufferGeometry(), material);
cloth.visible = false;
const ball = new T.Mesh(
	new T.SphereGeometry(1, 64, 32),
	hide(scans.leather, 0xb98a60),
);
ball.castShadow = ball.receiveShadow = true;
scene.add(cloth, ball);
let world: Application;
new ResizeObserver(() => {
	const w = canvas.clientWidth,
		h = canvas.clientHeight;
	renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
	renderer.setSize(w, h, false);
	film.setSize(w, h);
	camera.aspect = w / h;
	camera.position.set(1.18, 1.34, Math.max(2.56, 2.4 / camera.aspect));
	camera.lookAt(0, 1, 0);
	camera.updateProjectionMatrix();
	film.render(world?.readState().tick);
}).observe(canvas);
let spec: Pattern,
	playing = false,
	wet = false,
	record: Pose[] = [],
	replaying = false,
	prior = performance.now(),
	accumulator = 0;
function show(frame: Frame, pose?: Pose) {
	const s = frame.state.cloth as {
		positions: Pose["pins"];
		maxStrain: number;
		wetKg: number;
		seamGapM: number;
		pinErrorM: number;
		surfacePenetrationM: number;
	};
	const attribute = cloth.geometry.attributes.position;
	s.positions.forEach((p, i) => {
		attribute.setXYZ(i, ...p);
	});
	attribute.needsUpdate = true;
	cloth.geometry.computeVertexNormals();
	cloth.geometry.computeBoundingSphere();
	garment!.update(s.positions);
	ball.visible = !!pose?.sphere;
	if (pose?.sphere) {
		ball.position.set(...pose.sphere.center);
		ball.scale.setScalar(pose.sphere.radiusM);
	}
	label("count", String(s.positions.length));
	label("tick", "TICK " + frame.tick);
	label("strain", (100 * s.maxStrain).toFixed(1) + "%");
	label("mass", (1000 * s.wetKg).toFixed(1) + " g");
	label(
		"status",
		"Seam " +
			(1000 * s.seamGapM).toFixed(2) +
			" mm · Pin error " +
			(1000 * s.pinErrorM).toFixed(2) +
			" mm · Surface clip " +
			(1000 * s.surfacePenetrationM).toFixed(2) +
			" mm",
	);
	film.render(world?.readState().tick);
}
function play(run: boolean) {
	playing = run;
	prior = performance.now();
	label("play", run ? "Pause" : "Play");
	label("live", run ? (replaying ? "REPLAY" : "LIVE") : "PAUSED");
}
function reset(replay = false) {
	play(false);
	replaying = replay;
	wet = false;
	accumulator = 0;
	if (!replay) record = [];
	const fabric = ui("material").value as Fabric;
	const moving = ui("pattern").value === "cape";
	spec = moving ? cape(fabric) : panel(13, 15, fabric);
	if (ui("pins").value === "Left only") spec.pins = [0];
	if (ui("pins").value === "Top edge")
		spec.pins = spec.positions.flatMap((p, i) => (p[1] === 1.6 ? [i] : []));
	spec.gravityMps2 = +ui("gravity").value;
	label("acceleration", spec.gravityMps2 + " m/s²");
	label("title", moving ? "Moving cape" : "Hanging panel");
	world?.dispose();
	world = createApplication(60, [fabricSystem(spec)]);
	cloth.geometry.dispose();
	cloth.geometry = new T.BufferGeometry();
	cloth.geometry.setAttribute(
		"position",
		new T.Float32BufferAttribute(spec.positions.flat(), 3),
	);
	cloth.geometry.setIndex(spec.triangles.flat());
	if (garment) {
		scene.remove(garment.mesh);
		garment.mesh.traverse((o) => {
			if (o instanceof T.Mesh) o.geometry.dispose();
		});
	}
	garment = drape(looks[fabric], moving ? [7, 7] : [13], 15, spec.pins, 1.825);
	garment.mesh.visible = !ui("wire").checked;
	scene.add(garment.mesh);
	show(world.readState());
}
function step(present = true) {
	const i = world.readState().tick;
	if (i >= 3600) {
		play(false);
		label("live", "RUN COMPLETE");
		return;
	}
	const moving = ui("pattern").value === "cape";
	const yaw = moving ? 0.55 * Math.sin(i / 55) : 0;
	const dx = moving ? 0.2 * Math.sin(i / 80) : 0;
	const pose: Pose = record[i] ?? {
		windMps: [0, 0, +ui("wind").value],
		pins: spec.pins.map((j) => {
			const [x, y, z] = spec.positions[j];
			return [
				dx + x * Math.cos(yaw),
				y + (moving ? 0.03 * Math.sin(i / 7) : 0),
				z + x * Math.sin(yaw),
			];
		}),
		sphere: { center: [dx, 1.08, -0.17], radiusM: 0.24 },
		...(wet ? { exposure: { rainKg: 0.02, heatJ: 0 } } : {}),
	};
	wet = false;
	if (!replaying) record.push(pose);
	world.enqueue({ target: "cloth", tick: i + 1, value: fabricPose(pose) });
	const frame = world.step();
	if (replaying && i + 1 === record.length) {
		replaying = false;
		play(false);
	}
	// A catch-up tick still records and integrates its complete pose.
	if (present || !playing || frame.tick === 3600) show(frame, pose);
}
ui("step").onclick = () => {
	play(false);
	step();
};
ui("reset").onclick = () => reset();
ui("play").onclick = () => play(!playing);
ui("replay").onclick = () => {
	if (record.length) {
		reset(true);
		play(true);
	}
};
ui("wet").onclick = () => {
	if (!replaying) {
		wet = true;
		if (!playing) step();
	}
};
ui("wire").onchange = () => {
	cloth.visible = ui("wire").checked;
	garment!.mesh.visible = !cloth.visible;
	film.render(world?.readState().tick);
};
for (const id of ["pattern", "material", "gravity", "pins"])
	ui(id).onchange = () => reset();
ui("wind").oninput = () => label("speed", ui("wind").value + " m/s");
label("speed", ui("wind").value + " m/s");
reset();
play(!matchMedia("(prefers-reduced-motion: reduce)").matches);
delete document.body.dataset.loading;
document.onvisibilitychange = () => {
	prior = performance.now();
};
renderer.setAnimationLoop((now: number) => {
	if (!playing || document.hidden || now <= prior) return;
	accumulator += Math.min(0.1, (now - prior) / 1000);
	prior = now;
	while (playing && accumulator >= 1 / 60) {
		accumulator -= 1 / 60;
		step(accumulator < 1 / 60);
	}
});
