import * as T from "three";
import { type Loaded, scanned } from "./surfaces.ts";

type Vec = readonly [number, number, number];
const ellipsoid = (p: Vec, c: Vec, r: Vec) => {
	const q = p.map((v, k) => (v - c[k]) / r[k]);
	const a = Math.hypot(...q),
		b = Math.hypot(...q.map((v, k) => v / r[k]));
	return (a * (a - 1)) / Math.max(b, 1e-6);
};
function capsule(p: Vec, a: Vec, b: Vec, ra: number, rb: number) {
	const d = b.map((v, k) => v - a[k]),
		q = p.map((v, k) => v - a[k]);
	const t = Math.max(
		0,
		Math.min(
			1,
			(q[0] * d[0] + q[1] * d[1] + q[2] * d[2]) /
				(d[0] ** 2 + d[1] ** 2 + d[2] ** 2),
		),
	);
	return Math.hypot(...q.map((v, k) => v - t * d[k])) - ra - t * (rb - ra);
}
const blend = (a: number, b: number, k: number) => {
	const h = Math.max(k - Math.abs(a - b), 0) / k;
	return Math.min(a, b) - (h * h * k) / 4;
};

// Padding of the fist, thumb and cuff in metres. The knuckles end at x = 0.112.
function padding(p: Vec) {
	const hand = blend(
		ellipsoid(p, [0.0, 0.006, 0], [0.1, 0.07, 0.062]),
		ellipsoid(p, [0.05, -0.006, 0], [0.062, 0.076, 0.066]),
		0.05,
	);
	const wrist = Math.max(
		capsule(p, [-0.25, 0, 0], [-0.04, 0.002, 0], 0.05, 0.047),
		-0.185 - p[0],
	);
	const thumb = capsule(
		p,
		[-0.05, -0.02, 0.046],
		[0.05, -0.03, 0.062],
		0.027,
		0.024,
	);
	return blend(blend(hand, wrist, 0.035), thumb, 0.009);
}

// A striker for the bag: a padded glove on the steel ram of a test rig. The
// solver receives only the prescribed strike.
export function striker(leather: Loaded) {
	const centre: Vec = [-0.05, 0, 0.01];
	const shape = new T.SphereGeometry(1, 220, 160);
	const { position } = shape.attributes;
	for (let i = 0; i < position.count; i++) {
		const d = [position.getX(i), position.getY(i), position.getZ(i)];
		// The outermost crossing along each ray.
		let s = 0.26;
		for (let k = 0; k < 90; k++) {
			const gap = padding([
				centre[0] + s * d[0],
				centre[1] + s * d[1],
				centre[2] + s * d[2],
			]);
			if (gap < 1e-5) break;
			s -= gap * 0.8;
		}
		position.setXYZ(
			i,
			centre[0] + s * d[0],
			centre[1] + s * d[1],
			centre[2] + s * d[2],
		);
	}
	shape.computeVertexNormals();
	const hide = scanned(
		leather,
		0.14,
		{ color: new T.Color(0.62, 0.6, 0.6), roughness: 0.72 },
		`float worn=mottles(local.xy*26.+local.z*19.),mark=mottles(vec2(local.y*90.,local.z*40.)+3.);
diffuseColor.rgb*=mix(.55,1.25,worn);roughnessFactor*=mix(1.15,.8,worn);
// The knuckles have lost their finish.
float scuff=smoothstep(.055,.1,local.x)*smoothstep(.4,.75,.5*worn+.6*mark);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.2,.17,.15),.6*scuff);roughnessFactor+=.2*scuff;
// Strap, piping and the seam over the back of the hand.
float strap=smoothstep(-.163,-.161,local.x)*smoothstep(-.107,-.109,local.x);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.42,.4,.36)*mix(.6,1.05,worn),strap);
roughnessFactor=mix(roughnessFactor,.9,strap);
float lip=min(abs(local.x+.108),abs(local.x+.162));
diffuseColor.rgb*=1.-.7*smoothstep(.0022,.0004,lip);
float seam=abs(local.y-.03-.12*local.x);
diffuseColor.rgb*=1.-.7*smoothstep(.0016,.0003,seam)*(1.-strap);
float stitch=step(abs(seam-.005),.0007)*step(fract(local.x*190.),.6)*(1.-strap);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.4,.37,.32),stitch);`,
		{},
		1.4,
	);
	const steel = scanned(
		leather,
		0.2,
		{ color: 0xffffff, metalness: 0.95, roughness: 1 },
		`float dull=mottles(vec2(local.y*7.,atan(local.z,local.x)*2.));
diffuseColor.rgb=mix(vec3(.42,.41,.4),vec3(.2,.17,.15),smoothstep(.45,.8,dull));roughnessFactor=mix(.3,.6,dull);`,
	);
	const rig = new T.Group();
	const add = (g: T.BufferGeometry, m: T.MeshStandardMaterial, x = 0) => {
		// The grain stays on the part while the ram moves.
		Object.assign(m, { defines: { STANDARD: "", CARRIED: "" } });
		const mesh = new T.Mesh(g, m);
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.position.x = x;
		if (x) mesh.rotation.z = Math.PI / 2;
		rig.add(mesh);
	};
	add(shape, hide);
	add(new T.CylinderGeometry(0.04, 0.04, 0.012, 48), steel, -0.192);
	add(new T.CylinderGeometry(0.024, 0.027, 0.05, 32), steel, -0.22);
	add(new T.CylinderGeometry(0.016, 0.016, 4.5, 32), steel, -2.45);
	return rig;
}
