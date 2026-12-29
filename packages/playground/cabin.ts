import * as T from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Place, Solid, Vec } from "./calls.ts";
import { coals } from "./laws.ts";
import { extend, type Loaded, noise, place as placed } from "./surfaces.ts";

// The timber cabin by the lake: every log, shake and pane is a part of its own,
// cut from the scanned wood. What burns, chars or is wet comes from the page.
const half = 3.35;
const front = 0.6;
const back = -3.4;
const floorY = 0.35;
const eaveY = 2.85;
const ridge = { y: 4.95, z: (front + back) / 2 };
export const ridgeZ = ridge.z;
const thick = 0.17;
/** The wall that faces the yard. */
export const wall = { half, top: eaveY, foot: floorY };
/** Half the width of the roofs, and where the lower one ends. */
export const wideM = half + 0.42;
export const lowZ = 2.78;

type Opening = { x: number; w: number; y0: number; y1: number };
const door: Opening = { x: 0, w: 1.0, y0: floorY, y1: 2.42 };
const windows: Opening[] = [
	{ x: -2.05, w: 1.15, y0: 1.18, y1: 2.28 },
	{ x: 2.05, w: 1.15, y0: 1.18, y1: 2.28 },
];

const posts = [-3.35, -1.15, 1.15, 3.35];

const slope = Math.atan2(ridge.y - eaveY, front - ridge.z);
const [up, out] = [Math.cos(slope), Math.sin(slope)];
const roofAt = (x: number, down: number, side: 1 | -1 = 1): Vec => [
	x,
	ridge.y + 0.16 - down * Math.sin(slope),
	ridge.z + side * down * Math.cos(slope),
];
const porch = { back: 0.75, front: 2.75, y0: 3.0, y1: 2.5 };
const porchAt = (x: number, s: number): Vec => [
	x,
	porch.y0 + (porch.y1 - porch.y0) * s + 0.1,
	porch.back + (porch.front - porch.back) * s,
];
/** Length down the slope and its sine for rows of equal depth, ridge to edge. */
export const roofRows = (count: number) =>
	Array.from({ length: count }, (_, i): [number, number] => {
		const deep = (lowZ - ridge.z) / count;
		const flat = ridge.z + (i + 0.5) * deep > porch.back;
		const lean = flat
			? Math.atan2(porch.y0 - porch.y1, porch.front - porch.back)
			: slope;
		return [deep / Math.cos(lean), Math.sin(lean)];
	});
const cell = (
	name: string,
	kind: string,
	at: Vec,
	normal: Vec,
	size: [number, number],
	start = false,
) => ({ name, kind, at, normal, size, ...(start ? { start } : {}) });
const upright: Vec = [0, 0, 1];
const tilted: Vec = [0, up, out];
const shed: Vec = [0, 0.97, 0.24];
export const cabin: Place = {
	camera: { position: [0.55, 1.68, 9.4], target: [0, 2.15, 0], fovY: 44 },
	nozzle: [0.7, 1.2, 8.4],
	entry: [0, floorY, 1.3],
	people: [
		{
			spot: "right window",
			at: [1.77, floorY, 0.02],
			height: 1.68,
			inside: true,
			way: [
				[0.2, floorY, -0.15],
				[1.1, floorY, -0.25],
			],
		},
	],
	cells: [
		cell(
			"left window",
			"window",
			[-2.05, 1.73, 0.66],
			upright,
			[1.15, 1.1],
			true,
		),
		cell("right window", "window", [2.05, 1.73, 0.66], upright, [1.15, 1.1]),
		cell("door", "door", [0, 1.4, 0.66], upright, [1, 2.05]),
		cell("firewood", "wood", [-2.1, 0.72, 1.05], upright, [1.7, 0.7]),
		cell("porch roof left", "roof", porchAt(-2.3, 0.5), shed, [2.2, 1.9]),
		cell("porch roof middle", "roof", porchAt(0, 0.5), shed, [2.2, 1.9]),
		cell("porch roof right", "roof", porchAt(2.3, 0.5), shed, [2.2, 1.9]),
		cell("roof left", "roof", roofAt(-2.3, 1.3), tilted, [2.3, 2.4]),
		cell("roof middle", "roof", roofAt(0, 1.3), tilted, [2.3, 2.4]),
		cell("roof right", "roof", roofAt(2.3, 1.3), tilted, [2.3, 2.4]),
		cell("porch beam left", "beam", [-2.2, 2.42, 2.4], upright, [2.2, 0.18]),
		cell("porch beam right", "beam", [2.2, 2.42, 2.4], upright, [2.2, 0.18]),
		cell("left post", "beam", [-1.15, 1.4, 2.4], upright, [0.16, 2]),
	],
};
const most = 16;

/** Parts of one scan, merged. Grain follows the local y axis of each part. */
function carpentry(tile: number, rand: () => number) {
	const parts: T.BufferGeometry[] = [];
	const frame = new T.Object3D();
	return {
		add(
			size: [number, number, number],
			at: Vec,
			turn: (o: T.Object3D) => void = () => {},
			{ shade = 1, round = 0, loose = 0.004 } = {},
		) {
			const box: T.BufferGeometry = round
				? new RoundedBoxGeometry(...size, 2, round)
				: new T.BoxGeometry(...size);
			const g = box.index ? box.toNonIndexed() : box;
			const [p, n, uv] = ["position", "normal", "uv"].map((k) =>
				g.getAttribute(k),
			);
			const [du, dv] = [rand() * 9, rand() * 9];
			const tint = shade * (0.78 + 0.4 * rand());
			const warm = 0.96 + 0.08 * rand();
			const color = new Float32Array(p.count * 3);
			for (let i = 0; i < p.count; i += 3) {
				const [a, b, c] = [0, 1, 2].map((k) =>
					Math.abs(
						n.getComponent(i, k) +
							n.getComponent(i + 1, k) +
							n.getComponent(i + 2, k),
					),
				);
				for (let k = i; k < i + 3; k++) {
					const [x, y, z] = [p.getX(k), p.getY(k), p.getZ(k)];
					const end = b > a && b > c;
					uv.setXY(
						k,
						((end ? x : a > c ? z : x) + du) / tile,
						((end ? z : y) + dv) / tile,
					);
					// End grain is darker than the face.
					const s = tint * (end ? 0.62 : 1);
					color.set([s * warm, s, s / warm], 3 * k);
				}
			}
			g.setAttribute("color", new T.BufferAttribute(color, 3));
			frame.position.set(...at);
			frame.rotation.set(0, 0, 0);
			turn(frame);
			frame.position.x += (rand() - 0.5) * loose;
			frame.position.y += (rand() - 0.5) * loose;
			frame.position.z += (rand() - 0.5) * loose * 2;
			frame.updateMatrix();
			parts.push(g.applyMatrix4(frame.matrix));
		},
		mesh(material: T.Material) {
			const mesh = new T.Mesh(mergeGeometries(parts), material);
			mesh.castShadow = mesh.receiveShadow = true;
			for (const part of parts) part.dispose();
			return mesh;
		},
	};
}

export function buildCabin(
	scans: Record<"timber" | "bark" | "dirt" | "denim", Loaded>,
	stones: T.Object3D,
	rand: () => number,
	time: { value: number },
) {
	const group = new T.Group();
	// Where each fire sits and how far it reaches, then how it burns, how charred
	// and how wet the place is.
	const spots = Array.from({ length: most }, () => new T.Vector4(0, -99, 0, 1));
	const states = Array.from({ length: most }, () => new T.Vector4());
	cabin.cells.forEach(({ at, size }, i) => {
		spots[i].set(...at, 0.32 + 0.5 * Math.max(...size));
	});
	const uniforms = {
		spots: { value: spots },
		states: { value: states },
		time,
		// Water taken up and film, on the roofs over x and z and the wall over x and y.
		sheets: { value: [null, null] as (T.Texture | null)[] },
	};
	const burning = `uniform vec4 spots[${most}],states[${most}];uniform float time;uniform sampler2D sheets[2];
vec3 fires(vec3 p){vec3 sum=vec3(0.);
for(int i=0;i<${cabin.cells.length};i++){vec4 s=spots[i];vec3 d=(p-s.xyz)/s.w;d.y*=d.y>0.?.62:1.25;
// host input: the shape of a burnt patch around its cell, drawn.
sum=max(sum,states[i].xyz*exp(-1.1*dot(d,d)));}return sum;}
// Water taken up, then the film that runs over it.
vec2 rinsed(vec3 p,vec3 n){
vec2 r=(p.xz-vec2(${(-wideM).toFixed(2)},${ridge.z.toFixed(2)}))/vec2(${(2 * wideM).toFixed(2)},${lowZ.toFixed(2)}-(${ridge.z.toFixed(2)}));
vec2 w=vec2(r.x,(${eaveY.toFixed(2)}-p.y)/${(eaveY - floorY).toFixed(2)});
bool top=p.y>${eaveY.toFixed(2)}||(p.y>2.38&&p.z>${front.toFixed(2)}+.3);
if(p.z<${ridge.z.toFixed(2)}||(!top&&p.z<${(front - 0.2).toFixed(2)}))return vec2(0.);
if(top)return texture2D(sheets[0],r).rg;
return texture2D(sheets[1],clamp(w,.001,.999)).rg*(p.y<${floorY.toFixed(2)}?.6:1.);}`;
	/** Scanned wood that chars, glows in its cracks and darkens when wet. */
	const wood = (
		scan: Loaded,
		name: string,
		color: T.ColorRepresentation,
		more = "",
	) =>
		extend(
			new T.MeshStandardMaterial({
				map: scan.color,
				normalMap: scan.detail,
				roughnessMap: scan.detail,
				normalScale: new T.Vector2(1.2, 1.2),
				vertexColors: true,
				color,
			}),
			`cabin-${name}`,
			uniforms,
			placed,
			[
				["common", `@\nvarying vec3 at;${noise}${burning}`],
				[
					"normal_fragment_maps",
					`${T.ShaderChunk.normal_fragment_maps.replace(
						"mapN.xy *= normalScale;",
						"mapN.z=sqrt(max(.05,1.-dot(mapN.xy,mapN.xy)));mapN.xy*=normalScale*(1.-.75*runs);",
					)}
// Threads of water are round, and their waves run down with them.
vec3 thread=vec3(dFdx(lane),dFdy(lane),0.)*runs;
normal=normalize(normal-min(1.,.12/max(fwidth(lane),1e-3))*thread*1.6+runs*.1*(vec3(mottle(vec2(at.x*26.,(at.y-at.z*.4)*30.+time*42.)),mottle(vec2(at.x*26.+5.,(at.y-at.z*.4)*30.+time*42.)),.5)-.5));`,
				],
				[
					"roughnessmap_fragment",
					`${T.ShaderChunk.roughnessmap_fragment.replace(".g;", ".b;")}
roughnessFactor=mix(max(roughnessFactor,.55),.96,charred);roughnessFactor=mix(roughnessFactor,.3,wet);roughnessFactor=mix(roughnessFactor,.07,runs);`,
				],
				[
					"color_fragment",
					`@
vec3 burns=fires(at);
vec2 grain=vMapUv*vec2(9.,3.);
float patchy=mottles(at.xy*2.3+at.z*1.7)-.5+.5*(mottles(grain*2.)-.5);
float charred=smoothstep(.22,.5,burns.y+.42*patchy);
float scorched=smoothstep(.04,.34,burns.y+.3*patchy);
vec2 rinse=rinsed(at,vec3(0.));
float wet=max(smoothstep(.25,.6,burns.z+.35*patchy),smoothstep(.12,.5,rinse.x+.3*patchy));
// The film gathers in threads that run down and wander a little.
float lane=mottles(vec2(at.x*15.+.8*mottles(vec2(at.x*3.,at.y*2.2+at.z*2.2)),(at.y-at.z*.4)*1.1+time*.9));
float runs=smoothstep(.00005,.0009,rinse.y)*smoothstep(.36,.7,lane+.22*smoothstep(.0004,.0016,rinse.y));
// Heat browns the wood first, then it turns to blocks of charcoal.
diffuseColor.rgb*=mix(vec3(1.),vec3(.36,.26,.19),scorched);
float seam=1.-abs(2.*mottles(grain*vec2(2.4,5.))-1.);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.014,.013,.013)*(.5+1.1*mottles(grain*3.))+vec3(.07,.068,.066)*smoothstep(.6,.85,mottles(grain*5.+3.)),charred);
diffuseColor.rgb*=mix(1.,.42,wet);
// Little daylight finds its way in, or up under the eaves.
float room=step(abs(at.x),${(half - 0.05).toFixed(2)})*step(at.z,${(front - 0.04).toFixed(2)})*step(${back.toFixed(2)},at.z)*step(at.y,${ridge.y.toFixed(2)}-${Math.tan(slope).toFixed(3)}*abs(at.z-(${ridge.z.toFixed(2)})));
diffuseColor.rgb*=mix(1.,.1,room);
float eaves=step(.62,at.z)*step(at.z,2.7)*smoothstep(1.2,2.6,at.y)*step(at.y,2.9);
diffuseColor.rgb*=1.-.55*eaves*smoothstep(2.9,1.,at.z);
${more}`,
				],
				[
					"emissivemap_fragment",
					`@
float hot=smoothstep(.12,.7,burns.x)*charred*(1.-wet);
totalEmissiveRadiance+=vec3(1.,.13,.012)*hot*(4.5*smoothstep(.88,.99,seam)*smoothstep(.35,.7,mottles(at.xy*4.3+at.z*3.))+.5*pow(smoothstep(.45,1.,mottles(at.xy*3.1+at.z*2.+time*.12)),2.))*${coals.logs("at.x*9.+at.y*7.")};`,
				],
			],
		);

	const logs = carpentry(0.9, rand);
	const alongX = (o: T.Object3D) => {
		o.rotation.set(0, (rand() - 0.5) * 0.004, Math.PI / 2);
	};
	const alongZ = (o: T.Object3D) => {
		o.rotation.set(Math.PI / 2, 0, (rand() - 0.5) * 0.004);
	};
	/** Boards that lie flat and run along x. */
	const flat = new T.Matrix4().makeBasis(
		new T.Vector3(0, 0, 1),
		new T.Vector3(1, 0, 0),
		new T.Vector3(0, 1, 0),
	);
	const lying = (o: T.Object3D) => {
		o.quaternion.setFromRotationMatrix(flat);
	};
	// Walls of squared logs. The corners cross and stick out.
	const course = 0.2;
	const rows = Math.round((eaveY - floorY) / course);
	for (let row = 0; row < rows; row++) {
		const y = floorY + (row + 0.5) * course;
		const high = course - 0.012;
		const wall = (z: number, holes: Opening[]) => {
			const over = half + 0.17 + 0.05 * rand();
			let from = -over;
			const cuts = holes
				.filter(({ y0, y1 }) => y > y0 - 0.02 && y < y1 + 0.02)
				.sort((a, b) => a.x - b.x);
			for (const { x, w } of [...cuts, { x: over + 9, w: 18 }]) {
				const to = Math.min(over, x - w / 2);
				if (to > from)
					logs.add([high, to - from, thick], [(from + to) / 2, y, z], alongX, {
						round: 0.022,
						loose: 0.012,
					});
				from = x + w / 2;
			}
		};
		wall(front - thick / 2, [door, ...windows]);
		wall(back + thick / 2, []);
		for (const x of [-half, half])
			logs.add(
				[thick, front - back + 0.36 + 0.1 * rand(), high],
				[x, y + course / 2, (front + back) / 2],
				alongZ,
				{ round: 0.022, loose: 0.012 },
			);
	}
	// Gables of upright boards.
	for (const x of [-half, half])
		for (let z = back + 0.08; z < front; z += 0.165) {
			const top =
				ridge.y -
				0.02 -
				(Math.abs(z - ridge.z) * (ridge.y - eaveY)) / (front - ridge.z);
			const low = eaveY - 0.05;
			if (top - low > 0.08)
				logs.add([0.03, top - low, 0.158], [x, (top + low) / 2, z], undefined, {
					round: 0.006,
				});
		}
	// Trim, sashes and shutters.
	const trim = (
		size: [number, number, number],
		at: Vec,
		turn?: typeof alongX,
	) => logs.add(size, at, turn, { shade: 0.72, round: 0.008, loose: 0.003 });
	for (const { x, w, y0, y1 } of [door, ...windows]) {
		const z = front + 0.012;
		for (const s of [-1, 1])
			trim(
				[0.11, y1 - y0 + 0.2, 0.06],
				[x + (s * (w + 0.1)) / 2, (y0 + y1) / 2, z],
			);
		trim([0.13, w + 0.42, 0.075], [x, y1 + 0.06, z + 0.006], alongX);
		if (y0 > floorY)
			trim([0.06, w + 0.44, 0.16], [x, y0 - 0.03, z + 0.05], alongX);
	}
	for (const { x, w, y0, y1 } of windows) {
		const z = front - 0.07;
		for (const s of [-1, 0, 1])
			trim(
				[0.045, y1 - y0, 0.04],
				[x + (s * (w - 0.045)) / 2, (y0 + y1) / 2, z],
			);
		for (const y of [y0 + 0.025, (y0 + y1) / 2 - 0.12, y1 - 0.025])
			trim([0.045, w, 0.04], [x, y, z], alongX);
		// Shutters stand open against the wall.
		for (const s of [-1, 1]) {
			const mid = x + s * (w / 2 + 0.36);
			for (let k = 0; k < 4; k++)
				trim(
					[0.118, y1 - y0 + 0.06, 0.028],
					[mid + (k - 1.5) * 0.122, (y0 + y1) / 2, front + 0.045],
				);
			for (const y of [y0 + 0.18, y1 - 0.18])
				trim([0.09, 0.46, 0.025], [mid, y, front + 0.072], alongX);
		}
	}
	// The door stands ajar, so a crew can get in.
	const leaf = 0.95;
	const ajar = 1.25;
	for (let k = 0; k < 6; k++) {
		const d = (k + 0.5) * (leaf / 6);
		trim(
			[leaf / 6 - 0.004, 2.0, 0.045],
			[
				-0.47 + d * Math.cos(ajar),
				floorY + 1.03,
				front - 0.12 - d * Math.sin(ajar),
			],
			(o) => {
				o.rotation.y = ajar;
			},
		);
	}
	// Floors.
	for (let x = -half + 0.1; x < half; x += 0.182)
		logs.add(
			[0.176, front - back - 0.2, 0.04],
			[x, floorY - 0.02, (front + back) / 2],
			(o) => {
				o.rotation.x = Math.PI / 2;
			},
			{ shade: 0.7 },
		);
	for (let z = front + 0.1; z < 2.6; z += 0.152)
		logs.add([0.146, 2 * half + 0.3, 0.045], [0, floorY - 0.025, z], lying, {
			shade: 0.8,
			round: 0.006,
		});
	// Porch frame, rail and steps.
	for (const x of posts) {
		logs.add([0.15, 2.05, 0.15], [x, floorY + 1.02, 2.4], undefined, {
			round: 0.016,
			shade: 0.85,
		});
		// A knee brace towards the beam.
		for (const s of x === posts[0] ? [1] : x === posts[3] ? [-1] : [-1, 1])
			logs.add(
				[0.08, 0.62, 0.08],
				[x + s * 0.24, 2.12, 2.4],
				(o) => {
					o.rotation.z = -s * 0.785;
				},
				{ round: 0.01, shade: 0.8 },
			);
		logs.add([0.1, 1.9, 0.12], [x, 2.62, 1.6], (o) => {
			o.rotation.x = Math.PI / 2 + 0.24;
		});
	}
	logs.add([0.17, 7.2, 0.17], [0, 2.44, 2.4], alongX, { round: 0.018 });
	for (const [a, b] of [
		[posts[0], posts[1]],
		[posts[2], posts[3]],
	]) {
		for (const y of [0.55, 1.2])
			logs.add([0.07, b - a, 0.06], [(a + b) / 2, y, 2.42], alongX, {
				round: 0.012,
				shade: 0.85,
			});
		for (let x = a + 0.2; x < b - 0.1; x += 0.15)
			logs.add([0.035, 0.62, 0.035], [x, 0.87, 2.42], undefined, {
				shade: 0.85,
			});
	}
	for (const [y, z] of [
		[0.22, 2.82],
		[0.1, 3.1],
	])
		logs.add([0.3, 1.9, 0.055], [0, y, z], lying, { round: 0.01, shade: 0.85 });
	// A bench under the right window.
	logs.add([0.34, 1.5, 0.05], [2.05, floorY + 0.45, 1.05], lying);
	for (const x of [1.45, 2.65])
		logs.add([0.06, 0.44, 0.3], [x, floorY + 0.22, 1.05]);
	const timber = logs.mesh(wood(scans.timber, "log", 0xd9c3a3));
	group.add(timber);

	// Roof of split shakes in overlapping rows, on a dark deck.
	const shakes = carpentry(0.55, rand);
	const show = 0.2;
	const cover = (
		length: number,
		wide: number,
		at: (x: number, down: number) => Vec,
		lean: number,
		flip = 1,
	) => {
		for (let down = length; down > 0.06; down -= show)
			for (let x = -wide; x < wide; ) {
				const w = 0.09 + 0.12 * rand();
				const long = 0.46 + 0.05 * rand();
				const [px, py, pz] = at(x + w / 2, down - long / 2 + 0.03 * rand());
				shakes.add(
					[w - 0.006, long, 0.014 + 0.012 * rand()],
					[px, py + 0.012 * rand(), pz],
					(o) => {
						// Each row lies on the one below it.
						o.rotation.set(
							-flip * (Math.PI / 2 - lean - 0.045 - 0.02 * rand()),
							flip < 0 ? Math.PI : 0,
							(rand() - 0.5) * 0.03,
						);
					},
					{ shade: 0.85, loose: 0.008 },
				);
				x += w;
			}
	};
	const run = Math.hypot(front - ridge.z, ridge.y - eaveY);
	cover(run + 0.28, half + 0.42, (x, d) => roofAt(x, d), slope);
	cover(run + 0.5, half + 0.42, (x, d) => roofAt(x, d, -1), slope, -1);
	const fall = Math.hypot(porch.front - porch.back, porch.y0 - porch.y1);
	const shallow = Math.atan2(porch.y0 - porch.y1, porch.front - porch.back);
	cover(fall, half + 0.42, (x, d) => porchAt(x, d / fall), shallow);
	// Ridge boards.
	for (const s of [-1, 1])
		shakes.add(
			[0.2, 2 * half + 0.9, 0.025],
			[0, ridge.y + 0.17, ridge.z + s * 0.085],
			(o) => {
				o.rotation.set(s * slope - (s * Math.PI) / 2 + Math.PI / 2, 0, 0);
				o.rotateZ(Math.PI / 2);
			},
			{ shade: 0.7 },
		);
	group.add(shakes.mesh(wood(scans.timber, "shake", 0x9d9488)));
	const deck = carpentry(0.9, rand);
	const boards = (size: [number, number, number], at: Vec, lean: number) =>
		deck.add(
			size,
			at,
			(o) => {
				o.rotation.set(lean, 0, 0);
			},
			{ shade: 0.6, loose: 0 },
		);
	for (const s of [1, -1] as const) {
		const [x, y, z] = roofAt(0, run / 2 + 0.1, s);
		boards(
			[2 * half + 0.76, 0.03, run + (s > 0 ? 0.26 : 0.46)],
			[x, y - 0.07, z],
			s * slope,
		);
	}
	{
		const [x, y, z] = porchAt(0, 0.5);
		boards([2 * half + 0.76, 0.03, fall - 0.04], [x, y - 0.065, z], shallow);
	}
	group.add(deck.mesh(wood(scans.timber, "deck", 0x8d7a62)));

	// Glass, with the dark of the room behind it.
	const glass = new T.MeshStandardMaterial({
		color: 0x0a0c0d,
		roughness: 0.2,
		metalness: 0,
		transparent: true,
		opacity: 0.34,
	});
	const panes = windows.map(({ x, w, y0, y1 }) => {
		const pane = new T.Mesh(new T.PlaneGeometry(w, y1 - y0), glass.clone());
		pane.position.set(x, (y0 + y1) / 2, front - 0.07);
		group.add(pane);
		return pane;
	});

	// Firewood under the left window, bark outside and pale at the cut.
	const round = new T.CylinderGeometry(1, 1, 1, 12, 1);
	const bark = wood(scans.bark, "bark", 0xb9a68f);
	const cut = wood(
		scans.timber,
		"cut",
		0xf0d2a2,
		"float rings=.5+.5*sin(90.*length(vMapUv-.5)+3.*mottles(vMapUv*7.));diffuseColor.rgb*=.82+.2*rings;",
	);
	const pieces: T.BufferGeometry[] = [];
	const turn = new T.Object3D();
	for (let row = 0; row < 5; row++)
		for (let k = 0; k < 13 - (row % 2); k++) {
			const r = 0.056 + 0.022 * rand();
			const g = round.clone();
			turn.position.set(
				-2.92 + 0.133 * k + (row % 2) * 0.066,
				floorY + 0.07 + row * 0.118,
				1.0 + 0.05 * rand(),
			);
			turn.rotation.set(Math.PI / 2, 6.28 * rand(), 0, "ZXY");
			turn.scale.set(r, 0.42 + 0.06 * rand(), r * (0.8 + 0.25 * rand()));
			turn.updateMatrix();
			const s = 0.75 + 0.4 * rand();
			g.setAttribute(
				"color",
				new T.BufferAttribute(
					new Float32Array(g.getAttribute("position").count * 3).fill(s),
					3,
				),
			);
			pieces.push(g.applyMatrix4(turn.matrix));
		}
	// Sides first, then all the cuts, so each has its own scan.
	const stack = mergeGeometries(
		pieces.map((g) => {
			g.clearGroups();
			return g;
		}),
	);
	const each = round.index!.count;
	const side = 12 * 6;
	stack.clearGroups();
	for (let i = 0; i < pieces.length; i++) {
		stack.addGroup(i * each, side, 0);
		stack.addGroup(i * each + side, each - side, 1);
	}
	const pile = new T.Mesh(stack, [bark, cut]);
	pile.castShadow = pile.receiveShadow = true;
	group.add(pile);

	// Field stones: the footing all round, and a chimney on the right gable.
	const kinds = stones.children.map((o) => {
		const { geometry, material } = o as T.Mesh;
		geometry.computeBoundingBox();
		return {
			geometry,
			material: material as T.MeshStandardMaterial,
			box: geometry.boundingBox!,
			set: [] as T.Matrix4[],
		};
	});
	const stone = (at: Vec, wide: number, tall = wide * 0.7) => {
		const kind = kinds[Math.floor(rand() * kinds.length)];
		const size = kind.box.getSize(new T.Vector3());
		const middle = kind.box.getCenter(new T.Vector3());
		turn.scale.set(wide / size.x, tall / size.y, (wide * 0.8) / size.z);
		turn.rotation.set(0, Math.floor(4 * rand()) * 1.57 + 0.3 * rand(), 0);
		turn.position
			.copy(middle)
			.multiply(turn.scale)
			.applyEuler(turn.rotation)
			.negate()
			.add(new T.Vector3(...at));
		turn.updateMatrix();
		kind.set.push(turn.matrix.clone());
	};
	for (const z of [front - 0.05, back + 0.05])
		for (let x = -half; x <= half; x += 0.3)
			stone([x + 0.08 * rand(), 0.12, z], 0.36 + 0.1 * rand(), 0.36);
	for (const x of [-half, half])
		for (let z = back; z <= 2.5; z += 0.3)
			stone([x, 0.12, z], 0.36 + 0.1 * rand(), 0.36);
	for (const x of posts) stone([x, 0.12, 2.42], 0.42, 0.34);
	// Mortar fills the chimney behind its stones.
	const mortar = new T.MeshStandardMaterial({
		map: scans.dirt.color,
		color: 0x8a857c,
		roughness: 1,
	});
	for (const [y0, y1, deep] of [
		[0, 2, 1.36],
		[1.9, 5.72, 0.96],
	]) {
		const core = new T.Mesh(new T.BoxGeometry(0.66, y1 - y0, deep), mortar);
		core.position.set(half + 0.52, (y0 + y1) / 2, ridge.z + 0.1);
		core.castShadow = core.receiveShadow = true;
		group.add(core);
	}
	for (let y = 0.12; y < 5.75; y += 0.185) {
		const wide = y < 2 ? 0.62 : 0.42;
		for (const [a, b] of [
			[-1, -1],
			[0, -1],
			[1, -1],
			[1, 0],
			[1, 1],
			[0, 1],
			[-1, 1],
			[-1, 0],
		])
			stone(
				[half + 0.52 + a * 0.27, y + 0.05 * rand(), ridge.z + 0.1 + b * wide],
				0.38 + 0.12 * rand(),
				0.23,
			);
	}
	for (const { geometry, material, set } of kinds) {
		const skin = material.clone();
		skin.roughness = 0.9;
		const mesh = new T.InstancedMesh(geometry, skin, set.length);
		for (const [i, m] of set.entries()) mesh.setMatrixAt(i, m);
		mesh.castShadow = mesh.receiveShadow = true;
		group.add(mesh);
	}
	group.updateMatrixWorld(true);
	return { group, panes, states, wet: uniforms.sheets };
}

/** What stops the water of a hose, without the small parts: the cabin, then ground
 * and lake around it. */
export function cabinSolids(
	land: (x: number, z: number) => number,
	shoreM: number,
) {
	const faces: number[] = [];
	const kinds: Solid[] = [];
	const quad = (kind: Solid, a: Vec, b: Vec, c: Vec, d: Vec) => {
		const open = Number(kind === "room");
		faces.push(...a, ...b, ...c, open, ...a, ...c, ...d, open);
		kinds.push(kind, kind);
	};
	const front_ = (
		kind: Solid,
		x0: number,
		x1: number,
		y0: number,
		y1: number,
		z: number,
	) => quad(kind, [x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
	const block = (
		x0: number,
		x1: number,
		y0: number,
		y1: number,
		z0: number,
		z1: number,
	) => {
		front_("wall", x0, x1, y0, y1, z1);
		front_("wall", x0, x1, y0, y1, z0);
		for (const x of [x0, x1])
			quad("wall", [x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]);
		quad("wall", [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]);
	};
	let from = -half;
	for (const { x, w, y0, y1 } of [windows[0], door, windows[1]]) {
		const [a, b] = [x - w / 2, x + w / 2];
		front_("wall", from, a, floorY, eaveY, front);
		if (y0 > floorY) front_("wall", a, b, floorY, y0, front);
		front_("room", a, b, y0, y1, front);
		front_("wall", a, b, y1, eaveY, front);
		from = b;
	}
	front_("wall", from, half, floorY, eaveY, front);
	front_("wall", -half, half, floorY, eaveY, back);
	for (const x of [-half, half]) {
		quad(
			"wall",
			[x, 0, back],
			[x, 0, front],
			[x, eaveY, front],
			[x, eaveY, back],
		);
		quad(
			"wall",
			[x, eaveY, back],
			[x, eaveY, front],
			[x, ridge.y, ridge.z],
			[x, ridge.y, ridge.z],
		);
	}
	const run = Math.hypot(front - ridge.z, ridge.y - eaveY);
	const wide = half + 0.42;
	for (const [side, long] of [
		[1, run + 0.28],
		[-1, run + 0.5],
	] as const)
		quad(
			"roof",
			roofAt(-wide, 0, side),
			roofAt(wide, 0, side),
			roofAt(wide, long, side),
			roofAt(-wide, long, side),
		);
	quad(
		"roof",
		porchAt(-wide, 0),
		porchAt(wide, 0),
		porchAt(wide, 1),
		porchAt(-wide, 1),
	);
	block(-3.6, 3.6, 2.35, 2.53, 2.31, 2.49);
	for (const x of posts)
		block(x - 0.075, x + 0.075, floorY, 2.36, 2.325, 2.475);
	block(-half - 0.15, half + 0.15, 0, floorY, front, 2.65);
	block(-2.98, -1.25, floorY, 0.98, 0.8, 1.26);
	block(half + 0.1, half + 0.95, 0, 5.72, ridge.z - 0.5, ridge.z + 0.7);
	const step = 2;
	const at = (x: number, z: number): Vec => [
		x,
		Math.max(land(x, z), shoreM),
		z,
	];
	for (let x = -26; x < 26; x += step)
		for (let z = -24; z < 12; z += step) {
			const corners = [
				at(x, z),
				at(x + step, z),
				at(x + step, z + step),
				at(x, z + step),
			] as const;
			quad(
				corners.every(([, y]) => y === shoreM) ? "lake" : "ground",
				...corners,
			);
		}
	return { faces, kinds };
}
