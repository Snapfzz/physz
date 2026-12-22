// Where a drawn drop is, and the rings that drops leave in standing water. PhysZ
// gives fall speed, slant and the ring heights. Places and numbers are drawn.
uniform vec2 slant = vec2(0.);
uniform vec2 middle = vec2(0.);
uniform float now = 0.;
uniform float speed = 6.;
uniform float shown = 0.;
uniform float level = -100.;
uniform sampler2D roofs : repeat_disable, filter_nearest;
uniform sampler2D swell : repeat_disable, filter_linear;
const float SIDE = 14.;
const float HIGH = 7.;
const float LOW = -2.;
// The solved table covers this radius and time.
const float EXTENT = .08;
const float LASTS = .4;

float dice(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * .1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}
// `foot` is where the drop would cross height zero.
void follow(vec4 seed, out float y, out float ground, out vec2 foot, out float near) {
	float way = seed.z * (HIGH - LOW) + speed * now, lap = floor(way / (HIGH - LOW));
	y = HIGH - (way - lap * (HIGH - LOW));
	// Each round falls somewhere else.
	vec2 spot = fract(seed.xy + lap * vec2(.754877, .56984));
	foot = middle + (fract(spot - middle / SIDE) - .5) * SIDE;
	vec2 uv = (foot - middle) / SIDE + .5, rim = min(uv, 1. - uv);
	ground = max(textureLod(roofs, uv, 0.).r, level);
	near = step(seed.w, shown) * smoothstep(0., .08, min(rim.x, rim.y));
}
vec3 along(vec2 foot, float y) {
	return vec3(foot.x - slant.x * y, y, foot.y - slant.y * y);
}
float raised(float r, float age) {
	return textureLod(swell, vec2((r / EXTENT * 127. + .5) / 128., (age / LASTS * 63. + .5) / 64.), 0.).r;
}
// Slope of eight turned layers of cells. A cell holds one drop at a time.
vec2 rings(vec2 p, float foot) {
	vec2 sum = vec2(0.);
	float seen = shown * smoothstep(.014, .003, foot);
	if (seen <= 0.) return sum;
	for (int i = 0; i < 8; i++) {
		float k = float(i), c = cos(k * .9), s = sin(k * .9);
		mat2 spin = mat2(vec2(c, s), vec2(-s, c));
		vec2 q = spin * p / .24 + k * vec2(.37, .61), cell = floor(q);
		float t = now / LASTS + dice(cell + k * 17.), age = fract(t) * LASTS, round_ = floor(t);
		vec2 odd = vec2(dice(cell + round_ * 7.3 + k), dice(cell.yx + round_ * 3.7 + k + 9.));
		if (dice(cell + round_ * 5.1 + k * 3.) > shown) continue;
		vec2 d = (q - cell - .5) * .24 - (odd - .5) * .08;
		float r = length(d);
		if (r >= EXTENT) continue;
		float near = max(r - .0006, 0.);
		float steep = clamp((raised(r + .0006, age) - raised(near, age)) / (r + .0006 - near), -1.5, 1.5);
		sum += d * spin / max(r, 1e-4) * steep * smoothstep(1., .8, r / EXTENT) * smoothstep(1., .75, age / LASTS);
	}
	return sum * seen / max(shown, 1e-4);
}
