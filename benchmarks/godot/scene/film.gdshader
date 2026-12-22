// Film response after the engine's AgX curve, as in the browser playground.
shader_type canvas_item;
render_mode unshaded;
uniform sampler2D screen : hint_screen_texture, filter_linear;
uniform float grain = 0.;
void fragment() {
	vec3 g = texture(screen, SCREEN_UV).rgb;
	g = mix(g / 12.92, pow((g + .055) / 1.055, vec3(2.4)), step(.04045, g));
	vec2 c = SCREEN_UV - .5;
	g *= 1. - .55 * dot(c, c);
	g = max(vec3(0.), mix(vec3(dot(g, vec3(.2126, .7152, .0722))), g, 1.14));
	g = mix(g, g * g * (3. - 2. * g), .62);
	g = mix(g * 12.92, 1.055 * pow(g, vec3(1. / 2.4)) - .055, step(.0031308, g));
	float n = fract(sin(dot(FRAGCOORD.xy + grain, vec2(12.9898, 78.233))) * 43758.5453);
	COLOR = vec4(g + (n - .5) * .018, 1.);
}
