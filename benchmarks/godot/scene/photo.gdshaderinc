// Radiance of the backdrop photograph along a world direction.
uniform sampler2D photo : filter_linear, repeat_enable;
uniform float turn = 0.52;
uniform float bottom = 0.546875;
// Share of the far view that rain hides. Rain falls from a closed cloud deck.
uniform float veil = 0.;
vec3 cloud_deck(float up) {
	return mix(vec3(.3, .34, .38), vec3(.52, .56, .6), smoothstep(-.02, .5, up));
}
vec3 backdrop(vec3 d) {
	vec2 uv = vec2(atan(d.z, d.x) / TAU + turn + .25, .5 - asin(d.y) / PI);
	vec3 c = pow(textureLod(photo, vec2(uv.x, clamp(uv.y / bottom, .001, .999)), 0.).rgb, vec3(2.2));
	c /= max(vec3(.004), 1. - c);
	return mix(c, cloud_deck(d.y), veil * mix(.86, .98, smoothstep(.22, .4, d.y)));
}
