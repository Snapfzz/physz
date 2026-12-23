// The place of a call in First Due: a timber cabin in the lake valley of the
// World page, with its sun, ground, trees and air. PhysZ says what burns, how the
// flames and smoke stand, and where the water goes. This file only draws it.
import { flame, splash } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { blazes, heightsM, type Seat } from "./blaze.ts";
import type { Incident, Person } from "./brigade.ts";
import { buildCabin, cabin, cabinSolids, lowZ, wideM } from "./cabin.ts";
import type { Vec } from "./calls.ts";
import { develop } from "./film.ts";
import { model } from "./models.ts";
import type { Film, Pose } from "./overture.ts";
import { runoff } from "./rinse.ts";
import { table } from "./splash.ts";
import { random, stream } from "./stream.ts";
import { basin, height, shoreM, site } from "./terrain.ts";
import { valley } from "./valley.ts";
import { pattern, ripple, slopes } from "./world.ts";

type Troupe = { cast: T.Object3D; clips: T.AnimationClip[] };
export type Props = {
	/** GNM bodies, dressed and rigged, with their clips. */
	people: Troupe;
	crew: Troupe;
	monitors: T.Object3D[];
};
const { clamp, damp } = T.MathUtils;
/** Where the player may stand. */
const room = { x: [-6, 6], z: [4.7, 11.5] } as const;
const eyeM = 1.68;
/** Ground, steps or porch under a point. */
const floor = (x: number, z: number) =>
	Math.abs(x) < 3.6 && z < 3.5
		? T.MathUtils.lerp(0.35, 0.05, clamp((z - 2.75) / 0.75, 0, 1))
		: height(x, z);

export async function yard(canvas: HTMLCanvasElement, props: Props) {
	site.cabin = true;
	const renderer = new T.WebGLRenderer({
		canvas,
		antialias: false,
		powerPreference: "high-performance",
	});
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = T.PCFShadowMap;
	const scene = new T.Scene();
	const camera = new T.PerspectiveCamera(44, 1.5, 0.05, 2200);
	camera.layers.enable(1);
	const assets = await model("bob:alpine");
	const land = await valley(
		renderer,
		scene,
		(name) => (assets.getObjectByName(name) as T.Mesh).geometry.clone(),
		null,
		splash({ ...table, gravityMps2: pattern.gravityMps2 }),
	);
	land.lake.position.y = shoreM;
	land.splashes.render(renderer, camera, shoreM, 0);
	const time = { value: 0 };
	const house = buildCabin(land.scans, land.rocks, random(3), time);
	scene.add(house.group);

	const { cells } = cabin;
	const gas = blazes(cells.length, land.sun, land.sunlight);
	scene.add(gas.sparks);
	const seats = cells.map(({ at, normal, size, kind }): Seat => {
		const [x, y, z] = at;
		const flat = normal[1] > 0.5;
		const thin = Math.min(...size) < 0.3;
		return {
			foot: flat
				? [x, y - 0.06, z]
				: [x, y - size[1] * 0.46, z + (thin ? 0 : 0.12)],
			span: Math.max(0.02, size[0] / 2 - (thin ? 0.1 : 0.28)),
			along: [1, 0],
			deep: kind === "roof" ? 0.5 : thin ? 0.22 : 0.42,
			bed: flat
				? [size[1] * 0.36 * normal[1], normal[2] / normal[1]]
				: undefined,
			// The roof of the porch is 2.75 m up at the wall.
			lid: z < 1.5 && !flat ? [2.7 - (y - size[1] * 0.46), 1.95] : undefined,
		};
	});
	const water = stream(
		land.sun,
		land.sunlight,
		time,
		gas.group,
		camera,
		scene,
		{ half: wideM, at: [2.62, lowZ], columns: 60 },
	);
	const solids = cabinSolids(height, shoreM);
	const shell = new T.Mesh(
		new T.BufferGeometry().setAttribute(
			"position",
			new T.Float32BufferAttribute(
				solids.faces.filter((_, i) => i % 10 !== 9),
				3,
			),
		),
		new T.MeshBasicMaterial({ side: T.DoubleSide }),
	);
	const wetted = runoff(house.wet, land.wetYard);
	wetted.dry();
	const subject = new T.Vector3();
	const film = develop(
		renderer,
		scene,
		camera,
		1.3,
		subject,
		gas.group,
		water.scene,
	);

	// Fire lights the yard from three places and the rooms from inside.
	const lamps = [-2.2, 0, 2.2].map((x) => {
		const lamp = new T.PointLight(0xffb070, 0, 22);
		lamp.position.set(x, 1.6, 2.7);
		scene.add(lamp);
		return lamp;
	});
	const hearth = new T.PointLight(0xffa868, 0, 9);
	hearth.position.set(-1.2, 1.5, -1.2);
	scene.add(hearth);

	const bench = new T.Group();
	scene.add(bench);
	let turn = new T.Group();
	let tilt = new T.Group();
	let muzzleZ = 0;
	const hand = glove(props.crew);

	const cast: Record<"people" | "crews", Figure[]> = { people: [], crews: [] };
	const fresh = { burn: 0, char: 0, wet: 0, steam: 0, lit: 0, glow: 0 };
	let shown: (typeof fresh)[] = [];
	let place = cabin;
	const home = new T.Vector3(...cabin.camera.position);
	const target = new T.Vector3(...cabin.camera.target);
	const me = home.clone();
	const wish = new T.Vector2();
	const look = new T.Vector2();
	const v = new T.Vector3();
	const w = new T.Vector3();
	const ray = new T.Raycaster();
	let waves: number[] | undefined;
	let drawn = 0;
	/** Where the player stands and looks before the hand moves the view. */
	const stand = (): Pose => ({
		at: [me.x, me.y, me.z],
		to: [me.x * 0.35, target.y, target.z],
		fov: cabin.camera.fovY * (camera.aspect < 1 ? 1.25 : 1),
	});
	const set = ({ at, to, fov }: Pose) => {
		camera.position.set(...at);
		camera.up.set(0, 1, 0);
		camera.lookAt(...to);
		subject.set(...to);
		if (camera.fov !== fov) {
			camera.fov = fov;
			camera.updateProjectionMatrix();
		}
	};

	let dense = Math.min(devicePixelRatio, 1.5);
	let pace = 1 / 60;
	const size = new T.Vector2(1, 1);
	function resize(width: number, height: number) {
		size.set(width, height);
		renderer.setPixelRatio(dense);
		renderer.setSize(width, height, false);
		film.setSize(width, height);
		renderer.getDrawingBufferSize(water.full.value);
		camera.aspect = width / height;
		camera.updateProjectionMatrix();
	}
	/** Gives up pixels before it gives up motion on a slower computer. */
	function keepUp(seconds: number) {
		if (seconds) pace += (seconds - pace) * 0.03;
		if (pace < 1 / 38 || dense <= 0.6) return;
		dense = Math.max(0.6, dense * 0.85);
		pace = 1 / 60;
		resize(size.x, size.y);
	}

	return {
		renderer,
		camera,
		/** The place of a new incident. The nozzle in it follows the player. */
		open(nozzle: number) {
			place = { ...structuredClone(cabin), solids };
			wetted.dry();
			me.copy(home);
			look.set(0, 0);
			wish.set(0, 0);
			shown = cells.map(() => ({ ...fresh }));
			for (const i of cells.keys()) gas.set(i, seats[i], 1, undefined);
			for (const figure of [...cast.people, ...cast.crews])
				scene.remove(figure.root);
			cast.people = place.people.map(({ at, height, inside }, i) => {
				// Her light blouse shows behind the dark glass and in the glow.
				const figure = person(props.people, i + 3);
				figure.root.position.set(...at);
				figure.root.scale.setScalar(height / 1.7);
				figure.play("wait", i * 0.7);
				face(figure.root, home);
				// The sky does not reach into a room.
				if (inside) dim(figure.root, 0.75);
				return figure;
			});
			cast.crews = place.people.map(() => {
				const figure = person(props.crew);
				figure.root.visible = false;
				return figure;
			});
			for (const { root } of [...cast.people, ...cast.crews]) scene.add(root);
			bench.clear();
			tilt = new T.Group();
			for (const part of props.monitors[nozzle].children)
				if (/^tilt_(?!tiller|handle|grip)/.test(part.name))
					tilt.add(part.clone());
			const box = new T.Box3().setFromObject(tilt);
			// The wide bumper of the fog nozzle hides the first of its water.
			muzzleZ = box.min.z - [0, 0.13, 0][nozzle];
			// Off its stand, the hose runs straight into the barrel.
			const tail = new T.Group();
			for (const part of props.monitors[Math.min(1, nozzle)].children)
				if (/^fixed_(coupling|hose|stripe|binding|clamp)/.test(part.name))
					tail.add(part.clone());
			const { min, max } = new T.Box3().setFromObject(
				tail.getObjectByName("fixed_coupling") ?? tail,
			);
			tail.position.set(0, -(min.y + max.y) / 2, box.max.z - min.z);
			tilt.add(tail);
			turn = new T.Group().add(tilt);
			bench.add(turn);
			tilt.add(hand);
			return place;
		},
		/** Steps to the right and towards the house, in m. */
		walk(right: number, ahead: number) {
			const x = clamp(me.x + right, ...room.x);
			const z = clamp(me.z - ahead, ...room.z);
			if (basin(x, z) < -0.5) me.set(x, height(x, z) + eyeM, z);
			place.nozzle = [me.x + 0.15, me.y - 0.45, me.z - 0.8];
		},
		/** The point under a spot of the canvas, both from -1 to 1. */
		aim(x: number, y: number): Vec {
			wish.set(x, y);
			ray.setFromCamera(wish, camera);
			// Pointing at flames means the seat of that fire, not what is behind them.
			let seat = -1;
			let least = 1;
			const lens = Math.tan(T.MathUtils.degToRad(camera.fov / 2));
			for (const [i, { at, size }] of cells.entries()) {
				if (shown[i].burn < 0.15) continue;
				const deep = camera.position.distanceTo(v.set(...at)) * lens;
				v.project(camera);
				const up = y - v.y;
				const far = Math.max(
					(Math.abs(x - v.x) * deep * camera.aspect) / (size[0] / 2 + 0.15),
					(Math.abs(up) * deep) / (up > 0 ? size[1] / 2 + 0.9 : size[1] / 2),
				);
				if (far < least) [least, seat] = [far, i];
			}
			if (seat >= 0) return [...cells[seat].at];
			const hit = ray.intersectObject(shell)[0];
			ray.ray.at(Math.min(hit?.distance ?? 30, 30), v);
			return [v.x, v.y, v.z];
		},
		/** Where a point lies on the canvas, in fractions from the upper left. */
		spot(at: Vec) {
			v.set(...at).project(camera);
			return [(v.x + 1) / 2, (1 - v.y) / 2, v.z < 1 ? 1 : 0];
		},
		stand,
		resize,
		/** Lets the water of one step of the call land. */
		wets(incident: Incident, spraying: boolean, seconds: number) {
			if (spraying) wetted.land(incident, incident.hits);
			wetted.step(seconds);
		},
		draw(seconds: number, incident: Incident, spraying: boolean, shot?: Film) {
			keepUp(seconds);
			time.value += seconds;
			const now = time.value;
			// Foam stays a while where the hose last hit the lake.
			const [x, , z] = incident.stream.path.at(-1) as Vec;
			const beaten = spraying && incident.hits === "lake";
			if (beaten) land.struck.set(x, z, land.struck.z);
			land.struck.z = damp(land.struck.z, Number(beaten), 2.5, seconds);
			const { windMps, airC } = incident.call;
			const ease = 1 - Math.exp(-seconds * 3.2);
			if (!waves || seconds) waves = ripple(seconds, windMps, waves);
			land.waterSlopes(slopes(waves));
			land.animate(now, 0, { windMps }, 0);

			look.lerp(wish, 1 - Math.exp(-seconds * 2));
			if (shot) set(shot.pose);
			else {
				set(stand());
				// The head follows the aim. A body is never quite still.
				camera.rotateOnWorldAxis(v.set(0, 1, 0), -look.x * 0.34);
				camera.rotateX(look.y * 0.13);
				camera.position.y += 0.012 * Math.sin(now * 1.7);
				camera.position.x += 0.016 * Math.sin(now * 0.8);
			}
			camera.updateMatrixWorld();

			gas.time.value = now;
			gas.air.value = airC;
			const heat = [0, 0, 0];
			let inside = 0;
			incident.fires.forEach((fire, i) => {
				const { heated, wetness, releasedW, steamKg } = fire;
				const { peakW, areaM2, heatJ } = incident.fuels[i];
				const s = shown[i];
				// host input: how much of its flames a fire shows.
				const strength = heated === 1 ? 0.12 + (1.5 * releasedW) / peakW : 0;
				// They sink as the fuel gets wet, but a fire that burns can always be seen.
				const showing =
					strength &&
					Math.max(0.2, Math.min(1, strength) * (1 - 0.7 * wetness));
				s.burn += (showing - s.burn) * ease;
				// host input: how much of the char shows.
				const spent = 1 - heatJ / incident.fullJ[i];
				s.char += (Math.min(1, spent * 9) - s.char) * ease * 0.6;
				s.wet += (Math.max(wetness, incident.soaked[i]) - s.wet) * ease;
				// What was put out keeps steaming for a while.
				s.steam = damp(s.steam, 0, 0.45, seconds);
				if (steamKg > 1e-4) s.steam = Math.min(1, s.steam + seconds * 3.5);
				house.states[i].set(s.burn, s.char, s.wet, 0);
				const [x] = seats[i].foot;
				s.glow += (s.lit - s.glow) * ease;
				heat[x < -1.1 ? 0 : x > 1.1 ? 2 : 1] += s.glow;
				if (["window", "door"].includes(cells[i].kind)) inside += s.glow;
				// The gas of one fire in five is solved again for each picture.
				if (seconds && (drawn + i) % 5 !== 0) return;
				const alive = s.burn > 0.04 || s.steam > 0.04;
				const air = alive
					? flame({
							// Embers of 20 kW carry the steam of a fire that is out.
							deliveredW: s.burn > 0.04 ? Math.max(2e4, releasedW) : 2e4,
							efficiency: 1,
							radiantShare: 0.3,
							bedRadiusM: Math.sqrt(areaM2) / 2,
							airC,
							windMps,
							smokeKgPerJ: 7e-9,
							smokeM2PerKg: 8700,
							heightsM,
						})
					: undefined;
				s.lit = air?.radiatedW ?? 0;
				gas.set(i, seats[i], s.burn, air, s.steam);
			});
			drawn++;
			gas.fly(now);
			const flick = (k: number) =>
				0.86 +
				0.12 * Math.sin(now * 9.1 + k * 2) * Math.sin(now * 5.3 + k) +
				0.06 * Math.sin(now * 23 + k * 5);
			// host input: brightness of the drawn lamp in this exposure.
			for (const [k, lamp] of lamps.entries())
				lamp.intensity = Math.min(420, heat[k] * 1e-4) * flick(k);
			hearth.intensity = Math.min(160, inside * 1e-4) * flick(4);

			// The nozzle is held at the lower edge of the picture.
			bench.visible = !shot;
			// The eye of the player sees both the hand and the house.
			camera.userData.apertureM = shot ? undefined : 0.003;
			bench.position.set(0.3, -0.32, -0.7).applyMatrix4(camera.matrixWorld);
			water.way(w);
			turn.rotation.y = -Math.atan2(w.x, -w.z);
			tilt.rotation.x = Math.atan2(w.y, Math.hypot(w.x, w.z));
			bench.updateMatrixWorld();
			water.drips.value = Array.from(wetted.drips);
			water.draw(
				seconds,
				incident,
				spraying,
				tilt.localToWorld(new T.Vector3(0, 0, muzzleZ)),
				Math.min(1.2, (heat[0] + heat[1] + heat[2]) * 5e-7),
				incident.hits,
			);
			if (!shot) subject.set(...(incident.stream.path.at(-1) as Vec));

			for (const [i, one] of incident.people.entries())
				rescue(i, one, incident, seconds);
			film.render(Math.round(now * 60));
		},
	};

	function rescue(i: number, one: Person, incident: Incident, seconds: number) {
		const figure = cast.people[i];
		const crew = cast.crews[i];
		const out = one.state === "crew";
		crew.root.visible = out;
		figure.root.visible = one.state !== "safe";
		if (!out) {
			figure.play(one.state === "hot" ? "cover" : "wait");
			figure.step(seconds);
			return;
		}
		const { route, leg, carrying } = one;
		const { root } = crew;
		const [x, , z] = incident.crewAt(one);
		v.set(x, floor(x, z), z);
		// The clips move in place, so their speed follows the ground covered.
		const pace = seconds ? v.distanceTo(root.position) / seconds : 0;
		root.position.copy(v);
		const was = root.rotation.y;
		face(root, v.set(...route[carrying ? leg : leg + 1]));
		// A person turns, they do not jump to a new heading.
		const turned = T.MathUtils.euclideanModulo(
			root.rotation.y - was + Math.PI,
			2 * Math.PI,
		);
		if (pace < 9)
			root.rotation.y = was + (turned - Math.PI) * (1 - Math.exp(-9 * seconds));
		const stood = pace < 0.05;
		crew.play(carrying ? "carry" : stood ? "stand" : "walk");
		const beat =
			stood || pace > 9 ? seconds : seconds * (pace / strides[crew.name]);
		crew.step(beat);
		if (carrying) {
			if (figure.name !== "carried") dim(figure.root, 1 / 0.75);
			figure.play("carried");
			figure.root.position.copy(root.position);
			figure.root.quaternion.copy(root.quaternion);
		}
		// The one who is carried keeps the step of the crew.
		figure.step(carrying ? beat : seconds);
	}
}
/** The left forearm of the crew, closed around the barrel of the nozzle. */
function glove({ cast, clips }: Troupe) {
	const root = clone(cast);
	const mixer = new T.AnimationMixer(root);
	const climb = clips.find(({ name }) => name === "climb");
	if (!climb) throw Error("No clip climb");
	mixer.clipAction(climb).play();
	mixer.setTime(0);
	root.updateMatrixWorld(true);
	const body = root.getObjectByName("firefighter") as T.SkinnedMesh;
	const geometry = body.geometry.clone();
	const { position, normal, skinIndex, skinWeight } = geometry.attributes;
	const held = body.skeleton.bones.map(({ name }) =>
		/^left_(elbow|hand|fingers)/.test(name),
	);
	const share = (i: number) =>
		[0, 1, 2, 3].reduce(
			(sum, k) =>
				sum +
				(held[skinIndex.getComponent(i, k)]
					? skinWeight.getComponent(i, k)
					: 0),
			0,
		);
	const index = Array.from(geometry.index?.array ?? []);
	geometry.setIndex(
		index.filter((_, i) => {
			const first = i - (i % 3);
			return [0, 1, 2].every((k) => share(index[first + k]) > 0.5);
		}),
	);
	// In the clip the hand holds a rung, here the barrel takes its place.
	const p = new T.Vector3();
	const n = new T.Vector3();
	const palm = new T.Vector3();
	root.getObjectByName("left_hand")?.getWorldPosition(palm);
	palm.y = Math.round(palm.y / 0.3) * 0.3;
	palm.z = 0.4;
	for (let i = 0; i < position.count; i++) {
		p.fromBufferAttribute(position, i);
		n.fromBufferAttribute(normal, i).add(p);
		body.applyBoneTransform(i, p);
		body.applyBoneTransform(i, n);
		n.sub(p).normalize();
		p.sub(palm);
		position.setXYZ(i, p.x, p.y, p.z);
		normal.setXYZ(i, n.x, n.y, n.z);
	}
	const mesh = new T.Mesh(geometry, body.material);
	mesh.castShadow = mesh.receiveShadow = true;
	mesh.frustumCulled = false;
	const hand = new T.Group();
	hand.add(mesh);
	mesh.rotation.y = -Math.PI / 2;
	hand.position.z = -0.3;
	hand.rotation.set(0.2, 0.75, -2.7);
	return hand;
}
/** A copy of a rigged GNM body with its own clock. */
function person({ cast, clips }: Troupe, who = 0) {
	// Everyone in the file shares one skeleton. One body of them stays.
	const root = clone(cast);
	const bodies = root.children.filter((part) => part.name.startsWith("person"));
	root.remove(...bodies.filter((_, i) => i !== who % bodies.length));
	root.traverse((part) => {
		part.frustumCulled = false;
		part.castShadow = part.receiveShadow = true;
	});
	const mixer = new T.AnimationMixer(root);
	const figure = {
		root,
		name: "",
		play(name: string, start = 0) {
			if (figure.name === name) return;
			const next = clips.find((clip) => clip.name === name);
			if (!next) throw Error(`No clip ${name}`);
			const old = clips.find((clip) => clip.name === figure.name);
			const action = mixer.clipAction(next).reset().play();
			action.time = start;
			// Picking someone up happens inside, out of sight.
			if (old && name.startsWith("carr")) mixer.clipAction(old).stop();
			else if (old) mixer.clipAction(old).crossFadeTo(action, 0.25, false);
			figure.name = name;
		},
		step: (seconds: number) => mixer.update(seconds),
	};
	return figure;
}
type Figure = ReturnType<typeof person>;
/** Metres per second that each clip covers at its own speed. */
const strides: Record<string, number> = { stand: 1, walk: 2.58, carry: 1.02 };
function face(root: T.Object3D, { x, z }: T.Vector3) {
	const { position } = root;
	if (Math.hypot(x - position.x, z - position.z) > 0.05)
		root.rotation.set(0, Math.atan2(x - position.x, z - position.z), 0);
}
function dim(root: T.Object3D, share: number) {
	root.traverse((part) => {
		if (!(part instanceof T.SkinnedMesh)) return;
		part.material = (part.material as T.MeshStandardMaterial).clone();
		part.material.color.multiplyScalar(share);
	});
}
