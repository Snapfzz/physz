float hash(vec2 p) {
	vec3 q = fract(vec3(p.xyx) * .1031);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}
float mottle(vec2 p) {
	vec2 i = floor(p), f = fract(p);
	f *= f * (3. - 2. * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y);
}
float mottles(vec2 p) {
	return .55 * mottle(p) + .3 * mottle(p * 2.13 + 7.) + .15 * mottle(p * 4.31 + 3.);
}
