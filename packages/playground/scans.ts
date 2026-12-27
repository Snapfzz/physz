import { image } from "./surfaces.ts";

// Separate functions keep unused scans out of each bundle. Sources and
// licences are in assets/SOURCES.json.
const pair = async (color: string, detail: string) => {
	const [a, b] = await Promise.all([image(color, true), image(detail)]);
	return { color: a, detail: b };
};
export const grass = () =>
	pair("asset:grass-color.webp", "asset:grass-detail.webp");
export const dirt = () =>
	pair("asset:dirt-color.webp", "asset:dirt-detail.webp");
export const pebbles = () =>
	pair("asset:pebbles-color.webp", "asset:pebbles-detail.webp");
export const sand = () =>
	pair("asset:sand-color.webp", "asset:sand-detail.webp");
export const timber = () =>
	pair("asset:timber-color.webp", "asset:timber-detail.webp");
export const bark = () =>
	pair("asset:bark-color.webp", "asset:bark-detail.webp");
export const denim = () =>
	pair("asset:denim-color.webp", "asset:denim-detail.webp");
export const leather = () =>
	pair("asset:leather-color.webp", "asset:leather-detail.webp");
export const plaster = () =>
	pair("asset:plaster-color.webp", "asset:plaster-detail.webp");
export const concrete = () =>
	pair("asset:concrete-color.webp", "asset:concrete-detail.webp");
export const paving = () =>
	pair("asset:paving-color.webp", "asset:paving-detail.webp");
export const rust = () =>
	pair("asset:rust-color.webp", "asset:rust-detail.webp");
export const iron = () =>
	pair("asset:iron-color.webp", "asset:iron-detail.webp");
export const litter = () =>
	pair("asset:litter-color.webp", "asset:litter-detail.webp");
export const moss = () =>
	pair("asset:moss-color.webp", "asset:moss-detail.webp");
export const conifers = () =>
	pair("asset:conifers-color.webp", "asset:conifers-detail.webp");
/** Far pictures of pines and broadleaved trees. */
export const mixed = () =>
	pair("asset:mixed-color.webp", "asset:mixed-detail.webp");
export const branches = () =>
	pair("asset:branches-color.webp", "asset:branches-detail.webp");
export const alps = {
	probe: "asset:alps.hdr",
	photo: "asset:alps.webp",
	turn: 0.52,
	window: [0, 1, 0, 2240 / 4096],
	limit: 12,
} as const;
export const gym = {
	probe: "asset:gym.hdr",
	photo: "asset:gym.webp",
	turn: 0.31,
	window: [0.24, 0.6, 0.22, 0.8],
	limit: 6,
} as const;
/** Light under the trees by the Monbach. Its picture is not drawn. */
export const monbach = { probe: "asset:monbach.hdr", turn: 0, limit: 12 };
