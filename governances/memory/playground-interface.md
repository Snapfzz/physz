# 2026-12-22 · Traps when changing the playground interface

Applies to [pages.tsx](../../packages/playground/pages.tsx),
[ui.tsx](../../packages/playground/ui.tsx),
[controls.tsx](../../packages/playground/controls.tsx),
[chrome.css](../../packages/playground/chrome.css) and
[chrome.ts](../../packages/playground/chrome.ts).

- Every control, panel, table and dialog on snapfzz.com is a Goozz UI component,
  material `business` (owner decision, 2026-12-23). Palette `black` covers the
  playground, the site bar and dark bands, `white` the product pages (owner, same day). Take
  colours, radii and type from `--gz-*`. Put resets in `@layer base`, otherwise
  they override the Goozz layers.
- `pages.tsx` holds the six pages as TSX. `build.tsx` renders them to static HTML,
  so a page shows its panels before any script runs. Add a page there, with a
  still in `assets/still-<page>.webp`. Record that still again when the scene
  changes. The old ones kept a pink cloth for days.
- Each Goozz control follows a native input, select or checkbox behind it
  (`.native`). Scene scripts, checks and recordings read and set the native one.
  A script that sets `.value` or `.checked` without firing `input` or `change`
  must dispatch `new Event("sync")`, otherwise the visible control keeps the old
  value.
- Width rules in `chrome.css` come before the phone block and must not be more
  specific than it. Use `:where()` for a rule that names one page. A `:has(#gust)`
  rule once pushed the valley sliders off a phone screen, with all checks green.
- Goozz controls take Space and arrow keys. A page shortcut returns early when
  `event.defaultPrevented` is set.
- A default that is physics (gravity, density) comes from the Rust profile, also
  in TSX. The ownership check reads `.tsx` files.
- Letterbox layout: `header` and `.tools` form the bar above the scene, `.dock`
  the bar below it. Nothing lies over the scene except Details and the menus.
- Checks that compare scene pixels must hide `.plate` in the screenshot, then
  compare the `header` text on its own. Text edges differ by a few levels between equal frames.
- The site bar is one source for all of snapfzz.com: `Nav` in `pages.tsx` plus
  [nav.css](../../packages/playground/nav.css). The build writes both to
  `dist/site`, next to `goozz.css`, and the landing site inserts them. Change links only there.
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
- `build.tsx` writes the byte total for the bar. The offline files embed their
  assets, so there the bar shows no total.

See [photographic pages](photoreal-pages.md) for the scene itself.
