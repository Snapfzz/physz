// Lumped water at 1 atm. Power is heat delivered to the water, in watts.
export const capacity = 4184,
	latent = 2256000,
	loss = 5;

function validate(
	kg: number,
	c: number,
	watts: number,
	ambient: number,
	seconds: number,
) {
	if (
		![kg, c, watts, ambient, seconds].every(Number.isFinite) ||
		kg < 0 ||
		kg > 3 ||
		c < 0 ||
		c > 100 ||
		watts < 0 ||
		watts > 5000 ||
		ambient < 0 ||
		ambient > 40 ||
		seconds < 0 ||
		seconds > 86400
	)
		throw new RangeError("Outside campfire model limits");
}

export function advance(
	{ kg, c }: { kg: number; c: number },
	watts: number,
	ambient: number,
	seconds: number,
) {
	validate(kg, c, watts, ambient, seconds);
	if (!kg || !seconds) return { kg, c };
	const equilibrium = ambient + watts / loss;
	const tau = (kg * capacity) / loss;
	// Solve the crossing time before spending the remaining energy on steam.
	if (equilibrium > 100) {
		const untilBoil = tau * Math.log1p((100 - c) / (equilibrium - 100));
		if (seconds >= untilBoil) {
			const evaporated =
				((watts - loss * (100 - ambient)) * (seconds - untilBoil)) / latent;
			return { kg: Math.max(0, kg - evaporated), c: 100 };
		}
	}
	return {
		kg,
		c: Math.min(100, c + (equilibrium - c) * -Math.expm1(-seconds / tau)),
	};
}

// Energy crossing the heat-source boundary before environmental losses.
export function deliveredJoules(watts: number, seconds: number) {
	if (
		!Number.isFinite(watts) ||
		watts < 0 ||
		watts > 5000 ||
		!Number.isFinite(seconds) ||
		seconds < 0 ||
		seconds > 86400
	)
		throw new RangeError("Outside heat source limits");
	return watts * seconds;
}

// Campfire-v2 fixture only: one second at 20 °C ambient.
const bands = [
	4205.043, 4188.465, 4181.319, 4179.262, 4180.145, 4182.959, 4187.325,
	4193.206, 4200.747, 4210.174,
];
export function campfireV2(
	{ kg, c }: { kg: number; c: number },
	watts: number,
) {
	validate(kg, c, watts, 20, 1);
	const target = 20 + watts / loss;
	if (!kg || target === c) return { kg, c };
	const heating = target > c;
	let remaining = 1;
	for (let i = heating ? 0 : 9; i >= 0 && i < 10; i += heating ? 1 : -1) {
		const end = 10 * (heating ? i + 1 : i);
		if (heating ? end <= c : end >= c) continue;
		const tau = (kg * bands[i]) / loss;
		const next = target + (c - target) * Math.exp(-remaining / tau);
		if (heating ? next <= end : next >= end) return { kg, c: next };
		remaining -= tau * Math.log((target - c) / (target - end));
		c = end;
	}
	return { kg: Math.max(0, kg - ((watts - 400) * remaining) / latent), c };
}
