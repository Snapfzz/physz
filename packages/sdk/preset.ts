import type { ThermalPreset } from "./index.js";

export class PresetError extends Error {
	constructor(
		readonly path: string,
		readonly kind = "InvalidValue",
	) {
		super(`${kind} at ${path}`);
	}
}

function record(value: unknown, path: string, fields: string[]) {
	if (!value || typeof value !== "object" || Array.isArray(value))
		throw new PresetError(path);
	for (const key of Object.keys(value))
		if (!fields.includes(key))
			throw new PresetError(`${path}.${key}`, "UnknownField");
	return value as Record<string, unknown>;
}

function numeric(value: unknown, path: string, min = 0) {
	if (typeof value !== "number" || !Number.isFinite(value) || value < min)
		throw new PresetError(path);
	return value;
}

/** Decode a JSON world into canonical input for the typed Rust validator. */
export function decodeWorldPreset(json: string): ThermalPreset {
	if (json.length > 4194304 || new TextEncoder().encode(json).length > 4194304)
		throw new PresetError("$", "LimitExceeded");
	let parsed: unknown;
	try {
		parsed = JSON.parse(json);
	} catch {
		throw new PresetError("$", "InvalidJson");
	}
	const root = record(parsed, "$", [
		"schemaVersion",
		"hz",
		"upAxis",
		"modules",
	]);
	if (root.schemaVersion !== 1)
		throw new PresetError("schemaVersion", "UnsupportedVersion");
	const hz = numeric(root.hz, "hz", 1);
	if (!Number.isInteger(hz) || hz > 0xffffffff) throw new PresetError("hz");
	if (root.upAxis !== "Y" && root.upAxis !== "Z")
		throw new PresetError("upAxis");
	if (
		!Array.isArray(root.modules) ||
		root.modules.length < 1 ||
		root.modules.length > 2
	)
		throw new PresetError("modules");
	const path = "modules[0]";
	const module = record(root.modules[0], path, ["type", "bodies", "links"]);
	if (module.type !== "thermal")
		throw new PresetError(`${path}.type`, "UnsupportedModule");
	const ids = new Set<string>();
	function id(value: unknown, p: string) {
		if (typeof value !== "string" || !/[^\s\u0085]/u.test(value))
			throw new PresetError(p);
		if (ids.has(value)) throw new PresetError(p, "DuplicateId");
		ids.add(value);
		return value;
	}
	if (!Array.isArray(module.bodies)) throw new PresetError(`${path}.bodies`);
	const bodies = module.bodies.map((item: unknown, i: number) => {
		const p = `${path}.bodies[${i}]`;
		const b = record(item, p, [
			"id",
			"temperatureK",
			"temperatureC",
			"heatCapacityJPerK",
		]);
		const bodyId = id(b.id, `${p}.id`);
		const celsius = b.temperatureC !== undefined;
		if (celsius && b.temperatureK !== undefined)
			throw new PresetError(`${p}.temperatureC`, "ConflictingUnits");
		const temperatureK = celsius
			? // host input: declared unit, decoded again by Rust from the same preset.
				numeric(b.temperatureC, `${p}.temperatureC`, -273.15) + 273.15
			: numeric(b.temperatureK, `${p}.temperatureK`);
		const capacity = numeric(b.heatCapacityJPerK, `${p}.heatCapacityJPerK`);
		if (!capacity) throw new PresetError(`${p}.heatCapacityJPerK`);
		return { id: bodyId, temperatureK, heatCapacityJPerK: capacity };
	});
	const bodyIds = new Set(ids);
	const used = new Set<string>();
	function endpoint(value: unknown, p: string) {
		if (typeof value !== "string" || !bodyIds.has(value))
			throw new PresetError(p, "UnknownBody");
		if (used.has(value)) throw new PresetError(p, "SharedEndpoint");
		used.add(value);
		return value;
	}
	if (!Array.isArray(module.links)) throw new PresetError(`${path}.links`);
	const links = module.links.map((item: unknown, i: number) => {
		const p = `${path}.links[${i}]`;
		const l = record(item, p, ["id", "from", "to", "conductanceWPerK"]);
		return {
			id: id(l.id, `${p}.id`),
			from: endpoint(l.from, `${p}.from`),
			to: endpoint(l.to, `${p}.to`),
			conductanceWPerK: numeric(l.conductanceWPerK, `${p}.conductanceWPerK`),
		};
	});
	const preset: ThermalPreset = {
		schemaVersion: 1,
		hz,
		upAxis: root.upAxis,
		bodies,
		links,
	};
	if (root.modules.length === 2) {
		const c = root.modules[1];
		if (!c || typeof c !== "object" || Array.isArray(c))
			throw new PresetError("modules[1]");
		if (c.type !== "contacts")
			throw new PresetError("modules[1].type", "UnsupportedModule");
		record(c, "modules[1]", ["type", "connected"]);
		if (typeof c.connected !== "boolean")
			throw new PresetError("modules[1].connected");
		preset.connected = c.connected;
	}
	return preset;
}
