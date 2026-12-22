import * as T from "three";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";

// Illustrative flame, smoke and steam. Heat input sets the flame and committed
// evaporation sets the steam. No combustion or gas flow is simulated.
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
	const uniforms = {
		cloud: { value: cloud },
		time: { value: 0 },
		heat: { value: 0 },
		steam: { value: 0 },
		lean: { value: new T.Vector2() },
		sun: { value: sun },
		sunlight: { value: sunlight },
	};
	const size = new T.Vector3(1.8, 2.9, 1.8);
	const mesh = new T.Mesh(
		new T.BoxGeometry(...size.toArray()).translate(0, size.y / 2 + 0.02, 0),
		new T.ShaderMaterial({
			glslVersion: T.GLSL3,
			transparent: true,
			premultipliedAlpha: true,
			depthWrite: false,
			side: T.BackSide,
			depthTest: false,
			uniforms,
			vertexShader:
				"out vec3 at;void main(){at=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
			fragmentShader: /* glsl */ `
precision highp sampler3D;
in vec3 at;out vec4 result;
uniform sampler3D cloud;uniform float time,heat,steam;uniform vec2 lean;uniform vec3 sun,sunlight;
float puff(vec3 p){return texture(cloud,p).r;}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
// Entry distance into the kettle, the only solid the flames wrap around.
float kettle(vec3 o,vec3 d){
vec3 s=vec3(.215,.115,.215);o=(o-vec3(0.,.82,0.))/s;d/=s;
float a=dot(d,d),b=dot(o,d),k=b*b-a*(dot(o,o)-1.);
return k<0.||-b-sqrt(k)<0.?1e9:(-b-sqrt(k))/a;}
void main(){
vec3 o=cameraPosition,d=normalize(at-o);
vec3 a=(vec3(-.9,.02,-.9)-o)/d,b=(vec3(.9,2.92,.9)-o)/d;
vec3 lo=min(a,b),hi=max(a,b);
float t0=max(0.,max(lo.x,max(lo.y,lo.z))),t1=min(min(hi.x,min(hi.y,hi.z)),kettle(o,d));
if(t1<=t0)discard;
const int N=72;
float dt=(t1-t0)/float(N),t=t0+dt*hash(gl_FragCoord.xy);
float power=sqrt(heat),H=.3+.42*power;
vec3 light=vec3(0.);float T=1.;
for(int i=0;i<N;i++,t+=dt){
vec3 p=o+d*t;
float h=p.y-.1;
vec3 q=p;q.xz-=lean*h*h*.35;
// Flame tongues: a rising field bends the body, a finer one tears its edge.
float y=h/H;
if(heat>.01&&y>-.1&&y<1.5){
vec3 bend=vec3(puff(vec3(q.x*.7,q.y*.55-time*.62,q.z*.7))-.5,0.,puff(vec3(q.z*.7+.4,q.y*.55-time*.62,q.x*.7+.2))-.5);
vec3 f=q+bend*clamp(y,0.,1.)*.42;
float R=.27*power*(1.-.72*smoothstep(.0,1.15,y))+.02;
float tongues=puff(vec3(f.x*2.1,f.y*.62-time*1.25,f.z*2.1));
float fine=puff(vec3(f.x*4.7+.3,f.y*1.7-time*2.1,f.z*4.7));
float core=1.-length(f.xz)/R+(tongues-.5)*2.6+(fine-.5)*.9-smoothstep(.1,1.35,y)*1.25;
float k=smoothstep(.18,.62,core)*smoothstep(-.1,.12,y);
if(k>0.){
float hot=clamp(core*.75-y*.35,0.,1.);
vec3 c=mix(vec3(1.,.13,.012),vec3(1.,.42,.075),smoothstep(.08,.42,hot));
c=mix(c,vec3(1.,.72,.3),smoothstep(.42,.95,hot));
light+=T*c*k*(2.2+6.5*hot)*dt*3.4;
T*=exp(-k*dt*1.6);}}
// Thin smoke above the flame and steam above lid and spout.
float up=p.y-(.12+H*.75);
float s=0.;
if(up>0.&&heat>.01){
float w=.13+.2*up;vec2 c=q.xz+(vec2(puff(vec3(.2,q.y*.33-time*.22,.7)),puff(vec3(.6,q.y*.33-time*.22,.1)))-.5)*up*.75;
s=.55*power*exp(-dot(c,c)/(w*w))*smoothstep(0.,.35,up)*smoothstep(.42,.72,puff(vec3(c.x*1.1,q.y*.6-time*.42,c.y*1.1)));}
float v=p.y-.93;
if(v>0.&&steam>.001){
float w=.05+.17*v;
vec2 c=q.xz-vec2(.29*(1.-smoothstep(.0,.5,v)),0.)+(vec2(puff(vec3(.9,q.y*.5-time*.4,.3)),puff(vec3(.1,q.y*.5-time*.4,.5)))-.5)*v*.7;
s+=5.*steam*exp(-dot(c,c)/(w*w))*smoothstep(0.,.05,v)*exp(-v*1.4)*smoothstep(.35,.65,puff(vec3(c.x*2.1,q.y*1.2-time*.8,c.y*2.1)));}
if(s>.001){
float g=.76,m=dot(d,sun);
float phase=.0796*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)+.03;
light+=T*(1.-exp(-s*dt))*(sunlight*phase+vec3(.34,.42,.52));
T*=exp(-s*dt);}
if(T<.02)break;}
float edge=smoothstep(2.92,2.1,o.y+d.y*t1);
result=vec4(light,1.-T);
}`,
		}),
	);
	mesh.renderOrder = 3;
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
		animate(t: number, watts: number, wind: T.Vector2, steam: number) {
			uniforms.time.value = t;
			uniforms.heat.value = watts / 3200;
			uniforms.steam.value = steam;
			const lean = uniforms.lean.value;
			lean.copy(wind).multiplyScalar(0.35).clampLength(0, 1.4);
			light.intensity =
				watts * 0.0007 * (1 + 0.12 * Math.sin(t * 13) + 0.1 * Math.sin(t * 31));
			for (const [i, [a, b, c, e]] of seeds.entries()) {
				const age = (t * (0.35 + 0.3 * e) + a) % 1;
				const swirl = b * 6.28 + age * (3 + 4 * c);
				const reach = 0.05 + 0.2 * age + 0.1 * c;
				pose.position.set(
					reach * Math.cos(swirl) + lean.x * 0.35 * (age * 1.6) ** 2,
					0.18 + age * (1.1 + 0.8 * c),
					reach * Math.sin(swirl) + lean.y * 0.35 * (age * 1.6) ** 2,
				);
				pose.rotation.y = swirl;
				pose.scale.setScalar(
					watts > 0 && b < watts / 5000 ? Math.sqrt(1 - age) : 0,
				);
				pose.updateMatrix();
				sparks.setMatrixAt(i, pose.matrix);
			}
			sparks.instanceMatrix.needsUpdate = true;
		},
	};
}
