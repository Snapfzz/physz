import type { splash } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { extend } from "./surfaces.ts";

// Every committed lake sample leaves rings, a jet and spray read from the PhysZ
// splash table. Samples cover 10 m by 10 m and repeat every third of that, so
// the shown count can reach the real one. Nothing here feeds back into storage.
const seconds = 0.4,
	extent = 0.08,
	samples = 64,
	slots = 24,
	repeat = 10 / 3;
export const table = {
	diameterMm: 2,
	seconds,
	extentM: extent,
	times: 64,
	radii: 128,
};

const read = `attribute vec4 hit;uniform sampler2D heights;uniform float now;
float elevation(float r,float age){return texture2D(heights,vec2(r/${extent}*127./128.+.5/128.,age/${seconds}*63./64.+.5/64.)).r;}
float steep(float r,float age){return (elevation(r+.0006,age)-elevation(max(r-.0006,0.),age))/(r>.0006?.0012:r+.0006);}
// The repeat of this sample nearest to the point in front of the camera.
uniform vec2 focus;
vec2 nearby(vec2 p){return focus+mod(p-focus+${repeat / 2},${repeat})-${repeat / 2};}
float edge(vec2 p){vec2 d=abs(p-focus)/${repeat / 2};return 1.-smoothstep(.75,1.,max(d.x,d.y));}
`;

function instanced(source: T.BufferGeometry, hit: T.BufferAttribute) {
	const geometry = new T.InstancedBufferGeometry();
	geometry.index = source.index;
	for (const [name, data] of Object.entries(source.attributes))
		geometry.setAttribute(name, data);
	geometry.setAttribute("hit", hit);
	geometry.instanceCount = hit.count;
	return geometry;
}

export function rainSplashes(
	{ heights, spray }: Pick<ReturnType<typeof splash>, "heights" | "spray">,
	size = 1024,
) {
	const texture = (rows: Float64Array[], format: T.PixelFormat) => {
		const data = rows.flatMap((row) =>
			Array.from(row, (v) => T.DataUtils.toHalfFloat(v)),
		);
		const wide = data.length / rows.length / (format === T.RedFormat ? 1 : 2);
		const map = new T.DataTexture(
			new Uint16Array(data),
			wide,
			rows.length,
			format,
			T.HalfFloatType,
		);
		map.minFilter = map.magFilter = T.LinearFilter;
		map.needsUpdate = true;
		return map;
	};
	const uniforms = {
		heights: { value: texture(heights, T.RedFormat) },
		flight: { value: texture(spray, T.RGFormat) },
		now: { value: 0 },
		focus: { value: new T.Vector2() },
		level: { value: 0 },
		pixels: { value: 1 },
	};
	// x, z, impact time and position in the tick. An old time hides the slot.
	const hit = new T.InstancedBufferAttribute(
		new Float32Array(slots * samples * 4),
		4,
	);
	hit.setUsage(T.DynamicDrawUsage);

	// Slopes of all rings on one repeating patch. Blue holds the squared slope,
	// whose average survives where single rings are too small to see.
	const target = new T.WebGLRenderTarget(size, size, {
		type: T.HalfFloatType,
		depthBuffer: false,
		generateMipmaps: true,
		minFilter: T.LinearMipmapLinearFilter,
		wrapS: T.RepeatWrapping,
		wrapT: T.RepeatWrapping,
		anisotropy: 8,
	});
	const corners: number[] = [];
	for (const x of [-1, 0, 1])
		for (const y of [-1, 0, 1])
			for (const [a, b] of [
				[-1, -1],
				[1, -1],
				[1, 1],
				[-1, -1],
				[1, 1],
				[-1, 1],
			])
				corners.push(a, b, x, y);
	const packed = new T.InterleavedBuffer(new Float32Array(corners), 4);
	const quads = new T.BufferGeometry();
	quads.setAttribute(
		"position",
		new T.InterleavedBufferAttribute(packed, 2, 0),
	);
	quads.setAttribute("cell", new T.InterleavedBufferAttribute(packed, 2, 2));
	const rings = new T.Mesh(
		instanced(quads, hit),
		new T.ShaderMaterial({
			uniforms,
			depthTest: false,
			depthWrite: false,
			transparent: true,
			blending: T.CustomBlending,
			blendSrc: T.OneFactor,
			blendDst: T.OneFactor,
			vertexShader: `${read}attribute vec2 cell;varying vec3 local;
void main(){
local=vec3(position.xy,now-hit.z);
float live=step(0.,local.z)*step(local.z,${seconds});
gl_Position=vec4((fract(hit.xy/${repeat})+cell+live*position.xy*${extent / repeat})*2.-1.,0.,1.);}`,
			fragmentShader: `varying vec3 local;${read.replace("attribute vec4 hit;", "")}
void main(){
float d=length(local.xy);if(d>=1.)discard;
float fade=(1.-smoothstep(.8,1.,d))*(1.-smoothstep(.75,1.,local.z/${seconds}));
vec2 s=local.xy/max(d,1e-4)*clamp(steep(d*${extent},local.z),-1.5,1.5)*fade;
gl_FragColor=vec4(s,dot(s,s),1.);}`,
		}),
	);
	rings.frustumCulled = false;
	const patch = new T.Scene().add(rings);
	const flat = new T.Camera();

	// Swell and jet above the surface. The cavity itself shows in the slopes.
	const around = 10;
	const polar: number[] = [];
	const index: number[] = [];
	const radii = [0, 0.0012, 0.0024, 0.004, 0.006, 0.0085, 0.0115, 0.015];
	for (const [i, r] of radii.entries())
		for (let j = 0; j < around; j++) {
			polar.push(r, (j / around) * 2 * Math.PI, 0);
			if (!i) continue;
			const a = i * around + j,
				b = i * around + ((j + 1) % around);
			index.push(a - around, b, a, a - around, b - around, b);
		}
	const crown = new T.BufferGeometry();
	crown.setAttribute("position", new T.Float32BufferAttribute(polar, 3));
	crown.setAttribute("normal", new T.Float32BufferAttribute(polar, 3));
	crown.setIndex(index);
	const jets = new T.Mesh(
		instanced(crown, hit),
		extend(
			new T.MeshStandardMaterial({
				color: 0x9fb0b5,
				roughness: 0.05,
				transparent: true,
				opacity: 0.45,
				depthWrite: false,
			}),
			"jets",
			uniforms,
			[
				["common", `@\n${read}uniform float level;varying float lift;`],
				[
					"beginnormal_vertex",
					`float age=now-hit.z;vec2 way=vec2(cos(position.y),sin(position.y));
float live=step(0.,age)*step(age,${seconds});
vec3 objectNormal=normalize(vec3(-way*steep(position.x,age),1.)).xzy;`,
				],
				[
					"begin_vertex",
					`vec2 home=nearby(hit.xy);
lift=live*edge(home)*elevation(position.x,age);
vec3 transformed=vec3(home.x+way.x*position.x*live,level+lift,home.y+way.y*position.x*live);`,
				],
			],
			[
				["common", "@\nvarying float lift;"],
				["map_fragment", "diffuseColor.a*=smoothstep(.0002,.0012,lift);"],
			],
		),
	);
	const beads = new T.BufferGeometry();
	beads.setAttribute(
		"position",
		new T.Float32BufferAttribute(
			Array.from({ length: 5 }, (_, i) => [i, 0, 0]).flat(),
			3,
		),
	);
	const drops = new T.Points(
		instanced(beads, hit),
		new T.ShaderMaterial({
			uniforms,
			transparent: true,
			depthWrite: false,
			vertexShader: `${read}uniform sampler2D flight;uniform float level,pixels;varying float cover;
void main(){
vec3 odd=fract(sin(vec3(1.,2.,3.)*(hit.w*91.7+hit.x*3.1+position.x*17.3))*43758.5453);
// Beads leave the rim within 15 ms of each other.
float age=now-hit.z-.015*odd.x;
vec2 path=texture2D(flight,vec2(.5,age/${seconds}*63./64.+.5/64.)).rg;
float turn=6.2832*(position.x+odd.y)/5.;
vec2 home=nearby(hit.xy);
vec4 seen=viewMatrix*vec4(home.x+cos(turn)*path.x,level+path.y,home.y+sin(turn)*path.x,1.);
gl_Position=projectionMatrix*seen;
// 0.4 to 1.2 mm across. Below a pixel the bead dims instead of shrinking.
float wide=(.0004+.0008*odd.z)*pixels*projectionMatrix[1][1]/max(-seen.z,.05);
gl_PointSize=max(wide,1.4);
cover=step(0.,age)*step(age,${seconds})*step(0.,path.y)*edge(home)*min(1.,wide*wide/1.96+.12*wide);}`,
			fragmentShader:
				"varying float cover;void main(){vec2 p=gl_PointCoord*2.-1.;float d=dot(p,p);if(d>1.||cover<.01)discard;gl_FragColor=vec4(vec3(.72,.78,.82)*(.7+.5*max(0.,-p.y)),cover*.85);}",
		}),
	);
	const above = new T.Group().add(jets, drops);
	for (const layer of above.children) {
		layer.frustumCulled = false;
		layer.renderOrder = 3;
	}

	let last = Number.NEGATIVE_INFINITY;
	const ahead = new T.Vector3();
	return {
		hit,
		above,
		slopes: target.texture,
		repeat,
		seconds,
		/** Take one committed tick of arrivals and the drops it stands for. */
		add(rows: number[], equivalentDrops: number, hz: number) {
			const shown = equivalentDrops / (rows[1] * (10 / repeat) ** 2);
			for (let i = 0; i < rows[1]; i++) {
				const [, tick, , at, x, , z] = rows.slice(2 + 8 * i);
				const slot = (tick % slots) * samples + i;
				const born = (tick - 1) / hz + at;
				if (equivalentDrops) last = Math.max(last, born);
				// Golden-ratio order thins light rain evenly over the tick.
				const kept = (i * 0.618034) % 1 < shown;
				hit.setXYZW(slot, x, z, kept ? born : -1e3, i / samples);
			}
			hit.needsUpdate = true;
		},
		reset() {
			last = Number.NEGATIVE_INFINITY;
			for (let i = 0; i < hit.count; i++) hit.setZ(i, -1e3);
			hit.needsUpdate = true;
		},
		render(
			renderer: T.WebGLRenderer,
			camera: T.Camera,
			level: number,
			now: number,
		) {
			const wet = now - last < 2 * seconds;
			above.visible = wet;
			if (!wet) return;
			uniforms.now.value = now;
			uniforms.level.value = level;
			uniforms.pixels.value = renderer.getDrawingBufferSize(
				new T.Vector2(),
			).height;
			camera.getWorldDirection(ahead).setY(0).normalize();
			uniforms.focus.value.set(
				camera.position.x + ahead.x * 1.9,
				camera.position.z + ahead.z * 1.9,
			);
			renderer.setRenderTarget(target);
			renderer.render(patch, flat);
			renderer.setRenderTarget(null);
		},
	};
}
