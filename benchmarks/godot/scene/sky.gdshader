// The photograph is the backdrop. The clamped probe lights the scene, so the
// sun disc counts once, in the directional light.
shader_type sky;
#include "photo.gdshaderinc"
uniform sampler2D probe : filter_linear, repeat_enable;
uniform float limit = 12.;
void sky() {
	vec3 d = normalize(EYEDIR);
	COLOR = AT_CUBEMAP_PASS
		? mix(min(textureLod(probe, vec2(atan(d.z, d.x) / TAU + turn + .25, .5 - asin(d.y) / PI), 0.).rgb, vec3(limit)), cloud_deck(d.y), veil)
		: backdrop(d);
}
