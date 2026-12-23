// Every opaque surface of the yard. The keyword picks the surface.
Shader "Yard/Solid" {
	Properties {
		_Map("Colour", 2D) = "white" {}
		_Detail("Normal and roughness", 2D) = "gray" {}
		_DirtC("", 2D) = "white" {}
		_DirtD("", 2D) = "gray" {}
		_PebblesC("", 2D) = "white" {}
		_PebblesD("", 2D) = "gray" {}
		_SandC("", 2D) = "white" {}
		_SandD("", 2D) = "gray" {}
		_Tint("Colour", Color) = (1, 1, 1, 1)
		// Metres per picture for a projected scan, 0 for the mesh's own layout, -1 for none.
		_Tile("Tile", Float) = -1
		_Relief("Relief", Float) = 1
		_Rough("Roughness", Float) = 1
		_Metal("Metal", Float) = 0
		_Soaks("Soaks", Float) = 0
		_Flat("Ash bed", Float) = 0
		[Enum(UnityEngine.Rendering.CullMode)] _Cull("Cull", Float) = 2
	}
	SubShader {
		Tags { "RenderPipeline" = "UniversalPipeline" "Queue" = "Geometry" }
		Cull [_Cull]
		HLSLINCLUDE
		#pragma target 4.5
		#pragma multi_compile_local SOLID GROUND DENIM EMBER GRASS CONIFER
		#include "Rain.hlsl"
		TEXTURE2D(_Map);
		SAMPLER(sampler_Map);
		TEXTURE2D(_Detail);
		TEXTURE2D(_DirtC);
		TEXTURE2D(_DirtD);
		TEXTURE2D(_PebblesC);
		TEXTURE2D(_PebblesD);
		TEXTURE2D(_SandC);
		TEXTURE2D(_SandD);
		// How wet each solved soil cell looks and its share of standing water.
		TEXTURE2D(_Plot);
		float4 _Tint, _PlotRect;
		float _Tile, _Relief, _Rough, _Metal, _Soaks, _Flat, _Drenched, _Heat;
		float2 _Soak;
		float3 _Shift, _Bed;
		float3 _LightDirection, _LightPosition;
		// Four rows for a plant: place and turn, size, tint, atlas rectangle.
		StructuredBuffer<float4> _Spots;
		struct Input {
			float3 place : POSITION;
			float3 normal : NORMAL;
			float4 blend : COLOR;
			float2 uv : TEXCOORD0;
			float2 extent : TEXCOORD1;
			uint id : SV_InstanceID;
		};
		struct Pixel {
			float4 clip : SV_POSITION;
			float3 at : TEXCOORD0;
			float3 normal : TEXCOORD1;
			float4 blend : TEXCOORD2;
			float4 uv : TEXCOORD3;
			float3 local : TEXCOORD4;
			float3 upright : TEXCOORD5;
		};
		Pixel turned(Input i, float3 way, float open) {
			Pixel o;
			o.local = flip(i.place);
			o.upright = flip(i.normal);
			o.uv = float4(i.uv, i.extent);
			o.blend = i.blend;
		#if defined(GRASS) || defined(CONIFER)
			float4 spot = _Spots[i.id * 4], size = _Spots[i.id * 4 + 1];
			o.blend = _Spots[i.id * 4 + 2];
		#endif
		#ifdef GRASS
			float c = cos(spot.w), s = sin(spot.w);
			float3 p = o.local * size.xyx, n = o.upright;
			o.at = spot.xyz + float3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
			o.normal = float3(c * n.x + s * n.z, n.y, c * n.z - s * n.x);
		#elif defined(CONIFER)
			// A photographed tree turns to the camera, and its shadow card to the sun.
			float4 rect = _Spots[i.id * 4 + 3];
			float3 toward = normalize(float3(way.x, 0., way.z) - float3(spot.x, 0., spot.z) * open);
			o.at = spot.xyz + float3(toward.z, 0., -toward.x) * o.local.x * size.x + float3(0., o.local.y * size.y, 0.);
			o.uv.xy = lerp(rect.xy, rect.zw, float2(o.local.x + .5, 1. - o.local.y));
			o.blend.a = sign(rect.z - rect.x);
			o.normal = toward;
			o.upright = size.y;
		#else
			o.at = flip(TransformObjectToWorld(i.place));
			o.normal = flip(TransformObjectToWorldNormal(i.normal));
		#endif
			o.clip = TransformWorldToHClip(flip(o.at));
			return o;
		}
		Pixel stand(Input i) { return turned(i, eye(), 1.); }
		float cover(Pixel i) {
		#ifdef GRASS
			return PICTURE(_Detail, sampler_trilinear_repeat, i.uv.xy).g / .84;
		#elif defined(CONIFER)
			float2 px = i.uv.xy * float2(4096., 2432.);
			float mip = max(0., .5 * log2(max(dot(ddx(px), ddx(px)), dot(ddy(px), ddy(px)))));
			return PICTURE(_Detail, sampler_trilinear_repeat, i.uv.xy).b * (1. + .28 * mip);
		#elif defined(EMBER)
			// The bed fades into the turf before it ends.
			float2 p = i.at.xz - _Bed.xz;
			return _Flat > .5 && _Flat < 1.5 ? smoothstep(.52, .3, length(p) + .12 * (mottles(p * 9.) - .5)) : 1.;
		#else
			return 1.;
		#endif
		}
		ENDHLSL
		Pass {
			Tags { "LightMode" = "UniversalForward" }
			AlphaToMask On
			HLSLPROGRAM
			#pragma vertex stand
			#pragma fragment draw
			// A normal map over the picture layout, whose v runs down.
			float3 bend(float3 n, float3 at, float2 uv, float2 slope) {
				float3 a = ddx(at), b = ddy(at);
				float2 c = ddx(uv), d = ddy(uv);
				float way = c.x * d.y - d.x * c.y < 0. ? -1. : 1.;
				float3 right = (a * d.y - b * c.y) * way, down = (b * c.x - a * d.x) * way;
				right = normalize(right - n * dot(n, right) + 1e-12);
				down = normalize(down - n * dot(n, down) + 1e-12);
				return normalize(n * sqrt(max(.04, 1. - dot(slope, slope))) + right * slope.x - down * slope.y);
			}
			void scan(TEXTURE2D(colour), TEXTURE2D(detail), float2 p, out float3 c, out float3 d) {
				float2x2 r = {.8, -.6, .6, .8};
				float2 q = mul(r, p) * .83 + .37;
				float k = smoothstep(.42, .58, mottles(p * 1.3));
				c = lerp(PICTURE(colour, sampler_Map, p).rgb, PICTURE(colour, sampler_Map, q).rgb, k);
				float3 a = PICTURE(detail, sampler_Map, p).rgb, b = PICTURE(detail, sampler_Map, q).rgb;
				d = float3(lerp(a.xy * 2. - 1., mul(b.xy * 2. - 1., r), k), lerp(a.b, b.b, k));
			}
			void pile(float weight, float3 c, float3 d, inout float4 colour, inout float3 detail) {
				float k = pow(max(weight * (.35 + min(1., 2.2 * dot(c, .33))), 0.), 3.);
				colour += float4(c, 1.) * k;
				detail += d * k;
			}
			void solid(Pixel i, inout Look s) {
				float3 d = float3(.5, .5, 1.);
				if (_Tile > 0.) {
					float3 p = i.local / _Tile + _Shift, w = pow(abs(i.upright), 4.);
					w /= w.x + w.y + w.z;
					float2 x = float2(p.z, -p.y), y = p.xz, z = float2(p.x, -p.y);
					s.albedo = w.x * PICTURE(_Map, sampler_Map, x).rgb + w.y * PICTURE(_Map, sampler_Map, y).rgb + w.z * PICTURE(_Map, sampler_Map, z).rgb;
					float3 a = PICTURE(_Detail, sampler_Map, x).rgb, b = PICTURE(_Detail, sampler_Map, y).rgb, c = PICTURE(_Detail, sampler_Map, z).rgb;
					float3 n = i.upright + _Relief * (w.x * float3(0., a.y * 2. - 1., a.x * 2. - 1.) + w.y * float3(b.x * 2. - 1., 0., 1. - b.y * 2.) + w.z * float3(c.x * 2. - 1., c.y * 2. - 1., 0.));
					s.normal = normalize(flip(TransformObjectToWorldNormal(flip(n))));
					s.rough = w.x * a.b + w.y * b.b + w.z * c.b;
				} else if (_Tile == 0.) {
					s.albedo = PICTURE(_Map, sampler_Map, i.uv.xy).rgb;
					s.normal = bend(s.normal, i.at, i.uv.xy, PICTURE(_Detail, sampler_Map, i.uv.xy).xy * 2. - 1.);
				}
				s.albedo *= _Tint.rgb * lerp(1., .45, _Wet * _Soaks);
				s.rough *= _Rough * lerp(1., .6, _Wet * _Soaks);
				s.metal = _Metal;
				s.open = .6 * _Metal;
			}
			void denim(Pixel i, inout Look s) {
				float3 d = PICTURE(_Detail, sampler_Map, i.uv.xy).rgb;
				float2 inch = i.uv.xy * .5, rim = min(inch, i.uv.zw - inch);
				float e = min(rim.x, rim.y), run = rim.x < rim.y ? inch.y : inch.x;
				float stitch = max(smoothstep(.0011, .0006, abs(e - .012)), smoothstep(.0011, .0006, abs(e - .018)))
					* smoothstep(.25, .35, abs(frac(run / .0042) - .5) * 2.);
				float3 c = PICTURE(_Map, sampler_Map, i.uv.xy).rgb;
				c *= 1. - .28 * smoothstep(.0225, .0205, e) * smoothstep(0., .004, e);
				c = lerp(c, _Tint.rgb, stitch);
				s.albedo = c * lerp(1., .5, _Drenched);
				s.rough = lerp(d.b, .45, _Drenched * .6);
				s.spec = .3;
				s.normal = bend(s.normal, i.at, i.uv.xy, d.xy * 2. - 1.);
			}
			// Charred bark, an ash bed (1) or the charcoal on it (2).
			void ember(Pixel i, inout Look s) {
				float3 p = i.at - _Bed, c, up = s.normal;
				float near = length(p.xz), beat = .8 + .2 * sin(_Now * 4. + p.x * 40. + p.z * 60.), coal = 0.;
				if (_Flat > 1.5) {
					float grain = mottles(p.xz * 90. + p.y * 70.);
					c = lerp(.01, float3(.07, .066, .062), smoothstep(.55, .95, up.y * .6 + grain * .5));
					// Neighbours keep the heat in at the sides and below.
					coal = 2.2 * (1. - smoothstep(.03, .3, near)) * smoothstep(.55, -.35, up.y) * smoothstep(.35, .7, grain);
				} else if (_Flat > .5) {
					c = lerp(.012, float3(.07, .066, .062), pow(mottles(p.xz * 31.), 2.2));
				} else {
					bool end = abs(i.upright.y) > .9;
					float2 skin = end ? i.local.xz : float2(atan2(i.local.x, i.local.z) * .035, i.local.y);
					float2 uv = end ? i.local.xz * 1.8 : float2(i.uv.x, i.local.y) * float2(.5, 1.8);
					// The faces turned to the other logs and to the bed keep their heat.
					float kept = smoothstep(-.05, .85, dot(up, normalize(float3(0., .02, 0.) - p)));
					float seam = 1. - abs(2. * mottles(skin * float2(52., 34.)) - 1.);
					coal = (1. - smoothstep(.04, .26, near)) * (smoothstep(.9, .995, seam) * (.03 + kept) * mottles(skin * 24. + 5.) + kept * kept * smoothstep(.3, .75, mottles(skin * 18. + 3.)));
					c = float3(.013, .012, .012) * (.6 + .8 * mottles(skin * float2(40., 16.))) + .08 * smoothstep(.62, .85, mottles(skin * 60. + 7.)) * smoothstep(.3, .7, mottles(skin * 13.));
					c = lerp(PICTURE(_Map, sampler_Map, uv).rgb * float3(.79, .72, .64), c, smoothstep(.5, .3, near + .12 * (mottles(p.xz * 14.) - .5)));
					s.normal = bend(s.normal, i.at, uv, PICTURE(_Detail, sampler_Map, uv).xy * 2. - 1.);
				}
				s.albedo = c * lerp(1., .5, _Wet);
				s.rough = lerp(.95, .45, _Wet);
				s.glow = float3(1., .13, .012) * coal * _Heat * 4. * beat;
			}
			// Scans blended by the vertex colour: grass, dirt, pebbles, sand.
			void ground(Pixel i, inout Look s) {
				float3 at = i.at, view = eye() - at, land = 0., c, d;
				float foot = .001 * dot(view, view) / max(.3, abs(view.y));
				float4 sum = 0., blend = i.blend;
				// Turf ends in ragged tufts, not in a soft gradient.
				float ragged = mottles(at.xz * 7. + 2.), turf = smoothstep(.15 + .6 * ragged, .35 + .6 * ragged, blend.r * 1.05);
				float4 edge = float4(turf, blend.gba * (1. - turf) / max(1. - blend.r, 1e-4));
				if (edge.r > .01) {
					scan(_Map, _Detail, at.xz / 2.2, c, d);
					c = lerp(dot(c, float3(.3, .6, .1)), c, .8) * float3(.4, .52, .24);
					float dry = mottles(at.xz * .23 + 4.);
					float bush = lerp(mottles(at.xz * 1.1 + 2.), .5, smoothstep(.08, .45, foot));
					float3 tuft = lerp(float3(.6, .66, .56), lerp(1., float3(1.24, 1.04, .95), smoothstep(.45, .7, dry)), smoothstep(.3, .62, bush));
					c *= lerp(1., tuft, smoothstep(9., 30., length(at.xz)));
					pile(edge.r, c, d, sum, land);
				}
				if (edge.g > .01) {
					scan(_DirtC, _DirtD, at.xz / 2.3, c, d);
					pile(edge.g, c, d, sum, land);
				}
				if (edge.b > .01) {
					scan(_PebblesC, _PebblesD, at.xz / 1.5, c, d);
					pile(edge.b, c * .78, d, sum, land);
				}
				if (edge.a > .01) {
					scan(_SandC, _SandD, at.xz / 1.3, c, d);
					c = lerp(dot(c, float3(.3, .6, .1)), c, .62) * float3(1.12, 1.2, .98);
					pile(edge.a, c, d, sum, land);
				}
				c = sum.rgb / max(sum.a, 1e-5);
				land /= max(sum.a, 1e-5);
				c *= lerp(.6, .98, lerp(mottles(at.xz * .31), .5, smoothstep(.3, 1.6, foot)));
				c *= lerp(.8, 1.1, mottles(at.xz * .043 + 9.));
				float2 cell = (at.xz - _PlotRect.xy) / _PlotRect.zw, inner = min(cell, 1. - cell) * _PlotRect.zw;
				float2 wet = lerp(_Soak, SAMPLE_TEXTURE2D_LOD(_Plot, sampler_linear_clamp, cell, 0.).rg, smoothstep(0., .12, min(inner.x, inner.y)));
				// Standing water fills the lowest ground first, up to the share PhysZ gives.
				float low = clamp(.65 * mottles(at.xz * 1.1 + 3.) + .35 * mottles(at.xz * 4.3) - .25 * smoothstep(.1, .5, dot(c, .33)) - .12, 0., .5) * 2.;
				float shore = smoothstep(.09, .0, at.y - _Level - .03 * mottle(at.xz * 3.));
				float damp = max(wet.x, shore);
				// Turf, sand and the pebble slope let the water through.
				float film = smoothstep(1.02 - wet.y, 1.3 - wet.y, low + .02) * (1. - .9 * max(blend.r, max(blend.a, blend.b)));
				s.albedo = c * lerp(1., .4, damp) * lerp(1., .6, film);
				s.rough = at.y < _Level ? 1. : lerp(lerp(.88 + .12 * land.b, .42, .7 * damp), .03, film);
				float3 up = normalize(s.normal + float3(land.x, 0., -land.y) * 1.15 * (1. - film));
				float2 pelt = rings(at.xz, foot) * film;
				s.normal = normalize(up - float3(pelt.x, 0., pelt.y));
			}
			float4 draw(Pixel i, bool front : SV_IsFrontFace) : SV_Target {
				Look s;
				s.albedo = 1.;
				s.normal = normalize(i.normal) * (front ? 1. : -1.);
				s.glow = s.back = 0.;
				s.rough = 1.;
				s.metal = 0.;
				s.spec = .5;
				s.open = 0.;
				float alpha = cover(i);
			#ifdef SOLID
				solid(i, s);
			#elif defined(DENIM)
				denim(i, s);
			#elif defined(EMBER)
				ember(i, s);
				alpha += 1.6 * alpha * (1. - alpha) * (hash(i.clip.xy) - .5);
			#elif defined(GROUND)
				ground(i, s);
			#else
				alpha = saturate((alpha - .5) / max(fwidth(alpha), 1e-4) + .5);
				#ifdef GRASS
				s.albedo = PICTURE(_Map, sampler_Map, i.uv.xy).rgb * lerp(.55, 1.5, saturate(i.local.y * 4.)) * i.blend.r * lerp(1., .72, _Wet);
				s.rough = lerp(.75, .4, _Wet);
				s.spec = .3;
				s.normal = normalize(lerp(s.normal, float3(0., 1., 0.), .72));
				s.back = s.albedo * .35;
				s.open = .7;
				#else
				float2 m = PICTURE(_Detail, sampler_Map, i.uv.xy).xy * 2. - 1.;
				m.x *= i.blend.a;
				float3 face = normalize(i.normal);
				// A blurred outline tells how deep a needle lies in the crown and in the wood.
				float deep = smoothstep(.25, .95, SAMPLE_TEXTURE2D_LOD(_Detail, sampler_Map, i.uv.xy, 5.5).b), low = 1. - smoothstep(1., 9., i.local.y * i.upright.x);
				s.albedo = PICTURE(_Map, sampler_Map, i.uv.xy).rgb * .7 * i.blend.rgb * lerp(1.45, .42, max(deep, .75 * low));
				// Thin sprays at the rim let the low sun through.
				s.back = s.albedo * (1. - deep) * (1. - low);
				s.rough = .85;
				s.normal = normalize(float3(face.z, 0., -face.x) * m.x + float3(0., m.y, 0.) + face * sqrt(max(.04, 1. - dot(m, m))));
				#endif
			#endif
				clip(alpha - .02);
				return float4(lit(s, i.at, i.clip), alpha);
			}
			ENDHLSL
		}
		Pass {
			Tags { "LightMode" = "ShadowCaster" }
			ColorMask 0
			HLSLPROGRAM
			#pragma vertex cast_
			#pragma fragment draw
			#pragma multi_compile_vertex _ _CASTING_PUNCTUAL_LIGHT_SHADOW
			Pixel cast_(Input i) {
				Pixel o = turned(i, flip(_LightDirection), 0.);
				float3 world = flip(o.at), l = _LightDirection;
			#ifdef _CASTING_PUNCTUAL_LIGHT_SHADOW
				l = normalize(_LightPosition - world);
			#endif
				o.clip = ApplyShadowClamping(TransformWorldToHClip(ApplyShadowBias(world, flip(o.normal), l)));
				return o;
			}
			void draw(Pixel i) { clip(cover(i) - .5); }
			ENDHLSL
		}
		Pass {
			// The corner darkening reads these normals.
			Tags { "LightMode" = "DepthNormals" }
			HLSLPROGRAM
			#pragma vertex stand
			#pragma fragment draw
			float4 draw(Pixel i, bool front : SV_IsFrontFace) : SV_Target {
				clip(cover(i) - .5);
			#ifdef GRASS
				i.normal = float3(0., 1., 0.);
			#endif
				return float4(flip(normalize(i.normal)) * (front ? 1. : -1.), 0.);
			}
			ENDHLSL
		}
	}
}
