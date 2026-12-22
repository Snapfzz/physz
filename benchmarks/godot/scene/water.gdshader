// Height and slope come from PhysZ: one 6 m periodic wave tile plus one drop
// ring by radius. Refraction, absorption and caustics are presentation.
shader_type spatial;
render_mode cull_disabled, unshaded;
#include "photo.gdshaderinc"
#include "rain.gdshaderinc"
uniform sampler2D waves : repeat_enable, filter_linear;
uniform sampler2D ring : repeat_disable, filter_linear;
uniform vec4 drop;
uniform sampler2D screen : hint_screen_texture, repeat_disable, filter_linear_mipmap;
uniform sampler2D depth : hint_depth_texture, repeat_disable, filter_nearest;
uniform vec3 sun = vec3(0., 1., 0.);
uniform vec3 sun_colour = vec3(0.);
varying vec3 at;

vec2 slopes(vec2 p) {
	vec2 s = texture(waves, p / 6.).gb;
	vec2 away = p - drop.xy;
	float r = length(away);
	return s + (r < drop.z ? texture(ring, vec2(r / drop.z, .5)).g * away / max(r, 1e-4) : vec2(0.));
}
void vertex() {
	at = (MODEL_MATRIX * vec4(VERTEX, 1.)).xyz;
	float r = length(at.xz - drop.xy);
	VERTEX.y += texture(waves, at.xz / 6.).r + (r < drop.z ? texture(ring, vec2(r / drop.z, .5)).r : 0.);
}
vec3 world(vec2 uv, float z, mat4 inverse_projection, mat4 inverse_view) {
	vec4 p = inverse_projection * vec4(uv * 2. - 1., z, 1.);
	return (inverse_view * vec4(p.xyz / p.w, 1.)).xyz;
}
// March the depth buffer along the reflected ray, then fall back to the photo.
vec3 mirrored(vec3 from, vec3 ray, mat4 view, mat4 projection, mat4 inverse_projection) {
	vec3 far = vec3(0.);
	for (int i = -2; i <= 2; i++) far += .2 * backdrop(normalize(ray + vec3(0., (.05 + .1 * shown) * float(i), 0.)));
	vec3 o = (view * vec4(from, 1.)).xyz, r = (view * vec4(ray, 0.)).xyz;
	float before = 0., t = .04;
	for (int i = 0; i < 56; i++) {
		vec3 p = o + r * t;
		vec4 q = projection * vec4(p, 1.);
		vec2 uv = q.xy / q.w * .5 + .5;
		if (p.z > -.04 || uv != clamp(uv, 0., 1.)) return far;
		vec4 hit = inverse_projection * vec4(uv * 2. - 1., textureLod(depth, uv, 0.).r, 1.);
		float gap = hit.z / hit.w - p.z;
		if (gap > 0. && gap < .15 + .35 * (t - before) + .02 * t) {
			for (int k = 0; k < 6; k++) {
				float m = .5 * (before + t);
				vec3 c = o + r * m;
				q = projection * vec4(c, 1.);
				uv = q.xy / q.w * .5 + .5;
				hit = inverse_projection * vec4(uv * 2. - 1., textureLod(depth, uv, 0.).r, 1.);
				if (hit.z / hit.w > c.z) t = m; else before = m;
			}
			vec2 rim = smoothstep(vec2(0.), vec2(.06), min(uv, 1. - uv));
			return mix(far, textureLod(screen, uv, 0.).rgb, rim.x * rim.y);
		}
		before = t;
		t *= 1.15;
	}
	return far;
}
void fragment() {
	vec2 s = slopes(at.xz) + rings(at.xz, max(length(dFdx(at.xz)), length(dFdy(at.xz))));
	vec3 up = normalize(vec3(-s.x, 1., -s.y));
	vec3 straight = world(SCREEN_UV, texture(depth, SCREEN_UV).r, INV_PROJECTION_MATRIX, INV_VIEW_MATRIX);
	float shallow = clamp((at.y - straight.y) * 6., 0., 1.);
	vec2 uv = SCREEN_UV + shallow * vec2(-s.x, s.y) * .22 / max(1., length(CAMERA_POSITION_WORLD - at));
	vec3 bed = world(uv, texture(depth, uv).r, INV_PROJECTION_MATRIX, INV_VIEW_MATRIX);
	if (bed.y > at.y) {
		uv = SCREEN_UV;
		bed = straight;
	}
	float d = max(0., at.y - bed.y);
	vec2 e = vec2(.07, 0.);
	float div = (slopes(bed.xz + e).x - slopes(bed.xz - e).x + slopes(bed.xz + e.yx).y - slopes(bed.xz - e.yx).y) / (2. * e.x);
	float caustic = mix(1., clamp(1. / max(.3, 1. + .25 * min(d, .7) * div), .55, 2.4), exp(-d * .8));
	vec3 view = normalize(CAMERA_POSITION_WORLD - at);
	vec3 pass = exp(-d * (1.25 + 1. / max(.35, view.y)) * vec3(.95, .34, .3));
	float fresnel = .02 + .98 * pow(1. - max(0., dot(view, up)), 5.);
	vec3 ray = reflect(-view, up);
	ray = normalize(vec3(ray.x, max(ray.y, .015), ray.z));
	vec3 sky = mirrored(at, ray, VIEW_MATRIX, PROJECTION_MATRIX, INV_PROJECTION_MATRIX);
	sky += sun_colour * (1. - veil) * smoothstep(.9992, .99985, dot(ray, sun));
	vec3 under = textureLod(screen, uv, 0.).rgb * caustic * pass + vec3(.012, .034, .03) * (1. - pass);
	ALBEDO = mix(under, sky, fresnel);
	ALPHA = smoothstep(0., .012, d);
}
