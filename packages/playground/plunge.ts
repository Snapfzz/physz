import * as T from "three";
import { foam, glsl } from "./laws.ts";
import { noise } from "./surfaces.ts";
import { entryS, plunges, rocks } from "./world.ts";

// Draws what Rust solved for each falling stone: the lake surface over time and
// the path of the spray. Foam, the number of drops and their sizes are drawn.
const extent = 7,
	radii = plunges[0].heights[0].length,
	times = plunges[0].heights.length;
const middle = [0, -9.5],
	half = [7.6, 6.4];

const [opens, lumps, rim, swells, crest, raft] = Array.from(foam, glsl);
export const plungeGlsl = /* glsl */ `${noise}
uniform sampler2D stoneHeights;uniform float stoneAge;uniform vec4 stoneAt[2];
bool covered(vec2 p){vec2 q=abs(p-vec2(${middle}));return stoneAge>0.&&q.x<${half[0]}&&q.y<${half[1]};}
vec2 heightsAt(float r){return texture2D(stoneHeights,vec2((r*${((radii - 1) / extent).toFixed(4)}+.5)/${radii}.,(stoneAge*${((times - 1) / entryS).toFixed(4)}+.5)/${times}.)).rg;}
// Broken water is lumpy. The solved surface is smooth, so the lumps are drawn.
float ragged(vec2 p){
float sum=0.;
for(int i=0;i<2;i++){
float a=stoneAge-stoneAt[i].z,w=stoneAt[i].w,r=distance(p,stoneAt[i].xy)/w;
if(a<=0.||r>2.6)continue;
float open=min(1.,sqrt(a/${opens}));
vec2 q=(p-stoneAt[i].xy)/w;
// host input: where lumps sit on the rim and the swell, drawn.
sum+=w*(.75*exp(-pow((r-open*1.05)/.16,2.))*exp(-a/${lumps})*(mottle(q*7.+3.)-.25)
// host input: see above.
+.5*smoothstep(.1,.5,a)*exp(-a/${swells})*exp(-r*r/1.1)*(mottles(q*3.2+vec2(0.,a*1.3))-.5+.45*(mottle(q*11.-a*2.)-.5)));}
return sum;}
// Elevation and slope of both wave fields. They end before the patch does.
vec3 swell(vec2 p){
if(!covered(p))return vec3(0.);
vec2 q=abs(p-vec2(${middle}))/vec2(${half});
float ends=(1.-smoothstep(.8,1.,max(q.x,q.y)))*(1.-smoothstep(.8,1.,stoneAge/${entryS}.));
vec3 sum=vec3(0.);
for(int i=0;i<2;i++){
vec2 d=p-stoneAt[i].xy;float r=length(d);
float e=${(extent / (radii - 1)).toFixed(5)},low=max(r-e,0.);
vec2 a=heightsAt(r),b=heightsAt(r+e),c=heightsAt(low);
float h=i==0?a.x:a.y,s=(i==0?b.x-c.x:b.y-c.y)/(r+e-low);
sum+=vec3(h,s*d/max(r,1e-4))*(1.-smoothstep(${extent - 1}.,${extent}.,r));}
vec2 g=vec2(.02,0.);float raw=ragged(p);
sum+=vec3(raw,ragged(p+g)-raw,ragged(p+g.yx)-raw)*vec3(1.,50.,50.);
return sum*ends;}
// Air beaten into the water: a ring on the rim, then a raft that thins out.
float churn(vec2 p,float raised,float grain){
if(!covered(p))return 0.;
float sum=0.;
for(int i=0;i<2;i++){
float a=stoneAge-stoneAt[i].z,w=stoneAt[i].w,r=distance(p,stoneAt[i].xy)/w;
if(a<=0.)continue;
float open=min(1.,sqrt(a/${opens}));
// host input: where foam sits on the rim and the raft, drawn.
sum+=1.1*exp(-pow((r-open*1.08)/.2,2.))*exp(-a/${rim})+1.05*smoothstep(.12,.5,a)*exp(-pow(r/(1.05+.55*a),2.))*exp(-a/${raft})
// host input: see above.
+.85*smoothstep(.02,.3,raised)*smoothstep(.1,.35,a)*exp(-r*r/2.)*exp(-a/${crest});}
return .92*smoothstep(.0,.32,sum-.95*grain);}
`;

export function stoneSplash(water: T.ShaderMaterial) {
	const field = (
		value: (k: number, row: number, column: number) => number,
		wide: number,
		channels: number,
	) => {
		const data = new Uint16Array(wide * times * channels);
		for (let j = 0; j < times; j++)
			for (let i = 0; i < wide; i++)
				for (let k = 0; k < channels; k++)
					data[(j * wide + i) * channels + k] = T.DataUtils.toHalfFloat(
						value(k, j, i),
					);
		const map = new T.DataTexture(
			data,
			wide,
			times,
			channels === 2 ? T.RGFormat : T.RGBAFormat,
			T.HalfFloatType,
		);
		map.minFilter = map.magFilter = T.LinearFilter;
		map.needsUpdate = true;
		return map;
	};
	const age = { value: 0 };
	Object.assign(water.uniforms, {
		stoneHeights: {
			value: field((k, row, i) => plunges[k].heights[row][i], radii, 2),
		},
		stoneAge: age,
		stoneAt: {
			value: plunges.map(
				({ contactS, cavityM }, i) =>
					new T.Vector4(rocks[i].x, rocks[i].z, contactS, cavityM),
			),
		},
	});
	// The lake is one flat face. This fine patch replaces it around the stones.
	const patch = new T.Mesh(
		new T.PlaneGeometry(2 * half[0], 2 * half[1], 380, 320).rotateX(
			-Math.PI / 2,
		),
	);
	patch.position.set(middle[0], 0, middle[1]);
	// Its near waves must hide the ones behind them, so depth is drawn first.
	const depth = patch.clone();
	depth.renderOrder = 1;
	patch.renderOrder = 2;

	// Drops leave the rim on the solved path. A drop launched at a share f of the
	// speed flies the same arc, f² as large and f as long.
	const drops = 7000;
	const quad = new T.InstancedBufferGeometry();
	const plane = new T.PlaneGeometry(2, 2);
	quad.index = plane.index;
	quad.setAttribute("position", plane.attributes.position);
	quad.instanceCount = drops * rocks.length;
	let seed = 41;
	const random = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	quad.setAttribute(
		"odd",
		new T.InstancedBufferAttribute(
			Float32Array.from({ length: 4 * quad.instanceCount }, random),
			4,
		),
	);
	quad.setAttribute(
		"which",
		new T.InstancedBufferAttribute(
			Float32Array.from({ length: quad.instanceCount }, (_, i) =>
				Math.floor(i / drops),
			),
			1,
		),
	);
	const first = plunges.map(({ spray }) => spray.findIndex(([, y]) => y >= 0));
	const level = { value: 0 },
		screen = { value: new T.Vector2() };
	const spray = new T.Mesh(
		quad,
		new T.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			uniforms: {
				stoneAge: age,
				level,
				screen,
				path: {
					value: field((k, row) => plunges[k >> 1].spray[row][k & 1], 1, 4),
				},
				// x, z, time and start of the path of each stone.
				home: {
					value: rocks.map(
						({ x, z }, i) => new T.Vector3(x, z, first[i] / (times - 1)),
					),
				},
				sunColor: water.uniforms.sunColor,
				sunlit: water.uniforms.sunlit,
			},
			vertexShader: /* glsl */ `
attribute vec4 odd;attribute float which;uniform sampler2D path;uniform vec3 home[2];
uniform float stoneAge,level;uniform vec2 screen;varying vec2 across;varying float cover,stretch;
vec2 arc(vec3 h,float s){vec4 v=texture2D(path,vec2(.5,(s*${times - 1}.+.5)/${times}.));return which<.5?v.xy:v.zw;}
vec4 fly(vec3 h,float f,float turn,float a){
vec2 from=arc(h,h.z),to=arc(h,h.z+a/f/${entryS}.);
vec2 at=from+f*f*(to-from)*vec2(.55+.6*odd.w,1.);
return vec4(h.x+cos(turn)*at.x,level+at.y,h.y+sin(turn)*at.x,1.);}
void main(){
vec3 h=which<.5?home[0]:home[1];
float f=mix(.16,1.05,pow(odd.x,2.6));
// Rims break into fingers, so drops leave in bundles.
float turn=6.2832*(floor(odd.y*26.)+.9*(fract(odd.y*26.)-.5)*(1.2-odd.x))/26.;
float a=stoneAge-h.z*${entryS}.-.07*odd.w*(1.-odd.x);
vec4 now=fly(h,f,turn,a),then=fly(h,f,turn,max(a-.011,0.));
vec4 c=projectionMatrix*viewMatrix*now,b=projectionMatrix*viewMatrix*then;
vec2 way=(c.xy/c.w-b.xy/b.w)*screen*.5;float run=length(way);
way=run>.01?way/run:vec2(0.,1.);
float size=mix(.0011,.0048,pow(odd.z,7.));
float wide=size*projectionMatrix[1][1]*screen.y*.5/max(c.w,.1),drawn=max(wide,.75);
stretch=1.+.5*run/drawn;across=position.xy*vec2(1.,stretch);
vec2 off=position.x*vec2(way.y,-way.x)*drawn+position.y*way*drawn*stretch;
gl_Position=c;gl_Position.xy+=off/screen*2.*c.w;
cover=step(0.,a)*step(level-.01,now.y)*min(1.,wide/.75)/(.4+.6*stretch)*.75;
if(cover<=0.)gl_Position=vec4(2.,2.,2.,1.);}`,
			fragmentShader:
				"uniform vec3 sunColor;uniform float sunlit;varying vec2 across;varying float cover,stretch;void main(){vec2 q=vec2(across.x,max(abs(across.y)-stretch+1.,0.));float d=1.-dot(q,q);if(d<=0.)discard;gl_FragColor=vec4(vec3(.24,.3,.35)+sunColor*sunlit*.1,cover*sqrt(d));}",
		}),
	);
	spray.renderOrder = 4;
	const group = new T.Group().add(depth, patch, spray);
	for (const part of group.children) {
		part.layers.set(1);
		part.frustumCulled = false;
		part.visible = false;
	}
	return {
		group,
		/** Seconds since release, or 0 for a lake without stones. */
		show(renderer: T.WebGLRenderer, surfaceM: number, seconds: number) {
			if (!(patch.material instanceof T.ShaderMaterial))
				// The lake's shader is complete by the first frame.
				[depth.material, patch.material] = [false, true].map(
					(colorWrite) =>
						new T.ShaderMaterial({
							colorWrite,
							defines: { PATCH: "" },
							uniforms: water.uniforms,
							transparent: true,
							premultipliedAlpha: true,
							side: T.DoubleSide,
							fragmentShader: water.fragmentShader,
							vertexShader: `${plungeGlsl}
uniform mat4 textureMatrix;varying vec4 mirrorCoord,worldPosition;
#include <common>
#include <fog_pars_vertex>
#include <logdepthbuf_pars_vertex>
void main(){
worldPosition=modelMatrix*vec4(position,1.);
mirrorCoord=textureMatrix*worldPosition;
worldPosition.y+=swell(worldPosition.xz).x;
gl_Position=projectionMatrix*viewMatrix*worldPosition;
#include <logdepthbuf_vertex>
}`,
						}),
				);
			const live = seconds > 0 && seconds < entryS;
			age.value = live ? seconds : 0;
			for (const part of group.children) part.visible = live;
			depth.position.y = patch.position.y = level.value = surfaceM;
			renderer.getDrawingBufferSize(screen.value);
		},
	};
}
