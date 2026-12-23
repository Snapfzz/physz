import { jet } from "@snapfzz/physz/environment.js";
import * as T from "three";
import type { Incident } from "./brigade.ts";

// Draws the water of a nozzle: a clear core, the sheets that tear off it, drops
// and what the wall throws back. PhysZ solves the arcs, this file shows them in
// the light of the valley.
const points = 33;
const noise = `
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float cloud(vec2 p){return .5*noise(p)+.3*noise(p*2.1+7.)+.2*noise(p*4.3+3.);}`;
/** Repeatable numbers from 0 to 1. */
export function random(seed: number) {
	let s = seed * 2654435761;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let t = Math.imul(s ^ (s >>> 15), 1 | s);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}
/** One quad per drop, with four random numbers each. */
function drops(count: number, some: () => number, material: T.Material) {
	const geometry = new T.InstancedBufferGeometry();
	const quad = new T.PlaneGeometry(1, 1);
	geometry.index = quad.index;
	for (const name of ["position", "uv"])
		geometry.setAttribute(name, quad.getAttribute(name));
	geometry.setAttribute(
		"seed",
		new T.InstancedBufferAttribute(
			Float32Array.from({ length: 4 * count }, some),
			4,
		),
	);
	geometry.instanceCount = count;
	return new T.Mesh(geometry, material);
}

export function stream(
	sun: T.Vector3,
	sunlight: T.Color,
	time: { value: number },
	/** Depth of the solid picture. */
	behind: T.IUniform,
	camera: T.PerspectiveCamera,
) {
	const water = {
		path: { value: Array.from({ length: points }, () => new T.Vector3()) },
		flow: { value: 0 },
		air: { value: 1 },
		reach: { value: 10 },
		// Where the stream hit in the last half second, so splashes stay behind.
		ends: { value: Array.from({ length: 16 }, () => new T.Vector3()) },
		bore: { value: 0.02 },
		glow: { value: 0 },
		sun: { value: sun },
		sunlight: { value: sunlight },
		behind,
		full: { value: new T.Vector2(1, 1) },
		range: { value: new T.Vector2(camera.near, camera.far) },
		time,
	};
	const along = `uniform vec3 path[${points}];vec3 on(float s){float k=clamp(s,0.,.9999)*${points - 1}.;int i=int(k);return mix(path[i],path[i+1],k-float(i));}`;
	// Drops send most light onwards, so a stream before the sun is bright.
	const light = `uniform vec3 sun,sunlight;uniform float glow;varying vec3 lit;varying float deep;
void shine(vec4 p){deep=-p.z;vec3 d=normalize(p.xyz)*mat3(viewMatrix);float g=.62,m=dot(d,sun);
lit=vec3(.34,.42,.52)*.95+sunlight*(.0796*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)+.035)+vec3(1.,.36,.09)*glow;}`;
	const seen = `uniform highp sampler2D behind;uniform vec2 full,range;varying vec3 lit;varying float deep;
float clear(){float z=texture2D(behind,gl_FragCoord.xy/full).r;return smoothstep(-.12,.06,range.x*range.y/(range.y-z*(range.y-range.x))-deep);}`;
	const look = {
		transparent: true,
		depthWrite: false,
		depthTest: false,
		side: T.DoubleSide,
		toneMapped: false,
		blending: T.CustomBlending,
		blendSrc: T.OneFactor,
		blendDst: T.OneMinusSrcAlphaFactor,
	} as const;
	const bead = `${seen}varying vec2 at;varying float dim,bright;void main(){vec2 d=(at-.5)*2.;float a=dim*smoothstep(1.,0.,length(d));if(a<.002)discard;a*=clear();gl_FragColor=vec4(lit*bright*a,a);}`;

	const strip = new T.BufferGeometry();
	{
		const at: number[] = [];
		const index: number[] = [];
		const steps = 96;
		for (const layer of [2, 1, 0])
			for (let i = 0; i <= steps; i++) {
				const k = at.length / 3;
				at.push(i / steps, -1, layer, i / steps, 1, layer);
				if (i < steps) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
			}
		strip.setAttribute("position", new T.Float32BufferAttribute(at, 3));
		strip.setIndex(index);
	}
	const body = new T.Mesh(
		strip,
		new T.ShaderMaterial({
			...look,
			uniforms: water,
			vertexShader: `uniform float bore,reach;varying vec3 as;${along}${light}
void main(){float s=position.x,d=s*reach;as=position;
vec4 p=viewMatrix*vec4(on(s),1.),a=viewMatrix*vec4(on(max(0.,s-.015)),1.),b=viewMatrix*vec4(on(min(1.,s+.015)),1.);
vec2 way=b.xy/-b.z-a.xy/-a.z+vec2(1e-6,0.);way/=length(way);shine(p);
float wide=bore*.55+(position.z<.5?.008:position.z<1.5?.022:.05)*d;
p.xy+=vec2(-way.y,way.x)*position.y*wide;
gl_Position=projectionMatrix*p;}`,
			fragmentShader: `uniform float time,flow,air,reach;varying vec3 as;${noise}${seen}
void main(){float s=as.x,u=as.y,k=as.z,d=s*reach,q=d-fract(time/60.)*60.*reach/air,x=u*(1.+k)+k*9.;
float lump=cloud(vec2(x*1.4,q*.8)),sheet=cloud(vec2(x*5.,q*.55+3.)),thread=noise(vec2(x*17.,q*1.1));
float torn=smoothstep(.05,.85,s+.12*k);
float body=smoothstep(1.,mix(.7,.05,torn),abs(u)+(lump-.45)*mix(.2,1.2,torn));
float gaps=smoothstep(mix(.0,.3,torn),mix(.35,.72,torn),.62*sheet+.38*thread);
float a=body*gaps*(k<.5?mix(.9,.6,s):k<1.5?.42:.17);
// It leaves the nozzle as clear as glass, bright only at the rim.
float glass=(1.-smoothstep(.03,.3,s))*step(k,.5);
a*=mix(1.,.35+.6*u*u,glass);
a*=flow*smoothstep(1.,.95,s)*smoothstep(0.,.012,s)*clear();
float bright=mix(.5+.8*sheet+.6*thread*thread,.45+1.5*smoothstep(.45,.95,u)+.5*thread,glass);
gl_FragColor=vec4(lit*bright*a,a);}`,
		}),
	);
	const some = random(5);
	const spray = drops(
		2600,
		some,
		new T.ShaderMaterial({
			...look,
			uniforms: water,
			// The stream leaves whole and breaks up on its way.
			vertexShader: `attribute vec4 seed;uniform float time,flow,air,bore,reach;varying vec2 at;varying float dim,bright;${along}${light}
void main(){at=uv;
float s=fract(seed.x+time/air);
float wide=bore*.5+.028*s*reach;
vec3 off=(seed.yzw-.5)*2.;off*=wide;
vec4 p=viewMatrix*vec4(on(s)+off,1.),q=viewMatrix*vec4(on(min(1.,s+mix(.05,.026,smoothstep(0.,.5,s))))+off*1.03,1.);
vec2 way=q.xy/-q.z-p.xy/-p.z+vec2(1e-6,0.);way/=length(way);
p=mix(p,q,position.x+.5);shine(p);
float size=max(.003+.01*seed.y*seed.y,-p.z*.0009);
// One in six is the fine spray that hangs around the stream.
float fine=step(fract(seed.w*37.),.17);
size=mix(size,(.05+wide*1.7)*(.6+seed.y),fine);
p.xy+=vec2(-way.y,way.x)*position.y*size;
dim=flow*mix(.55*smoothstep(.12,.6,s),.05*smoothstep(.04,.5,s),fine)*smoothstep(1.,.97,s);
bright=mix(.6+1.4*seed.z*seed.z,1.,fine);
gl_Position=projectionMatrix*p;}`,
			fragmentShader: bead,
		}),
	);
	// Water thrown back where the stream hits. PhysZ solves the arcs of thin, slow
	// jets once: x to the side, y up, z back towards the nozzle.
	const arcs = 20;
	const beads = 6;
	const thrown = Array.from({ length: arcs }, (_, i) => {
		const turn = i * 2.4;
		const open = 0.5 + 0.9 * some();
		return jet({
			pumpPa: 4000 + 16000 * some(),
			hoseM: 1,
			hoseBoreM: 0.03,
			nozzleBoreM: 0.012,
			nozzleM: [0, 0, 0],
			targetM: [
				open * Math.cos(turn),
				open * Math.sin(turn) - 0.4,
				0.3 + 0.7 * some(),
			],
			windMps: [0, 0, 0],
			groundM: -1.6,
			points: beads,
			tankKg: 1,
			tankSizeKg: 1,
			supplyKgPerS: 0,
			open: true,
			seconds: 1,
		});
	});
	const burst = drops(
		1400,
		some,
		new T.ShaderMaterial({
			...look,
			uniforms: {
				...water,
				arcs: {
					value: thrown.flatMap(({ path }) =>
						path.map((p) => new T.Vector3(...p)),
					),
				},
				lasts: { value: thrown.map(({ airborneS }) => airborneS) },
			},
			vertexShader: `attribute vec4 seed;uniform float time,flow,lasts[${arcs}];uniform vec3 arcs[${arcs * beads}],ends[16],path[${points}];varying vec2 at;varying float dim,bright;${light}
vec3 fly(int arc,float old){float k=clamp(old,0.,.9999)*${beads - 1}.;int i=arc*${beads}+int(k);return mix(arcs[i],arcs[i+1],fract(k));}
void main(){at=uv;
int arc=int(seed.z*${arcs}.);
float life=lasts[arc]*(.8+.5*seed.y),old=fract(seed.x+time/life);
vec3 back=path[${points - 4}]-path[${points - 1}],from=ends[int(min(15.,old*life*30.))];
back=normalize(vec3(back.x,0.,back.z+1e-4));
mat3 face=mat3(vec3(back.z,0.,-back.x),vec3(0.,1.,0.),back);
// Drops of one arc spread around it.
face*=.45+.9*seed.w;vec3 stray=(fract(seed.yzw*vec3(17.,29.,41.))-.5)*.7*old;
vec4 p=viewMatrix*vec4(from+face*fly(arc,old)+stray,1.),q=viewMatrix*vec4(from+face*fly(arc,old+.016/life)+stray,1.);
vec2 way=q.xy/-q.z-p.xy/-p.z+vec2(1e-6,0.);way/=length(way);
float mist=step(fract(seed.w*37.),.25);
p=mix(p,q,(position.x+.5)*(1.-mist)+.5*mist);shine(p);
float size=mix(max(.004+.012*fract(seed.y*13.),-p.z*.001),.2+.6*old,mist);
p.xy+=vec2(-way.y,way.x)*position.y*size+way*position.x*size*mist;
dim=flow*mix(.6,.045,mist)*(1.-old*old)*smoothstep(0.,.12,old);
bright=mix(.6+1.1*fract(seed.z*7.),1.,mist);
gl_Position=projectionMatrix*p;}`,
			fragmentShader: bead,
		}),
	);
	const scene = new T.Scene();
	scene.add(body, spray, burst);
	for (const part of scene.children) part.frustumCulled = false;

	let since = 0;
	const v = new T.Vector3();
	return {
		scene,
		full: water.full,
		draw(
			seconds: number,
			{ stream, boreM }: Incident,
			open: boolean,
			muzzle: T.Vector3,
			glow: number,
		) {
			const { path, flow, ends } = water;
			flow.value += (Number(open) - flow.value) * Math.min(1, seconds * 7);
			scene.visible = flow.value > 0.01;
			const off = muzzle.sub(v.set(...stream.path[0]));
			stream.path.forEach((p, i) => {
				// The arc is solved from the nozzle and drawn from the one in view.
				v.set(...p).addScaledVector(off, 1 - i / (points - 1));
				// The picture is drawn more often than the arc is solved.
				path.value[i].lerp(v, seconds ? 1 - Math.exp(-seconds * 25) : 1);
			});
			water.air.value = Math.max(0.2, stream.airborneS);
			water.bore.value = boreM;
			water.reach.value = path.value[0].distanceTo(path.value[points - 1]);
			since += seconds;
			for (; since > 1 / 30; since -= 1 / 30)
				ends.value.unshift(ends.value.pop() as T.Vector3);
			ends.value[0].copy(path.value[points - 1]);
			water.glow.value = glow;
		},
		/** The way the water leaves, as it is drawn. */
		way: (into: T.Vector3) =>
			into.subVectors(water.path.value[2], water.path.value[0]),
	};
}
