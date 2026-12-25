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
