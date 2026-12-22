# ADR-008 · Targeted checks during work, full checks at release

Accepted 2026-12-22 by the owner. Changes when [RB-001](../runbooks/RB-001-check.md) runs, not what it covers.

## Context

`bun run check`, both parity suites, three engine players and the browser captures ran after most edits. They held the build machine for many minutes and mostly exercised code the edit could not reach.

## Decision

- **While working, before a commit and in a pull request,** run only the checks that exercise the changed behavior, picked from the [table in RB-001](../runbooks/RB-001-check.md#targeted-checks). Formatting, lint and type checks cover the affected language.
- **For a release,** run every check: `bun run check`, native, parity, all engine players, browser checks and the gates in [RB-002](../runbooks/RB-002-candidate.md). A release publishes an SDK package or engine plugin, or tags a version. One failure blocks it.
- **For the public playground site,** run targeted checks for the pages and models that changed, then the six-page smoke test in [RB-004](../runbooks/RB-004-playground-site.md). The site is a demonstration, not a release.
- A changed algorithm still needs its fixture, its reference comparison and the review in [ADR-006](ADR-006-scientific-review.md).
- Do not start a full run on your own initiative between releases. If an edit reaches further than the table suggests, add the specific check and say why.

## Consequences

Work moves faster and the shared machine stays free. A regression outside the chosen checks can survive until the next release, and finding its commit then costs more. Each commit or pull request therefore names the checks it ran and the ones it did not. Never describe a targeted pass as a full pass.

A release that fails after long targeted work is bisected with the failing check only.
