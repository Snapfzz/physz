import { physicalLaw } from "@snapfzz/physz/environment.js";

// Numbers from Rust that shaders are written with. `laws.rs` names the owner of each.
/** A number as GLSL reads it. */
export const glsl = (v: number) => {
	const text = String(v);
	return /[.e]/.test(text) ? text : `${text}.`;
};
const written = (name: string, ...input: number[]) =>
	Array.from(physicalLaw(name, ...input), glsl);
const [r, g, b, deepR, deepG, deepB, closed, down, mirrors, bends, fades] =
	written("lake");
/** Light in the lake: `takes` per metre and the colour of `deep` water. */
export const lake = {
	takes: `vec3(${r},${g},${b})`,
	deep: `vec3(${deepR},${deepG},${deepB})`,
	closed,
	down,
	bends,
	fades,
};
/** Share of light that water mirrors at a cosine, after Schlick. */
export const mirrored = (cosine: string) =>
	`(${mirrors}+(1.-${mirrors})*pow(1.-${cosine},5.))`;
/** Light that sheets of soot add and take, for each width of a flame and per metre. */
const [wideAdds, wideTakes, adds, takes] = written("soot");
export const soots = { wideAdds, wideTakes, adds, takes };
const [low, high, more, extinction, firelight] = written("steam");
/** Extinction of steam over wet embers at a height, and firelight on smoke there. */
export const vapour = {
	at: (h: string) => `(exp(-${h}*${high})+${more}*exp(-${h}*${low}))`,
	extinction,
	firelight,
};
const [, wavers, logs, embers] = physicalLaw("coals", 0);
const waver = (turns: number) => (place: string) =>
	`(${glsl(1 - wavers)}+${glsl(wavers)}*sin(time*${glsl(turns)}+${place}))`;
/** Glow of coals against a full fire, and how air stirs it. */
export const coals = {
	/** Glow against a full fire at a release in watts. */
	heat: (watts: number) => physicalLaw("coals", watts)[0],
	logs: waver(logs),
	embers: waver(embers),
};
/** Sway of the tips of a lawn: still, per m/s of wind, turns along and across. */
export const sways = written("lawn");
/** Firelight that the walls across throw back, at a square of the distance. */
const [share, falls] = written("echo");
export const echo = (square: string) => `${share}/(1.+${square}*${falls})`;
export const foam = physicalLaw("foam");
/** Rings of a drop on water at an age, along the way to its middle. As in the forest. */
export const ringGlsl = (gravityMps2: number) => {
	const [waves, turns, train, wide, widens, dies] = written(
		"ring",
		gravityMps2,
	);
	return `float ringed(float r,float age){float train=(r-${train}*age)/(${wide}+${widens}*age);
return cos(${waves}*r-${turns}*age)*exp(-train*train-age/${dies})*sqrt(.02/max(r,.02))*smoothstep(0.,.006,r);}`;
};
