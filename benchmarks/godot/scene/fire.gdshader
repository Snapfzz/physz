// Draws the mean gas Rust computes over the fire, as in the browser playground.
// Height, speed, heat, width and drift come from `column`. The noise that tears
// it into tongues is drawn, not simulated.
shader_type spatial;
render_mode unshaded, blend_premul_alpha, cull_front, depth_draw_never, depth_test_disabled, shadows_disabled, fog_disabled;
uniform sampler3D cloud : repeat_enable, filter_linear;
uniform sampler2D column : repeat_disable, filter_linear;
uniform sampler2D behind : hint_depth_texture, filter_nearest;
uniform vec3 bed;
uniform vec3 low;
uniform vec3 high;
uniform vec3 sun;
uniform vec3 sunlight;
uniform vec2 wind;
uniform float time;
uniform float air;
uniform float tip;
uniform float puffs;
uniform float reach = 3.;
uniform float gain = 26.;
varying vec3 at;
void vertex() {
	at = (MODEL_MATRIX * vec4(VERTEX, 1.)).xyz;
}
float puff(vec3 p) {
	return texture(cloud, p).r;
}
vec4 gas(float h, float row) {
	return texture(column, vec2((clamp(h / reach, 0., 1.) * 63. + .5) / 64., (row + .5) / 2.));
}
// Glow of soot from Wien's law at 610, 550 and 465 nm.
vec3 glow(float kelvin) {
	return exp(vec3(15.72) - vec3(23587., 26160., 30942.) / kelvin);
}
void fragment() {
	vec3 o = CAMERA_POSITION_WORLD, d = normalize(at - o);
	vec3 a0 = (low - o) / d, b0 = (high - o) / d, lo = min(a0, b0), hi = max(a0, b0);
	vec4 solid = INV_PROJECTION_MATRIX * vec4(SCREEN_UV * 2. - 1., texture(behind, SCREEN_UV).r, 1.);
	float t0 = max(0., max(lo.x, max(lo.y, lo.z)));
	float t1 = min(min(hi.x, min(hi.y, hi.z)), length(solid.xyz / solid.w));
	if (t1 <= t0) discard;
	float dt = (t1 - t0) / 128.;
	float t = t0 + dt * fract(sin(dot(FRAGCOORD.xy, vec2(12.9898, 78.233))) * 43758.5453);
	vec3 light = vec3(0.);
	float T = 1.;
	for (int i = 0; i < 128; i++, t += dt) {
		vec3 p = o + d * t - bed;
		if (p.y < -.16) continue;
		vec4 a = gas(p.y, 0.), b = gas(p.y, 1.);
		// Eddies ride with the gas: they keep their place in time since release.
		float y = p.y / tip, age = time - a.z, beat = sin(TAU * puffs * age);
		vec2 c = p.xz - a.xy;
		// Measured across a column that the wind has laid over. It starts level.
		float u = length(wind);
		if (u > .01) c += wind / u * dot(c, wind / u) * (b.z / length(vec2(b.z, u)) - 1.) * clamp(p.y / (2. * a.w), 0., 1.);
		c += (vec2(puff(vec3(.2 + c.x * .6, -age * .9, .7)), puff(vec3(.6, -age * .9, .1 + c.y * .6))) - .5) * a.w * 3.2 * clamp(y, 0., 1.4);
		float r = length(c) / (a.w * (1. + .2 * beat * smoothstep(.1, .7, y)));
		if (r > 2.6) continue;
		float body = exp(-r * r);
		float eddy = puff(vec3(c.x * 2.1, -age * 2.3, c.y * 2.1)) * .68 + puff(vec3(c.x * 4.7 + .3, -age * 4.1, c.y * 4.7)) * .32;
		// Always lit in McCaffrey's continuous flame, gone past its visible tip.
		float share = body * (b.x - air) / 1000.;
		float lit = 2. * (share - .55) + (eddy - .5) * 2.4 + .16 * beat * min(y, 1.) - smoothstep(.2, .04, share);
		float soot = smoothstep(-.06, .3, lit) * smoothstep(-.16, .02, p.y);
		light += T * glow(mix(1330., 1573., smoothstep(0., .7, lit))) * soot * dt * gain;
		T *= exp(-soot * dt * 2.5);
		float smoke = b.y * body * max(0., 1. + (eddy - .5) * 4.) * (1. - soot) * smoothstep(.5, 1.1, y);
		float m = dot(d, sun);
		light += T * (1. - exp(-smoke * dt)) * (sunlight * (.0336 / pow(1.5776 - 1.52 * m, 1.5) + .03) + vec3(.34, .42, .52));
		T *= exp(-smoke * dt);
		if (T < .02) break;
	}
	ALBEDO = light;
	ALPHA = 1. - T;
}
