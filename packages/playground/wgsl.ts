// Translates the GLSL ES 3.0 of the scenes, and of three.js, to WGSL. Browsers
// without WebGPU run the same GLSL as it stands, so each shader is written once.
// Only what is reachable from `main` is translated. Anything it does not know
// throws with the name of it: a wrong picture would be worse.

/** How a picture is read: filtered, or by texel when it holds depth. */
export type Kind = "filtered" | "depth" | "depths";
export type Binding = { name: string; type: string };
export type Stage = {
	code: string;
	uniforms: Map<string, string>;
	textures: Map<string, { type: string; kind: Kind }>;
	attributes: Map<string, string>;
	varyings: Map<string, string>;
	structs: Map<string, Field[]>;
};
export type Field = { name: string; type: string };
type Token = { text: string; name: boolean };
/** A piece of WGSL and its GLSL type. A sampler carries the name of its texture. */
type Value = { s: string; t: string; own?: boolean };
type Parameter = Field & { out: boolean };
type Routine = {
	name: string;
	type: string;
	params: Parameter[];
	body: [number, number];
	made?: boolean;
};
type Macro = { params?: string[]; body: Token[] };

const lexer =
	/\s+|(0[xX][\da-fA-F]+[uU]?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fFuU]?)|([A-Za-z_]\w*)|(<<=|>>=|<=|>=|==|!=|&&|\|\||\^\^|\+\+|--|[-+*/%&|^]=|<<|>>|[-+*/%<>=!~&|^?:;,.(){}[\]#])/y;
function lex(text: string) {
	const out: Token[] = [];
	lexer.lastIndex = 0;
	while (lexer.lastIndex < text.length) {
		const from = lexer.lastIndex;
		const found = lexer.exec(text);
		if (!found) throw Error(`GLSL: cannot read ${text.slice(from, from + 40)}`);
		const [, number, name, mark] = found;
		if (number ?? name ?? mark)
			out.push({ text: (number ?? name ?? mark)!, name: !!name });
	}
	return out;
}

/** Comments, #define, #if. */
function preprocess(source: string) {
	const macros = new Map<string, Macro>();
	const out: Token[] = [];
	const text = source
		.replace(/\/\*[\s\S]*?\*\//g, " ")
		.replace(/\/\/.*/g, "")
		.replace(/\\\n/g, " ");

	const expand = (tokens: Token[], hidden: string[] = []): Token[] => {
		const done: Token[] = [];
		for (let i = 0; i < tokens.length; i++) {
			const token = tokens[i];
			const macro = token.name && macros.get(token.text);
			if (
				!macro ||
				hidden.includes(token.text) ||
				(macro.params && tokens[i + 1]?.text !== "(")
			) {
				done.push(token);
				continue;
			}
			let body = macro.body;
			if (macro.params) {
				const args: Token[][] = [[]];
				let depth = 1;
				for (i += 2; ; i++) {
					const { text } = tokens[i];
					if (text === "(" || text === "[") depth++;
					if (text === ")" || text === "]") depth--;
					if (!depth) break;
					if (text === "," && depth === 1) args.push([]);
					else args.at(-1)!.push(tokens[i]);
				}
				const { params } = macro;
				const given = args.map((arg) => expand(arg, hidden));
				body = body.flatMap((t) => {
					const k = t.name ? params.indexOf(t.text) : -1;
					return k < 0 ? [t] : given[k];
				});
			}
			done.push(...expand(body, [...hidden, token.text]));
		}
		return done;
	};
	const truth = (line: string) => {
		const tokens = expand(
			lex(
				line.replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (_, name) =>
					macros.has(name) ? "1" : "0",
				),
			),
		);
		let at = 0;
		const unary = (): number => {
			const { text, name } = tokens[at++];
			if (text === "!") return +!unary();
			if (text === "-") return -unary();
			if (text === "(") {
				const v = level(0);
				at++;
				return v;
			}
			return name ? 0 : Number.parseFloat(text);
		};
		const level = (least: number): number => {
			let v = unary();
			for (;;) {
				const mark = tokens[at]?.text;
				const rank = ranks[mark] ?? -1;
				if (rank < 0 || rank < least) return v;
				at++;
				const w = level(rank + 1);
				if (mark === "||") v = +(v || w);
				else if (mark === "&&") v = +(v && w);
				else if (mark === "==") v = +(v === w);
				else if (mark === "!=") v = +(v !== w);
				else if (mark === "<") v = +(v < w);
				else if (mark === ">") v = +(v > w);
				else if (mark === "<=") v = +(v <= w);
				else if (mark === ">=") v = +(v >= w);
				else if (mark === "+") v += w;
				else if (mark === "-") v -= w;
				else if (mark === "*") v *= w;
				else throw Error(`GLSL: ${mark} in #if`);
			}
		};
		return !!level(0);
	};

	// Of each open #if: whether this part counts, and whether one already did.
	const open: { on: boolean; had: boolean; around: boolean }[] = [];
	let on = true;
	let lines: string[] = [];
	const flush = () => {
		for (const token of expand(lex(lines.join("\n")))) out.push(token);
		lines = [];
	};
	for (const line of text.split("\n")) {
		const found = /^\s*#\s*(\w+)\s*(.*)$/.exec(line);
		if (!found) {
			if (on) lines.push(line);
			continue;
		}
		if (on) flush();
		const [, word, rest] = found;
		const last = open.at(-1);
		if (word === "if" || word === "ifdef" || word === "ifndef") {
			const yes: boolean =
				on &&
				(word === "if"
					? truth(rest)
					: macros.has(rest.trim()) === (word === "ifdef"));
			open.push({ on: yes, had: yes, around: on });
			on = yes;
		} else if (word === "elif" || word === "else") {
			last!.on = last!.around && !last!.had && (word === "else" || truth(rest));
			last!.had ||= last!.on;
			on = last!.on;
		} else if (word === "endif") on = open.pop()!.around;
		else if (!on) continue;
		else if (word === "define") {
			const [, name, , params, body] = /^(\w+)(\(([^)]*)\))?\s*(.*)$/.exec(
				rest,
			)!;
			macros.set(name, {
				params: params?.split(",").map((p) => p.trim()),
				body: lex(body),
			});
		} else if (word === "undef") macros.delete(rest.trim());
	}
	flush();
	return out;
}

const ranks: Record<string, number> = Object.fromEntries(
	[
		["||"],
		["^^"],
		["&&"],
		["|"],
		["^"],
		["&"],
		["==", "!="],
		["<", ">", "<=", ">="],
		["<<", ">>"],
		["+", "-"],
		["*", "/", "%"],
	].flatMap((marks, rank) => marks.map((mark) => [mark, rank])),
);

const heads: Record<string, string> = {
	float: "",
	int: "i",
	uint: "u",
	bool: "b",
};
const scalars: Record<string, string> = {
	"": "float",
	i: "int",
	u: "uint",
	b: "bool",
};
const names: Record<string, string> = {
	float: "f32",
	int: "i32",
	uint: "u32",
	bool: "bool",
	void: "void",
};
/** The scalar inside a scalar or vector, and how many there are. */
function shape(type: string) {
	if (type in heads) return { of: type, n: 1 };
	const found = /^([iub]?)vec([234])$/.exec(type);
	return found ? { of: scalars[found[1]], n: +found[2] } : undefined;
}
const vector = (of: string, n: number) =>
	n === 1 ? of : `${heads[of]}vec${n}`;
const matrix = (type: string) => {
	const found = /^mat([234])(?:x([234]))?$/.exec(type);
	return found
		? { columns: +found[1], rows: +(found[2] ?? found[1]) }
		: undefined;
};
const list = (type: string) => {
	const found = /^(.*)\[(\d+)\]$/.exec(type);
	return found ? { of: found[1], n: +found[2] } : undefined;
};
export const wgslType = (type: string): string => {
	const many = list(type);
	if (many) return `array<${wgslType(many.of)},${many.n}>`;
	const m = matrix(type);
	if (m) return `mat${m.columns}x${m.rows}<f32>`;
	const v = shape(type);
	if (v) return v.n === 1 ? names[v.of] : `vec${v.n}<${names[v.of]}>`;
	return names[type] ?? `z${type}`;
};

// Same name and meaning in both languages. Each scalar argument spreads.
const same = new Set(
	"sin cos tan asin acos sinh cosh tanh pow exp log exp2 log2 sqrt abs sign floor trunc round ceil fract min max clamp step length distance dot cross normalize reflect transpose determinant any all fwidth radians degrees".split(
		" ",
	),
);
const single = new Set(["length", "distance", "dot", "determinant"]);
const compares: Record<string, string> = {
	lessThan: "<",
	lessThanEqual: "<=",
	greaterThan: ">",
	greaterThanEqual: ">=",
	equal: "==",
	notEqual: "!=",
};
const qualifiers = new Set(
	"const highp mediump lowp flat smooth centroid invariant precise in".split(
		" ",
	),
);

export function translate(
	source: string,
	stage: "vertex" | "fragment",
	/** The GLSL type of an attribute in its buffer, or nothing if it is missing. */
	attribute: (name: string) => string | undefined,
	kind: (name: string) => Kind,
): Stage {
	const tokens = preprocess(source);
	const structs = new Map<string, Field[]>();
	const routines = new Map<string, Routine[]>();
	/** Of the file: what each name is and how WGSL reaches it. */
	const globals = new Map<string, { type: string; use: () => string }>();
	const uniforms = new Map<string, string>();
	const textures: Stage["textures"] = new Map();
	const attributes = new Map<string, string>();
	const varyings = new Map<string, string>();
	const helpers = new Map<string, string>();
	const pieces: string[] = [];
	let at = 0;
	let serial = 0;
	let scopes: Map<string, { type: string; s: string }>[] = [];
	/** Code that must run before, and after, the statement at hand. */
	let before: string[] = [];
	let after: string[] = [];
	let returns = "void";

	const peek = (ahead = 0) => tokens[at + ahead]?.text;
	const take = (want?: string) => {
		const token = tokens[at++];
		if (!token || (want && token.text !== want)) {
			const near = tokens
				.slice(Math.max(0, at - 14), at + 6)
				.map((t) => t.text)
				.join(" ");
			throw Error(`GLSL: expected ${want}, near: ${near}`);
		}
		return token.text;
	};
	const has = (text: string) => peek() === text && !!++at;
	const isType = (text = "") =>
		!!shape(text) ||
		!!matrix(text) ||
		text === "void" ||
		structs.has(text) ||
		/^sampler/.test(text);
	const help = (name: string, code: string) => {
		helpers.set(name, code);
		return name;
	};
	const temporary = () => `t${serial++}`;

	// ---- Expressions
	const cast = (v: Value, of: string): Value => {
		const from = shape(v.t)!;
		if (from.of === of) return v;
		const t = vector(of, from.n);
		return { s: `${wgslType(t)}(${v.s})`, t };
	};
	const spread = (v: Value, n: number): Value => {
		const from = shape(v.t);
		if (!from || from.n === n) return v;
		const t = vector(from.of, n);
		return { s: `${wgslType(t)}(${v.s})`, t };
	};
	const field = (v: Value, name: string): Value => {
		const from = shape(v.t);
		if (from) {
			const s = name.replace(/[rgbastpq]/g, (c) =>
				"rgbastpq".includes(c) ? "xyzwxyzw"["rgbastpq".indexOf(c)] : c,
			);
			if (!/^[xyzw]+$/.test(s)) throw Error(`GLSL: .${name} of ${v.t}`);
			return { s: `${v.s}.${s}`, t: vector(from.of, s.length) };
		}
		const found = structs.get(v.t)?.find((f) => f.name === name);
		if (!found) throw Error(`GLSL: .${name} of ${v.t}`);
		return { s: `${v.s}.z${name}`, t: found.type };
	};
	const binary = (mark: string, a: Value, b: Value): Value => {
		if (mark === "&&" || mark === "||")
			return { s: `(${a.s}${mark}${b.s})`, t: "bool" };
		if (mark === "^^") return { s: `(${a.s}!=${b.s})`, t: "bool" };
		const [va, vb] = [shape(a.t), shape(b.t)];
		if (mark === "==" || mark === "!=") {
			const s = `(${a.s}${mark}${b.s})`;
			const all = mark === "==" ? "all" : "any";
			return { s: va && va.n > 1 ? `${all}${s}` : s, t: "bool" };
		}
		if ("<>".includes(mark[0]) && mark !== "<<" && mark !== ">>")
			return { s: `(${a.s}${mark}${b.s})`, t: "bool" };
		if (mark === "<<" || mark === ">>")
			return { s: `(${a.s}${mark}${cast(b, "uint").s})`, t: a.t };
		const [ma, mb] = [matrix(a.t), matrix(b.t)];
		if (ma && mark === "/") return { s: `(${a.s}*(1f/${b.s}))`, t: a.t };
		const s = `(${a.s}${mark}${b.s})`;
		if (mark === "*" && ma && vb && vb.n > 1)
			return { s, t: vector("float", ma.rows) };
		if (mark === "*" && mb && va && va.n > 1)
			return { s, t: vector("float", mb.columns) };
		if (ma || mb) return { s, t: ma ? a.t : b.t };
		if (!va || !vb || va.of !== vb.of)
			throw Error(`GLSL: ${a.t} ${mark} ${b.t}`);
		return { s, t: va.n > 1 ? a.t : b.t };
	};
	const args = () => {
		const out: Value[] = [];
		take("(");
		if (peek() === "void" && peek(1) === ")") at++;
		while (!has(")")) {
			out.push(expression());
			if (peek() !== ")") take(",");
		}
		return out;
	};
	const construct = (type: string, given: Value[]): Value => {
		const many = list(type);
		if (many || structs.has(type))
			return {
				s: `${wgslType(type)}(${given.map((v) => v.s).join(",")})`,
				t: type,
			};
		const m = matrix(type);
		if (m) {
			const [first] = given;
			const from = matrix(first.t);
			if (from || given.length === 1) {
				const hold = temporary();
				before.push(`let ${hold}=${first.s};`);
				const columns = Array.from({ length: m.columns }, (_, c) => {
					const cells = Array.from({ length: m.rows }, (_, r) => {
						if (!from) return c === r ? hold : "0f";
						if (c < from.columns && r < from.rows) return `${hold}[${c}][${r}]`;
						return c === r ? "1f" : "0f";
					});
					return `vec${m.rows}<f32>(${cells.join(",")})`;
				});
				return { s: `${wgslType(type)}(${columns.join(",")})`, t: type };
			}
			return {
				s: `${wgslType(type)}(${given.map((v) => cast(v, "float").s).join(",")})`,
				t: type,
			};
		}
		const { of, n } = shape(type)!;
		if (given.length === 1) {
			const [v] = given;
			const from = shape(v.t)!;
			if (n === 1)
				return {
					s: `${names[of]}(${from.n > 1 ? `${v.s}.x` : v.s})`,
					t: type,
				};
			const cut = from.n > n ? field(v, "xyzw".slice(0, n)) : v;
			return { s: `${wgslType(type)}(${cut.s})`, t: type };
		}
		let left = n;
		const parts = given.map((v) => {
			const own = shape(v.t)!.n;
			const cut = own > left ? field(v, "xyzw".slice(0, left)) : v;
			left -= Math.min(own, left);
			return cast(cut, of).s;
		});
		return { s: `${wgslType(type)}(${parts.join(",")})`, t: type };
	};
	/** `texture` and its kin. A sampler is the name of its texture. */
	const sampling = (name: string, given: Value[]): Value => {
		const [{ s: map, t: type }, where, extra, more] = given;
		const solid = type === "sampler3D";
		const kindOf = textures.get(map)?.kind ?? "filtered";
		const s = `s_${map}`,
			t = `t_${map}`;
		if (name === "textureSize") {
			const level = kindOf === "depths" ? "" : `,${where.s}`;
			const n = solid ? 3 : 2;
			return {
				s: `vec${n}<i32>(textureDimensions(${t}${level}))`,
				t: `ivec${n}`,
			};
		}
		if (kindOf !== "filtered") {
			const level = kindOf === "depths" ? "" : ",0";
			const cell =
				name === "texelFetch"
					? where.s
					: `texel(${where.s},textureDimensions(${t}${level}))`;
			help(
				"texel",
				"fn texel(at:vec2<f32>,size:vec2<u32>)->vec2<i32>{return clamp(vec2<i32>(floor(at*vec2<f32>(size))),vec2<i32>(0),vec2<i32>(size)-1);}",
			);
			return {
				s: `vec4<f32>(textureLoad(${t},${cell},0),0f,0f,1f)`,
				t: "vec4",
			};
		}
		const call = (kind: string, ...rest: string[]) => ({
			s: `textureSample${kind}(${[t, s, where.s, ...rest].join(",")})`,
			t: "vec4",
		});
		if (name === "texelFetch")
			return { s: `textureLoad(${t},${where.s},${extra.s})`, t: "vec4" };
		if (name === "textureLod") return call("Level", extra.s);
		if (name === "textureGrad") return call("Grad", extra.s, more.s);
		if (stage === "vertex") return call("Level", "0f");
		return extra ? call("Bias", extra.s) : call("");
	};
	const invoke = (name: string, given: Value[]): Value => {
		const typed = given.map((v) => v.t).join();
		const known = routines.get(name);
		if (known) {
			const found = known.find(
				(r) => r.params.map((p) => p.type).join() === typed,
			);
			if (!found) throw Error(`GLSL: no ${name}(${typed})`);
			const made = make(found);
			const late: string[] = [];
			const passed = found.params.map((p, i) => {
				if (p.type.startsWith("sampler"))
					return `t_${given[i].s},s_${given[i].s}`;
				if (!p.out) return given[i].s;
				const hold = temporary();
				before.push(`var ${hold}=${given[i].s};`);
				late.push(assign(given[i], { s: hold, t: p.type }));
				return `&${hold}`;
			});
			const call = `${made}(${passed.join(",")})`;
			if (!late.length) return { s: call, t: found.type };
			if (found.type === "void") {
				before.push(`${call};`, ...late);
				return { s: "", t: "void" };
			}
			const result = temporary();
			before.push(`let ${result}=${call};`, ...late);
			return { s: result, t: found.type };
		}
		if (/^(texture|texelFetch)/.test(name)) return sampling(name, given);
		const n = Math.max(...given.map((v) => shape(v.t)?.n ?? 1));
		const wide = given.map((v) => spread(v, n));
		const words = wide.map((v) => v.s).join(",");
		const [a, b, c] = wide;
		const type = a?.t;
		if (same.has(name)) {
			const t = single.has(name)
				? "float"
				: name === "any" || name === "all"
					? "bool"
					: type;
			return { s: `${name}(${words})`, t };
		}
		if (name in compares)
			return { s: `(${a.s}${compares[name]}${b.s})`, t: vector("bool", n) };
		if (name === "not") return { s: `(!${a.s})`, t: type };
		if (name === "inversesqrt") return { s: `inverseSqrt(${a.s})`, t: type };
		if (name === "faceforward") return { s: `faceForward(${words})`, t: type };
		if (name === "refract")
			return {
				s: `refract(${a.s},${b.s},${given[2].s})`,
				t: type,
			};
		if (name === "atan")
			return { s: b ? `atan2(${words})` : `atan(${a.s})`, t: type };
		if (name === "dFdx") return { s: `dpdx(${a.s})`, t: type };
		if (name === "dFdy") return { s: `(dpdy(${a.s})*rising)`, t: type };
		if (name === "mix")
			return shape(c.t)!.of === "bool"
				? { s: `select(${words})`, t: type }
				: { s: `mix(${words})`, t: type };
		const w = type && wgslType(type);
		const own = `${name}_${type}`;
		if (name === "mod")
			return {
				s: `${help(own, `fn ${own}(x:${w},y:${w})->${w}{return x-y*floor(x/y);}`)}(${words})`,
				t: type,
			};
		// The scenes also call it with the edges the other way round.
		if (name === "smoothstep")
			return {
				// host input: what the word means in GLSL.
				s: `${help(own, `fn ${own}(a:${w},b:${w},x:${w})->${w}{let t=clamp((x-a)/(b-a),${w}(0f),${w}(1f));return t*t*(3f-2f*t);}`)}(${words})`,
				t: type,
			};
		if (name === "modf") {
			before.push(assign(given[1], { s: `trunc(${a.s})`, t: type }));
			return { s: `(${a.s}-trunc(${a.s}))`, t: type };
		}
		if (name === "isnan")
			return { s: `(${a.s}!=${a.s})`, t: vector("bool", n) };
		if (name === "isinf")
			return { s: `(abs(${a.s})>${w}(3.4e38f))`, t: vector("bool", n) };
		if (name === "matrixCompMult" || name === "outerProduct" || !name)
			throw Error(`GLSL: ${name}`);
		throw Error(`GLSL: unknown function ${name}(${typed})`);
	};
	const look = (name: string): Value => {
		for (let i = scopes.length - 1; i >= 0; i--) {
			const found = scopes[i].get(name);
			if (found) return { s: found.s, t: found.type };
		}
		const found = globals.get(name);
		if (!found) throw Error(`GLSL: unknown name ${name}`);
		return { s: found.use(), t: found.type };
	};
	const primary = (): Value => {
		const { text, name } = tokens[at];
		if (text === "(") {
			at++;
			const v = commas();
			take(")");
			return { ...v, s: `(${v.s})` };
		}
		if (!name) {
			at++;
			if (/^(0x|\d+u?$)/i.test(text)) {
				const whole = /u$/i.test(text);
				return {
					s: whole ? text.toLowerCase() : `${text}i`,
					t: whole ? "uint" : "int",
				};
			}
			if (!/^[\d.]/.test(text)) take("a value");
			return { s: `${text.replace(/f$/i, "")}f`, t: "float" };
		}
		if (text === "true" || text === "false") {
			at++;
			return { s: text, t: "bool" };
		}
		if (isType(text)) {
			at++;
			let type = text;
			if (has("[")) {
				const size = peek() === "]" ? 0 : constant();
				take("]");
				const given = args();
				type = `${type}[${size || given.length}]`;
				return construct(type, given);
			}
			return construct(type, args());
		}
		if (peek(1) === "(") {
			at++;
			return invoke(text, args());
		}
		at++;
		return look(text);
	};
	const postfix = (): Value => {
		let v = primary();
		for (;;) {
			if (has(".")) {
				const name = take();
				if (name === "length") {
					args();
					v = { s: `${list(v.t)!.n}i`, t: "int" };
				} else v = field(v, name);
			} else if (has("[")) {
				const where = commas();
				take("]");
				const many = list(v.t);
				if (many?.of.startsWith("sampler")) {
					const cell = where.s.match(/\d+/)![0];
					v = sampler(`${v.s}_${cell}`, many.of);
					continue;
				}
				const m = matrix(v.t);
				const t = many ? many.of : m ? vector("float", m.rows) : shape(v.t)!.of;
				// Uniform arrays keep each number in a slot of four.
				const slot =
					many && v.s.startsWith("u.") && (shape(many.of)?.n ?? 4) < 3
						? `.${"xy".slice(0, shape(many.of)!.n)}`
						: "";
				v = { s: `${v.s}[${where.s}]${slot}`, t };
			} else if (peek() === "++" || peek() === "--") {
				const mark = take();
				const hold = temporary();
				before.push(`let ${hold}=${v.s};`, `${v.s}${mark};`);
				v = { s: hold, t: v.t };
			} else return v;
		}
	};
	const unary = (): Value => {
		const mark = peek();
		if (mark === "+") {
			at++;
			return unary();
		}
		if (mark === "-" || mark === "!" || mark === "~") {
			at++;
			const v = unary();
			return { s: `(${mark}${v.s})`, t: v.t };
		}
		if (mark === "++" || mark === "--") {
			at++;
			const v = unary();
			before.push(`${v.s}${mark};`);
			return v;
		}
		return postfix();
	};
	const level = (least: number): Value => {
		let v = unary();
		for (;;) {
			const mark = peek();
			const rank = ranks[mark] ?? -1;
			if (rank < least || rank < 0) return v;
			at++;
			v = binary(mark, v, level(rank + 1));
		}
	};
	const assign = (into: Value, v: Value) => {
		const found = /^(.*)\.([xyzw]{2,4})$/.exec(into.s);
		if (!found) return `${into.s}=${v.s};`;
		// WGSL writes one component at a time.
		const hold = temporary();
		return `let ${hold}=${v.s};${[...found[2]]
			.map((c, i) => `${found[1]}.${c}=${hold}.${"xyzw"[i]};`)
			.join("")}`;
	};
	const expression = (): Value => {
		const v = level(0);
		if (has("?")) {
			const held = before;
			before = [];
			const yes = expression();
			const first = before;
			take(":");
			before = [];
			const no = expression();
			const second = before;
			before = held;
			if (!first.length && !second.length && shape(yes.t))
				return {
					s: `select(${no.s},${yes.s},${v.s})`,
					t: yes.t,
				};
			const hold = temporary();
			before.push(
				`var ${hold}:${wgslType(yes.t)};if(${v.s}){${first.join("")}${hold}=${yes.s};}else{${second.join("")}${hold}=${no.s};}`,
			);
			return { s: hold, t: yes.t };
		}
		const mark = peek();
		if (mark === "=" || (/^(<<|>>|[-+*/%&|^])=$/.test(mark) && mark)) {
			at++;
			let right = expression();
			if (mark !== "=") right = binary(mark.slice(0, -1), v, right);
			before.push(assign(v, right));
		}
		return v;
	};
	const commas = (): Value => {
		let v = expression();
		while (has(",")) v = expression();
		return v;
	};
	/** A whole number that is known now: the size of an array. */
	const constant = () => {
		const { s } = expression();
		const plain = s.replace(/(\d)i\b/g, "$1").replace(/[()]/g, "");
		const [first, ...rest] = plain.split(/([-+*])/);
		let v = +first;
		for (let i = 0; i < rest.length; i += 2)
			v =
				rest[i] === "+"
					? v + +rest[i + 1]
					: rest[i] === "-"
						? v - +rest[i + 1]
						: v * +rest[i + 1];
		if (!Number.isInteger(v)) throw Error(`GLSL: size ${s}`);
		return v;
	};
	const sampler = (name: string, type: string): Value => {
		textures.set(name, { type, kind: kind(name) });
		return { s: name, t: type };
	};

	// ---- Statements
	/** Runs `read` and returns what it hoisted, its value, and what follows. */
	const statement = (read: () => string) => {
		const [held, late] = [before, after];
		before = [];
		after = [];
		const s = read();
		const out = before.join("") + s + after.join("");
		before = held;
		after = late;
		return out;
	};
	const size = (type: string) => {
		if (!has("[")) return type;
		const n = peek() === "]" ? 0 : constant();
		take("]");
		return `${type}[${n}]`;
	};
	const declare = () => {
		while (qualifiers.has(peek())) at++;
		const base = size(take());
		let out = "";
		do {
			out += statement(() => {
				const name = take();
				let type = size(base);
				let given: Value | undefined;
				if (has("=")) {
					given = expression();
					if (type.endsWith("[0]")) type = given.t;
				}
				const s = `z${name}`;
				scopes.at(-1)!.set(name, { type, s });
				return `var ${s}:${wgslType(type)}${given ? `=${given.s}` : ""};`;
			});
		} while (has(","));
		take(";");
		return out;
	};
	const declares = () =>
		qualifiers.has(peek()) ||
		(isType(peek()) && tokens[at + 1]?.name) ||
		(isType(peek()) &&
			peek(1) === "[" &&
			peek(2) !== undefined &&
			!tokens[at + 1].name &&
			/^\w+$/.test(peek(4) ?? ""));
	const inside = (read: () => string) => {
		scopes.push(new Map());
		const out = read();
		scopes.pop();
		return out;
	};
	const block = (): string => {
		if (!has("{")) return `{${inside(run)}}`;
		return `{${inside(() => {
			let out = "";
			while (!has("}")) out += run();
			return out;
		})}}`;
	};
	const run = (): string => {
		const word = peek();
		if (word === "{") return block();
		if (has(";")) return "";
		if (declares()) return `${declare()}\n`;
		if (has("if"))
			return statement(() => {
				take("(");
				const { s } = commas();
				take(")");
				const yes = block();
				return `if(${s})${yes}${has("else") ? `else${block()}` : ""}`;
			});
		if (has("for"))
			return `{${inside(() => {
				take("(");
				const first = declares()
					? declare()
					: statement(() => {
							if (peek() !== ";") commas();
							take(";");
							return "";
						});
				const test = statement(() =>
					peek() === ";" ? "" : `if(!${commas().s}){break;}`,
				);
				take(";");
				const next = statement(() => {
					if (peek() !== ")") commas();
					return "";
				});
				take(")");
				return `${first}loop{${test}${block()}continuing{${next}}}`;
			})}}\n`;
		if (has("while")) {
			take("(");
			const test = statement(() => `if(!${commas().s}){break;}`);
			take(")");
			return `loop{${test}${block()}}`;
		}
		return `${statement(() => {
			let out = "";
			if (has("return")) {
				if (peek() === ";") out = "return;";
				else {
					const { s } = commas();
					out = `return ${s};`;
				}
			} else if (has("discard")) out = "discard;";
			else if (has("break")) out = "break;";
			else if (has("continue")) out = "continue;";
			else {
				const v = commas();
				// A call for its effect alone.
				if (/\)$/.test(v.s) && v.t === "void") out = `${v.s};`;
			}
			take(";");
			return out;
		})}\n`;
	};

	/** Translates a function when something first calls it. */
	const make = (routine: Routine) => {
		const { name, type, params, body } = routine;
		const made = `z${name}${params.map((p) => `_${p.type.replace(/\W/g, "_")}`).join("")}`;
		if (routine.made) return made;
		routine.made = true;
		const held = { at, scopes, before, after, returns };
		[at] = body;
		const mine = new Map<string, { type: string; s: string }>();
		scopes = [mine];
		before = [];
		after = [];
		returns = type;
		let first = "";
		const heads = params.map((p) => {
			const w = wgslType(p.type);
			if (p.type.startsWith("sampler")) {
				mine.set(p.name, { type: p.type, s: `p${p.name}` });
				const dimension = p.type === "sampler3D" ? "3d" : "2d";
				return `t_p${p.name}:texture_${dimension}<f32>,s_p${p.name}:sampler`;
			}
			if (p.out) {
				mine.set(p.name, { type: p.type, s: `(*p${p.name})` });
				return `p${p.name}:ptr<function,${w}>`;
			}
			mine.set(p.name, { type: p.type, s: `z${p.name}` });
			first += `var z${p.name}=p${p.name};`;
			return `p${p.name}:${w}`;
		});
		let code = "";
		while (at < body[1]) code += run();
		pieces.push(
			`fn ${made}(${heads.join(",")})${type === "void" ? "" : `->${wgslType(type)}`}{${first}\n${code}}`,
		);
		({ at, scopes, before, after, returns } = held);
		return made;
	};

	// ---- The file
	const past = (open: string, close: string) => {
		for (let depth = 1; depth; ) {
			const text = take();
			if (text === open) depth++;
			if (text === close) depth--;
		}
	};
	const global = (name: string, type: string, use: () => string) =>
		globals.set(name, { type, use });
	/** A variable of the file, declared when something first uses it. */
	const held = (name: string, type: string, note?: () => void) => {
		let used = false;
		global(name, type, () => {
			if (!used) {
				used = true;
				note?.();
				pieces.push(`var<private> z${name}:${wgslType(type)};`);
			}
			return `z${name}`;
		});
	};
	held("gl_Position", "vec4");
	held("gl_FragColor", "vec4");
	held("gl_FragCoord", "vec4");
	held("gl_FrontFacing", "bool");
	held("gl_InstanceID", "int");
	held("gl_VertexID", "int");
	let result = "gl_FragColor";
	while (at < tokens.length) {
		if (has(";")) continue;
		if (has("precision")) {
			past("", ";");
			continue;
		}
		if (has("layout")) {
			take("(");
			past("(", ")");
			continue;
		}
		let storage = "";
		while (
			qualifiers.has(peek()) ||
			/^(uniform|attribute|varying|out)$/.test(peek())
		) {
			const word = take();
			if (word === "in") storage = stage === "vertex" ? "attribute" : "varying";
			else if (word === "out") storage = stage === "vertex" ? "varying" : "out";
			else if (/^(uniform|attribute|varying|const)$/.test(word)) storage = word;
		}
		if (has("struct")) {
			const name = take();
			const fields: Field[] = [];
			take("{");
			while (!has("}")) {
				while (qualifiers.has(peek())) at++;
				const base = take();
				do {
					const own = take();
					fields.push({ name: own, type: size(base) });
				} while (has(","));
				take(";");
			}
			structs.set(name, fields);
			continue;
		}
		const base = size(take());
		if (tokens[at]?.name && peek(1) === "(") {
			const name = take();
			take("(");
			const params: Parameter[] = [];
			while (!has(")")) {
				let out = false;
				while (qualifiers.has(peek()) || /^(in)?out$/.test(peek()))
					out = /out/.test(take()) || out;
				const type = take();
				if (type === "void" && peek() === ")") continue;
				const own = tokens[at].name ? take() : `unnamed${params.length}`;
				params.push({ name: own, type: size(type), out });
				has(",");
			}
			if (has(";")) continue;
			take("{");
			const from = at;
			past("{", "}");
			const all = routines.get(name) ?? [];
			routines.set(name, all);
			all.push({ name, type: base, params, body: [from, at - 1] });
			continue;
		}
		do {
			const name = take();
			let type = size(base);
			if (type.startsWith("sampler"))
				global(name, type, () => (list(type) ? name : sampler(name, type).s));
			else if (storage === "uniform") {
				global(name, type, () => {
					uniforms.set(name, type);
					return type === "bool" ? `(u.z${name}!=0u)` : `u.z${name}`;
				});
			} else if (storage === "attribute")
				held(name, type, () => {
					if (attribute(name)) attributes.set(name, type);
				});
			else if (storage === "varying")
				held(name, type, () => varyings.set(name, type));
			else if (storage === "out") {
				result = name;
				held(name, type);
			} else {
				let s = "";
				if (has("=")) {
					scopes = [new Map()];
					before = [];
					const v = expression();
					if (type.endsWith("[0]")) type = v.t;
					s = `${before.length ? take("a constant") : ""}=${v.s}`;
				}
				let used = false;
				const code = `${storage === "const" ? "const" : "var<private>"} z${name}:${wgslType(type)}${s};`;
				global(name, type, () => {
					if (!used) pieces.push(code);
					used = true;
					return `z${name}`;
				});
			}
		} while (has(","));
		take(";");
	}
	// Every output of a vertex counts, whether or not the picture reads it.
	const main = routines.get("main")?.[0];
	if (!main) throw Error("GLSL: no main");
	const body = make(main);
	const use = (name: string) => globals.get(name)!.use();
	let entry: string;
	if (stage === "vertex") {
		const cells = [...varyings].flatMap(([name, type]) => slots(name, type));
		const inputs: string[] = [];
		const reads: string[] = [];
		let place = 0;
		for (const [name, type] of attributes) {
			const m = matrix(type);
			const { of } = shape(attribute(name)!) ?? { of: "float" };
			const parts = Array.from({ length: m?.columns ?? 1 }, (_, i) => {
				const n = m ? m.rows : shape(type)!.n;
				inputs.push(
					`@location(${place++}) a_${name}${i}:${wgslType(vector(of, n))}`,
				);
				return of === "float"
					? `a_${name}${i}`
					: `${wgslType(vector("float", n))}(a_${name}${i})`;
			});
			reads.push(
				`z${name}=${m ? `${wgslType(type)}(${parts.join(",")})` : parts[0]};`,
			);
		}
		entry = `struct Out{@builtin(position) position:vec4<f32>,${cells.map((c, i) => `@location(${i}) ${flat(c.type)}v${i}:${wgslType(c.type)}`).join(",")}}
@vertex fn main(@builtin(vertex_index) vertex:u32,@builtin(instance_index) instance:u32${inputs.map((i) => `,${i}`).join("")})->Out{
${use("gl_InstanceID")}=i32(instance);${use("gl_VertexID")}=i32(vertex);${reads.join("")}
${body}();
let p=${use("gl_Position")};var out:Out;out.position=vec4<f32>(p.x,p.y*-rising,(p.z+p.w)*.5,p.w);
${cells.map((c, i) => `out.v${i}=${c.s};`).join("")}return out;}`;
	} else
		entry = `@fragment fn main(@builtin(position) place:vec4<f32>,@builtin(front_facing) facing:bool/*more*/)->@location(0) vec4<f32>{
${use("gl_FragCoord")}=vec4<f32>(place.x,select(u.zscreenHeight-place.y,place.y,rising>0f),place.zw);${use("gl_FrontFacing")}=facing;/*reads*/
${body}();return ${use(result)};}`;
	const code = [
		"diagnostic(off,derivative_uniformity);",
		[...structs]
			.map(
				([name, fields]) =>
					`struct z${name}{${fields.map((f, i) => `${i ? "" : "@align(16) "}z${f.name}:${wgslType(f.type)}`).join(",")}}`,
			)
			.join("\n"),
		"/*bindings*/",
		...helpers.values(),
		...pieces,
		entry,
	].join("\n");
	return { code, uniforms, textures, attributes, varyings, structs };
}

const flat = (type: string) =>
	shape(type)?.of === "float" ? "" : "@interpolate(flat) ";
/** The places that a varying takes: an array takes one for each part. */
function slots(name: string, type: string) {
	const many = list(type);
	return many
		? Array.from({ length: many.n }, (_, i) => ({
				s: `z${name}[${i}]`,
				type: many.of,
			}))
		: [{ s: `z${name}`, type }];
}

/** Bytes of a uniform as WGSL lays it out. */
export function layout(
	type: string,
	structs: Stage["structs"],
): { size: number; align: number; fields?: (Field & { at: number })[] } {
	const many = list(type);
	if (many) {
		const { size } = layout(many.of, structs);
		return { size: Math.ceil(size / 16) * 16 * many.n, align: 16 };
	}
	const m = matrix(type);
	if (m) return { size: 16 * m.columns, align: 16 };
	const v = shape(type);
	if (v) return { size: 4 * v.n, align: v.n === 3 ? 16 : 4 * v.n };
	let at = 0;
	const fields = structs.get(type)!.map((f, i) => {
		const own = layout(f.type, structs);
		at = Math.ceil(at / own.align) * own.align;
		const field = { ...f, at: i ? at : 0 };
		at += own.size;
		return field;
	});
	return { size: Math.ceil(at / 16) * 16, align: 16, fields };
}

export type Program = {
	vertex: string;
	fragment: string;
	attributes: [string, string][];
	textures: { name: string; type: string; kind: Kind }[];
	uniforms: (Field & { at: number })[];
	structs: Stage["structs"];
	bytes: number;
};
/** Two shaders that share their uniforms and pass varyings on. */
export function program(
	vertexSource: string,
	fragmentSource: string,
	attribute: (name: string) => string | undefined,
	kind: (name: string) => Kind,
): Program {
	const vertex = translate(vertexSource, "vertex", attribute, kind);
	const fragment = translate(fragmentSource, "fragment", attribute, kind);
	const structs = new Map([...vertex.structs, ...fragment.structs]);
	const uniforms: Program["uniforms"] = [];
	let bytes = 0;
	const all = new Map([
		["rising", "float"],
		["screenHeight", "float"],
		...vertex.uniforms,
		...fragment.uniforms,
	]);
	for (const [name, type] of all) {
		const { size, align } = layout(type, structs);
		bytes = Math.ceil(bytes / align) * align;
		uniforms.push({ name, type, at: bytes });
		bytes += size;
	}
	const stored = (type: string) => {
		const many = list(type);
		if (type === "bool") return "u32";
		return many && (shape(many.of)?.n ?? 4) < 3
			? `array<vec4<${names[shape(many.of)!.of]}>,${many.n}>`
			: wgslType(type);
	};
	const textures = [...new Map([...vertex.textures, ...fragment.textures])].map(
		([name, of]) => ({ name, ...of }),
	);
	const used = new Set([...all.values()].map((type) => list(type)?.of ?? type));
	const bindings = (own: Stage) =>
		[
			[...structs]
				.filter(([name]) => used.has(name) && !own.structs.has(name))
				.map(
					([name, fields]) =>
						`struct z${name}{${fields.map((f, i) => `${i ? "" : "@align(16) "}z${f.name}:${wgslType(f.type)}`).join(",")}}`,
				)
				.join("\n"),
			`struct Uniforms{${uniforms.map((f) => `z${f.name}:${stored(f.type)}`).join(",")}}`,
			"@group(0) @binding(0) var<uniform> u:Uniforms;",
			"var<private> rising:f32;",
			...textures.map(({ name, type, kind }, i) => {
				const of =
					kind === "depth"
						? "texture_depth_2d"
						: kind === "depths"
							? "texture_depth_multisampled_2d"
							: `texture_${type === "sampler3D" ? "3d" : "2d"}<f32>`;
				return `@group(0) @binding(${2 * i + 1}) var t_${name}:${of};@group(0) @binding(${2 * i + 2}) var s_${name}:sampler;`;
			}),
		].join("\n");
	const places = [...vertex.varyings].flatMap(([n, t]) => slots(n, t));
	const reads: string[] = [];
	const inputs: string[] = [];
	for (const [name, type] of fragment.varyings)
		for (const slot of slots(name, type)) {
			const place = places.findIndex((p) => p.s === slot.s);
			// A picture may declare what this vertex shader never writes.
			if (place < 0) continue;
			inputs.push(
				`,@location(${place}) ${flat(slot.type)}v${place}:${wgslType(slot.type)}`,
			);
			reads.push(`${slot.s}=v${place};`);
		}
	const start = "rising=u.zrising;";
	return {
		vertex: vertex.code
			.replace("/*bindings*/", () => bindings(vertex))
			.replace(/(fn main\([^{]*\{)/, `$1${start}`),
		fragment: fragment.code
			.replace("/*bindings*/", () => bindings(fragment))
			.replace("/*more*/", inputs.join(""))
			.replace(/(fn main\([^{]*\{)/, `$1${start}`)
			.replace("/*reads*/", reads.join("")),
		attributes: [...vertex.attributes],
		textures,
		uniforms,
		structs,
		bytes: Math.max(16, Math.ceil(bytes / 16) * 16),
	};
}
