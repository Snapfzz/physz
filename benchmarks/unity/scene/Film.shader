// AgX and the film response of the browser playground.
Shader "Yard/Film" {
	SubShader {
		Tags { "RenderPipeline" = "UniversalPipeline" }
		ZTest Always
		ZWrite Off
		Cull Off
		Pass {
			HLSLPROGRAM
			#pragma vertex Vert
			#pragma fragment draw
			#include "Packages/com.unity.render-pipelines.core/ShaderLibrary/Common.hlsl"
			#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
			#include "Packages/com.unity.render-pipelines.core/Runtime/Utilities/Blit.hlsl"
			float _Grain, _Exposure;
			// Rows here are the columns of three.js 0.180.
			float3 agx(float3 c) {
				c = mul(c, float3x3(.6274, .0691, .0164, .3293, .9195, .088, .0433, .0113, .8956));
				c = mul(c, float3x3(.856627153315983, .137318972929847, .11189821299995, .0951212405381588, .761241990602591, .0767994186031903, .0482516061458583, .101439036467562, .811302368396859));
				c = saturate((log2(max(c, 1e-10)) + 12.47393) / (4.026069 + 12.47393));
				float3 x = c * c, y = x * x;
				c = 15.5 * y * x - 40.14 * y * c + 31.96 * y - 6.868 * x * c + .4298 * x + .1191 * c - .00232;
				c = mul(c, float3x3(1.1271005818144368, -.1413297634984383, -.14132976349843826, -.11060664309660323, 1.157823702216272, -.11060664309660294, -.016493938717834573, -.016493938717834257, 1.2519364065950405));
				c = pow(max(c, 0.), 2.2);
				return saturate(mul(c, float3x3(1.6605, -.1246, -.0182, -.5876, 1.1329, -.1006, -.0728, -.0083, 1.1187)));
			}
			float4 draw(Varyings i) : SV_Target {
				float2 uv = i.texcoord, c = uv - .5;
				float3 g = agx(_Exposure * SAMPLE_TEXTURE2D_X_LOD(_BlitTexture, sampler_LinearClamp, uv, 0.).rgb) * (1. - .55 * dot(c, c));
				g = max(0., lerp(dot(g, float3(.2126, .7152, .0722)), g, 1.14));
				g = lerp(g, g * g * (3. - 2. * g), .62);
				float n = frac(sin(dot(i.positionCS.xy + _Grain, float2(12.9898, 78.233))) * 43758.5453);
				return float4(SRGBToLinear(saturate(LinearToSRGB(g) + (n - .5) * .018)), 1.);
			}
			ENDHLSL
		}
	}
}
