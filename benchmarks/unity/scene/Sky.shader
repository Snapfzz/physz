Shader "Yard/Sky" {
	SubShader {
		Tags { "Queue" = "Background" "PreviewType" = "Skybox" }
		Cull Off
		ZWrite Off
		Pass {
			HLSLPROGRAM
			#pragma vertex stand
			#pragma fragment draw
			#include "Yard.hlsl"
			struct Pixel {
				float4 clip : SV_POSITION;
				float3 way : TEXCOORD0;
			};
			Pixel stand(float3 place : POSITION) {
				Pixel o;
				o.clip = TransformObjectToHClip(place);
				o.way = flip(place);
				return o;
			}
			float4 draw(Pixel i) : SV_Target { return float4(backdrop(normalize(i.way)), 1.); }
			ENDHLSL
		}
	}
}
