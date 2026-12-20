import { Matrix4, type Quaternion, type Vector3 } from "three";

// Map a world-space pivot pose to a Three.js local matrix, preserving parent scale.
type Pose = { position: Vector3; orientation: Quaternion };
export function localPose(
	previous: Pose,
	current: Pose,
	alpha: number,
	parent: Matrix4,
	pivot: Vector3,
	upAxis: "Y" | "Z",
) {
	const position = previous.position.clone().lerp(current.position, alpha);
	const orientation = previous.orientation
		.clone()
		.slerp(current.orientation, alpha);
	const matrix = new Matrix4()
		.makeRotationFromQuaternion(orientation)
		.setPosition(position);
	if (upAxis === "Z") {
		const basis = new Matrix4().makeRotationX(-Math.PI / 2);
		matrix.premultiply(basis).multiply(basis.clone().invert());
		pivot = pivot.clone().applyMatrix4(basis);
	}
	return matrix
		.multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z))
		.premultiply(parent.clone().invert());
}
