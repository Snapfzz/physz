# 2026-12-22 · Verify a deployment on the address people open

**What happened.** The owner opened snapfzz.com and still saw the old playground
after several reports that it was live. An agent had created a new Pages
project, `snapfzz-physz`, and checked only its pages.dev address. The domain
belongs to `snapfzz-landing-page`, which carried its own older copy.

**Cause.** Nobody listed the existing Pages projects and domains before creating
one, and this repository never mentioned the site repository.

**Prevention.** Before the first deployment of anything, run
`wrangler pages project list` and read the domains column. Reuse the project
that owns the domain. Report "live" only after opening the page on
https://snapfzz.com. [RB-004](../runbooks/RB-004-playground-site.md) holds the
steps. The extra project was deleted the same day.
