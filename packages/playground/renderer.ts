import {
	Mesh,
	OrthographicCamera,
	PlaneGeometry,
	Scene,
	ShaderMaterial,
	TextureLoader,
	Vector2,
	WebGLRenderer,
} from "three";
import shader from "./elements.glsl" with { type: "text" };
import { asset } from "./loading.ts";

const canvas = document.querySelector("canvas")!;
const context = canvas.getContext("webgl2", { alpha: false, antialias: false });
if (!context) {
	document.querySelector("[role=alert]")!.textContent =
		"WebGL 2 is required. Enable hardware acceleration or use another browser.";
	throw Error("No WebGL 2 context");
}
const renderer = new WebGLRenderer({ canvas, context });
const scene = new Scene();
const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const plate = (url: string) =>
	asset(url, (local) => new TextureLoader().loadAsync(local));
const [embers, alpine] = await Promise.all([
	plate("plate:embers"),
	plate("plate:alpine"),
]);
const uniforms = {
	embers: { value: embers },
	alpine: { value: alpine },
	camp: { value: false },
	resolution: { value: new Vector2() },
	t: { value: 0 },
	power: { value: 0 },
	water: { value: false },
	motion: { value: 0 },
	fill: { value: 1 },
	heat: { value: 0 },
};
scene.add(
	new Mesh(
		new PlaneGeometry(2, 2),
		new ShaderMaterial({
			uniforms,
			fragmentShader: shader,
			vertexShader: "void main(){gl_Position=vec4(position.xy,0.,1.);}",
		}),
	),
);

function paint() {
	renderer.render(scene, camera);
}
export function show(
	key: "camp" | "water" | "fire",
	time: number,
	power: number,
	motion: number,
	kg: number,
	c: number,
) {
	uniforms.camp.value = key === "camp";
	const water = key === "water";
	uniforms.t.value = time;
	uniforms.water.value = water;
	uniforms.power.value = power / 5000;
	uniforms.motion.value = motion / 100;
	uniforms.fill.value = kg / 3;
	uniforms.heat.value = (c - 20) / 80;
	paint();
}
function resize() {
	const { clientWidth: w, clientHeight: h } = canvas;
	const scale = Math.min(devicePixelRatio, 1.5, Math.sqrt(950000 / (w * h)));
	renderer.setSize(w * scale, h * scale, false);
	renderer.getDrawingBufferSize(uniforms.resolution.value);
	paint();
}
const observer = new ResizeObserver(resize);
observer.observe(canvas);
resize();
window.addEventListener("pagehide", (event) => {
	if (event.persisted) return;
	uniforms.embers.value.dispose();
	uniforms.alpine.value.dispose();
	observer.disconnect();
	for (const mesh of scene.children) {
		if (!(mesh instanceof Mesh)) continue;
		mesh.geometry.dispose();
		mesh.material.dispose();
	}
	renderer.dispose();
});
