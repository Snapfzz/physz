import * as T from "three";
import { WebGPURenderer } from "three/webgpu";
import { layout, type Program, program } from "./wgsl.ts";

// Draws the scenes with WebGPU. Their materials are written in GLSL, as those of
// three.js are, and WebGPURenderer reads neither. So it keeps what it does well
// (textures, targets, pipelines, sorting) and gets its shaders from here. A browser
// without WebGPU gets WebGLRenderer, which reads the same materials.
//
// Everything keeps the conventions of WebGL: a picture drawn into a texture starts
// at the bottom, and depth is that of a WebGL camera. The vertex shader converts.

type Any = any; // The inside of the renderer has no types.
type Shader = {
	uniforms: Record<string, T.IUniform>;
	vertexShader: string;
	fragmentShader: string;
};
type Drawn = {
	object: T.Mesh & Any;
	material: T.ShaderMaterial & Any;
	geometry: T.BufferGeometry;
	scene: T.Scene;
	camera: T.PerspectiveCamera;
	lightsNode: { getLights(): T.Light[] };
	context: { textures: unknown; height: number };
};

// ---- What WebGLRenderer writes in front of a shader

const maps =
	"map alphaMap lightMap aoMap emissiveMap bumpMap normalMap displacementMap roughnessMap metalnessMap specularMap specularColorMap specularIntensityMap".split(
		" ",
	);
/** Drawn by WebGLRenderer, and not here yet. */
const missing =
	"clearcoat iridescence sheen transmission anisotropy dispersion wireframe".split(
		" ",
	);
const lightsOf = (drawn: Drawn, shadows: boolean) => {
	const all = drawn.lightsNode.getLights() as Any[];
	const sun = all
		.filter((l) => l.isDirectionalLight)
		.sort((a, b) => +b.castShadow - +a.castShadow);
	const other = all.find(
		(l) => l.isPointLight || l.isSpotLight || l.isRectAreaLight,
	);
	if (other) throw Error(`WebGPU: ${other.type} is not drawn yet`);
	return {
		sun,
		cast: shadows ? sun.filter((l) => l.castShadow) : [],
		sky: all.filter((l) => l.isHemisphereLight),
		even: all.filter((l) => l.isAmbientLight),
	};
};
const environmentOf = ({ material, scene }: Drawn): T.Texture | null =>
	material.envMap ??
	(material.isMeshStandardMaterial ? scene.environment : null);

function defines(renderer: Any, drawn: Drawn) {
	const { object, material, geometry, scene } = drawn;
	const lit = !!material.lights || material.isMeshStandardMaterial;
	const lights = lit ? lightsOf(drawn, renderer.shadowMap.enabled) : undefined;
	const out = drawn.context.textures === null;
	const on: string[] = [];
	const put = (yes: unknown, name: string) => yes && on.push(name);
	for (const name of missing)
		if (material[name]) throw Error(`WebGPU: ${name} is not drawn yet`);
	for (const [k, v] of Object.entries(material.defines ?? {}))
		if (v !== false) on.push(`${k} ${v}`);
	put(object.isInstancedMesh, "USE_INSTANCING");
	put(object.isInstancedMesh && object.instanceColor, "USE_INSTANCING_COLOR");
	put(material.fog && scene.fog, "USE_FOG");
	put(material.fog && (scene.fog as Any)?.isFogExp2, "FOG_EXP2");
	for (const name of maps) {
		const map = material[name] as T.Texture | null;
		if (!map) continue;
		on.push(`USE_${name.toUpperCase()}`);
		on.push(`${name.toUpperCase()}_UV uv${map.channel || ""}`);
		put(map.channel, `USE_UV${map.channel}`);
	}
	put(material.normalMap, "USE_NORMALMAP_TANGENTSPACE");
	const { attributes } = geometry;
	const colored = material.vertexColors && attributes.color;
	put(colored, "USE_COLOR");
	put(colored && attributes.color.itemSize === 4, "USE_COLOR_ALPHA");
	put(material.flatShading, "FLAT_SHADED");
	put(material.side === T.DoubleSide, "DOUBLE_SIDED");
	put(material.side === T.BackSide, "FLIP_SIDED");
	put(material.alphaTest > 0, "USE_ALPHATEST");
	put(material.alphaToCoverage, "ALPHA_TO_COVERAGE");
	put(material.premultipliedAlpha, "PREMULTIPLIED_ALPHA");
	put(
		!material.transparent &&
			material.blending === T.NormalBlending &&
			!material.alphaToCoverage,
		"OPAQUE",
	);
	if (material.isMeshDepthMaterial)
		on.push(`DEPTH_PACKING ${material.depthPacking}`);
	put(lights?.cast.length, "USE_SHADOWMAP");
	put(lights?.cast.length, "SHADOWMAP_TYPE_PCF");
	const environment = environmentOf(drawn);
	if (environment) {
		if (environment.mapping !== T.CubeUVReflectionMapping)
			throw Error("WebGPU: an environment comes from PMREMGenerator");
		const { height } = environment.image as { height: number };
		// host input: how many sizes a picture of the surroundings holds.
		const mip = Math.log2(height) - 2;
		on.push(
			"USE_ENVMAP",
			"ENVMAP_TYPE_CUBE_UV",
			"ENVMAP_MODE_REFLECTION",
			"ENVMAP_BLENDING_NONE",
			`CUBEUV_TEXEL_WIDTH ${1 / (3 * Math.max(2 ** mip, 112))}`,
			`CUBEUV_TEXEL_HEIGHT ${1 / height}`,
			`CUBEUV_MAX_MIP ${mip.toFixed(1)}`,
		);
	}
	const tone = out && material.toneMapped && renderer.toneMapping;
	put(tone, "TONE_MAPPING");
	const counts: Record<string, number> = {
		NUM_DIR_LIGHTS: lights?.sun.length ?? 0,
		NUM_DIR_LIGHT_SHADOWS: lights?.cast.length ?? 0,
		NUM_HEMI_LIGHTS: lights?.sky.length ?? 0,
	};
	return { on, counts, tone, out };
}

const tones: Record<number, string> = {
	[T.LinearToneMapping]: "Linear",
	[T.ReinhardToneMapping]: "Reinhard",
	[T.CineonToneMapping]: "Cineon",
	[T.ACESFilmicToneMapping]: "ACESFilmic",
	[T.AgXToneMapping]: "AgX",
	[T.NeutralToneMapping]: "Neutral",
};
function include(source: string): string {
	return source.replace(
		/^[ \t]*#include +<([\w./]+)>/gm,
		(_, name: keyof typeof T.ShaderChunk) => {
			if (!(name in T.ShaderChunk)) throw Error(`GLSL: no chunk ${name}`);
			return include(T.ShaderChunk[name]);
		},
	);
}
/** One shader in full, as WebGLProgram puts it together. */
function complete(
	source: string,
	fragment: boolean,
	{ on, counts, tone, out }: ReturnType<typeof defines>,
) {
	const every = `${on.map((d) => `#define ${d}`).join("\n")}
#define HIGH_PRECISION
#define texture2D texture
#define textureCube texture
#define texture2DLodEXT textureLod
#define texture2DGradEXT textureGrad
uniform mat4 viewMatrix;uniform vec3 cameraPosition;uniform bool isOrthographic;
`;
	const own = fragment
		? `#ifdef USE_INSTANCING_COLOR
#define USE_COLOR
#endif
${tone ? `${T.ShaderChunk.tonemapping_pars_fragment}\nvec3 toneMapping(vec3 color){return ${tones[tone]}ToneMapping(color);}` : ""}
${T.ShaderChunk.colorspace_pars_fragment}
vec4 linearToOutputTexel(vec4 value){return ${out ? "sRGBTransferOETF" : "LinearTransferOETF"}(value);}
float luminance(const in vec3 rgb){return dot(rgb,vec3(.2126729,.7151522,.0721750));}
`
		: `uniform mat4 modelMatrix,modelViewMatrix,projectionMatrix;uniform mat3 normalMatrix;
#ifdef USE_INSTANCING
attribute mat4 instanceMatrix;
#endif
#ifdef USE_INSTANCING_COLOR
attribute vec3 instanceColor;
#endif
attribute vec3 position;attribute vec3 normal;attribute vec2 uv;
#ifdef USE_UV1
attribute vec2 uv1;
#endif
#ifdef USE_COLOR_ALPHA
attribute vec4 color;
#elif defined(USE_COLOR)
attribute vec3 color;
#endif
`;
	const body = include(source)
		.replace(/\b(NUM_\w+)\b/g, (name) => {
			if (name in counts) return `${counts[name]}`;
			return /LIGHT|CLIPPING/.test(name) ? "0" : name;
		})
		.replace(
			/#pragma unroll_loop_start\s+for\s*\(\s*int\s+i\s*=\s*(\d+)\s*;\s*i\s*<\s*(\d+)\s*;\s*i\s*\+\+\s*\)\s*{([\s\S]+?)}\s+#pragma unroll_loop_end/g,
			(_, from, to, snippet: string) =>
				Array.from({ length: to - from }, (_, k) =>
					snippet
						.replace(/\[\s*i\s*\]/g, `[ ${+from + k} ]`)
						.replace(/UNROLLED_LOOP_INDEX/g, `${+from + k}`),
				).join(""),
		);
	return every + own + body;
}

const library: Record<string, keyof typeof T.ShaderLib> = {
	MeshStandardMaterial: "physical",
	MeshPhysicalMaterial: "physical",
	MeshBasicMaterial: "basic",
	MeshDepthMaterial: "depth",
	LineBasicMaterial: "basic",
};

// ---- Values of the uniforms that WebGLRenderer sets itself

const turn = new T.Matrix4();
const angles = new T.Euler();
const way = new T.Vector3();
type Reader = () => unknown;
/** How to read a uniform that three.js knows, or nothing. */
function known(renderer: Any, name: string, drawn: Drawn): Reader | undefined {
	const { object, material, scene, camera } = drawn;
	const fog = scene.fog as T.FogExp2 & T.Fog;
	const seen = (light: T.DirectionalLight | T.HemisphereLight) => {
		const at = new T.Vector3().setFromMatrixPosition(light.matrixWorld);
		if ("target" in light)
			at.sub(way.setFromMatrixPosition(light.target.matrixWorld));
		return at.transformDirection(camera.matrixWorldInverse);
	};
	const bright = (light: T.Light, color = light.color) =>
		new T.Color().copy(color).multiplyScalar(light.intensity);
	const lights = () => lightsOf(drawn, renderer.shadowMap.enabled);
	const always: Record<string, Reader> = {
		rising: () => (drawn.context.textures === null ? -1 : 1),
		screenHeight: () => drawn.context.height,
		modelMatrix: () => object.matrixWorld,
		modelViewMatrix: () =>
			object.modelViewMatrix.multiplyMatrices(
				camera.matrixWorldInverse,
				object.matrixWorld,
			),
		projectionMatrix: () => camera.projectionMatrix,
		viewMatrix: () => camera.matrixWorldInverse,
		normalMatrix: () =>
			object.normalMatrix.getNormalMatrix(
				turn.multiplyMatrices(camera.matrixWorldInverse, object.matrixWorld),
			),
		cameraPosition: () =>
			new T.Vector3().setFromMatrixPosition(camera.matrixWorld),
		isOrthographic: () => +((camera as Any).isOrthographicCamera === true),
		toneMappingExposure: () => renderer.toneMappingExposure,
	};
	if (name in always) return always[name];
	const lit: Record<string, Reader> = {
		receiveShadow: () => +object.receiveShadow,
		ambientLightColor: () =>
			lights().even.reduce((sum, l) => sum.add(bright(l)), new T.Color(0)),
		lightProbe: () => Array.from({ length: 9 }, () => new T.Vector3()),
		directionalLights: () =>
			lights().sun.map((l) => ({ direction: seen(l), color: bright(l) })),
		directionalLightShadows: () =>
			lights().cast.map(({ shadow }) => ({
				shadowIntensity: shadow.intensity,
				shadowBias: shadow.bias,
				shadowNormalBias: shadow.normalBias,
				shadowRadius: shadow.radius,
				shadowMapSize: shadow.mapSize,
			})),
		directionalShadowMatrix: () => lights().cast.map((l) => l.shadow.matrix),
		hemisphereLights: () =>
			lights().sky.map((l) => ({
				direction: seen(l),
				skyColor: bright(l),
				groundColor: bright(l, l.groundColor),
			})),
	};
	const cast = /^directionalShadowMap_(\d)$/.exec(name);
	if (material.lights || material.isMeshStandardMaterial) {
		if (cast) return () => lights().cast[+cast[1]].shadow.map?.texture;
		if (name in lit) return lit[name];
	}
	if (material.fog && fog) {
		if (name === "fogColor") return () => fog.color;
		if (name === "fogDensity") return () => fog.density;
		if (name === "fogNear") return () => fog.near;
		if (name === "fogFar") return () => fog.far;
	}
	if (material.isShaderMaterial) return;
	const own: Record<string, Reader> = {
		diffuse: () => material.color,
		emissive: () =>
			new T.Color()
				.copy(material.emissive)
				.multiplyScalar(material.emissiveIntensity),
		envMap: () => environmentOf(drawn),
		envMapIntensity: () =>
			material.envMap ? material.envMapIntensity : scene.environmentIntensity,
		envMapRotation: () => {
			angles.copy(
				material.envMap ? material.envMapRotation : scene.environmentRotation,
			);
			angles.set(-angles.x, -angles.y, -angles.z, angles.order);
			return new T.Matrix3().setFromMatrix4(turn.makeRotationFromEuler(angles));
		},
		normalScale: () =>
			material.side === T.BackSide
				? material.normalScale.clone().negate()
				: material.normalScale,
		reflectivity: () => material.reflectivity ?? 1,
		refractionRatio: () => material.refractionRatio ?? 0.98,
	};
	if (name in own) return own[name];
	const map = name.replace(/Transform$/, "");
	if (map !== name && maps.includes(map))
		return () => {
			const texture = material[map] as T.Texture;
			if (texture.matrixAutoUpdate) texture.updateMatrix();
			return texture.matrix;
		};
	if (name in material) return () => material[name];
	return;
}

/** Writes a value where WGSL expects it. Says whether that changed anything. */
function write(
	into: Float32Array,
	whole: Int32Array,
	type: string,
	at: number,
	value: Any,
	structs: Program["structs"],
): boolean {
	const many = type.endsWith("]") && /^(.*)\[(\d+)\]$/.exec(type);
	if (many) {
		const [, of, n] = many;
		const step = layout(type, structs).size / +n / 4;
		// A flat list of numbers may fill vectors.
		const wide = +(/vec(\d)$/.exec(of)?.[1] ?? 1);
		const spread = wide > 1 && typeof value?.[0] === "number";
		let changed = false;
		for (let i = 0; i < +n; i++) {
			const v = spread
				? Array.from(value).slice(wide * i, wide * (i + 1))
				: value?.[i];
			if (v !== undefined)
				changed = write(into, whole, of, at + i * step, v, structs) || changed;
		}
		return changed;
	}
	if (structs.has(type)) {
		let changed = false;
		for (const f of layout(type, structs).fields!)
			changed =
				write(into, whole, f.type, at + f.at / 4, value[f.name], structs) ||
				changed;
		return changed;
	}
	const put = (k: number, v: number) => {
		const to =
			type === "int" || type === "bool" || type[0] === "i" ? whole : into;
		if (to[at + k] === v || (to === into && to[at + k] === Math.fround(v)))
			return false;
		to[at + k] = v;
		return true;
	};
	if (typeof value === "number" || typeof value === "boolean")
		return put(0, +value);
	if (!value) return false;
	let changed = false;
	const { elements } = value;
	if (elements) {
		const side = type === "mat4" ? 4 : 3;
		for (let c = 0; c < side; c++)
			for (let r = 0; r < side; r++)
				changed = put(4 * c + r, elements[side * c + r]) || changed;
		return changed;
	}
	if (value.isColor) {
		changed = put(0, value.r);
		changed = put(1, value.g) || changed;
		return put(2, value.b) || changed;
	}
	if (value.isVector2 || value.isVector3 || value.isVector4) {
		changed = put(0, value.x);
		changed = put(1, value.y) || changed;
		if (value.z !== undefined && !value.isVector2)
			changed = put(2, value.z) || changed;
		if (value.isVector4) changed = put(3, value.w) || changed;
		return changed;
	}
	for (let k = 0; k < value.length; k++) changed = put(k, value[k]) || changed;
	return changed;
}

// ---- The renderer

const nothing = new T.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
nothing.needsUpdate = true;
const nowhere = new T.Data3DTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, 1);
nowhere.needsUpdate = true;

function connect(renderer: Any) {
	const { backend } = renderer;
	let groups = 0;
	const programs = new Map<string, Program & { layout: object }>();
	const shaders = new WeakMap<T.Material, { key: string; shader: Shader }>();
	const copies = new WeakMap<object, T.InterleavedBufferAttribute[]>();

	/** The columns of the matrices of the copies, in one buffer. */
	const columns = (mesh: T.InstancedMesh) => {
		const { instanceMatrix } = mesh;
		let four = copies.get(instanceMatrix);
		if (!four) {
			const buffer = new T.InstancedInterleavedBuffer(
				instanceMatrix.array as Float32Array,
				16,
				1,
			);
			Object.defineProperties(buffer, {
				version: { get: () => instanceMatrix.version },
				updateRanges: { get: () => instanceMatrix.updateRanges },
			});
			buffer.clearUpdateRanges = () => instanceMatrix.clearUpdateRanges();
			four = [0, 4, 8, 12].map(
				(at) => new T.InterleavedBufferAttribute(buffer, 4, at),
			);
			copies.set(instanceMatrix, four);
		}
		return four;
	};
	const shaderOf = (drawn: Drawn, key: string) => {
		const { material } = drawn;
		const full = `${material.version},${material.customProgramCacheKey()},${key}`;
		const had = shaders.get(material);
		if (had?.key === full) return had.shader;
		const from = library[material.type];
		if (!from && !material.isShaderMaterial)
			throw Error(`WebGPU: ${material.type} is not drawn yet`);
		const { vertexShader, fragmentShader } = from
			? T.ShaderLib[from]
			: material;
		const shader: Shader = {
			uniforms: from ? {} : material.uniforms,
			vertexShader,
			fragmentShader,
		};
		material.onBeforeCompile(shader, renderer);
		shaders.set(material, { key: full, shader });
		return shader;
	};
	const build = (drawn: Drawn) => {
		const { object, geometry } = drawn;
		const set = defines(renderer, drawn);
		const shader = shaderOf(drawn, set.on.join());
		const read = (name: string): Reader =>
			known(renderer, name, drawn) ??
			(() => {
				const uniform = shader.uniforms[name];
				if (!uniform) throw Error(`WebGPU: no value for ${name}`);
				return uniform.value;
			});
		const kind = (name: string) => {
			const texture = read(name)() as T.Texture | null;
			if (!(texture as Any)?.isDepthTexture) return "filtered" as const;
			return backend.utils.getTextureSampleData(texture).primarySamples > 1
				? ("depths" as const)
				: ("depth" as const);
		};
		const buffered = (name: string) => {
			if (name === "instanceMatrix") return "mat4";
			const found =
				name === "instanceColor"
					? object.instanceColor
					: geometry.attributes[name];
			if (!found) return;
			const { array, normalized, itemSize } = found as T.BufferAttribute;
			const whole = !normalized && !(array instanceof Float32Array);
			const head = whole
				? /^Int/.test(array.constructor.name)
					? "i"
					: "u"
				: "";
			return itemSize === 1
				? { "": "float", i: "int", u: "uint" }[head]
				: `${head}vec${itemSize}`;
		};
		const [vertex, fragment] = [shader.vertexShader, shader.fragmentShader].map(
			(source, i) => complete(source, i === 1, set),
		);
		// What a picture or a buffer holds is part of the shader.
		const kinds: string[] = [];
		for (const name in shader.uniforms)
			if (shader.uniforms[name]?.value?.isTexture)
				kinds.push(`${name}:${kind(name)}`);
		for (const name in geometry.attributes)
			kinds.push(`${name}:${buffered(name)}`);
		const key = [...kinds, vertex, fragment].join("\n");
		let made = programs.get(key);
		if (!made) {
			made = {
				...program(vertex, fragment, buffered, kind),
				layout: {},
			};
			programs.set(key, made);
		}
		return { made, read };
	};

	/** What the renderer takes for the result of its own shader builder. */
	const state = (drawn: Drawn) => {
		const { made, read } = build(drawn);
		const { object, geometry } = drawn;
		const attributes = made.attributes.flatMap(([name]) =>
			(name === "instanceMatrix"
				? columns(object)
				: [
						name === "instanceColor"
							? object.instanceColor
							: geometry.attributes[name],
					]
			).map((attribute: T.BufferAttribute) => ({ name, node: { attribute } })),
		);
		const buffer = new Float32Array(made.bytes / 4);
		const whole = new Int32Array(buffer.buffer);
		const values = made.uniforms.map((u) => ({ ...u, read: read(u.name) }));
		const groupNode = { shared: false };
		const uniforms = {
			name: "uniforms",
			visibility: 3,
			groupNode,
			isUniformBuffer: true,
			buffer,
			byteLength: made.bytes,
			update() {
				let changed = false;
				for (const { type, at, read } of values)
					changed =
						write(buffer, whole, type, at / 4, read(), made.structs) || changed;
				return changed;
			},
		};
		const pictures = made.textures.flatMap(({ name, type }) => {
			const value = read(name) as () => T.Texture | null;
			const none = type === "sampler3D" ? nowhere : nothing;
			const picture = {
				name,
				visibility: 3,
				groupNode,
				isSampledTexture: true,
				isSampledTexture3D: type === "sampler3D",
				store: false,
				generation: null,
				version: -1,
				texture: value() ?? none,
				update() {
					const now = value() ?? none;
					// A target that changed its size keeps its version.
					const { generation } = renderer._textures.get(now);
					if (
						now === picture.texture &&
						now.version === picture.version &&
						generation === picture.generation
					)
						return false;
					if (now !== picture.texture) picture.generation = null;
					picture.texture = now;
					picture.version = now.version;
					return true;
				},
			};
			return [
				picture,
				{
					name,
					visibility: 3,
					groupNode,
					isSampler: true,
					get texture() {
						return picture.texture;
					},
					update() {},
				},
			];
		});
		const group = {
			name: "all",
			id: ++groups,
			index: 0,
			bindings: [uniforms, ...pictures],
			bindingsReference: made.layout,
		};
		return {
			vertexShader: made.vertex,
			fragmentShader: made.fragment,
			transforms: [],
			nodeAttributes: attributes,
			updateNodes: [],
			updateBeforeNodes: [],
			updateAfterNodes: [],
			observer: { needsRefresh: () => true },
			usedTimes: 1,
			createBindings: () => [group],
		};
	};
	const nodes = renderer._nodes;
	nodes.getForRender = (drawn: Drawn) => {
		const data = nodes.get(drawn);
		data.nodeBuilderState ??= state(drawn);
		return data.nodeBuilderState;
	};

	// A camera keeps the depth of WebGL, and no picture goes through a copy.
	Object.defineProperty(backend, "coordinateSystem", {
		value: T.WebGLCoordinateSystem,
	});
	renderer._getFrameBufferTarget = () => null;
	Object.defineProperty(renderer, "compile", { value: () => new Set() });
	renderer.state = {
		buffers: { depth: { setMask() {}, getReversed: () => false } },
	};
	const { pipelineUtils, bindingUtils } = backend;
	const primitive = pipelineUtils._getPrimitiveState;
	pipelineUtils._getPrimitiveState = function (...given: unknown[]) {
		const made = primitive.apply(this, given);
		// A picture that is drawn into a texture is upside down here.
		if (renderer._currentRenderContext.textures !== null)
			made.frontFace = made.frontFace === "cw" ? "ccw" : "cw";
		return made;
	};
	// The renderer remembers groups under a number that different textures share.
	const createBindings = bindingUtils.createBindings;
	bindingUtils.createBindings = function (group: unknown, all: unknown) {
		createBindings.call(this, group, all, 0, 0);
	};

	// ---- Shadows, drawn as WebGLShadowMap does
	const plain = new T.MeshDepthMaterial({ depthPacking: T.RGBADepthPacking });
	const cut = new WeakMap<T.Material, T.MeshDepthMaterial>();
	const shade = (object: Any, material: Any): T.Material => {
		let depth = object.customDepthMaterial as T.MeshDepthMaterial | undefined;
		if (!depth) {
			depth = plain;
			if (
				((material.map || material.alphaMap) && material.alphaTest > 0) ||
				material.alphaToCoverage
			) {
				depth = cut.get(material) ?? plain.clone();
				cut.set(material, depth);
			}
		}
		depth.side =
			material.shadowSide ??
			[T.BackSide, T.FrontSide, T.DoubleSide][material.side];
		depth.map = material.map ?? null;
		depth.alphaMap = material.alphaMap ?? null;
		depth.alphaTest = material.alphaToCoverage ? 0.5 : material.alphaTest;
		return depth;
	};
	const white = new T.Color(1, 1, 1);
	const kept = new T.Color();
	const render = renderer.render.bind(renderer);
	const shadows = (scene: T.Scene, camera: T.Camera) => {
		const { shadowMap } = renderer;
		if (!shadowMap.enabled || shadowMap.autoUpdate === false) return;
		const due: T.DirectionalLight[] = [];
		scene.traverseVisible((o: Any) => {
			if (!o.isLight || !o.castShadow || !o.layers.test(camera.layers)) return;
			if (o.shadow.autoUpdate || o.shadow.needsUpdate) due.push(o);
		});
		if (!due.length) return;
		scene.updateMatrixWorld();
		const target = renderer.getRenderTarget();
		const alpha = renderer.getClearAlpha();
		renderer.getClearColor(kept);
		const { autoClear } = renderer;
		const { background, overrideMaterial, matrixWorldAutoUpdate } = scene;
		scene.background = scene.overrideMaterial = null;
		scene.matrixWorldAutoUpdate = false;
		renderer.setClearColor(white, 1);
		renderer.autoClear = true;
		for (const light of due) {
			const { shadow } = light;
			if (!shadow.map) {
				shadow.map = new T.WebGLRenderTarget(
					shadow.mapSize.x,
					shadow.mapSize.y,
					{
						minFilter: T.NearestFilter,
						magFilter: T.NearestFilter,
					},
				);
				shadow.camera.updateProjectionMatrix();
			}
			shadow.updateMatrices(light);
			shadow.camera.layers.mask = camera.layers.mask;
			renderer.setRenderObjectFunction(
				(
					object: Any,
					scene: T.Scene,
					sun: T.Camera,
					geometry: T.BufferGeometry,
					material: T.Material,
					group: Any,
					lights: unknown,
					clipping: unknown,
				) => {
					if (!object.castShadow) return;
					const depth = shade(object, material);
					object.onBeforeShadow(
						renderer,
						object,
						camera,
						sun,
						geometry,
						depth,
						group,
					);
					renderer._renderObjectDirect(
						object,
						depth,
						scene,
						sun,
						lights,
						group,
						clipping,
					);
					object.onAfterShadow(
						renderer,
						object,
						camera,
						sun,
						geometry,
						depth,
						group,
					);
				},
			);
			renderer.setRenderTarget(shadow.map);
			render(scene, shadow.camera);
			shadow.needsUpdate = false;
		}
		renderer.setRenderObjectFunction(null);
		renderer.setRenderTarget(target);
		renderer.setClearColor(kept, alpha);
		renderer.autoClear = autoClear;
		Object.assign(scene, {
			background,
			overrideMaterial,
			matrixWorldAutoUpdate,
		});
	};
	renderer.render = (scene: T.Scene, camera: T.Camera) => {
		if (scene.isScene) shadows(scene, camera);
		render(scene, camera);
	};
}

/** The renderer of a page: WebGPU, or WebGL 2 where a browser has nothing else.
 * `slow` says that it is the second. */
export async function draws(canvas: HTMLCanvasElement) {
	const adapter = await navigator.gpu
		?.requestAdapter({ powerPreference: "high-performance" })
		.catch(() => null);
	const device = await adapter
		?.requestDevice({
			requiredFeatures: [...adapter.features] as GPUFeatureName[],
		})
		.catch(() => null);
	if (!device)
		return {
			renderer: new T.WebGLRenderer({ canvas, antialias: true }),
			slow: true,
		};
	const renderer = new WebGPURenderer({
		canvas,
		alpha: false,
		device,
	});
	await renderer.init();
	connect(renderer);
	return { renderer: renderer as unknown as T.WebGLRenderer, slow: false };
}
