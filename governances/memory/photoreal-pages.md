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
