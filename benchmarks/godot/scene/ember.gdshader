// Charred bark, or an ash bed when flat, with small coals near the fire.
shader_type spatial;
render_mode diffuse_burley;
#include "noise.gdshaderinc"
uniform sampler2D colour : source_color, repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D detail : repeat_enable, filter_linear_mipmap_anisotropic;
uniform vec3 bed;
// Share of the embers that still glow after the last committed step.
uniform float heat = 1.;
uniform float wet = 0.;
uniform float time = 0.;
uniform bool flat_bed = false;
varying vec3 at;
varying vec3 local;
varying float cut;
void vertex() {
	at = (MODEL_MATRIX * vec4(VERTEX, 1.)).xyz - bed;
	local = VERTEX;
	cut = abs(NORMAL.y);
}
void fragment() {
	bool end = cut > .9;
	vec2 skin = flat_bed ? at.xz : end ? local.xz : vec2(atan(local.x, local.z) * .035, local.y);
	float r = length(at.xz) + .12 * (mottles(at.xz * (flat_bed ? 9. : 14.)) - .5);
	float coal = heat * smoothstep(.5, .78, .6 * mottles(skin * 45.) + .4 * mottles(skin * 110.) - .16 * (1. - heat));
	vec3 c = vec3(.012, .011, .01) + .05 * smoothstep(.55, .8, mottles(skin * 60. + 7.));
	if (flat_bed) {
		ALPHA = smoothstep(.52, .3, r);
	} else {
		vec2 uv = end ? local.xz * 1.8 : vec2(UV.x, local.y) * vec2(.5, 1.8);
		vec3 d = texture(detail, uv).rgb;
		c = mix(texture(colour, uv).rgb * vec3(.79, .72, .64), c, smoothstep(.46, .2, r));
		NORMAL_MAP = vec3(d.xy, 1.);
	}
	ALBEDO = c * mix(1., .5, wet);
	ROUGHNESS = mix(.95, .45, wet);
	EMISSION = vec3(1., .17, .02) * (1. - smoothstep(.02, .32, length(at.xz))) * coal * 7. * (.8 + .2 * sin(time * 5. + at.x * 30.));
}
