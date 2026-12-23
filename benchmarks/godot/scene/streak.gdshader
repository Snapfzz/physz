// A falling drop over a shutter time of 1/60 s, cut by the first surface under it.
shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, skip_vertex_transform, shadows_disabled, fog_disabled;
#include "rain.gdshaderinc"
varying float fade;
varying float across;
varying float run;
void vertex() {
	float y, ground, near;
	vec2 foot;
	follow(INSTANCE_CUSTOM, y, ground, foot, near);
	vec3 p = along(foot, max(mix(y, y + speed / 60., VERTEX.y + .5), ground));
	float range = distance(p, CAMERA_POSITION_WORLD);
	vec3 wide = normalize(cross(vec3(-slant.x, 1., -slant.y), p - CAMERA_POSITION_WORLD));
	// Under a pixel the streak dims instead of shrinking.
	float pixel = 2. * range / (VIEWPORT_SIZE.y * abs(PROJECTION_MATRIX[1][1]));
	across = VERTEX.x * 2.;
	run = VERTEX.y + .5;
	p += wide * VERTEX.x * max(.002, 1.6 * pixel);
	fade = near * step(ground, y + speed / 60.) * smoothstep(.35, 1.1, range) * min(1., .002 / pixel + .12);
	VERTEX = fade > 0. ? (VIEW_MATRIX * vec4(p, 1.)).xyz : vec3(0., 0., 1000.);
}
void fragment() {
	ALBEDO = vec3(.46, .5, .55);
	ALPHA = .8 * run * (1. - run) * fade * (1. - across * across);
}
