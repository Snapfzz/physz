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
