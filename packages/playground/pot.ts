import { pour } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { extend, type Loaded, noise, place, scanned } from "./surfaces.ts";

// An open enamel pot on the hook. Rust gives the water level. Ripples, bubbles
// and the boil are drawn from the temperature, not simulated.
const radius = 0.115,
	tall = 0.15,
	wall = 0.0035,
	foot = 0.76;

const surface = /* glsl */ `
uniform float time,boil,simmer,breeze;
float spot(vec2 q){return fract(sin(dot(q,vec2(127.1,311.7)))*43758.5453);}
// Bubbles rise in cells, swell into domes and burst.
float domes(vec2 p,float size,float speed,float share){
vec2 q=p/size,cell=floor(q);float top=0.;
for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++){
vec2 c=cell+vec2(i,j);float seed=spot(c),beat=time*speed*(.6+.8*spot(c+9.))+seed*17.;
float life=fract(beat);vec2 at=c+.5+.35*vec2(spot(c+floor(beat)),spot(c+3.+floor(beat)))-.17;
float r=.62*sqrt(life)*step(spot(c+floor(beat)+5.),share),d=length(q-at);
if(d<r)top=max(top,sqrt(r*r-d*d)*size*.75);}
return top;}
float level(vec2 p){
float h=.00035*(.3+breeze)*(mottle(p*38.+time*vec2(1.1,.7))+.6*mottle(p*71.-time*vec2(.8,1.3))-.8);
h+=simmer*.0011*(mottle(p*55.+time*vec2(2.1,-1.7))-.5);
if(boil>0.){
// host input: lumps of boiling water, drawn noise that moves.
h+=boil*.011*(mottles(p*17.+vec2(sin(time*2.3),cos(time*1.9))*.5+time*.9)-.45);
h+=boil*(domes(p,.034,1.7,.75)+.7*domes(p+.3,.016,2.6,.6));}
return h;}
`;

export function pot(scans: { leather: Loaded }, iron: T.Material) {
	const group = new T.Group();
	const uniforms = {
		time: { value: 0 },
		boil: { value: 0 },
		simmer: { value: 0 },
		breeze: { value: 0 },
		depth: { value: 0 },
		warm: { value: 0 },
	};
	const outer = radius + wall;
	const profile = [
		[0, 0],
		[outer - 0.022, 0],
		[outer - 0.009, 0.004],
		[outer - 0.002, 0.012],
		[outer, 0.024],
		[outer, tall * 0.5],
		[outer, tall - 0.004],
		[outer + 0.004, tall - 0.002],
		[outer + 0.005, tall + 0.002],
		[outer + 0.002, tall + 0.005],
		[radius, tall + 0.003],
		[radius, tall * 0.5],
		[radius, 0.024],
		[radius - 0.006, 0.01],
		[radius - 0.02, wall],
		[0, wall],
	].map(([x, y]) => new T.Vector2(x, y));
	const shell = scanned(
		scans.leather,
		0.35,
		{ roughness: 1, side: T.DoubleSide },
		`float round=length(local.xz),inside=step(round,${(radius + 0.001).toFixed(4)})*step(${(wall * 0.9).toFixed(4)},local.y);
vec2 skin=vec2(atan(local.x,local.z)*.115,local.y);
float grime=smoothstep(.11,-.01,local.y+.09*(mottles(skin*30.)-.5)),chip=smoothstep(.66,.7,mottles(skin*26.+4.))*smoothstep(.05,.0,abs(local.y-.15)-.01);
float fleck=smoothstep(.74,.8,mottle(skin*330.))*.5;
vec3 blue=mix(vec3(.018,.04,.085),vec3(.5,.52,.52),fleck);
vec3 shell=mix(mix(blue,vec3(.03,.022,.018),chip),vec3(.009),grime);
// Scale marks the inside where water has stood.
float line=smoothstep(.012,.0,abs(local.y-.055-.004*mottle(skin*60.)))*.25+.12*mottles(local.xz*70.);
vec3 lining=vec3(.5,.52,.5)*(1.-line);
float under=step(local.y,depth);
// Small bubbles cling to the bottom before the boil.
vec2 bq=local.xz*150.,bc=floor(bq);float bn=fract(sin(dot(bc,vec2(12.98,78.23)))*43758.5);
float bead=step(1.-.55*warm,bn)*smoothstep(.34,.2,length(fract(bq)-.5))*under;
lining*=mix(vec3(1.),vec3(.7,.8,.79),under*min(1.,depth*14.));
lining+=.35*bead*smoothstep(.1,.3,length(fract(bq)-.38));
diffuseColor.rgb=mix(shell,lining,inside);metalnessFactor=0.;
roughnessFactor=mix(mix(.2+.2*fleck,.92,grime),.3,inside);
normal=normalize(mix(normal,faceDirection*normalize(vNormal),.95));`,
		{ depth: uniforms.depth, warm: uniforms.warm },
	);
	// The fire below cannot shine through the metal into the pot.
	const compile = shell.onBeforeCompile;
	shell.onBeforeCompile = (shader, gl) => {
		compile(shader, gl);
		const lit =
			"getPointLightInfo( pointLight, geometryPosition, directLight );";
		const chunk = T.ShaderChunk.lights_fragment_begin;
		if (!chunk.includes(lit)) throw Error("Unexpected three.js light chunk");
		shader.fragmentShader = shader.fragmentShader.replace(
			"#include <lights_fragment_begin>",
			chunk.replace(lit, `${lit}directLight.color*=1.-inside;`),
		);
	};
	const body = new T.Mesh(new T.LatheGeometry(profile, 96), shell);
	const water = new T.Mesh(
		new T.RingGeometry(0.0001, radius, 120, 44).rotateX(-Math.PI / 2),
		extend(
			new T.MeshStandardMaterial({
				color: 0,
				roughness: 0.03,
				transparent: true,
				premultipliedAlpha: true,
			}),
			"potwater",
			uniforms,
			[
				["common", `@\nvarying vec3 at;varying vec2 disc;${noise}${surface}`],
				[
					"begin_vertex",
					"@\ndisc=position.xz;transformed.y+=level(disc)*smoothstep(.115,.1,length(disc));",
				],
				place[1],
			],
			[
				["common", `@\nvarying vec3 at;varying vec2 disc;${noise}${surface}`],
				[
					"normal_fragment_maps",
					`@
vec2 e=vec2(.0009,0.);float here=level(disc);
vec2 tilt=vec2(level(disc+e)-here,level(disc+e.yx)-here)/e.x;
normal=normalize((viewMatrix*vec4(normalize(vec3(-tilt.x,1.,-tilt.y)),0.)).xyz);`,
				],
				[
					"opaque_fragment",
					`float bright=1.-max(dot(normal,normalize(vViewPosition)),0.);
float seen=.02+.98*pow(bright,5.),froth=boil*(.16+.5*smoothstep(.004,.012,here)*smoothstep(.35,.8,mottles(disc*120.+time)));
// The film climbs the wall and shows as a bright line.
froth+=.35*smoothstep(.1115,.1145,length(disc));
vec3 lit=reflectedLight.directSpecular+reflectedLight.indirectSpecular;
outgoingLight=lit+froth*(irradiance+directLight.color*.12)*.22;diffuseColor.a=min(1.,seen+froth*.6);
@`,
				],
			],
		),
	);
	water.renderOrder = 2;
	const arc = new T.CatmullRomCurve3(
		[
			[-outer - 0.012, tall - 0.022],
			[-outer - 0.01, tall + 0.05],
			[-0.075, tall + 0.142],
			[0, tall + 0.185],
			[0.075, tall + 0.142],
			[outer + 0.01, tall + 0.05],
			[outer + 0.012, tall - 0.022],
		].map(([x, y]) => new T.Vector3(x, y, 0)),
	);
	const bail = new T.Mesh(new T.TubeGeometry(arc, 60, 0.0032, 10), iron);
	const ears = [-1, 1].map((s) => {
		const ear = new T.Mesh(new T.TorusGeometry(0.009, 0.0032, 10, 24), iron);
		ear.position.set(s * (outer + 0.006), tall - 0.022, 0);
		return ear;
	});
	for (const o of [body, bail, ...ears]) o.castShadow = o.receiveShadow = true;
	group.add(body, water, bail, ...ears);
	group.position.y = foot;
	return {
		group,
		radius,
		/** Height of the water in the scene, m. */
		show(time: number, kg: number, c: number, boil: number, wind: number) {
			const { depthM } = pour(radius, kg, c);
			water.visible = kg > 0;
			water.position.y = uniforms.depth.value = wall + depthM;
			uniforms.time.value = time;
			uniforms.boil.value = boil;
			uniforms.warm.value = T.MathUtils.smoothstep(c, 45, 95);
			uniforms.simmer.value = T.MathUtils.smoothstep(c, 75, 100);
			uniforms.breeze.value = wind / 3;
			return foot + water.position.y;
		},
	};
}
