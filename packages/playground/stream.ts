import { type jet, physicalLaw } from "@snapfzz/physz/environment.js";
import * as T from "three";
import type { Incident } from "./brigade.ts";
import { pattern } from "./world.ts";

// Draws the water of a nozzle: a rope as clear as glass, the white body it tears
// into, drops, and what a surface throws back. PhysZ solves the arc, where it ends,
// how much splatters and the flight of the drops. How the body tears is drawn.
const points = 33;
/** Paths of the water that a surface throws back, and the points of each. */
const arcs = 24;
const beads = 8;
/** What a stream throws back where it ends, on ground at height 0. */
export function spatter(
	{ path, hitMps, normal }: ReturnType<typeof jet>,
	lake: boolean,
) {
	const row = physicalLaw(
		"spatter",
		hitMps,
		pattern.gravityMps2,
		normal[1],
		Number(lake),
		Math.max(0, path[path.length - 1][1]),
		arcs,
		beads,
	);
	const [sagPerM, reachM, steep, torn, awayM, radiusM] = row;
	return {
		sagPerM,
		reachM,
		steep,
		torn,
		awayM,
		radiusM,
		flights: row.slice(6),
	};
}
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

/** What every volume needs: where the ray enters and where something solid ends it. */
const volume = `precision highp sampler3D;
in vec3 at;out vec4 result;
uniform sampler3D cloud;uniform highp sampler2D behind;uniform vec2 full;uniform mat4 unproject;
uniform vec3 low,high,sun,sunlight,sky;uniform float time,flow,glow;
float puff(vec3 p){return texture(cloud,p).r;}
bool clip(out vec3 o,out vec3 d,out float t0,out float t1){
o=cameraPosition;d=normalize(at-o);
vec4 solid=unproject*vec4(vec3(gl_FragCoord.xy/full,texture(behind,gl_FragCoord.xy/full).r)*2.-1.,1.);
vec3 a0=(low-o)/d,b0=(high-o)/d,lo=min(a0,b0),hi=max(a0,b0);
t0=max(0.,max(lo.x,max(lo.y,lo.z)));t1=min(min(hi.x,min(hi.y,hi.z)),length(solid.xyz/solid.w));return t1>t0;}
float jitter(){return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}
// White water passes light on many times: it is nearly as bright as snow where the
// sun meets it, and glows when the sun is behind it.
vec3 shine(vec3 d,float open){float g=.55,m=dot(d,sun);
return sky*(.4+.6*open)+sunlight*((.0796*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)*.5+.03)*open+.11*open*open)+vec3(1.,.44,.14)*glow*(.5+.7*open);}`;

const jetBody = `
uniform vec4 way[${points}];uniform vec3 run;uniform float bore;
float reach;vec3 along,e1,e2;
vec4 on(float q){float k=clamp(q,0.,.9999)*${points - 1}.;int i=int(k);return mix(way[i],way[i+1],k-float(i));}
float thick(float m){return bore*.5+.0078*m;}
// Above 0 inside the water. Lumps and threads ride along and tear its skin.
float body(vec3 p,out float m,out vec2 c,out float left,out float cave){
float q=dot(p-way[0].xyz,along)/reach;vec4 w=on(q);m=clamp(q,0.,1.)*reach;left=time-w.w;
vec3 off=p-w.xyz;c=vec2(dot(off,e1),dot(off,e2));
float torn=smoothstep(.2,5.,m),core=thick(m);
c+=(vec2(puff(vec3(.21,left*1.9,.4)),puff(vec3(.67,left*1.9,.9)))-.5)*(.02+.035*m)*torn;
if(length(c)>4.*core)return -3.;
vec2 u=c/(core*7.);
float lump=puff(vec3(u.x*.9,left*2.6,u.y*.9)),thread=puff(vec3(u.x*2.9+.3,left*4.1,u.y*2.9)),fine=puff(vec3(u.x*7.,left*9.,u.y*7.+.6));
cave=.4*lump+.38*thread+.22*fine;
if(q<0.||q>1.)return -1.;
return 1.-1.5*smoothstep(7.,21.,m)+mix(.12,1.,torn)*(1.+.5*smoothstep(8.,20.,m))*(2.4*(lump-.5)+1.9*(thread-.5)+1.*(fine-.5))-length(c)/core;}
void main(){vec3 o,d;float t0,t1;if(!clip(o,d,t0,t1))discard;
float from=1e9,to=-1.;reach=length(run);along=run/reach;
e1=normalize(cross(along,vec3(0.,1.,0.)));e2=cross(e1,along);
// Where the ray is near the arc, piece by piece.
for(int i=0;i<16;i++){vec3 a=way[2*i].xyz,b=way[2*i+2].xyz,e=b-a;float W=.03+3.2*thick(reach*float(i+1)/16.);
float len=length(e);e/=len;vec3 w=o-a;float c=dot(d,e),k=1.-c*c,ta=-dot(w,d),tb=ta+c*len;
float tc=k>1e-5?(c*dot(w,e)-dot(w,d))/k:ta;vec3 off=w+d*tc;off-=e*dot(off,e);float far=length(off);
if(far>W)continue;float half_=sqrt(W*W-far*far)/sqrt(max(k,1e-5));
float x=max(tc-half_,min(ta,tb)-W),y=min(tc+half_,max(ta,tb)+W);if(y>x){from=min(from,x);to=max(to,y);}}
t0=max(t0,from);t1=min(t1,to);if(t1<=t0)discard;
const int N=40;float dt=(t1-t0)/float(N),t=t0+dt*jitter(),best=-9.,at_=t0,m,left,cave;vec2 c;
for(int i=0;i<N;i++,t+=dt){float f=body(o+d*t,m,c,left,cave);if(f>best){best=f;at_=t;}if(f>0.)break;}
if(best>0.){float x=at_-dt,y=at_;for(int i=0;i<4;i++){float h=.5*(x+y);if(body(o+d*h,m,c,left,cave)>0.)y=h;else x=h;}at_=y;}
// Pixels that the water just misses are half covered.
float cover=smoothstep(-.35,.05,best);if(cover<.01)discard;
vec3 p=o+d*at_;float f=body(p,m,c,left,cave),m_,l_,k_;vec2 c_;float e=thick(m)*.22;
vec3 n=normalize(vec3(f)-vec3(body(p+vec3(e,0.,0.),m_,c_,l_,k_),body(p+vec3(0.,e,0.),m_,c_,l_,k_),body(p+vec3(0.,0.,e),m_,c_,l_,k_))-d*1e-4);
float lit=clamp((dot(n,sun)+.45)/1.45,0.,1.),deep=smoothstep(.22,.62,cave);
vec3 back=reflect(d,n);float rim=.02+.6*pow(1.-clamp(-dot(d,n),0.,1.),4.);
vec3 light=sky*(.35+.4*(n.y*.5+.5))*mix(.5,1.1,deep)
+sunlight*(.2*lit*mix(.35,1.,deep)+.05*pow(max(0.,dot(d,sun)),6.)+.5*pow(max(0.,dot(back,sun)),70.))
+rim*sky*1.46+vec3(1.,.36,.09)*glow*(.35+.4*deep);
float a=cover*flow*smoothstep(.25,1.9,m+1.1*(cave-.5));
result=vec4(light*a,a);}`;

const burst = `
uniform vec3 hit,face,run;uniform float share,high_,loose,sag,far_;uniform vec3 stain;
void main(){vec3 o,d;float t0,t1;if(!clip(o,d,t0,t1))discard;
const int N=34;float dt=(t1-t0)/float(N),t=t0+dt*jitter(),T=1.;vec3 light=vec3(0.);
vec3 e1=normalize(cross(face,abs(face.y)>.7?vec3(1.,0.,0.):vec3(0.,1.,0.))),e2=cross(face,e1);
for(int i=0;i<N;i++,t+=dt){vec3 p=o+d*t-hit;float y=dot(p,face);if(y<-.05)continue;
vec2 g=vec2(dot(p,e1),dot(p,e2));float R=length(g)+1e-3;vec2 way=g/R;
// A slanting stream throws most of its water onwards.
vec3 onward=normalize(run);float ahead=dot(way,vec2(dot(onward,e1),dot(onward,e2)));float Q=R*(1.-.55*ahead);
// Sheets of drops race outwards, low over the surface, and sag on their way.
g.y+=sag*R*R*(1.-abs(face.y))*(e2.y>0.?1.:-1.);
float slant=y/(.1+high_*R),rush=time*3.1;
// host input: the drawn thickness of the sheet. Its reach is solved.
float near=exp(-slant*slant)*exp(-Q/far_)*smoothstep(1.4,.8,length(p))*smoothstep(-.04,.02,y),heart=exp(-dot(p,p)/.022)*1.4;
if(near+heart<.012)continue;
float ray=puff(vec3(way*.6+.5+.13*rush,R*.7-rush*.55)),clot=puff(vec3(g*1.7-way*rush*.62,y*1.6-rush*(.62*loose-.2))),fine=puff(vec3(g*5.5-way*rush*1.7,mix(y*5.5,y*2.-rush*1.9,loose))),grit=puff(vec3(g*13.-way*rush*3.1,mix(y*13.,y*5.-rush*3.3,loose)));
float n=.26*ray+.34*clot+.24*fine+.16*grit;
// The sheet is whole at the middle and falls apart into drops further out.
float sheet=near*smoothstep(0.,.1,n-mix(.4,.74,smoothstep(0.,.8,Q))-loose*(.1+.2*min(1.,length(p))));
float s=(sheet*mix(44.,34.,loose)+heart*mix(70.,30.,loose)*n)*share*flow;if(s<.004)continue;
float open=clamp(.4+2.2*(n-.5)+.45*dot(normalize(p+face*.1),sun),.06,1.);
float k=1.-exp(-s*dt);light+=T*k*shine(d,open)*stain;T*=1.-k;if(T<.02)break;}
result=vec4(light,1.-T);}`;

/** Edge that water drips from: half its length, its height and depth. */
export type Edge = { half: number; at: [number, number]; columns: number };

export function stream(
	sun: T.Vector3,
	sunlight: T.Color,
	/** Light from all around. */
	sky: T.Color,
	time: { value: number },
	/** Lends its noise and the depth of the solid picture. The water is drawn over
	 * it, at full size: that layer is smaller and smoothed, which turns water to fog. */
	gas: { material: { uniforms: Record<string, T.IUniform> } },
	camera: T.PerspectiveCamera,
	day: { environment: T.Texture | null; environmentRotation: T.Euler },
	edge: Edge,
) {
	const { cloud, behind } = gas.material.uniforms;
	const list = () => Array.from({ length: points }, () => new T.Vector3());
	const water = {
		path: { value: list() },
		way: { value: Array.from({ length: points }, () => new T.Vector4()) },
		run: { value: new T.Vector3(0, 0, -1) },
		flow: { value: 0 },
		air: { value: 1 },
		reach: { value: 10 },
		// Where the stream hit in the last half second, so splashes stay behind.
		ends: { value: Array.from({ length: 16 }, () => new T.Vector3()) },
		hit: { value: new T.Vector3() },
		face: { value: new T.Vector3(0, 0, 1) },
		share: { value: 0 },
		high_: { value: 0.4 },
		// 1 where the water flies up in separate jets, off the ground and the lake.
		loose: { value: 0 },
		/** How the sheet over the surface falls, 1/m, and how far it goes, m. */
		sag: { value: 0.16 },
		far_: { value: 0.42 },
		/** The solved paths and their seconds. */
		arcs: {
			value: Array.from({ length: arcs * beads }, () => new T.Vector3()),
		},
		lasts: { value: new Array<number>(arcs).fill(1) },
		stain: { value: new T.Color(1, 1, 1) },
		bore: { value: 0.02 },
		glow: { value: 0 },
		drips: { value: new Array<number>(edge.columns).fill(0) },
		sun: { value: sun },
		sunlight: { value: sunlight },
		sky: { value: sky },
		cloud,
		behind,
		unproject: { value: new T.Matrix4() },
		full: { value: new T.Vector2(1, 1) },
		range: { value: new T.Vector2(camera.near, camera.far) },
		time,
	};
	const cube = new T.BoxGeometry(1, 1, 1);
	const box = (code: string) => {
		const ends = {
			low: { value: new T.Vector3() },
			high: { value: new T.Vector3() },
		};
		const mesh = new T.Mesh(
			cube,
			new T.ShaderMaterial({
				glslVersion: T.GLSL3,
				transparent: true,
				premultipliedAlpha: true,
				depthWrite: false,
				depthTest: false,
				side: T.BackSide,
				uniforms: { ...water, ...ends },
				vertexShader:
					"out vec3 at;void main(){vec4 p=modelMatrix*vec4(position,1.);at=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}",
				fragmentShader: volume + code,
			}),
		);
		mesh.frustumCulled = false;
		mesh.renderOrder = -1;
		mesh.visible = false;
		mesh.onBeforeRender = (_, __, seen) => {
			water.unproject.value.copy(seen.projectionMatrixInverse);
		};
		return {
			mesh,
			fit(around: T.Vector3[], far: number) {
				const { low, high } = ends;
				low.value.setScalar(Infinity);
				high.value.setScalar(-Infinity);
				for (const p of around) {
					low.value.min(p);
					high.value.max(p);
				}
				low.value.subScalar(far);
				high.value.addScalar(far);
				mesh.position.addVectors(low.value, high.value).multiplyScalar(0.5);
				mesh.scale.subVectors(high.value, low.value);
			},
		};
	};
	const long = box(jetBody);
	const splash = box(burst);

	const along = `uniform vec3 path[${points}];vec3 on(float s){float k=clamp(s,0.,.9999)*${points - 1}.;int i=int(k);return mix(path[i],path[i+1],k-float(i));}`;
	// Drops send most light onwards, so a stream before the sun is bright.
	const light = `uniform vec3 sun,sunlight,sky;uniform float glow;varying vec3 lit;varying float deep;
void shine(vec4 p){deep=-p.z;vec3 d=normalize(p.xyz)*mat3(viewMatrix);float g=.62,m=dot(d,sun);
lit=sky*.95+sunlight*(.0796*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)+.035)+vec3(1.,.36,.09)*glow;}`;
	const seen = `uniform highp sampler2D behind;uniform vec2 full,range;varying float deep;
float clear(){float z=texture2D(behind,gl_FragCoord.xy/full).r;return smoothstep(-.1,.02,range.x*range.y/(range.y-z*(range.y-range.x))-deep);}`;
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
	// Each quad is a drop smeared over the time the shutter is open.
	const bead = `${seen}varying vec3 lit;varying vec2 at;varying float dim,bright;void main(){vec2 d=(at-.5)*2.;float a=dim*(1.-d.y*d.y)*smoothstep(1.,.55,abs(d.x));if(a<.004)discard;a*=clear();gl_FragColor=vec4(lit*bright*a,a);}`;
	/** A quad from `p` to `q` in view space, at least one pixel wide. */
	const streak = `uniform vec2 full;void smear(vec4 p,vec4 q,float size,float cover){
vec2 way=q.xy/-q.z-p.xy/-p.z+vec2(1e-6,0.);way/=length(way);vec4 m=mix(p,q,position.x+.5);shine(m);
float least=1.3*-m.z/(projectionMatrix[1][1]*.5*full.y),drawn=max(size,least);
m.xy+=vec2(-way.y,way.x)*position.y*drawn+way*position.x*drawn;
dim=cover*min(1.,size/least);gl_Position=projectionMatrix*m;}`;
	const flying = (
		count: number,
		uniforms: Record<string, T.IUniform>,
		code: string,
	) =>
		drops(
			count,
			some,
			new T.ShaderMaterial({
				...look,
				uniforms: { ...water, ...uniforms },
				vertexShader: `attribute vec4 seed;uniform float time,flow,air,bore,reach,share;varying vec2 at;varying float dim,bright;${along}${light}${streak}${code}`,
				fragmentShader: bead,
			}),
		);
	const some = random(5);

	// The rope at the nozzle. It bends the light of the whole valley, as a rod of
	// glass does, until its skin breaks up.
	const clearM = 1.7;
	const rope = new T.Mesh(
		new T.CylinderGeometry(1, 1, 1, 20, 90, true).rotateX(-Math.PI / 2),
		new T.MeshStandardMaterial({
			color: 0,
			roughness: 0.04,
			transparent: true,
			depthTest: false,
			depthWrite: false,
		}),
	);
	const glass = rope.material;
	glass.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, water);
		const swap = (
			stage: "vertexShader" | "fragmentShader",
			mark: string,
			code: string,
		) => {
			const at = `#include <${mark}>`;
			if (!shader[stage].includes(at)) throw Error(`Missing ${mark}`);
			shader[stage] = shader[stage].replace(at, () => code.replace("@", at));
		};
		swap(
			"vertexShader",
			"common",
			`@\nvarying float gone;varying vec3 skin;uniform float bore,reach;${along}`,
		);
		swap(
			"vertexShader",
			"beginnormal_vertex",
			`float s=(position.z+.5)*min(1.,${clearM.toFixed(1)}/reach);gone=s*reach;
vec3 ahead=normalize(on(s+.01)-on(max(0.,s-.01))),aside=normalize(cross(ahead,vec3(0.,1.,0.))),above=cross(aside,ahead);
vec3 out_=aside*position.x+above*position.y;skin=vec3(position.xy,0.);vec3 objectNormal=out_;`,
		);
		swap(
			"vertexShader",
			"begin_vertex",
			"vec3 transformed=on(s)+out_*(bore*.5+.0035*gone);",
		);
		swap(
			"fragmentShader",
			"common",
			`@\nprecision highp sampler3D;uniform sampler3D cloud;uniform float time,flow;varying float gone;varying vec3 skin;`,
		);
		swap(
			"fragmentShader",
			"normal_fragment_maps",
			`// The skin wrinkles more and more. Its waves ride with the water.
vec3 along_=vec3(skin.xy*.22,gone*.55-fract(time)*9.);float rough_=smoothstep(0.,2.2,gone);
vec3 bump=vec3(texture(cloud,along_).r,texture(cloud,along_.yxz*1.0+.37).r,texture(cloud,along_*2.3+.6).r)-.5;
normal=normalize(normal+bump*mix(.5,2.6,rough_));`,
		);
		swap(
			"fragmentShader",
			"opaque_fragment",
			`vec3 look_=normalize(vViewPosition),bent=refract(-look_,normal,1./1.333);
bent=normalize(refract(bent,normalize(bent*.6+normal*.8),1.333)+bent*.35);
vec3 onward=envMapRotation*inverseTransformDirection(bent,viewMatrix);
float rim=pow(1.-saturate(dot(normal,look_)),3.);
outgoingLight+=(1.-.02-.7*rim)*envMapIntensity*textureCubeUV(envMap,onward,.12).rgb*vec3(.86,.95,.97);
diffuseColor.a=flow*smoothstep(0.,.03,gone)*smoothstep(${clearM.toFixed(1)},${(clearM * 0.3).toFixed(1)},gone+1.2*(texture(cloud,along_*1.3).r-.5));
@`,
		);
	};
	const spray = flying(
		3200,
		{},
		`void main(){at=uv;
float s=fract(seed.x+time/air),m=s*reach;
// Drops tear off on the way, drift outwards and fall behind.
float wide=bore*.5+.034*m;vec3 off=(seed.yzw-.5)*2.;off*=wide*(.25+.95*dot(off,off));off.y-=.25*wide;
vec4 p=viewMatrix*vec4(on(s)+off,1.),q=viewMatrix*vec4(on(min(1.,s+.011/air))+off*1.01,1.);
float size=.0012+.0065*pow(seed.y,5.);bright=.7+1.1*fract(seed.w*29.);
smear(p,q,size,flow*.8*smoothstep(1.2,5.,m)*smoothstep(1.,.98,s));}`,
	);
	// Water thrown back where the stream hits.
	const scattered = flying(
		5000,
		{},
		`uniform float lasts[${arcs}];uniform vec3 arcs[${arcs * beads}],ends[16],face;
vec3 fly(int arc,float old){float k=clamp(old,0.,.9999)*${beads - 1}.;int i=arc*${beads}+int(k);return mix(arcs[i],arcs[i+1],fract(k));}
void main(){at=uv;
// A drop with a share of the speed flies the same path, smaller and sooner. A new one
// leaves every 1.4 s, however long it flies.
int arc=int(seed.z*${arcs}.);float slower=.7+.3*seed.y,life=lasts[arc]*slower,age=1.4*fract(seed.x+time/1.4),old=age/life;
vec3 from=ends[int(min(15.,age*30.))];
// Off a wall they fly away from it. Off the ground they fly to all sides.
float turn=face.y>.5?6.2832*seed.w:atan(face.x,face.z)+.7*(seed.w-.5);
mat3 stand=mat3(cos(turn),0.,-sin(turn),0.,1.,0.,sin(turn),0.,cos(turn));
vec3 a=fly(arc,old),b=fly(arc,min(1.,old+.012/life));float scale=slower*slower;
vec3 stray=(fract(seed.yzw*vec3(17.,29.,41.))-.5)*.35*old;
vec4 p=viewMatrix*vec4(from+stand*a*scale+stray,1.),q=viewMatrix*vec4(from+stand*b*scale+stray,1.);
float size=.0016+.0085*pow(fract(seed.y*13.),4.);bright=.7+1.1*fract(seed.z*77.);
smear(p,q,size,step(old,1.)*flow*share*smoothstep(1.,.85,old)*smoothstep(0.,.03,old));}`,
	);
	// Threads that leave the edge of the lower roof.
	const [fallS, ...fallenM] = physicalLaw(
		"drips",
		4,
		edge.at[0],
		pattern.gravityMps2,
		beads,
	);
	const dripping = flying(
		900,
		{ fallenM: { value: fallenM }, fallS: { value: fallS } },
		`uniform float fallS,drips[${edge.columns}],fallenM[${beads}];
vec3 drop(float old){float k=clamp(old,0.,.9999)*${beads - 1}.;int i=int(k);return vec3(0.,-mix(fallenM[i],fallenM[i+1],fract(k)),0.);}
void main(){at=uv;
// Water leaves the shakes at the same few places.
float place=(floor(seed.x*70.)+.5+.25*(seed.z-.5))/70.,old=fract(seed.y+time/fallS);
float much=drips[int(place*${edge.columns}.)];
vec3 from=vec3((2.*place-1.)*${edge.half.toFixed(2)},${edge.at[0].toFixed(2)},${edge.at[1].toFixed(2)});
vec3 stray=(seed.zwx-.5)*vec3(.02,0.,.05);
vec4 p=viewMatrix*vec4(from+drop(old)+stray,1.),q=viewMatrix*vec4(from+drop(min(1.,old+.014/fallS))+stray,1.);
bright=.8+.6*seed.w;smear(p,q,.0022+.002*seed.w,step(fract(seed.w*91.),much*60.)*.85);}`,
	);
	const scene = new T.Scene();
	scene.environment = day.environment;
	scene.environmentRotation.copy(day.environmentRotation);
	const lamp = new T.DirectionalLight(sunlight, 1);
	lamp.position.copy(sun);
	scene.add(lamp, long.mesh, splash.mesh, rope, spray, scattered, dripping);
	for (const part of scene.children) part.frustumCulled = false;

	let since = 0;
	const v = new T.Vector3();
	return {
		scene,
		full: water.full,
		drips: water.drips,
		draw(
			seconds: number,
			{ stream, boreM }: Incident,
			open: boolean,
			muzzle: T.Vector3,
			glow: number,
			/** What the water hits. */
			kind: string,
		) {
			const { path, way, run, flow, ends, hit, face, share } = water;
			flow.value += (Number(open) - flow.value) * Math.min(1, seconds * 7);
			const live = flow.value > 0.01;
			rope.visible = spray.visible = long.mesh.visible = live;
			splash.mesh.visible = scattered.visible = live && share.value > 0.01;
			dripping.visible = water.drips.value.some((kg) => kg > 1e-5);
			const off = muzzle.sub(v.set(...stream.path[0]));
			stream.path.forEach((p, i) => {
				// The arc is solved from the nozzle and drawn from the one in view.
				v.set(...p).addScaledVector(off, 1 - i / (points - 1));
				// The picture is drawn more often than the arc is solved.
				path.value[i].lerp(
					v,
					seconds ? T.MathUtils.damp(0, 1, 25, seconds) : 1,
				);
			});
			const [first, last] = [path.value[0], path.value[points - 1]];
			water.air.value = Math.max(0.05, stream.airborneS);
			water.bore.value = boreM;
			run.value.subVectors(last, first);
			water.reach.value = run.value.length();
			// The same arc at equal distances, with the age of the water there.
			let k = 0;
			for (let i = 0; i < points; i++) {
				const goal = i / (points - 1);
				const at = (j: number) =>
					v.subVectors(path.value[j], first).dot(run.value) /
					run.value.lengthSq();
				while (k < points - 2 && at(k + 1) < goal) k++;
				const [a, b] = [at(k), at(k + 1)];
				const part = T.MathUtils.clamp(
					(goal - a) / Math.max(1e-6, b - a),
					0,
					1,
				);
				v.lerpVectors(path.value[k], path.value[k + 1], part);
				way.value[i].set(
					v.x,
					v.y,
					v.z,
					((k + part) / (points - 1)) * water.air.value,
				);
			}
			hit.value.copy(last);
			face.value.set(...stream.normal);
			if (live) {
				const back = spatter(stream, kind === "lake");
				water.high_.value = back.steep;
				water.loose.value = back.torn;
				water.sag.value = back.sagPerM;
				water.far_.value = back.reachM;
				for (let i = 0; i < arcs; i++) {
					const at = i * (1 + 3 * beads);
					water.lasts.value[i] = back.flights[at];
					for (let k = 0; k < beads; k++)
						water.arcs.value[i * beads + k].fromArray(
							back.flights,
							at + 1 + 3 * k,
						);
				}
			}
			// host input: colour that wet soil gives the drops it throws up.
			water.stain.value.set(kind === "ground" ? 0xe2cdb8 : 0xffffff);
			share.value += (stream.splatterShare - share.value) * (seconds ? 0.3 : 1);
			long.fit(path.value, 0.1 + 0.07 * water.reach.value);
			splash.fit([last], 1.5);
			since += seconds;
			for (; since > 1 / 30; since -= 1 / 30)
				ends.value.unshift(ends.value.pop() as T.Vector3);
			ends.value[0].copy(last);
			water.glow.value = glow;
		},
		/** The way the water leaves, as it is drawn. */
		way: (into: T.Vector3) =>
			into.subVectors(water.path.value[2], water.path.value[0]),
	};
}
