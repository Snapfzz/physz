# ADR-014 · The web is built for WebGPU, engines use their modern renderer

Accepted 2026-12-29 by the owner. Extends [ADR-005](ADR-005-rust-ownership.md), [ADR-007](ADR-007-photorealistic-applications.md) and [ADR-011](ADR-011-whole-before-rich.md). Answers the question about laws on a GPU that [ADR-010](ADR-010-vision-and-output.md#not-decided) left open.

**Context.** Every 3D page draws with WebGL 2. The owner wants WebGPU by default, no old renderers to maintain, and physics that a game of AAA size can carry. The same day the owner added that browsers without WebGPU may still run, with a warning about low performance.

**Decision.**

- Pages are written once and drawn by the WebGPU renderer of three.js. Quality and speed are judged on WebGPU only.
- A browser without WebGPU runs the same page with the WebGL 2 renderer of three.js, under a visible warning about low performance. We write no separate WebGL code. An effect that the fallback cannot draw may be missing there, but the page must open and the physics must be the same.
- Laws stay in Rust on the CPU, on every host. The GPU draws and adds detail that never flows back. Graphics cards may round differently, and two machines must live one history.
- Unity, Godot and Unreal adapters support the modern renderer of each engine only.
- The SDK draws nothing, so it still runs without a GPU.

**What AAA means in numbers.** Accepted by the owner the same day. These are targets, and none is measured yet:

- 60 frames a second at 1440p on an RTX 5070 and on the owner's Mac, at 1080p on an RTX 3060, for ten minutes without a frame over 33 ms.
- PhysZ takes at most 2 ms of CPU in 95% of frames.
- One test scene for every host: 256 m of forest, 1,000 bodies in contact, 10,000 at rest, 10 cloths and heavy rain.
- Unity with URP, Godot with Forward+, Unreal with Shader Model 6, Nanite and Lumen, each as a packaged player on Windows and macOS.

**Consequences.** `ShaderMaterial`, `onBeforeCompile` and `EffectComposer` [do not work](https://threejs.org/manual/pages/webgpurenderer.html) with the WebGPU renderer of three.js. Rewriting every shader in its node language would change every picture that was accepted, and still leave WebGL 2 with a second path. So the shaders stay in GLSL as the one source. `packages/playground/wgsl.ts` translates them to WGSL when a page opens, and `packages/playground/gpu.ts` hands them to the renderer. It reaches into parts of three.js that are not public, so a new version of three.js needs the picture comparison again. Something it cannot draw stops the page with an error, never a wrong picture. Godot [cannot export WebGPU](https://docs.godotengine.org/en/latest/tutorials/export/exporting_for_web.html), so it is a desktop host only. Compute shaders are limited in the fallback, so a page may not depend on one to open. Published pages stay on the present WebGL renderer until their replacement is accepted.

**Verification.** Without a graphics card, Chromium runs WebGPU in software with `--enable-unsafe-webgpu --enable-features=Vulkan --use-webgpu-adapter=swiftshader`. Use it for shader errors and pictures. Open each page once with the fallback forced, and check the warning, the picture and the console. Frame rate counts only on a physical GPU.
