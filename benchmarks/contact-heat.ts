import * as T from "three";
import { initialize } from "../dist/sdk/runtime.js";
import {
	createApplication,
	type Frame,
	type Plugin,
	sphereContact,
	thermal,
} from "../dist/sdk/systems.js";

export function contactApp(
	sdk: Awaited<ReturnType<typeof initialize>>,
	json: string,
	contact: Plugin = sphereContact("pair"),
) {
	return createApplication(60, [
		thermal(sdk, json, { provider: "pair", link: "ab" }),
		contact,
	]);
}

export function contactInputs(rows: string) {
	return rows
		.trim()
		.split("\n")
		.map((line, i) => {
			const [x, touching, hot, cold] = line.split(" ").map(Number);
			const command = {
				tick: i + 1,
				target: "pair",
				value: [0, 0, 0, 0.5, x, 0, 0, 0.5],
			};
			return { command, touching: Boolean(touching), hot, cold };
		});
}

export async function contactTrace(json: string, rows: string, fps: number) {
	const app = contactApp(await initialize(), json);
	const inputs = contactInputs(rows);
	const trace: Frame[] = [];
	app.onCommit((frame) => trace.push(frame));
	const renderer = fps ? new T.WebGLRenderer() : undefined;
	const scene = new T.Scene();
	const camera = new T.OrthographicCamera(-1, 3, 2, -2, 0.1, 10);
	camera.position.z = 3;
	const geometry = new T.SphereGeometry(0.5);
	const spheres = [0, 1].map(
		() => new T.Mesh(geometry, new T.MeshBasicMaterial()),
	);
	scene.add(...spheres);
	try {
		for (const { command } of inputs) app.enqueue(command);
		if (!renderer) for (const _ of inputs) app.step();
		else {
			renderer.setSize(64, 64);
			for (let i = 0; i < (inputs.length * fps) / 60; i++) {
				const frame = app.advance(1 / fps);
				const temperatures = frame.state.thermal as number[];
				spheres[1].position.x =
					inputs[Math.max(0, frame.tick - 1)].command.value[4];
				spheres.forEach((s, j) => {
					s.material.color.setRGB(temperatures[j] / 350, 0, 0);
				});
				renderer.render(scene, camera);
				if (renderer.info.render.calls !== 2)
					throw Error("Missing sphere draw");
			}
		}
		return trace;
	} finally {
		for (const sphere of spheres) sphere.material.dispose();
		geometry.dispose();
		renderer?.dispose();
		app.dispose();
	}
}
