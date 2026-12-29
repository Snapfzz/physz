import type { Forest } from "@snapfzz/physz/forest.js";
import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { Water } from "three/addons/objects/Water.js";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { boughs, type Species, type Tree } from "./boughs.ts";
import { arcGlsl, bursts } from "./burst.ts";
import { downpour } from "./downpour.ts";
import {
	broadleaves,
	conifers,
	crowd,
	firs,
	instances,
	pines,
	type Spot,
	saplings,
	turf,
	youngPines,
} from "./flora.ts";
import { foliage, leafAttributes, leafGlsl } from "./leaves.ts";
import { mists } from "./mist.ts";
import { file, model } from "./models.ts";
import { leafy, roof } from "./rain.ts";
import * as scan from "./scans.ts";
import { random } from "./stream.ts";
import {
	daylight,
	disc,
	extend,
	image,
	loadScans,
	noise as noiseCode,
	photograph,
	place,
	scanned,
} from "./surfaces.ts";
import { blown, winds } from "./sway.ts";

// Draws the forest that PhysZ publishes: its ground, water, soil in the water, stones
// and trees. Ferns, dead wood, pebbles, ripples, foam and the trees beyond the edge
// are drawn on top. The core does not know those, and nothing here writes to it.

/** Read a map of cells as a smooth surface: a cubic B-spline over the cells. */
const landGlsl = /* glsl */ `
uniform sampler2D still,live;uniform vec3 extent;uniform float time;
vec4 smoothly(sampler2D map,vec2 p){
p=p/extent.z-.5;vec2 f=fract(p),n=extent.xy/extent.z;p-=f;
vec2 g=1.-f,a=g*g*g/6.,b=(4.-6.*f*f+3.*f*f*f)/6.,d=f*f*f/6.,c=1.-a-b-d;
vec2 s=a+b,t=c+d,u=(p-.5+b/s)/n,v=(p+1.5+d/t)/n;
return (texture2D(map,u)*s.x+texture2D(map,vec2(v.x,u.y))*t.x)*s.y+(texture2D(map,vec2(u.x,v.y))*s.x+texture2D(map,v)*t.x)*t.y;}
`;
/** Ripples that the current carries along, and foam where it breaks. */
const rain = {
	/** Side of the sheet of rings, m, and drops along it in one life. */
	tile: 2.4,
	drops: 34,
	lifeS: 1.2,
};
/** Side of the square around the camera where every drop is drawn, m. */
const POOL_M = 5;
/** Side of the square ahead of the camera where the water parts around branches, m. */
const TRAIL_M = 24;
const streamGlsl = /* glsl */ `
uniform sampler2D waves,rings,near_;uniform float rain;uniform vec2 pool;
/** What water does to light, from Rust. Takes are per metre, those of soil per kg/m³. */
uniform vec3 waterTakes,waterColour,soilTakes,soilColour;uniform float soilHalf,sunPath,mirrors,bends_,wetKeeps;
/** Speeds at which ripples begin and are full, m/s. */
uniform vec2 ripples_;
/** Soil in the water, kg/m³. */
float silt;
// Each layer lies at its own angle and starts elsewhere on every beat, so the
// tile never lines up with itself. Two fading copies keep one steepness.
vec4 drift(vec2 p,vec2 v,float wide,float beat){
float a=time/beat,b=a+.5,w=abs(2.*fract(a)-1.),t=wide*7.;mat2 r=mat2(cos(t),sin(t),-sin(t),cos(t));
vec3 x=texture2D(waves,r*(p-v*(fract(a)-.5)*beat)/wide+fract(floor(a)*vec2(.754,.569))).xyz;
vec3 y=texture2D(waves,r*(p-v*(fract(b)-.5)*beat)/wide+fract(floor(b)*vec2(.569,.754)+.37)).xyz;
x=mix(x,y,w)/sqrt(w*w+(1.-w)*(1.-w));return vec4(x.xy*r,x.z,0.);}
vec2 carried(vec2 p,vec2 v,float wide,float beat){return drift(p,v,wide,beat).xy;}
// Rings of drops ride with the water. Close by they are the rings of the drops that
// one sees land. Further off two sheets of them cross.
vec2 pelted(vec2 p,vec2 v){
if(rain<=0.)return vec2(0.);
vec2 off=(p-pool)/${POOL_M.toFixed(1)};float here=smoothstep(.5,.4,length(off));
vec2 met=here>0.?texture2D(near_,off+.5).xy*here:vec2(0.);if(here>=1.)return met;
float a=time/2.4,b=a+.5,w=abs(2.*fract(a)-1.);mat2 r=mat2(.8,.6,-.6,.8);vec2 sum=vec2(0.);
for(int k=0;k<2;k++){float c=k==0?a:b,part=k==0?1.-w:w;
vec2 q=p-v*(fract(c)-.5)*2.4+fract(floor(c)*vec2(.754,.569)+float(k)*.31)*${rain.tile.toFixed(1)};
sum+=part*(texture2D(rings,q/${rain.tile.toFixed(1)}).xy+texture2D(rings,r*q/${(rain.tile * 1.17).toFixed(3)}+.4).xy*r);}
return met+(1.-here)*sum/sqrt(w*w+(1.-w)*(1.-w));}
// Slope of the surface.
vec2 stream(vec2 p,vec2 v,float stir){
float haste=smoothstep(ripples_.x,ripples_.y,length(v));
// Smooth tongues lie between rough patches. Both stay where the bed makes them.
float calm=smoothstep(-.5,.7,texture2D(waves,mat2(.8,.6,-.6,.8)*p/19.).z+.6*stir);
vec2 s=(carried(p,v,3.7,1.9)*(.012+.09*haste)+carried(p,v,1.3,1.1)*(.01+.12*haste)*mix(.35,1.,calm)
+carried(p,v*.9,.47,.6)*(.006+.12*haste+.1*stir*haste)*calm
// Waves that stand still over the stones below them.
+texture2D(waves,mat2(.6,-.8,.8,.6)*p/2.9).xy*mat2(.6,-.8,.8,.6)*.1*haste);
return s+pelted(p,v);}
// Share of foam where the water breaks this far.
float foamed(vec2 p,vec2 v,float broken){
if(broken<.02)return 0.;
float froth=.6*drift(p,v,1.7,1.3).z+.5*drift(p,v,.6,.7).z;
return smoothstep(2.1-1.6*broken,3.9-1.6*broken,froth);}
// Light under a stream that runs off leaf litter: tannin takes the blue first.
vec3 steep(vec3 c,float depth,vec3 w,float sun){
if(depth<=0.)return c;
float path=depth*(sunPath+1./max(.4,normalize(cameraPosition-w).y));
// Soil hides the bed and throws brown light back.
vec3 t=exp(-path*(waterTakes+silt*soilTakes));
return c*t+mix(waterColour,soilColour,silt/(silt+soilHalf))*(.35+.65*sun)*(1.-t);}
`;

/** What parts the water here: slope, eddies and foam. Many slopes in one place level off. */
const trailGlsl = /* glsl */ `
uniform sampler2D trail_;uniform vec3 trailAt;
vec4 aside_(vec2 p){vec2 q=(p-trailAt.xy)/trailAt.z;
vec4 t=texture2D(trail_,q+.5)*smoothstep(.5,.45,max(abs(q.x),abs(q.y)));t.xy/=1.+length(t.xy);return t;}
`;
/** The waves around a drop that landed some seconds ago, at a distance. Rust gives their
 * length and speed, and how the train widens and fades. */
const ringWaves = /* glsl */ `
uniform vec3 ringRuns,ringLasts;
float ringTrain(float r,float age){return (r-ringRuns.z*age)/(ringLasts.x+ringLasts.y*age);}
float ringed(float r,float age){float train=ringTrain(r,age);
return cos(ringRuns.x*r-ringRuns.y*age)*exp(-train*train-age/ringLasts.z)*sqrt(.02/max(r,.02))*smoothstep(0.,.006,r);}`;
/** A sheet of rings that repeats. Trains add up. */
const ringsGlsl = /* glsl */ `${ringWaves}
uniform float time,rain;varying vec2 at;${noiseCode}
void main(){
const float side=${(rain.tile / rain.drops).toFixed(3)},count=${rain.drops.toFixed(1)},life=${rain.lifeS.toFixed(1)};
vec2 p=at*count,own=floor(p),sum=vec2(0.);
for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
vec2 c=own+vec2(i,j),id=mod(c,count);float t=time/life+hash(id+3.7),beat=mod(floor(t),997.);
if(hash(id+beat*1.31+41.)>rain)continue;
vec2 d=(p-c-vec2(hash(id+beat*.73),hash(id.yx+beat*.91+17.)))*side;
float r=max(length(d),1e-4),age=fract(t)*life,big=.22+1.5*pow(hash(id-beat*.37+7.),4.);
sum+=d/r*ringed(r,age)*big*.54*smoothstep(.14,.1,r);}
gl_FragColor=vec4(sum,0.,1.);}`;

export async function gather(renderer: T.WebGLRenderer) {
	const [scans, day, light, rocks, woods, herbs, grass, blades] =
		await Promise.all([
			loadScans({
				litter: scan.litter,
				moss: scan.moss,
				pebbles: scan.pebbles,
				dirt: scan.dirt,
				bark: scan.bark,
				conifers: scan.conifers,
				mixed: scan.mixed,
				branches: scan.branches,
			}),
			photograph(renderer, { ...scan.alps, turn: 0.2 }),
			daylight(renderer, scan.monbach),
			model("asset:rocks.glb"),
			file("asset:woods.glb"),
			file("asset:herbs.glb"),
			model("asset:grass.glb"),
			image("asset:blades-alpha.webp", false, "from-image"),
		]);
	for (const plant of [...herbs.scene.children]) woods.scene.add(plant);
	return { scans, day, light, rocks, woods: woods.scene, grass, blades };
}

/** Grids around the camera, each three times as wide as the last. */
function rings(levels: number) {
	const half = 81,
		side = 2 * half + 1;
	const at = new Float32Array(levels * side * side * 3);
	const index = new Uint32Array(levels * (side - 1) ** 2 * 6);
	let i = 0,
		k = 0;
	for (let level = 0; level < levels; level++) {
		const first = i / 3;
		for (let z = -half; z <= half; z++)
			for (let x = -half; x <= half; x++) {
				at.set([x, level, z], i);
				i += 3;
			}
		for (let z = 0; z < side - 1; z++)
			for (let x = 0; x < side - 1; x++) {
				// The finer grid covers the middle, which moves by up to six cells.
				const inner = (v: number) => Math.abs(v + 0.5 - half) < half / 3 - 7;
				if (level && inner(x) && inner(z)) continue;
				const a = first + z * side + x;
				index.set([a, a + side, a + 1, a + 1, a + side, a + side + 1], k);
				k += 6;
			}
	}
	const g = new T.BufferGeometry();
	g.setAttribute("position", new T.BufferAttribute(at, 3));
	g.setIndex(new T.BufferAttribute(index.slice(0, k), 1));
	return g;
}
// Where a vertex of `rings` lies. A wider grid sinks where a finer one covers it.
const ringGlsl = /* glsl */ `
uniform vec3 focus;
vec2 spread(vec3 grid,out float under){
float cell=focus.z*pow(3.,grid.y),last=cell/3.;
vec2 home=floor(focus.xy/(6.*cell))*6.*cell;
vec2 p=home+grid.xz*cell;
vec2 near=abs(p-floor(focus.xy/(6.*last))*6.*last);
under=grid.y>.5&&max(near.x,near.y)<77.*last?1.:0.;
return p;}`;

const half = (
	values: ArrayLike<number>,
	into: Uint16Array<ArrayBuffer> = new Uint16Array(values.length),
) => {
	for (let i = 0; i < into.length; i++)
		into[i] = T.DataUtils.toHalfFloat(values[i]);
	return into;
};

export function woodland(
	{
		scans,
		day,
		light,
		rocks,
		woods,
		grass,
		blades,
	}: Awaited<ReturnType<typeof gather>>,
	scene: T.Scene,
	forest: Forest,
) {
	const {
		space: { cells, cellM },
		sight: { water: water_, ring, arc, throws, thrownM, parting },
	} = JSON.parse(forest.about()) as {
		space: { cells: [number, number]; cellM: number };
		/** What light and small water do. PhysZ gives it, nothing here changes it. */
		sight: {
			water: Record<string, number | number[]>;
			ring: Record<string, number>;
			arc: number[];
			throws: [number, number, number, number][];
			thrownM: { fine: number; coarse: number[]; puff: number[] };
			parting: { rows: number[][]; mostMps: number; bubblesS: number };
		};
	};
	const [columns, rows] = cells;
	const n = columns * rows;
	const [wide, long] = [columns * cellM, rows * cellM];
	const read = (name: string) => forest.field(name)!;

	let seed = 77;
	const rand = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const noise = new ImprovedNoise();
	const { smoothstep, clamp } = T.MathUtils;

	// The river as it begins: its middle and level in each row.
	let bed = read("ground");
	/** The bed that the water runs over, stones included. */
	let raised = read("bed");
	/** Of each stone: middle, radius, mass and turn. */
	let lies = read("stones"),
		lain = lies;
	const middle = new Float64Array(rows),
		level = new Float64Array(rows);
	{
		const flow = read("flow");
		for (let r = 0; r < rows; r++) {
			let sum = 0,
				from = 0,
				top = 0;
			for (let c = 0; c < columns; c++) {
				const i = r * columns + c;
				const w = flow[4 * i] > 0.1 ? flow[4 * i] : 0;
				sum += w;
				from += w * (c + 0.5) * cellM;
				top += w * (raised[i] + flow[4 * i]);
			}
			middle[r] = sum ? from / sum : middle[Math.max(0, r - 1)];
			level[r] = sum ? top / sum : level[Math.max(0, r - 1)];
		}
	}
	/** Level of the river in each row now. */
	const risen = level.slice(),
		tops = level.slice();
	const along = (list: Float64Array, z: number) => {
		// Glides from cell to cell. The camera follows it and must not step.
		const at = z / cellM - 0.5,
			first = Math.floor(at),
			row = (k: number) => list[clamp(first + k, 0, rows - 1)];
		let sum = T.MathUtils.lerp(row(-4), row(5), at - first);
		for (let k = -3; k <= 4; k++) sum += row(k);
		return sum / 9;
	};
	// Heights are kept over a plane down the valley, so 16 bits resolve a millimetre.
	const fall = (level[0] - level[rows - 1]) / long;
	const plane = (z: number) => level[rows - 1] + fall * (long - z);

	/** The same spline as `smoothly`, on this side. */
	const spline = (map: ArrayLike<number>, x: number, z: number) => {
		const weigh = (t: number) => {
			const g = 1 - t;
			return [
				(g * g * g) / 6,
				(4 - 6 * t * t + 3 * t ** 3) / 6,
				(4 - 6 * g * g + 3 * g ** 3) / 6,
				t ** 3 / 6,
			];
		};
		const [u, v] = [x / cellM - 0.5, z / cellM - 0.5];
		const [i, j] = [Math.floor(u), Math.floor(v)];
		const [a, b] = [weigh(u - i), weigh(v - j)];
		let sum = 0;
		for (let r = 0; r < 4; r++)
			for (let c = 0; c < 4; c++)
				sum +=
					a[c] *
					b[r] *
					(map[
						clamp(j + r - 1, 0, rows - 1) * columns +
							clamp(i + c - 1, 0, columns - 1)
					] -
						plane((clamp(j + r - 1, 0, rows - 1) + 0.5) * cellM));
		return sum + plane(z);
	};
	const height = (x: number, z: number) =>
		spline(bed, x, z) +
		0.07 * (mottles(x * 1.3, z * 1.3) - 0.5) +
		0.03 * (mottles(x * 6.1, z * 6.1) - 0.5);
	/** Height over the river beside it. */
	const above = (x: number, z: number) => height(x, z) - along(level, z);

	const map = () => {
		const made = new T.DataTexture(
			new Uint16Array(4 * n),
			columns,
			rows,
			T.RGBAFormat,
			T.HalfFloatType,
		);
		made.minFilter = made.magFilter = T.LinearFilter;
		return made;
	};
	const still = map();
	/** The water at the last tick and the one before. Each picture shows a mix, or
	 * water that moves fast would step ten times a second. */
	let live = map(),
		older = map();
	const stir = new Float32Array(n);
	/** Bubbles in the water of each cell, and how far its surface breaks. */
	const white = new Uint8Array(2 * n);
	const froth = () => {
		const made = new T.DataTexture(
			new Uint8Array(2 * n),
			columns,
			rows,
			T.RGFormat,
		);
		made.minFilter = made.magFilter = T.LinearFilter;
		made.unpackAlignment = 1;
		return made;
	};
	let foam = froth(),
		thinner = froth();
	const mixed = (type: T.TextureDataType, format: T.PixelFormat) =>
		new T.WebGLRenderTarget(columns, rows, {
			type,
			format,
			depthBuffer: false,
		});
	const waters = mixed(T.HalfFloatType, T.RGBAFormat),
		foams = mixed(T.UnsignedByteType, T.RGFormat);
	const mixer = new FullScreenQuad(
		new T.ShaderMaterial({
			uniforms: {
				a: { value: null },
				b: { value: null },
				part: { value: 1 },
			},
			vertexShader:
				"varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}",
			fragmentShader:
				"uniform sampler2D a,b;uniform float part;varying vec2 at;void main(){gl_FragColor=mix(texture2D(a,at),texture2D(b,at),part);}",
			depthTest: false,
		}),
	);
	/** What goes to `still` or `live` next. */
	const sent = new Float32Array(4 * n);
	const slopes = Float64Array.from({ length: rows }, (_, r) =>
		plane((r + 0.5) * cellM),
	);
	const surface = new Float32Array(n),
		before = new Float32Array(n),
		thick = new Float32Array(n),
		sides = [-1, 1, -columns, columns];
	const sheet = new T.WebGLRenderTarget(512, 512, {
		type: T.HalfFloatType,
		wrapS: T.RepeatWrapping,
		wrapT: T.RepeatWrapping,
		generateMipmaps: true,
		minFilter: T.LinearMipmapLinearFilter,
		anisotropy: 8,
		depthBuffer: false,
	});
	/** Slope of the water from the rings of the drops near the camera, summed. */
	const swell = new T.WebGLRenderTarget(1024, 1024, {
		type: T.HalfFloatType,
		generateMipmaps: true,
		minFilter: T.LinearMipmapLinearFilter,
		anisotropy: 8,
		depthBuffer: false,
	});
	/** Around what parts the water near the camera: slope of the water, foam and eddies. */
	const trail = swell.clone();
	const uniforms = {
		still: { value: still },
		live: { value: waters.texture },
		extent: { value: new T.Vector3(wide, long, cellM) },
		slant: { value: new T.Vector2(plane(0), -fall) },
		focus: { value: new T.Vector3(0, 0, 0.1) },
		time: { value: 0 },
		rain: { value: 0 },
		/** Drops over 2 mm that land on a square metre each second. */
		splashes: { value: 0 },
		sunlit: { value: 1 },
		waves: { value: ripples(random(9)) },
		rings: { value: sheet.texture },
		near_: { value: swell.texture },
		pool: { value: new T.Vector2() },
		waterTakes: { value: water_.takesPerM },
		waterColour: { value: water_.colour },
		soilTakes: { value: water_.soilTakesM2Kg },
		soilColour: { value: water_.soilColour },
		soilHalf: { value: water_.soilHalfKgM3 },
		sunPath: { value: water_.sunPath },
		mirrors: { value: water_.mirrors },
		bends_: { value: water_.bends },
		wetKeeps: { value: water_.wetKeeps },
		ripples_: { value: water_.ripplesMps },
		ringRuns: { value: [ring.wavesPerM, ring.turnsPerS, ring.trainMps] },
		ringLasts: { value: [ring.wideM, ring.widensMps, ring.fadesS] },
		arc: { value: arc },
		parting: { value: parting.rows.map((row) => new T.Vector4(...row)) },
		partMost: { value: parting.mostMps },
		bubblesS: { value: parting.bubblesS },
		trail_: { value: trail.texture },
		/** Middle and side of the square that it shows. */
		trailAt: { value: new T.Vector3(0, 0, TRAIL_M) },
	};
	const pond = new FullScreenQuad(
		new T.ShaderMaterial({
			uniforms: {
				time: uniforms.time,
				rain: uniforms.rain,
				ringRuns: uniforms.ringRuns,
				ringLasts: uniforms.ringLasts,
			},
			vertexShader:
				"varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}",
			fragmentShader: ringsGlsl,
		}),
	);
	const heightGlsl = `${landGlsl}uniform vec2 slant;
float plain(float z){return slant.x+slant.y*z;}`;
	const last = parting.rows.length - 1;
	const partedGlsl = `uniform vec4 parting[${last + 1}];uniform float partMost;
/** What a stream this fast does where something breaks its surface: how far limbs trail, how
 * high it piles up, how long the waves are that stand there, and how it foams. */
vec4 parted(float v){float i=min(v/partMost,1.)*${last}.;int a=int(min(i,${last - 1}.));return mix(parting[a],parting[a+1],i-float(a));}`;

	// Sun and sky. The lamp of the alpine day lights the wood, and the light under
	// real trees by the Monbach fills its shade.
	const { sun, sky } = day;
	// Last of the solid things, so that only the open sky costs.
	sky.renderOrder = 1;
	scene.add(sky);
	scene.environment = light.environment;
	const facing = (v: T.Vector3) => Math.atan2(v.z, v.x);
	const face = () => {
		scene.environmentRotation.y =
			light.turn - (facing(sun) - facing(light.sun));
	};
	face();
	const strength = Math.max(...day.irradiance.toArray());
	const sunlight = new T.Color(
		...day.irradiance.clone().divideScalar(strength).toArray(),
	);
	const fog = new T.FogExp2(0x98a3a0, 0.0016);
	const [clear, grey] = [fog.color.clone(), new T.Color(0.3, 0.33, 0.35)];
	scene.fog = fog;
	const key = new T.DirectionalLight(sunlight, strength);
	key.castShadow = true;
	key.shadow.mapSize.set(4096, 4096);
	key.shadow.bias = -0.0004;
	key.shadow.normalBias = 0.03;
	// Trees and stones at rest keep their shadows, so these are drawn on a change.
	key.shadow.autoUpdate = false;
	scene.add(key, key.target);
	const mist = mists(forest, uniforms, key, sun, fog.color);
	/** Beam and light of the sky against those of a clear spring noon. */
	let beam = 1,
		dome = 1,
		/** The same above the mist. */
		aloft = [1, 1];
	/** Beam and light of the sky in the photographs that light the scene, W/m². */
	const noon = [900, 155] as const;
	const breeze = new T.Vector2(),
		shone = new T.Vector3(),
		pale = key.color.clone();
	/** Follow the hour, the light and the mist of the forest. */
	const shine = (forest: Forest, soon: number) => {
		const up = forest.read("sunUp")!;
		// Shadows as long as the forest have no map to stand in.
		if (up > 0.02)
			sun
				.set(forest.read("sunEast")!, up, forest.read("sunSouth")!)
				.normalize();
		const [over, under, sky, below, ...tint] = forest.field("light")!;
		aloft = [over! / noon[0], sky! / noon[1]];
		beam = under! / noon[0];
		dome = below! / noon[1];
		key.color.copy(pale).multiply(new T.Color(...tint));
		breeze.set(forest.read("breezeEast")!, forest.read("breezeSouth")!);
		if (shone.distanceTo(sun) > 0.004) {
			shone.copy(sun);
			face();
			key.shadow.needsUpdate = true;
		}
		mist.take(forest, bed, soon);
	};

	// Ground
	const net = rings(4);
	const ground = new T.Mesh(
		net,
		extend(
			new T.MeshStandardMaterial(),
			"woodland",
			{
				...uniforms,
				...Object.fromEntries(
					(["litter", "moss", "pebbles", "dirt"] as const).flatMap((k) => [
						[`${k}C`, { value: scans[k].color }],
						[`${k}D`, { value: scans[k].detail }],
					]),
				),
			},
			[
				[
					"common",
					`@
varying vec3 at;varying vec3 upward;varying float brim,shore;
${noiseCode}${heightGlsl}${ringGlsl}
float rise(vec2 p){
vec2 out_=max(vec2(0.),max(-p,p-extent.xy));
return smoothly(still,p).x+plain(p.y)+.07*(mottles(p*1.3)-.5)+.03*(mottles(p*6.1)-.5)+.12*max(out_.x,0.);}`,
				],
				[
					"beginnormal_vertex",
					`float under;vec2 here=spread(position,under);
float gap=max(.08,focus.z*pow(3.,position.y));
float up_=rise(here);
upward=normalize(vec3(up_-rise(here+vec2(gap,0.)),gap,up_-rise(here+vec2(0.,gap))));
vec3 objectNormal=upward;`,
				],
				[
					"begin_vertex",
					`vec3 transformed=vec3(here.x,up_-under*(1.5+.2*focus.z*pow(3.,position.y)),here.y);
brim=smoothly(live,here).x+plain(here.y);shore=smoothly(still,here).y;`,
				],
				place[1],
			],
			[
				[
					"common",
					`@
varying vec3 at,upward;varying float brim,shore;uniform float sunlit;
uniform sampler2D litterC,litterD,mossC,mossD,pebblesC,pebblesD,dirtC,dirtD;
${noiseCode}${heightGlsl}${streamGlsl}${trailGlsl}
vec3 landD;float damp,depth;vec2 film;
void take(sampler2D C,sampler2D D,vec2 p,float w,inout vec3 c,inout vec3 d,inout float sum){
if(w<.01)return;
mat2 r=mat2(.8,.6,-.6,.8);vec2 q=r*p*.83+.37;float k=smoothstep(.42,.58,mottles(p*1.3));
vec3 one=mix(texture2D(C,p).rgb,texture2D(C,q).rgb,k),a=texture2D(D,p).rgb,b=texture2D(D,q).rgb;
vec3 e=vec3(mix(a.xy*2.-1.,(b.xy*2.-1.)*r,k),mix(a.b,b.b,k));
w=pow(w*(.35+min(1.,2.2*dot(one,vec3(.33)))),3.);c+=w*one;d+=w*e;sum+=w;}`,
				],
				[
					"map_fragment",
					`vec4 run=smoothly(live,at.xz),land=smoothly(still,at.xz);
silt=max(0.,run.w);depth=brim-at.y;
film=vec2(0.);vec2 p=at.xz;
if(depth>0.){film=stream(at.xz,run.yz,max(0.,land.z))+aside_(at.xz).xy;
// The surface bends the view of the bed.
p+=film*min(depth,.8)*bends_;}
float wander=mottles(p*.9+3.),fine=mottles(p*5.+8.);
float stony=smoothstep(.5,.16,shore+.5*(wander-.5)+.2*(fine-.5));
float steepness=1.-normalize(upward).y,raw=smoothstep(.15,.7,-land.z+.3*(fine-.5));stony*=1.-raw;
// host input: where moss is drawn along the water.
float mossy=(1.-stony)*smoothstep(.5,.62,.55*mottles(p*.33+11.)+.3*wander+.15*fine+.22*exp(-shore*shore/3.)-.5*steepness)*(1.-raw);
float bare_=(1.-stony)*(1.-mossy)*max(raw,smoothstep(.12,.32,steepness+.2*(fine-.5)));
vec3 c=vec3(0.),d=vec3(0.);float total=0.;
take(litterC,litterD,p/2.1,(1.-stony)*(1.-mossy)*(1.-bare_),c,d,total);
take(mossC,mossD,p/2.,mossy,c,d,total);
take(pebblesC,pebblesD,p/1.6,stony,c,d,total);
take(dirtC,dirtD,p/2.3,bare_,c,d,total);
c/=max(total,1e-5);landD=d/max(total,1e-5);
// Needles redden the litter. The stones of the bed carry a brown skin.
c*=mix(vec3(1.),vec3(.62,.47,.36)*mix(.75,1.3,fine),(1.-mossy)*(1.-stony));c*=mix(vec3(1.),vec3(.27,.4,.16),mossy);
c*=mix(vec3(1.),vec3(.66,.56,.45),stony);
c*=mix(.72,1.12,mottles(p*.21+5.));
// Seen from afar, herbs and hummocks too small to draw leave dark gaps.
c*=mix(1.,mix(.5,1.25,smoothstep(.28,.72,.6*mottles(p*1.7)+.4*fine)),(1.-stony)*smoothstep(9.,35.,length(vViewPosition)));
damp=max(land.w,smoothstep(.16,.0,at.y-brim-.05*fine));
c*=mix(1.,wetKeeps,damp);
diffuseColor.rgb=c;`,
				],
				[
					"roughnessmap_fragment",
					"float roughnessFactor=depth>0.?1.:mix(.86+.14*landD.b,.34+.3*mottles(at.xz*9.),damp*.85);",
				],
				[
					"normal_fragment_maps",
					`vec3 up=normalize(upward);up=normalize(up+vec3(landD.x,0.,landD.y)*1.2);
normal=normalize((viewMatrix*vec4(up,0.)).xyz);`,
				],
				[
					"aomap_fragment",
					// The hollows between leaves and pebbles see less of the sky.
					"float hollow=clamp(.45+1.3*dot(diffuseColor.rgb,vec3(.5))/max(.05,mix(1.,wetKeeps,damp)),.4,1.);reflectedLight.indirectDiffuse*=hollow;reflectedLight.indirectSpecular*=hollow;",
				],
				[
					"opaque_fragment",
					`if(depth>0.){vec2 e=vec2(.05,0.);
// Each point of the surface bends sunlight by a share of its slope. Where the
// bent rays meet on the bed, it is bright. Shade has no such light to gather, and
// the width of the sun blurs what the finest waves would draw.
vec2 v=run.yz;float gather_=(carried(at.xz+e,v,1.9,1.1).x-carried(at.xz-e,v,1.9,1.1).x+carried(at.xz+e.yx,v,1.9,1.1).y-carried(at.xz-e.yx,v,1.9,1.1).y)/(2.*e.x);
float swell=.04+.12*smoothstep(.1,1.5,length(v));
outgoingLight+=reflectedLight.directDiffuse*(clamp(.95/max(.3,abs(1.-bends_*min(depth,.5)*swell*gather_)),.75,1.9)-1.)*smoothstep(0.,.1,depth);}
outgoingLight=steep(outgoingLight,depth,at,sunlit);
@`,
				],
			],
		),
	);
	ground.frustumCulled = false;
	ground.receiveShadow = true;
	scene.add(ground);

	/** Anything that stands on the ground gets wet and dark under the river. */
	const damp = (material: T.MeshStandardMaterial, name: string, green = 0) =>
		extend(material, name, uniforms, place, [
			[
				"common",
				`@\nvarying vec3 at;uniform float sunlit;${noiseCode}${heightGlsl}${streamGlsl}`,
			],
			[
				"roughnessmap_fragment",
				`@
vec4 flood=texture2D(live,at.xz/extent.xy);silt=max(0.,flood.w);
float below=flood.x+plain(at.z)-at.y;
vec3 lie=inverseTransformDirection(normalize(vNormal),viewMatrix);
float grown=${green.toFixed(2)}*smoothstep(.35,.8,lie.y+.9*(mottles(at.xz*2.3+at.y)-.5)+.5*(mottles(at.xz*11.)-.5))*smoothstep(-.02,-.25,below);
diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.05,.062,.016)*(.3+1.2*mottles(at.xz*31.+at.y*17.)),grown);
float wetness=max(smoothstep(-.14,.0,below+.09*(mottle(at.xz*7.+at.y*5.)-.5)),.75*rain);
diffuseColor.rgb*=mix(1.,wetKeeps,wetness);
roughnessFactor=below>0.?1.:mix(max(roughnessFactor,.8),.25+.3*mottle(at.xz*19.+at.y*23.),wetness*(1.-.7*grown));`,
			],
			[
				"opaque_fragment",
				"outgoingLight=steep(outgoingLight,below,at,sunlit);\n@",
			],
		]);

	/** Let the river hide the part of a tree that stands in it. */
	const sunk = <M extends T.Material>(material: M) => {
		// Only the ground is smooth enough to show how soft the edge of a shadow is.
		Object.assign(material, { defines: { STANDARD: "", PLAIN_SHADOW: "" } });
		const { onBeforeCompile } = material;
		const key = material.customProgramCacheKey();
		material.customProgramCacheKey = () => key + "-sunk";
		material.onBeforeCompile = (shader, renderer) => {
			onBeforeCompile.call(material, shader, renderer);
			Object.assign(shader.uniforms, uniforms);
			shader.fragmentShader = shader.fragmentShader
				.replace(
					"void main() {",
					() =>
						`uniform float sunlit;${heightGlsl}${streamGlsl}\nvoid main() {`,
				)
				.replace(
					"#include <opaque_fragment>",
					() => `vec4 flood=texture2D(live,at.xz/extent.xy);silt=max(0.,flood.w);
outgoingLight=steep(outgoingLight,flood.x+plain(at.z)-at.y,at,sunlit);
#include <opaque_fragment>`,
				);
		};
		return material;
	};

	const wind = winds(forest, uniforms.time);
	const dummy = new T.Object3D();
	const skins = new Map<T.Material, T.Material>();
	/** Plants on the ground, and how far they give way to the wind against grass. */
	const plants: Record<string, number> = {
		fern: 0.5,
		bush: 0.12,
		shrub: 0.25,
		nettle: 0.5,
		celandine: 0.4,
		dandelion: 0.7,
	};
	/** Bend and twist of each leaf of the plants near the camera. */
	const shaken = {
		value: new T.DataTexture(
			new Float32Array(4),
			1,
			1,
			T.RGBAFormat,
			T.FloatType,
		),
	};
	const skin = (material: T.Material, name: string, green = 0) => {
		let made = skins.get(material);
		if (!made) {
			made = damp(material as T.MeshStandardMaterial, name + green, green);
			skins.set(material, made);
			// Fronds and twigs are stiffer than grass. How much is drawn.
			const soft = plants[name];
			if (soft)
				blown(
					made,
					{ ...wind.uniforms, shaken },
					`${leafGlsl}transformed+=inside(instanceMatrix,leans(instanceMatrix[3].xz,max(0.,position.y)*length(instanceMatrix[1].xyz),${soft.toFixed(2)}));`,
					leafAttributes,
				);
		}
		return made;
	};
	/** Fresh leaves of a wet valley, where a scan comes from a dry one. */
	const hues: Record<string, [number, number, number]> = {
		bush: [0.42, 0.62, 0.26],
		shrub: [0.7, 0.85, 0.5],
	};
	const crowds: ReturnType<typeof crowd>[] = [];
	const herd = (
		geometry: T.BufferGeometry,
		material: T.Material,
		most?: number,
		layer?: number,
	) => {
		const made = crowd(scene, geometry, material, 14, most, layer);
		crowds.push(made);
		return made;
	};
	/** The same for what the forest moves, so the ground does not carry it along. */
	const stray: typeof herd = (geometry, material) => {
		const made = crowd(scene, geometry, material, 14, 90, roof);
		strays.push(made);
		return made;
	};
	const strays: typeof crowds = [];
	const kinds = rocks.children.map((o) => {
		const { geometry, material } = o as T.Mesh;
		geometry.computeBoundingBox();
		const size = geometry.boundingBox!.getSize(new T.Vector3());
		geometry.boundingBox!.getCenter(dummy.position);
		geometry.translate(...dummy.position.negate().toArray());
		// The forest moves spheres. A flat scan becomes rounder, so that it touches
		// the ground where its sphere does.
		const round = new T.Vector3(
			...size.toArray().map((v) => 2.6 * v ** -0.3 * size.length() ** -0.7),
		);
		const set = crowd(
			scene,
			geometry,
			skin(material as T.Material, "rock", 0.8),
			14,
			500,
			roof,
		);
		return {
			round,
			half: size.clone().multiply(round).multiplyScalar(0.5),
			set,
		};
	});
	const stones = Array.from({ length: lies.length / 9 }, (_, i) => {
		const kind = kinds[Math.floor(rand() * kinds.length)];
		const at = kind.set.places.length;
		dummy.scale.copy(kind.round).multiplyScalar(lies[9 * i + 3]);
		kind.set.add(dummy, 0.75 + 0.4 * rand());
		return { ...kind, at };
	});
	/** Put the stones where they are at this `part` of the last tick. */
	/** Where the copies were last sorted by their distance. */
	const sorted = new T.Vector3(1e9, 0, 0);
	const settle = (part: number, all = false) => {
		let moved = false;
		for (const [i, { round, half, set, at }] of stones.entries()) {
			const k = 9 * i;
			if (
				!all &&
				lies[k] === lain[k] &&
				lies[k + 1] === lain[k + 1] &&
				lies[k + 2] === lain[k + 2]
			)
				continue;
			dummy.position.fromArray(lain, k).lerp(near.fromArray(lies, k), part);
			// One that creeps a millimetre does not need a new list and new shadows.
			// Nor does a pebble, or a stone out of sight.
			moved ||=
				near.distanceTo(wasAt.fromArray(lain, k)) > 2e-3 &&
				lies[k + 3]! > 0.06 &&
				near.distanceTo(sorted) < 40;
			dummy.quaternion
				.fromArray(lain, k + 5)
				.slerp(turned.fromArray(lies, k + 5), part);
			dummy.scale.copy(round).multiplyScalar(lies[k + 3]);
			// Lower a flat side to where the sphere touches the ground.
			near.set(0, 1, 0).applyQuaternion(turned.copy(dummy.quaternion).invert());
			const low = near.multiply(half).length();
			dummy.position.y -= Math.max(0, 0.9 - 0.9 * low) * lies[k + 3];
			dummy.updateMatrix();
			for (const [j, v] of dummy.matrix.elements.entries())
				set.places[at + j] = v;
		}
		return moved;
	};
	const near = new T.Vector3(),
		wasAt = new T.Vector3(),
		turned = new T.Quaternion();
	settle(1, true);
	/** Of each log: middle, way to its thin end, length and width. */
	let logs = read("wood"),
		were = logs;
	const timber: {
		set: ReturnType<typeof crowd>;
		at: number;
		size: T.Vector3;
		slim: boolean;
	}[] = [];
	const pose = new T.Matrix4();
	/** Put logs and branches where they are at this `part` of the last tick. */
	const drift = (part: number, all = false) => {
		let moved = false;
		if (!all && logs === were) return moved;
		for (const [i, { set, at, size, slim }] of timber.entries()) {
			const k = 8 * i;
			if (!all && [0, 1, 2, 3, 4, 5].every((j) => logs[k + j] === were[k + j]))
				continue;
			const [long, wide] = [logs[k + 6], logs[k + 7]];
			const way = new T.Vector3()
				.fromArray(were, k + 3)
				.lerp(near.fromArray(logs, k + 3), part)
				.normalize();
			const up = new T.Vector3(0, 1, 0).addScaledVector(way, -way.y);
			if (up.lengthSq() < 1e-4) up.set(1, 0, 0);
			up.normalize();
			near.crossVectors(way, up);
			// The scan of a bare log is as thick as the log. Others have stubs and twigs.
			const thick = slim ? wide / size.y : long / size.x;
			dummy.position
				.fromArray(were, k)
				.lerp(wasAt.fromArray(logs, k), part)
				.addScaledVector(up, -0.5 * wide - (slim ? 0 : 0.1 * thick * size.y));
			moved ||= dummy.position.distanceTo(sorted) < 60;
			pose
				.makeBasis(way, up, near)
				.scale(wasAt.set(long / size.x, thick, thick))
				.setPosition(dummy.position);
			for (const [j, v] of pose.elements.entries()) set.places[at + j] = v;
		}
		return moved;
	};
	// Cobbles in lengths of the river, so only the near ones are drawn.
	const cobble = damp(
		new T.MeshStandardMaterial({
			map: scans.pebbles.color,
			color: 0xc8b49c,
			roughness: 0.9,
		}),
		"cobble",
		0.35,
	);
	const lumps = [1, 2, 3].map((k) => lump(noise, k));
	/** Hidden when the camera is far away. */
	const solid: T.Object3D[] = [];
	// Beech leaves, folded along the middle and curled at the tip.
	const dry = damp(
		new T.MeshStandardMaterial({ side: T.DoubleSide, roughness: 0.8 }),
		"leaf",
	);
	const leafs = [0x5e4322, 0x74592f, 0x3f2d18].map((hue, k) => {
		const at: number[] = [],
			index: number[] = [];
		for (let i = 0; i <= 5; i++) {
			const t = i / 5,
				w = 0.55 * Math.sin(Math.PI * t ** 0.8) + 0.01;
			const y = (0.25 + 0.2 * k) * (t - 0.4) ** 2;
			at.push(t - 0.5, y + 0.12, -w, t - 0.5, y, 0, t - 0.5, y + 0.12, w);
			if (i) {
				const a = 3 * i;
				for (const b of [a, a + 1])
					index.push(b - 3, b - 2, b, b, b - 2, b + 1);
			}
		}
		const g = new T.BufferGeometry();
		g.setAttribute("position", new T.Float32BufferAttribute(at, 3));
		g.setIndex(index);
		g.computeVertexNormals();
		const paint = new T.Color(hue).toArray();
		g.setAttribute(
			"color",
			new T.Float32BufferAttribute(
				at.map((_, i) => paint[i % 3]),
				3,
			),
		);
		return g;
	});
	dry.vertexColors = true;
	const turfed = turf(grass, blades);
	blown(
		turfed.skin,
		wind.uniforms,
		"transformed+=inside(instanceMatrix,leans(instanceMatrix[3].xz,position.y*length(instanceMatrix[1].xyz)*lift,1.));",
	);
	const tufts = turfed.clumps.slice(0, 3);
	const small: { z: number; mesh: T.InstancedMesh }[] = [];
	const reach = 12;
	for (let from = 0; from < long; from += reach) {
		const sets = lumps.map((g) => instances(scene, g, cobble));
		for (let i = 0; i < 1500; i++) {
			const z = from + rand() * reach,
				x = along(middle, z) + (rand() + rand() - 1) * 8.5;
			const high = above(x, z);
			if (high > 0.4 || rand() < smoothstep(high, 0, 0.45)) continue;
			const r = 0.018 + 0.11 * rand() ** 4;
			dummy.position.set(x, height(x, z) + r * 0.12, z);
			dummy.rotation.set(0.5 * rand(), 6.283 * rand(), 0.5 * rand());
			dummy.scale.setScalar(r);
			sets[i % 3].add(dummy, 0.45 + 0.75 * rand());
		}
		const fallen = leafs.map((g) => instances(scene, g, dry));
		for (let i = 0; i < 11000; i++) {
			const z = from + rand() * reach,
				far = 3 + 13 * rand() ** 1.3,
				x = along(middle, z) + (rand() < 0.5 ? -far : far);
			if (above(x, z) < 0.12 + 0.3 * rand()) continue;
			// The wind leaves them in drifts.
			if (noise.noise(x * 0.5, z * 0.5, 41) < 0.5 * rand() - 0.25) continue;
			dummy.position.set(x, height(x, z) + 0.008 + 0.025 * rand(), z);
			dummy.rotation.set(0.9 * (rand() - 0.5), 6.283 * rand(), rand() - 0.5);
			dummy.scale.setScalar(0.028 + 0.03 * rand());
			fallen[i % 3].add(dummy, 0.35 + 0.9 * rand());
		}
		const green = tufts.map((g) => instances(scene, g, turfed.skin));
		for (let i = 0; i < 900; i++) {
			const z = from + rand() * reach,
				far = 3.5 + 9 * rand(),
				x = along(middle, z) + (rand() < 0.5 ? -far : far);
			if (above(x, z) < 0.3) continue;
			if (noise.noise(x * 0.3, z * 0.3, 53) < 0.25 * rand()) continue;
			dummy.position.set(x, height(x, z) - 0.01, z);
			dummy.rotation.set(0, 6.283 * rand(), 0);
			dummy.scale.setScalar(0.5 + 0.8 * rand());
			green[i % tufts.length].add(dummy, 0.45 + 0.3 * rand());
		}
		for (const set of [...sets, ...fallen, ...green]) {
			const mesh = set.build();
			mesh.layers.set(1);
			small.push({ z: from + reach / 2, mesh });
		}
	}

	// Dead wood and ferns
	const props = Object.fromEntries(
		[...Object.keys(plants), "log", "snag", "stump", "branch"].map((name) => {
			const parts = woods.getObjectByName(name)!.children as T.Mesh[];
			return [
				name,
				parts.map((part) => {
					const { material } = part;
					if (plants[name])
						Object.assign(material, {
							color: new T.Color(...(hues[name] ?? [1, 1, 1])),
							side: T.DoubleSide,
							alphaTest: 0.35,
							alphaToCoverage: true,
						});
					// The file has whole numbers, which hold nothing past a metre.
					const { position } = part.geometry.attributes;
					part.geometry.setAttribute(
						"position",
						new T.Float32BufferAttribute(
							Array.from({ length: 3 * position.count }, (_, i) =>
								position.getComponent(Math.floor(i / 3), i % 3),
							),
							3,
						),
					);
					part.updateMatrix();
					part.geometry.applyMatrix4(part.matrix);
					const loose = ["log", "snag", "branch"].includes(name);
					// The scans of branches lie along z.
					if (name === "branch") part.geometry.rotateY(Math.PI / 2);
					part.geometry.computeBoundingBox();
					const { min, max } = part.geometry.boundingBox!;
					// Each part stands on its own foot.
					part.geometry.translate(
						-(min.x + max.x) / 2,
						-min.y,
						-(min.z + max.z) / 2,
					);
					return {
						reach: Math.max(max.x - min.x, max.z - min.z),
						geometry: part.geometry,
						size: max.clone().sub(min),
						set: (loose ? stray : herd)(
							part.geometry,
							skin(material as T.Material, name, plants[name] ? 0 : 0.7),
							// Small herbs are lost in the grass before large ferns are.
							name in plants && name !== "fern" ? 110 : undefined,
							// Low herbs would stop the drops that splash around them.
							["bush", "nettle", "fern"].includes(name) ? leafy : undefined,
						),
					};
				}),
			];
		}),
	);
	/** Lay a prop so that it follows the ground under it. */
	const lay = (name: string, x: number, z: number, size: number, sink = 0) => {
		const list = props[name];
		const part = list[Math.floor(rand() * list.length)];
		const e = Math.max(0.3, 0.3 * part.reach * size);
		const up = new T.Vector3(
			height(x - e, z) - height(x + e, z),
			2 * e,
			height(x, z - e) - height(x, z + e),
		).normalize();
		dummy.position.set(x, height(x, z) - sink, z);
		dummy.quaternion
			.setFromUnitVectors(new T.Vector3(0, 1, 0), up)
			.multiply(
				new T.Quaternion().setFromAxisAngle(
					new T.Vector3(0, 1, 0),
					6.283 * rand(),
				),
			);
		dummy.scale.setScalar(size);
		part.set.add(dummy, 0.7 + 0.45 * rand());
	};
	const beside = (far: number) => {
		const z = rand() * long;
		return [along(middle, z) + (rand() < 0.5 ? -1 : 1) * far, z] as const;
	};
	const fern = (x: number, z: number) => {
		// Ferns stand in groups on damp ground.
		if (above(x, z) < 0.45) return;
		if (noise.noise(x * 0.16, z * 0.16, 31) < 0.02 + 0.3 * rand()) return;
		lay("fern", x, z, 0.8 + 0.8 * rand(), 0.02);
	};
	for (let i = 0; i < 5200; i++) fern(...beside(4 + 34 * rand() ** 1.6));
	/** Plants of a kind stand together, where `odds` is above zero. */
	const patch = (
		name: string,
		count: number,
		far: () => number,
		size: () => number,
		odds: (high: number, spot: number) => number,
	) => {
		const own = name.length * 13.7;
		for (let i = 0; i < count; i++) {
			const [x, z] = beside(far());
			const spot = noise.noise(x * 0.21, z * 0.21, own);
			const high = above(x, z);
			if (high > 0.3 && odds(high, spot) > rand())
				lay(name, x, z, size(), 0.01);
		}
	};
	// Celandine covers damp ground, nettles stand in the rich soil above it, dandelions
	// want the light of the open bank, and low shrubs the dry slope.
	patch(
		"celandine",
		16000,
		() => 3.5 + 22 * rand() ** 1.7,
		() => 0.8 + 0.7 * rand(),
		(high, spot) => (high < 2.5 ? 5 * spot + 0.1 : 0),
	);
	patch(
		"nettle",
		4000,
		() => 4 + 16 * rand(),
		() => 2 + 2.4 * rand(),
		(high, spot) => (high < 3 ? 6 * spot - 0.2 : 0),
	);
	patch(
		"dandelion",
		900,
		() => 3.5 + 6 * rand(),
		() => 0.8 + 0.6 * rand(),
		(_high, spot) => 0.35 + 2 * spot,
	);
	patch(
		"shrub",
		3200,
		() => 7 + 34 * rand(),
		() => 1 + 1.6 * rand(),
		(high, spot) => (high > 1.2 ? 4 * spot : 0),
	);
	patch(
		"bush",
		420,
		() => 4.5 + 26 * rand() ** 1.5,
		() => 1.2 + 2 * rand(),
		(_high, spot) => 0.3 + 2 * spot,
	);
	for (let i = 0; i < 60; i++)
		lay("stump", ...beside(6 + 30 * rand()), 0.7 + 0.6 * rand(), 0.12);
	// Logs and branches are bodies of the forest. Each gets a scan with its length along x.
	timber.push(
		...Array.from({ length: logs.length / 8 }, (_, i) => {
			const name =
				logs[8 * i + 6] < 2.4 ? "branch" : logs[8 * i + 6] < 4 ? "snag" : "log";
			const list = props[name];
			const { set, size } = list[Math.floor(rand() * list.length)];
			const at = set.places.length;
			set.add(dummy, 0.7 + 0.45 * rand());
			return { set, at, size, slim: name === "log" };
		}),
	);
	drift(1, true);

	// Wood: scanned firs as pictures, with a solid trunk where one can walk up to it.
	/** Of each tree: foot, height, width, lean, way and hold. */
	let grown = read("trees"),
		stood = grown;
	let stems: T.InstancedMesh;
	/** The two sheets of far pictures, and of each tree its sheet and its place there. */
	let sheets: { pictures: ReturnType<typeof conifers>; of: number[] }[] = [];
	const whose: [number, number][] = [];
	const sorts: Species[] = [];
	let roofing: ((renderer: T.WebGLRenderer) => void) | undefined;
	/** Each tree as it stands now, for the limbs of the near ones. */
	const poses: Tree[] = [];
	const spin: number[] = [];
	/** A tree near by moved, so its branches are out of place. */
	let stirred = false;
	const upright = new T.Vector3(0, 1, 0);
	/** Put the trees that `which` names where they are at a `part` of the last tick. */
	const plant = (part: number, which: (k: number) => boolean) => {
		for (let i = 0, k = 0; k < grown.length; i++, k += 10) {
			if (!which(k)) continue;
			const mix = (j: number) =>
				T.MathUtils.lerp(stood[k + j], grown[k + j], part);
			const [x, z, tall, width] = [mix(0), mix(2), grown[k + 3], grown[k + 4]];
			// The way of a stem that nearly stands may turn round between two ticks.
			const lean = (j: number) =>
				T.MathUtils.lerp(
					stood[k + 5] * stood[k + j],
					grown[k + 5] * grown[k + j],
					part,
				);
			near.set(lean(7), mix(6), lean(8)).normalize();
			const foot = new T.Vector3(
				x,
				grown[k + 9] ? height(x, z) - 0.1 : mix(1),
				z,
			);
			const [sheet, cell] = whose[i];
			sheets[sheet].pictures.stand(cell, foot, tall, near);
			poses[i] = {
				foot,
				stem: near.clone(),
				tall,
				width,
				species: sorts[i],
			};
			stirred ||= foot.distanceTo(sorted) < 80;
			dummy.position.copy(foot);
			dummy.quaternion
				.setFromUnitVectors(upright, near)
				.multiply(turned.setFromAxisAngle(upright, spin[i]));
			// The stem of a broadleaved tree bends, so it comes with its limbs.
			if (sorts[i] === "broad") dummy.scale.setScalar(0);
			else dummy.scale.set(width / 0.4, tall / 20, width / 0.4);
			dummy.updateMatrix();
			stems.setMatrixAt(i, dummy.matrix);
		}
		stems.instanceMatrix.needsUpdate = true;
	};
	const falls = (k: number) =>
		[0, 1, 2, 5, 7].some((j) => grown[k + j] !== stood[k + j]);
	{
		const spots: Spot[] = [];
		const grid = new Map<string, [number, number][]>();
		const crowded = (x: number, z: number, apart: number) => {
			const [i, j] = [Math.floor(x / 4), Math.floor(z / 4)];
			for (let a = -1; a < 2; a++)
				for (let b = -1; b < 2; b++)
					for (const [u, v] of grid.get(`${i + a},${j + b}`) ?? [])
						if (Math.hypot(u - x, v - z) < apart) return true;
			const cell = `${i},${j}`;
			grid.set(cell, [...(grid.get(cell) ?? []), [x, z]]);
			return false;
		};
		const trunk = new T.CylinderGeometry(0.15, 0.24, 9, 9, 7, true).translate(
			0,
			4.5,
			0,
		);
		const p = trunk.attributes.position;
		for (let i = 0; i < p.count; i++) {
			// The foot widens into its roots, so it gets most of the rows.
			const y = p.getY(i) ** 2 / 9,
				a = Math.atan2(p.getZ(i), p.getX(i));
			// host input: shape of roots at the foot of a stem.
			const wide = 1 + (0.9 + 0.5 * Math.sin(3 * a + 1)) * Math.exp(-y * 2.6);
			p.setXYZ(i, p.getX(i) * wide, y, p.getZ(i) * wide);
		}
		trunk.computeVertexNormals();
		const trunks = instances(
			scene,
			trunk,
			sunk(
				scanned(
					scans.bark,
					0.9,
					{ color: 0xc9c2b6, roughness: 1 },
					// Old bark is grey. Moss climbs the foot of the trunk.
					"diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.33))),diffuseColor.rgb,.55);float up=local.y;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.05,.07,.018),.75*smoothstep(2.6,.2,up+1.5*mottles(at.xz*5.+at.y*2.)));",
				),
			),
		);
		// They come in the order of the forest. A trunk of scale 1 belongs to 20 m.
		blown(
			trunks.material,
			wind.uniforms,
			"vec4 sways=swayed(float(gl_InstanceID));float up_=position.y/20.;transformed+=inside(instanceMatrix,vec3(sways.x,0.,sways.y)*up_*up_);",
		);
		/** What grows at a place: broad leaves by the river, pines on the dry slopes and
		 * firs between. Gives the picture of the scan that boughs.ts grows near by. */
		const grow = (i: number, x: number, z: number, tall: number) => {
			const off = Math.abs(x - along(middle, z)),
				dry = T.MathUtils.smoothstep(above(x, z), 3, 14);
			const patch = 0.5 + 0.5 * Math.sin(x * 0.09 + 2) * Math.sin(z * 0.07);
			const odds = rand();
			const kind: Species =
				tall < 8 && odds < (off < 16 ? 0.75 : 0.22)
					? "broad"
					: odds > 0.9 - 0.75 * dry * patch - 0.1 * patch
						? "pine"
						: "fir";
			sorts.push(kind);
			const young = tall < 10;
			if (kind === "broad") return broadleaves[i % 2];
			if (kind === "pine")
				return young ? youngPines[i % 3] : pines[4 * (i % 3) + (i % 4)];
			return young ? saplings[[0, 2, 4][i % 3]] : firs[4 * (i % 3) + (i % 4)];
		};
		// The trees that the forest knows come first, each as tall as it says.
		for (let k = 0; k < grown.length; k += 10) {
			const [x, , z, tall, width] = grown.subarray(k, k + 5);
			crowded(x, z, 0);
			const cell = grow(spots.length, x, z, tall);
			spots.push([x, z, cell, tall / cell[4]]);
			// The breast of the trunk below is 0.4 m wide.
			dummy.position.set(x, 0, z);
			dummy.scale.set(width / 0.4, tall / 20, width / 0.4);
			spin.push(6.283 * rand());
			trunks.add(dummy, 0.6 + 0.5 * rand());
		}
		const known = spots.length;
		// Others stand beyond its edge.
		for (let i = 0; i < 60000 && spots.length < 7000; i++) {
			const x = rand() * (wide + 160) - 80,
				z = rand() * (long + 200) - 120;
			if (x > 0 && x < wide && z > 0 && z < long) continue;
			const off = Math.abs(x - along(middle, z));
			if (off < 6.5 || above(x, z) < 0.5) continue;
			if (off < 11 && rand() < 0.5) continue;
			const young = rand() < 0.24;
			if (crowded(x, z, young ? 1.6 : 3.1)) continue;
			const size = young ? 0.15 + 0.5 * rand() : 0.95 + 0.55 * rand();
			const cell = grow(spots.length, x, z, (young ? 8 : 20) * size);
			spots.push([x, z, cell, size]);
		}
		// Those beyond the edge move with one of its trees that is about as tall.
		const heights = Array.from(
			{ length: known },
			(_, i) => grown[10 * i + 3] as number,
		);
		const whos = spots.map(([, , cell, size], i) => {
			if (i < known) return i;
			const off = (j: number) => Math.abs(heights[j] - size * cell[4]);
			return Array.from(
				{ length: 9 },
				(_, k) => (i * 61 + k * 997) % known,
			).reduce((a, b) => (off(b) < off(a) ? b : a));
		});
		sheets = [scans.conifers, scans.mixed].map((sheet, k) => {
			const of = [...spots.keys()].filter(
				(i) => (sorts[i] === "fir" ? 0 : 1) === k,
			);
			for (const [j, i] of of.entries()) whose[i] = [k, j];
			const pictures = conifers(
				sheet,
				wind.uniforms,
				of.map((i) => spots[i]),
				height,
				rand,
				of.map((i) => whos[i]),
			);
			// Under a closed roof needles are darker than those of the open valley.
			sunk(pictures.mesh.material).color.setRGB(0.61, 0.69, 0.47);
			scene.add(pictures.mesh);
			return { pictures, of };
		});
		stems = trunks.build();
		plant(1, () => true);
		// Leaves high up let the sun through in flecks. Only their shadow is drawn.
		// Their pattern is drawn once, as every new shadow asks for all of it.
		const gaps = new T.WebGLRenderTarget(1536, 2560, { depthBuffer: false });
		roofing = (renderer) => {
			const quad = new FullScreenQuad(
				new T.ShaderMaterial({
					uniforms,
					vertexShader: `varying vec2 at;void main(){at=vec2(uv.x*${(wide + 160).toFixed(3)}-80.,(1.-uv.y)*${(long + 200).toFixed(3)}-120.);gl_Position=vec4(position.xy,0.,1.);}`,
					fragmentShader: `varying vec2 at;${noiseCode}${heightGlsl}
void main(){float open=.5*mottles(at*.16+4.)+.3*mottles(at*.62)+.2*mottles(at*2.9);
gl_FragColor=vec4(vec3(clamp(.5+8.*(open-.54+.05*smoothstep(1.2,.2,smoothly(still,at).y)),0.,1.)),1.);}`,
				}),
			);
			renderer.setRenderTarget(gaps);
			quad.render(renderer);
			renderer.setRenderTarget(null);
			quad.dispose();
			roofing = undefined;
		};
		const roof = new T.PlaneGeometry(wide + 160, long + 200, 90, 90)
			.rotateX(-Math.PI / 2)
			.translate(wide / 2, 0, long / 2 - 20);
		const q = roof.attributes.position;
		for (let i = 0; i < q.count; i++)
			q.setY(i, height(q.getX(i), q.getZ(i)) + 9);
		const leaves = new T.Mesh(
			roof,
			new T.MeshBasicMaterial({
				colorWrite: false,
				depthWrite: false,
				shadowSide: T.DoubleSide,
			}),
		);
		leaves.castShadow = true;
		roof.setDrawRange(0, 0);
		leaves.onBeforeShadow = () => roof.setDrawRange(0, Infinity);
		leaves.onAfterShadow = () => roof.setDrawRange(0, 0);
		leaves.customDepthMaterial = extend(
			new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking }),
			"canopy",
			{ gaps: { value: gaps.texture } },
			[
				["common", "@\nvarying vec2 above;"],
				["begin_vertex", "@\nabove=vec2(uv.x,uv.y);"],
			],
			[
				["common", "@\nvarying vec2 above;uniform sampler2D gaps;"],
				["map_fragment", "if(texture2D(gaps,above).r>.5)discard;"],
			],
		);
		scene.add(leaves);
		solid.push(stems, leaves);
	}

	const limbs = boughs(
		scans.branches,
		height,
		{ ...uniforms, ...wind.uniforms },
		// The wind brings the time.
		`${heightGlsl.replace("uniform float time;", "")}${partedGlsl}`,
	);
	sunk(limbs.material);
	scene.add(limbs.group);

	// Water. The mirror lies in the slope of the valley, so one plane serves the river.
	const lake = new Water(net, {
		textureWidth: 512,
		textureHeight: 512,
		sunDirection: sun,
		sunColor: sunlight,
	});
	lake.rotation.x = -Math.PI / 2 + Math.atan(fall);
	lake.frustumCulled = false;
	// What it shows moves slowly, so every second picture has a new one.
	const reflect = lake.onBeforeRender;
	let turn = 0;
	lake.onBeforeRender = (...given) => {
		if (turn++ % 2 === 0) reflect.apply(lake, given);
	};
	const water = lake.material;
	Object.assign(water, {
		transparent: true,
		premultipliedAlpha: true,
		defines: { PLAIN_SHADOW: "" },
	});
	const mirror = water.uniforms.mirrorSampler.value as T.Texture;
	mirror.type = T.HalfFloatType;
	// Needles in the mirror are thinner than its pixels.
	mirror.renderTarget!.samples = 4;
	mirror.generateMipmaps = true;
	mirror.minFilter = T.LinearMipmapLinearFilter;
	water.uniforms.sunColor.value.multiplyScalar(strength);
	const haze = { value: new T.Vector4() };
	Object.assign(water.uniforms, uniforms, {
		haze,
		foam: { value: foams.texture },
	});
	water.vertexShader = `
varying vec4 worldPosition;varying float over;
${heightGlsl}${ringGlsl}
#include <common>
#include <shadowmap_pars_vertex>
void main(){
float under;vec2 here=spread(position,under);
worldPosition=vec4(here.x,smoothly(live,here).x+plain(here.y)-under*(1.+.2*focus.z*pow(3.,position.y)),here.y,1.);
over=worldPosition.y-smoothly(still,here).x-plain(here.y);
vec3 transformedNormal=(viewMatrix*vec4(0.,1.,0.,0.)).xyz;
gl_Position=projectionMatrix*viewMatrix*worldPosition;
#include <shadowmap_vertex>
}`;
	water.fragmentShader = `
uniform sampler2D mirrorSampler;uniform mat4 textureMatrix;uniform vec3 eye,sunColor,sunDirection;uniform vec4 haze;uniform float sunlit;uniform sampler2D foam;
varying vec4 worldPosition;varying float over;
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
${noiseCode}${heightGlsl}${streamGlsl}${trailGlsl}
float webs(vec2 p,float air){
vec2 q=p+.16*vec2(mottle(p*4.),mottle(p*4.+7.))+.04*vec2(mottle(p*17.),mottle(p*17.+3.));
float strings=1.-abs(2.*mottle(q*5.)-1.),fine=1.-abs(2.*mottle(q*13.+4.)-1.);
return smoothstep(1.25-.85*air,1.55-.5*air,.72*strings+.4*fine+.12*mottle(p*60.));}
void main(){
vec2 p=worldPosition.xz;vec4 run=smoothly(live,p);
if(over<-.3)discard;
vec3 view=eye-worldPosition.xyz;float range=length(view);view/=range;
vec4 parts=aside_(p);
vec2 slope=stream(p,run.yz,min(1.,max(0.,smoothly(still,p).z)+parts.b))+parts.xy;
vec3 n=normalize(vec3(-slope.x,1.,-slope.y));
float facing=max(dot(n,view),.0);
float f=mirrors+(1.-mirrors)*pow(1.-max(facing,.05),5.);
// The mirror shows the wood from below. Follow each reflected ray to the trees and
// look there. Waves finer than a pixel spread the rays along the view.
vec3 seen=vec3(0.);float sum=0.,spread_=.018+.1*smoothstep(4.,45.,range)*smoothstep(0.,1.2,length(run.yz))+.07*rain*smoothstep(2.,14.,range);
float soft=log2(spread_*250.);vec2 onward=normalize(view.xz+1e-5),aside=vec2(-onward.y,onward.x);
// A low ray ends on the bank, not on the trees behind it.
vec3 ahead=reflect(-view,normalize(vec3(-slope.x,1.,-slope.y)));ahead.y=max(ahead.y,.01);
float far=18.,was=0.,gap=1.;
for(int i=1;i<=6;i++){float t=.5*float(i*i);vec3 q=worldPosition.xyz+ahead*t;
float left=q.y-plain(q.z)-texture2D(still,q.xz/extent.xy).x;
if(left<0.){far=mix(was,t,gap/(gap-left));break;}was=t;gap=left;}
for(int i=-3;i<=3;i++){float k=float(i)/3.,w=1.-.75*k*k;
vec2 t=slope+(onward*k+aside*(fract(k*2.7+.5)-.5))*spread_;
vec3 ray=reflect(-view,normalize(vec3(-t.x,1.,-t.y)));ray.y=max(ray.y,.01);
vec4 to=textureMatrix*vec4(worldPosition.xyz+ray*far,1.);
// Rays that leave the picture get the blurred light of its border.
vec2 q=to.xy/max(to.w,.01),c=clamp(q,.02,.98);
vec3 got=textureLod(mirrorSampler,c,min(6.,soft+24.*length(q-c))).rgb;
// One broken texel at the outline of a tree would blacken a whole block of the
// blurred copies, so look at the sharp one there.
if(!(min(got.r,min(got.g,got.b))>=0.))got=textureLod(mirrorSampler,c,0.).rgb;
seen+=w*clamp(got,0.,6.);sum+=w;}
seen/=sum;
// The mirror cannot see under the edge of a bank this near: wet stones, dark.
seen=mix(vec3(.045,.04,.032)*(.5+.5*sunlit),seen,smoothstep(1.,5.,far));
float lit=sunlit*getShadowMask();
vec3 h=normalize(view+sunDirection);float a=.006+.0001*range,c=dot(n,h);
float g=a/(3.14159*pow(c*c*(a-1.)+1.,2.));
vec3 glint=sunColor*lit*g*.25*(mirrors+(1.-mirrors)*pow(1.-max(dot(view,h),0.),5.));
// The film thins out to nothing at its edge.
float edge=smoothstep(0.,.02,over);
gl_FragColor=vec4(seen*f+min(glint,vec3(8.)),f)*edge;
// Broken water: a milky body of small bubbles, and on it foam that the stream pulls
// into webs. As it thins, the body goes first and strings are left.
vec2 breaks=texture2D(foam,p/extent.xy).rg;
float air=max(foamed(p,run.yz,min(2.,breaks.g*1.3+parts.a))*.8,breaks.r)*smoothstep(.04,.2,over);
if(air>.01){
air*=.55+.9*mottles(p*1.7);
float beat=fract(time/1.6),other=fract(beat+.5);
float web=mix(webs(p-run.yz*(beat-.5)*1.6,air),webs(p-run.yz*(other-.5)*1.6+9.,air),abs(2.*beat-1.));
float body=smoothstep(.25,1.1,air),white=clamp(body*.55+web*(.35+.5*body),0.,.92);
vec3 froth=sunColor*lit*.2*max(dot(n,sunDirection),0.)+vec3(.2,.22,.215)*(.5+.5*sunlit);
gl_FragColor=mix(gl_FragColor,vec4(froth*mix(.62,1.,web),1.),white);}
gl_FragColor.rgb=mix(haze.rgb*gl_FragColor.a,gl_FragColor.rgb,exp(-haze.a*range));
}`;
	scene.add(lake);

	const drops = downpour(
		forest,
		uniforms.time,
		wind.uniforms.acres,
		fog.color,
		`${noiseCode}${heightGlsl}
float wet(vec2 p){return smoothly(live,p).x-smoothly(still,p).x;}
float floor_(vec2 p){return max(smoothly(live,p).x,smoothly(still,p).x+.07*(mottles(p*1.3)-.5)+.03*(mottles(p*6.1)-.5))+plain(p.y);}`,
		uniforms,
	);
	const leaves = foliage(
		Object.keys(plants).flatMap((name) => props[name]!),
		shaken,
		JSON.parse(forest.about()).space.seed,
	);
	/** The forest that the leaves read. */
	let here = forest;
	const { jets, circles } = spikes(uniforms, heightGlsl);
	const pooled = new T.Scene().add(circles);
	const wakes = wake(uniforms, `${heightGlsl}${partedGlsl}`);
	const parted = new T.Scene().add(wakes.mesh);
	scene.add(drops.group, jets);
	const spray = bursts({
		sunColor: water.uniforms.sunColor as T.IUniform<T.Color>,
		sunlit: uniforms.sunlit as T.IUniform<number>,
		arc: uniforms.arc,
		throws: { value: throws.map((row) => new T.Vector4(...row)) },
		fine: { value: thrownM.fine },
		coarse: { value: thrownM.coarse },
		puffs: { value: thrownM.puff },
	});
	scene.add(spray.mesh);
	// More ferns in the wood behind. They come last, so all else keeps its place.
	for (let i = 0; i < 6000; i++) fern(rand() * wide, rand() * long);
	const target = new T.Vector3();
	/** Soil comes and goes by less than this all along the river. */
	const SHIFT_M = 5e-3;
	/** What stands on the ground sinks or rises with it, where it changed. */
	const follow = (was: Float32Array) => {
		const change = bed.map((v, i) => v - was[i]!);
		const moved = new Uint8Array(n);
		for (let i = 2 * columns + 2; i < n - 2 * columns - 2; i++)
			if (Math.abs(change[i]!) > SHIFT_M)
				for (let a = -2; a < 3; a++)
					for (let b = -2; b < 3; b++) moved[i + a * columns + b] = 1;
		const there = (x: number, z: number) =>
			moved[Math.floor(z / cellM) * columns + Math.floor(x / cellM)];
		const sink = (to: { length: number; [at: number]: number }) => {
			let any = false;
			for (let i = 0; i < to.length; i += 16) {
				const [x, z] = [to[i + 12]!, to[i + 14]!];
				if (!there(x, z)) continue;
				any = true;
				to[i + 13]! += spline(change, x, z);
			}
			return any;
		};
		for (const { places } of crowds) if (sink(places)) sorted.x = 1e9;
		// More than a hundred thousand small things lie in strips across the valley.
		const strips = new Set<number>();
		for (let i = 0; i < n; i++)
			if (moved[i])
				strips.add(Math.floor((Math.floor(i / columns) * cellM) / reach));
		for (const { z, mesh } of small)
			if (strips.has(Math.floor(z / reach)) && sink(mesh.instanceMatrix.array))
				mesh.instanceMatrix.needsUpdate = true;
		plant(1, (k) => there(grown[k], grown[k + 2]) > 0);
	};
	/** The ground as the page last drew it, and as it was in the beginning. */
	const drawn = bed.slice();
	const first = bed;
	/** Where the trees were last sorted by their distance. */
	const ranked = new T.Vector3(1e9, 0, 0);
	/** Where the branches of the near trees were last put up. */
	const leafed = new T.Vector3(1e9, 0, 0);
	let stale = 9,
		laid = 0,
		lately = 0,
		rolls = false,
		/** A shadow is out of date, and when the shadows were last drawn. */
		due = false,
		drawnAt = -1,
		/** When the places where branches part the water were last sought. */
		partedAt = -1,
		/** The last picture of parted water shows some. */
		trails = false,
		seenAt = 0,
		/** Second of the forest at which the air is looked at again. */
		aired = 0,
		standing = grown.length / 10;
	const river = (z: number) => [along(middle, z), along(risen, z)] as const;
	return {
		uniforms,
		key,
		fog,
		sky,
		height,
		size: [wide, long] as const,
		/** The stone that a ray meets first, as its place in the list. */
		pick(from: T.Vector3, along: T.Vector3) {
			let best = Number.POSITIVE_INFINITY,
				found = -1;
			for (let i = 0; i < lies.length; i += 9) {
				near.fromArray(lies, i).sub(from);
				const ahead = near.dot(along),
					r = lies[i + 3];
				const inside = r * r - near.lengthSq() + ahead * ahead;
				if (inside < 0 || ahead - Math.sqrt(inside) > best) continue;
				const at = ahead - Math.sqrt(inside);
				near.copy(along).multiplyScalar(at).add(from);
				if (at < 0 || near.y < height(near.x, near.z) - 0.05) continue;
				best = at;
				found = i;
			}
			return found < 0
				? null
				: { stone: lies.slice(found, found + 9), far: best };
		},
		/** What a line meets first: a stone, wood that lies, a standing tree, a plant, the water or the ground. */
		touch(from: T.Vector3, along: T.Vector3) {
			const hit = this.pick(from, along);
			let far = hit?.far ?? 90,
				tree = -1,
				log: T.Vector3 | undefined;
			const ray = new T.Ray(from, along);
			const lying = (one: T.Vector3, other: T.Vector3, wide: number) => {
				const [on, at] = [new T.Vector3(), new T.Vector3()];
				const off = Math.sqrt(ray.distanceSqToSegment(one, other, on, at));
				const ahead = on.distanceTo(from);
				if (ahead > far || off > Math.max(0.6 * wide, 0.008 * ahead)) return;
				far = ahead;
				log = at;
			};
			for (let k = 0; k < logs.length; k += 8) {
				const [middle, way] = [0, 3].map((j) =>
					new T.Vector3().fromArray(logs, k + j),
				);
				way.multiplyScalar(0.5 * logs[k + 6]);
				lying(middle.clone().sub(way), middle.add(way), logs[k + 7]);
			}
			for (const [i, { foot, stem, tall, width }] of poses.entries())
				if (!grown[10 * i + 9])
					lying(foot, stem.clone().multiplyScalar(tall).add(foot), width);
			for (const [i, { foot, stem, tall, width }] of poses.entries()) {
				if (!grown[10 * i + 9]) continue;
				near.subVectors(foot, from);
				// Where the line passes the stem most closely, seen from above.
				const flat = along.x ** 2 + along.z ** 2;
				const at = (near.x * along.x + near.z * along.z) / flat;
				if (!(at > 0 && at < far)) continue;
				const up = from.y + at * along.y - foot.y;
				const off = Math.hypot(
					near.x + stem.x * up - at * along.x,
					near.z + stem.z * up - at * along.z,
				);
				if (up < 0 || up > tall || off > Math.max(0.6 * width, 0.006 * at))
					continue;
				far = at;
				tree = i;
			}
			let plant: { x: number; z: number } | undefined;
			for (const name of Object.keys(plants))
				for (const { size, set } of props[name])
					for (let k = 0; k < set.places.length; k += 16) {
						// A ball in the middle of its leaves.
						const big = Math.hypot(...set.places.slice(k, k + 3));
						near.fromArray(set.places, k + 12).sub(from);
						near.y += 0.5 * size.y * big;
						const at = near.dot(along);
						if (!(at > 0 && at < far)) continue;
						const wide = 0.35 * Math.max(size.x, size.y, size.z) * big;
						if (near.lengthSq() - at * at > wide * wide) continue;
						far = at;
						plant = { x: set.places[k + 12], z: set.places[k + 14] };
					}
			for (let at = 0.2; at < far; at += 0.05 + 0.01 * at) {
				const [x, y, z] = near.copy(along).multiplyScalar(at).add(from);
				if (x < 0 || z < 0 || x > wide || z > long) continue;
				const wet = river(z)[1];
				if (y > Math.max(height(x, z), wet)) continue;
				return { kind: wet > height(x, z) ? "water" : "ground", x, z } as const;
			}
			if (plant) return { kind: "plant", ...plant } as const;
			if (log && tree < 0) return { kind: "wood", x: log.x, z: log.z } as const;
			if (tree >= 0) {
				const { x, z } = poses[tree].foot;
				return { kind: "tree", x, z } as const;
			}
			return hit ? ({ kind: "stone", stone: hit.stone } as const) : null;
		},
		/** The stone nearest to a place. */
		beside(at: T.Vector3) {
			let best = 0;
			const far = (i: number) =>
				Math.hypot(lies[i] - at.x, lies[i + 2] - at.z) - lies[i + 3];
			for (let i = 9; i < lies.length; i += 9) if (far(i) < far(best)) best = i;
			return lies.slice(best, best + 9);
		},
		/** Place of the standing grown tree nearest to a place, if one is near. */
		tree(at: T.Vector3) {
			const far = (k: number) =>
				Math.hypot(grown[k] - at.x, grown[k + 2] - at.z);
			let best = -1;
			for (let k = 0; k < grown.length; k += 10)
				if (
					grown[k + 9] &&
					grown[k + 3] > 10 &&
					(best < 0 || far(k) < far(best))
				)
					best = k;
			return best < 0 || far(best) > 25 ? null : [grown[best], grown[best + 2]];
		},
		river,
		mist: mist.mesh,
		/** How much an eye opens for the light of this moment. */
		opens: () => Math.min(8, (1.5 / (0.05 + 0.6 * dome + 0.9 * beam)) ** 0.8),
		/** Take what the forest publishes at this tick, which may be again after an act.
		 * Water falls into a `hole` before it leaps. */
		take(forest: Forest, dug = false, hole = dug) {
			here = forest;
			lain = lies;
			if (dug || forest.read("time")! >= aired) {
				shine(forest, dug ? 1 : 0.25);
				aired = Math.floor(forest.read("time")!) + 1;
			}
			uniforms.splashes.value = forest.read("splashes")!;
			wind.take(forest);
			drops.take(forest);
			if (dug) key.shadow.needsUpdate = true;
			if (dug || forest.read("stonesMoving")) {
				lies = forest.field("stones")!;
				raised = forest.field("bed")!;
				if (lain.length !== lies.length) lain = lies;
				rolls = true;
			}
			were = logs;
			if (dug || forest.read("woodMoving")) logs = forest.field("wood")!;
			if (dug) were = logs;
			if (dug) drift(1, true);
			const upright = forest.read("treesStanding")!;
			if (dug || forest.read("treesFalling") || upright !== standing) {
				// Once more after the last one came to lie.
				standing = forest.read("treesFalling") ? -1 : upright;
				// No picture may come between two ticks.
				plant(1, falls);
				stood = grown;
				grown = forest.field("trees")!;
				if (dug) plant(1, falls);
			} else if (stood !== grown) {
				plant(1, falls);
				stood = grown;
			}
			if (dug) stood = grown;
			const flow = forest.field("flow")!;
			const froth = forest.field("foam")!,
				breaks = forest.field("broken")!;
			// The ground follows at most twice a second, and without stones under way
			// only every two seconds of the forest.
			const now = forest.read("time")!;
			if (dug || !still.version || (++stale > 4 && (rolls || now > laid + 2))) {
				stale = 0;
				rolls = false;
				laid = now;
				for (let i = 0; i < n; i++)
					stir[i] = Math.min(1, 2 * froth[2 * i + 1]!);
				bed = forest.field("ground")!;
				if (bed.some((v, i) => Math.abs(v - drawn[i]!) > 0.02)) {
					follow(drawn);
					key.shadow.needsUpdate = true;
					// Small changes add up until they count.
					for (let i = 0; i < n; i++)
						if (Math.abs(bed[i]! - drawn[i]!) > SHIFT_M) drawn[i] = bed[i]!;
				}
				const wet = forest.field("damp")!;
				for (let r = 0, i = 0; r < rows; r++) {
					const river = along(level, (r + 0.5) * cellM);
					for (let c = 0; c < columns; c++, i++) {
						sent[4 * i] = bed[i] - slopes[r];
						sent[4 * i + 1] = bed[i] - river;
						// Below zero where soil came or went, so moss and litter are gone.
						sent[4 * i + 2] =
							stir[i] || -Math.min(1, Math.abs(bed[i] - first[i]) * 8);
						sent[4 * i + 3] = wet[i]!;
					}
				}
				half(sent, still.image.data as Uint16Array<ArrayBuffer>);
				still.needsUpdate = true;
			}
			const broken = forest.field("spray")!;
			if (now < lately) {
				spray.clear();
			}
			for (let i = 0; i < n; i++) {
				const [high, air] = [broken[2 * i]!, broken[2 * i + 1]!];
				white[2 * i] = 255 * froth[2 * i]!;
				white[2 * i + 1] = (255 / 1.3) * breaks[i]!;
				if (!high) continue;
				const [x, z] = [(i % columns) + 0.5, Math.floor(i / columns) + 0.5];
				near.set(x * cellM, 0, z * cellM);
				const { x: east, y: south } = uniforms.focus.value;
				if (Math.hypot(near.x - east, near.z - south) > 45) continue;
				const top = raised[i]! + flow[4 * i]!;
				// The water over a new hole falls before it comes up.
				spray.add(
					[near.x, top, near.z],
					cellM,
					high,
					air,
					now + (hole ? air / 2 : 0),
				);
			}
			// An act changes the water of this tick, so the one before it stays.
			if (!dug) {
				[live, older] = [older, live];
				[foam, thinner] = [thinner, foam];
			}
			foam.image.data!.set(white);
			foam.needsUpdate = true;
			const cloud = forest.field("silt")!;
			// The surface goes on for three cells under dry ground, so the banks cut it.
			const dry = -1e3;
			for (let i = 0; i < n; i++) {
				const h = flow[4 * i],
					stone = raised[i] - bed[i];
				// Water on top of a boulder is not the river around it.
				surface[i] = h > 0.015 && h > stone ? raised[i] + h : dry;
			}
			for (let turn = 0; turn < 3; turn++) {
				before.set(surface);
				thick.set(cloud);
				for (let i = columns + 1; i < n - columns - 1; i++) {
					if (before[i] !== dry) continue;
					let sum = 0,
						mud = 0,
						count = 0;
					for (let k = 0; k < 4; k++) {
						const j = i + sides[k];
						if (before[j] === dry) continue;
						sum += before[j];
						mud += thick[j];
						count++;
					}
					if (!count) continue;
					surface[i] = sum / count;
					cloud[i] = mud / count;
				}
			}
			const again = now < lately || !older.version;
			lately = now;
			for (let r = 0; r < rows; r++) {
				const top = surface[r * columns + Math.floor(middle[r] / cellM)];
				if (top !== dry) tops[r] = top;
			}
			if (again) risen.set(tops);
			for (let r = 0, i = 0; r < rows; r++)
				for (let c = 0; c < columns; c++, i++) {
					const top = surface[i] === dry ? bed[i] - 0.6 : surface[i];
					sent[4 * i] = top - slopes[r];
					// A film on stones runs fast, but ripples need depth.
					const slow = Math.min(1, flow[4 * i] / 0.12);
					sent[4 * i + 1] = slow * flow[4 * i + 1];
					sent[4 * i + 2] = slow * flow[4 * i + 2];
					sent[4 * i + 3] = cloud[i];
				}
			half(sent, live.image.data as Uint16Array<ArrayBuffer>);
			live.needsUpdate = true;
			if (!older.version) {
				older.image.data!.set(live.image.data!);
				older.needsUpdate = true;
			}
		},
		/** Weather of this frame: cloud from 0 clear to 1 closed, sight lost in a metre,
		 * and rain against a downpour. */
		weather(deck: number, dims: number, pelt: number) {
			uniforms.sunlit.value = Math.min(1, beam);
			uniforms.rain.value = pelt;
			key.intensity = strength * beam;
			sky.material.uniforms.gain.value = aloft[1];
			sky.material.uniforms.veil.value = 0.4 + 0.6 * deck;
			scene.environmentIntensity = 0.6 * dome;
			fog.color.copy(clear).lerp(grey, deck).multiplyScalar(dome);
			fog.density = dims;
			haze.value.set(fog.color.r, fog.color.g, fog.color.b, fog.density);
		},
		/** Put the fine ground, the mirror and the shadows where the camera looks. */
		look(
			renderer: T.WebGLRenderer,
			camera: T.PerspectiveCamera,
			subject: T.Vector3,
			part = 1,
		) {
			mist.look(
				camera,
				uniforms.time.value - seenAt,
				breeze,
				strength * aloft[0],
			);
			// Near things are drawn in full, so sort them when the camera has moved.
			wind.look(part);
			const moved = settle(part);
			const drifts = drift(part);
			if (grown !== stood) plant(part, falls);
			// Waves pass in a tick. The camera and the mirror follow the mean of a second.
			const { value: clock } = uniforms.time;
			const soon = Math.min(1, Math.max(0, clock - seenAt));
			const walked = camera.position.distanceTo(sorted) > 0.3;
			const passed = Math.max(0, clock - seenAt);
			seenAt = clock;
			for (let r = 0; r < rows; r++) risen[r]! += (tops[r]! - risen[r]!) * soon;
			// Shadows cost as much as the rest of the picture, so what moves gets
			// new ones five times a second.
			due ||= moved || drifts || grown !== stood;
			if (due && Math.abs(clock - drawnAt) > 0.2) key.shadow.needsUpdate = true;
			if (walked) sorted.copy(camera.position);
			for (const { set } of kinds) if (walked || moved) set.look(sorted);
			if (walked || drifts) for (const set of strays) set.look(sorted);
			if (walked) for (const set of crowds) set.look(sorted);
			drops.strike(leaves.look(here, camera.position, passed, walked));
			if (camera.position.distanceTo(ranked) > 6) {
				ranked.copy(camera.position);
				for (const { pictures } of sheets) pictures.sort(ranked);
			}
			// They fade over metres, so a step of one is soon enough.
			const leafs = stirred || camera.position.distanceTo(leafed) > 1;
			if (leafs) {
				stirred = false;
				leafed.copy(camera.position);
				const shares = limbs.grow(poses, sorted);
				for (const { pictures, of } of sheets)
					pictures.fade(Float32Array.from(of, (i) => shares[i] ?? 0));
			}
			// The river rises and falls slowly, so once a second will do for it.
			if (leafs || Math.abs(clock - partedAt) > 1) {
				partedAt = clock;
				wakes.put(
					limbs.pierce(poses, (x, z) => {
						const top =
							surface[Math.floor(z / cellM) * columns + Math.floor(x / cellM)]!;
						return top > height(x, z) ? top : Number.NaN;
					}),
					(i) =>
						[0, 2].map((k) => 10 * (grown[10 * i + k] - stood[10 * i + k])),
				);
			}
			camera.getWorldDirection(near).setY(0).normalize();
			const add = (scene: T.Scene, to: T.WebGLRenderTarget) => {
				const clear = renderer.getClearColor(new T.Color()),
					alpha = renderer.getClearAlpha();
				renderer.setClearColor(0, 0);
				renderer.setRenderTarget(to);
				renderer.clear();
				renderer.render(scene, camera);
				renderer.setRenderTarget(null);
				renderer.setClearColor(clear, alpha);
			};
			if (uniforms.rain.value > 0) {
				renderer.setRenderTarget(sheet);
				pond.render(renderer);
				uniforms.pool.value.set(
					camera.position.x + near.x * 2.2,
					camera.position.z + near.z * 2.2,
				);
				add(pooled, swell);
			}
			if (wakes.mesh.visible || trails) {
				// Whole pixels keep what stands still.
				const step = TRAIL_M / trail.width;
				uniforms.trailAt.value.set(
					step * Math.round((camera.position.x + near.x * 9) / step),
					step * Math.round((camera.position.z + near.z * 9) / step),
					TRAIL_M,
				);
				add(parted, trail);
				trails = wakes.mesh.visible;
			}
			roofing?.(renderer);
			const { uniforms: mix } = mixer.material as T.ShaderMaterial;
			for (const [a, b, into] of [
				[older, live, waters],
				[thinner, foam, foams],
			] as const) {
				mix.a!.value = a;
				mix.b!.value = b;
				mix.part!.value = part;
				renderer.setRenderTarget(into);
				mixer.render(renderer);
			}
			renderer.setRenderTarget(null);
			spray.look(renderer, lately - 0.1 * (1 - part));
			drops.look(renderer, scene, camera);
			jets.visible = uniforms.rain.value > 0;
			jets.material.uniforms.pixels.value = renderer.getDrawingBufferSize(
				new T.Vector2(),
			).height;
			const far = camera.position.distanceTo(subject);
			camera.getWorldDirection(near).setY(0).normalize();
			const cell = far > 30 ? 0.35 : 0.1;
			uniforms.focus.value.set(
				camera.position.x + near.x * cell * 60,
				camera.position.z + near.z * cell * 60,
				cell,
			);
			const z = clamp(subject.z, 0, long);
			lake.position.set(wide / 2, along(risen, z), z);
			const reachM = Math.min(
				150,
				26 *
					// host input: steps of the reach of the shadow map.
					1.25 ** Math.max(0, Math.ceil(Math.log(far / 16) / Math.log(1.25))),
			);
			// Whole texels keep still shadows still.
			const texel = (2 * reachM) / 4096;
			target
				.copy(subject)
				.divideScalar(64 * texel)
				.round()
				.multiplyScalar(64 * texel);
			if (!target.equals(key.target.position)) key.shadow.needsUpdate = true;
			key.target.position.copy(target);
			key.position.copy(sun).multiplyScalar(220).add(key.target.position);
			const box = key.shadow.camera;
			if (box.right !== reachM) {
				key.shadow.needsUpdate = true;
				Object.assign(box, {
					left: -reachM,
					right: reachM,
					top: reachM,
					bottom: -reachM,
					near: 1,
					far: 420,
				});
				box.updateProjectionMatrix();
				disc(key);
			}
			if (key.shadow.needsUpdate) {
				due = false;
				drawnAt = clock;
			}
			solid[0].visible = far < 30;
			for (const { z: at, mesh } of small)
				mesh.visible = Math.abs(at - camera.position.z) < 26;
		},
	};
}
/** `mottles` of surfaces.ts on this side, so that small things lie on the ground. */
function mottles(x: number, z: number) {
	const part = (v: number) => v - Math.floor(v);
	const hash = (x: number, z: number) => {
		const a = part(x * 0.1031),
			b = part(z * 0.1031);
		const d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
		return part((a + d + b + d) * (a + d));
	};
	const one = (x: number, z: number) => {
		const [i, j] = [Math.floor(x), Math.floor(z)];
		const [u, v] = [x - i, z - j].map((t) => t * t * (3 - 2 * t));
		const { lerp } = T.MathUtils;
		return lerp(
			lerp(hash(i, j), hash(i + 1, j), u),
			lerp(hash(i, j + 1), hash(i + 1, j + 1), u),
			v,
		);
	};
	return (
		0.55 * one(x, z) +
		0.3 * one(x * 2.13 + 7, z * 2.13 + 7) +
		0.15 * one(x * 4.31 + 3, z * 4.31 + 3)
	);
}
/** Slope and height of small waves on a tile that repeats: many plane waves of
 * random heading, short to long. Both have a spread of one. */
function ripples(rand: () => number) {
	const size = 512;
	const data = new Float32Array(4 * size * size);
	const wave = Float32Array.from({ length: size }, (_, i) =>
		Math.sin((i * 2 * Math.PI) / size),
	);
	for (let n = 0; n < 110; n++) {
		const turn = rand() * 2 * Math.PI,
			long = 3 * 16 ** rand();
		// Whole waves per tile meet at the seam.
		const [a, b] = [long * Math.cos(turn), long * Math.sin(turn)].map(
			Math.round,
		);
		const k = Math.hypot(a, b),
			start = Math.floor(rand() * size);
		const steep = (0.6 + 0.8 * rand()) / Math.sqrt(k);
		for (let j = 0; j < size; j++)
			for (let i = 0; i < size; i++) {
				const at = 4 * (j * size + i);
				const way = a * i + b * j + start;
				const slope = steep * wave[(way + size / 4) & (size - 1)];
				data[at] += (slope * a) / k;
				data[at + 1] += (slope * b) / k;
				data[at + 2] += (steep * wave[way & (size - 1)]) / k;
			}
	}
	const spread = (c: number) => {
		let sum = 0;
		for (let i = c; i < data.length; i += 4) sum += data[i] ** 2;
		return Math.sqrt(sum / size ** 2);
	};
	const [tilt, tall] = [spread(0), spread(2)];
	for (let i = 0; i < data.length; i += 4) {
		data[i + 2] /= tall;
		// Crests are sharper than troughs.
		const crest = Math.max(0.3, 1 + 0.35 * data[i + 2]) / tilt;
		data[i] *= crest;
		data[i + 1] *= crest;
	}
	const map = new T.DataTexture(
		half(data),
		size,
		size,
		T.RGBAFormat,
		T.HalfFloatType,
	);
	map.wrapS = map.wrapT = T.RepeatWrapping;
	map.magFilter = T.LinearFilter;
	map.minFilter = T.LinearMipmapLinearFilter;
	map.generateMipmaps = true;
	map.anisotropy = 8;
	map.needsUpdate = true;
	return map;
}
/** Where a drop lands: a dark hollow, then a jet that rises and drops a bead, and rings
 * that run out from it. Jets stand on the river around the camera. Seen from afar each is
 * a dark speck with a bright tip, as in films of rain on rivers. The rings add up in a
 * texture, so they cross and cancel as small waves do. */
function spikes(uniforms: Record<string, T.IUniform>, heightGlsl: string) {
	/** Drops close by and further off. */
	const [thick, thin] = [36000, 24000];
	const some = random(31);
	const quad = new T.PlaneGeometry(1, 1);
	const drops = new T.InstancedBufferAttribute(
		Float32Array.from({ length: 4 * (thick + thin) }, some),
		4,
	);
	const copies = (count: number) => {
		const geometry = new T.InstancedBufferGeometry();
		geometry.index = quad.index;
		geometry.setAttribute("position", quad.attributes.position!);
		geometry.setAttribute("drop", drops);
		geometry.instanceCount = count;
		return geometry;
	};
	const landing = `attribute vec4 drop;uniform float splashes;uniform vec2 pool;varying float big;
${noiseCode}${heightGlsl}
// Where a drop landed and the seconds since. Every drop close by, further off some.
bool landed(out vec2 foot,out float since){
const float round_=.75,few_=${thin.toFixed(1)}/round_/256.;
bool close=gl_InstanceID<${thick};float side=close?${POOL_M.toFixed(1)}:16.,few=min(splashes,few_);
float share=close?(splashes-few)*side*side*round_/${thick.toFixed(1)}:few/few_;
if(drop.w>share)return false;
float t=time/round_+drop.z,turn=floor(t);since=fract(t)*round_;
// Each round lands somewhere else, in a square ahead of the camera.
vec2 middle=close?pool:cameraPosition.xz+(pool-cameraPosition.xz)*3.2;
vec2 spot=fract(drop.xy+fract(turn*vec2(.754877,.569840)));
foot=middle+(fract(spot-middle/side)-.5)*side;
// The thick square thins out to its rim.
if(close&&drop.w>share*smoothstep(.5,.4,length(foot-middle)/side))return false;
// Few drops are much wider than the rest.
float luck=fract(drop.w*5707.+turn*.618);big=.55+.95*luck*luck*luck;
// The stream takes along what it carries.
foot+=smoothly(live,foot).yz*since;
return true;}
`;
	const circles = new T.Mesh(
		copies(thick),
		new T.ShaderMaterial({
			transparent: true,
			depthTest: false,
			depthWrite: false,
			blending: T.CustomBlending,
			blendSrc: T.OneFactor,
			blendDst: T.OneFactor,
			uniforms,
			vertexShader: `${landing}${ringWaves}varying vec2 off;varying float age;
void main(){
gl_Position=vec4(2.);vec2 foot;if(!landed(foot,age))return;
float reach=ringRuns.z*age+2.*(ringLasts.x+ringLasts.y*age);
off=position.xy*2.*reach;
gl_Position=vec4((foot+off-pool)/${(POOL_M / 2).toFixed(2)},0.,1.);}`,
			fragmentShader: `${ringWaves}varying vec2 off;varying float age,big;
void main(){
float r=max(length(off),1e-4);
if(abs(ringTrain(r,age))>2.)discard;
gl_FragColor=vec4(off/r*ringed(r,age)*(.3+big-.55)*.75*smoothstep(.75,.55,age),0.,0.);}`,
		}),
	);
	circles.frustumCulled = false;
	const mesh = new T.Mesh(
		copies(thick + thin),
		new T.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			uniforms: { ...uniforms, pixels: { value: 1 } },
			vertexShader: `${landing}uniform float pixels;varying vec2 at;varying float age,fade;
void main(){
gl_Position=vec4(2.);vec2 foot;if(!landed(foot,age)||age>.25)return;age*=4.;
float top=smoothly(live,foot).x;
// Splashes on land are in downpour.ts.
if(top-smoothly(still,foot).x<.03)return;
vec3 p=vec3(foot.x,top+plain(foot.y),foot.y);float range=distance(p,cameraPosition);
float wide=max(.03*big,2.*2.*range/(pixels*projectionMatrix[1][1]));
at=vec2(position.x*2.,position.y+.5);
vec3 aside=normalize(cross(vec3(0.,1.,0.),cameraPosition-p));
p+=aside*position.x*wide+vec3(0.,(at.y-.2)*wide,0.);
// One under a pixel lights only its share of it.
fade=min(1.,pow(.035*big/wide,2.))*smoothstep(.25,.6,range)*smoothstep(14.,9.,range);
gl_Position=fade>0.?projectionMatrix*viewMatrix*vec4(p,1.):vec4(2.);}`,
			fragmentShader: `uniform float sunlit;${arcGlsl(uniforms.arc!.value.length)}varying vec2 at;varying float age,fade,big;
void main(){
// Only wide drops raise a jet. No two are as high or as straight.
float y=at.y-.2,odd=fract(big*173.),tall=(.1+(.15+.5*odd)*smoothstep(.56,.9,big))*rises(age);
// The hollow lies flat, so it shows as a thin ellipse.
float hollow=smoothstep(1.,.35,length(vec2(at.x*1.15,y*5.5)))*smoothstep(1.,.55,age);
float stem=smoothstep(.2,.03,abs(at.x+(fract(odd*7.)-.5)*.5*y)+.12*y)*step(0.,y)*smoothstep(tall,tall-.12,y);
float bead=smoothstep(.13,.05,length(vec2((at.x+(fract(odd*7.)-.5)*.5*y)*.8,y-tall)));
float light=max(.75*stem,bead)*smoothstep(0.,.15,age);
vec3 c=mix(vec3(.02,.022,.022),vec3(.42,.45,.47)*(.8+.6*sunlit),light);
float a=max(.7*hollow,.55*light)*fade;if(a<.01)discard;gl_FragColor=vec4(c,a);}`,
		}),
	);
	mesh.frustumCulled = false;
	mesh.renderOrder = 3;
	return { jets: mesh, circles };
}
/** Water parts around a branch or stem that comes through it: it piles up in front, sinks
 * behind, and waves that stand still spread from there in a wedge, with foam and eddies
 * between them. Rust says how high, how long and how white by the speed of the stream.
 * Kelvin's wedge gives the shape. The sums of all of them go into one texture. */
function wake(uniforms: Record<string, T.IUniform>, waterGlsl: string) {
	const MOST = 1024;
	const geometry = new T.InstancedBufferGeometry();
	const quad = new T.PlaneGeometry(1, 1);
	geometry.index = quad.index;
	geometry.setAttribute("position", quad.attributes.position!);
	const row = (name: string, size: number) => {
		const list = new T.InstancedBufferAttribute(
			new Float32Array(size * MOST),
			size,
		);
		geometry.setAttribute(name, list);
		return list;
	};
	const [clump, rides] = [row("clump", 3), row("rides", 2)];
	const mesh = new T.Mesh(
		geometry,
		new T.ShaderMaterial({
			transparent: true,
			depthTest: false,
			depthWrite: false,
			blending: T.CustomBlending,
			blendSrc: T.OneFactor,
			blendDst: T.OneFactor,
			// The foam of two branches is not twice as thick.
			blendEquationAlpha: T.MaxEquation,
			uniforms,
			vertexShader: `attribute vec3 clump;attribute vec2 rides;uniform vec3 trailAt;uniform float bubblesS;
varying vec2 at_,ahead;varying vec4 does;varying float wide,lasts,ends;
${waterGlsl}
void main(){
gl_Position=vec4(2.);
vec2 v=smoothly(live,clump.xy).yz-rides;float fast=length(v);if(fast<.1)return;
ahead=v/fast;wide=clump.z;does=parted(fast);lasts=max(.1,fast*bubblesS);
float long_=clamp(3.*lasts,6.*wide,4.),front=3.*wide;
ends=position.x+.5;at_=vec2(mix(-front,long_,position.x+.5),position.y*2.*(2.5*wide+.4*long_));
gl_Position=vec4((clump.xy+at_.x*ahead+at_.y*vec2(-ahead.y,ahead.x)-trailAt.xy)/trailAt.z*2.,0.,1.);}`,
			fragmentShader: `varying vec2 at_,ahead;varying vec4 does;varying float wide,lasts,ends;
void main(){
float s=at_.x,n=at_.y,side=n<0.?-1.:1.,r2=wide*wide;
// Piled up in front, sunk behind, no steeper than water stands.
float high=min(does.y,.5*wide);
vec2 slope=-2.*high/r2*(vec2(s+wide,n)*exp(-((s+wide)*(s+wide)+n*n)/r2)-.6*vec2(s-wide,n)*exp(-((s-wide)*(s-wide)+n*n)/r2));
float past=max(0.,s+wide),fades=exp(-past/lasts)*smoothstep(1.,.6,ends);
if(does.z>0.){
// Crests of the wedge stand 55 degrees off the stream, and are 2/3 as far apart as those across it.
float gap=(abs(n)-wide*.7-.354*past)/(.8*does.z+.12*past+.03);
float turns=1.5/does.z*(.816*past+.577*abs(n));
slope+=.5*min(1.,high/.02)*exp(-gap*gap)*fades*step(0.,s+wide)*cos(turns)*vec2(.816,.577*side);}
float lee=n/(wide*.9+.12*max(0.,s));
float within=exp(-lee*lee)*smoothstep(-wide,wide,s)*fades;
// host input: foam is thickest right behind the branch, drawn. Its strength is solved.
gl_FragColor=vec4(ahead*slope.x+vec2(-ahead.y,ahead.x)*slope.y,.6*min(1.,high/.02)*within,does.w*within*(1.+3.*exp(-max(0.,s)/(3.*wide))));}`,
		}),
	);
	mesh.frustumCulled = false;
	mesh.visible = false;
	return {
		mesh,
		/** Take the places and how fast the tree at each of them moves. */
		put(found: number[], moves: (tree: number) => number[]) {
			const count = Math.min(MOST, found.length / 4);
			for (let i = 0; i < count; i++) {
				clump.array.set(found.slice(4 * i, 4 * i + 3), 3 * i);
				rides.array.set(moves(found[4 * i + 3]!), 2 * i);
			}
			clump.needsUpdate = rides.needsUpdate = true;
			geometry.instanceCount = count;
			mesh.visible = count > 0;
		},
	};
}
function lump(noise: ImprovedNoise, k: number) {
	const ball = new T.IcosahedronGeometry(1, 2);
	ball.deleteAttribute("uv");
	ball.deleteAttribute("normal");
	const g = mergeVertices(ball);
	const p = g.attributes.position;
	for (let i = 0; i < p.count; i++) {
		const [a, b, c] = [p.getX(i), p.getY(i), p.getZ(i)];
		const s =
			1 +
			0.45 * noise.noise(a * 1.1 + 9 * k, b * 1.1, c * 1.1) +
			0.15 * noise.noise(a * 2.7, b * 2.7 + 5 * k, c * 2.7);
		p.setXYZ(i, a * s, b * s * 0.55, c * s * 0.8);
	}
	g.computeVertexNormals();
	const flat = Array.from({ length: p.count }, (_, i) => [
		0.12 * p.getX(i) + 0.3 * k,
		0.12 * p.getZ(i),
	]);
	g.setAttribute("uv", new T.Float32BufferAttribute(flat.flat(), 2));
	return g;
}
