import { patter, physicalLaw } from "@snapfzz/physz/environment.js";
import * as T from "three";
import { pattern } from "./world.ts";

// PhysZ gives the speed and slant of the drops, the ring each one leaves in a thin
// film and the path of its beads. A drop ends on the first surface under it. Their number and places are drawn: about
// one in twenty-five of the real drops, and three times as many splashes. Nothing here
// feeds back into the simulation.
const drops = 30000,
	/** Rain that uses every drop, mm/h, and sizes that they come in. */
	full = 45,
	sizes = 5,
	splashes = 3 * drops;
/** Side of the square of rain around the camera, m. */
const side = 14;
/** Drops start and vanish at these heights, m. */
const high = 7,
	low = -2;
/** Objects on this layer stop the rain. */
export const roof = 2;
/** Objects on this one do too, and their own drops land on them, as those of leaves.ts. */
export const leafy = 3;
/** The drops that PhysZ solves, falling on a film of half a millimetre. */
export const drop = {
	diameterMm: 2,
	filmM: 5e-4,
	gravityMps2: pattern.gravityMps2,
	seconds: 0.18,
	times: 24,
};

// A point and the place where a drop through it crosses height zero.
const slanted = "uniform vec2 slant,middle;";
/** Heights of all on the layer `roof` that rain can hit, seen along the falling drops in
 * a square of `side` metres ahead of the camera. Where nothing is, a is 0. */
export function survey(
	side: number,
	slant: T.IUniform<T.Vector2>,
	middle: T.IUniform<T.Vector2>,
) {
	const target = new T.WebGLRenderTarget(1024, 1024, {
		type: T.HalfFloatType,
		minFilter: T.NearestFilter,
		magFilter: T.NearestFilter,
	});
	/** `mark` tells what stops the rain: 1 for a roof, -1 for leaves. */
	const seen = (mark: string) =>
		new T.ShaderMaterial({
			side: T.DoubleSide,
			uniforms: { slant, middle },
			vertexShader: `${slanted}varying float y;void main(){vec4 p=vec4(position,1.);
#ifdef USE_INSTANCING
p=instanceMatrix*p;
#endif
p=modelMatrix*p;y=p.y;
gl_Position=vec4((p.xz+slant*p.y-middle)/${(side / 2).toFixed(1)},-p.y/60.,1.);}`,
			fragmentShader: `varying float y;void main(){gl_FragColor=vec4(y,y,y,${mark});}`,
		});
	const [roofs, leaves] = [seen("1."), seen("-1.")];
	const above = new T.OrthographicCamera(-side, side, side, -side, 1, 90);
	above.up.set(0, 0, -1);
	const ahead = new T.Vector3();
	return {
		texture: target.texture,
		look(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
			camera.getWorldDirection(ahead).setY(0).normalize();
			// Whole steps keep every surface on the same texel as the camera turns.
			const texel = side / target.width;
			const snap = (v: number) => Math.round(v / texel) * texel;
			const { x, y, z } = camera.position;
			middle.value.set(
				snap(x + ahead.x * 5 + slant.value.x * y),
				snap(z + ahead.z * 5 + slant.value.y * y),
			);
			above.position.set(middle.value.x, 40, middle.value.y);
			above.lookAt(middle.value.x, 0, middle.value.y);
			const { autoUpdate } = renderer.shadowMap,
				{ autoClear } = renderer;
			renderer.shadowMap.autoUpdate = false;
			scene.overrideMaterial = roofs;
			above.layers.set(roof);
			renderer.setRenderTarget(target);
			renderer.setClearColor(0x000000, 0);
			renderer.clear();
			renderer.render(scene, above);
			renderer.autoClear = false;
			scene.overrideMaterial = leaves;
			above.layers.set(leafy);
			renderer.render(scene, above);
			renderer.autoClear = autoClear;
			renderer.setRenderTarget(null);
			scene.overrideMaterial = null;
			renderer.shadowMap.autoUpdate = autoUpdate;
		},
	};
}
/** Seconds that a splash lives, and half its width, m. */
export const life = 0.17,
	reach = 0.05;
/** Draws a splash: the ring with its thin wall, then a few beads. */
export const crownGlsl = `uniform vec3 path[${drop.times}];varying vec2 at;varying float age,seed,fade,grain;
float hash(float n){return fract(sin(n)*43758.5453);}
// Ring radius, bead distance and bead height at an age.
vec3 solved(float t){
float k=clamp(t/${drop.seconds},0.,1.)*${drop.times - 1}.;int i=int(min(k,${drop.times - 2}.));
return mix(path[i],path[i+1],k-float(i));}
void main(){
vec2 p=vec2(at.x,at.y)*${reach};float shine=0.;vec3 now=solved(age);
// The wall over the ring is drawn as tall as the beads, up to a centimetre.
float r=now.x,h=min(now.z,.01),old=age/.07;
float wall=abs(abs(p.x)-r*(1.+18.*p.y));
// Under a pixel a wall or a bead dims instead of growing.
float line=max(.0016,1.3*grain),thin=.0016/line;
shine+=.55*thin*smoothstep(line,.25*line,wall)*step(p.y,h)*(1.-smoothstep(.3,.8,old));
shine+=.5*thin*smoothstep(line,.25*line,abs(p.y))*step(abs(p.x),r)*max(0.,1.-old);
for(int i=0;i<7;i++){
float k=seed+float(i)*7.31,size=.0005+.0009*hash(k+1.);
// Beads leave at less than full speed. The same arc then runs smaller and sooner.
float part=.3+.5*hash(k+2.);vec3 fly=solved(age/part)*part*part;
if(fly.z<0.)continue;
vec2 c=vec2((hash(k)*2.-1.)*fly.y,fly.z);
float soft=max(size,.9*grain),part_=size/soft;
shine+=part_*part_*smoothstep(soft*1.6,soft*.5,length((p-c)*vec2(1.,.55)));}
if(shine<.01)discard;
gl_FragColor=vec4(vec3(.74,.8,.86),min(1.,shine)*.4*fade);}`;

export function rainfall(
	time: T.IUniform,
	level: T.IUniform,
	rand: () => number,
) {
	const slant = { value: new T.Vector2() },
		middle = { value: new T.Vector2() };
	const roofs = survey(side, slant, middle);
	const uniforms = {
		time,
		level,
		/** The heights above count from here, m. */
		base: { value: 0 },
		slant,
		middle,
		/** Speed, m/s, width, m, and way fallen so far, m. */
		sizes: { value: Array.from({ length: sizes }, () => new T.Vector3()) },
		rate: { value: 0 },
		roofs: { value: roofs.texture },
		path: {
			value: Array.from({ length: drop.times }, () => new T.Vector3()),
		},
		pixels: { value: 1 },
	};
	let now = 0;
	const quad = new T.PlaneGeometry(1, 1);
	const seeds = new T.InstancedBufferAttribute(
		Float32Array.from({ length: splashes * 4 }, rand),
		4,
	);
	const fall = /* glsl */ `attribute vec4 drop;${slanted}
uniform float level,base,rate,pixels;uniform vec3 sizes[${sizes}];uniform sampler2D roofs;
float speed;
// Height of this drop, its surface, and where it crosses height zero.
void follow(out float y,out float floor_,out vec2 foot,out float near){
vec3 size=sizes[int(fract(drop.w*97.)*${sizes}.)];speed=size.x;
float way=drop.z*${high - low}.+size.z,turn=floor(way/${high - low}.);
y=base+${high}.-(way-turn*${high - low}.);
// Each round falls somewhere else.
vec2 spot=fract(drop.xy+turn*vec2(.754877,.569840));
foot=middle+(fract(spot-middle/${side}.)-.5)*${side}.;
vec2 at=(foot-middle)/${side}.+.5;
floor_=max(texture2D(roofs,at).r,level);
vec2 rim=min(at,1.-at);near=step(drop.w,rate)*smoothstep(0.,.08,min(rim.x,rim.y));}
vec3 along(vec2 foot,float y){return vec3(foot.x-slant.x*y,y,foot.y-slant.y*y);}
`;
	const layer = (
		count: number,
		vertexShader: string,
		fragmentShader: string,
	) => {
		const geometry = new T.InstancedBufferGeometry();
		geometry.index = quad.index;
		geometry.setAttribute("position", quad.attributes.position);
		geometry.setAttribute("drop", seeds);
		geometry.instanceCount = count;
		const mesh = new T.Mesh(
			geometry,
			new T.ShaderMaterial({
				transparent: true,
				depthWrite: false,
				side: T.DoubleSide,
				uniforms,
				vertexShader: fall + vertexShader,
				fragmentShader,
			}),
		);
		mesh.frustumCulled = false;
		mesh.renderOrder = 4;
		return mesh;
	};
	const streaks = layer(
		drops,
		`varying float fade,across_,along_;
void main(){
float y,ground,near;vec2 foot;follow(y,ground,foot,near);
// The surface cuts the streak.
float width=sizes[int(fract(drop.w*97.)*${sizes}.)].y;
float a=max(mix(y,y+speed/60.,position.y+.5),ground);
vec3 p=along(foot,a);float range=distance(p,cameraPosition);
vec3 way=normalize(vec3(-slant.x,1.,-slant.y));
vec3 wide=normalize(cross(way,p-cameraPosition));
float pixel=2.*range/(pixels*projectionMatrix[1][1]);
// The lens of film.ts, set on the camp, blurs what is nearer or farther.
float broad=max(width+.018*abs(1.-range/6.),1.6*pixel);
p+=wide*position.x*broad;
across_=position.x*2.;along_=position.y+.5;
fade=near*step(ground,y+speed/60.)*smoothstep(.35,1.1,range)*min(1.,width/broad);
// A wide streak spreads the light of one drop. Some drops catch more sky.
fade*=.6+1.1*fract(drop.w*571.);
gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
if(fade<=0.)gl_Position=vec4(2.);}`,
		// host input: a streak is brightest at its middle, drawn.
		"varying float fade,across_,along_;void main(){gl_FragColor=vec4(vec3(.6,.64,.68),.34*fade*max(0.,1.-across_*across_)*max(0.,along_*(1.-along_))*4.);}",
	);
	// A splash: the ring with its thin wall, then a few beads.
	const crowns = layer(
		splashes,
		`varying vec2 at;varying float age,seed,fade,grain;
void main(){
float y,ground,near;vec2 foot;follow(y,ground,foot,near);
age=(ground-y)/speed;seed=drop.w*91.+drop.x*37.;
vec3 p=along(foot,ground);float range=distance(p,cameraPosition);
vec3 wide=normalize(cross(vec3(0.,1.,0.),cameraPosition-p));
at=vec2(position.x*2.,position.y+.5);
fade=near*step(0.,age)*step(age,${life})*step(level+.002,ground)*smoothstep(.3,.8,range);
// The solved ring needs a level film: hanging cloth and post sides take the drop in.
vec2 at_=(foot-middle)/${side}.+.5;float lean=0.;
for(int i=0;i<4;i++){float turn=float(i)*1.5708;
lean=max(lean,abs(texture2D(roofs,at_+vec2(cos(turn),sin(turn))*${(1 / 1024).toFixed(7)}).r-ground));}
fade*=step(lean,${((1.2 * side) / 1024).toFixed(4)});
float pixel=2.*range/(pixels*projectionMatrix[1][1]);
grain=pixel;
p+=wide*at.x*${reach}+vec3(0.,at.y*${reach},0.);
gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
if(fade<=0.)gl_Position=vec4(2.);}`,
		crownGlsl,
	);
	const group = new T.Group().add(streaks, crowns);
	group.visible = false;
	return {
		group,
		base: uniforms.base,
		/** One committed tick of rain. */
		set(mmPerHour: number, windMps: [number, number, number]) {
			group.visible = mmPerHour > 0;
			const [share, ...kinds] = physicalLaw("streaks", mmPerHour, full, sizes);
			uniforms.rate.value = share;
			const { drift, path } = patter({ ...drop, windMps });
			const seconds = uniforms.time.value - now;
			now = uniforms.time.value;
			for (const [i, size] of uniforms.sizes.value.entries()) {
				const [speed, wide] = kinds.slice(2 * i);
				size.set(speed, wide, size.z + speed * seconds);
			}
			slant.value.set(...drift);
			for (const [i, row] of path.entries()) uniforms.path.value[i].set(...row);
		},
		/** Find what the rain can hit near the camera. */
		look(renderer: T.WebGLRenderer, scene: T.Scene, camera: T.Camera) {
			if (!group.visible) return;
			uniforms.pixels.value = renderer.getDrawingBufferSize(
				new T.Vector2(),
			).height;
			roofs.look(renderer, scene, camera);
		},
	};
}
