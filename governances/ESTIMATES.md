# Evidence policy for agent estimates

Apply to all delivery, effort and cost estimates. Performance targets and acceptance tolerances are design criteria. Performance claims require actual measurements.

## Evidence ledger at 0.0.1

| Agent-attributed commit | Observed change | Limitation |
|---|---|---|
| [f3622c2](https://github.com/Snapfzz/physz/commit/f3622c2) | Workspace setup and thermal implementation | Multiple scopes, no recorded start or active duration |
| [32fd6d9](https://github.com/Snapfzz/physz/commit/32fd6d9) | English documentation and licensing | Not comparable to runtime work |
| [1f7b354](https://github.com/Snapfzz/physz/commit/1f7b354) | Workspace version alignment | Metadata change only |

Inspect with `git log --no-merges --format='%H %aI %s %(trailers:key=Co-Authored-By)'`. The attribution comes from commit trailers. Earlier unlabelled commits need linked agent evidence to qualify. None of these records establishes feature effort. The previous person-day forecast is withdrawn.

## Forecast procedure

1. Record one observation per accepted feature. Include feature ID, agent/model if known, base and accepted SHAs, linked evaluation and review, UTC work intervals, interruptions, retries, compute usage if measured, environment and scope. Keep sensitive logs private.
2. Verify ancestry and diff. Group fixes into their feature. Exclude merges, duplicate cherry-picks, unrelated work and missing evidence. Commit timestamps do not measure work. Count overlapping time once for elapsed duration. Report agent effort separately.
3. Require at least three independent comparable accepted features with verified intervals for a numerical forecast. This is a governance threshold. Match workload, agent, tooling and test scope. Otherwise mark **unestimated** and identify missing evidence.
4. Cite each sample and show sample count, observed durations, median, observed range, exclusions and assumptions. A range is historical evidence, not a guarantee. For cost require measured usage and applicable rates. Do not extrapolate from lines changed or commits per hour.
5. Store the dated forecast alongside the feature record. After acceptance append actual duration, error and reason for deviation. Review changes to assumptions. Never replace the original forecast silently.

## Validation time · excluded from feature forecasts

On 2026-12-21, a clean detached checkout of de2e959 on gumpbox-dev ran
`/usr/bin/time -p bun run release:check` from 14:54:54 to 14:55:45 UTC.
One run took 51.34 s elapsed, 109.35 s user CPU and 16.17 s system CPU.
The frozen Bun 1.4.5 install ran separately. The candidate stage passed
and the [strict checks](../benchmarks/results/gates-de2e959.jsonl) exited 1.
This measures command execution only. It excludes investigation, implementation,
independent review and deployment. No accepted feature duration follows from it.
