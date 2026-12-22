shader_type spatial;
render_mode cull_disabled, alpha_to_coverage, depth_prepass_alpha;
uniform sampler2D colour : source_color, filter_linear_mipmap;
uniform sampler2D cover : filter_linear_mipmap;
uniform float wet = 0.;
varying float lift;
varying float shade;
void vertex() {
	lift = clamp(VERTEX.y * 4., 0., 1.);
	shade = COLOR.r;
}
void fragment() {
	ALBEDO = texture(colour, UV).rgb * mix(.55, 1.5, lift) * shade * mix(1., .72, wet);
	ALPHA = texture(cover, UV).g;
	ALPHA_SCISSOR_THRESHOLD = .42;
	ROUGHNESS = mix(.75, .4, wet);
	SPECULAR = .3;
	vec3 up = (VIEW_MATRIX * vec4(0., 1., 0., 0.)).xyz;
	NORMAL = normalize(mix(NORMAL, up, .72));
	BACKLIGHT = ALBEDO * .35;
}
