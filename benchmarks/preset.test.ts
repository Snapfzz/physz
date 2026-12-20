import { expect, test } from "bun:test";
import { decodeWorldPreset, PresetError } from "../packages/sdk";

const body = { id: "a", temperatureC: 20, heatCapacityJPerK: 100 };
const link = { id: "ab", from: "a", to: "b", conductanceWPerK: 10 };
const thermal = {
	type: "thermal",
	bodies: [body, { id: "b", temperatureK: 250, heatCapacityJPerK: 100 }],
	links: [link],
};
const world = { schemaVersion: 1, hz: 60, upAxis: "Y", modules: [thermal] };
const read = (input: unknown) => decodeWorldPreset(JSON.stringify(input));
test("normalizes absolute Celsius without changing capacity or conductance", () => {
	const p = read(world);
	expect(p.bodies[0]).toEqual({
		id: "a",
		temperatureK: 293.15,
		heatCapacityJPerK: 100,
	});
	expect(p.links[0]).toEqual(link);
	expect(p.bodies[1].temperatureK).toBe(250);
});
test("rejects malformed JSON and invalid world fields", () => {
	expect(() => decodeWorldPreset("{")).toThrow(PresetError);
	for (const [patch, path] of [
		[{ schemaVersion: 2 }, "schemaVersion"],
		[{ hz: 1.5 }, "hz"],
		[{ hz: 2 ** 32 }, "hz"],
		[{ upAxis: "X" }, "upAxis"],
		[{ modules: [] }, "modules"],
		[{ modules: [thermal, thermal] }, "modules"],
	] as const)
		expect(() => read({ ...world, ...patch })).toThrow(`at ${path}`);
});
test("rejects unsupported or ambiguous thermal data with its field path", () => {
	for (const [patch, path] of [
		[{ type: "wind" }, "type"],
		[{ bodies: [{ ...body, temperatureK: 20 }] }, "bodies[0].temperatureC"],
		[{ bodies: [{ ...body, temperatureC: -274 }] }, "bodies[0].temperatureC"],
		[
			{ bodies: [{ ...body, temperatureC: undefined }] },
			"bodies[0].temperatureK",
		],
		[{ bodies: [{ ...body, deltaK: 1 }] }, "bodies[0].deltaK"],
		[{ bodies: [body, body] }, "bodies[1].id"],
		[{ links: [{ ...link, to: "ab" }] }, "links[0].to"],
		[{ links: [{ ...link, to: "a" }] }, "links[0].to"],
		[
			{ links: [{ ...link, conductivityWPerMK: 10 }] },
			"links[0].conductivityWPerMK",
		],
	] as const)
		expect(() =>
			read({ ...world, modules: [{ ...thermal, ...patch }] }),
		).toThrow(`at modules[0].${path}`);
});

test("preserves error categories and paths for invalid pair inputs", () => {
	for (const [patch, kind, path] of [
		[{ links: [{ ...link, id: "a" }] }, "DuplicateId", "links[0].id"],
		[{ links: [{ ...link, to: "c" }] }, "UnknownBody", "links[0].to"],
		[{ links: [{ ...link, to: "a" }] }, "SharedEndpoint", "links[0].to"],
		[{ links: [link, link] }, "DuplicateId", "links[1].id"],
		[
			{ links: [link, { ...link, id: "ba" }] },
			"SharedEndpoint",
			"links[1].from",
		],
		[
			{ links: [{ ...link, conductanceWPerK: -1 }] },
			"InvalidValue",
			"links[0].conductanceWPerK",
		],
	] as const)
		expect(() =>
			read({ ...world, modules: [{ ...thermal, ...patch }] }),
		).toThrow(`${kind} at modules[0].${path}`);
});

test("shared Rust and SDK wire fixtures", async () => {
	const fixture = await Bun.file("benchmarks/fixtures/world.json").json();
	const preset = read(fixture);
	expect([
		preset.hz,
		preset.upAxis,
		preset.connected,
		preset.bodies[0].temperatureK,
	]).toEqual([60, "Y", true, 350]);
	for (const [pointer, value, error] of await Bun.file(
		"benchmarks/fixtures/rejections.json",
	).json()) {
		const bad = structuredClone(fixture);
		const keys = pointer.slice(1).split("/");
		const last = keys.pop();
		keys.reduce((v: Record<string, unknown>, k: string) => v[k], bad)[last] =
			value;
		expect(() => read(bad)).toThrow(error);
	}
});
