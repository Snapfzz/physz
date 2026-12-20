import { Body, Vec3, World } from "cannon-es";
import type { initialize } from "../../dist/sdk/runtime.js";

export const hz = 120;
const height = 1.6,
	gravity = 9.81;
export function flight(
	sdk: Awaited<ReturnType<typeof initialize>>,
	angle: number,
	power: number,
) {
	const world = new World();
	const body = new Body({
		mass: 2,
		linearDamping: 0,
		position: new Vec3(0, height, 0),
	});
	world.addBody(body);
	const speed = 6 + 18 * power;
	const theta = (angle * Math.PI) / 180;
	const vy = speed * Math.sin(theta),
		vx = speed * Math.cos(theta);
	const theory =
		(vx * (vy + Math.sqrt(vy * vy + 2 * gravity * height))) / gravity;
	const path = [{ x: 0, y: height }];
	const adapter = {
		massKg: body.mass,
		apply(f: Float64Array, j: Float64Array) {
			body.applyForce(new Vec3(...f));
			body.applyImpulse(new Vec3(...j));
		},
	};
	for (let i = 0; i < hz * 10; i++) {
		sdk.submitLoads(adapter, {
			gravity: [0, -gravity, 0],
			gravityOwner: "framework",
			densityKgM3: 0,
			displacedM3: 0,
			impulseNs: i === 0 ? [body.mass * vx, body.mass * vy, 0] : [0, 0, 0],
		});
		world.step(1 / hz);
		const { x, y } = body.position;
		const prev = path[i];
		if (y <= 0) {
			const fraction = prev.y / (prev.y - y);
			const distance = prev.x + (x - prev.x) * fraction;
			path.push({ x: distance, y: 0 });
			return { distance, theory, path, seconds: (i + fraction) / hz, speed };
		}
		path.push({ x, y });
	}
	throw Error("No ground crossing");
}
