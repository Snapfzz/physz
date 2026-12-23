// Draws the mean gas Rust computes over the fire, as in the browser playground.
// Height, speed, heat, width and drift come from `_Column`. The noise that tears
// it into tongues is drawn, not simulated. Rain that boils off the fire rises as a
// second column.
Shader "Yard/Fire" {
	SubShader {
		Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Transparent+10" }
		Pass {
			Tags { "LightMode" = "UniversalForward" }
			Cull Front
			ZWrite Off
			ZTest Always
			Blend One OneMinusSrcAlpha
			HLSLPROGRAM
			#pragma target 4.5
			#pragma vertex stand
			#pragma fragment draw
			#include "Yard.hlsl"
			TEXTURE3D(_Cloud);
			TEXTURE2D(_Column);
			float3 _Bed, _Low, _High, _Sun, _SunColour;
			float2 _Wind;
			float _Now, _Air, _Tip, _Puffs, _Reach, _Steaming;
			// Glow of soot from its coolest to its hottest sheet.
			float4 _Soots[8];
			static const float GAIN = 22.;
			// Radius of the bed that steams.
			static const float WIDE = .17;
			struct Pixel {
				float4 clip : SV_POSITION;
				float3 at : TEXCOORD0;
			};
			Pixel stand(float3 place : POSITION) {
				Pixel o;
				float3 world = TransformObjectToWorld(place);
				o.at = flip(world);
				o.clip = TransformWorldToHClip(world);
				return o;
			}
			float puff(float3 p) { return SAMPLE_TEXTURE3D_LOD(_Cloud, sampler_linear_repeat, p, 0.).r; }
			float4 gas(float h, float row) {
				return SAMPLE_TEXTURE2D_LOD(_Column, sampler_linear_clamp, float2((saturate(h / _Reach) * 63. + .5) / 64., (row + .5) / 4.), 0.);
			}
			float3 glow(float hot) {
				int i = (int)min(hot * 7., 6.);
				return lerp(_Soots[i].rgb, _Soots[i + 1].rgb, hot * 7. - i);
			}
			// Offset from the axis, measured across a column that the wind has laid over. It
			// starts level.
			float2 aside(float3 p, float4 a, float4 b) {
				float2 c = p.xz - a.xy;
				float u = length(_Wind);
				if (u > .01) c += _Wind / u * dot(c, _Wind / u) * (b.z / length(float2(b.z, u)) - 1.) * saturate(p.y / (2. * a.w));
				return c;
			}
			float mist(float3 p) {
				float4 a = gas(p.y, 2.), b = gas(p.y, 3.);
				float age = _Now - a.z;
				float2 c = aside(p, a, b);
				// The solved plume starts at a point. It is drawn as wide as the bed with the
				// same amount of mist spread over that width.
				float wide = length(float2(a.w, WIDE));
				c += (float2(puff(float3(.9, -age * .8, .3)), puff(float3(.1, -age * .8, .5))) - .5) * wide * 3. * smoothstep(0., .3, p.y);
				float r = length(c) / wide;
				return b.y * a.w * a.w / (wide * wide) * exp(-r * r) * max(0., 1. + (puff(float3(c.x * 2.6, -age * 1.7, c.y * 2.6)) - .5) * 4.5) * smoothstep(_Reach, .6 * _Reach, p.y);
			}
			float4 draw(Pixel i) : SV_Target {
				float3 o = eye(), d = normalize(i.at - o);
				float3 a0 = (_Low - o) / d, b0 = (_High - o) / d, lo = min(a0, b0), hi = max(a0, b0);
				float2 uv = GetNormalizedScreenSpaceUV(i.clip);
				float solid = distance(ComputeWorldSpacePosition(uv, SampleSceneDepth(uv), UNITY_MATRIX_I_VP), _WorldSpaceCameraPos);
				float t0 = max(0., max(lo.x, max(lo.y, lo.z))), t1 = min(min(hi.x, min(hi.y, hi.z)), solid);
				clip(t1 - t0);
				float dt = (t1 - t0) / 128., t = t0 + dt * frac(sin(dot(i.clip.xy, float2(12.9898, 78.233))) * 43758.5453), left = 1.;
				float3 light = 0.;
				for (int j = 0; j < 128; j++, t += dt) {
					float3 p = o + d * t - _Bed;
					if (p.y < -.16) continue;
					float smoke = _Steaming > .5 && p.y > 0. ? mist(p) : 0.;
					if (_Tip > 0.) {
						float4 a = gas(p.y, 0.), b = gas(p.y, 1.);
						// Eddies ride with the gas: they keep their place in time since release.
						float y = p.y / _Tip, age = _Now - a.z, beat = sin(TWO_PI * _Puffs * age);
						float2 c = aside(p, a, b);
						c += (float2(puff(float3(.2 + c.x * .6, -age * .9, .7)), puff(float3(.6, -age * .9, .1 + c.y * .6))) - .5) * a.w * 3.2 * clamp(y, 0., 1.4);
						float r = length(c) / (a.w * (1. + .2 * beat * smoothstep(.1, .7, y)));
						if (r < 2.6) {
							float body = exp(-r * r);
							float eddy = puff(float3(c.x * 3.6, -age * 2.3, c.y * 3.6)) * .5 + puff(float3(c.x * 8.3 + .3, -age * 4.4, c.y * 8.3)) * .33 + puff(float3(c.x * 19., -age * 8., c.y * 19. + .6)) * .17;
							// Wood feeds the fire where its surface burns, so it starts as separate tongues.
							float tongue = puff(float3(c.x * 4.3 + .1, -age * .55, c.y * 4.3 + .8)) - .5;
							// Always lit in McCaffrey's continuous flame, gone past its visible tip.
							float share = body * (b.x - _Air) / 1000.;
							float lit = 1.9 * (share - .6) - 2.2 * max(0., y - .75) + (eddy - .5) * 3.6 + tongue * (4.2 + 2. * min(y, 1.)) + .16 * beat * min(y, 1.) - 2. * smoothstep(.25, .05, share);
							float soot = smoothstep(-.02, .09, lit) * lerp(1., .45, smoothstep(.1, .6, lit)) * smoothstep(-.17, -.05, p.y);
							light += left * glow(smoothstep(0., .85, lit) * .95 + .05) * (.3 + 2.4 * smoothstep(.05, .8, lit)) * soot * dt * GAIN;
							left *= exp(-soot * dt * 4.);
							smoke += b.y * body * max(0., 1. + (eddy - .5) * 4.) * (1. - soot) * smoothstep(.5, 1.1, y);
						}
					}
					light += left * (1. - exp(-smoke * dt)) * (_SunColour / 15. * (1. - _Veil) * (.0336 / pow(1.5776 - 1.52 * dot(d, _Sun), 1.5) + .03) + float3(.34, .42, .52));
					left *= exp(-smoke * dt);
					if (left < .02) break;
				}
				return float4(light, 1. - left);
			}
			ENDHLSL
		}
	}
}
