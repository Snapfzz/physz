// Scans blended by the vertex colour: grass, dirt, pebbles, sand. The plot
// texture holds how wet each solved cell looks and its share of standing water.
shader_type spatial;
render_mode diffuse_lambert;
#include "noise.gdshaderinc"
#include "rain.gdshaderinc"
uniform sampler2D grass_c : source_color, repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D grass_d : repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D dirt_c : source_color, repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D dirt_d : repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D pebbles_c : source_color, repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D pebbles_d : repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D sand_c : source_color, repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D sand_d : repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D plot : filter_linear, repeat_disable;
uniform vec4 plot_rect;
// The same two values for the ground around the plot.
uniform vec2 soak = vec2(0.);
varying vec3 at;
varying vec4 blend;

void vertex() {
	blend = COLOR;
	at = (MODEL_MATRIX * vec4(VERTEX, 1.)).xyz;
}
void scan(sampler2D colour, sampler2D detail, vec2 p, out vec3 c, out vec3 d) {
	mat2 r = mat2(vec2(.8, .6), vec2(-.6, .8));
	vec2 q = r * p * .83 + .37;
	float k = smoothstep(.42, .58, mottles(p * 1.3));
	c = mix(texture(colour, p).rgb, texture(colour, q).rgb, k);
	vec3 a = texture(detail, p).rgb, b = texture(detail, q).rgb;
	d = vec3(mix(a.xy * 2. - 1., (b.xy * 2. - 1.) * r, k), mix(a.b, b.b, k));
}
void pile(float weight, vec3 c, vec3 d, inout vec4 colour, inout vec3 detail) {
	float k = pow(weight * (.35 + min(1., 2.2 * dot(c, vec3(.33)))), 3.);
	colour += vec4(c, 1.) * k;
	detail += d * k;
}
void fragment() {
	vec3 eye = CAMERA_POSITION_WORLD - at;
	float foot = .001 * dot(eye, eye) / max(.3, abs(eye.y));
	vec4 sum = vec4(0.);
	vec3 land = vec3(0.), c, d;
	// Turf ends in ragged tufts, not in a soft gradient.
	float ragged = mottles(at.xz * 7. + 2.), turf = smoothstep(.15 + .6 * ragged, .35 + .6 * ragged, blend.r * 1.05);
	vec4 edge = vec4(turf, blend.gba * (1. - turf) / max(1. - blend.r, 1e-4));
	if (edge.r > .01) {
		scan(grass_c, grass_d, at.xz / 2.2, c, d);
		c = mix(vec3(dot(c, vec3(.3, .6, .1))), c, .8) * vec3(.4, .52, .24);
		float dry = mottles(at.xz * .23 + 4.);
		float bush = mix(mottles(at.xz * 1.1 + 2.), .5, smoothstep(.08, .45, foot));
		vec3 tuft = mix(vec3(.6, .66, .56), mix(vec3(1.), vec3(1.24, 1.04, .95), smoothstep(.45, .7, dry)), smoothstep(.3, .62, bush));
		c *= mix(vec3(1.), tuft, smoothstep(9., 30., length(at.xz)));
		pile(edge.r, c, d, sum, land);
	}
	if (edge.g > .01) {
		scan(dirt_c, dirt_d, at.xz / 2.3, c, d);
		pile(edge.g, c, d, sum, land);
	}
	if (edge.b > .01) {
		scan(pebbles_c, pebbles_d, at.xz / 1.5, c, d);
		pile(edge.b, c * .78, d, sum, land);
	}
	if (edge.a > .01) {
		scan(sand_c, sand_d, at.xz / 1.3, c, d);
		c = mix(vec3(dot(c, vec3(.3, .6, .1))), c, .62) * vec3(1.12, 1.2, .98);
		pile(edge.a, c, d, sum, land);
	}
	c = sum.rgb / max(sum.a, 1e-5);
	land /= max(sum.a, 1e-5);
	c *= mix(.6, .98, mix(mottles(at.xz * .31), .5, smoothstep(.3, 1.6, foot)));
	c *= mix(.8, 1.1, mottles(at.xz * .043 + 9.));
	vec2 cell = (at.xz - plot_rect.xy) / plot_rect.zw;
	vec2 inner = min(cell, 1. - cell) * plot_rect.zw;
	float inside = smoothstep(0., .12, min(inner.x, inner.y));
	vec2 wet = mix(soak, texture(plot, cell).rg, inside);
	// Standing water fills the lowest ground first, up to the share PhysZ gives.
	float low = clamp(.65 * mottles(at.xz * 1.1 + 3.) + .35 * mottles(at.xz * 4.3) - .25 * smoothstep(.1, .5, dot(c, vec3(.33))) - .12, 0., .5) * 2.;
	float shore = smoothstep(.09, .0, at.y - level - .03 * mottle(at.xz * 3.));
	float damp = max(wet.x, shore);
	// Turf, sand and the pebble slope let the water through.
	float film = smoothstep(1.02 - wet.y, 1.3 - wet.y, low + .02) * (1. - .9 * max(blend.r, max(blend.a, blend.b)));
	c *= mix(1., .4, damp) * mix(1., .6, film);
	ALBEDO = c;
	ROUGHNESS = at.y < level ? 1. : mix(mix(.88 + .12 * land.b, .42, .7 * damp), .03, film);
	SPECULAR = .5;
	vec3 up = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.)).xyz);
	up = normalize(up + vec3(land.x, 0., -land.y) * 1.15 * (1. - film));
	vec2 pelt = rings(at.xz, foot) * film;
	up = normalize(up - vec3(pelt.x, 0., pelt.y));
	NORMAL = normalize((VIEW_MATRIX * vec4(up, 0.)).xyz);
}
