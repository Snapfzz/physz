// Lumped water at 1 atm. Power is heat delivered to the water, in watts.
export const capacity = 4184,
	latent = 2256000,
	loss = 5;

export function advance(
	{ kg, c }: { kg: number; c: number },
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
