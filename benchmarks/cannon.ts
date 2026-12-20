// Optional consumer check against an existing host installation of cannon-es.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { initialize } from "../dist/sdk/runtime.js";

const C: typeof import("cannon-es") = createRequire(
	resolve(process.argv[2], "package.json"),
)("cannon-es");
const sdk = await initialize();
const dt = 1 / 60;
function adapter(body: import("cannon-es").Body) {
	return {
		massKg: body.mass,
		apply(force: Float64Array, impulse: Float64Array) {
			body.applyForce(new C.Vec3(...force));
			body.applyImpulse(new C.Vec3(...impulse));
		},
	};
}
function sphere(mass: number, x: number) {
	return new C.Body({
		mass,
		position: new C.Vec3(x, 0, 0),
		shape: new C.Sphere(0.5),
		linearDamping: 0,
		angularDamping: 0,
	});
}
for (const gravityOwner of ["framework", "solver"] as const) {
	for (const displacedM3 of [0, 0.002]) {
		const gravity: [number, number, number] = [0, -9.81, 0];
		const world = new C.World({
			gravity:
				gravityOwner === "solver" ? new C.Vec3(...gravity) : new C.Vec3(),
		});
		const body = sphere(2, 0);
		world.addBody(body);
		const loads: Parameters<typeof sdk.submitLoads>[1] = {
			gravity,
			gravityOwner,
			densityKgM3: 1000,
			displacedM3,
			impulseNs: [0, 0, 0],
		};
		for (let i = 1; i <= 60; i++) {
			sdk.submitLoads(adapter(body), loads);
			world.step(dt);
			const t = i * dt;
			const a = displacedM3 ? 0 : -9.81;
			assert.ok(Math.abs(body.velocity.y - a * t) < 1e-10);
			assert.ok(
				Math.abs(body.position.y - 0.5 * a * t * t) <=
					0.5 * Math.abs(a) * t * dt + 1e-10,
			);
		}
	}
}
const world = new C.World();
const a = sphere(2, -1),
	b = sphere(1, 1);
world.addBody(a);
world.addBody(b);
const kick = (body: import("cannon-es").Body, x: number) =>
	sdk.submitLoads(adapter(body), {
		gravity: [0, 0, 0],
		gravityOwner: "solver",
		densityKgM3: 0,
		displacedM3: 0,
		impulseNs: [x, 0, 0],
	});
kick(a, 4);
kick(b, -1);
let hit = false;
for (let i = 0; i < 90; i++) {
	world.step(dt);
	hit ||= world.contacts.length > 0;
	assert.ok(Math.abs(2 * a.velocity.x + b.velocity.x - 3) < 1e-9);
}
assert.ok(hit && b.velocity.x > 0);
console.log(
	"Cannon: four gravity/buoyancy traces and isolated collision passed",
);
