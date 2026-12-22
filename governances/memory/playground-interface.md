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
- Scores grow while you play. Give `.score` its own row, otherwise the bar wraps
  and the scene changes height in the middle of a throw.
- Write links to the product site as `href="site:physz.html"`. `build.ts` makes
  them relative in the hosted copy and absolute in the offline copy.
- Scenes, Code and Download sit in the first row of the bar, outside the inert
  controls, so they work while the scene loads. Recheck 390 px after any
  addition there.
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
