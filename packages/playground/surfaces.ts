import * as T from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { lake, mirrored } from "./laws.ts";
import { asset, bitmap } from "./loading.ts";

// Scanned surfaces and photographed light. Presentation only: nothing here
// writes simulation state. Sources and licences are in assets/SOURCES.json.
export type Loaded = { color: T.Texture; detail: T.Texture };
type Load = () => Promise<Loaded>;

/** A picture for a surface, turned over as three.js expects. Blade cards read
 * theirs from the top. */
export async function image(
	url: string,
	color = false,
	turn: ImageOrientation = "flipY",
) {
	const map = new T.Texture(await asset(url, (file) => bitmap(file, turn)));
	map.flipY = false;
	map.needsUpdate = true;
	map.wrapS = map.wrapT = T.RepeatWrapping;
	map.anisotropy = 8;
	if (color) map.colorSpace = T.SRGBColorSpace;
	return map;
}
export async function loadScans<K extends string>(list: Record<K, Load>) {
	return Object.fromEntries(
		await Promise.all(
			Object.entries<Load>(list).map(async ([k, load]) => [k, await load()]),
		),
	) as Record<K, Loaded>;
}

// The sun is a disc, so shade starts sharp at the caster and softens with
// distance. A first pass finds the caster, a second averages the disc it hides.
// shadow.radius holds the shade width in map units per unit of map depth.
{
	const body = T.ShaderChunk.shadowmap_pars_fragment;
	const from = body.indexOf(
		"vec2 texelSize",
		body.indexOf("SHADOWMAP_TYPE_PCF"),
	);
	const to = body.indexOf("#elif defined( SHADOWMAP_TYPE_PCF_SOFT )");
	if (from < 0 || to < from) throw Error("Unexpected three.js shadow chunk");
	T.ShaderChunk.shadowmap_pars_fragment = `${body.slice(0, from)}
#ifdef PLAIN_SHADOW
float spin=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
shadow=0.;for(int i=0;i<4;i++){float a=spin+1.5708*float(i),r=(1.+float(i))/shadowMapSize.x;
shadow+=.25*texture2DCompare(shadowMap,shadowCoord.xy+r*vec2(cos(a),sin(a)),shadowCoord.z);}
#else
vec2 texel=1./shadowMapSize;
// One pixel can span many texels of a narrow shadow, so it averages them too.
vec3 px=.7*dFdx(shadowCoord.xyz),py=.7*dFdy(shadowCoord.xyz);
px*=min(1.,24.*texel.x/max(length(px.xy),1e-9));py*=min(1.,24.*texel.x/max(length(py.xy),1e-9));
float spin=6.2832*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
float reach=max(2.*texel.x,shadowRadius*.1),near=0.,hidden=0.;
for(int i=0;i<10;i++){
float a=spin+2.39996*float(i),r=reach*sqrt((float(i)+.5)/10.);
float z=unpackRGBAToDepth(texture2D(shadowMap,shadowCoord.xy+r*vec2(cos(a),sin(a))+sqrt((float(i)+.5)/10.)*(cos(a)*px.xy+sin(a)*py.xy)));
float hit=step(z,shadowCoord.z);near+=z*hit;hidden+=hit;}
// Ten points can miss what twenty find. On a shiny face that shows as sparks.
#ifdef SHINY
bool search=true;
#else
bool search=hidden>0.;
#endif
if(search){
float wide=clamp(hidden>0.?.5*shadowRadius*(shadowCoord.z-near/hidden):0.,1.4*texel.x,reach);
shadow=0.;
for(int i=0;i<20;i++){
float a=spin+2.39996*float(i),r=sqrt((float(i)+.5)/20.);
vec3 q=shadowCoord.xyz+r*(vec3(wide*cos(a),wide*sin(a),0.)+cos(a)*px+sin(a)*py);
shadow+=texture2DCompare(shadowMap,q.xy,q.z);}
shadow/=20.;}
#endif
${body.slice(to)}`;
}
/** Fit the shadow of a disc `spread` radians wide. The sun spans 0.0093. */
export function disc(light: T.DirectionalLight, spread = 0.0093) {
	const { left, right, near, far } = light.shadow.camera;
	light.shadow.radius = (spread * (far - near)) / (right - left);
}

type Light = {
	probe: string;
	/** Panorama column, 0 to 1, that faces the negative z axis. */
	turn: number;
	/** Radiance above this belongs to the lamp, not to the probe. */
	limit: number;
};
type Photograph = Light & {
	photo: string;
	/** Panorama window kept in the photo: left, right, top, bottom. */
	window: readonly [number, number, number, number];
};
/** The ambient light and the direct lamp of one capture. */
export async function daylight(
	renderer: T.WebGLRenderer,
	{ probe: url, turn, limit }: Light,
) {
	const { data, width, height } = await asset(url, async (file) => {
		const loader = new HDRLoader().setDataType(T.FloatType);
		return loader.parse(await file.arrayBuffer()) as {
			data: Float32Array<ArrayBuffer>;
			width: number;
			height: number;
		};
	});
	const probe = new T.DataTexture(
		data,
		width,
		height,
		T.RGBAFormat,
		T.FloatType,
	);
	probe.colorSpace = T.LinearSRGBColorSpace;
	probe.minFilter = probe.magFilter = T.LinearFilter;
	probe.flipY = true;
	// Move the lamp out of the probe and into one shadowed light, so its energy
	// is counted once.
	const irradiance = new T.Vector3();
	const sun = new T.Vector3();
	for (let i = 0; i < width * height; i++) {
		const elevation = Math.PI * (0.5 - (Math.floor(i / width) + 0.5) / height);
		const azimuth = 2 * Math.PI * (((i % width) + 0.5) / width - turn - 0.25);
		const solid =
			(2 * Math.PI * Math.PI * Math.cos(elevation)) / width / height;
		const excess = [0, 1, 2].map((k) => {
			const extra = Math.max(0, data[4 * i + k] - limit);
			data[4 * i + k] -= extra;
			return extra * solid;
		});
		irradiance.add(new T.Vector3(...excess));
		sun.add(
			new T.Vector3(
				Math.cos(elevation) * Math.cos(azimuth),
				Math.sin(elevation),
				Math.cos(elevation) * Math.sin(azimuth),
			).multiplyScalar(excess[1]),
		);
	}
	sun.normalize();
	probe.mapping = T.EquirectangularReflectionMapping;
	probe.needsUpdate = true;
	const pmrem = new T.PMREMGenerator(renderer);
	const environment = pmrem.fromEquirectangular(probe).texture;
	pmrem.dispose();
	probe.dispose();
	return {
		sun,
		irradiance,
		environment,
		turn: -2 * Math.PI * (turn + 0.25),
	};
}
// The same capture also gives the backdrop.
export async function photograph(renderer: T.WebGLRenderer, from: Photograph) {
	const { photo: url, turn, window } = from;
	const [light, photo] = await Promise.all([
		daylight(renderer, from),
		image(url),
	]);
	photo.wrapS = photo.wrapT = T.ClampToEdgeWrapping;
	if (window[1] - window[0] === 1) photo.wrapS = T.RepeatWrapping;
	photo.generateMipmaps = false;
	photo.minFilter = T.LinearFilter;
	const sky = new T.Mesh(
		new T.SphereGeometry(1500, 64, 32),
		new T.ShaderMaterial({
			side: T.BackSide,
			depthWrite: false,
			uniforms: {
				photo: { value: photo },
				window: { value: new T.Vector4(...window) },
				veil: { value: 0 },
				gain: { value: 1 },
			},
			vertexShader:
				"varying vec3 ray;void main(){ray=(modelMatrix*vec4(position,0.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(ray+cameraPosition,1.);}",
			fragmentShader: `uniform sampler2D photo;uniform vec4 window;uniform float veil,gain;varying vec3 ray;void main(){
vec3 d=normalize(ray);
float u=atan(d.z,d.x)/6.2831853+${(turn + 0.25).toFixed(4)};
u=fract(u-window.x)/(window.y-window.x);
float v=(.5-asin(d.y)/3.14159265-window.z)/(window.w-window.z);
vec3 c=pow(textureLod(photo,vec2(u,1.-clamp(v,.001,.999)),0.).rgb,vec3(2.2));
c/=max(vec3(.004),1.-c);
// Rain cloud lowers and greys the photographed sky. Distance goes first.
c=mix(c,mix(vec3(.3,.34,.38),vec3(.52,.56,.6),smoothstep(-.02,.5,d.y)),veil*mix(.72,.97,smoothstep(.22,.4,d.y)));
gl_FragColor=vec4(c*gain,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
		}),
	);
	sky.frustumCulled = false;
	sky.renderOrder = -1;
	return { sky, ...light };
}

export const noise = /* glsl */ `
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float mottle(vec2 p){vec2 i=floor(p),f=fract(p);f*=f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float mottles(vec2 p){return .55*mottle(p)+.3*mottle(p*2.13+7.)+.15*mottle(p*4.31+3.);}
// Slope of the small wrinkles and pressed folds a coarse cloth grid leaves out.
float crumple(vec2 p){
vec2 q=p+.03*vec2(mottle(p*9.),mottle(p*9.+5.));
float h=.0011*mottle(q*vec2(17.,9.))+.0006*mottle(q*vec2(31.,23.)+4.);
vec2 fold=abs(fract(p/vec2(.31,.37)+.27)-.5)*vec2(.31,.37);
// host input: the shape of a pressed fold, drawn.
return h+.0007*exp(-fold.x*fold.x/3e-5)+.0007*exp(-fold.y*fold.y/3e-5);}
vec2 rumple(vec2 p){
vec2 e=vec2(.002,0.);
return -vec2(crumple(p+e)-crumple(p-e),crumple(p+e.yx)-crumple(p-e.yx))/(2.*e.x);}
// Creases that a cord pulls into the hem, one cord every pitch metres. Drawn: the
// solved mesh is too coarse for them.
vec2 tug(vec2 p,float pitch){
vec2 d=p-vec2(round(p.x/pitch)*pitch,.011);float r=length(d)+.004,a=atan(d.x,d.y);
// host input: the shape of creases around a cord, drawn.
return vec2(d.y,-d.x)/r*cos(a*6.+2.*mottle(p*40.))*.4*exp(-r/.075);}
// Slope of the wrinkles that take up the committed compression q: its size, along
// twice the angle of the squeeze. The waves stay fixed in the cloth.
vec2 pucker(vec2 p,vec2 q,float waveM){
float steep=length(q);if(steep<.01)return vec2(0.);
vec2 sum=vec2(0.);float all=0.;
for(int k=0;k<6;k++){float a=float(k)*.5235988;
float w=max(0.,dot(q,vec2(cos(2.*a),sin(2.*a)))/steep);w*=w*w;if(w<.02)continue;
vec2 d=vec2(cos(a),sin(a)),n=vec2(-d.y,d.x);
vec2 g=vec2(dot(p,d),dot(p,n)*.2)/waveM*2.+float(k)*17.3;
g.x+=.8*mottle(g*.31+3.);
sum+=d*w*(mottle(g+vec2(.25,0.))-mottle(g-vec2(.25,0.)));all+=w;}
return -2.6*steep*sum/max(all,1e-3);}
`;
// Beer-Lambert absorption over the lit path down and the seen path up, plus
// caustics from the committed PhysZ slopes: a thin sheet at depth d focuses
// light by 1 / (1 + d (n - 1) / n div(slope)).
export const underwater = /* glsl */ `
uniform float level,sunlit;uniform sampler2D slopes;
vec3 caustic(vec3 c,vec3 w){
float d=level-w.y;if(d<=0.)return c;
vec2 p=w.xz/6.,e=vec2(1.5/128.,0.);
float div=(texture2D(slopes,p+e).x-texture2D(slopes,p-e).x+texture2D(slopes,p+e.yx).y-texture2D(slopes,p-e.yx).y)/(12.*e.x);
return c*mix(1.,clamp(1./max(.3,1.+${lake.bends}*min(d,.7)*div),.55,2.4),exp(-d*${lake.fades})*sunlit);}
vec3 submerge(vec3 c,vec3 w){
float d=level-w.y;if(d<=0.)return c;
float path=d*(${lake.down}+1./max(.35,normalize(cameraPosition-w).y));
vec3 t=exp(-path*${lake.takes});
return c*t+${lake.deep}*mix(${lake.closed},1.,sunlit)*(1.-t);}
`;

// Light fades with distance as in Beer's law. Three.js squares the distance.
const squared = "- fogDensity * fogDensity * vFogDepth * vFogDepth";
if (!T.ShaderChunk.fog_fragment.includes(squared))
	throw Error("Unexpected three.js fog chunk");
T.ShaderChunk.fog_fragment = T.ShaderChunk.fog_fragment.replace(
	squared,
	"- fogDensity * vFogDepth",
);

// Neutral inputs for ground without a plot, water or a fire.
export const dryGround = () => ({
	level: { value: -100 },
	sunlit: { value: 1 },
	slopes: { value: null },
	plot: { value: null },
	soak: { value: new T.Vector2() },
	wet: { value: 0 },
	rings: { value: null },
	// Below zero: no fire has burned here.
	heat: { value: -1 },
	time: { value: 0 },
	wood: { value: null },
	mirror: { value: null },
	mirrored: { value: new T.Matrix4() },
	props: { value: Array.from({ length: 16 }, () => new T.Vector4(0, 0, 1, 0)) },
});

type Edit = [string, string];
// Extend a standard material without copying its lighting model.
export function extend<M extends T.Material>(
	material: M,
	name: string,
	uniforms: Record<string, T.IUniform>,
	vertex: Edit[],
	fragment: Edit[],
) {
	material.customProgramCacheKey = () => name;
	material.onBeforeCompile = (shader) => {
		Object.assign(shader.uniforms, uniforms);
		const apply = (source: string, edits: Edit[]) => {
			for (const [mark, code] of edits) {
				const at = `#include <${mark}>`;
				if (!source.includes(at)) throw Error("Missing shader chunk " + mark);
				source = source.replace(at, () => code.replace("@", at));
			}
			return source;
		};
		shader.vertexShader = apply(shader.vertexShader, vertex);
		shader.fragmentShader = apply(shader.fragmentShader, fragment);
	};
	return material;
}
export const place: Edit[] = [
	["common", "@\nvarying vec3 at;"],
	[
		"project_vertex",
		`@
vec4 placed=vec4(transformed,1.);
#ifdef USE_INSTANCING
placed=instanceMatrix*placed;
#endif
at=(modelMatrix*placed).xyz;`,
	],
];

// Box projection for parts without texture coordinates. Grain runs along the
// local y axis.
export function scanned(
	scan: Loaded,
	tile: number,
	options: T.MeshStandardMaterialParameters = {},
	finish = "",
	uniforms: Record<string, T.IUniform> = {},
	relief = 1,
) {
	return extend(
		new T.MeshStandardMaterial(options),
		"scanned" + tile + relief + finish,
		{
			scanColor: { value: scan.color },
			scanDetail: { value: scan.detail },
			...uniforms,
		},
		[
			["common", "@\nvarying vec3 at,local,facing,origin;"],
			[
				"project_vertex",
				`${place[1][1]}
local=position;facing=normal;origin=vec3(0.);
#ifndef CARRIED
origin=modelMatrix[3].xyz*3.7;
#endif
#ifdef USE_INSTANCING
origin+=instanceMatrix[3].xyz*3.7;
#endif`,
			],
		],
		[
			[
				"common",
				`@
varying vec3 at,local,facing,origin;
uniform sampler2D scanColor,scanDetail;uniform mat3 normalMatrix;
${Object.entries(uniforms)
	.map(([name, { value }]) =>
		Array.isArray(value)
			? `uniform vec4 ${name}[${value.length}];`
			: `uniform float ${name};`,
	)
	.join("")}
${noise}
vec3 scanD;`,
			],
			[
				"map_fragment",
				`vec3 w=pow(abs(normalize(facing)),vec3(6.));w/=w.x+w.y+w.z;
vec3 q=(local+origin)/${tile.toFixed(4)};
vec3 c=texture2D(scanColor,q.zy).rgb*w.x+texture2D(scanColor,q.xz).rgb*w.y+texture2D(scanColor,q.xy).rgb*w.z;
vec3 dx=texture2D(scanDetail,q.zy).rgb,dy=texture2D(scanDetail,q.xz).rgb,dz=texture2D(scanDetail,q.xy).rgb;
scanD=vec3(0.,0.,dx.b*w.x+dy.b*w.y+dz.b*w.z);
diffuseColor.rgb*=c;`,
			],
			["roughnessmap_fragment", "@\nroughnessFactor*=scanD.b;"],
			[
				"normal_fragment_maps",
				`dx=dx*2.-1.;dy=dy*2.-1.;dz=dz*2.-1.;
normal=normalize(normalMatrix*(normalize(facing)+${relief.toFixed(1)}*(w.x*vec3(0.,dx.y,dx.x)+w.y*vec3(dy.x,0.,dy.y)+w.z*vec3(dz.xy,0.))));`,
			],
			["emissivemap_fragment", "@\n" + finish],
			[
				"lights_fragment_end",
				// Rough faces shade their own glare where the view only grazes them.
				"@\nreflectedLight.directSpecular*=mix(1.,smoothstep(0.,.3,dot(geometryNormal,geometryViewDir)),roughnessFactor*(1.-metalnessFactor));",
			],
		],
	);
}

// Ordinary texture coordinates with the packed detail map.
export function sheet(
	scan: Loaded,
	name: string,
	options: T.MeshPhysicalMaterialParameters,
	finish = "",
	/** Share of direct light that passes through to the far side. */
	thin = 0,
	/** GLSL vec2: slope of relief below the solved grid, at `inch` metres. */
	relief = "vec2(0.)",
	/** Length of the wrinkles below the solved grid, m. */
	waveM = 0.05,
	uniforms: Record<string, T.IUniform> = {},
) {
	const { normal_fragment_maps, roughnessmap_fragment } = T.ShaderChunk;
	// Sky light that enters from the far side. A closed tube is worn: it is dark
	// inside, and drape.ts marks it with a width of a kilometre.
	const behind = `(extent.x<100.?${thin.toFixed(2)}:0.)`;
	const material = new T.MeshPhysicalMaterial({
		map: scan.color,
		normalMap: scan.detail,
		roughnessMap: scan.detail,
		...options,
	});
	Object.assign(material, {
		defines: { STANDARD: "", PHYSICAL: "", SHINY: "" },
	});
	return extend(
		material,
		name,
		uniforms,
		[
			[
				"common",
				"@\nattribute vec2 size;attribute vec3 squeeze;varying vec2 extent;varying vec3 squeezed;",
			],
			["begin_vertex", "@\nextent=size;squeezed=squeeze;"],
			[
				"shadowmap_vertex",
				// A sheet is lit on both faces. Step off it toward the lamp, further
				// than from a solid: a fold curves within a few texels of the map.
				T.ShaderChunk.shadowmap_vertex.replace(
					"vec4 shadowWorldPosition;",
					`vec4 shadowWorldPosition;
#if NUM_DIR_LIGHT_SHADOWS > 0
mat4 lamp=directionalShadowMatrix[0];
shadowWorldNormal*=-4.*sign(dot(shadowWorldNormal,vec3(lamp[0].z,lamp[1].z,lamp[2].z)));
#endif`,
				),
			],
		],
		[
			[
				"common",
				`@\nvarying vec2 extent;varying vec3 squeezed;${Object.keys(uniforms)
					.map((key) => `uniform float ${key};`)
					.join("")}${noise}`,
			],
			["map_fragment", `@\nfloat soaked=0.;${finish}`],
			[
				"normal_fragment_maps",
				normal_fragment_maps.replace(
					"mapN.xy *= normalScale;",
					"mapN.z=sqrt(max(.05,1.-dot(mapN.xy,mapN.xy)));mapN.xy*=normalScale;mapN.xy+=" +
						`${relief}+pucker(vNormalMapUv*.5,squeezed.xy,${waveM.toFixed(3)});`,
				),
			],
			[
				"roughnessmap_fragment",
				roughnessmap_fragment.replace(".g;", ".b;") +
					"\nroughnessFactor=mix(roughnessFactor,.32,soaked);",
			],
			[
				"lights_physical_fragment",
				// The film of water on wet cloth mirrors the sky without its colour.
				"@\nmaterial.specularColor=mix(material.specularColor,vec3(.035),soaked);material.specularF90=mix(material.specularF90,1.,soaked);",
			],
			[
				"lights_fragment_begin",
				// A shadow map cannot resolve cloth the light only grazes. Thin cloth
				// also shines with what falls on its far side, shadows included.
				T.ShaderChunk.lights_fragment_begin
					.replace(
						"getDirectionalLightInfo( directionalLight, directLight );",
						`$&float graze=dot(nonPerturbedNormal,directLight.direction);directLight.color*=smoothstep(0.,.35,${thin ? "abs(graze)" : "graze"});`,
					)
					.replace(
						/(getDirectionalLightInfo\([\s\S]*?)(\}\s*#pragma unroll_loop_end)/,
						thin
							? (_, body: string, end: string) =>
									// Drawn wrinkles must not mirror a sun that is behind the cloth.
									`${body.replace("RE_Direct(", "vec3 through=directLight.color;directLight.color*=step(0.,graze);\nRE_Direct(")}reflectedLight.directDiffuse+=${thin.toFixed(2)}*RECIPROCAL_PI*diffuseColor.rgb*through*max(0.,-dot(geometryNormal,directLight.direction));${end}`
							: (all: string) => all,
					)
					.replace(
						"irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );",
						`$&irradiance+=${behind}*getHemisphereLightIrradiance(hemisphereLights[i],-geometryNormal);`,
					),
			],
			[
				"lights_fragment_maps",
				T.ShaderChunk.lights_fragment_maps.replace(
					"iblIrradiance += getIBLIrradiance( geometryNormal );",
					`$&iblIrradiance+=${behind}*getIBLIrradiance(-geometryNormal);`,
				),
			],
			[
				"aomap_fragment",
				// The hollow of a fold sees less sky and more of its own colour.
				`float open=1.-clamp(1.7*squeezed.z*faceDirection,0.,.8);
reflectedLight.indirectDiffuse*=mix(vec3(open),vec3(1.),.7*diffuseColor.rgb);
// Threads hide one another where a fold turns away, so its rim does not glare.
float shown=smoothstep(.0,.5,abs(dot(geometryNormal,geometryViewDir)));
reflectedLight.indirectSpecular*=open*shown;reflectedLight.directSpecular*=shown;
// Cloth is wet under cloud, and the sky picture was taken in the sun: mirror it grey.
reflectedLight.indirectSpecular=mix(reflectedLight.indirectSpecular,vec3(luminance(reflectedLight.indirectSpecular)),soaked);
#ifdef USE_SHEEN
sheenSpecularDirect*=shown;sheenSpecularIndirect*=shown*open;
#endif`,
			],
		],
	);
}

/** Where the runoff plot lies: x of its left, z of its near side, width, depth. */
export const camp = new T.Vector4(5.5, 6, 4, 10);
// One material covers terrain, shore, lake bed, sand pit and runoff plot, so
// no seam shows where a simulated patch meets the static ground.
export function groundMaterial(
	scans: Record<string, Loaded>,
	shared: Record<string, T.IUniform>,
	sandOnly = false,
) {
	const uniforms: Record<string, T.IUniform> = {
		tract: { value: camp },
		...shared,
	};
	const names = sandOnly
		? (["sand"] as const)
		: (["grass", "dirt", "pebbles", "sand"] as const);
	for (const name of names) {
		uniforms[name + "C"] = { value: scans[name].color };
		uniforms[name + "D"] = { value: scans[name].detail };
	}
	const layer = (name: string, tile: number, weight: string) =>
		`if(${weight}>.01){scan(${name}C,${name}D,at.xz/${tile.toFixed(2)},c,d);${name === "sand" ? "c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,.62)*vec3(1.12,1.2,.98);" : name === "pebbles" ? "c*=.78;" : name === "dirt" ? "c*=mix(vec3(1.),vec3(.42,.36,.27)*(.7+.6*mottles(at.xz*1.7)),smoothstep(17.,28.,length(at.xz)));" : name === "grass" ? "c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,.8)*vec3(.4,.52,.24);float dry=mottles(at.xz*.23+4.),bush=mix(mottles(at.xz*1.1+2.),.5,smoothstep(.08,.45,foot));c*=mix(vec3(1.),mix(vec3(.6,.66,.56),mix(vec3(1.),vec3(1.24,1.04,.95),smoothstep(.45,.7,dry)),smoothstep(.3,.62,bush)),smoothstep(12.,34.,length(at.xz)));" : ""}float k=pow(${weight}*(.35+min(1.,2.2*dot(c,vec3(.33)))),3.);sumC+=k*c;sumD+=k*d;total+=k;}`;
	return extend(
		new T.MeshStandardMaterial({ vertexColors: sandOnly }),
		"ground" + sandOnly,
		uniforms,
		[
			[
				"common",
				`${place[0][1]}
${sandOnly ? "" : "attribute vec4 splat;varying vec4 mixed;uniform sampler2D plot;uniform vec4 tract;"}`,
			],
			[
				"begin_vertex",
				sandOnly
					? "@"
					: `@
mixed=splat;
vec2 cell=vec2(position.x-tract.x,tract.y-position.z)/tract.zw;
vec2 inner=min(cell,1.-cell)*tract.zw;
transformed.y+=smoothstep(-.6,0.,min(inner.x,inner.y))*texture2D(plot,cell).z;`,
			],
			place[1],
		],
		[
			[
				"common",
				`@
varying vec3 at;uniform sampler2D plot,wood,mirror;uniform mat4 mirrored;uniform sampler2D rings;uniform vec2 soak;uniform vec4 tract;uniform float heat,time;
${sandOnly ? "" : "varying vec4 mixed;uniform vec4 props[16];"}
${names.map((n) => `uniform sampler2D ${n}C,${n}D;`).join("")}
${noise}${underwater}
vec3 landD;float damp,film,glow;
// Swap in a turned copy of the scan where a slow mask says so. Tiles stop repeating.
void scan(sampler2D C,sampler2D D,vec2 p,out vec3 c,out vec3 d){
mat2 r=mat2(.8,.6,-.6,.8);vec2 q=r*p*.83+.37;
float k=smoothstep(.42,.58,mottles(p*1.3));
c=mix(texture2D(C,p).rgb,texture2D(C,q).rgb,k);
vec3 a=texture2D(D,p).rgb,b=texture2D(D,q).rgb;
d=vec3(mix(a.xy*2.-1.,(b.xy*2.-1.)*r,k),mix(a.b,b.b,k));}`,
			],
			[
				"map_fragment",
				`// Pixel footprint on flat ground. Fade patches it can no longer resolve.
vec3 eye=cameraPosition-at;float foot=.001*dot(eye,eye)/max(.3,abs(eye.y));
vec3 c,d,sumC=vec3(0.),sumD=vec3(0.);float total=0.;
${
	sandOnly
		? ""
		: `// Turf ends in ragged tufts, not in a soft gradient.
float ragged=mottles(at.xz*7.+2.),turf=smoothstep(.15+.6*ragged,.35+.6*ragged,mixed.x*1.05);
vec4 edge=vec4(turf,mixed.yzw*(1.-turf)/max(1.-mixed.x,1e-4));`
}
${
	sandOnly
		? layer("sand", 1.3, "1.")
		: layer("grass", 2.2, "edge.x") +
			layer("dirt", 2.3, "edge.y") +
			layer("pebbles", 1.5, "edge.z") +
			layer("sand", 1.3, "edge.w")
}
c=sumC/max(total,1e-5);landD=sumD/max(total,1e-5);
c*=mix(.6,.98,mix(mottles(at.xz*.31),.5,smoothstep(.3,1.6,foot)))*mix(.8,1.1,mottles(at.xz*.043+9.));
vec2 cell=vec2(at.x-tract.x,tract.y-at.z)/tract.zw;
vec2 inner=min(cell,1.-cell)*tract.zw;
float inside=smoothstep(-.6,.1,min(inner.x,inner.y));
vec2 wet=mix(soak,texture2D(plot,cell).xy,inside);
// Standing water fills the lowest ground first, up to the share PhysZ gives. The
// wood drains, and past the yard nobody sees a puddle.
float low=clamp(.65*mottles(at.xz*1.1+3.)+.35*mottles(at.xz*4.3)-.25*smoothstep(.1,.5,dot(c,vec3(.33)))-.12,0.,.5)*2.;
float yard=1.-smoothstep(9.,14.,length(at.xz));
damp=max(wet.x,smoothstep(.09,.0,at.y-level-.03*mottle(at.xz*3.)));
film=yard*smoothstep(1.02-wet.y,1.3-wet.y,low+.02)*(1.-.9*${sandOnly ? "0." : "mixed.x"});
glow=0.;
${
	sandOnly
		? ""
		: `float r=length(at.xz)+.12*(mottles(at.xz*9.)-.5);
float burned=step(0.,heat),ash=burned*(1.-smoothstep(.36,.5,r)),soot=burned*(1.-smoothstep(.5,1.3,r+.5*(mottles(at.xz*3.1+5.)-.5)));
c*=1.-.78*soot;
// Pale ash blown between the stones.
c=mix(c,vec3(.2,.19,.18),.7*burned*smoothstep(.95,.45,r)*smoothstep(.5,.72,mottles(at.xz*17.+2.)));
c=mix(c,mix(vec3(.012),vec3(.13,.125,.12),pow(mottles(at.xz*31.),2.2)),ash);
glow=.35*max(0.,heat)*smoothstep(.3,.05,r)*smoothstep(.6,.8,.6*mottles(at.xz*42.)+.4*mottles(at.xz*105.+time*.05))*.8;`
}
c*=mix(1.,.4,damp)*mix(1.,.6,film);
diffuseColor.rgb=c;`,
			],
			[
				"roughnessmap_fragment",
				"float roughnessFactor=at.y<level?1.:mix(mix(.88+.12*landD.b,.28,damp*mix(.3,1.,yard)*(.4+.6*smoothstep(.35,.62,mottles(at.xz*2.3+6.)))),.03,film);",
			],
			[
				"normal_fragment_maps",
				`vec3 up=inverseTransformDirection(normal,viewMatrix);
up=normalize(up+vec3(landD.x,0.,landD.y)*1.15*(1.-film)*(1.-.35*damp));
// Puddles carry the rings of the drops that the lake receives.
vec2 pelt=texture2D(rings,at.xz/3.3333).xy*film;up=normalize(up+vec3(-pelt.x,0.,-pelt.y));
normal=normalize((viewMatrix*vec4(up,0.)).xyz);`,
			],
			[
				"emissivemap_fragment",
				"totalEmissiveRadiance+=vec3(1.,.2,.03)*glow*9.;",
			],
			[
				"aomap_fragment",
				sandOnly
					? "@"
					: `float open=1.;for(int i=0;i<16;i++){vec4 b=props[i];vec2 o=at.xz-b.xy;open*=1.-b.w*exp(-dot(o,o)/(b.z*b.z));}
reflectedLight.indirectDiffuse*=open;reflectedLight.indirectSpecular*=open*(1.-film);// The film below mirrors the sky.
// Shade of the wood beyond the reach of the shadow map. It goes on where the
// planted trees end.
float away=max(abs(at.x),abs(at.z)),under=max(texture2D(wood,at.xz/240.+.5).r*smoothstep(13.,17.,away),smoothstep(85.,110.,away));
reflectedLight.directDiffuse*=1.-.92*under;reflectedLight.directSpecular*=1.-under;reflectedLight.indirectDiffuse*=1.-.45*under;`,
			],
			[
				"opaque_fragment",
				`${
					sandOnly
						? ""
						: `// Standing films mirror the lake's last reflection pass. The planes differ
// by about 0.25 m, which only shows on props right beside the film.
vec3 gaze=normalize(cameraPosition-at);vec4 seat=mirrored*vec4(at,1.);
// Too shallow for wind waves: the drops stir it.
vec2 ripple=(texture2D(slopes,at.xz/1.7).xy+texture2D(slopes,at.zx/.6+.3).xy)*.05+texture2D(rings,at.xz/3.3333).xy*.12;
float fresnel=${mirrored("max(gaze.y,.02)")};
outgoingLight=mix(outgoingLight,outgoingLight*(1.-fresnel)+fresnel*texture2D(mirror,clamp(seat.xy/seat.w+ripple,.001,.999)).rgb,film*step(level,at.y));`
				}
outgoingLight=submerge(caustic(outgoingLight,at),at);
@`,
			],
		],
	);
}

export const hide = (
	leather: Loaded,
	color: T.ColorRepresentation = 0xff8a78,
	finish = "",
) => scanned(leather, 0.3, { color, roughness: 0.75 }, finish, {}, 2);
