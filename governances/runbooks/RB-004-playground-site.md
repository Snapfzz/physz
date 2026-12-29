# Playground site

The only public address is https://snapfzz.com. It is the Cloudflare Pages
project `snapfzz-landing-page`, built from the private repository
`Snapfzz/snapfzz-landing-page`. That build copies the eight playground pages from
`dist/site` here and serves them at /world, /playground, /elements, /cloth,
/throw, /boxing, /firefighter and /forest. Never create a second project for the playground. SDK
packages and engine plugins follow [RB-002](RB-002-candidate.md).

/forest is new. Every page links to it, so the build of the site repository must copy it
before the first deployment that contains it, or the link leads nowhere.

## Before

1. Deploy only on explicit owner instruction, from clean pushed commits of both
   repositories.
2. Pass the [targeted checks](RB-001-check.md#targeted-checks) for every page and
   model changed since the last deployment ([ADR-008](../adrs/ADR-008-targeted-checks.md)).
3. Run `bun run playground` here, then in the site repository
   `PHYSZ_DIST=<this checkout>/dist/site bun run build`.
   If a scene changed its look, run `node capture.ts` there first. It records
   the clips, posters and link previews from this build.
4. `find dist -size +25M` prints nothing.
5. Serve that `dist` on 127.0.0.1 and open the landing pages and all eight
   playground pages. Require no failed request and no page error.
6. `wrangler whoami` must name the project owner's account.

## Deploy

From the site repository:

```sh
wrangler pages deploy dist --project-name snapfzz-landing-page --branch main \
  --commit-hash "$(git rev-parse HEAD)" --commit-dirty=false
```

## After

Repeat step 5 on **https://snapfzz.com**. A `pages.dev` address is no evidence.
Look at one screenshot of /world from that address before you report a
deployment.

## Rollback

`wrangler pages deployment list --project-name snapfzz-landing-page` lists
earlier deployments. Roll back in the dashboard or deploy again from the
previous commits.

## Rebuild and test Alpine Valley

Rebuild the scanned assets with `PLAYWRIGHT_HOST=/path/to/host bun
packages/playground/bake.ts <cache directory>`. It downloads CC0 files from
Poly Haven, checks each MD5 digest and writes `assets/`.

Export `models/alpine.pipe` from the playground directory with Bob
`fbf9854ed4dabd3878961c0d22536ad9e3d58404` using
`bob eval --scene --out models/alpine.glb models/alpine.pipe`.
Bob supplies the props. Unused parts were removed from the GLB and its recipe
on 2026-12-22 without a new Bob export. Three.js shapes the terrain, places
the scans and binds both cloth sheets to PhysZ.
Run `PLAYWRIGHT_HOST=/path/to/host node benchmarks/valley.ts` after
building to capture the cameras and compare displayed metrics on replay.

The base checkout uses Bob vegetation. To reproduce the optional Tripo3D birch in 0.0.1, copy `models/birch.glb` from the archive into `dist/birch.glb` before building. Check its SHA-256 against `b585ace9c9527f8f7b1b0e74723058c6d026639c09e6ba53a64164e7b009b5d5`. The [leaf renderer](../../packages/playground/birch.ts) uses this asset's UVs and bark colors. The original GLB contains fused clusters. Only the running scene shows the separated blades, veins and matte undersides. No leaf contact or bending is simulated.

For an offline regression test, set `PHYSZ_OFFLINE_DIR` to the extracted folder and rerun the `valley.ts` command above from the same checkout with matching model inputs. The test disables networking and checks replay, model downloads, editor contents and SDK navigation targets.
