/** Pre-release input contract. One isolated thermal connection per body. */
export interface ThermalConfig {
	bodies: readonly {
		id: string;
		temperatureK: number;
		heatCapacityJPerK: number;
	}[];
	links: readonly {
		id: string;
		from: string;
		to: string;
		conductanceWPerK: number;
	}[];
}

/** Typed single-module input. Rust validates numeric ranges and references. */
export interface ThermalPreset extends ThermalConfig {
	schemaVersion: 1;
	hz: number;
	upAxis: "Y" | "Z";
	connected?: boolean;
}

export { decodeWorldPreset, PresetError } from "./preset.js";
