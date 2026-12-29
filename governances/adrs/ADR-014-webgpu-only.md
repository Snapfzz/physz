# ADR-014 · The web needs WebGPU, engines use their modern renderer

Accepted 2026-12-29 by the owner. Extends [ADR-005](ADR-005-rust-ownership.md), [ADR-007](ADR-007-photorealistic-applications.md) and [ADR-011](ADR-011-whole-before-rich.md). Answers the question about laws on a GPU that [ADR-010](ADR-010-vision-and-output.md#not-decided) left open.

**Context.** Every 3D page draws with WebGL 2. The owner wants no support for old renderers, on the web or in an engine, and physics that a game of AAA size can carry.

**Decision.**

- Pages require WebGPU. There is no WebGL path. The WebGL fallback of three.js is blocked. A visitor without WebGPU sees a still picture and what to change.
- Laws stay in Rust on the CPU, on every host. The GPU draws and adds detail that never flows back. Graphics cards may round differently, and two machines must live one history.
- Unity, Godot and Unreal adapters support the modern renderer of each engine only.
- The SDK draws nothing, so it still runs without a GPU.

**Proposed, not accepted.** What AAA means in numbers:

- 60 frames a second at 1440p on an RTX 5070 and on the owner's Mac, at 1080p on an RTX 3060, for ten minutes without a frame over 33 ms.
- PhysZ takes at most 2 ms of CPU in 95% of frames.
- One test scene for every host: 256 m of forest, 1,000 bodies in contact, 10,000 at rest, 10 cloths and heavy rain.
- Unity with URP, Godot with Forward+, Unreal with Shader Model 6, Nanite and Lumen, each as a packaged player on Windows and macOS.

**Consequences.** `ShaderMaterial`, `onBeforeCompile` and `EffectComposer` [do not work](https://threejs.org/manual/pages/webgpurenderer.html) with the WebGPU renderer of three.js, so shaders and film effects are rewritten. Godot [cannot export WebGPU](https://docs.godotengine.org/en/latest/tutorials/export/exporting_for_web.html), so it is a desktop host only. Published pages stay on WebGL until their replacement is accepted.

**Verification.** Without a graphics card, Chromium runs WebGPU in software with `--enable-unsafe-webgpu --enable-features=Vulkan --use-webgpu-adapter=swiftshader`. Use it for shader errors and pictures. Frame rate counts only on a physical GPU.
