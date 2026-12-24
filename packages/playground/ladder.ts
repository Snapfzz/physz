// The ladder that a crew has pitched: two sections of aluminium, one slid up the
// other, with a rung every 30 cm for the hands and feet of the climbing clip.
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Vec } from "./calls.ts";

export const rungM = 0.3;

export function ladder(foot: Vec, top: Vec) {
	const long = new T.Vector3(...foot).distanceTo(new T.Vector3(...top));
	const whole = long + 0.45;
	const split = Math.round((whole * 0.55) / rungM) * rungM;
	const parts: T.BufferGeometry[] = [];
	const box = (
		x: number,
		y: number,
		z: number,
		w: number,
		h: number,
		d: number,
	) => parts.push(new T.BoxGeometry(w, h, d).translate(x, y, z));
	// Lower section behind, upper one in front of it, overlapping by a metre.
	for (const [low, high, z, half] of [
		[0, split + 0.5, 0, 0.215],
		[split - 0.6, whole, -0.05, 0.185],
	]) {
		for (const s of [-1, 1]) {
			box(s * half, (low + high) / 2, z, 0.026, high - low, 0.012);
			for (const e of [-1, 1])
				box(
					s * half,
					(low + high) / 2,
					z + e * 0.032,
					0.036,
					high - low,
					0.006,
				);
		}
		for (
			let y = Math.ceil((low + 0.05) / rungM) * rungM;
			y < high - 0.05;
			y += rungM
		)
			parts.push(
				new T.CylinderGeometry(0.0155, 0.0155, 2 * half, 10)
					.rotateZ(Math.PI / 2)
					.translate(0, y, z),
			);
	}
	for (const s of [-1, 1]) box(s * 0.215, 0.02, 0.02, 0.06, 0.05, 0.12);
	const mesh = new T.Mesh(
		mergeGeometries(parts),
		new T.MeshStandardMaterial({
			color: 0x7d8081,
			metalness: 0.85,
			roughness: 0.45,
		}),
	);
	for (const part of parts) part.dispose();
	mesh.castShadow = mesh.receiveShadow = true;
	mesh.position.set(...foot);
	mesh.rotation.set(
		Math.atan2(
			Math.hypot(top[0] - foot[0], top[2] - foot[2]),
			top[1] - foot[1],
		),
		Math.atan2(top[0] - foot[0], top[2] - foot[2]),
		0,
		"YXZ",
	);
	return mesh;
}
