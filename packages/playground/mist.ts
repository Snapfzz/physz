import type { Forest } from "@snapfzz/physz/forest.js";
import * as T from "three";
import { random } from "./stream.ts";

/** Radius of a drop, m, and light that a kg of them takes out of a beam, m²/kg. */
const DROP_M = 8e-6;
export const DIMS = 1.5 / (1000 * DROP_M);

// Draws the mist that the forest publishes, one number per cell of air. The wisps
// inside a cell are drawn. They only move water around within it.
export function mists(
	forest: Forest,
	uniforms: Record<string, T.IUniform>,
	key: T.DirectionalLight,
	sun: T.Vector3,
	haze: T.Color,
) {
	const { space } = JSON.parse(forest.about());
	const [across, layers, along] = space.air as [number, number, number];
	const [columns, rows] = space.cells as [number, number];
	const side: number = space.airCellM;
	const n = across * along;
	const volume = <A extends T.TypedArray>(
		data: A,
		w: number,
		h: number,
		d: number,
	) => {
		const made = new T.Data3DTexture(data as never, w, h, d);
		made.minFilter = made.magFilter = T.LinearFilter;
		made.wrapS = made.wrapT = T.RepeatWrapping;
		made.unpackAlignment = 1;
		return made;
	};
	const values = new Uint16Array(4 * n * layers);
	const air = volume(values, across, along, layers);
	air.type = T.HalfFloatType;
	const rand = random(17);
	const wisps = volume(
		Uint8Array.from({ length: 32 ** 3 }, () => 256 * rand()),
		32,
		32,
		32,
	);
	wisps.wrapR = T.RepeatWrapping;
	wisps.format = T.RedFormat;
	wisps.needsUpdate = true;

	const own = {
		air: { value: air },
		wisps: { value: wisps },
		room: { value: new T.Vector3(across, along, layers).multiplyScalar(side) },
		slant: uniforms.slant!,
		time: uniforms.time!,
		drift: { value: new T.Vector3() },
		behind: { value: null },
		screen: { value: new T.Vector2(1, 1) },
		unproject: { value: new T.Matrix4() },
		sun: { value: sun },
		beam: { value: new T.Color() },
		haze: { value: haze },
		shades: { value: null as T.Texture | null },
		shading: { value: key.shadow.matrix },
	};
	const mesh = new T.Mesh(
		new T.PlaneGeometry(2, 2),
		new T.ShaderMaterial({
			uniforms: own,
			transparent: true,
			depthTest: false,
			depthWrite: false,
			glslVersion: T.GLSL3,
			vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
			fragmentShader: `precision highp sampler3D;
#include <packing>
out vec4 result;
uniform sampler3D air,wisps;uniform vec3 room,drift,sun,beam,haze;uniform vec2 slant,screen;uniform highp sampler2D behind;
uniform sampler2D shades;uniform mat4 unproject,shading;uniform float time;
float lit(vec3 p){vec3 q=(shading*vec4(p,1.)).xyz;
if(any(greaterThan(abs(q-.5),vec3(.5))))return 1.;
return step(q.z-.002,unpackRGBAToDepth(texture(shades,q.xy)));}
void main(){
vec2 at=gl_FragCoord.xy/screen;
vec4 solid=unproject*vec4(vec3(at,texture(behind,at).r)*2.-1.,1.);
vec3 way=solid.xyz/solid.w-cameraPosition;float far=min(length(way),700.);way=normalize(way);
const int N=32;float jitter=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
// Drops send most light on, close to its way.
float m=dot(way,sun),g=.78,phase=.0796*(.8*(1.-g*g)/pow(1.+g*g-2.*g*m,1.5)+.2);
vec3 light=vec3(0.);float left=1.,was=0.;
for(int i=0;i<N;i++){
float s=(float(i)+jitter)/float(N),t=far*s*s,next=far*pow((float(i)+1.)/float(N),2.);
float dt=next-was;was=next;
vec3 p=cameraPosition+way*t;
vec2 flat_=p.xz/room.xy;
float h=(p.y-slant.x-slant.y*p.z-texture(air,vec3(flat_,0.)).g)/room.z;
if(h>1.)continue;
vec4 here=texture(air,vec3(flat_,max(h,0.)));
if(here.r<1e-5)continue;
vec3 q=p*vec3(1.,2.,1.)-drift;
float w=.6*texture(wisps,q/430.).r+.4*texture(wisps,q/170.).r;
float k=1.-exp(-here.r*dt*clamp(1.+3.5*(w-.5),0.,3.));
vec3 seen=beam*phase*lit(p)*exp(-here.b)+haze;
light+=left*k*seen;left*=1.-k;if(left<.01)break;}
result=vec4(light,1.-left);}`,
		}),
	);
	mesh.frustumCulled = false;
	mesh.userData.scale = 0.5;
	mesh.visible = false;
	const shown = new Float32Array(n * layers);
	const land = new Float32Array(n);
	const warmth = [0, 0];
	/** Layers that stand for the air under the crowns and over them. */
	const levels = [0, Math.min(layers - 1, Math.round(48 / side))];
	return {
		warmth,
		mesh: mesh as typeof mesh & {
			material: { uniforms: Record<string, T.IUniform> };
		},
		/** Take the mist of this second. `soon` is how far the picture follows. */
		take(
			forest: Forest,
			bed: ArrayLike<number>,
			soon: number,
			wind: T.Vector2,
		) {
			const now = forest.field("air")!;
			const mean = (layer: number, part: number) => {
				let sum = 0;
				for (let i = layer * n; i < (layer + 1) * n; i++)
					sum += now[6 * i + part];
				return sum / n;
			};
			levels.forEach((k, i) => {
				warmth[i] = mean(k, 3);
			});
			wind.set(mean(0, 0), mean(0, 2));
			land.fill(0);
			const [u, v] = [across / columns, along / rows];
			for (let r = 0, i = 0; r < rows; r++) {
				const plane =
					own.slant.value.x +
					(own.slant.value.y * (r + 0.5) * along * side) / rows;
				for (let c = 0; c < columns; c++, i++)
					land[Math.floor(r * v) * across + Math.floor(c * u)] +=
						(bed[i] - plane) * u * v;
			}
			let most = 0;
			const half = T.DataUtils.toHalfFloat;
			const up = Math.max(0.1, own.sun.value.y);
			for (let c = 0; c < n; c++) {
				let over = 0;
				for (let k = layers - 1; k >= 0; k--) {
					const i = k * n + c;
					shown[i] += (now[6 * i + 5] - shown[i]) * soon;
					const dims = shown[i] < 1e-4 ? 0 : (shown[i] / 1000) * DIMS;
					most = Math.max(most, dims);
					values[4 * i] = half(dims);
					values[4 * i + 1] = half(land[c]);
					values[4 * i + 2] = half(
						Math.min(60, over + (0.5 * dims * side) / up),
					);
					over += (dims * side) / up;
				}
			}
			air.needsUpdate = true;
			mesh.visible = most > 0;
		},
		/** `power` is that of the beam above the mist. */
		look(
			camera: T.PerspectiveCamera,
			seconds: number,
			wind: T.Vector2,
			power: number,
		) {
			own.drift.value.x += wind.x * seconds;
			own.drift.value.z += wind.y * seconds;
			own.unproject.value
				.copy(camera.matrixWorld)
				.multiply(camera.projectionMatrixInverse);
			own.beam.value.copy(key.color).multiplyScalar(power);
			own.shades.value = key.shadow.map?.texture ?? null;
		},
	};
}
