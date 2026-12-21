import * as T from "three";
import {
	type Application,
	createApplication,
	type Frame,
} from "../../dist/sdk/application.js";
import {
	cape,
	type Fabric,
	fabricPose,
	fabricSystem,
	type Pattern,
	type Pose,
	panel,
} from "../../dist/sdk/cloth.js";

const ui = (id: string) => document.getElementById(id) as HTMLInputElement;
const label = (id: string, value: string) => {
	ui(id).textContent = value;
};
const canvas = document.querySelector("canvas")!;
const renderer = new T.WebGLRenderer({ canvas, antialias: true });
const scene = new T.Scene();
scene.background = new T.Color(0x121c25);
scene.fog = new T.Fog(0x121c25, 3.2, 7);
const camera = new T.PerspectiveCamera(40, 1, 0.03, 18);
const light = new T.DirectionalLight(0xffebd3, 3);
light.position.set(-2, 3, 1);
const rim = new T.DirectionalLight(0x69dfff, 3);
rim.position.set(1, 0, -2);
scene.add(
	light,
	rim,
	new T.HemisphereLight(0xcae4ff, 0x354566, 1.5),
	new T.GridHelper(10, 50, 0x478a9a, 0x29404b),
);
const material = new T.MeshStandardMaterial({
	roughness: 0.79,
	side: T.DoubleSide,
});
const cloth = new T.Mesh(new T.BufferGeometry(), material);
const ball = new T.Mesh(
	new T.SphereGeometry(1, 48, 24),
	new T.MeshStandardMaterial({
		color: 0x343e53,
		metalness: 0.38,
		roughness: 0.38,
	}),
);
const anchor = new T.Mesh(
	new T.SphereGeometry(0.022),
	new T.MeshStandardMaterial({ color: 0xffb956 }),
);
const pins = Array.from({ length: 16 }, () => anchor.clone());
scene.add(cloth, ball, ...pins);
new ResizeObserver(() => {
	const w = canvas.clientWidth,
		h = canvas.clientHeight;
	renderer.setPixelRatio(Math.min(1.5, devicePixelRatio));
	renderer.setSize(w, h, false);
	camera.aspect = w / h;
	camera.position.set(1.18, 1.34, Math.max(2.56, 2.4 / camera.aspect));
	camera.lookAt(0, 1, 0);
	camera.updateProjectionMatrix();
	renderer.render(scene, camera);
}).observe(canvas);
let world: Application,
	spec: Pattern,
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
	for (const [j, pin] of pins.entries()) {
		pin.visible = j < spec.pins.length;
		if (pin.visible) pin.position.set(...s.positions[spec.pins[j]]);
	}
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
		(replaying ? "Replay · " : "") +
			"Seam " +
			(1000 * s.seamGapM).toFixed(2) +
			" mm · Pin error " +
			(1000 * s.pinErrorM).toFixed(2) +
			" mm · Surface clip " +
			(1000 * s.surfacePenetrationM).toFixed(2) +
			" mm",
	);
	renderer.render(scene, camera);
}
function play(run: boolean) {
	playing = run;
	prior = performance.now();
	label("play", run ? "Pause" : "Play");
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
	material.color.set(
		{ cotton: 0x10ab91, silk: 0xcb4886, denim: 0x3564ba, leather: 0xac5328 }[
			fabric
		],
	);
	show(world.readState());
}
function step(present = true) {
	const i = world.readState().tick;
	if (i >= 3600) {
		play(false);
		label("status", "Trace full · Replay or reset");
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
	material.wireframe = ui("wire").checked;
	renderer.render(scene, camera);
};
for (const id of ["pattern", "material", "gravity", "pins"])
	ui(id).onchange = () => reset();
ui("wind").oninput = () => label("speed", ui("wind").value + " m/s");
label("speed", ui("wind").value + " m/s");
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
