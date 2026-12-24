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
import { denimSheet, drape, hem, silkSheet } from "./drape.ts";
import { develop } from "./film.ts";
import { instances, lawn, turf } from "./flora.ts";
import {
	type Body,
	dressed,
	gown,
	rows,
	spacing,
	standM,
	turned,
	yawAt,
} from "./gown.ts";
import { step as phase, shown } from "./loading.ts";
import { model } from "./models.ts";
import { alps, denim, grass, leather, timber } from "./scans.ts";
import {
	disc,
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
renderer.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene();
const camera = new T.PerspectiveCamera(40, 1, 0.03, 3000);
camera.layers.enable(1);
const film = develop(renderer, scene, camera);
const [scans, day, tufts, blades, figure] = await Promise.all([
	loadScans({ denim, grass, leather, timber }),
	// Turned so the sun rakes across the weave.
	photograph(renderer, { ...alps, turn: 0.9 }),
	model("asset:grass.glb"),
	image("asset:blades-alpha.webp", false, "from-image"),
	model("asset:mannequin.glb"),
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
disc(light);
light.shadow.normalBias = 0.006;
scene.add(day.sky, light);
const lean = new T.Vector2();
const [rack, stand] = [new T.Group(), new T.Group()];
scene.add(rack, stand);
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
		rack.add(piece);
		return piece;
	};
	for (const x of [-0.95, 0.95]) beam(x, 0.86, 0.1, 1.96);
	beam(0, 1.88, 0.11, 2.15).rotation.z = Math.PI / 2;
	scene.add(ground);
	const table = new T.Mesh(
		new T.CylinderGeometry(0.46, 0.46, standM - 0.012, 96),
		wood,
	);
	table.position.y = (standM - 0.012) / 2;
	const body = figure.children[0] as T.Mesh;
	body.geometry.computeVertexNormals();
	body.material = new T.MeshPhysicalMaterial({
		color: 0xa89c8b,
		roughness: 0.38,
		clearcoat: 0.25,
		clearcoatRoughness: 0.35,
	});
	figure.position.y = standM - 0.012;
	table.castShadow = table.receiveShadow = true;
	stand.add(table, figure);
	let seed = 11;
	const random = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const { skin, clumps } = turf(tufts, blades, {
		lean: { value: lean },
		time: { value: 0 },
	});
	const sets = clumps.slice(0, 4).map((g) => instances(scene, g, skin));
	const at = new T.Object3D();
	for (let i = 0; i < 5200; i++) {
		const far = 9 * random() ** 0.7,
			turn = random() * 6.28;
		at.position.set(far * Math.cos(turn), -0.006, far * Math.sin(turn) - 2);
		if (Math.hypot(at.position.x, at.position.z) < 0.6) continue;
		at.rotation.y = random() * 6.28;
		at.scale.setScalar(0.6 + 0.7 * random() ** 2);
		sets[Math.floor(random() * sets.length)].add(at, 0.7 + 0.45 * random());
	}
	// Grass that the mower and the feet leave standing around the stump.
	for (let i = 0; i < 260; i++) {
		const turn = random() * 6.28,
			from = 0.475 + 0.09 * random() ** 2;
		at.position.set(from * Math.cos(turn), -0.012, from * Math.sin(turn));
		at.rotation.y = random() * 6.28;
		at.scale.setScalar(0.35 + 0.45 * random());
		sets[i % sets.length].add(at, 0.55 + 0.3 * random());
	}
	for (const set of sets) set.build().castShadow = false;
	// Dense near the stand, thinner toward the field behind it.
	lawn(
		scene,
		random,
		12000,
		() => {
			const far = 11 * random() ** 0.75,
				turn = random() * 6.283;
			const x = far * Math.cos(turn),
				z = far * Math.sin(turn);
			return Math.hypot(x, z) < 0.5 ? undefined : [x, z];
		},
		() => -0.006,
		([x, z]) => 1 - (Math.hypot(x, z) / 11) ** 3,
	);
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
	silk: silkSheet(scans.denim),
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
const body = figure.children[0].userData as Body;
let world: Application;
new ResizeObserver(() => {
	const w = canvas.clientWidth,
		h = canvas.clientHeight;
	renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
	renderer.setSize(w, h, false);
	film.setSize(w, h);
	camera.aspect = w / h;
	aim();
	film.render(world?.readState().tick);
}).observe(canvas);
function aim() {
	const near = shape === "gown" ? 2.7 : 2.56;
	camera.position.set(1.18, 1.34, Math.max(near, 2.4 / camera.aspect));
	camera.lookAt(0, shape === "gown" ? 0.9 : 1, 0);
	camera.updateProjectionMatrix();
}
let spec: Pattern,
	bodice: Pose["pins"] = [],
	cut: Pose["pins"] = [],
	shape = "",
	playing = false,
	wet = false,
	record: Pose[] = [],
	replaying = false,
	prior = performance.now(),
	accumulator = 0;
function show(state: Frame, pose?: Pose) {
	const s = state.state.cloth as {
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
	stand.rotation.y = shape === "gown" ? yawAt(state.tick) : 0;
	garment!.update([
		...bodice.map((p) => turned(p, stand.rotation.y)),
		...s.positions,
	]);
	const [x, , z] = pose?.windMps ?? [0, 0, 0];
	lean.set(x, z);
	ball.visible = !!pose?.sphere;
	if (pose?.sphere) {
		ball.position.set(...pose.sphere.center);
		ball.scale.setScalar(pose.sphere.radiusM);
	}
	label("count", String(s.positions.length));
	label("tick", "TICK " + state.tick);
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
	shape = ui("pattern").value;
	const moving = shape === "cape";
	const worn = shape === "gown";
	bodice = cut = [];
	if (worn)
		({ bodice, cut, ...spec } = gown(body, fabric, +ui("gravity").value));
	else spec = moving ? cape(fabric) : panel(13, 15, fabric);
	rack.visible = !worn;
	stand.visible = ui("pins").disabled = worn;
	aim();
	if (!worn && ui("pins").value === "Left only") spec.pins = [0];
	if (!worn && ui("pins").value === "Top edge")
		spec.pins = spec.positions.flatMap((p, i) => (p[1] === 1.6 ? [i] : []));
	spec.gravityMps2 = +ui("gravity").value;
	label("acceleration", spec.gravityMps2 + " m/s²");
	label(
		"title",
		worn ? "Gown on a turntable" : moving ? "Moving cape" : "Hanging panel",
	);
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
	garment = worn
		? drape(
				looks[fabric],
				[body.bodice[0].points.length],
				body.bodice.length + rows,
				[],
				0,
				1,
				spacing,
				true,
				[...cut, ...spec.positions],
			)
		: drape(
				looks[fabric],
				moving ? [7, 7] : [13],
				15,
				spec.pins,
				1.825,
				1,
				0.09,
				false,
				spec.positions,
			);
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
	const windMps: Pose["windMps"] = [0, 0, +ui("wind").value];
	const pose: Pose = record[i] ?? {
		windMps,
		pins: spec.pins.map((j) => {
			const [x, y, z] = spec.positions[j];
			return [
				dx + x * Math.cos(yaw),
				y + (moving ? 0.03 * Math.sin(i / 7) : 0),
				z + x * Math.sin(yaw),
			];
		}),
		sphere: { center: [dx, 1.08, -0.17], radiusM: 0.24 },
		...(shape === "gown" ? dressed(body, spec, yawAt(i + 1), windMps) : {}),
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
ui("gravity").value = String(panel(2, 2, "cotton").gravityMps2);
ui("gravity").dispatchEvent(new Event("sync"));
await phase("Compiling shaders");
reset();
play(!matchMedia("(prefers-reduced-motion: reduce)").matches);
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
await shown();
