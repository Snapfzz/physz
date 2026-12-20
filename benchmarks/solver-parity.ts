import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const report: {
	schemaVersion?: number;
	protocol?: string;
	verdict: string;
	rows: { verdict: string; [key: string]: string | number }[];
	reason?: string;
	settings: Record<string, string | number>;
	preset?: Preset;
} = {
	protocol: "mechanics-v1",
	verdict: "incomplete",
	rows: [],
	settings: {},
};
type Vec = [number, number, number];
type Body = { kg: number; x: number };
type Preset = Omit<typeof import("./fixtures/mechanics.json"), "gravity"> & {
	gravity: Vec;
};
const zero: Vec = [0, 0, 0];
const vector = ([x, y, z]: Vec | Float64Array) => ({ x, y, z });

function cannon(
	C: typeof import("cannon-es"),
	preset: Preset,
	gravity: Vec,
	bodies: Body[],
) {
	const world = new C.World({ gravity: new C.Vec3(...gravity) });
	report.settings.cannonIterations = (
		world.solver as import("cannon-es").GSSolver
	).iterations;
	const items = bodies.map(({ kg, x }) => {
		const b = new C.Body({
			mass: kg,
			position: new C.Vec3(x, 0, 0),
			shape: new C.Sphere(preset.radiusM),
			linearDamping: 0,
			angularDamping: 0,
		});
		world.addBody(b);
		return {
			massKg: b.mass,
			apply(force: Float64Array, impulse: Float64Array) {
				b.applyForce(new C.Vec3(...force));
				b.applyImpulse(new C.Vec3(...impulse));
			},
			state: () => ({ y: b.position.y, vy: b.velocity.y, vx: b.velocity.x }),
		};
	});
	return {
		items,
		step() {
			world.step(1 / preset.hz);
			return world.contacts.length > 0;
		},
	};
}

function rapier(
	R: typeof import("@dimforge/rapier3d-compat").default,
	preset: Preset,
	gravity: Vec,
	bodies: Body[],
) {
	const world = new R.World(vector(gravity));
	world.timestep = 1 / preset.hz;
	report.settings.rapierIterations = world.numSolverIterations;
	report.settings.rapierDt = world.timestep;
	const items = bodies.map(({ kg, x }) => {
		const b = world.createRigidBody(
			R.RigidBodyDesc.dynamic()
				.setTranslation(x, 0, 0)
				.setLinearDamping(0)
				.setAngularDamping(0),
		);
		const collider = world.createCollider(
			R.ColliderDesc.ball(preset.radiusM).setMass(kg),
			b,
		);
		return {
			collider,
			massKg: b.mass(),
			apply(force: Float64Array, impulse: Float64Array) {
				// Rapier retains external forces. These fixture bodies have no other writers.
				b.resetForces(true);
				b.addForce(vector(force), true);
				b.applyImpulse(vector(impulse), true);
			},
			state: () => ({
				y: b.translation().y,
				vy: b.linvel().y,
				vx: b.linvel().x,
			}),
		};
	});
	return {
		items,
		step() {
			world.step();
			let hit = false;
			if (items.length === 2)
				world.contactPair(items[0].collider, items[1].collider, (m) => {
					if (m.numSolverContacts() > 0) hit = true;
				});
			return hit;
		},
		dispose: () => world.free(),
	};
}

function compare(
	scenario: string,
	tick: number,
	observable: string,
	unit: string,
	expected: number,
	values: (number | null)[],
	abs: number,
	relative = 1e-5,
) {
	for (const [target, reference, measured] of [
		["cannon", expected, values[0]],
		["rapier", expected, values[1]],
		["rapier-vs-cannon", values[0], values[1]],
	] as const) {
		if (
			reference === null ||
			measured === null ||
			!Number.isFinite(reference) ||
			!Number.isFinite(measured)
		)
			throw Error("Incomplete " + observable);
		const tolerance = abs + relative * Math.abs(reference);
		const error = Math.abs(measured - reference);
		report.rows.push({
			scenario,
			tick,
			observable,
			unit,
			target,
			expected: reference,
			measured,
			abs,
			relative,
			tolerance,
			error,
			verdict: error <= tolerance ? "pass" : "fail",
		});
	}
}

async function run() {
	if (!process.argv[2])
		throw Error("Pass the Orbit checkout with cannon-es installed");
	const host = resolve(process.argv[2], "package.json");
	const manifest = JSON.parse(readFileSync(host, "utf8"));
	if (!manifest.dependencies?.["cannon-es"])
		throw Error("Missing host cannon-es dependency");
	const require = createRequire(host);
	const C = require("cannon-es");
	const R = (await import("@dimforge/rapier3d-compat")).default;
	await R.init();
	const sdk = await (await import("../dist/sdk/runtime.js")).initialize();
	const p: Preset = JSON.parse(
		readFileSync(new URL("./fixtures/mechanics.json", import.meta.url), "utf8"),
	);
	if (
		p.version !== 1 ||
		p.freeTicks !== 60 ||
		p.collision.ticks !== 90 ||
		p.collision.bodies.length !== 2
	)
		throw Error("Incomplete mechanics-v1 fixture");
	report.preset = p;
	report.settings = {
		cannon: require("cannon-es/package.json").version,
		rapier: R.version(),
		damping: 0,
		dt: 1 / p.hz,
	};
	const pair = (gravity: Vec, bodies: Body[]) =>
		[cannon(C, p, gravity, bodies), rapier(R, p, gravity, bodies)] as const;
	for (const gravityOwner of ["framework", "solver"] as const) {
		for (const displacedM3 of [0, p.equilibriumM3]) {
			const name = gravityOwner + (displacedM3 ? "-equilibrium" : "-fall");
			const worlds = pair(gravityOwner === "solver" ? p.gravity : zero, [
				{ kg: p.massKg, x: 0 },
			]);
			try {
				for (let tick = 1; tick <= p.freeTicks; tick++) {
					const states = worlds.map((w) => {
						sdk.submitLoads(w.items[0], {
							gravity: p.gravity,
							gravityOwner,
							densityKgM3: p.densityKgM3,
							displacedM3,
							impulseNs: zero,
						});
						w.step();
						return w.items[0].state();
					});
					const a = displacedM3 ? 0 : p.gravity[1],
						t = tick / p.hz;
					compare(
						name,
						tick,
						"velocityY",
						"m/s",
						a * t,
						states.map((s) => s.vy),
						1e-5,
					);
					compare(
						name,
						tick,
						"positionY",
						"m",
						0.5 * a * t * t,
						states.map((s) => s.y),
						1e-5 + (0.5 * Math.abs(a) * t) / p.hz,
					);
				}
			} finally {
				worlds[1].dispose();
			}
		}
	}
	const [a, b] = p.collision.bodies;
	const worlds = pair(zero, [a, b]);
	const first: (number | null)[] = [null, null];
	try {
		for (const w of worlds)
			for (const [i, body] of w.items.entries()) {
				sdk.submitLoads(body, {
					gravity: zero,
					gravityOwner: "solver",
					densityKgM3: 0,
					displacedM3: 0,
					impulseNs: [p.collision.bodies[i].impulse, 0, 0],
				});
			}
		for (let tick = 1; tick <= p.collision.ticks; tick++) {
			const momentum = worlds.map((w, i) => {
				if (w.step()) first[i] ??= tick;
				return w.items.reduce(
					(sum, body) => sum + body.massKg * body.state().vx,
					0,
				);
			});
			compare(
				"impact",
				tick,
				"momentumX",
				"kg m/s",
				a.impulse + b.impulse,
				momentum,
				1e-5,
			);
		}
		const impact = Math.ceil(
			((b.x - a.x - 2 * p.radiusM) / (a.impulse / a.kg - b.impulse / b.kg)) *
				p.hz,
		);
		compare("impact", impact, "firstContact", "tick", impact, first, 1, 0);
	} finally {
		worlds[1].dispose();
	}
	if (report.rows.length !== 1713)
		throw Error("Incomplete mechanics-v1 traces");
	report.verdict =
		report.rows.length && report.rows.every((r) => r.verdict === "pass")
			? "pass"
			: "fail";
}
try {
	await run();
} catch (e) {
	report.reason = String(e);
	console.error(report.reason);
}
writeFileSync(
	"benchmarks/solver-parity-latest.json",
	JSON.stringify(report) + "\n",
);
console.log(
	report.verdict,
	report.rows.length,
	report.rows.find((r) => r.verdict === "fail") ?? "",
);
if (report.verdict !== "pass") process.exitCode = 1;
