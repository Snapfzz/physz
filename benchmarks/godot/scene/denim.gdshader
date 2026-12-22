shader_type spatial;
render_mode cull_disabled, diffuse_burley;
uniform sampler2D colour : source_color, repeat_enable, filter_linear_mipmap_anisotropic;
uniform sampler2D detail : repeat_enable, filter_linear_mipmap_anisotropic;
uniform vec3 thread : source_color = vec3(.77, .55, .3);
uniform float wet = 0.;
varying vec2 extent;
void vertex() {
	extent = UV2;
}
void fragment() {
	vec3 d = texture(detail, UV).rgb;
	vec2 inch = UV * .5;
	vec2 rim = min(inch, extent - inch);
	float e = min(rim.x, rim.y);
	float run = rim.x < rim.y ? inch.y : inch.x;
	float stitch = max(smoothstep(.0011, .0006, abs(e - .012)), smoothstep(.0011, .0006, abs(e - .018)))
		* smoothstep(.25, .35, abs(fract(run / .0042) - .5) * 2.);
	vec3 c = texture(colour, UV).rgb;
	c *= 1. - .28 * smoothstep(.0225, .0205, e) * smoothstep(.0, .004, e);
	c = mix(c, thread, stitch);
	ALBEDO = c * mix(1., .5, wet);
	ROUGHNESS = mix(d.b, .45, wet * .6);
	SPECULAR = .3;
	RIM = .12 * (1. - wet);
	RIM_TINT = .6;
	NORMAL_MAP = vec3(d.xy, 1.);
}
