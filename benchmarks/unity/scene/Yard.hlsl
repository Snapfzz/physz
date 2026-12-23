// Shared by every shader of the yard. Positions and directions here are in PhysZ
// axes, so a grid along +z reads the way the kernels wrote it.
#ifndef YARD
#define YARD
#define _MAIN_LIGHT_SHADOWS_CASCADE
#define _ADDITIONAL_LIGHTS
#define _ADDITIONAL_LIGHT_SHADOWS
#define _SHADOWS_SOFT
#define _SHADOWS_SOFT_HIGH
#define _SCREEN_SPACE_OCCLUSION
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Lighting.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareDepthTexture.hlsl"
#include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/DeclareOpaqueTexture.hlsl"

TEXTURE2D(_Photo);
TEXTURE2D(_Probe);
SAMPLER(sampler_linear_repeat);
SAMPLER(sampler_linear_clamp);
SAMPLER(sampler_point_clamp);
SAMPLER(sampler_trilinear_repeat);
float4 _Sh[9];
float _Turn;
// Share of the far view that rain hides. Rain falls from a closed cloud deck.
float _Veil;
float4 _Haze;
float _Wet;
static const float BOTTOM = .546875;

// PhysZ and Unity differ in the sign of z. The same step goes both ways.
float3 flip(float3 v) { return float3(v.x, v.y, -v.z); }
float3 eye() { return flip(_WorldSpaceCameraPos); }
// Pictures are stored bottom up. Tables from the kernels are not.
#define PICTURE(map, state, uv) SAMPLE_TEXTURE2D(map, state, float2((uv).x, 1. - (uv).y))

float hash(float2 p) {
	float3 q = frac(p.xyx * .1031);
	q += dot(q, q.yzx + 33.33);
	return frac((q.x + q.y) * q.z);
}
float mottle(float2 p) {
	float2 i = floor(p), f = frac(p);
	f *= f * (3. - 2. * f);
	return lerp(lerp(hash(i), hash(i + float2(1, 0)), f.x), lerp(hash(i + float2(0, 1)), hash(i + 1.), f.x), f.y);
}
float mottles(float2 p) {
	return .55 * mottle(p) + .3 * mottle(p * 2.13 + 7.) + .15 * mottle(p * 4.31 + 3.);
}
float3 cloud_deck(float up) {
	return lerp(float3(.3, .34, .38), float3(.52, .56, .6), smoothstep(-.02, .5, up));
}
float2 around(float3 d) {
	return float2(atan2(d.z, d.x) / TWO_PI + _Turn + .25, .5 - asin(clamp(d.y, -1., 1.)) / PI);
}
// Radiance of the backdrop photograph along a direction.
float3 backdrop(float3 d) {
	float2 uv = around(d);
	float3 c = pow(SAMPLE_TEXTURE2D_LOD(_Photo, sampler_linear_repeat, float2(uv.x, 1. - clamp(uv.y / BOTTOM, .001, .999)), 0.).rgb, 2.2);
	c /= max(.004, 1. - c);
	return lerp(c, cloud_deck(d.y), _Veil * lerp(.86, .98, smoothstep(.22, .4, d.y)));
}
float3 hazed(float3 c, float3 at) {
	return lerp(_Haze.rgb, c, exp(-_Haze.a * distance(at, eye())));
}

struct Look {
	float3 albedo, normal, glow, back;
	// `open` is the share of corner darkening that a surface escapes.
	float rough, metal, spec, open;
};
float3 direct(Look s, float3 v, float3 l, float3 f0, float3 colour) {
	float3 h = normalize(v + l);
	float nl = dot(s.normal, l), nv = max(abs(dot(s.normal, v)), 1e-3), nh = saturate(dot(s.normal, h));
	float a = max(s.rough * s.rough, .002), d = nh * nh * (a * a - 1.) + 1., lit = max(nl, 0.);
	float mask = .5 / max(lerp(2. * lit * nv, lit + nv, a), 1e-4);
	float3 f = f0 + (1. - f0) * pow(1. - saturate(dot(l, h)), 5.);
	return colour * (lit * (s.albedo * (1. - s.metal) + a * a / (d * d) * mask * f) + s.back * max(-nl, 0.));
}
float3 lit(Look s, float3 at, float4 pixel) {
	float3 v = normalize(eye() - at), world = flip(at), f0 = lerp(.16 * s.spec * s.spec, s.albedo, s.metal);
	AmbientOcclusionFactor shade = GetScreenSpaceAmbientOcclusion(GetNormalizedScreenSpaceUV(pixel));
	Light sun = GetMainLight(TransformWorldToShadowCoord(world), world, 1.);
	float3 sum = direct(s, v, flip(sun.direction), f0, sun.color * sun.shadowAttenuation);
	for (uint i = 0; i < (uint)GetAdditionalLightsCount(); i++) {
		Light fire = GetAdditionalLight(i, world, 1.);
		// A flame is a body of light some 0.3 m wide, not a point.
		sum += direct(s, v, flip(fire.direction), f0, fire.color * fire.shadowAttenuation / (1. / max(fire.distanceAttenuation, 1e-6) + .09));
	}
	float3 n = s.normal, r = reflect(-v, n);
	float3 round_ = _Sh[0].rgb + _Sh[1].rgb * n.y + _Sh[2].rgb * n.z + _Sh[3].rgb * n.x + _Sh[4].rgb * n.x * n.y + _Sh[5].rgb * n.y * n.z
		+ _Sh[6].rgb * (3. * n.z * n.z - 1.) + _Sh[7].rgb * n.x * n.z + _Sh[8].rgb * (n.x * n.x - n.y * n.y);
	round_ = lerp(max(round_, 0.), cloud_deck(n.y), _Veil);
	float3 seen = SAMPLE_TEXTURE2D_LOD(_Probe, sampler_trilinear_repeat, around(r), s.rough * 5.).rgb;
	seen = lerp(seen, cloud_deck(r.y), _Veil);
	// Below the horizon a surface mirrors the lit ground around it.
	float3 land = float3(.1, .09, .06) * (lerp(_Sh[0].rgb + _Sh[1].rgb - _Sh[6].rgb - _Sh[8].rgb, cloud_deck(1.), _Veil) + sun.color * sun.direction.y);
	seen = lerp(seen, land, smoothstep(.1 * s.rough, -.1 - .3 * s.rough, r.y));
	// Karis' fit of the split-sum environment term.
	float4 k = s.rough * float4(-1., -.0275, -.572, .022) + float4(1., .0425, 1.04, -.04);
	float nv = max(dot(n, v), 0.), m = min(k.x * k.x, exp2(-9.28 * nv)) * k.x + k.y;
	sum += (s.albedo * (1. - s.metal) * round_ + seen * (f0 * (-1.04 * m + k.z) + 1.04 * m + k.w)) * lerp(shade.indirectAmbientOcclusion, 1., s.open);
	return hazed(sum + s.glow, at);
}
#endif
