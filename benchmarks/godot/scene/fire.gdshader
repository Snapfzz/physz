// Draws the mean gas Rust computes over the fire, as in the browser playground.
// Height, speed, heat, width and drift come from `column`. The noise that tears
// it into tongues is drawn, not simulated. Rain that boils off the fire rises as a
// second column.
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
uniform float gain = 22.;
// Glow of soot from its coolest to its hottest sheet.
uniform vec3 soots[8];
uniform float veil = 0.;
// Radius of the bed that steams, and whether it does.
uniform float bed_wide = .17;
uniform bool steaming = false;
varying vec3 at;
void vertex() {
	at = (MODEL_MATRIX * vec4(VERTEX, 1.)).xyz;
}
float puff(vec3 p) {
	return texture(cloud, p).r;
}
vec4 gas(float h, float row) {
	return texture(column, vec2((clamp(h / reach, 0., 1.) * 63. + .5) / 64., (row + .5) / 4.));
}
vec3 glow(float hot) {
	int i = int(min(hot * 7., 6.));
	return mix(soots[i], soots[i + 1], hot * 7. - float(i));
}
// Offset from the axis, measured across a column that the wind has laid over. It
// starts level.
vec2 aside(vec3 p, vec4 a, vec4 b) {
	vec2 c = p.xz - a.xy;
	float u = length(wind);
	if (u > .01) c += wind / u * dot(c, wind / u) * (b.z / length(vec2(b.z, u)) - 1.) * clamp(p.y / (2. * a.w), 0., 1.);
	return c;
}
float mist(vec3 p) {
	vec4 a = gas(p.y, 2.), b = gas(p.y, 3.);
	float age = time - a.z;
	vec2 c = aside(p, a, b);
	// The solved plume starts at a point. It is drawn as wide as the bed with the
	// same amount of mist spread over that width.
	float wide = length(vec2(a.w, bed_wide));
	c += (vec2(puff(vec3(.9, -age * .8, .3)), puff(vec3(.1, -age * .8, .5))) - .5) * wide * 3. * smoothstep(0., .3, p.y);
	float r = length(c) / wide;
	return b.y * a.w * a.w / (wide * wide) * exp(-r * r) * max(0., 1. + (puff(vec3(c.x * 2.6, -age * 1.7, c.y * 2.6)) - .5) * 4.5) * smoothstep(reach, .6 * reach, p.y);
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
		float smoke = steaming && p.y > 0. ? mist(p) : 0.;
		if (tip > 0.) {
			vec4 a = gas(p.y, 0.), b = gas(p.y, 1.);
			// Eddies ride with the gas: they keep their place in time since release.
			float y = p.y / tip, age = time - a.z, beat = sin(TAU * puffs * age);
			vec2 c = aside(p, a, b);
			c += (vec2(puff(vec3(.2 + c.x * .6, -age * .9, .7)), puff(vec3(.6, -age * .9, .1 + c.y * .6))) - .5) * a.w * 3.2 * clamp(y, 0., 1.4);
			float r = length(c) / (a.w * (1. + .2 * beat * smoothstep(.1, .7, y)));
			if (r < 2.6) {
				float body = exp(-r * r);
				float eddy = puff(vec3(c.x * 3.6, -age * 2.3, c.y * 3.6)) * .5 + puff(vec3(c.x * 8.3 + .3, -age * 4.4, c.y * 8.3)) * .33 + puff(vec3(c.x * 19., -age * 8., c.y * 19. + .6)) * .17;
				// Wood feeds the fire where its surface burns, so it starts as separate tongues.
				float tongue = puff(vec3(c.x * 4.3 + .1, -age * .55, c.y * 4.3 + .8)) - .5;
				// Always lit in McCaffrey's continuous flame, gone past its visible tip.
				float share = body * (b.x - air) / 1000.;
				float lit = 1.9 * (share - .6) - 2.2 * max(0., y - .75) + (eddy - .5) * 3.6 + tongue * (4.2 + 2. * min(y, 1.)) + .16 * beat * min(y, 1.) - 2. * smoothstep(.25, .05, share);
				float soot = smoothstep(-.02, .09, lit) * mix(1., .45, smoothstep(.1, .6, lit)) * smoothstep(-.17, -.05, p.y);
				light += T * glow(smoothstep(0., .85, lit) * .95 + .05) * (.3 + 2.4 * smoothstep(.05, .8, lit)) * soot * dt * gain;
				T *= exp(-soot * dt * 4.);
				smoke += b.y * body * max(0., 1. + (eddy - .5) * 4.) * (1. - soot) * smoothstep(.5, 1.1, y);
			}
		}
		float m = dot(d, sun);
		light += T * (1. - exp(-smoke * dt)) * (sunlight * (1. - veil) * (.0336 / pow(1.5776 - 1.52 * m, 1.5) + .03) + vec3(.34, .42, .52));
		T *= exp(-smoke * dt);
		if (T < .02) break;
	}
	ALBEDO = light;
	ALPHA = 1. - T;
}
