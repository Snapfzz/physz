// Charred bark, an ash bed (1) or the charcoal on it (2).
render_mode diffuse_burley;
#include "noise.gdshaderinc"
uniform sampler2D colour : source_color, repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D detail : repeat_enable, filter_linear_mipmap_anisotropic;
uniform vec3 bed;
// Share of the embers that still glow after the last committed step.
uniform float heat = 1.;
uniform float wet = 0.;
uniform float time = 0.;
uniform int kind = 0;
varying vec3 at;
varying vec3 local;
varying float cut;
void vertex() {
	at = (MODEL_MATRIX * vec4(VERTEX, 1.)).xyz - bed;
	local = VERTEX;
	cut = abs(NORMAL.y);
}
void fragment() {
	vec3 up = (INV_VIEW_MATRIX * vec4(NORMAL, 0.)).xyz, c;
	float near = length(at.xz), beat = .8 + .2 * sin(time * 4. + at.x * 40. + at.z * 60.), coal = 0.;
	if (kind == 2) {
		float grain = mottles(at.xz * 90. + at.y * 70.);
		c = mix(vec3(.01), vec3(.07, .066, .062), smoothstep(.55, .95, up.y * .6 + grain * .5));
		// Neighbours keep the heat in at the sides and below.
		coal = 2.2 * (1. - smoothstep(.03, .3, near)) * smoothstep(.55, -.35, up.y) * smoothstep(.35, .7, grain);
	} else if (kind == 1) {
		c = mix(vec3(.012), vec3(.07, .066, .062), pow(mottles(at.xz * 31.), 2.2));
#ifdef ASH
		ALPHA = smoothstep(.52, .3, near + .12 * (mottles(at.xz * 9.) - .5));
#endif
	} else {
		bool end = cut > .9;
		vec2 skin = end ? local.xz : vec2(atan(local.x, local.z) * .035, local.y);
		vec2 uv = end ? local.xz * 1.8 : vec2(UV.x, local.y) * vec2(.5, 1.8);
		// The faces turned to the other logs and to the bed keep their heat.
		float kept = smoothstep(-.05, .85, dot(up, normalize(vec3(0., .02, 0.) - at)));
		float seam = 1. - abs(2. * mottles(skin * vec2(52., 34.)) - 1.);
		coal = (1. - smoothstep(.04, .26, near)) * (smoothstep(.9, .995, seam) * (.03 + kept) * mottles(skin * 24. + 5.) + kept * kept * smoothstep(.3, .75, mottles(skin * 18. + 3.)));
		c = vec3(.013, .012, .012) * (.6 + .8 * mottles(skin * vec2(40., 16.))) + .08 * smoothstep(.62, .85, mottles(skin * 60. + 7.)) * smoothstep(.3, .7, mottles(skin * 13.));
		c = mix(texture(colour, uv).rgb * vec3(.79, .72, .64), c, smoothstep(.5, .3, near + .12 * (mottles(at.xz * 14.) - .5)));
		NORMAL_MAP = vec3(texture(detail, uv).xy, 1.);
	}
	ALBEDO = c * mix(1., .5, wet);
	ROUGHNESS = mix(.95, .45, wet);
	EMISSION = vec3(1., .13, .012) * coal * heat * 4. * beat;
}
