// What a drop throws up where it lands. On land a ring with a thin wall and a few
// beads, in the pond the swell, the jet and the spray. All sizes come from PhysZ.
shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, skip_vertex_transform, shadows_disabled, fog_disabled;
#include "rain.gdshaderinc"
// Ring radius, bead distance and bead height by time: on a film, then in deep water.
uniform sampler2D path : repeat_disable, filter_linear;
uniform vec2 lasts = vec2(1.);
const float REACH = .05;
varying vec2 at;
varying float age;
varying float seed;
varying float fade;
varying float deep;
vec3 solved(float t) {
	return textureLod(path, vec2((clamp(t / mix(lasts.x, lasts.y, deep), 0., 1.) * 63. + .5) / 64., .25 + .5 * deep), 0.).rgb;
}
void vertex() {
	float y, ground, near;
	vec2 foot;
	follow(INSTANCE_CUSTOM, y, ground, foot, near);
	age = (ground - y) / speed;
	seed = INSTANCE_CUSTOM.w * 91. + INSTANCE_CUSTOM.x * 37.;
	deep = 1. - step(level + .002, ground);
	vec3 p = along(foot, ground);
	float range = distance(p, CAMERA_POSITION_WORLD);
	vec3 wide = normalize(cross(vec3(0., 1., 0.), CAMERA_POSITION_WORLD - p));
	at = vec2(VERTEX.x * 2., VERTEX.y + .5);
	float pixel = 2. * range / (VIEWPORT_SIZE.y * abs(PROJECTION_MATRIX[1][1]));
	fade = near * step(0., age) * step(age, mix(.17, LASTS, deep)) * smoothstep(.3, .8, range) * min(1., .004 / pixel + .25);
	p += wide * at.x * REACH + vec3(0., at.y * REACH, 0.);
	VERTEX = fade > 0. ? (VIEW_MATRIX * vec4(p, 1.)).xyz : vec3(0., 0., 1000.);
}
float odd(float n) {
	return fract(sin(n) * 43758.5453);
}
void fragment() {
	vec2 p = at * REACH;
	float shine = 0.;
	if (deep > .5) {
		float top = raised(abs(p.x), age);
		shine = .5 * smoothstep(.0002, .0012, top) * smoothstep(top + .0004, top - .0004, p.y);
	} else {
		// The wall over the ring is drawn as tall as the beads, up to a centimetre.
		vec3 ring = solved(age);
		float old = age / .07;
		float wall = abs(abs(p.x) - ring.x * (1. + 18. * p.y));
		shine = .3 * smoothstep(.0016, .0004, wall) * step(p.y, min(ring.z, .01)) * (1. - smoothstep(.3, .8, old));
	}
	for (int i = 0; i < 7; i++) {
		float k = seed + float(i) * 7.31, size = .0003 + .0006 * odd(k + 1.);
		// Beads leave at less than full speed. The same arc then runs smaller and sooner.
		float part = .3 + .5 * odd(k + 2.);
		vec3 fly = solved(age / part) * part * part;
		if (fly.z < 0.) continue;
		vec2 c = vec2((odd(k) * 2. - 1.) * fly.y, fly.z);
		shine += smoothstep(size * 1.6, size * .5, length((p - c) * vec2(1., .55)));
	}
	if (shine < .02) discard;
	ALBEDO = vec3(.48, .53, .58);
	ALPHA = min(1., shine) * .6 * fade;
}
