// A falling drop over a shutter time of 1/60 s, cut by the first surface under it.
Shader "Yard/Streak" {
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
			struct Pixel {
				float4 clip : SV_POSITION;
				float3 look : TEXCOORD0;
			};
			Pixel stand(uint corner : SV_VertexID, uint id : SV_InstanceID) {
				static const float2 quad[6] = {{-.5, 0.}, {.5, 0.}, {.5, 1.}, {-.5, 0.}, {.5, 1.}, {-.5, 1.}};
				float2 v = quad[corner], foot;
				float y, ground, near;
				follow(dice(id), y, ground, foot, near);
				float3 p = along(foot, max(y + _Speed / 60. * v.y, ground));
				float range = distance(p, eye());
				// Under a pixel the streak dims instead of shrinking.
				float pixel = 2. * range / (_ScaledScreenParams.y * abs(UNITY_MATRIX_P[1][1]));
				p += normalize(cross(float3(-_Slant.x, 1., -_Slant.y), p - eye())) * v.x * max(.002, 1.6 * pixel);
				Pixel o;
				o.look = float3(v.x * 2., near * step(ground, y + _Speed / 60.) * smoothstep(.35, 1.1, range) * min(1., .002 / pixel + .12), v.y);
				o.clip = o.look.y > 0. ? TransformWorldToHClip(flip(p)) : float4(0., 0., -1., 1.);
				return o;
			}
			float4 draw(Pixel i) : SV_Target { return float4(.46, .5, .55, .8 * i.look.z * (1. - i.look.z) * i.look.y * (1. - i.look.x * i.look.x)); }
			ENDHLSL
		}
	}
}
