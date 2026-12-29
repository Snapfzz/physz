import {
	type flame,
	incandescence,
	type steam,
} from "@snapfzz/physz/environment.js";
import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { soots } from "./laws.ts";
import { bedRadiusM, reach, samples } from "./world.ts";

// Draws the mean gas that Rust computes over the fire and the spout. Where the gas
// is, how fast it rises, how hot and how opaque it is come from those columns.
// The noise that tears it into tongues and wisps is drawn, not simulated.
type Gas = ReturnType<typeof steam>["column"];
// The burning part of the stack is centred here, above the ground.
const bedM = 0.22;
// Where the steam leaves, m, and the radius of an open vessel. A spout has none.
const spout = new T.Vector4(0.308, 0.945, 0, 0);
// Soot sheets of a wood flame, K.
export const soot = incandescence(
	1500,
	[1380, 1417, 1454, 1491, 1529, 1566, 1603, 1640],
);
// The lamp stands for flames about 20 cm wide. A point would burn out the log tips
// beside it, so the falloff stops at that size.
const nearest = "pow( lightDistance, decayExponent ), 0.01 )";
if (!T.ShaderChunk.lights_pars_begin.includes(nearest))
	throw Error("Unexpected three.js light chunk");
T.ShaderChunk.lights_pars_begin = T.ShaderChunk.lights_pars_begin.replace(
	nearest,
	nearest.replace("0.01", "0.04"),
);
/** Noise that repeats, for the eddies that tear a mean flame apart. */
export function eddies() {
	const n = 32;
	const data = new Uint8Array(n ** 3);
	const noise = new ImprovedNoise();
	// Blend two copies across each edge so the volume repeats.
	const tile = (x: number, y: number, z: number, f: number) => {
		let sum = 0;
		for (let c = 0; c < 8; c++) {
			const [i, j, k] = [c & 1, (c >> 1) & 1, c >> 2];
			sum +=
				noise.noise((x - i) * f + 9, (y - j) * f + 5, (z - k) * f + 2) *
				(i ? x : 1 - x) *
				(j ? y : 1 - y) *
				(k ? z : 1 - z);
		}
		return sum;
	};
	for (let i = 0; i < data.length; i++) {
		const p = [i % n, Math.floor(i / n) % n, Math.floor(i / n / n)].map(
			(v) => v / n,
		) as [number, number, number];
		data[i] = T.MathUtils.clamp(
			128 + 190 * tile(...p, 4) + 95 * tile(...p, 8) + 50 * tile(...p, 13),
			0,
			255,
		);
	}
	const cloud = new T.Data3DTexture(data, n, n, n);
	cloud.format = T.RedFormat;
	cloud.minFilter = cloud.magFilter = T.LinearFilter;
	cloud.wrapS = cloud.wrapT = cloud.wrapR = T.RepeatWrapping;
	cloud.unpackAlignment = 1;
	cloud.needsUpdate = true;
	return cloud;
}
export function campfire(sun: T.Vector3, sunlight: T.Color) {
	const cloud = eddies();
	// Rows: fire drift xz, age, radius, then gas °C, extinction, speed. Same for steam.
	// The last two rows hold the rain that boils off the fire.
	const rows = 6;
	const table = new Float32Array(samples * 4 * rows);
	const column = new T.DataTexture(
		new Uint16Array(table.length),
		samples,
		rows,
		T.RGBAFormat,
		T.HalfFloatType,
	);
	column.minFilter = column.magFilter = T.LinearFilter;
	const uniforms = {
		cloud: { value: cloud },
		soots: { value: soot.map((c) => new T.Vector3(...c)) },
		column: { value: column },
		time: { value: 0 },
		air: { value: 0 },
		tip: { value: 0 },
		puffs: { value: 0 },
		steaming: { value: new T.Vector2() },
		wind: { value: new T.Vector2() },
		mouth: { value: spout.clone() },
		// Height, half width and half height of the vessel over the fire.
		vessel: { value: new T.Vector3(0.82, 0.215, 0.115) },
		low: { value: new T.Vector3() },
		high: { value: new T.Vector3() },
		sun: { value: sun },
		sunlight: { value: sunlight },
		// Depth of the solid picture and its size in pixels, from the film.
		behind: { value: null as T.DepthTexture | null },
		screen: { value: new T.Vector2(1, 1) },
		unproject: { value: new T.Matrix4() },
	};
	const mesh = new T.Mesh(
		new T.BoxGeometry(1, 1, 1),
		new T.ShaderMaterial({
			glslVersion: T.GLSL3,
			transparent: true,
			premultipliedAlpha: true,
			depthWrite: false,
			side: T.BackSide,
			depthTest: false,
			uniforms,
			vertexShader:
				"out vec3 at;void main(){vec4 p=modelMatrix*vec4(position,1.);at=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}",
			fragmentShader: /* glsl */ `
precision highp sampler3D;
in vec3 at;out vec4 result;
uniform sampler3D cloud;uniform sampler2D column;uniform highp sampler2D behind;uniform vec2 screen;uniform mat4 unproject;
uniform vec3 soots[8];uniform float time,air,tip,puffs;uniform vec2 steaming,wind;const vec4 hearth=vec4(0.,.14,0.,${(0.7 * bedRadiusM).toFixed(3)});uniform vec4 mouth;uniform vec3 vessel;uniform vec3 low,high,sun,sunlight;
float puff(vec3 p){return texture(cloud,p).r;}
// Mean of exp(-x*x) from a to b, so a sheet thinner than a step keeps its light.
float mean(float a,float b){float w=b-a;return abs(w)<.05?exp(-a*b):.886*(tanh(1.2*b)-tanh(1.2*a))/w;}
vec4 gas(float h,float row){return texture(column,vec2((h*${samples - 1}.+.5)/${samples}.,(row+.5)/6.));}
// Offset from the axis, measured across a plume that the wind has laid over. It
// starts level: gas at rest on the bed has no direction of its own yet.
vec2 aside(vec2 p,float h,vec4 a,vec4 b){
vec2 d=p-a.xy;float u=length(wind);
if(u>.01){vec2 w=wind/u;d+=w*dot(d,w)*(b.z/length(vec2(b.z,u))-1.)*clamp(h/(2.*a.w),0.,1.);}
return d;}
// The vessel pushes the gas aside: a ring keeps the area it had before. Metal
// cools the gas that touches it, over a layer the march can still resolve.
float quench;
vec2 around(vec2 c,vec2 p,float y){
quench=1.;if(vessel.y==0.)return c;
float up=(y-vessel.x)/vessel.z,wide=up<-1.?0.:vessel.y*sqrt(max(0.,1.-up*up));
// Close under it the gas already turns outwards.
float turn=smoothstep(-1.9,-1.,up);wide=max(wide,vessel.y*.8*turn*turn*step(up,0.));
float r=dot(p,p);quench=mix(1.,smoothstep(.0,.045,sqrt(r)-wide),turn);return r<=wide*wide?vec2(9.):c*sqrt(1.-wide*wide/max(r,1e-5));}
// Glow of soot from its coolest to its hottest sheet, solved by PhysZ.
// A camera's green pixels also see some red, which turns the glow yellow.
vec3 glow(float hot){int i=int(min(hot*7.,6.));vec3 c=mix(soots[i],soots[i+1],hot*7.-float(i));return vec3(c.r,c.g*1.22+.035*c.r,c.b+.02*c.g);}
void main(){
vec3 o=cameraPosition,d=normalize(at-o);
vec4 solid=unproject*vec4(vec3(gl_FragCoord.xy/screen,texture(behind,gl_FragCoord.xy/screen).r)*2.-1.,1.);
vec3 a0=(low-o)/d,b0=(high-o)/d,lo=min(a0,b0),hi=max(a0,b0);
float t0=max(0.,max(lo.x,max(lo.y,lo.z))),t1=min(min(hi.x,min(hi.y,hi.z)),length(solid.xyz/solid.w));
if(t1<=t0)discard;
// Wind stretches the box. Find the part of the ray that meets gas first.
float from=1e9,to=-1.,lick=1e9,out_=-1.,wide=(t1-t0)/40.;
for(int i=0;i<=40;i++){
vec3 p=o+d*(t0+wide*float(i));
float h=(p.y-${bedM})/${reach.fire}.;bool near=false;
if(tip>0.&&h>-.05&&h<1.05){vec4 a=gas(clamp(h,0.,1.),0.);near=length(aside(p.xz,h*${reach.fire}.,a,gas(clamp(h,0.,1.),1.)))<2.6*a.w+wide;}
if(near){lick=min(lick,t0+wide*float(i-1));out_=t0+wide*float(i+1);}
for(int j=0;j<2;j++){vec4 from=j==0?mouth:hearth;h=(p.y-from.y)/${reach.steam};
if(steaming[j]>0.&&h>-.05&&h<1.05){vec4 a=gas(clamp(h,0.,1.),float(2*j+2));near=near||length(aside(p.xz-from.xz,h*${reach.steam},a,gas(clamp(h,0.,1.),float(2*j+3))))<2.6*length(vec2(a.w,from.w))+wide;}}
if(near){from=min(from,t0+wide*float(i-1));to=t0+wide*float(i+1);}}
if(to<0.)discard;
t0=max(t0,from);t1=min(t1,to);
lick=max(lick,t0);out_=min(out_,t1);
// Sheets of soot need short steps, smoke and steam do not. Neighbouring pixels
// start at evenly spread depths, and the film averages them.
const int N=112;
float flames=max(0.,out_-lick),fine=max(flames/76.,.001),rough=max((t1-t0-flames)/30.,.002),shift=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
bool inside=flames>0.&&t0>=lick;float dt=inside?fine:rough,t=t0+dt*shift;
vec3 light=vec3(0.);float T=1.;vec2 last=vec2(1e9);
for(int i=0;i<N&&t<t1;i++,t+=dt){
if(flames>0.&&!inside&&t>=lick&&t<out_){inside=true;t=lick+fine*shift;}
else if(inside&&t>=out_)inside=false;
dt=inside?fine:rough;
vec3 p=o+d*t;
float s=0.,h=p.y-${bedM};
if(tip>0.&&h>-.16&&h<${reach.fire}.){
vec4 a=gas(max(h,0.)/${reach.fire}.,0.),b=gas(max(h,0.)/${reach.fire}.,1.);
// Eddies ride with the gas: they keep their place in time since release.
// Below the first solved height the gas is still rising through the logs.
float y=h/tip,age=time-a.z-min(h,0.)*2.,beat=sin(6.2832*puffs*age);
vec2 c=around(aside(p.xz,h,a,b),p.xz,p.y);
vec2 bend=vec2(puff(vec3(.2+c.x*.6,-age*.9,.7)),puff(vec3(.6,-age*.9,.1+c.y*.6)))-.5;
c+=bend*a.w*3.2*clamp(y,0.,1.4);
vec3 curl=vec3(c.x*3.4,-age*1.7,c.y*3.4);
c+=(vec2(puff(curl+.37),puff(curl.zyx+.71))-.5)*a.w*2.5*clamp(y+.15,0.,1.);
float r=length(c)/(a.w*(1.+.2*beat*smoothstep(.1,.7,y)));
if(r<2.6){
float body=exp(-r*r);
float eddy=puff(vec3(c.x*3.6,-age*2.3,c.y*3.6))*.5+puff(vec3(c.x*8.3+.3,-age*4.4,c.y*8.3))*.33+puff(vec3(c.x*19.,-age*8.,c.y*19.+.6))*.17;
// Wood feeds the fire where its surface burns, so it starts as separate tongues.
float tongue=puff(vec3(c.x*4.3+.1,-age*.55,c.y*4.3+.8))-.5;
// McCaffrey's flame always burns where the mean gas is 850 °C above the air and
// is gone where it is 320 °C above. In between it burns part of the time.
float share=body*quench*(b.x-air)/1000.;
// A pot in the way of the column stops the flames at its base.
share*=mix(1.,vessel.y==0.?1.:smoothstep(.1,.3,length(gas((.7-${bedM})/${reach.fire}.,0.).xy)),smoothstep(.66,.74,p.y));
float lit=1.9*(share-.6)-2.2*max(0.,y-.75)+(eddy-.5)*3.6+tongue*(4.2+2.*min(y,1.))+.16*beat*min(y,1.)-2.*smoothstep(.25,.05,share);
// Soot burns in thin sheets around the fuel gas, so the core is partly hollow.
// Soot glows in thin folded sheets with clearer gas between them.
float fold=puff(vec3(c.x*3.7+.4,-age*1.5,c.y*3.7+.2))+.35*puff(vec3(c.x*9.,-age*3.6+.3,c.y*9.))-.675;
fold*=14.14;if(last.x>1e8)last=vec2(fold,lit);
float ply=mean(last.x,fold),jump=.5*abs(lit-last.y);
float next=lit;lit=.5*(lit+last.y);last=vec2(fold,next);
float soot=smoothstep(-.02-jump,.09+jump,lit)*mix(1.,.4,smoothstep(.1,.6,lit))*mix(.1,1.,ply)*smoothstep(-.17,-.05,h);
if(soot>0.){light+=T*glow(smoothstep(0.,.85,lit)*.95+.05)*(.3+2.4*smoothstep(.05,.8,lit))*soot*dt*${soots.adds};T*=exp(-soot*dt*${soots.takes});}
s=b.y*body*max(0.,1.+(eddy-.5)*4.)*(1.-soot)*smoothstep(.5,1.1,y);}}
for(int j=0;j<2;j++){
vec4 mouth=j==0?mouth:hearth;h=p.y-mouth.y;
if(steaming[j]>0.&&h>0.&&h<${reach.steam}){
vec4 a=gas(h/${reach.steam},float(2*j+2)),b=gas(h/${reach.steam},float(2*j+3));
float age=time-a.z;
vec2 c=aside(p.xz-mouth.xz,h,a,b);
// The solved plume starts at a point. Over a pot it starts as wide as the water,
// drawn with the same amount of mist spread over that width.
float lean=a.w;a.w=length(vec2(a.w,mouth.w));b.y*=lean*lean/(a.w*a.w);
vec2 bend=vec2(puff(vec3(.9,-age*.8,.3)),puff(vec3(.1,-age*.8,.5)))-.5;
c+=bend*a.w*3.*smoothstep(0.,.3,h);
float r=length(c)/a.w;
s+=b.y*exp(-r*r)*max(0.,1.+(puff(vec3(c.x*2.6,-age*1.7,c.y*2.6))-.5)*4.5+(puff(vec3(c.x*7.1+.4,-age*4.1,c.y*7.1))-.5)*2.4)*(.35+1.3*puff(vec3(.27,-age*.75,.61)))*smoothstep(${reach.steam},${(reach.steam * 0.6).toFixed(2)},h);}}
if(s>.001){
float g=.76,m=dot(d,sun);
float phase=.0796*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)+.03;
light+=T*(1.-exp(-s*dt))*(sunlight*phase+vec3(.34,.42,.52));
T*=exp(-s*dt);}
if(T<.02)break;}
result=vec4(light,1.-T);
}`,
		}),
	);
	mesh.frustumCulled = false;
	mesh.onBeforeRender = (_, __, camera) => {
		// View space keeps distances, so a point need not be moved to the world.
		uniforms.unproject.value.copy(camera.projectionMatrixInverse);
	};
	const light = new T.PointLight(0xffa35c, 0, 6);
	light.position.y = 0.42;
	// Committed simulation time drives every sprite, so replay repeats the picture.
	const count = 46;
	const seeds = Array.from({ length: count }, (_, i) => {
		const r = (k: number) => {
			const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
			return s - Math.floor(s);
		};
		return [r(1), r(2), r(3), r(4)];
	});
	const sparks = new T.InstancedMesh(
		new T.PlaneGeometry(0.0028, 0.008),
		new T.MeshBasicMaterial({ color: new T.Color(9, 2.4, 0.35) }),
		count,
	);
	sparks.frustumCulled = false;
	const pose = new T.Object3D();
	const group = new T.Group();
	group.add(light, sparks);
	return {
		/** Drawn by the film after the solid picture, not by the scene. */
		gas: mesh,
		group,
		uniforms,
		/** An open vessel of this radius steams at y, or 0 for the kettle's spout. */
		steamFrom(radius: number, y: number) {
			if (radius) uniforms.mouth.value.set(0, y, 0, radius);
			else uniforms.mouth.value.copy(spout);
		},
		animate(
			t: number,
			fire: ReturnType<typeof flame>,
			vapour: ReturnType<typeof steam>,
			hiss: ReturnType<typeof steam>,
			airC: number,
			wind: T.Vector2,
		) {
			uniforms.time.value = t;
			uniforms.air.value = airC;
			uniforms.tip.value = fire.tipM;
			uniforms.puffs.value = fire.puffHz;
			uniforms.steaming.value.set(vapour.steamKgPerS, hiss.steamKgPerS);
			uniforms.wind.value.copy(wind);
			// The box holds both columns, wherever the wind has taken them.
			const { low, high } = uniforms;
			low.value.set(-0.5, 0.02, -0.5);
			high.value.set(0.5, bedM + reach.fire, 0.5);
			for (const [k, column, foot] of [
				[0, fire.column, 0],
				[2, vapour.column, 1],
				[4, hiss.column, 2],
			] as [number, Gas, number][])
				for (const [i, g] of column.entries()) {
					const at =
						foot === 1
							? uniforms.mouth.value
							: { x: 0, z: 0, w: foot ? bedRadiusM : 0 };
					const [x, z] = g.driftM;
					table.set([x, z, g.ageS, g.radiusM], 4 * (k * samples + i));
					table.set(
						[g.gasC, g.extinctionPerM, g.speedMps, 0],
						4 * ((k + 1) * samples + i),
					);
					const wide = 2 * Math.hypot(g.radiusM, at.w);
					low.value.x = Math.min(low.value.x, at.x + x - wide);
					low.value.z = Math.min(low.value.z, at.z + z - wide);
					high.value.x = Math.max(high.value.x, at.x + x + wide);
					high.value.z = Math.max(high.value.z, at.z + z + wide);
				}
			const half = column.image.data as Uint16Array;
			for (let i = 0; i < table.length; i++)
				half[i] = T.DataUtils.toHalfFloat(table[i]);
			column.needsUpdate = true;
			mesh.position.addVectors(low.value, high.value).multiplyScalar(0.5);
			mesh.scale.subVectors(high.value, low.value);
			mesh.visible =
				fire.releasedW > 0 || vapour.steamKgPerS > 0 || hiss.steamKgPerS > 0;
			const beat = 2 * Math.PI * fire.puffHz * t;
			// host input: brightness of the drawn lamp in this exposure.
			const lamp = fire.radiatedW * 0.00013;
			light.intensity =
				lamp * (1 + 0.14 * Math.sin(beat) + 0.08 * Math.sin(2.7 * beat));
			// host input: how many drawn sparks fly.
			const lively = fire.releasedW / 35000;
			for (const [i, [a, b, c, e]] of seeds.entries()) {
				// A spark is carried by the gas and burns out within about a second.
				const life = 0.5 + 0.5 * e;
				const age = (t / life + a) % 1;
				const next = fire.column.findIndex((g) => g.ageS >= age * life);
				const g = fire.column[next < 0 ? samples - 1 : next];
				const swirl = b * 6.28 + age * (3 + 4 * c);
				const out = g.radiusM * (0.4 + c);
				pose.position.set(
					out * Math.cos(swirl) + g.driftM[0],
					bedM + (reach.fire * (next < 0 ? samples - 1 : next)) / (samples - 1),
					out * Math.sin(swirl) + g.driftM[1],
				);
				pose.rotation.y = swirl;
				pose.scale.setScalar(b < lively ? Math.sqrt(1 - age) : 0);
				pose.updateMatrix();
				sparks.setMatrixAt(i, pose.matrix);
			}
			sparks.instanceMatrix.needsUpdate = true;
		},
	};
}
