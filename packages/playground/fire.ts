import type { flame, steam } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { reach, samples } from "./world.ts";

// Draws the mean gas that Rust computes over the fire and the spout. Where the gas
// is, how fast it rises, how hot and how opaque it is come from those columns.
// The noise that tears it into tongues and wisps is drawn, not simulated.
type Gas = ReturnType<typeof steam>["column"];
// The burning part of the stack is centred here, above the ground.
const bedM = 0.22;
const spout = new T.Vector3(0.308, 0.945, 0);
export function campfire(sun: T.Vector3, sunlight: T.Color) {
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
	// Rows: fire drift xz, age, radius, then gas °C, extinction, speed. Same for steam.
	const table = new Float32Array(samples * 4 * 4);
	const column = new T.DataTexture(
		new Uint16Array(table.length),
		samples,
		4,
		T.RGBAFormat,
		T.HalfFloatType,
	);
	column.minFilter = column.magFilter = T.LinearFilter;
	const uniforms = {
		cloud: { value: cloud },
		column: { value: column },
		time: { value: 0 },
		air: { value: 0 },
		tip: { value: 0 },
		puffs: { value: 0 },
		steaming: { value: 0 },
		wind: { value: new T.Vector2() },
		low: { value: new T.Vector3() },
		high: { value: new T.Vector3() },
		sun: { value: sun },
		sunlight: { value: sunlight },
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
uniform sampler3D cloud;uniform sampler2D column;
uniform float time,air,tip,puffs,steaming;uniform vec2 wind;uniform vec3 low,high,sun,sunlight;
float puff(vec3 p){return texture(cloud,p).r;}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec4 gas(float h,float row){return texture(column,vec2((h*${samples - 1}.+.5)/${samples}.,(row+.5)/4.));}
// Offset from the axis, measured across a plume that the wind has laid over. It
// starts level: gas at rest on the bed has no direction of its own yet.
vec2 aside(vec2 p,float h,vec4 a,vec4 b){
vec2 d=p-a.xy;float u=length(wind);
if(u>.01){vec2 w=wind/u;d+=w*dot(d,w)*(b.z/length(vec2(b.z,u))-1.)*clamp(h/(2.*a.w),0.,1.);}
return d;}
// Entry distance into the kettle, the only solid the flames wrap around.
float kettle(vec3 o,vec3 d){
vec3 s=vec3(.215,.115,.215);o=(o-vec3(0.,.82,0.))/s;d/=s;
float a=dot(d,d),b=dot(o,d),k=b*b-a*(dot(o,o)-1.);
return k<0.||-b-sqrt(k)<0.?1e9:(-b-sqrt(k))/a;}
// Glow of soot at a temperature, from Wien's law at 610, 550 and 465 nm.
// A camera's green pixels also see some red, which turns the glow yellow.
vec3 glow(float kelvin){vec3 c=exp(vec3(15.72)-vec3(23587.,26160.,30942.)/kelvin);return vec3(c.r,c.g*1.35+.09*c.r,c.b+.02*c.g);}
void main(){
vec3 o=cameraPosition,d=normalize(at-o);
vec3 a0=(low-o)/d,b0=(high-o)/d,lo=min(a0,b0),hi=max(a0,b0);
float t0=max(0.,max(lo.x,max(lo.y,lo.z))),t1=min(min(hi.x,min(hi.y,hi.z)),kettle(o,d));
if(t1<=t0)discard;
// Wind stretches the box. Find the part of the ray that meets gas first.
float from=1e9,to=-1.,wide=(t1-t0)/40.;
for(int i=0;i<=40;i++){
vec3 p=o+d*(t0+wide*float(i));
float h=(p.y-${bedM})/${reach.fire}.;bool near=false;
if(tip>0.&&h>-.05&&h<1.05){vec4 a=gas(clamp(h,0.,1.),0.);near=length(aside(p.xz,h*${reach.fire}.,a,gas(clamp(h,0.,1.),1.)))<2.6*a.w+wide;}
h=(p.y-${spout.y})/${reach.steam};
if(steaming>0.&&h>-.05&&h<1.05){vec4 a=gas(clamp(h,0.,1.),2.);near=near||length(aside(p.xz-vec2(${spout.x},0.),h*${reach.steam},a,gas(clamp(h,0.,1.),3.)))<2.6*a.w+wide;}
if(near){from=min(from,t0+wide*float(i-1));to=t0+wide*float(i+1);}}
if(to<0.)discard;
t0=max(t0,from);t1=min(t1,to);
const int N=72;
float dt=(t1-t0)/float(N),t=t0+dt*hash(gl_FragCoord.xy);
vec3 light=vec3(0.);float T=1.;
for(int i=0;i<N;i++,t+=dt){
vec3 p=o+d*t;
float s=0.,h=p.y-${bedM};
if(tip>0.&&h>-.16&&h<${reach.fire}.){
vec4 a=gas(max(h,0.)/${reach.fire}.,0.),b=gas(max(h,0.)/${reach.fire}.,1.);
// Eddies ride with the gas: they keep their place in time since release.
float y=h/tip,age=time-a.z,beat=sin(6.2832*puffs*age);
vec2 c=aside(p.xz,h,a,b);
vec2 bend=vec2(puff(vec3(.2+c.x*.6,-age*.9,.7)),puff(vec3(.6,-age*.9,.1+c.y*.6)))-.5;
c+=bend*a.w*3.2*clamp(y,0.,1.4);
float r=length(c)/(a.w*(1.+.2*beat*smoothstep(.1,.7,y)));
if(r<2.6){
float body=exp(-r*r);
float eddy=puff(vec3(c.x*3.6,-age*1.9,c.y*3.6))*.55+puff(vec3(c.x*8.3+.3,-age*3.7,c.y*8.3))*.3+puff(vec3(c.x*19.,-age*7.3,c.y*19.+.6))*.15;
// McCaffrey's flame always burns where the mean gas is 850 °C above the air and
// is gone where it is 320 °C above. In between it burns part of the time.
float share=body*(b.x-air)/1000.;
// A pot in the way of the column stops the flames at its base.
share*=mix(1.,smoothstep(.1,.3,length(gas((.7-${bedM})/${reach.fire}.,0.).xy)),smoothstep(.66,.74,p.y));
float lit=2.*(share-.55)+(eddy-.5)*3.6+.16*beat*min(y,1.)-2.*smoothstep(.25,.05,share);
// Soot burns in thin sheets around the fuel gas, so the core is partly hollow.
float soot=smoothstep(-.05,.14,lit)*mix(1.,.22,smoothstep(.2,.8,lit))*smoothstep(-.16,.02,h);
if(soot>0.){light+=T*glow(mix(1380.,1640.,smoothstep(0.,.6,lit)))*soot*dt*FLAME;T*=exp(-soot*dt*2.5);}
s=b.y*body*max(0.,1.+(eddy-.5)*4.)*(1.-soot)*smoothstep(.5,1.1,y);}}
h=p.y-${spout.y};
if(steaming>0.&&h>0.&&h<${reach.steam}){
vec4 a=gas(h/${reach.steam},2.),b=gas(h/${reach.steam},3.);
float age=time-a.z;
vec2 c=aside(p.xz-vec2(${spout.x},0.),h,a,b);
vec2 bend=vec2(puff(vec3(.9,-age*.8,.3)),puff(vec3(.1,-age*.8,.5)))-.5;
c+=bend*a.w*3.*smoothstep(0.,.3,h);
float r=length(c)/a.w;
s+=b.y*exp(-r*r)*max(0.,1.+(puff(vec3(c.x*2.6,-age*1.7,c.y*2.6))-.5)*4.5)*smoothstep(${reach.steam},${(reach.steam * 0.6).toFixed(2)},h);}
if(s>.001){
float g=.76,m=dot(d,sun);
float phase=.0796*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)+.03;
light+=T*(1.-exp(-s*dt))*(sunlight*phase+vec3(.34,.42,.52));
T*=exp(-s*dt);}
if(T<.02)break;}
result=vec4(light,1.-T);
}`.replace("FLAME", "13."),
		}),
	);
	mesh.renderOrder = 3;
	mesh.frustumCulled = false;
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
		new T.PlaneGeometry(0.0045, 0.014),
		new T.MeshBasicMaterial({ color: new T.Color(9, 2.4, 0.35) }),
		count,
	);
	sparks.frustumCulled = false;
	const pose = new T.Object3D();
	const group = new T.Group();
	group.add(mesh, light, sparks);
	return {
		group,
		uniforms,
		animate(
			t: number,
			fire: ReturnType<typeof flame>,
			vapour: ReturnType<typeof steam>,
			airC: number,
			wind: T.Vector2,
		) {
			uniforms.time.value = t;
			uniforms.air.value = airC;
			uniforms.tip.value = fire.tipM;
			uniforms.puffs.value = fire.puffHz;
			uniforms.steaming.value = vapour.steamKgPerS;
			uniforms.wind.value.copy(wind);
			// The box holds both columns, wherever the wind has taken them.
			const { low, high } = uniforms;
			low.value.set(-0.5, 0.02, -0.5);
			high.value.set(0.5, bedM + reach.fire, 0.5);
			for (const [k, column, foot] of [
				[0, fire.column, 0],
				[2, vapour.column, spout.x],
			] as [number, Gas, number][])
				for (const [i, g] of column.entries()) {
					const [x, z] = g.driftM;
					table.set([x, z, g.ageS, g.radiusM], 4 * (k * samples + i));
					table.set(
						[g.gasC, g.extinctionPerM, g.speedMps, 0],
						4 * ((k + 1) * samples + i),
					);
					const wide = 2 * g.radiusM;
					low.value.x = Math.min(low.value.x, foot + x - wide);
					low.value.z = Math.min(low.value.z, z - wide);
					high.value.x = Math.max(high.value.x, foot + x + wide);
					high.value.z = Math.max(high.value.z, z + wide);
				}
			const half = column.image.data as Uint16Array;
			for (let i = 0; i < table.length; i++)
				half[i] = T.DataUtils.toHalfFloat(table[i]);
			column.needsUpdate = true;
			mesh.position.addVectors(low.value, high.value).multiplyScalar(0.5);
			mesh.scale.subVectors(high.value, low.value);
			mesh.visible = fire.releasedW > 0 || vapour.steamKgPerS > 0;
			const beat = 2 * Math.PI * fire.puffHz * t;
			light.intensity =
				fire.radiatedW *
				0.0005 *
				(1 + 0.14 * Math.sin(beat) + 0.08 * Math.sin(2.7 * beat));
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
				pose.scale.setScalar(
					fire.releasedW > 0 && b < fire.releasedW / 35000
						? Math.sqrt(1 - age)
						: 0,
				);
				pose.updateMatrix();
				sparks.setMatrixAt(i, pose.matrix);
			}
			sparks.instanceMatrix.needsUpdate = true;
		},
	};
}
