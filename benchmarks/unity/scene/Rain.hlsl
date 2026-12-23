// Where a drawn drop is, and the rings that drops leave in standing water. PhysZ
// gives fall speed, slant and the ring heights. Places and numbers are drawn.
#ifndef RAIN
#define RAIN
#include "Yard.hlsl"
float2 _Slant, _Middle;
float _Now, _Speed, _Shown, _Level;
TEXTURE2D(_Roofs);
TEXTURE2D(_Swell);
static const float SIDE = 14., HIGH = 7., LOW = -2.;
// The solved table covers this radius and time.
static const float EXTENT = .08, LASTS = .4;

float4 dice(uint i) {
	return frac((i + 1.) * float4(.8566749, .7338919, .6287067, .5385973) + .13);
}
// `foot` is where the drop would cross height zero.
void follow(float4 seed, out float y, out float ground, out float2 foot, out float near) {
	float way = seed.z * (HIGH - LOW) + _Speed * _Now, lap = floor(way / (HIGH - LOW));
	y = HIGH - (way - lap * (HIGH - LOW));
	// Each round falls somewhere else.
	float2 spot = frac(seed.xy + lap * float2(.754877, .56984));
	foot = _Middle + (frac(spot - _Middle / SIDE) - .5) * SIDE;
	float2 uv = (foot - _Middle) / SIDE + .5, rim = min(uv, 1. - uv);
	ground = max(SAMPLE_TEXTURE2D_LOD(_Roofs, sampler_point_clamp, uv, 0.).r, _Level);
	near = step(seed.w, _Shown) * smoothstep(0., .08, min(rim.x, rim.y));
}
float3 along(float2 foot, float y) {
	return float3(foot.x - _Slant.x * y, y, foot.y - _Slant.y * y);
}
float raised(float r, float age) {
	return SAMPLE_TEXTURE2D_LOD(_Swell, sampler_linear_clamp, float2((r / EXTENT * 127. + .5) / 128., (age / LASTS * 63. + .5) / 64.), 0.).r;
}
// Slope of eight turned layers of cells. A cell holds one drop at a time.
float2 rings(float2 p, float foot) {
	float2 sum = 0.;
	float seen = _Shown * smoothstep(.014, .003, foot);
	if (seen <= 0.) return sum;
	for (int i = 0; i < 8; i++) {
		float k = i, c = cos(k * .9), s = sin(k * .9);
		float2x2 spin = {c, -s, s, c};
		float2 q = mul(spin, p) / .24 + k * float2(.37, .61), cell = floor(q);
		float t = _Now / LASTS + hash(cell + k * 17.), age = frac(t) * LASTS, turn = floor(t);
		float2 odd = float2(hash(cell + turn * 7.3 + k), hash(cell.yx + turn * 3.7 + k + 9.));
		if (hash(cell + turn * 5.1 + k * 3.) > _Shown) continue;
		float2 d = (q - cell - .5) * .24 - (odd - .5) * .08;
		float r = length(d);
		if (r >= EXTENT) continue;
		float near = max(r - .0006, 0.);
		float steep = clamp((raised(r + .0006, age) - raised(near, age)) / (r + .0006 - near), -1.5, 1.5);
		sum += mul(d, spin) / max(r, 1e-4) * steep * smoothstep(1., .8, r / EXTENT) * smoothstep(1., .75, age / LASTS);
	}
	return sum * seen / max(_Shown, 1e-4);
}
#endif
