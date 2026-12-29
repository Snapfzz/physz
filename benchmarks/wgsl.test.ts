import { expect, test } from "bun:test";
import { layout, program } from "../packages/playground/wgsl";

const vertex = `
uniform mat4 modelViewMatrix;uniform mat4 projectionMatrix;
attribute vec3 position;varying vec3 at;
void main(){at=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const pair = (fragment: string, define = "") =>
	program(
		vertex,
		define + fragment,
		(name) => (name === "position" ? "vec3" : undefined),
		() => "filtered",
	);

test("lays uniforms out as WGSL does", () => {
	const none = new Map();
	expect(layout("vec3", none)).toMatchObject({ size: 12, align: 16 });
	expect(layout("mat3", none)).toMatchObject({ size: 48, align: 16 });
	const { uniforms } = pair(
		"uniform vec3 a;uniform float b;uniform vec2 c;varying vec3 at;void main(){gl_FragColor=vec4(a*b,c.x+at.x);}",
	);
	const at = Object.fromEntries(uniforms.map((u) => [u.name, u.at]));
	expect(at.a % 16).toBe(0);
	expect(at.b).toBe(at.a + 12);
	expect(at.c % 8).toBe(0);
});

test("translates what WGSL spells another way", () => {
	const { fragment, textures } = pair(`
uniform sampler2D map;varying vec3 at;
#define TWICE(x) ((x)*2.)
float dim(inout float v){v*=.5;return v;}
void main(){
	float a=at.x>0.?1.:0.;
	dim(a);
	if(a<.1)discard;
	gl_FragColor=texture2D(map,at.xy)*TWICE(mod(a,3.));
}`);
	expect(textures.map((t) => t.name)).toEqual(["map"]);
	for (const part of [
		"ptr<function,f32>",
		"select(",
		"textureSample",
		"discard;",
	])
		expect(fragment.replace(/, +/g, ",")).toContain(part);
	expect(fragment).not.toContain("TWICE");
	expect(fragment).not.toContain("?");
});

test("keeps the branch that a define picks", () => {
	const source =
		"varying vec3 at;void main(){\n#ifdef RED\ngl_FragColor=vec4(at,.25);\n#else\ngl_FragColor=vec4(at,.75);\n#endif\n}";
	expect(pair(source, "#define RED\n").fragment).toContain("25");
	expect(pair(source).fragment).not.toContain("25");
});

test("stops at what it does not know", () => {
	expect(() => pair("void main(){gl_FragColor=nowhere(1.);}")).toThrow();
});
