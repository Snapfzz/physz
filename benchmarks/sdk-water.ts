import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initializeThermal } from "../dist/sdk/runtime.js";

const heat = await initializeThermal();
// Integrate the two liquid bands before applying the 500 W boiling surplus.
for (const [profile, low, high] of [
	["water@1", 4184, 4184],
	["water@2", 4200.747, 4210.174],
] as const) {
	const boil = (low * Math.log(1.2) + (high - low) * Math.log(1.1)) / 5;
	const dry = 2_256_000 / 500;
	const sample = (t: number) =>
		heat.sample({ kg: 1, c: 80 }, 1000, 0, t, profile);
	const before = sample(boil - 1);
	assert(before.c < 100 && before.kg === 1);
	for (const elapsed of [0, 1, dry / 2, dry, dry + 1]) {
		const state = sample(boil + elapsed);
		assert(Math.abs(state.c - 100) < 1e-10);
		assert(
			state.kg >= 0 &&
				Math.abs(state.kg - Math.max(0, 1 - elapsed / dry)) < 1e-12,
		);
	}
}
// Infer each 10 K band's capacity from a one-second step within the band.
// The equilibrium is power / 5 at zero ambient and the sample weighs 1 kg.
const saturation = readFileSync(
	"benchmarks/fixtures/water-nist5078-v1.txt",
	"utf8",
)
	.trim()
	.split("\n")
	.map((line) => line.split(" ").map(Number));
assert.equal(saturation.length, 5);
for (const profile of ["water@1", "water@2"] as const) {
	let passed = true;
	const boiled = heat.sample({ kg: 1, c: 100 }, 800, 20, 564, profile);
	console.log(
		JSON.stringify({
			protocol: "sdk-boiling-v1",
			profile,
			temperatureC: boiled.c,
			remainingKg: boiled.kg,
		}),
	);
	assert.equal(boiled.c, 100);
	assert(Math.abs(225.6 / (1 - boiled.kg) / saturation[4][2] - 1) <= 0.0005);
	for (const watts of [0, 1000]) {
		const equilibrium = watts / 5;
		const failures: number[] = [];
		const errors = [];
		const capacitiesJPerKgK = [];
		for (let i = 1; i < saturation.length; i++) {
			const [end, h] = saturation[i];
			const [start, previous] = saturation[i - 1];
			assert.equal(end - start, 20);
			let joules = 0;
			for (const c of [start + 5, start + 15]) {
				const next = heat.sample({ kg: 1, c }, watts, 0, 1, profile);
				assert.equal(next.kg, 1);
				assert(Math.abs(next.c - c) < 5);
				const capacity =
					5 / Math.log((c - equilibrium) / (next.c - equilibrium));
				assert(Number.isFinite(capacity) && capacity > 0);
				joules += 10 * capacity;
			}
			capacitiesJPerKgK.push(joules / (end - start));
			const error = joules / (1000 * (h - previous)) - 1;
			errors.push(error);
			if (Math.abs(error) > 0.005) failures.push(end);
		}
		console.log(
			JSON.stringify({
				protocol: "sdk-water-v1",
				profile,
				watts,
				capacitiesJPerKgK,
				errors,
				failures,
			}),
		);
		if (failures.length) passed = false;
		if (process.env.PHYSZ_REQUIRE_WATER !== "1")
			assert.deepEqual(failures, profile === "water@1" ? [100] : []);
	}
	if (passed) console.log("SDK saturation passed", profile);
	else if (process.env.PHYSZ_REQUIRE_WATER === "1") process.exitCode = 1;
}
// Measure full intervals through the SDK, including crossings between bands.
const isobar = readFileSync("benchmarks/fixtures/water-1atm-v2.txt", "utf8")
	.trim()
	.split("\n")
	.map((line) => line.split(/\s+/).map(Number));
assert.equal(isobar.length, 10);
for (const rows of [isobar, saturation]) {
	for (const watts of [0, 1000]) {
		const path = watts ? rows : [...rows].reverse();
		const errors = [];
		for (let i = 1; i < path.length; i++) {
			const [c, h] = path[i - 1];
			const [target, endH] = path[i];
			const at = (t: number) =>
				heat.sample({ kg: 1, c }, watts, 0, t, "water@2");
			// Approach from the liquid side, including the first arrival at 100 °C.
			let low = 0;
			let high = 2400;
			for (let j = 0; j < 48; j++) {
				const mid = (low + high) / 2;
				const value = at(mid).c;
				if (watts ? value < target : value > target) low = mid;
				else high = mid;
			}
			assert(Math.abs(at(low).c - target) < 1e-9);
			const integrate = (n: number) => {
				let sum = 0;
				for (let k = 0; k <= n; k++) {
					const sample = at((low * k) / n);
					assert.equal(sample.kg, 1);
					const weight = k === 0 || k === n ? 0.5 : 1;
					sum += weight * heat.waterNetWatts(sample, watts, 0);
				}
				return (sum * low) / n;
			};
			const energy = integrate(512);
			const coarse = integrate(256);
			console.log(
				JSON.stringify({
					protocol: "sdk-interval-v1",
					profile: "water@2",
					fixture: rows === isobar ? "isobar" : "saturation",
					watts,
					startC: c,
					endC: target,
					energy256J: coarse,
					energy512J: energy,
				}),
			);
			assert(Math.abs(coarse / energy - 1) < 0.00001);
			const error = energy / (1000 * (endH - h)) - 1;
			assert(Math.abs(error) <= 0.005);
			errors.push(error);
		}
		console.log("water@2 intervals", watts, rows === isobar, errors);
	}
}
console.log("SDK full intervals passed water@2");
