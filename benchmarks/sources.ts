import { readdirSync } from "node:fs";
import { join } from "node:path";

function check(dir: string) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (
				!["node_modules", "target", ".git"].includes(entry.name) &&
				path !== "dist"
			)
				check(path);
		} else if (/\.[cm]?jsx?$/i.test(entry.name))
			throw Error("Use TypeScript for source files: " + path);
	}
}
check(".");
