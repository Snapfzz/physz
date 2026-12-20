// Reference for one isolated pair with constant heat capacities and conductance.
export function pairStep(c1: number, c2: number, g: number, dt: number) {
	if (
		![c1, c2, g, dt].every(Number.isFinite) ||
		c1 <= 0 ||
		c2 <= 0 ||
		g < 0 ||
		dt <= 0
	)
		throw new RangeError("Invalid thermal parameters");
	const inverse = 1 / c1 + 1 / c2;
	const transfer = -Math.expm1(-g * dt * inverse) / inverse;
	return (temperatures: Float64Array | number[]) => {
		for (let i = 0; i < temperatures.length; i += 2) {
			const heat = (temperatures[i] - temperatures[i + 1]) * transfer;
			temperatures[i] -= heat / c1;
			temperatures[i + 1] += heat / c2;
		}
	};
}
