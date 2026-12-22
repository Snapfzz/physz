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

See [photographic pages](photoreal-pages.md) for the scene itself.
