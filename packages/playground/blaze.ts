import type { flame } from "@snapfzz/physz/environment.js";
import * as T from "three";
import type { Vec } from "./calls.ts";
import { eddies, soot } from "./fire.ts";
import { soots, vapour } from "./laws.ts";
import { random } from "./stream.ts";

// Volumes of flame and smoke for the fires of a building. Each follows the gas
// column that PhysZ solves for its fire: where it is, how old, wide, hot and
// opaque. The eddies that tear it into sheets are drawn, not simulated.
export const samples = 32;
/** Highest gas that is drawn above a fire, m. */
export const reachM = 11;
/** Heights are closer together near the fire. */
const bend = 1.7;
export const heightsM = Array.from(
	{ length: samples },
	(_, i) => reachM * (i / (samples - 1)) ** bend,
);
export type Seat = {
	foot: Vec;
	/** Half the width of the opening, and the way it runs in x and z. */
	span: number;
	along: [number, number];
	/** Widest half depth, for flames that lean on a wall. */
	deep: number;
	/** A burning slope: half its length along z, and its fall per metre. */
	bed?: [halfM: number, fall: number];
	/** Height above the foot of a roof overhead, and how far it sticks out. */
	lid?: [heightM: number, outM: number];
	/** The way out from the wall in x and z. Towards +z if absent. */
	outward?: [number, number];
};

const common = `precision highp sampler3D;
in vec3 at;out vec4 result;
uniform sampler3D cloud;uniform sampler2D column;uniform highp sampler2D behind;uniform vec2 screen;uniform mat4 unproject;
uniform vec3 soots[8],low,high,sun,sunlight,sky,foot,lit;uniform vec2 along,outward,lid,bed;uniform float time,air,tip,puffs,row,span,deep,seed,pace,steam;
float over(vec3 p){return p.y-foot.y+bed.y*clamp(p.z-foot.z,-bed.x,bed.x);}
float puff(vec3 p){return texture(cloud,p).r;}
float mean(float a,float b){float w=b-a;return abs(w)<.05?exp(-a*b):.886*(tanh(1.2*b)-tanh(1.2*a))/w;}
vec4 gas(float h,float k){float s=pow(clamp(h/${reachM.toFixed(1)},0.,1.),${(1 / bend).toFixed(4)});return texture(column,vec2((s*${samples - 1}.+.5)/${samples}.,(2.*row+k+.5)/ROWS));}
vec3 glow(float hot){int i=int(min(hot*7.,6.));vec3 c=mix(soots[i],soots[i+1],hot*7.-float(i));return vec3(c.r,c.g*1.22+.035*c.r,c.b+.02*c.g);}
// Offset from the axis. The opening is a line that closes to a column higher up.
// Under a roof the gas runs outwards along it and rises past its edge.
vec2 aside(vec3 p,float h,vec4 a){vec2 q=p.xz-foot.xz-a.xy-outward*lid.y*smoothstep(lid.x-.75,lid.x+.05,h);
q.y=sign(q.y)*max(0.,abs(q.y)-bed.x*(1.-.8*smoothstep(0.,2.*tip+.5,h)));
float u=dot(q,along),v=dot(q,vec2(-along.y,along.x));
u=sign(u)*max(0.,abs(u)-span*(1.-.7*smoothstep(0.,1.3*tip+.5,h)));return vec2(u,v);}
bool clip(out vec3 o,out vec3 d,out float t0,out float t1){
o=cameraPosition;d=normalize(at-o);
vec4 solid=unproject*vec4(vec3(gl_FragCoord.xy/screen,texture(behind,gl_FragCoord.xy/screen).r)*2.-1.,1.);
vec3 a0=(low-o)/d,b0=(high-o)/d,lo=min(a0,b0),hi=max(a0,b0);
t0=max(0.,max(lo.x,max(lo.y,lo.z)));t1=min(min(hi.x,min(hi.y,hi.z)),length(solid.xyz/solid.w));return t1>t0;}
// Where a ray meets the gas of this fire, so no step is spent on clear air.
bool meets(vec3 o,vec3 d,float wide,inout float t0,inout float t1){
float from=1e9,to=-1.,dt=(t1-t0)/24.;
for(int i=0;i<=24;i++){float t=t0+dt*float(i);vec3 p=o+d*t;float h=max(0.,over(p));vec4 a=gas(h,0.);
if(length(aside(p,h,a))<wide*min(a.w,WIDEST)+dt){from=min(from,t-dt);to=t+dt;}}
t0=max(t0,from);t1=min(t1,to);return t1>t0;}
float jitter(){return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}`;

const flames = `
void main(){vec3 o,d;float t0,t1;if(!clip(o,d,t0,t1)||!meets(o,d,2.8,t0,t1))discard;
const int N=60;float dt=(t1-t0)/float(N),t=t0+dt*jitter();
vec3 light=vec3(0.);float T=1.;vec2 last=vec2(1e9);
for(int i=0;i<N;i++,t+=dt){vec3 p=o+d*t;float h=over(p);
vec4 a=gas(max(h,0.),0.),b=gas(max(h,0.),1.);
float wide=min(a.w,deep*(1.+.5*h)),L=wide/.15,beatAge=time-a.z,A=beatAge*pace+seed;
vec2 q=aside(p,h,a);if(length(q)>3.2*wide)continue;
float y=h/tip;vec2 c=q/L;
c+=(vec2(puff(vec3(.2+c.x*.6,-A*.9,.7+seed)),puff(vec3(.6+seed,-A*.9,.1+c.y*.6)))-.5)*.48*clamp(y+.1,0.,1.4);
// Along a wide opening the tongues differ from place to place.
vec2 spot=vec2(dot(p.xz-foot.xz,along),dot(p.xz-foot.xz,vec2(-along.y,along.x)))/L-c;
spot.y*=step(.01,bed.x);
vec3 curl=vec3((c.x+spot.x)*3.4,-A*1.7,(c.y+spot.y)*3.4);
c+=(vec2(puff(curl+.37),puff(curl.zyx+.71))-.5)*.62*clamp(y+.2,0.,1.);
float r=length(c)/.15;if(r>2.6)continue;
float x=c.x+spot.x,z=c.y+spot.y,body=exp(-r*r);
float eddy=puff(vec3(x*3.6,-A*2.3,z*3.6))*.5+puff(vec3(x*8.3+.3,-A*4.4,z*8.3))*.33+puff(vec3(x*19.,-A*8.,z*19.+.6))*.17;
float tongue=puff(vec3(x*2.6+.1,-A*.55,z*4.3+.8))-.5;
float beat=sin(6.2832*puffs*beatAge+seed*9.);
float share=body*(b.x-air)/1000.;
float hot=1.9*(share-.56)-1.8*max(0.,y-.8)+(eddy-.5)*3.6+tongue*(mix(4.4,7.5,step(.01,bed.x))+2.*min(y,1.))+.16*beat*min(y,1.)-2.*smoothstep(.25,.05,share);
// It stands on its fuel, and eats into a roof from the middle with a ragged rim.
hot-=1.6*smoothstep(.7,1.7,r)*smoothstep(.3,.0,y);
if(bed.x>.01)hot-=4.*smoothstep(.45,1.2,length(vec2(dot(p.xz-foot.xz,along)/(span+.35),(p.z-foot.z)/(bed.x+.25)))+tongue*1.5+(eddy-.5)*.5)*(1.-.5*min(1.,y));
float fold=(puff(vec3(x*3.7+.4,-A*1.5,z*3.7+.2))+.35*puff(vec3(x*9.,-A*3.6+.3,z*9.))-.675)*14.14;
if(last.x>1e8)last=vec2(fold,hot);
float ply=mean(last.x,fold),jump=.5*abs(hot-last.y),next=hot;hot=.5*(hot+last.y);last=vec2(fold,next);
float s=smoothstep(-.02-jump,.09+jump,hot)*mix(1.,.45,smoothstep(.1,.6,hot))*mix(.16,1.,ply)*smoothstep(-.1,.12,h);
if(s>0.){float w=dt/L;light+=T*glow(smoothstep(0.,.85,hot)*.9+.05)*(.3+2.4*smoothstep(.05,.8,hot))*s*w*${soots.wideAdds};T*=exp(-s*w*${soots.wideTakes});}
if(T<.03)break;}
result=vec4(light,1.-T);}`;

const smoke = `
void main(){vec3 o,d;float t0,t1;if(!clip(o,d,t0,t1)||!meets(o,d,2.4,t0,t1))discard;
const int N=28;float dt=(t1-t0)/float(N),t=t0+dt*jitter(),T=1.;vec3 light=vec3(0.);
float g=.45,m=dot(d,sun),phase=.0796*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)+.03;
for(int i=0;i<N;i++,t+=dt){vec3 p=o+d*t;float h=over(p);if(h<0.)continue;
vec4 a=gas(h,0.),b=gas(h,1.);float L=max(a.w,.2)/.5,A=(time-a.z)*pace+seed;
vec2 q=aside(p,h,a);if(length(q)>3.4*a.w)continue;vec2 c=q/L;
c+=(vec2(puff(vec3(.9,-A*.24,.3+c.y*.2+seed)),puff(vec3(.1+seed,-A*.24,.5+c.x*.2)))-.5)*1.5;
c+=(vec2(puff(vec3(c.x*.8,-A*.55,c.y*.8+seed)),puff(vec3(c.y*.8+.4,-A*.55,c.x*.8)))-.5)*1.3;
float r=length(c)/.5;if(r>2.4)continue;
c.x+=dot(p.xz-foot.xz,along)/L*.6;
float cloudy=puff(vec3(c.x*.9,-A*.5,c.y*.9))*.55+puff(vec3(c.x*2.3+.4,-A*1.05,c.y*2.3))*.3+puff(vec3(c.x*5.1,-A*2.1,c.y*5.1+.2))*.15;
// Water that boils off joins the smoke and pales it.
float white=steam*${vapour.at("h")};
float s=(b.y*smoothstep(.3,1.3,h/tip)+${vapour.extinction}*white*smoothstep(0.,.12,h))*exp(-r*r)*max(0.,.9+(cloudy-.5)*13.)*smoothstep(${reachM.toFixed(1)},${(reachM * 0.55).toFixed(1)},h);
if(s<.002)continue;
// Soot swallows most light. Sun reaches the skin, the fire lights the foot.
float shell=smoothstep(.7,.35,cloudy)*.75+.25;
float pale=clamp(${vapour.extinction}*white/(${vapour.extinction}*white+.5*b.y+.001),0.,1.);
vec3 seen=sunlight*phase*mix(.075,1.,pale)*shell+sky*mix(.085,.9,pale)*(.5+.5*shell)+lit*exp(-h*${vapour.firelight});
float k=1.-exp(-s*dt);light+=T*k*seen;T*=1.-k;if(T<.02)break;}
result=vec4(light,1.-T);}`;

export function blazes(
	count: number,
	sun: T.Vector3,
	sunlight: T.Color,
	sky: T.Color,
) {
	const table = new Float32Array(samples * 8 * count);
	const column = new T.DataTexture(
		new Uint16Array(table.length),
		samples,
		2 * count,
		T.RGBAFormat,
		T.HalfFloatType,
	);
	column.minFilter = column.magFilter = T.LinearFilter;
	const shared = {
		cloud: { value: eddies() },
		soots: { value: soot.map((c) => new T.Vector3(...c)) },
		column: { value: column },
		time: { value: 0 },
		air: { value: 20 },
		sun: { value: sun },
		sunlight: { value: sunlight },
		sky: { value: sky },
		behind: { value: null as T.DepthTexture | null },
		screen: { value: new T.Vector2(1, 1) },
		unproject: { value: new T.Matrix4() },
	};
	const box = new T.BoxGeometry(1, 1, 1);
	const group = Object.assign(new T.Group(), {
		material: { uniforms: shared as Record<string, T.IUniform> },
	});
	group.userData.scale = 0.7;
	const fires = Array.from({ length: count }, (_, i) => {
		const own = {
			row: { value: i },
			seed: { value: (i * 0.618) % 1 },
			foot: { value: new T.Vector3() },
			lit: { value: new T.Color() },
			along: { value: new T.Vector2(1, 0) },
			outward: { value: new T.Vector2(0, 1) },
			span: { value: 0.5 },
			deep: { value: 0.5 },
			tip: { value: 1 },
			lid: { value: new T.Vector2(99, 0) },
			bed: { value: new T.Vector2() },
			puffs: { value: 1 },
			pace: { value: 1 },
			steam: { value: 0 },
		};
		const volume = (code: string, order: number) => {
			const ends = {
				low: { value: new T.Vector3() },
				high: { value: new T.Vector3() },
			};
			const mesh = new T.Mesh(
				box,
				new T.ShaderMaterial({
					glslVersion: T.GLSL3,
					transparent: true,
					premultipliedAlpha: true,
					depthWrite: false,
					depthTest: false,
					side: T.BackSide,
					uniforms: { ...shared, ...own, ...ends },
					vertexShader:
						"out vec3 at;void main(){vec4 p=modelMatrix*vec4(position,1.);at=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}",
					fragmentShader:
						common
							.replace("ROWS", `${(2 * count).toFixed(1)}`)
							.replace("WIDEST", order > 1 ? "deep*(1.+.5*h)" : "99.") + code,
				}),
			);
			mesh.frustumCulled = false;
			mesh.renderOrder = order;
			mesh.visible = false;
			mesh.onBeforeRender = (_, __, camera) => {
				// View space keeps distances, so a point need not be moved to the world.
				shared.unproject.value.copy(camera.projectionMatrixInverse);
			};
			group.add(mesh);
			return {
				mesh,
				fit(low: T.Vector3, high: T.Vector3) {
					ends.low.value.copy(low);
					ends.high.value.copy(high);
					mesh.position.addVectors(low, high).multiplyScalar(0.5);
					mesh.scale.subVectors(high, low);
				},
			};
		};
		return { own, smoke: volume(smoke, 1), flame: volume(flames, 2) };
	});
	// Embers that ride the gas of a fire and burn out on the way.
	const each = 14;
	const chance = random(17);
	const embers = Array.from({ length: count * each }, () =>
		Array.from({ length: 5 }, chance),
	);
	const sparks = new T.InstancedMesh(
		new T.PlaneGeometry(0.014, 0.034),
		new T.MeshBasicMaterial({
			color: new T.Color(9, 2.4, 0.35),
			side: T.DoubleSide,
		}),
		embers.length,
	);
	sparks.frustumCulled = false;
	const flying: (ReturnType<typeof flame>["column"] | undefined)[] = [];
	const posed = new T.Object3D();
	const seated: Seat[] = [];
	const low = new T.Vector3();
	const high = new T.Vector3();
	return {
		group,
		sparks,
		/** Moves the embers to a time in s. */
		fly(now: number) {
			for (const [k, [a, b, c, d, e]] of embers.entries()) {
				const i = Math.floor(k / each);
				const column = flying[i];
				const life = 1.2 + 2 * d;
				const age = (now / life + a) % 1;
				let next = column?.findIndex((g) => g.ageS >= age * life) ?? 0;
				if (next < 0) next = samples - 1;
				posed.scale.setScalar(column ? Math.sqrt(1 - age) * (0.4 + e) : 0);
				if (column) {
					const { driftM, radiusM } = column[next];
					const { foot, span, along, lid, outward = [0, 1] } = seated[i];
					const swirl = b * 6.28 + age * (3 + 5 * c);
					const wide = radiusM * (0.3 + 1.2 * c);
					const off = (2 * e - 1) * span;
					const past = lid && heightsM[next] > lid[0] - 0.4 ? lid[1] : 0;
					posed.position.set(
						foot[0] +
							along[0] * off +
							wide * Math.cos(swirl) +
							driftM[0] +
							outward[0] * past,
						foot[1] + heightsM[next],
						foot[2] +
							along[1] * off +
							wide * Math.sin(swirl) +
							driftM[1] +
							outward[1] * past,
					);
					posed.rotation.set(swirl, swirl * 1.7, 0);
				}
				posed.updateMatrix();
				sparks.setMatrixAt(k, posed.matrix);
			}
			sparks.instanceMatrix.needsUpdate = true;
		},
		time: shared.time,
		air: shared.air,
		/** Puts the gas of one fire in its place, or takes it away. */
		set(
			i: number,
			seat: Seat,
			/** Share of the opening that burns, from a spark to all of it. */
			grown: number,
			gas: ReturnType<typeof flame> | undefined,
			steam = 0,
		) {
			const { own, smoke, flame } = fires[i];
			smoke.mesh.visible = flame.mesh.visible = Boolean(gas);
			flying[i] = gas && gas.releasedW > 1e5 ? gas.column : undefined;
			seated[i] = seat;
			if (!gas) return;
			const { foot, span, along, deep } = seat;
			own.foot.value.set(...foot);
			own.span.value = span * grown;
			own.along.value.set(...along);
			own.outward.value.set(...(seat.outward ?? [0, 1]));
			own.deep.value = deep * (0.3 + 0.7 * grown);
			own.pace.value = 3 * Math.sqrt(0.15 / deep);
			own.lid.value.set(...(seat.lid ?? [99, 0]));
			own.steam.value = steam;
			const bed = seat.bed ?? [0, 0];
			own.bed.value.set(...bed);
			const rise = bed[0] * bed[1];
			own.tip.value = Math.max(0.2, gas.tipM);
			own.puffs.value = gas.puffHz;
			own.lit.value.setRGB(0.13, 0.042, 0.01);
			const half = column.image.data as Uint16Array;
			for (const [k, g] of gas.column.entries()) {
				const [x, z] = g.driftM;
				const at = 4 * (2 * i * samples + k);
				table.set([x, z, g.ageS, g.radiusM], at);
				table.set([g.gasC, g.extinctionPerM, g.speedMps, 0], at + 4 * samples);
			}
			for (const from of [2 * i, 2 * i + 1])
				for (let k = 4 * from * samples; k < 4 * (from + 1) * samples; k++)
					half[k] = T.DataUtils.toHalfFloat(table[k]);
			column.needsUpdate = true;
			for (const [part, top] of [
				[flame, Math.min(reachM, 1.5 * own.tip.value + 0.3)],
				[smoke, reachM],
			] as const) {
				low.set(foot[0], foot[1] - 0.1 - rise, foot[2]);
				high.set(foot[0], foot[1] + top + rise, foot[2]);
				for (const [k, g] of gas.column.entries()) {
					if (k && heightsM[k - 1] > top) break;
					const wide =
						part === flame
							? 2.6 * Math.min(g.radiusM, deep * (1 + 0.5 * heightsM[k])) + 0.1
							: 2.3 * g.radiusM;
					const [x, z] = [foot[0] + g.driftM[0], foot[2] + g.driftM[1]];
					const [u, w] = along.map((v) => Math.abs(v) * span + wide);
					low.x = Math.min(low.x, x - u);
					high.x = Math.max(high.x, x + u);
					low.z = Math.min(low.z, z - w - bed[0]);
					high.z = Math.max(high.z, z + w + bed[0]);
				}
				if (seat.lid && top > seat.lid[0]) {
					const [x, z] = seat.outward ?? [0, 1];
					low.x += Math.min(0, x) * seat.lid[1];
					high.x += Math.max(0, x) * seat.lid[1];
					low.z += Math.min(0, z) * seat.lid[1];
					high.z += Math.max(0, z) * seat.lid[1];
				}
				part.fit(low, high);
			}
		},
	};
}
