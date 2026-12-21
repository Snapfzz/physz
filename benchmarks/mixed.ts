import { execFileSync } from "node:child_process";

export function mixedRows(
	check?: (rows: number[], expected: number[], i: number) => void,
) {
	const output = execFileSync(
		"cargo",
		[
			"test",
			"-p",
			"physz-core",
			"--lib",
			"export_mixed_rows",
			"--",
			"--ignored",
			"--nocapture",
		],
		{ encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
	);
	const cases = output.split("\n").filter((line) => line.startsWith("MIXED "));
	if (cases.length !== 80) throw new Error("Missing mixed contact fixtures");
	return cases
		.map((line, i) => {
			const [rows, expected]: [number[], number[]] = JSON.parse(line.slice(6));
			check?.(rows, expected, i);
			return [rows.length, ...rows, ...expected].join(" ");
		})
		.join("\n");
}

if (import.meta.main) console.log(mixedRows());
