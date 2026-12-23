// Height and slope come from PhysZ: one 6 m periodic wave tile plus one drop
// ring by radius. Refraction, absorption and caustics are presentation.
Shader "Yard/Water" {
	SubShader {
		Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent" }
		Pass {
			Tags { "LightMode" = "UniversalForward" }
			Cull Off
			ZWrite On
			Blend SrcAlpha OneMinusSrcAlpha
			HLSLPROGRAM
			#pragma target 4.5
			#pragma vertex stand
			#pragma fragment draw
			#include "Rain.hlsl"
			TEXTURE2D(_Waves);
			TEXTURE2D(_Ring);
			float4 _Drop;
			float3 _Sun, _SunColour;
			struct Pixel {
				float4 clip : SV_POSITION;
				float3 at : TEXCOORD0;
			};
			float2 slopes(float2 p) {
				float2 s = SAMPLE_TEXTURE2D_LOD(_Waves, sampler_linear_repeat, p / 6., 0.).gb, away = p - _Drop.xy;
				float r = length(away);
				return s + (r < _Drop.z ? SAMPLE_TEXTURE2D_LOD(_Ring, sampler_linear_clamp, float2(r / _Drop.z, .5), 0.).g * away / max(r, 1e-4) : 0.);
			}
			Pixel stand(float3 place : POSITION) {
				Pixel o;
				o.at = flip(TransformObjectToWorld(place));
				float r = length(o.at.xz - _Drop.xy);
				o.at.y += SAMPLE_TEXTURE2D_LOD(_Waves, sampler_linear_repeat, o.at.xz / 6., 0.).r
					+ (r < _Drop.z ? SAMPLE_TEXTURE2D_LOD(_Ring, sampler_linear_clamp, float2(r / _Drop.z, .5), 0.).r : 0.);
				o.clip = TransformWorldToHClip(flip(o.at));
				return o;
			}
			float depth(float2 uv) { return SAMPLE_TEXTURE2D_X_LOD(_CameraDepthTexture, sampler_point_clamp, uv, 0.).r; }
			float3 behind(float2 uv) { return SAMPLE_TEXTURE2D_X_LOD(_CameraOpaqueTexture, sampler_linear_clamp, uv, 0.).rgb; }
			float3 bottom(float2 uv) { return flip(ComputeWorldSpacePosition(uv, depth(uv), UNITY_MATRIX_I_VP)); }
			// March the depth buffer along the reflected ray, then fall back to the photo.
			float3 mirrored(float3 from, float3 ray) {
				float3 far = 0.;
				for (int j = -2; j <= 2; j++) far += .2 * backdrop(normalize(ray + float3(0., (.05 + .1 * _Shown) * j, 0.)));
				float before = 0., t = .04;
				for (int i = 0; i < 56; i++) {
					float4 q = TransformWorldToHClip(flip(from + ray * t));
					float2 uv = ComputeNormalizedDeviceCoordinates(flip(from + ray * t), UNITY_MATRIX_VP);
					if (q.w < .04 || any(uv != saturate(uv))) return far;
					float gap = q.w - LinearEyeDepth(depth(uv), _ZBufferParams);
					if (gap > 0. && gap < .15 + .35 * (t - before) + .02 * t) {
						for (int k = 0; k < 6; k++) {
							float m = .5 * (before + t);
							float3 c = flip(from + ray * m);
							uv = ComputeNormalizedDeviceCoordinates(c, UNITY_MATRIX_VP);
							if (TransformWorldToHClip(c).w > LinearEyeDepth(depth(uv), _ZBufferParams)) t = m;
							else before = m;
						}
						float2 rim = smoothstep(0., .06, min(uv, 1. - uv));
						return lerp(far, behind(uv), rim.x * rim.y);
					}
					before = t;
					t *= 1.15;
				}
				return far;
			}
			float4 draw(Pixel i) : SV_Target {
				float3 at = i.at;
				float2 s = slopes(at.xz) + rings(at.xz, max(length(ddx(at.xz)), length(ddy(at.xz)))), here = GetNormalizedScreenSpaceUV(i.clip);
				float3 up = normalize(float3(-s.x, 1., -s.y)), straight = bottom(here);
				float2 uv = here + saturate((at.y - straight.y) * 6.) * float2(-s.x, s.y) * .22 / max(1., distance(eye(), at));
				float3 bed = bottom(uv);
				if (bed.y > at.y) {
					uv = here;
					bed = straight;
				}
				float d = max(0., at.y - bed.y);
				float2 e = float2(.07, 0.);
				float div = (slopes(bed.xz + e).x - slopes(bed.xz - e).x + slopes(bed.xz + e.yx).y - slopes(bed.xz - e.yx).y) / (2. * e.x);
				float caustic = lerp(1., clamp(1. / max(.3, 1. + .25 * min(d, .7) * div), .55, 2.4), exp(-d * .8));
				float3 view = normalize(eye() - at), left = exp(-d * (1.25 + 1. / max(.35, view.y)) * float3(.95, .34, .3));
				float fresnel = .02 + .98 * pow(1. - max(0., dot(view, up)), 5.);
				float3 ray = reflect(-view, up);
				ray = normalize(float3(ray.x, max(ray.y, .015), ray.z));
				float3 sky = mirrored(at, ray) + _SunColour * (1. - _Veil) * smoothstep(.9992, .99985, dot(ray, _Sun));
				float3 under = behind(uv) * caustic * left + float3(.012, .034, .03) * (1. - left);
				return float4(lerp(under, sky, fresnel), smoothstep(0., .012, d));
			}
			ENDHLSL
		}
	}
}
