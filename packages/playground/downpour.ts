import { patter } from "@snapfzz/physz/environment.js";
import type { Forest } from "@snapfzz/physz/forest.js";
import * as T from "three";
import { crownGlsl, drop, life, reach, survey } from "./rain.ts";

// The rain of the forest, all around the camera. PhysZ gives how many drops the air
// holds, how wide and fast they are, how each leans in the wind, how much light a metre
// of rain takes, how gusts crowd it, the crowns that catch rain and what drips from them. Where each drop is comes from the
// seed of the forest and is drawn. Nothing here feeds back.
//
// Close by single drops fall. Beyond, too many cross each pixel to tell apart, so two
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
/** Drops that land on moving leaves: most at once, and the last of their way, m. */
const strikes = 4096,
	last = 0.4;
/** Seconds that the shutter is open, as in a film. */
const shutter = 1 / 48;
/** Middle and depth of each veil, m, and how far single streaks stand out in it. So many
 * drops share a pixel far away that none does. Set by eye. */
const veils = [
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
			bytes ? T.RGFormat : T.RedFormat,
			bytes ? T.UnsignedByteType : T.HalfFloatType,
		);
		made.minFilter = made.magFilter = T.LinearFilter;
		made.unpackAlignment = 1;
		return made;
	};
	const [wide, long] = about.cells;
	/** Share of the rain that crowns catch, and of the drops that pass them. */
	const cover = map(new Uint8Array(2 * wide * long), wide, long);
	const sheets = map(
		new Uint16Array(about.air[0] * about.air[2]),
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
		/** How gusts crowd the rain. */
		sheets: { value: sheets },
		glow: { value: glow },
		/** Drops over 1 mm in a cubic metre, and light that a metre of rain takes. */
		many: { value: 0 },
		takes: { value: 0 },
		/** Drips in a cubic metre. */
		drip: { value: 0 },
		/** Of drops of equal number, and last of a drip: width, mm, speed, m/s, slant
		 * against `lean`, and size of the splash. */
		sizes: { value: Array.from({ length: 17 }, () => new T.Vector4()) },
		roofs: { value: roofs.texture },
		path: {
			value: Array.from({ length: drop.times }, () => new T.Vector3()),
		},
		pixels: { value: 1 },
		lens: { value: 1 },
	};
	const shared = /* glsl */ `uniform float many,takes,pixels,drip;uniform vec2 lean,middle,acres;
uniform vec3 glow;uniform vec4 sizes[17];uniform sampler2D cover,sheets;`;
	const fall = /* glsl */ `attribute vec4 drop;${shared}uniform float base;uniform sampler2D roofs;
${landGlsl}
// Width and speed of this drop, its height, where it lands, and whether it is there.
bool follow(float side,float tall,float some,out vec4 size,out float y,out float ends,out vec2 foot,out float pool){
bool hangs=gl_InstanceID%${drips}==0;
size=sizes[hangs?16:int(fract(drop.w*97.13)*16.)];
float lo=base-.5*tall,way=drop.z*tall-size.y*time-lo,turn=floor(way/tall);
y=lo+way-turn*tall;
// Each round falls somewhere else. What drips from a leaf falls from the same leaf.
vec2 spot=fract(drop.xy+(hangs?0.:turn)*vec2(.754877,.569840)),mid=middle+(side<${boxes[1][0]}.?lean*base+cameraPosition.xz-middle:vec2(0.));
foot=mid+(fract(spot-mid/side)-.5)*side;
vec2 at=(foot-middle)/${boxes[1][0]}.+.5;
vec4 hit=all(lessThan(abs(at-.5),vec2(.5)))?texture2D(roofs,at):vec4(0.);
vec2 land=foot-lean*(base-1.5);land=foot-lean*floor_(land);
ends=floor_(land);pool=wet(land);
if(hit.a!=0.&&hit.r>ends){ends=hit.r;pool=0.;
// The last of the way to a leaf belongs to the drop that moves it.
if(hit.a<0.){ends+=${last};pool=1.;}}
// Leaves catch rain. What they let through is finer rain and drips.
vec2 crown=texture2D(cover,land/acres).rg;
// Gusts bring rain in sheets.
float dense=texture2D(sheets,land/acres).r;
float share=hangs?crown.r*min(1.,drip*some*${drips}.):min(1.,many*some*dense)*crown.g;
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
	const streakGlsl = `uniform vec3 glow;varying float fade,across_,along_,odd;void main(){
// A drop trembles as it falls, so its streak is not even.
float even=.8+.2*sin(along_*(9.+20.*odd)+odd*40.);
gl_FragColor=vec4(glow,min(.6,fade*even)*(1.-across_*across_)*smoothstep(0.,.12,along_)*smoothstep(1.,.88,along_));}`;
	const streaks = layer(
		near[1] + far[1],
		`varying float fade,across_,along_,odd;
void main(){
gl_Position=vec4(2.);
bool close=gl_InstanceID<${near[1]};float side=close?${near[0]}:${far[0]}.,tall=close?${near[0]}:${2 * over}.;
vec4 size;vec2 foot;float y,ends,pool;
if(!follow(side,tall,close?${(near[0] ** 3 / near[1]).toFixed(6)}:${((far[0] ** 2 * 2 * over) / far[1] / 25).toFixed(6)},size,y,ends,foot,pool))return;
float length_=size.y*${shutter.toFixed(5)};
if(y+length_<ends)return;
// The surface cuts the streak.
vec3 p=along(foot,max(y+length_*(position.y+.5),ends));float range=distance(p,cameraPosition);
// Small drops drift further in the same wind.
// Eddies push each its own way.
vec2 aslant=lean*size.z+.05*(fract(drop.xy*vec2(431.,277.))-.5);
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
		streakGlsl,
	);
	const crowns = layer(
		splashes,
		`varying vec2 at;varying float age,seed,fade,grain;
void main(){
gl_Position=vec4(2.);vec4 size;vec2 foot;float y,ends,pool;
if(!follow(${far[0]}.,${2 * over}.,${((far[0] ** 2 * 2 * over) / splashes / 10).toFixed(6)},size,y,ends,foot,pool)||pool>.004)return;
age=(ends-y)/size.y;if(age<0.||age>${life})return;
seed=drop.w*91.+drop.x*37.;
vec3 p=along(foot,ends);float range=distance(p,cameraPosition);
vec3 wide=normalize(cross(vec3(0.,1.,0.),cameraPosition-p));
at=vec2(position.x*2.,position.y+.5);
float pixel=2.*range/(pixels*projectionMatrix[1][1]);grain=pixel;
fade=smoothstep(.3,.8,range)*smoothstep(.8,2.4,size.x);
float big=${reach}*size.w;
p+=wide*at.x*big+vec3(0.,at.y*big,0.);
gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
		crownGlsl,
	);
	// Drops on the leaves that move. Rust says where and when each one lands.
	const landing = new T.InstancedBufferGeometry();
	landing.index = quad.index;
	landing.setAttribute("position", quad.attributes.position!);
	const lands = new T.InstancedBufferAttribute(
			new Float32Array(4 * strikes),
			4,
		),
		kinds = new T.InstancedBufferAttribute(new Float32Array(4 * strikes), 4);
	landing.setAttribute("lands", lands);
	landing.setAttribute("kind", kinds);
	landing.instanceCount = 0;
	const hits = (vertexShader: string, fragmentShader: string) => {
		const mesh = new T.Mesh(
			landing,
			new T.ShaderMaterial({
				transparent: true,
				depthWrite: false,
				side: T.DoubleSide,
				uniforms,
				vertexShader: `attribute vec4 lands,kind;uniform float pixels;uniform vec2 lean;${vertexShader}`,
				fragmentShader,
			}),
		);
		mesh.frustumCulled = false;
		mesh.renderOrder = 5;
		return mesh;
	};
	const strike = [
		hits(
			`varying float fade,across_,along_,odd;
void main(){
gl_Position=vec4(2.);
// A drip speeds up from rest and falls straight.
bool drips=kind.w>0.;float left=max(lands.w,0.),high=lands.w*kind.y-.5*kind.w*left*left,length_=max(kind.x*.001,(kind.y-kind.w*left)*${shutter.toFixed(5)});
if(high<-length_||(!drips&&high>${last}))return;
vec3 way=drips?vec3(0.,1.,0.):normalize(vec3(-lean.x,1.,-lean.y));
vec3 p=lands.xyz+way*max(0.,high+length_*(position.y+.5));float range=distance(p,cameraPosition);
vec3 wide=normalize(cross(way,p-cameraPosition));
float pixel=2.*range/(pixels*projectionMatrix[1][1]),width=kind.x*.001,broad=max(width,1.3*pixel);
p+=wide*position.x*broad;
across_=position.x*2.;along_=position.y+.5;odd=fract(dot(lands.xz,vec2(57.,31.)));
fade=width/length_*min(1.,width/broad)*(3.+9.*odd*odd)*smoothstep(.3,.9,range);
gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
			streakGlsl,
		),
		hits(
			`varying vec2 at;varying float age,seed,fade,grain;
void main(){
gl_Position=vec4(2.);age=-lands.w;if(age<0.||age>${life})return;
seed=fract(dot(lands.xz,vec2(57.,31.)))*91.;
vec3 p=lands.xyz;float range=distance(p,cameraPosition);
vec3 wide=normalize(cross(vec3(0.,1.,0.),cameraPosition-p));
at=vec2(position.x*2.,position.y+.5);
grain=2.*range/(pixels*projectionMatrix[1][1]);
fade=smoothstep(.3,.8,range)*smoothstep(.8,2.4,kind.x);
float big=${reach}*kind.z;
p+=wide*at.x*big+vec3(0.,at.y*big,0.);
gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
			crownGlsl,
		),
	];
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
vec4 size=sizes[int(own*16.)];
float tall=size.y*${shutter.toFixed(5)},gap=tall*3.,v=(y+size.y*time)/gap+hash(vec2(c,3.+float(k))) *91.;
float cell=floor(v),here=fract(v)*3.,chance=hash(vec2(c+17.*float(k),mod(cell,4096.)));
streaks+=step(chance,.8)*smoothstep(0.,.2,here)*smoothstep(1.,.8,here)*(.3+1.4*pow(fract(chance*91.),2.))*(1.-pow(abs(fract(u/wide)*2.-1.),2.));}
vec2 place=cameraPosition.xz+at.xz;
float dense=texture2D(sheets,place/acres).r*texture2D(cover,place/acres).g;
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
	const group = new T.Group().add(...curtains, crowns, streaks, ...strike);
	group.visible = false;
	const aim = new T.Vector2();
	const size = new T.Vector2();
	return {
		group,
		/** Show the drops on leaves: place, seconds until each lands, width, speed, splash,
		 * and how fast it still speeds up. */
		strike(rows: number[][]) {
			const count = Math.min(strikes, rows.length);
			for (let i = 0; i < count; i++) {
				lands.array.set(rows[i]!.slice(0, 4), 4 * i);
				kinds.array.set(rows[i]!.slice(4), 4 * i);
			}
			lands.needsUpdate = kinds.needsUpdate = true;
			landing.instanceCount = count;
			for (const mesh of strike) mesh.visible = count > 0;
		},
		take(forest: Forest) {
			const drops = forest.field("drops")!;
			group.visible = drops[0]! > 0 || drops[2]! > 0;
			if (!group.visible) return;
			[uniforms.many.value, uniforms.takes.value] = [drops[0]!, drops[1]!];
			uniforms.drip.value = drops[2]!;
			// Both rows begin with the drip. Here it is last.
			const slants = forest.field("slants")!;
			for (const [i, to] of uniforms.sizes.value.entries()) {
				const k = 2 * ((i + 1) % 17);
				to.set(drops[3 + k]!, drops[4 + k]!, slants[2 + k]!, slants[3 + k]!);
			}
			const caught = forest.field("cover")!,
				through = forest.field("through")!,
				crowds = forest.field("sheets")!;
			const [a, b] = [cover.image.data!, sheets.image.data!];
			for (let i = 0; i < caught.length; i++) {
				a[2 * i] = 255 * caught[i]!;
				a[2 * i + 1] = 255 * through[i]!;
			}
			for (let i = 0; i < crowds.length; i++)
				b[i] = T.DataUtils.toHalfFloat(crowds[i]!);
			aim.fromArray(slants);
			if (!lean.value.x) lean.value.copy(aim);
			cover.needsUpdate = sheets.needsUpdate = true;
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
			lean.value.lerp(aim, 0.02);
			uniforms.base.value = camera.position.y;
			uniforms.pixels.value = renderer.getDrawingBufferSize(size).height;
			uniforms.lens.value = camera.projectionMatrix.elements[5];
			roofs.look(renderer, scene, camera);
		},
	};
}
