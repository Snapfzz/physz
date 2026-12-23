// ADR-005 gate: hosts pack inputs and show results, Rust computes physics.
// Fails on arithmetic over quantities named with a unit, on transcendental
// math and on physical constants in the SDK, playground and engine adapters.
// Also on a value given to a name with another unit, on hour to second conversions and on a provider that computes its next
// state from the previous one. Both once hid a whole environment in a page.
// `// host input: <reason>` on the previous line admits one line that builds an
// input or checks a declaration. Every admission is printed for review.
// A page may combine lengths to draw, and format a value for a label. Any other
// quantity that it combines, scales or squares is physics. In shader strings it
// rejects free fall, known constants and radiation from a temperature.
// shortcut: quantities named without a unit and clock seconds pass, and so do
// other laws in a shader. Review those by eye.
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
/** Carries more than a length, or a plain mass as in `pot.kg`. */
const heavy =
	/([a-z0-9](M3|Kg|KgM[23]|Mps2?|Radps|K|J|N|Ns|Pa|W|MmPerHour|PerS|KgPerS)|^kg)$/;
/** Free fall, Wien's law and gravity, as they look in GLSL. */
const shader =
	/\b(4\.9\d*|9\.8\d*)\s*\*|\b(\w*(?:age|time)|t)\s*\*\s*\2\b|kelvin|\b(23587|26160|30942)\b/i;
/** `(1000 * x).toFixed(1)` and `Math.round(x * 1000)` only change a unit for a label. */
const label = (node: ts.Node): boolean =>
	ts.isParenthesizedExpression(node.parent)
		? label(node.parent)
		: (ts.isPropertyAccessExpression(node.parent) &&
				node.parent.name.text === "toFixed") ||
			(ts.isCallExpression(node.parent) &&
				node.parent.expression.getText() === "Math.round");
const hour = (node: ts.Node) =>
	ts.isNumericLiteral(node) && [3600, 3600000].includes(Number(node.text));

export function hostPhysics(source: string, strict = true, path = "x.ts") {
	// A page that composes a world may move a camera or a pose with sin and cos.
	const response = source.includes("@snapfzz/physz/application.js")
		? /^(exp|log|pow|sqrt|cbrt)$/
		: /^$/;
	const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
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
	const name = (node: ts.Node): string =>
		ts.isIdentifier(node)
			? node.text
			: ts.isPropertyAccessExpression(node)
				? node.name.text
				: ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node)
					? name(node.expression)
					: "";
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
				: (quantity(node.left) && quantity(node.right)) ||
					((heavy.test(name(node.left)) || heavy.test(name(node.right))) &&
						!label(node)) ||
					(node.operatorToken.kind === K.AsteriskAsteriskToken &&
						quantity(node.left)))
		)
			note(node, "arithmetic on a quantity");
		if (ts.isBinaryExpression(node) && arithmetic.has(node.operatorToken.kind))
			for (const side of [node.left, node.right]) {
				if (hour(side)) note(node, "rate conversion");
				if (priorState(side)) note(node, "state computed by the host");
			}
		// `rainKg: now.rainKgM2` once gave a cloth the rain of one square metre.
		if (ts.isPropertyAssignment(node)) {
			const [to, from] = [node.name.getText(file), name(node.initializer)].map(
				(text) => unit.exec(text)?.[1],
			);
			if (to && from && to !== from) note(node, "unit changed");
		}
		if (
			ts.isPropertyAccessExpression(node) &&
			node.expression.getText(file) === "Math" &&
			(strict ? transcendental : response).test(node.name.text)
		)
			note(node, "transcendental math");
		if (
			(ts.isStringLiteralLike(node) ||
				ts.isTemplateHead(node) ||
				ts.isTemplateMiddleOrTemplateTail(node)) &&
			shader.test(node.text)
		)
			note(node, "physics in a shader: " + shader.exec(node.text)![0]);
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
// Pages may draw with lengths, but these slipped into one.
for (const bad of [
	"const heat = fire.releasedW * efficiency;",
	"const dry = { releasedW: 1 }; const potW = heat / share, x = potW / share;",
	"const areaM2 = Math.PI * bedRadiusM ** 2;",
	"const waterM3 = kg / 1000;",
	"const drenched = smoothstep(s.wetKg / s.dryKg, 1, 1.5);",
	"const exposure = { rainKg: now.rainKgM2, heatJ: 0 };",
	"const glsl = `vec2 c=v*age-vec2(0.,4.9*age*age);`;",
	"const glsl = `vec3 glow(float kelvin){return exp(a-b/kelvin);}`;",
])
	assert(hostPhysics(bad, false).length, "Gate missed " + bad);
for (const good of [
	'text("mass", (1000 * s.wetKg).toFixed(1) + " g");',
	"mesh.position.x = origin.x + radiusM;",
	"const glsl = `float r=time*.3;`;",
])
	assert.deepEqual(hostPhysics(good, false), [], good);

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
	/\.tsx?$/.test(name) ? hostPhysics(text, true, name) : [],
);
scan("packages/playground", (text, name) =>
	/\.tsx?$/.test(name) && !name.startsWith("bake")
		? hostPhysics(text, false, name)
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
// The engine scenes show the same results. Their scripts pose and their shaders
// draw, so only free fall, known constants and thermal radiation are rejected.
export const scenePhysics = (text: string) =>
	text
		.split("\n")
		.flatMap((line, i, lines) =>
			(shader.test(line) || /\b(9\.8\d*|7\.26|273\.15|334000)\b/.test(line)) &&
			!/^\s*(#|\/\/) host input: ./.test(lines[i - 1] ?? "")
				? [`${i + 1}: physics in a scene: ${line.trim()}`]
				: [],
		);
assert(scenePhysics("vec3 glow(float kelvin) {").length);
assert(scenePhysics("shot.aim([9.81, 1])").length);
assert.deepEqual(scenePhysics("# host input: gravity\nconst G := 9.81"), []);
for (const dir of ["benchmarks/godot/scene", "benchmarks/unity/scene"])
	scan(dir, (text, name) =>
		/\.(gd(shader(inc)?)?|cs|shader|hlsl)$/.test(name)
			? scenePhysics(text)
			: [],
	);
assert.equal(
	failures.length,
	0,
	"Physics outside Rust (ADR-005). Move it to packages/core or packages/thermal:\n" +
		failures.join("\n"),
);
console.log("Hosts contain no physics arithmetic");
