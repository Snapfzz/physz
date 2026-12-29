import { patter } from "@snapfzz/physz/environment.js";
import type { Forest } from "@snapfzz/physz/forest.js";
import * as T from "three";
import { crownGlsl, drop, life, reach, survey } from "./rain.ts";

// The rain of the forest, all around the camera. PhysZ gives how many drops the air
// holds, how wide and fast they are, how much light a metre of rain takes, the gusts,
// the crowns that catch rain and what drips from them. Where each drop is comes from the
// seed of the forest and is drawn. Nothing here feeds back.
//
// Close by single drops fall. Beyond, too many cross each pixel to tell apart, so three
// veils stand around the camera and take the light that so much rain takes.
/** Sides of the two boxes of drops, m, and drops in each. The small one holds nearly all
 * drops over 1.5 mm in the heaviest rain, the wide one one in twenty. */
const boxes = [
	[4.5, 40000],
	[11, 60000],
] as const;
/** The wide box and splashes reach this far over and under the camera, m. */
const over = 6;
const splashes = 60000;
/** One drop in so many is a drip where crowns are. */
const drips = 12;
/** Seconds that the shutter is open, as in a film. */
const shutter = 1 / 48;
/** Middle and depth of each veil, m, and how far single streaks stand out in it. So many
 * drops share a pixel far away that none does. Set by eye. */
const veils = [
	[5.5, 4, 7],
	[11, 9, 1.8],
	[30, 45, 0],
] as const;

export function downpour(
	forest: Forest,
	time: T.IUniform<number>,
	acres: T.IUniform<T.Vector2>,
	/** Colour of the sky that drops show upside down. */
	glow: T.Color,
	/** GLSL with `float floor_(vec2)`, the ground or water at a place, and `float wet(vec2)`,
	 * the depth of the water there. */
	landGlsl: string,
	land: Record<string, T.IUniform>,
) {
	const about = JSON.parse(forest.about()).space as {
		cells: [number, number];
		cellM: number;
		seed: number;
		air: [number, number, number];
	};
	// SplitMix32. One row of a simple generator puts drops on lines.
	let state = about.seed >>> 0;
	const rand = () => {
		state = (state + 0x9e3779b9) >>> 0;
		let v = state;
		v = Math.imul(v ^ (v >>> 16), 0x21f0aaad);
		v = Math.imul(v ^ (v >>> 15), 0x735a2d97);
		return ((v ^ (v >>> 15)) >>> 0) / 4294967296;
	};
	const map = (
		data: Uint8Array<ArrayBuffer> | Uint16Array<ArrayBuffer>,
		wide: number,
		long: number,
	) => {
		const bytes = data instanceof Uint8Array;
		const made = new T.DataTexture(
			data,
			wide,
			long,
			bytes ? T.RedFormat : T.RGFormat,
			bytes ? T.UnsignedByteType : T.HalfFloatType,
		);
		made.minFilter = made.magFilter = T.LinearFilter;
		made.unpackAlignment = 1;
		return made;
	};
	const [wide, long] = about.cells;
	const cover = map(new Uint8Array(wide * long), wide, long);
	const wind = map(
		new Uint16Array(2 * about.air[0] * about.air[2]),
		about.air[0],
		about.air[2],
	);
	const lean = { value: new T.Vector2() },
		middle = { value: new T.Vector2() };
	const roofs = survey(boxes[1][0], lean, middle);
	const uniforms = {
		...land,
		time,
		acres,
		lean,
		middle,
		base: { value: 0 },
		cover: { value: cover },
		wind: { value: wind },
		/** Mean of the wind around the camera, m/s. Gusts count against it. */
		mean: { value: 1 },
		glow: { value: glow },
		/** Drops over 1 mm in a cubic metre, and light that a metre of rain takes. */
		many: { value: 0 },
		takes: { value: 0 },
		/** Number, width and speed of drips. */
		drip: { value: new T.Vector3(0, 5, 8) },
		/** Width, mm, and speed, m/s, of drops of equal number. */
		sizes: { value: Array.from({ length: 16 }, () => new T.Vector2(2, 6.5)) },
		roofs: { value: roofs.texture },
		path: {
			value: Array.from({ length: drop.times }, () => new T.Vector3()),
		},
		pixels: { value: 1 },
		lens: { value: 1 },
	};
	const shared = /* glsl */ `uniform float many,takes,pixels,mean;uniform vec2 lean,middle,acres;
uniform vec3 drip,glow;uniform vec2 sizes[16];uniform sampler2D cover,wind;`;
	const fall = /* glsl */ `attribute vec4 drop;${shared}uniform float base;uniform sampler2D roofs;
${landGlsl}
// Width and speed of this drop, its height, where it lands, and whether it is there.
bool follow(float side,float tall,float some,out vec2 size,out float y,out float ends,out vec2 foot,out float pool){
bool hangs=gl_InstanceID%${drips}==0;
size=hangs?drip.yz:sizes[int(fract(drop.w*97.13)*16.)];
float lo=base-.5*tall,way=drop.z*tall-size.y*time-lo,turn=floor(way/tall);
y=lo+way-turn*tall;
// Each round falls somewhere else. What drips from a leaf falls from the same leaf.
vec2 spot=fract(drop.xy+(hangs?0.:turn)*vec2(.754877,.569840)),mid=middle+(side<${boxes[1][0]}.?lean*base+cameraPosition.xz-middle:vec2(0.));
foot=mid+(fract(spot-mid/side)-.5)*side;
vec2 at=(foot-middle)/${boxes[1][0]}.+.5;
vec4 hit=all(lessThan(abs(at-.5),vec2(.5)))?texture2D(roofs,at):vec4(0.);
vec2 land=foot-lean*(base-1.5);land=foot-lean*floor_(land);
ends=floor_(land);pool=wet(land);
if(hit.a!=0.&&hit.r>ends){ends=hit.r;pool=0.;}
// Leaves catch rain. What they let through is finer rain and drips.
float crown=texture2D(cover,land/acres).r;
vec2 blow=texture2D(wind,land/acres).xy;
// Gusts bring rain in sheets.
float dense=clamp(length(blow)/max(mean,.2),.35,1.8);
float share=hangs?crown*min(1.,drip.x*some*${drips}.):min(1.,many*some*dense)*(1.-.6*crown);
vec2 rim=abs(foot-mid)/side;
return drop.w<share&&max(rim.x,rim.y)<.5;}
vec3 along(vec2 foot,float y){return vec3(foot.x-lean.x*y,y,foot.y-lean.y*y);}
`;
	const quad = new T.PlaneGeometry(1, 1);
	const seeds = new T.InstancedBufferAttribute(
		Float32Array.from({ length: 4 * (boxes[0][1] + boxes[1][1]) }, rand),
		4,
	);
	const layer = (count: number, vertex: string, fragmentShader: string) => {
		const geometry = new T.InstancedBufferGeometry();
		geometry.index = quad.index;
		geometry.setAttribute("position", quad.attributes.position!);
		geometry.setAttribute("drop", seeds);
		geometry.instanceCount = count;
		const mesh = new T.Mesh(
			geometry,
			new T.ShaderMaterial({
				transparent: true,
				depthWrite: false,
				side: T.DoubleSide,
				uniforms,
				vertexShader: fall + vertex,
				fragmentShader,
			}),
		);
		mesh.frustumCulled = false;
		mesh.renderOrder = 5;
		return mesh;
	};
	const [near, far] = boxes;
	const streaks = layer(
		near[1] + far[1],
		`varying float fade,across_,along_,odd;
void main(){
gl_Position=vec4(2.);
bool close=gl_InstanceID<${near[1]};float side=close?${near[0]}:${far[0]}.,tall=close?${near[0]}:${2 * over}.;
vec2 size,foot;float y,ends,pool;
if(!follow(side,tall,close?${(near[0] ** 3 / near[1]).toFixed(6)}:${((far[0] ** 2 * 2 * over) / far[1] / 25).toFixed(6)},size,y,ends,foot,pool))return;
float length_=size.y*${shutter.toFixed(5)};
if(y+length_<ends)return;
// The surface cuts the streak.
vec3 p=along(foot,max(y+length_*(position.y+.5),ends));float range=distance(p,cameraPosition);
// Small drops drift further in the same wind.
// Eddies push each its own way.
vec2 aslant=lean*6.5/size.y+.05*(fract(drop.xy*vec2(431.,277.))-.5);
vec3 way=normalize(vec3(-aslant.x,1.,-aslant.y));
vec3 wide=normalize(cross(way,p-cameraPosition));
float pixel=2.*range/(pixels*projectionMatrix[1][1]),width=size.x*.001,broad=max(width,1.3*pixel);
p+=wide*position.x*broad;
across_=position.x*2.;along_=position.y+.5;odd=fract(drop.w*571.7+drop.x*31.);
// A drop crosses a point of the picture for its width over its speed. Drops also gather
// the light of the sky, which the factor stands for. It is set by eye.
fade=width/length_*min(1.,width/broad)*(3.+9.*odd*odd)*smoothstep(.3,.9,range);
fade*=close?smoothstep(${(near[0] / 2).toFixed(2)},${(near[0] / 3).toFixed(2)},range):smoothstep(1.2,2.2,range)*smoothstep(${far[0]}.,6.,range);
gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
		`uniform vec3 glow;varying float fade,across_,along_,odd;void main(){
// A drop trembles as it falls, so its streak is not even.
float even=.8+.2*sin(along_*(9.+20.*odd)+odd*40.);
gl_FragColor=vec4(glow,min(.6,fade*even)*(1.-across_*across_)*smoothstep(0.,.12,along_)*smoothstep(1.,.88,along_));}`,
	);
	const crowns = layer(
		splashes,
		`varying vec2 at;varying float age,seed,fade,grain;
void main(){
gl_Position=vec4(2.);vec2 size,foot;float y,ends,pool;
if(!follow(${far[0]}.,${2 * over}.,${((far[0] ** 2 * 2 * over) / splashes / 10).toFixed(6)},size,y,ends,foot,pool)||pool>.004)return;
age=(ends-y)/size.y;if(age<0.||age>${life})return;
seed=drop.w*91.+drop.x*37.;
vec3 p=along(foot,ends);float range=distance(p,cameraPosition);
vec3 wide=normalize(cross(vec3(0.,1.,0.),cameraPosition-p));
at=vec2(position.x*2.,position.y+.5);
float pixel=2.*range/(pixels*projectionMatrix[1][1]);grain=pixel;
fade=smoothstep(.3,.8,range)*smoothstep(.8,2.4,size.x);
// Wide drops throw more.
float big=${reach}*clamp(size.x/2.,.6,1.8);
p+=wide*at.x*big+vec3(0.,at.y*big,0.);
gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
		crownGlsl,
	);
	// The veils. Streaks are columns around the camera, each with its own drops.
	const tube = new T.CylinderGeometry(1, 1, 2, 48, 1, true);
	const curtains = veils.map(([away, deep, stand], i) => {
		const mesh = new T.Mesh(
			tube,
			new T.ShaderMaterial({
				transparent: true,
				depthWrite: false,
				side: T.BackSide,
				uniforms,
				vertexShader: `${landGlsl}varying vec3 at;varying float low;void main(){at=position*vec3(${away}.,${away}.,${away}.);gl_Position=projectionMatrix*viewMatrix*vec4(cameraPosition+at,1.);
low=floor_(cameraPosition.xz+at.xz);}`,
				fragmentShader: `${shared}uniform float lens,time;varying vec3 at;varying float low;
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
void main(){
float turn=atan(at.z,at.x),y=at.y+cameraPosition.y;
vec2 side=vec2(-at.z,at.x)/${away}.;
// Rain leans with the wind.
float u=turn*${away}.+dot(lean,side)*at.y;
float pixel=2.*${away}./(pixels*lens),streaks=0.;
// Rows of columns that lean a little each its own way, so that no comb shows.
for(int k=0;k<3;k++){
float u=u+(float(k)-1.)*.035*at.y,wide=max(1.3*pixel,.003)*(1.+.37*float(k)),c=floor(u/wide),own=hash(vec2(c,float(k)*7.+${i * 13}.));
vec2 size=sizes[int(own*16.)];
float tall=size.y*${shutter.toFixed(5)},gap=tall*3.,v=(y+size.y*time)/gap+hash(vec2(c,3.+float(k))) *91.;
float cell=floor(v),here=fract(v)*3.,chance=hash(vec2(c+17.*float(k),mod(cell,4096.)));
streaks+=step(chance,.8)*smoothstep(0.,.2,here)*smoothstep(1.,.8,here)*(.3+1.4*pow(fract(chance*91.),2.))*(1.-pow(abs(fract(u/wide)*2.-1.),2.));}
vec2 place=cameraPosition.xz+at.xz;
float dense=clamp(length(texture2D(wind,place/acres).xy)/max(mean,.2),.3,1.9);
dense*=1.-.45*texture2D(cover,place/acres).r;
// Eddies crowd the drops here and part them there.
vec2 q=vec2(u*.35,y*.12+time*.8)+vec2(0.,${i * 31}.);vec2 cell=floor(q),f=smoothstep(0.,1.,fract(q));
dense*=.45+1.1*mix(mix(hash(cell),hash(cell+vec2(1.,0.)),f.x),mix(hash(cell+vec2(0.,1.)),hash(cell+1.),f.x),f.y);
float veil=1.-exp(-takes*${deep}.*dense);
// Nothing at the ends of the tube, and no line where it meets the ground.
float edge=smoothstep(0.,${(away / 5).toFixed(2)},y-low)*smoothstep(1.,.75,abs(at.y)/${away}.);
gl_FragColor=vec4(glow,min(.7,veil*(.6+${stand.toFixed(1)}*streaks))*edge);}`,
			}),
		);
		mesh.frustumCulled = false;
		// The far one first.
		mesh.renderOrder = 4 - 0.1 * i;
		return mesh;
	});
	const group = new T.Group().add(...curtains, crowns, streaks);
	group.visible = false;
	const aim = new T.Vector2();
	let falls = 6.5;
	const size = new T.Vector2();
	return {
		group,
		take(forest: Forest) {
			const drops = forest.field("drops")!;
			group.visible = drops[0]! > 0 || drops[2]! > 0;
			if (!group.visible) return;
			[uniforms.many.value, uniforms.takes.value] = [drops[0]!, drops[1]!];
			uniforms.drip.value.fromArray(drops, 2);
			for (const [i, to] of uniforms.sizes.value.entries())
				to.fromArray(drops, 5 + 2 * i);
			falls = uniforms.sizes.value[8]!.y;
			const caught = forest.field("cover")!,
				blows = forest.field("wind")!;
			const [a, b] = [cover.image.data!, wind.image.data!];
			for (let i = 0; i < caught.length; i++) a[i] = 255 * caught[i]!;
			let sum = 0;
			for (let i = 0; i < blows.length; i++)
				b[i] = T.DataUtils.toHalfFloat(blows[i]!);
			aim.set(0, 0);
			for (let i = 0; i < blows.length; i += 2) {
				sum += Math.hypot(blows[i]!, blows[i + 1]!);
				aim.x += blows[i]!;
				aim.y += blows[i + 1]!;
			}
			uniforms.mean.value = (2 * sum) / blows.length;
			aim.multiplyScalar(2 / blows.length);
			if (!lean.value.x) lean.value.copy(aim).divideScalar(falls);
			cover.needsUpdate = wind.needsUpdate = true;
			const { path } = patter({ ...drop, windMps: [0, 0, 0] });
			for (const [i, row] of path.entries())
				uniforms.path.value[i]!.set(...row);
		},
		look(
			renderer: T.WebGLRenderer,
			scene: T.Scene,
			camera: T.PerspectiveCamera,
		) {
			if (!group.visible) return;
			// Slowly, as drops in the air do not turn at once.
			lean.value.lerp(size.copy(aim).divideScalar(falls), 0.02);
			uniforms.base.value = camera.position.y;
			uniforms.pixels.value = renderer.getDrawingBufferSize(size).height;
			uniforms.lens.value = camera.projectionMatrix.elements[5];
			roofs.look(renderer, scene, camera);
		},
	};
}
