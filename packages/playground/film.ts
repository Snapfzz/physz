import * as T from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

// Flames and steam are drawn after everything solid, over its picture and depth.
class Gas extends Pass {
	private readonly copy = new FullScreenQuad(
		new T.ShaderMaterial({
			uniforms: { picture: { value: null }, gas: { value: null } },
			vertexShader:
				"varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}",
			fragmentShader:
				// Four taps between the pixels average three by three marched depths.
				`uniform sampler2D picture,gas;varying vec2 at;void main(){
vec2 e=.5/vec2(textureSize(gas,0)),f=vec2(e.x,-e.y);
vec4 g=.25*(texture2D(gas,at+e)+texture2D(gas,at-e)+texture2D(gas,at+f)+texture2D(gas,at-f));
gl_FragColor=vec4(texture2D(picture,at).rgb*(1.-g.a)+g.rgb,1.);}`,
			depthTest: false,
			depthWrite: false,
		}),
	);
	private readonly layer = new T.WebGLRenderTarget(1, 1, {
		type: T.HalfFloatType,
		depthBuffer: false,
	});
	constructor(
		private readonly cloud: T.Mesh<T.BufferGeometry, T.ShaderMaterial>,
		private readonly camera: T.Camera,
	) {
		super();
	}
	setSize(width: number, height: number) {
		this.layer.setSize(width, height);
	}
	render(
		renderer: T.WebGLRenderer,
		into: T.WebGLRenderTarget,
		from: T.WebGLRenderTarget,
	) {
		const { picture, gas } = (this.copy.material as T.ShaderMaterial).uniforms;
		picture.value = from.texture;
		gas.value = this.layer.texture;
		this.cloud.material.uniforms.behind.value = from.depthTexture;
		this.cloud.material.uniforms.screen.value.set(from.width, from.height);
		const { autoClear } = renderer;
		const alpha = renderer.getClearAlpha();
		renderer.setRenderTarget(this.layer);
		renderer.setClearAlpha(0);
		renderer.clear();
		renderer.setClearAlpha(alpha);
		renderer.autoClear = false;
		if (this.cloud.visible) renderer.render(this.cloud, this.camera);
		renderer.setRenderTarget(into);
		this.copy.render(renderer);
		renderer.autoClear = autoClear;
	}
}

// Film response: linear light until the last pass, then a little lens falloff.
export function develop(
	renderer: T.WebGLRenderer,
	scene: T.Scene,
	camera: T.Camera,
	exposure = 1.3,
	gas?: T.Mesh<T.BufferGeometry, T.ShaderMaterial>,
) {
	renderer.toneMapping = T.AgXToneMapping;
	renderer.toneMappingExposure = exposure;
	const composer = new EffectComposer(
		renderer,
		new T.WebGLRenderTarget(1, 1, {
			type: T.HalfFloatType,
			samples: 4,
			depthTexture: gas ? new T.DepthTexture(1, 1, T.UnsignedIntType) : null,
		}),
	);
	composer.addPass(new RenderPass(scene, camera));
	if (gas) composer.addPass(new Gas(gas, camera));
	composer.addPass(new UnrealBloomPass(new T.Vector2(), 0.09, 0.55, 1.6));
	const print = new ShaderPass({
		uniforms: { tDiffuse: { value: null }, grain: { value: 0 } },
		vertexShader:
			"varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}",
		fragmentShader: `uniform sampler2D tDiffuse;uniform float grain;varying vec2 at;
	void main(){
	gl_FragColor=vec4(texture2D(tDiffuse,at).rgb,1.);
	vec2 c=at-.5;gl_FragColor.rgb*=1.-.55*dot(c,c);
	#include <tonemapping_fragment>
	vec3 g=gl_FragColor.rgb;
	g=mix(vec3(dot(g,vec3(.2126,.7152,.0722))),g,1.14);
	g=mix(g,g*g*(3.-2.*g),.62);
	gl_FragColor.rgb=max(g,0.);
	#include <colorspace_fragment>
	float n=fract(sin(dot(gl_FragCoord.xy+grain,vec2(12.9898,78.233)))*43758.5453);
	gl_FragColor.rgb+=(n-.5)*.018;
	}`,
	});
	composer.addPass(print);
	return {
		setSize(width: number, height: number) {
			composer.setPixelRatio(renderer.getPixelRatio());
			composer.setSize(width, height);
		},
		/** Grain repeats with the tick, so equal ticks give equal pixels. */
		render(tick = 0) {
			print.uniforms.grain.value = tick % 61;
			composer.render();
		},
	};
}
