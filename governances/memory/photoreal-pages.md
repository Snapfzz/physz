# 2026-12-22 · Traps when a playground page becomes photographic

Applies to [surfaces.ts](../../packages/playground/surfaces.ts),
[scans.ts](../../packages/playground/scans.ts) and every page that uses them.

- The backdrop sphere has a 1500 m radius. A camera far plane below that
  draws a black room and reports no error.
- `photograph` rotates backdrop, ambient light and lamp together with `turn`.
  Side light shows weave. Light from behind makes cloth look flat.
- Static ground under a simulated sheet shows through as soon as the sheet
  sinks. A 38 mm crater revealed grass 30 mm below. Cut a hole instead.
- Pages now wait for scans before they start. A browser check must wait for
  the first `TICK` before it changes a control.
- Look at every fabric, camera and window shape. The crater and the silk
  highlight were wrong in views the default capture never opened.
- A scan's normal map can be stored with either sign. Wrong on the ground, it
  lights every dent as a bump. Compare one pebble with the sun direction.
- Average a shadow over the pixel as well as the penumbra. Otherwise distant
  edges turn into saw teeth.
- Direct light on cloth must fade as the surface turns edge-on, or folds sparkle.
- A moving part must sample its texture in its own space. World position makes
  the grain swim. Set `CARRIED`.
- One zero normal becomes a black pixel through bloom. Guard `normalize`.

See [ADR-007](../adrs/ADR-007-photorealistic-applications.md) for the goal.

## 2026-12-23 · Judge fresh frames, and light them like a camera

A blind review was fed four browser captures from the day before. Its sharpest
remark was about a glove that no longer existed. Prevention: capture every frame of
a review in the same run that builds it, and check the file times.

A fire that lights the lawn at noon looks wrong at once. Compare a drawn lamp with
the sun in lux before choosing its strength, and let the exposure follow the light.

In Godot one `ALPHA` in a shader makes every material with it see-through, even
where the branch is never taken. Logs and coals then lose depth, order and their
place in the depth texture: the coals were there in one run and gone in the next.
Keep the fading part in its own shader, as `ash.gdshader` does.

## 2026-12-23 · One image repeated is seen as a repeat

Seventeen tree scans made 7,000 trees and every reviewer named them. More scans were
not needed. Taper, bow, lost twigs, width and hue per instance hide the repeat for
less than half a millisecond.

Rain looked false because of the light, not the drops: a blue haze, a turquoise lake
and faint shadows under a closed cloud deck. Prevention: when a page changes the
weather, list every colour that stands for the sun or the sky, and tie each one to
the same number (`sunlit`).

A square root turns rounding into a visible number: a stretch of 1 − 1e-16 gave a
wrinkle of 3e-8. A kernel that takes the root of a loss needs a floor and a test at
zero loss.
After any change to a marched or dithered effect, look at it at 300% in rain, in wind
and in calm. The flame lattice passed a look at normal size and went live. A feature
as thin as one step needs its mean along the step, not more steps.

## 2026-12-23 · Light and lens before more detail

Changes that made rendered things sit in their photographs:

- Everything equally sharp looks pasted on. A lens with the aperture of a real one
  (18 mm, focused on the subject) ties a rendered object to a photographed room.
- Thin cloth takes sky light from both sides. A worn, closed garment does not.
- Overcast light is flat, so folds need shading from their own hollows.
- Far leaves: use the filtered outline as coverage. A hard cut turns twigs into blobs.
- Wet ground mirrored the sky twice, once from the lake's mirror pass and once from the
  environment map. Puddles looked like ice. Count each light once.
- With multisampling a varying runs past the edge of its triangle. `1-x*x` then turns
  negative, and a negative alpha draws black outlines. Clamp it.

Check outlines at 300% after any screen-space pass: edge pixels are already mixed and
must be kept as they are.

## 2026-12-23 · A shader that does not compile passes every type check

A variable named `rim` was declared twice in one fragment shader. TypeScript, Biome and
the build passed, and the silk vanished from three pages. Code blocks given to `extend`
share one scope with the `finish` of the material. Prevention:
`valley.ts`, `cape-browser.ts`, `surface.ts` and `visual.ts` now fail on any console
error, proven with a shader broken on purpose. Run the ones that RB-001 lists for the file.

The sky picture was taken in the sun. Anything that mirrors it sharply under rain shows
that sun. Under cloud, use its brightness and drop its colour.

## 2026-12-23 · Separate the physics from the picture before tuning either

Reviewers called the silk stiff several times, and the work went into mesh size,
bending and wrinkles. Much of the stiffness was the shadow map: 8 mm a texel for folds
of a few centimetres. One run with shadows off and one with a small, sharp map showed it
in minutes. Prevention: for each complaint about a material, first draw the same state
with the light, shadow or lens term switched off or made much finer.

A second lamp that only carries a shadow map must be added to the scene after the first.
Three.js numbers lamps in that order, and the wrong one turned the sun off. Its depth
bias is a share of near to far: 0.0002 of 109 m is 22 mm and lit the ground under posts.

## 2026-12-23 · A game stands in the 3D world, not on a photograph

The first version of First Due projected three generated photographs onto simple
models. Stills passed our own review. The owner played it and called it not
realistic at all: the light was frozen, the camera could not move, and flames and
water lay on a picture. The World page already had sun, shadows, ground, trees,
lake and marched fire, and none of it was used.

Cause: the look was judged on stills, and the loaded world was not listed first.
Correction: `yard.ts` puts a cabin of 3D parts into `valley.ts` and draws every fire
with the volumes in `blaze.ts`. Prevention, before a new scene: list what the World
page already loads, build from it, then walk around and play it before showing it.

Traps on the way: noise that follows gas age needs one time scale per fire, or
flames turn into brushed hair. Gas under a roof must go around it. A negative
constant in a shader template needs brackets (`z--1.40`). Two shadow maps and the
lake mirror cost more than all the flames, so a still place redraws them less often.

## 2026-12-24 · What made the night alley of First Due look real

A lamp alone left every face that looked away from it black. Three things fixed it:
`gather` in `night.ts` traces one bounce of the lamp and the sky into a small volume,
the firelight gets a wide bounce term of its own, and the wet ground mirrors the scene
and the flames. The trace ran 2.4 s because its loop made arrays; plain numbers take 0.9 s.

A point lamp that stands for a flame draws one white spot on steel and glass, and it
reads as a bulb. Cap its shine. Under a sodium lamp, light clothes read as bare skin:
choose who waits by the light of the place (`who` in the stage). A drip edge at height
0 puts the ground above every target and the core refuses the stream.

GLTFExporter turns WebP textures into PNG, 47 MB for 13 props. Give it JPEG for opaque
maps and small PNG only for leaves: 8 MB.

## 2026-12-24 · Ground, water and trees of the forest page

- A flat plane that only casts a shadow casts none until `shadowSide` is
  `DoubleSide`. Its front faces away from the sun.
- A mirror sampled with a rippled offset sparkles. Give the mirror target
  mipmaps and average a few samples.
- Rings of a clipmap overlap. The outer ring must sink under the inner one, or a
  pale seam shows at the border. Move the camera low along the seam to check it.
- Relief that only the shader knows buries leaves and stones. Compute the same
  relief in TypeScript for whatever stands on the ground.
- Water needs its own fog, or the far river glows through the haze.
- Open `forest.html#hold` to step the page from a check with `window.forestPage`.
  Without a graphics card one frame takes over ten seconds.
- `valley.ts` and `visual.ts` cannot finish on a machine without a graphics card.
  Build main beside the branch and compare the same screenshots byte by byte.

## 2026-12-24 · A page in one file needs only scripts, WebAssembly and WebGL

A preview frame can block or replace `fetch` and refuse `blob:` pictures.
three.js uses both, so `forest.html` failed three times and blamed WebGL.
`asset` and `bitmap` in `loading.ts` decode the embedded bytes instead. Two fixes
failed because each was checked against a guess that was milder than the frame.
Check every built page in a sandboxed frame with `default-src 'none'; script-src
'unsafe-inline' 'wasm-unsafe-eval'; style-src 'unsafe-inline'; img-src data:;
font-src data:` and `window.fetch` replaced by a function that rejects.
Then compare frames with the build before: a bitmap ignores `flipY`, which turned
the grass over. Give each file sent for review its own name.

## 2026-12-24 · River water that read as a grid

- A repeating wave tile laid in line with the axes shows as rows, and its foam as
  evenly spaced chips. Turn each layer by its own angle, move it on every beat, and
  let calm and rough patches differ. Divide a fade of two copies by
  `sqrt(w*w+(1-w)*(1-w))`, or the waves pulse.
- Read the speed of the water with `smoothly`, not a plain texture read. Its kinks
  at every 1 m cell bend the waves along the cells.
- Do not shift a mirror by the wave slope in world axes. Follow the reflected ray
  and project where it ends, at the bank or the trees. Set the blur with
  `textureLod`; the automatic level breaks into blocks.
- Look from above, from the close view and along the river. Each hid a fault that
  another showed.
- Sunlight that waves gather on the bed belongs to the direct light only, and to
  waves of a hand or more. Over all light and at 1 cm it drew an even black
  scribble that hid the stones, also in the shade.

## 2026-12-24 · Rain that changed nothing

- Rings kept inside their own cell never cross. Add the trains of all drops within
  reach, once per frame, into a small sheet that repeats, and let shaders read it.
- Run a storm for an hour at 1 m before calling rain done. A test of 15 minutes, or at
  4 m, missed a river that jumped to a puddle and a cost that grew sixfold.
- Lay films of the real thing beside the page before judging weather. Five minutes with
  clips of rain showed four faults that no earlier look had found. Links are in
  `RESEARCH.md`, under "Next to films of rain". Keep the clips out of the repository.

## 2026-12-24 · 62 million triangles in one frame

- Count triangles before adding detail. Copies of scans in full detail at every distance,
  drawn again for the mirror and the shadow, made up five parts of six. `crowd` in `flora.ts`
  draws the near ones in full and the rest from a coarse copy.
- A body that the core treats as a sphere needs its drawn shape lowered to the ground when it
  lies flat, or it hovers.

## 2026-12-24 · Trees that fall

- A picture that turns to the camera needs the stem as its axis, or it cannot lean. A lying crown
  drawn as one picture is a cut-out. Seven pictures that stay put around the stem, lit as one round
  crown, hold up to a few metres.
- `#hold` paints the start of a tick, because no time is owed. Pass one more tick before a look at
  anything that moves.
- State that is worked out from other state must be worked out again after a change, or a loaded
  forest differs from the one that was saved. Compare both one tick after a load and at a flood.

## 2026-12-25 · A camera that jerked

- Stills hide it. The camera read the river by whole cells and jumped up to 40 cm sideways in
  one frame. Step a view at 60 frames a second and look at the second difference of its place:
  it should stay under a millimetre.
- Time every frame that carries a tick, not the mean. The forest took 1 ms of a tick and the page
  36 ms to prepare textures, mostly small arrays made per cell. Reuse rows and write plain loops.
- Draw shadows on a change only. One stone that creeps must not count as a change.

## 2026-12-25 · Needles and spray up close

- A picture of a tree is only as good as its nearest view. Look from inside the crown of a fallen
  tree, because the river camera passes through it. Near trees need geometry.
- The seeded generator of the page repeats along lines. Four numbers per drop put thousands of drops
  on a visible grid. A small tile of noise shows a grid too as soon as foam covers metres.
- Paint once before an act in a scripted picture. Places that follow the camera are not set before.

## 2026-12-25 · A slow page, and foam like confetti

- Triangles did not explain a slow page. A shadow map of 4096 by 4096 cost half of each frame,
  because one stone in the river moved and asked for all shadows again, 60 times a second. Count how
  often `key.shadow.needsUpdate` is set while stones roll, after a dig and in a flood. Things
  that move now get new shadows five times a second.
- Hide one group at a time and read a pixel back to time a frame without a graphics card. Set
  aside frames that draw the shadows, or their cost lands on whatever was hidden.
- A mesh that writes no colour still costs its pixels. The leaf roof covered the whole picture.
- Skipping the shadow filter where ten points are hidden put dots on sunny pebbles. Compare the
  close view before and after a cut, not only the river view.
- Foam cut from one threshold of noise looks like confetti. Broken water has a milky body, webs of
  foam that the stream pulls and soft spray, and it fades from body to strings.

## 2026-12-25 · A splash that seemed to run slower than the rest

- The frame rate was the same. The surface and the foam changed only with each tick, ten times a
  second, while drops and camera moved in every frame. Everything that a tick publishes and the eye
  follows needs a mix of the last two ticks. `mixer` in `woodland.ts` does it for the water.
- Hide one part at a time first: the drops cost 6% of a frame and the foam nothing measurable.
- To find steps, add up the change of the pixels between frames at 60 Hz. A peak at every sixth frame
  is a tick that shows. `run` under `#hold` passes time as the page does.
- The level that carries the camera and the mirror jumped with a dig. Let it follow per frame.

## 2026-12-25 · Rain that hardly touched the river

- A drawn count needs a law, not an eye. The page drew one splash in forty and films beside stills
  did not show it from 1.3 m. Look straight down from under a metre too.
- One cause, one source. Splashes and rings came from two separate patterns, so drops fell without a
  ring. Draw all that one event leaves from the same seed: here `landed` in `woodland.ts`.

## 2026-12-25 · A page that never finished without a graphics card

- The valley did not open here in 15 minutes, on main as well. It was not one slow draw. A frame took
  about five seconds, the page kept asking for more, and they queued. Read one pixel back after each
  draw in a test script and it opens in under a minute. Then stop `requestAnimationFrame` and take
  the picture.
- Build main in a second worktree and run the same script on both before calling a failure ours.
- Measure `scrollWidth` at 390 px after adding or renaming a reading. Four long labels pushed the
  forest page 7 px too wide on a phone and nobody saw it.

## 2026-12-26 · Half of every far tree was black

- A flat tree turns to the camera and, in the shadow map, to the sun. The two cut each other along the
  stem, so the half behind the cut was in shade with a ruler-straight edge. Look up the shadow from the
  sunny side of the crown (`shadowmap_vertex` in `flora.ts`) and let round normals shade the rest.
- Placing more things in the middle of `woodland.ts` moved everything placed after them, as all share
  one row of random numbers. Add new things last, or the view that was accepted changes.
- `flora.ts` also draws the trees of the valley. Compare both pages before and after.
- The page lowered its sharpness when a frame was late, and fast time made frames late through the
  laws. The picture then stayed blurred. Adapt only on what the adaptation can change.

## 2026-12-26 · Mist and a sun that moves

- Dense fog was dark because only the direct beam and the sky lit it. Mist turns the beam into light
  from everywhere. Take that share off the lamp and add it to the light of the surroundings, as
  `shine` in `woodland.ts` does.
- Fog at a cell size that was not checked is not a result. The same weather gave mist with 8 m ground
  and none with 4 m. Try both before writing down that mist forms.
- Compare means over the hour. Single moments differ by 0.8 °C as eddies pass.
- Rebuild the SDK after a change of the laws before looking at pages. They carry their own copy.

## 2026-12-27 · Leaves, and things that move

- Ask what a leaf is made of before turning colours. The far picture of a scan can never pass for
  leaves close by. Real twigs were already in the scans: cut them out, stand them where the scan has
  them, and show the picture only beyond them (`bake-trees.ts`, `boughs.ts`).
- A colour map without `SRGBColorSpace` looks washed out, and widening the cover of leaf cards makes
  lettuce. Use the true cover in small copies.
- Scans store positions as whole numbers. Multiply them in place and everything past 1 m wraps.
- When a test page takes long steps, a list that is rebuilt "while something moves" misses the last
  step: the stem lay on the ground and its crown hung in the air. Mark it out of date where the pose
  is written.
- One broken texel in a picture with mipmaps becomes a black block. In the mirror of the river it was
  -32752 on the outline of a tree, in one camera position only, in the software renderer. Freeze the
  camera first, then hide objects one by one, then read the target back. The cause was not found.
  -32752 is what remains when two of four samples hold the lowest half float, so look for a shader that
  runs away on an outline. The water now looks at the sharp mirror there.
- Move wood in the core and let the page draw its pose. What the ground carries along (`follow`) must
  leave it out, or it sinks twice.
- Twigs of a fallen tree were lifted onto the ground and the limbs that carry them were not, so they
  hung apart. Move both ends of a limb with the same rule as its twigs, and look at a fallen tree from 5 m.
- Never cut a list of limbs by thickness alone: the thin limb that bears a thick one goes first.
  `borne` in `bake-trees.ts` keeps each limb after its bearer.
- Before drawing what a thing does to the water, print the flow with and without it. The river passed
  under fallen trees for days because the laws only knew the stem, which lies above the water.

## 2026-12-29 · Rain

- Hang what fills the air on the camera, never on the river or another height of the scene. The rain
  looked right from the water and was absent on every bank. Look from the river, from a bank and from
  under a crown, with calm air and with a storm.
- Lay a still beside a film before tuning. Real heavy rain is thousands of thin faint streaks in uneven
  patches. A few sharp lines read as scratches, and bright dashes far away read as snow: contrast has to
  fall with distance, as more drops share each pixel.
- A splash that covers less than a pixel must be dimmed by its area. At a fixed least width it becomes noise.
- Crowns hold a while before they drip. Let it rain for minutes before judging what is under them.
- `/world` keeps the main thread of a software renderer busy for minutes after it has loaded, so a test
  that asks the page from outside gets no turn and looks like a page that never loads. Time the end of
  loading with an observer inside the page, and serve the released build next to the new one before
  calling either slow. Shared drawing code is quicker to compare alone, with one seed, pixel by pixel.
- A number put into shader text needs its own point: `${5.5}.` became `5.5.`, and one layer of rain
  shipped in 0.0.7 without ever being drawn. The page looked right, so only the console told. Fail a
  page check on every console message of type `error`, and never filter by the words of the message.

## 2026-12-29 · One GLSL source, drawn by WebGPU

- `gpu.ts` gives the WebGPU renderer of three.js our own shaders, and `wgsl.ts` translates them. Write
  materials as before. A page that adds a light, a material feature or a GLSL function the pair does
  not know stops with a message that names it. Add it there, not in the page.
- WebGPU takes eight vertex buffers for one mesh. Pack attributes, or share a buffer. The columns of
  an instance matrix count as one.
- WebGPU refuses a picture with a side of zero, and the film halves its pictures. A window so low that
  the canvas has no height draws nothing until `resize` holds a least size.
- Headless Chromium needs `--enable-unsafe-webgpu --enable-features=Vulkan --use-vulkan=swiftshader
  --use-angle=swiftshader --disable-vulkan-surface --use-webgpu-adapter=swiftshader`. With fewer flags
  compute works, but the canvas destroys the device at the first frame.
- Compare moments, not films: open the page with `#hold`, let the same ticks pass, take the picture in
  the old build and in the new one, and take the mean difference. Paint equally
  often in both, as painting moves the water. This port differs by 0.4 to 1.4
  of 255 in still views, and by 5 close to the river, where the water had moved.
  Hide `navigator.gpu` to see the page without WebGPU.
- Frame time in the software renderer says nothing about a graphics card. The CPU part can be measured:
  replace `device.queue.submit` with an empty function after two frames and time `paint`. On the test
  machine it took 10 ms, against 6 to 7 ms with WebGL, and the largest part is the page reading the ground.

## 2026-12-29 · Leaves that rain moves

- To let minutes of rain pass in a test without a GPU, make the draw calls of WebGL (`drawElements` and its
  kin) or `GPUQueue.submit` do nothing for a while. A paint of the forest then takes 20 ms instead of seconds,
  and the page still passes its own time.
- Scans merge a plant into one mesh. Pieces that share no vertex place can be told apart when the page opens,
  so a leaf can move without baking the scan anew (`bladed` in `leaves.ts`).
- WebGPU gives a mesh eight vertex buffers, and the bushes now use all eight. Put the next number into a texture.
- Tell a leaf from a twig in a scan by its surface over its length times breadth: leaves have over 0.24, twigs under
  0.17. A bent twig is as broad as a leaf, so length and breadth alone take twigs for leaves.
- The browser clock ticks in 0.1 ms. To time something shorter take the mean of some hundred calls, not the middle one.
- Native `costs` in `tests/leaves.rs` reads about half of what the page takes. Time the page.
