# 2026-12-22 · Traps when changing the playground interface

Applies to [chrome.css](../../packages/playground/chrome.css),
[chrome.ts](../../packages/playground/chrome.ts) and the six page files.

- `chrome.css` and `chrome.ts` are shared by all pages. `build.ts` writes the
  Scenes list, close button and credits into each page. Add a page to its
  `pages` list, with a still in `assets/still-<page>.webp`.
- The scene fills the window and the panels lie over it. Checks that compare
  scene pixels must hide `.plate` in the screenshot, then compare the `header`
  text on its own. Text edges differ by a few levels between equal frames.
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
