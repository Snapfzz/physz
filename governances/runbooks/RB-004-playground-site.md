# Playground site

Hosts the browser playground on Cloudflare Pages, project `snapfzz-physz`,
at https://snapfzz-physz.pages.dev. This publishes demonstration pages only.
SDK packages and engine plugins follow [RB-002](RB-002-candidate.md).

## Before

1. Deploy only on explicit owner instruction, from a clean pushed commit.
2. Pass the [targeted checks](RB-001-check.md#targeted-checks) for every page and
   model changed since the last deployment ([ADR-008](../adrs/ADR-008-targeted-checks.md)).
3. `dist/site` must hold no file above 25 MiB:
   `find dist/site -size +25M` prints nothing.
4. Serve `dist/site` on 127.0.0.1 and open all six pages. Require no failed
   request and no page error.
5. `wrangler whoami` must name the project owner's account.

## Deploy

```sh
wrangler pages deploy dist/site --project-name snapfzz-physz --branch main \
  --commit-hash "$(git rev-parse HEAD)" --commit-dirty=false
```

## After

Open all six pages on the public address and repeat step 4. Compare one
frame per page with the local frame.

## Rollback

`wrangler pages deployment list --project-name snapfzz-physz` lists earlier
deployments. Each keeps its own address. Roll back in the dashboard or deploy
again from the previous commit.
