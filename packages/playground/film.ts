import * as T from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";

/** Aperture of a 50 mm lens at f/2.8, m. `camera.userData.apertureM` replaces it. */
const apertureM = 0.018;

/** Volumes that share the uniforms `behind` and `screen`. `userData.scale` is
 * their resolution against the picture. */
type Gas = T.Object3D & {
	material: { uniforms: Record<string, T.IUniform> };
};

// A lens in focus on the subject. Flames and steam are drawn after everything
// solid, over its picture and depth.
class Lens extends Pass {
	private readonly copy = new FullScreenQuad(
		new T.ShaderMaterial({
			uniforms: {
				picture: { value: null },
				depth: { value: null },
				gas: { value: null },
				range: { value: new T.Vector2() },
				focus: { value: 1 },
				blur: { value: 0 },
			},
			vertexShader:
				"varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}",
			fragmentShader: `uniform sampler2D picture,gas;uniform highp sampler2D depth;uniform vec2 range;uniform float focus,blur;varying vec2 at;
// One over the distance, and the radius in pixels that a point there spreads to.
float nearness(vec2 p){return (range.y-(range.y-range.x)*texture2D(depth,p).r)/(range.x*range.y);}
float spread(float v){return min(12.,blur*abs(v-focus));}
void main(){
vec2 px=1./vec2(textureSize(picture,0));
float here=nearness(at),own=spread(here),reach=own;
// Something closer that is out of focus spreads over this pixel too.
for(int i=0;i<4;i++){float v=nearness(at+px*7.*vec2(i<2?1.:-1.,i%2==0?1.:-1.));if(v>here*1.1)reach=max(reach,spread(v));}
// A pixel on the outline of something sharp already mixes both sides.
for(int i=0;i<4;i++){float v=nearness(at+px*(i<2?vec2(float(i)*2.-1.,0.):vec2(0.,float(i)*2.-5.)));if(v>here*1.1&&spread(v)<.6)own=reach=0.;}
float least=max(own,.6),total=1./(least*least);
vec3 seen=texture2D(picture,at).rgb*total;
if(reach>.6)for(int i=0;i<28;i++){
float away=reach*sqrt((float(i)+.5)/28.),a=2.39996*float(i);
vec2 p=at+px*away*vec2(cos(a),sin(a));
float v=nearness(p),wide=spread(v);
if(v<here)wide=min(wide,own);
wide=max(wide,.6);
float w=clamp(wide-away+1.,0.,1.)/(wide*wide);
seen+=w*texture2D(picture,p).rgb;total+=w;}
// Four taps between the pixels average three by three marched depths.
vec2 e=.5/vec2(textureSize(gas,0)),f=vec2(e.x,-e.y);
vec4 g=.25*(texture2D(gas,at+e)+texture2D(gas,at-e)+texture2D(gas,at+f)+texture2D(gas,at-f));
gl_FragColor=vec4(seen/total*(1.-g.a)+g.rgb,1.);}`,
			depthTest: false,
			depthWrite: false,
		}),
	);
	private readonly layer = new T.WebGLRenderTarget(1, 1, {
		type: T.HalfFloatType,
		depthBuffer: false,
	});
	private readonly place = new T.Vector3();
	constructor(
		private readonly camera: T.PerspectiveCamera,
		private readonly subject: T.Vector3,
		private readonly cloud?: Gas,
	) {
		super();
	}
	setSize(width: number, height: number) {
		const { cloud, layer } = this;
		const scale = cloud?.userData.scale ?? 1;
		if (cloud) layer.setSize(width * scale, height * scale);
	}
	render(
		renderer: T.WebGLRenderer,
		into: T.WebGLRenderTarget,
		from: T.WebGLRenderTarget,
	) {
		const { uniforms } = this.copy.material as T.ShaderMaterial;
		const { camera, cloud, layer } = this;
		uniforms.picture.value = from.texture;
		uniforms.depth.value = from.depthTexture;
		uniforms.gas.value = layer.texture;
		uniforms.range.value.set(camera.near, camera.far);
		this.place.copy(this.subject).applyMatrix4(camera.matrixWorldInverse);
		uniforms.focus.value = 1 / Math.max(0.3, -this.place.z);
		uniforms.blur.value =
			((camera.userData.apertureM ?? apertureM) *
				camera.projectionMatrix.elements[5] *
				from.height) /
			4;
		const { autoClear } = renderer;
		const alpha = renderer.getClearAlpha();
		renderer.setRenderTarget(layer);
		renderer.setClearAlpha(0);
		renderer.clear();
		renderer.setClearAlpha(alpha);
		renderer.autoClear = false;
		if (cloud?.visible) {
			const { behind, screen } = cloud.material.uniforms;
			behind.value = from.depthTexture;
			screen.value.set(layer.width, layer.height);
			renderer.render(cloud, camera);
		}
		renderer.setRenderTarget(into);
		this.copy.render(renderer);
		renderer.autoClear = autoClear;
	}
}

// Film response: linear light until the last pass, then a little lens falloff.
export function develop(
	renderer: T.WebGLRenderer,
	scene: T.Scene,
	camera: T.PerspectiveCamera,
	exposure = 1.3,
	/** The lens keeps this point sharp. */
	subject = new T.Vector3(),
	gas?: Gas,
	/** Drawn over the gas, without depth: water close to the lens. */
	near?: T.Scene,
) {
	renderer.toneMapping = T.AgXToneMapping;
	renderer.toneMappingExposure = exposure;
	const composer = new EffectComposer(
		renderer,
		new T.WebGLRenderTarget(1, 1, {
			type: T.HalfFloatType,
			samples: 4,
			depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
		}),
	);
	composer.addPass(new RenderPass(scene, camera));
	composer.addPass(new Lens(camera, subject, gas));
	if (near) {
		const pass = new RenderPass(near, camera);
		pass.clear = false;
		composer.addPass(pass);
	}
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
