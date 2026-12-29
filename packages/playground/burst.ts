import * as T from "three";

// Water that the forest says breaks. Rust gives the height of the fastest drops, their
// time in the air, how the others fly against them and how wide they are. How many
// leave a cell and which way they go is drawn.
const MOST = 32000;

// Seeded sequences of the page repeat along lines, which shows in thousands of drops.
const rand = Math.random;

/** Height of a flight at a share of its time, from the row that Rust gives. */
export const arcGlsl = (count: number) =>
	`uniform float arc[${count}];float rises(float t){float k=clamp(t,0.,1.)*${count - 1}.;int i=int(min(k,${count - 2}.));return mix(arc[i],arc[i+1],k-float(i));}`;

export function bursts(shared: {
	sunColor: T.IUniform<T.Color>;
	sunlit: T.IUniform<number>;
	/** Height of a flight against its highest, at even times. */
	arc: T.IUniform<number[]>;
	/** Height, reach and time of drops against the fastest one, and how coarse. */
	throws: T.IUniform<T.Vector4[]>;
	/** Width of a fine drop. Of a coarse one and of a puff, at least and more, m. */
	fine: T.IUniform<number>;
	coarse: T.IUniform<number[]>;
	puffs: T.IUniform<number[]>;
}) {
	const quad = new T.InstancedBufferGeometry();
	const plane = new T.PlaneGeometry(2, 2);
	quad.index = plane.index;
	quad.setAttribute("position", plane.attributes.position!);
	quad.instanceCount = MOST;
	const row = (name: string) => {
		const list = new T.InstancedBufferAttribute(new Float32Array(4 * MOST), 4);
		quad.setAttribute(name, list);
		return list;
	};
	/** Place and time of the start. Then height, seconds in the air, and two numbers
	 * from 0 to 1. */
	const [home, leap] = [row("home"), row("leap")];
	const start = home.array as Float32Array,
		flight = leap.array as Float32Array;
	const moment = { value: 0 },
		screen = { value: new T.Vector2() };
	const mesh = new T.Mesh(
		quad,
		new T.ShaderMaterial({
			transparent: true,
			depthWrite: false,
			uniforms: { ...shared, moment, screen },
			vertexShader: /* glsl */ `
attribute vec4 home,leap;uniform float moment,fine;uniform vec2 screen,coarse,puffs;uniform vec4 throws[${shared.throws.value.length}];${arcGlsl(shared.arc.value.length)}varying vec2 across;varying float cover,stretch,puff;
void main(){
float turn=6.2832*leap.z;vec4 own=throws[int(leap.w*${(shared.throws.value.length - 0.01).toFixed(2)})];
// A puff is water too fine to see drop by drop. It stays low.
puff=step(own.w,-.5);
float high=leap.x*own.x,far=leap.x*own.y,air=leap.y*own.z,age=moment-home.w;
vec4 at[2];
for(int k=0;k<2;k++){
float t=clamp((age-.016*float(k))/max(air,1e-3),0.,1.);
vec2 way=vec2(far*t,high*rises(t));
at[k]=projectionMatrix*viewMatrix*vec4(home.xyz+vec3(cos(turn)*way.x,way.y,sin(turn)*way.x),1.);}
vec4 c=at[0];
vec2 run=(c.xy/c.w-at[1].xy/at[1].w)*screen*.5;float trail=length(run);
run=trail>.01?run/trail:vec2(0.,1.);
// Many fine drops, some lumps. Large bursts throw larger ones.
float size=mix(fine,coarse.x+coarse.y*min(1.,leap.x),max(own.w,0.));
float grown=clamp(age/max(air,1e-3),0.,1.);
if(puff>.5)size=(puffs.x+puffs.y*min(1.,leap.x))*(.4+grown);
float wide=size*projectionMatrix[1][1]*screen.y*.5/max(c.w,.1),drawn=max(wide,.75);
stretch=1.+.5*trail/drawn;if(puff>.5)stretch=min(stretch,1.4);across=position.xy*vec2(1.,stretch);
gl_Position=c;gl_Position.xy+=(position.x*vec2(run.y,-run.x)+position.y*run*stretch)*drawn/screen*2.*c.w;
cover=step(0.,age)*step(age,air)*(puff>.5?.2*(1.-grown)*smoothstep(0.,.15,grown):min(1.,wide/.75)/(.5+.5*stretch)*.6);
if(cover<=0.||c.w<.1)gl_Position=vec4(2.,2.,2.,1.);}`,
			fragmentShader:
				"uniform vec3 sunColor;uniform float sunlit;varying vec2 across;varying float cover,stretch,puff;void main(){vec2 q=vec2(across.x,max(abs(across.y)-stretch+1.,0.));float d=1.-dot(q,q);if(d<=0.)discard;gl_FragColor=vec4(vec3(.34,.38,.4)*(.6+.4*sunlit)+sunColor*sunlit*.09,cover*(puff>.5?d*d:sqrt(d)));}",
		}),
	);
	mesh.frustumCulled = false;
	mesh.renderOrder = 4;
	mesh.visible = false;
	let next = 0,
		until = 0;
	return {
		mesh,
		/** Throw drops from a square cell around a place at a time of the forest. */
		add(
			[x, y, z]: [number, number, number],
			cellM: number,
			high: number,
			air: number,
			when: number,
		) {
			for (
				let left = Math.min(1100, Math.ceil(1300 * high));
				left > 0;
				left--
			) {
				start[4 * next] = x + cellM * (rand() - 0.5);
				start[4 * next + 1] = y;
				start[4 * next + 2] = z + cellM * (rand() - 0.5);
				// Water does not break all at once.
				start[4 * next + 3] = when + 0.25 * air * rand();
				flight[4 * next] = high;
				flight[4 * next + 1] = air;
				flight[4 * next + 2] = rand();
				flight[4 * next + 3] = rand();
				next = (next + 1) % MOST;
			}
			until = Math.max(until, when + 1.25 * air);
			home.needsUpdate = leap.needsUpdate = true;
		},
		clear() {
			flight.fill(0);
			leap.needsUpdate = true;
			until = 0;
		},
		look(renderer: T.WebGLRenderer, time: number) {
			moment.value = time;
			mesh.visible = time < until;
			renderer.getDrawingBufferSize(screen.value);
		},
	};
}
