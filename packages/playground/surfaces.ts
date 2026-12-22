import * as T from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

// Scanned surfaces and photographed light. Presentation only: nothing here
// writes simulation state. Sources and licences are in assets/SOURCES.json.
const files = {
	grass: ["asset:grass-color.webp", "asset:grass-detail.webp"],
	dirt: ["asset:dirt-color.webp", "asset:dirt-detail.webp"],
	pebbles: ["asset:pebbles-color.webp", "asset:pebbles-detail.webp"],
	sand: ["asset:sand-color.webp", "asset:sand-detail.webp"],
	timber: ["asset:timber-color.webp", "asset:timber-detail.webp"],
	bark: ["asset:bark-color.webp", "asset:bark-detail.webp"],
	denim: ["asset:denim-color.webp", "asset:denim-detail.webp"],
	leather: ["asset:leather-color.webp", "asset:leather-detail.webp"],
	conifers: ["asset:conifers-color.webp", "asset:conifers-detail.webp"],
};
type Scan = { color: T.Texture; detail: T.Texture };
export type Scans = Record<keyof typeof files, Scan>;

export async function image(url: string, color = false) {
	const map = await new T.TextureLoader().loadAsync(url);
	map.wrapS = map.wrapT = T.RepeatWrapping;
	map.anisotropy = 8;
	if (color) map.colorSpace = T.SRGBColorSpace;
	return map;
}
export async function loadScans() {
	const entries = await Promise.all(
		Object.entries(files).map(async ([name, [color, detail]]) => [
			name,
			{ color: await image(color, true), detail: await image(detail) },
		]),
	);
	return Object.fromEntries(entries) as Scans;
}

// The panorama turns so its mountain stands behind the lake.
const turn = 0.52;
export async function daylight(renderer: T.WebGLRenderer) {
	const [probe, photo] = await Promise.all([
		new HDRLoader().setDataType(T.FloatType).loadAsync("asset:sky.hdr"),
		image("asset:sky.webp"),
	]);
	const { data, width, height } = probe.image as unknown as {
		data: Float32Array;
		width: number;
		height: number;
	};
	// Move the solar disc out of the probe and into one shadowed light, so its
	// energy is counted once.
	const limit = 12;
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
	photo.wrapT = T.ClampToEdgeWrapping;
	photo.generateMipmaps = false;
	photo.minFilter = T.LinearFilter;
	const sky = new T.Mesh(
		new T.SphereGeometry(1500, 64, 32),
		new T.ShaderMaterial({
			side: T.BackSide,
			depthWrite: false,
			uniforms: { photo: { value: photo }, veil: { value: 0 } },
			vertexShader:
				"varying vec3 ray;void main(){ray=(modelMatrix*vec4(position,0.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(ray+cameraPosition,1.);}",
			fragmentShader: `uniform sampler2D photo;uniform float veil;varying vec3 ray;void main(){
vec3 d=normalize(ray);
float u=atan(d.z,d.x)/6.2831853+${(turn + 0.25).toFixed(4)};
float v=(.5-asin(d.y)/3.14159265)*4096./2240.;
vec3 c=pow(textureLod(photo,vec2(u,1.-min(v,.999)),0.).rgb,vec3(2.2));
c/=max(vec3(.004),1.-c);
// Rain cloud lowers and greys the photographed sky. Distance goes first.
c=mix(c,mix(vec3(.3,.34,.38),vec3(.52,.56,.6),smoothstep(-.02,.5,d.y)),veil*mix(.72,.97,smoothstep(.22,.4,d.y)));
gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
		}),
	);
	sky.frustumCulled = false;
	sky.renderOrder = -1;
	return {
		sky,
		sun,
		irradiance,
		environment,
		turn: -2 * Math.PI * (turn + 0.25),
	};
}

export const noise = /* glsl */ `
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float mottle(vec2 p){vec2 i=floor(p),f=fract(p);f*=f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float mottles(vec2 p){return .55*mottle(p)+.3*mottle(p*2.13+7.)+.15*mottle(p*4.31+3.);}
`;
// Beer-Lambert absorption over the lit path down and the seen path up, plus
// caustics from the committed PhysZ slopes: a thin sheet at depth d focuses
// light by 1 / (1 + d (n - 1) / n div(slope)).
export const underwater = /* glsl */ `
uniform float level;uniform sampler2D slopes;
vec3 caustic(vec3 c,vec3 w){
float d=level-w.y;if(d<=0.)return c;
vec2 p=w.xz/6.,e=vec2(1.5/128.,0.);
float div=(texture2D(slopes,p+e).x-texture2D(slopes,p-e).x+texture2D(slopes,p+e.yx).y-texture2D(slopes,p-e.yx).y)/(12.*e.x);
return c*mix(1.,clamp(1./max(.3,1.+.25*min(d,.7)*div),.55,2.4),exp(-d*.8));}
vec3 submerge(vec3 c,vec3 w){
float d=level-w.y;if(d<=0.)return c;
float path=d*(1.25+1./max(.35,normalize(cameraPosition-w).y));
vec3 t=exp(-path*vec3(.95,.34,.3));
return c*t+vec3(.016,.066,.074)*(1.-t);}
`;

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
	scan: Scan,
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
local=position;facing=normal;origin=modelMatrix[3].xyz*3.7;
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
	.map(([name]) => `uniform float ${name};`)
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
		],
	);
}

// Ordinary texture coordinates with the packed detail map.
export function sheet(
	scan: Scan,
	name: string,
	options: T.MeshPhysicalMaterialParameters,
	finish = "",
) {
	const { normal_fragment_maps, roughnessmap_fragment } = T.ShaderChunk;
	return extend(
		new T.MeshPhysicalMaterial({
			map: scan.color,
			normalMap: scan.detail,
			roughnessMap: scan.detail,
			...options,
		}),
		name,
		{},
		[],
		[
			["map_fragment", "@\n" + finish],
			[
				"normal_fragment_maps",
				normal_fragment_maps.replace(
					"mapN.xy *= normalScale;",
					"mapN.z=sqrt(max(.05,1.-dot(mapN.xy,mapN.xy)));mapN.xy*=normalScale;",
				),
			],
			["roughnessmap_fragment", roughnessmap_fragment.replace(".g;", ".b;")],
		],
	);
}

// One material covers terrain, shore, lake bed, sand pit and runoff plot, so
// no seam shows where a simulated patch meets the static ground.
export function groundMaterial(
	scans: Scans,
	shared: Record<string, T.IUniform>,
	sandOnly = false,
) {
	const uniforms: Record<string, T.IUniform> = { ...shared };
	const names = sandOnly
		? (["sand"] as const)
		: (["grass", "dirt", "pebbles", "sand"] as const);
	for (const name of names) {
		uniforms[name + "C"] = { value: scans[name].color };
		uniforms[name + "D"] = { value: scans[name].detail };
	}
	const layer = (name: string, tile: number, weight: string) =>
		`if(${weight}>.01){scan(${name}C,${name}D,at.xz/${tile.toFixed(2)},c,d);${name === "sand" ? "c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,.62)*vec3(1.12,1.2,.98);" : name === "pebbles" ? "c*=.78;" : name === "grass" ? "c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,.8)*vec3(.4,.52,.24);float dry=mottles(at.xz*.23+4.),bush=mottles(at.xz*1.1+2.);c*=mix(vec3(1.),mix(vec3(.6,.66,.56),mix(vec3(1.),vec3(1.24,1.04,.95),smoothstep(.45,.7,dry)),smoothstep(.3,.62,bush)),smoothstep(12.,34.,length(at.xz)));" : ""}float k=pow(${weight}*(.35+min(1.,2.2*dot(c,vec3(.33)))),3.);sumC+=k*c;sumD+=k*d;total+=k;}`;
	return extend(
		new T.MeshStandardMaterial({ vertexColors: sandOnly }),
		"ground" + sandOnly,
		uniforms,
		[
			[
				"common",
				`${place[0][1]}
${sandOnly ? "" : "attribute vec4 splat;varying vec4 mixed;uniform sampler2D plot;"}`,
			],
			[
				"begin_vertex",
				sandOnly
					? "@"
					: `@
mixed=splat;
vec2 cell=vec2((position.x-5.5)/4.,(6.-position.z)/10.);
vec2 inner=min(cell,1.-cell)*vec2(4.,10.);
transformed.y+=smoothstep(-.6,0.,min(inner.x,inner.y))*texture2D(plot,cell).z;`,
			],
			place[1],
		],
		[
			[
				"common",
				`@
varying vec3 at;uniform sampler2D plot;uniform vec2 soak;uniform float heat,time;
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
				`vec3 c,d,sumC=vec3(0.),sumD=vec3(0.);float total=0.;
${
	sandOnly
		? layer("sand", 1.3, "1.")
		: layer("grass", 2.2, "mixed.x") +
			layer("dirt", 2.3, "mixed.y") +
			layer("pebbles", 1.5, "mixed.z") +
			layer("sand", 1.3, "mixed.w")
}
c=sumC/max(total,1e-5);landD=sumD/max(total,1e-5);
c*=mix(.6,.98,mottles(at.xz*.31))*mix(.8,1.1,mottles(at.xz*.043+9.));
vec2 cell=vec2((at.x-5.5)/4.,(6.-at.z)/10.);
vec2 inner=min(cell,1.-cell)*vec2(4.,10.);
float inside=smoothstep(-.6,.1,min(inner.x,inner.y));
vec2 wet=mix(soak,texture2D(plot,cell).xy,inside);
float low=1.-smoothstep(.1,.5,dot(c,vec3(.33)))*.6-mottles(at.xz*2.7)*.5;
damp=max(sqrt(clamp(wet.y,0.,1.)),smoothstep(.09,.0,at.y-level-.03*mottle(at.xz*3.)));
film=smoothstep(.35,.95,sqrt(min(1.,wet.x*1000.))*1.5+low*.35)*(1.-.9*${sandOnly ? "0." : "mixed.x"});
glow=0.;
${
	sandOnly
		? ""
		: `float r=length(at.xz)+.12*(mottles(at.xz*9.)-.5);
float ash=1.-smoothstep(.36,.5,r),soot=1.-smoothstep(.45,1.25,r);
c*=1.-.62*soot;
c=mix(c,mix(vec3(.025),vec3(.24,.23,.22),pow(mottles(at.xz*31.),2.2)),ash);
glow=heat*smoothstep(.34,.05,r)*pow(mottles(at.xz*24.+time*.05),3.)*2.2;`
}
c*=mix(1.,.42,damp)*mix(1.,.72,film);
diffuseColor.rgb=c;`,
			],
			[
				"roughnessmap_fragment",
				"float roughnessFactor=at.y<level?1.:mix(mix(.88+.12*landD.b,.42,.7*damp),.05,film);",
			],
			[
				"normal_fragment_maps",
				`vec3 up=inverseTransformDirection(normal,viewMatrix);
up=normalize(up+vec3(landD.x,0.,-landD.y)*1.15*(1.-.93*film));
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
reflectedLight.indirectDiffuse*=open;reflectedLight.indirectSpecular*=open;`,
			],
			[
				"opaque_fragment",
				"outgoingLight=submerge(caustic(outgoingLight,at),at);\n@",
			],
		],
	);
}
