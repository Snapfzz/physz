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

See [ADR-007](../adrs/ADR-007-photorealistic-applications.md) for the goal.
