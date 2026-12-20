import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

export function notices() {
	const {
		packages,
	}: {
		packages: {
			source: string | null;
			license: string;
			manifest_path: string;
			name: string;
			version: string;
			repository: string;
		}[];
	} = JSON.parse(
		execFileSync(
			"cargo",
			[
				"metadata",
				"--locked",
				"--offline",
				"--format-version",
				"1",
				"--filter-platform",
				"wasm32-unknown-unknown",
			],
			{ encoding: "utf8" },
		),
	);
	return packages
		.filter((p) => p.source)
		.map((p) => {
			const license = p.license;
			if (
				![
					"MIT",
					"MIT OR Apache-2.0",
					"Unlicense OR MIT",
					"(MIT OR Apache-2.0) AND Unicode-3.0",
				].includes(license)
			)
				throw Error("Review license for " + p.name);
			const read = (file: string) =>
				readFileSync(join(dirname(p.manifest_path), file), "utf8");
			return [
				p.name + " " + p.version,
				p.repository,
				license,
				read("LICENSE-MIT"),
				license.includes("Unicode") ? read("LICENSE-UNICODE") : "",
			].join("\n");
		})
		.join("\n");
}
