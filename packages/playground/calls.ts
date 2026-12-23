// Calls, equipment and the shape of a place in First Due.
export type Vec = [x: number, y: number, z: number];
/** What a model of a place says about it. Metres, y up. */
export type Place = {
	camera: {
		position: Vec;
		target: Vec;
		fovY: number;
		/** Of the lens, in fractions of the frame. */
		shift?: [number, number];
	};
	cells: {
		name: string;
		kind: string;
		at: Vec;
		normal: Vec;
		size: [number, number];
		start?: boolean;
	}[];
	people: {
		spot: string;
		at: Vec;
		height: number;
		inside?: boolean;
		ladder?: { foot: Vec; top: Vec };
		/** From the door to the person. */
		way?: Vec[];
	}[];
	entry: Vec;
	nozzle: Vec;
	/** Triangles that stop water, as `jet` reads them, and what each one is. */
	solids?: { faces: number[]; kinds: Solid[] };
};
export type Solid = "wall" | "roof" | "room" | "ground" | "lake";
export type Call = {
	id: string;
	name: string;
	brief: string;
	/** Seconds from the arrival of the engine. */
	limit: number;
	/** Seconds that the fire burns before the engine arrives. */
	late: number;
	pay: number;
	fame: number;
	/** Reputation that opens the call. */
	needs: number;
	hoseM: number;
	/** How much there is to burn, against the usual window or roof. */
	fury: number;
	/** Seconds until fire inside the building reaches the next opening. */
	breaks: number;
	windMps: Vec;
	airC: number;
};
export const calls: Call[] = [
	{
		id: "house",
		name: "Lake cabin",
		brief: "The left window burns. One person waits behind the right one.",
		limit: 100,
		late: 52,
		pay: 400,
		fame: 10,
		needs: 0,
		hoseM: 20,
		fury: 0.4,
		breaks: 14,
		windMps: [0.4, 0, 0.1],
		airC: 27,
	},
	{
		id: "alley",
		name: "Dead-end alley",
		brief:
			"The engine cannot enter, so 120 m of hose eats the pressure. Two people wait above.",
		limit: 140,
		late: 45,
		pay: 700,
		fame: 15,
		needs: 6,
		hoseM: 120,
		fury: 1.42,
		breaks: 20,
		windMps: [0.2, 0, 0.6],
		airC: 29,
	},
	{
		id: "villa",
		name: "Garden villa",
		brief: "Three floors, three people, and a roof that feeds the flames.",
		limit: 170,
		late: 60,
		pay: 1200,
		fame: 20,
		needs: 18,
		hoseM: 40,
		fury: 1.2,
		breaks: 16,
		windMps: [1.2, 0, 0],
		airC: 24,
	},
	{
		id: "tower",
		name: "Apartment block",
		brief:
			"Fire climbs from balcony to balcony. Reach is everything on the upper floors.",
		limit: 190,
		late: 60,
		pay: 1900,
		fame: 25,
		needs: 34,
		hoseM: 60,
		fury: 1.2,
		breaks: 14,
		windMps: [1.5, 0, 0.3],
		airC: 22,
	},
	{
		id: "forest",
		name: "Forest fire",
		brief: "Dry pines and a steady wind. Two people are cut off at the cabin.",
		limit: 180,
		late: 80,
		pay: 2800,
		fame: 30,
		needs: 54,
		hoseM: 80,
		fury: 2,
		breaks: 7,
		windMps: [3, 0, 0.8],
		airC: 31,
	},
];

export const gear = {
	pump: {
		name: "Pump",
		does: "Pressure at the engine",
		steps: ["7 bar", "9 bar", "11 bar", "14 bar"],
		values: [7e5, 9e5, 1.1e6, 1.4e6],
	},
	nozzle: {
		name: "Nozzle",
		does: "Bore: more water and reach",
		steps: ["19 mm", "25 mm", "32 mm", "38 mm"],
		values: [0.019, 0.025, 0.032, 0.038],
	},
	hose: {
		name: "Hose",
		does: "Bore: less pressure lost on the way",
		steps: ["52 mm", "65 mm", "75 mm", "90 mm"],
		values: [0.052, 0.065, 0.075, 0.09],
	},
	tank: {
		name: "Water tank",
		does: "Water on hand",
		steps: ["600 L", "1,200 L", "2,400 L", "4,800 L"],
		values: [600, 1200, 2400, 4800],
	},
	foam: {
		name: "Foam",
		does: "Share of the water that acts on the fire",
		steps: ["10 %", "16 %", "24 %", "35 %"],
		values: [0.1, 0.16, 0.24, 0.35],
	},
	suit: {
		name: "Heat suit",
		does: "Heat a crew can walk into",
		steps: ["4 kW/m²", "7 kW/m²", "11 kW/m²", "16 kW/m²"],
		values: [4000, 7000, 11000, 16000],
	},
	ladder: {
		name: "Ladder crew",
		does: "Climbing speed, a second crew at the top step",
		steps: ["1 crew", "1 crew, 1.4×", "1 crew, 1.8×", "2 crews, 2.2×"],
		values: [1, 1.4, 1.8, 2.2],
	},
};
export type Gear = keyof typeof gear;
export const items = Object.keys(gear) as Gear[];
export const prices = [0, 350, 900, 2000];
