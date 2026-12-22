// Radiance of the backdrop photograph along a world direction.
uniform sampler2D photo : filter_linear, repeat_enable;
uniform float turn = 0.52;
uniform float bottom = 0.546875;
vec3 backdrop(vec3 d) {
	vec2 uv = vec2(atan(d.z, d.x) / TAU + turn + .25, .5 - asin(d.y) / PI);
	vec3 c = pow(textureLod(photo, vec2(uv.x, clamp(uv.y / bottom, .001, .999)), 0.).rgb, vec3(2.2));
	return c / max(vec3(.004), 1. - c);
}
