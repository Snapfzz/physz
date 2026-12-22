# 2026-12-22 · Traps when changing the playground interface

Applies to [chrome.css](../../packages/playground/chrome.css),
[chrome.ts](../../packages/playground/chrome.ts) and the six page files.

- `chrome.css` and `chrome.ts` are shared by all pages. `build.ts` writes the
  Scenes list, close button and credits into each page. Add a page to its
  `pages` list, with a still in `assets/still-<page>.webp`.
- Letterbox layout: `header` and `.tools` form the bar above the scene, `.dock`
  the bar below it. Nothing lies over the scene except Details and the menus.
- Checks that compare scene pixels must hide `.plate` in the screenshot, then
  compare the `header` text on its own. Text edges differ by a few levels between equal frames.
- The site bar is one source for all of snapfzz.com: `nav` in `build.ts` plus
  [nav.css](../../packages/playground/nav.css). The build writes both to
  `dist/site`, and the landing site inserts them. Change links only there.
- Write site links as `/physz` or `/world`. The hosted copy keeps them. The
  offline copy turns scenes into `world.html` and the rest into full addresses.
- Local servers must map `/world` to `world.html`, as Cloudflare Pages does.
- Code and Details sit outside the inert controls, so they work while the scene
  loads. Recheck 390 px, and a finished throw at 1024 px, after any addition.
- CSS changes letter case. `innerText` returns the changed text, so checks read
  `#tick` with `textContent`.
- "Cannot find module '@snapfzz/physz'" in a fresh checkout means missing
  workspace links. Run `bun install --frozen-lockfile`.

- Every page opens through [loading.ts](../../packages/playground/loading.ts).
  Fetch files with `asset`, call `step` before the first draw and `shown` after
  it. `data-loading` leaves the body only once the GPU has finished a frame.
- `shown` needs animation frames. A check that pauses Playwright's clock or
  replaces `requestAnimationFrame` must drive frames until `data-loading` is
  gone, otherwise it times out. Hidden tabs wait in the same way.
- `build.ts` writes the byte total for the bar. The offline files embed their
  assets, so there the bar shows no total.

See [photographic pages](photoreal-pages.md) for the scene itself.
