import type { Forest } from "@snapfzz/physz/forest.js";
import * as T from "three";

// What the wind of the forest does to stems, limbs and grass, for the shaders. Rust says
// how far each one leans, and how strong and fast it flutters around that.
const WIDE = 64;

export const swayGlsl = /* glsl */ `
uniform highp sampler2D bends;uniform sampler2D meadow;uniform vec2 acres;uniform float time;uniform vec4 grassy,limby,crowny,twiggy,tugged;uniform vec4 pressed[4];
// Of a tree: how far its top is off, m, and its limbs, as a share of their length.
vec4 swayed(float who){int i=int(who+.5);return texelFetch(bends,ivec2(i%${WIDE},i/${WIDE}),0);}
// Flutter: how strong and how fast two beats are that come and go.
float beats(vec4 of,float a,float b){return of.x*sin(time*of.y+a)+of.z*sin(time*of.w+b);}
// A way in the world as a way in the space of a copy.
vec3 inside(mat4 m,vec3 way){mat3 r=mat3(m);return way*r/vec3(dot(r[0],r[0]),dot(r[1],r[1]),dot(r[2],r[2]));}
// How far a blade that is this high leans, m.
vec3 leans(vec2 root,float high,float soft){
vec2 way=texture2D(meadow,root/acres).xy*soft;
way*=1.+beats(grassy,dot(root,vec2(2.1,1.3)),dot(root,vec2(-3.7,5.3)));
// A hand presses fronds and grass alike. Its reach is drawn.
for(int i=0;i<4;i++)way+=pressed[i].zw*smoothstep(1.1,.2,distance(root,pressed[i].xy));
float s=min(.95,length(way));way*=s/max(length(way),1e-6);
return vec3(way.x,sqrt(1.-s*s)-1.,way.y)*high;}
`;

/** Move a material with the wind, after what it already does to its vertices. */
export function blown<M extends T.Material>(
	material: M,
	uniforms: Record<string, T.IUniform>,
	code: string,
	attributes = "",
) {
	const { onBeforeCompile } = material;
	const key = material.customProgramCacheKey();
	material.customProgramCacheKey = () => key + "-blown";
	material.onBeforeCompile = (shader, renderer) => {
		onBeforeCompile.call(material, shader, renderer);
		Object.assign(shader.uniforms, uniforms);
		shader.vertexShader = shader.vertexShader
			.replace("void main() {", `${attributes}${swayGlsl}void main() {`)
			.replace("#include <begin_vertex>", `#include <begin_vertex>\n${code}`);
	};
	return material;
}

export function winds(forest: Forest, time: T.IUniform<number>) {
	const {
		space: { air, airCellM },
		sight: { flutter },
	} = JSON.parse(forest.about()) as {
		space: { air: [number, number, number]; airCellM: number };
		sight: { flutter: Record<string, number[]> };
	};
	let sways = [forest.field("sway")!, forest.field("sway")!],
		grass = [forest.field("grass")!, forest.field("grass")!],
		touches = [forest.field("pressed")!, forest.field("pressed")!];
	const pressed = Array.from({ length: 4 }, () => new T.Vector4());
	const bends = new T.DataTexture(
		new Float32Array(4 * WIDE * Math.ceil(sways[0].length / 4 / WIDE)),
		WIDE,
		Math.ceil(sways[0].length / 4 / WIDE),
		T.RGBAFormat,
		T.FloatType,
	);
	const meadow = new T.DataTexture(
		new Uint16Array(grass[0].length),
		air[0],
		air[2],
		T.RGFormat,
		T.HalfFloatType,
	);
	meadow.minFilter = meadow.magFilter = T.LinearFilter;
	return {
		uniforms: {
			bends: { value: bends },
			meadow: { value: meadow },
			acres: { value: new T.Vector2(air[0], air[2]).multiplyScalar(airCellM) },
			time,
			grassy: { value: flutter.grass! },
			limby: { value: flutter.limbs! },
			crowny: { value: flutter.crowns! },
			twiggy: { value: flutter.twigs! },
			tugged: { value: flutter.tugged! },
			pressed: { value: pressed },
		},
		take(forest: Forest) {
			sways = [sways[1], forest.field("sway")!];
			grass = [grass[1], forest.field("grass")!];
			touches = [touches[1], forest.field("pressed")!];
		},
		/** Show a moment at this part of the last tick. */
		look(part: number) {
			const [was, now] = sways,
				[sank, sinks] = grass;
			const to = bends.image.data as Float32Array,
				low = meadow.image.data as unknown as Uint16Array;
			for (let i = 0; i < now.length; i++)
				to[i] = was[i] + (now[i] - was[i]) * part;
			for (let i = 0; i < sinks.length; i++)
				low[i] = T.DataUtils.toHalfFloat(sank[i] + (sinks[i] - sank[i]) * part);
			const [before, after] = touches;
			for (const [i, to] of pressed.entries()) {
				if (4 * i >= after.length) {
					to.set(0, 0, 0, 0);
					continue;
				}
				to.fromArray(after, 4 * i);
				// The list moves up when one has settled.
				if (before[4 * i] !== to.x || before[4 * i + 1] !== to.y) continue;
				to.z += (before[4 * i + 2]! - to.z) * (1 - part);
				to.w += (before[4 * i + 3]! - to.w) * (1 - part);
			}
			bends.needsUpdate = meadow.needsUpdate = true;
		},
	};
}
