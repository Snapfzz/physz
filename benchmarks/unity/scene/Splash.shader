// What a drop throws up where it lands. On land a ring with a thin wall and a few
// beads, in the pond the swell, the jet and the spray. All sizes come from PhysZ.
Shader "Yard/Splash" {
	SubShader {
		Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+20" }
		Pass {
			Tags { "LightMode" = "UniversalForward" }
			Cull Off
			ZWrite Off
			Blend SrcAlpha OneMinusSrcAlpha
			HLSLPROGRAM
			#pragma target 4.5
			#pragma vertex stand
			#pragma fragment draw
			#include "Rain.hlsl"
			// Ring radius, bead distance and bead height by time: on a film, then in deep water.
			TEXTURE2D(_Path);
			float2 _Lasts;
			static const float REACH = .05;
			struct Pixel {
				float4 clip : SV_POSITION;
				float2 at : TEXCOORD0;
				// Age, seed, opacity and whether it fell in the pond.
				nointerpolation float4 drop : TEXCOORD1;
			};
			float3 solved(float t, float deep) {
				return SAMPLE_TEXTURE2D_LOD(_Path, sampler_linear_clamp, float2((saturate(t / lerp(_Lasts.x, _Lasts.y, deep)) * 63. + .5) / 64., .25 + .5 * deep), 0.).rgb;
			}
			Pixel stand(uint corner : SV_VertexID, uint id : SV_InstanceID) {
				static const float2 quad[6] = {{-1., 0.}, {1., 0.}, {1., 1.}, {-1., 0.}, {1., 1.}, {-1., 1.}};
				float4 seed = dice(id + 40000);
				float2 foot;
				float y, ground, near;
				follow(seed, y, ground, foot, near);
				Pixel o;
				float age = (ground - y) / _Speed, deep = 1. - step(_Level + .002, ground);
				float3 p = along(foot, ground);
				float range = distance(p, eye()), pixel = 2. * range / (_ScaledScreenParams.y * abs(UNITY_MATRIX_P[1][1]));
				float fade = near * step(0., age) * step(age, lerp(.17, LASTS, deep)) * smoothstep(.3, .8, range) * min(1., .004 / pixel + .25);
				o.at = quad[corner];
				o.drop = float4(age, seed.w * 91. + seed.x * 37., fade, deep);
				p += normalize(cross(float3(0., 1., 0.), eye() - p)) * o.at.x * REACH + float3(0., o.at.y * REACH, 0.);
				o.clip = fade > 0. ? TransformWorldToHClip(flip(p)) : float4(0., 0., -1., 1.);
				return o;
			}
			float odd(float n) { return frac(sin(n) * 43758.5453); }
			float4 draw(Pixel o) : SV_Target {
				float2 p = o.at * REACH;
				float age = o.drop.x, deep = o.drop.w, shine;
				if (deep > .5) {
					float top = raised(abs(p.x), age);
					shine = .5 * smoothstep(.0002, .0012, top) * smoothstep(top + .0004, top - .0004, p.y);
				} else {
					// The wall over the ring is drawn as tall as the beads, up to a centimetre.
					float3 ring = solved(age, deep);
					float wall = abs(abs(p.x) - ring.x * (1. + 18. * p.y));
					shine = .3 * smoothstep(.0016, .0004, wall) * step(p.y, min(ring.z, .01)) * (1. - smoothstep(.3, .8, age / .07));
				}
				for (int i = 0; i < 7; i++) {
					float k = o.drop.y + i * 7.31, size = .0003 + .0006 * odd(k + 1.);
					// Beads leave at less than full speed. The same arc then runs smaller and sooner.
					float part = .3 + .5 * odd(k + 2.);
					float3 fly = solved(age / part, deep) * part * part;
					if (fly.z < 0.) continue;
					shine += smoothstep(size * 1.6, size * .5, length((p - float2((odd(k) * 2. - 1.) * fly.y, fly.z)) * float2(1., .55)));
				}
				clip(shine - .02);
				return float4(.48, .53, .58, min(1., shine) * .4 * o.drop.z);
			}
			ENDHLSL
		}
	}
}
