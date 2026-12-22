// ADR-005 gate: hosts pack inputs and show results, Rust computes physics.
// Fails on arithmetic over quantities named with a unit, on transcendental
// math and on physical constants in the SDK, playground and engine adapters.
// Also on hour to second conversions and on a provider that computes its next
// state from the previous one. Both once hid a whole environment in a page.
// `// host input: <reason>` on the previous line admits one line that builds an
// input or checks a declaration. Every admission is printed for review.
// shortcut: quantities named without a unit and clock seconds pass, review
// those by eye.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

const unit =
	/[a-z0-9](M[23]?|Mm|Kg|KgM3|Mps2?|Radps|K|C|J|N|Ns|Pa|W|Deg|Degrees|Per[A-Z]\w*)$/;
const constants = new Set([9.81, 9.80665, 7.26, 273.15, 334000]);
const { SyntaxKind: K } = ts;
const arithmetic = new Set([
	K.PlusToken,
	K.MinusToken,
	K.AsteriskToken,
	K.SlashToken,
	K.PercentToken,
	K.AsteriskAsteriskToken,
	K.PlusEqualsToken,
	K.MinusEqualsToken,
	K.AsteriskEqualsToken,
	K.SlashEqualsToken,
]);
const transcendental = /^(exp|log|pow|sqrt|cbrt|sin|cos|tan|asin|acos|atan2?)$/;

/** `previous.gust`, also inside parentheses or a cast. A tick count is no quantity. */
const priorState = (node: ts.Node): boolean =>
	ts.isParenthesizedExpression(node) || ts.isAsExpression(node)
		? priorState(node.expression)
		: ts.isPropertyAccessExpression(node) &&
			ts.isIdentifier(node.expression) &&
			/^(previous|prior)$/.test(node.expression.text) &&
			node.name.text !== "tick";
const hour = (node: ts.Node) =>
	ts.isNumericLiteral(node) && [3600, 3600000].includes(Number(node.text));

export function hostPhysics(source: string, strict = true) {
	// A page that composes a world may move a camera or a pose with sin and cos.
	const response = source.includes("@snapfzz/physz/application.js")
		? /^(exp|log|pow|sqrt|cbrt)$/
		: /^$/;
	const file = ts.createSourceFile("x.ts", source, ts.ScriptTarget.Latest);
	const found: string[] = [];
	const admitted = new Set<string>();
	function note(node: ts.Node, why: string) {
		const { line } = file.getLineAndCharacterOfPosition(node.getStart(file));
		const text = node.getText(file).replace(/\s+/g, " ").slice(0, 70);
		const reason = /\/\/ host input: (.+)$/.exec(
			source.split("\n")[line - 1] ?? "",
		);
		if (reason) admitted.add(`${line + 1}: ${reason[1]}`);
		else found.push(`${line + 1}: ${why}: ${text}`);
	}
	const quantity = (node: ts.Node): boolean =>
		ts.isIdentifier(node)
			? unit.test(node.text)
			: ts.isPropertyAccessExpression(node)
				? unit.test(node.name.text)
				: (ts.isParenthesizedExpression(node) ||
						ts.isNonNullExpression(node) ||
						ts.isPrefixUnaryExpression(node)) &&
					quantity(
						ts.isPrefixUnaryExpression(node) ? node.operand : node.expression,
					);
	const isText = (node: ts.Node): boolean =>
		ts.isStringLiteralLike(node) ||
		ts.isTemplateExpression(node) ||
		(ts.isBinaryExpression(node) && (isText(node.left) || isText(node.right)));
	(function visit(node: ts.Node) {
		if (
			ts.isBinaryExpression(node) &&
			arithmetic.has(node.operatorToken.kind) &&
			!isText(node) &&
			(strict
				? quantity(node.left) || quantity(node.right)
				: quantity(node.left) && quantity(node.right))
		)
			note(node, "arithmetic on a quantity");
		if (ts.isBinaryExpression(node) && arithmetic.has(node.operatorToken.kind))
			for (const side of [node.left, node.right]) {
				if (hour(side)) note(node, "rate conversion");
				if (priorState(side)) note(node, "state computed by the host");
			}
		if (
			ts.isPropertyAccessExpression(node) &&
			node.expression.getText(file) === "Math" &&
			(strict ? transcendental : response).test(node.name.text)
		)
			note(node, "transcendental math");
		if (ts.isNumericLiteral(node) && constants.has(Number(node.text)))
			note(node, "physical constant");
		ts.forEachChild(node, visit);
	})(file);
	for (const line of admitted) console.log("host input", line);
	return found;
}

// The gate must see each way physics has slipped into a host before.
for (const bad of [
	"const surfaceM = bedM + volumeM3 / areaM2;",
	"const rain = (rainMm * areaM2) / 1000;",
	"total.rechargeM3 += rechargeM3;",
	"const vx = speed * Math.cos(angle);",
	"const shot = { gravity: 9.81 };",
	"const depth = input.rain / hz / 3600;",
	"update: ({ previous }) => Math.max(0, (previous.gust as number) - 1);",
])
	assert(hostPhysics(bad).length, "Gate missed " + bad);
for (const good of [
	"data[9 + i * 4] = s.radiusM;",
	'label.textContent = areaM2 + " m²";',
	"solve(new Float64Array([areaM2, rainMm]));",
])
	assert.deepEqual(hostPhysics(good), [], good);

const failures: string[] = [];
function scan(dir: string, test: (source: string, name: string) => string[]) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory() && entry.name !== "node_modules") scan(path, test);
		else if (entry.isFile())
			for (const hit of test(readFileSync(path, "utf8"), entry.name))
				failures.push(path + ":" + hit);
	}
}
scan("packages/sdk", (text, name) =>
	name.endsWith(".ts") ? hostPhysics(text) : [],
);
// A page converts one quantity to millimetres or pixels. Combining two is physics.
scan("packages/playground", (text, name) =>
	name.endsWith(".ts") && !name.startsWith("bake")
		? hostPhysics(text, false)
		: [],
);
const native =
	/\b(Mathf?\.(Exp|Log|Pow|Sqrt|Sin|Cos|Tan|Atan2?)|(std::)?(exp|log|pow|sqrt|sin|cos|tan|atan2?|hypot)|FMath::\w+)\s*\(|\b9\.8\d*/;
for (const dir of ["packages/unity", "packages/godot", "packages/unreal"])
	scan(dir, (text, name) =>
		/\.(cs|cpp|h)$/.test(name)
			? text
					.split("\n")
					.flatMap((line, i) =>
						native.test(line) ? [`${i + 1}: host math: ${line.trim()}`] : [],
					)
			: [],
	);
assert.equal(
	failures.length,
	0,
	"Physics outside Rust (ADR-005). Move it to packages/core or packages/thermal:\n" +
		failures.join("\n"),
);
console.log("Hosts contain no physics arithmetic");
