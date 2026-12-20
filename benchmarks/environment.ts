import assert from "node:assert/strict";
import {
	climate,
	flood,
	phaseChange,
	rainfall,
	visible,
	waterBalance,
	weather,
} from "../dist/sdk/environment.js";

const period = { location: "crossing", heightM: 2, startS: 0, endS: 7200 };
const rate = {
	...period,
	source: "station",
	kind: "rateMmPerHour" as const,
	value: 5,
};
const rain = rainfall(period, [rate]);
assert.equal(rain.mm, 10);
assert.equal(
	rainfall(period, [
		{ ...rate, endS: 3600 },
		{ ...rate, startS: 3600 },
	]).mm,
	10,
);
assert.equal(rainfall(period, [{ ...rate, endS: 3600 }]).mm, null);
assert.throws(() => rainfall(period, [rate, { ...rate, kind: "totalMm" }]));
const budget = {
	areaM2: 100,
	initialM3: 0,
	rainMm: rain.mm,
	upstreamM3: 0,
	runoffM3: 0.25,
	infiltrationM3: 0,
	evaporationM3: 0,
	observedEndM3: 0.75,
};
const balance = waterBalance(budget);
assert.equal(balance.finalM3, 0.75);
assert.equal(balance.residualM3, 0);
assert.equal(waterBalance({ ...budget, runoffM3: null }).finalM3, null);
assert.equal(waterBalance({ ...budget, observedEndM3: 0.5 }).residualM3, 0.25);
assert.throws(() => waterBalance({ ...budget, areaM2: -1 }));
const bed = { datum: "river", elevationM: 0 },
	bank = { ...bed, elevationM: 3 };
const river = { ...budget, observedEndM3: undefined, upstreamM3: 320 };
assert.equal(
	flood("id", "bank", "dusk", river, bed, bank, 0).assessment.verdict,
	"plausible",
);
assert.equal(
	flood("id", "bank", "dusk", river, { ...bed, datum: "other" }, bank, 0)
		.assessment.verdict,
	"insufficient_evidence",
);
const start = { waterKg: 2, snowKg: 1, iceKg: 2 };
const melt = phaseChange(start, 501000, 334000)!;
assert.deepEqual(melt, { waterKg: 3.5, snowKg: 0, iceKg: 1.5, remainingJ: 0 });
const freeze = phaseChange(melt, -4 * 334000, 334000)!;
assert.equal(freeze.iceKg, 5);
assert.equal(freeze.remainingJ, -167000);
assert.equal(phaseChange(start, null, 334000), null);
const fog = {
	...period,
	windMps: 0,
	windFromDeg: null,
	temperatureC: -2,
	humidityPct: 95,
	visibilityM: 80,
	source: "station",
};
const obs = weather(period, [fog]);
assert.equal(obs.windMps.value, 0);
assert.equal(visible(81, obs.visibilityM.value), false);
assert.equal(visible(81, weather(period, []).visibilityM.value), null);
assert.equal(
	weather(period, [fog, { ...fog, windMps: 2 }]).windMps.conflict,
	true,
);
const base = {
	region: "valley",
	elevationM: 12,
	season: "winter",
	period: "1991–2020",
	calendar: "gregorian",
	revision: 1,
	kind: "historical" as const,
	lowerC: 0,
	upperC: 15,
	source: "fixture",
};
const authored = { ...base, kind: "authored" as const, lowerC: -5 };
assert.equal(climate(base, [base, authored], -2).anomaly, true);
assert.equal(climate(authored, [base, authored], -2).anomaly, false);
assert.equal(climate({ ...base, revision: 2 }, [base], -2).anomaly, null);
console.log(
	"Environmental fixture: 1 catchment, 2 hours, residual",
	balance.residualM3,
	"m³",
);
