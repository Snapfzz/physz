shader_type spatial;
render_mode cull_disabled, skip_vertex_transform;
uniform sampler2D colour : source_color, filter_linear_mipmap;
uniform sampler2D detail : filter_linear_mipmap;
varying vec3 toward;
varying vec3 shade;
varying float mirror;
varying float rise;
void vertex() {
	vec3 root = MODEL_MATRIX[3].xyz;
	vec3 size = vec3(length(MODEL_MATRIX[0].xyz), length(MODEL_MATRIX[1].xyz), 1.);
	rise = VERTEX.y * size.y;
	toward = normalize(vec3(CAMERA_POSITION_WORLD.x - root.x, 0., CAMERA_POSITION_WORLD.z - root.z));
	VERTEX = root + vec3(toward.z, 0., -toward.x) * VERTEX.x * size.x + vec3(0., VERTEX.y * size.y, 0.);
	VERTEX = (VIEW_MATRIX * vec4(VERTEX, 1.)).xyz;
	UV = mix(INSTANCE_CUSTOM.xy, INSTANCE_CUSTOM.zw, vec2(UV.x, UV.y));
	shade = COLOR.rgb;
	mirror = sign(INSTANCE_CUSTOM.z - INSTANCE_CUSTOM.x);
}
void fragment() {
	vec4 pack = texture(detail, UV);
	vec2 px = UV * vec2(4096., 2432.);
	float mip = max(0., .5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
	// A blurred outline tells how deep a needle lies in the crown and in the wood.
	float deep = smoothstep(.25, .95, textureLod(detail, UV, 5.5).b), low = 1. - smoothstep(1., 9., rise);
	ALBEDO = texture(colour, UV).rgb * .85 * shade * mix(1.45, .42, max(deep, .75 * low));
	// Thin sprays at the rim let the low sun through.
	BACKLIGHT = ALBEDO * (1. - deep) * (1. - low);
	ALPHA = pack.b * (1. + .28 * mip);
	ALPHA_SCISSOR_THRESHOLD = .5;
	ROUGHNESS = .85;
	vec2 m = pack.xy * 2. - 1.;
	m.x *= mirror;
	vec3 face = normalize(toward);
	vec3 bent = vec3(face.z, 0., -face.x) * m.x + vec3(0., m.y, 0.) + face * sqrt(max(.04, 1. - dot(m, m)));
	NORMAL = normalize((VIEW_MATRIX * vec4(normalize(bent), 0.)).xyz);
}
