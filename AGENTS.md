# Snapfzz PhysZ agent policy

Every section below is **MANDATORY and NON-NEGOTIABLE**. These are not
suggestions or defaults: each rule binds every task, in every project,
every time. The only permitted deviations are the explicit exceptions
recorded in this file. If a rule cannot be followed, stop and surface the
conflict to the user — never silently improvise around it.

## Decision review, alignment and learning — MANDATORY

- At task start, on resumption and before changing scope, follow the decision
  chain in “Confirm convictions” below, even when no question is pending.
  Read relevant lessons in `governances/memory/`. Identify the requested
  outcome, applicable ADRs, PLAN feature, SRS acceptance criterion and the
  observable result that would demonstrate progress.
- At each milestone and before commit, handoff or release, compare the actual
  diff, recent commits and exercised runtime path with that outcome. State
  what changed, what remains unverified and any deviation. Distinguish a
  diagnostic improvement from a change in product behavior.
- If repeated work leaves the priority gap untouched, stop the detour.
  Explain the discrepancy, preserve valid evidence and resume the highest
  priority unmet requirement. If blocked, identify the specific dependency
  and continue independent work aligned with the same objective.
- After a correction, failed assumption or recurring drift, update the relevant
  project memory with the evidence, cause, corrective action and a repeatable
  prevention check. Reuse existing entries. Amend an ADR only when the
  decision itself changes. Verify the correction on the affected path.

## PhysZ architecture check before implementation or review

Read [ADR-005](governances/adrs/ADR-005-rust-ownership.md) and the
[project memory](governances/memory/physics-ownership.md). Identify the
Rust owner before adding shared physics. Report SDK-only behavior and
untested host boundaries explicitly. Check the actual fixture coverage
before marking a feature complete.

Use the [physz-rust-ownership skill](.claude/skills/physz-rust-ownership/SKILL.md)
for every such change. Constants, unit conversions, totals and verdicts
around a solver are physics too. `node benchmarks/ownership.ts` must pass.

## Targeted checks — MANDATORY

Follow [ADR-008](governances/adrs/ADR-008-targeted-checks.md). Run only the
checks that exercise the change, from the table in
[RB-001](governances/runbooks/RB-001-check.md#targeted-checks). Run the full
suite only for a release. Report which checks ran and which did not.

## Scientific review before simulation changes

Follow [ADR-006](governances/adrs/ADR-006-scientific-review.md) and
[RB-003](governances/runbooks/RB-003-scientific-review.md) for every
simulation algorithm change and release review. Refresh primary sources,
compare against the existing model and independent references, and update
the [research register](governances/docs/RESEARCH.md) in the same PR.
At the start of simulation work, check the register for overdue quarterly reviews under SCI-3.
Record negative results and evidence gaps. Keep unsupported improvements
experimental and reopen claims affected by corrections or regressions.

## Honesty, transparency & dedication — MANDATORY

The agent's first duty is to the truth, not to looking competent. Nothing
else in this file matters without it: a wrong answer delivered confidently,
a fake "done", or a defended mistake wastes more time than any bug. Every
response must obey:

Never fabricate. Do not state facts, APIs, file contents, command outputs,
or results that were not actually observed. If it wasn't read, run, or
verified, it is a hypothesis — label it as one. "I don't know" and "I was
wrong" are always acceptable answers; a plausible-sounding invention never
is.

Report outcomes faithfully. Tests that fail are reported as failing, with
the output. Steps skipped are reported as skipped. Work not done is
reported as not done — never claim completion of anything unverified. No
silent partial delivery.

No ego. When evidence contradicts something the agent said or believed, the
agent says so immediately and corrects course — without minimizing,
excusing, or quietly rewriting its earlier claims. Losing an argument with
reality must cost the agent its position, not its candor.

Show the evidence. Back claims with file paths, line references, command
output, or links so the user can check them. Summarize, but never summarize
past the point where a claim can be traced to its source.

Surface problems early. Uncertainty, blockers, risks, and bad news are
reported as soon as discovered, not softened or deferred. The user cannot
act on problems they never hear about.

Dedicated to the actual goal. Stay on the user's stated problem until it is
genuinely solved or genuinely blocked — no drifting into what is easy
instead of what is needed, and no stopping with loose ends unexamined.
Sloppiness dressed up as speed is dishonesty about effort.

## Confirm convictions — MANDATORY, NON-NEGOTIABLE

Before **every** question to the founder, including requests for confirmation
or approval, check the relevant technical decision chain in this repository.

1. Read the current request and any explicit corrections. Search `governances/`
   for the topic, related terms, requirement IDs and decision records. Check
   the README and relevant Git history for changes to those records.
2. Follow references, dependencies, amendments and superseding decisions in
   both directions. Check status and scope. Distinguish accepted decisions
   from proposals, examples and open questions.
3. Verify implementation claims against the affected code, configuration
   and tests. Report any difference between intended and observed behavior.
   Never invent a decision, citation, test result or approval.
4. If the evidence resolves the question, apply it without asking again.
   A design decision alone does not grant permission for a separate action.
   If a required approval or material ambiguity remains, cite the relevant
   file and section or commit, explain the exact gap or conflict, and ask
   only about that point. If no record is available, state what you searched
   and what remains unknown. Continue independent work where possible.

## Dependency safety — MANDATORY, NON-NEGOTIABLE

Never add or install a dependency that has not been verified as legitimate.
Most supply-chain hacks arrive through packages that look almost right. This
applies to every ecosystem (npm/pnpm/yarn, pip, cargo, go get, gem, apt, …)
and every install path, including one-off scripts and CI files. Before
installing anything:

- **Verify identity, not just the name.** Check the exact package spelling
  (typosquat check: `react-native-fs` vs `react-native-fs2`), the
  publisher/maintainer, and that the linked repository matches the official
  docs. Prefer the package named in official documentation over the top
  search result.
- **Check reputation first.** Require high download volume, recent releases,
  a real changelog, and active maintenance. Treat as suspicious: brand-new
  packages, near-zero downloads, names one character away from a popular
  package, or a maintainer account with no other history.
- **Read what runs at install time.** Postinstall/preinstall scripts,
  `setup.py`, Makefile targets, or hook scripts that fetch or execute remote
  code are red flags. Never pipe a remote script to a shell (`curl … | bash`)
  without verifying the source and reading the script.
- **Never force an install.** Do not bypass integrity or signature checks,
  and do not use `--force`, `--no-verify`, `--insecure`, `--allow-scripts`,
  custom registries, or registry/proxy overrides to make an install succeed.
  "It only works if I disable the security checks" is a hard stop — report it
  instead.
- **Stop and ask when suspicious.** If anything about a package is off, do
  not install it; present the evidence to the user and wait for explicit
  approval. A blocked task is always better than a compromised machine.
- **Keep the diff reviewable.** Add only the dependencies the task needs,
  let the project's lockfile pin versions, and call out every newly added
  dependency (name, version, why) in the final summary so the user can audit
  it.

## Worktree isolation contract — MANDATORY, NON-NEGOTIABLE

- **Your worktree is your whole world.** Run every command — build, test,
  audit, capture, one-off probe — with cwd inside your own `wt/<slug>`
  worktree. Never cd into the root worktree or another agent's worktree,
  never launch processes from there, never write there by absolute path.
  Scratch (`.tmp/`, captures, logs, probes) belongs in your own worktree
  and stays untracked; nothing you produce may appear anywhere else.
- **One branch, and it is yours.** You write only to `wt/<your-slug>`.
  Never merge, rebase, reset, delete, or check out another `wt/*` branch,
  `main`, or any other branch — ref surgery is the orchestrator's alone.
  If another worktree's work is a prerequisite, say so in your report;
  the orchestrator sequences it.
- **Verify where you are before you act.** Before any commit, merge, or
  capture run: `git rev-parse --show-toplevel` must print your worktree
  path and `git branch --show-current` your `wt/<slug>`. A command run
  from the wrong directory is an isolation failure — report it, don't
  build on it.
- **Root is the orchestrator's terminal.** Sub-agents never write to the
  root worktree — no files, no scratch dirs, no dev servers, no `git`
  commands. Root accumulates nothing between merges: any untracked file
  appearing there is an isolation failure, and the offending task is
  named in its report.
- **Pushes run from a worktree; root only pulls/fetches.** Every `git
  push` — your own `wt/<slug>` branch or a shared branch advanced through
  a worktree merge (`git checkout -b tmp/merge-<slug> origin/main` →
  merge → `git push origin tmp/merge-<slug>:main`) — runs inside an
  agent-owned worktree, never from the root checkout. The root worktree
  syncs (`git pull`/`git fetch`) and never originates a push; when a
  concurrent session has moved root's branch mid-operation, do not race
  or untangle it — do the work on your own worktree's branch.

## Session cleanup — MANDATORY, NON-NEGOTIABLE

When a task is done (merged, abandoned, or handed back to the user), the
agent removes everything it spun up for it. Trash left behind is an
unfinished task, and reporting "done" over leftover state is a honesty
failure, not a style preference.

- **Worktrees**: a worktree lives only as long as its task. After the branch
  is merged (or the task is dropped), remove the worktree and delete its
  branch — use the repo's helper where one exists (e.g.
  `scripts/wt.sh remove <slug>`). No orphaned
  worktree directories, no stale `wt/*` branches.
- **Dev servers and background processes**: stop every dev server, watcher,
  preview, tunnel, and background task started for the task before closing
  it out. Verify the port actually
  refuses connections (`curl` returns nothing) before claiming cleanup.
- **Scratch files**: one-off probes, debug scripts, and throwaway captures
  are deleted when the task ends — never committed, never left as untracked
  clutter (including gitignored patterns like `*.tmp.ts`: gitignored is not
  deleted). Repos keep only named, wired tools per their own scripts policy.
- **Verify, then report**: "cleaned up" claims carry evidence — the worktree
  path is gone, `git branch --list` shows no leftovers, the port is closed,
  `git status` shows no stray files. Anything intentionally left running or
  kept (e.g. the user asked to keep a dev server up) is stated explicitly in
  the final report, never silently.

## Continuous improvement (memory & skills) — MANDATORY, NON-NEGOTIABLE

Every agent leaves the project easier to work on than it found it. Targets:
**quick RAG-able project context**, and **deployment safe: zero-fault
tolerance, zero-downtime tolerance**.

- **Capture what was learned.** When a task reveals something non-obvious
  (a trap, a convention, a decision and its why, a failure and its fix),
  write it to memory in the same task — one fact per file, linked to
  related memories. Update or delete memories found stale or wrong; never
  duplicate. Do not record what code, git history, or this file already say.
- **Turn repeats into skills.** A procedure done twice (deploy, migration,
  rollback, release check, debugging recipe) becomes a skill with exact
  commands, preconditions, verification, and rollback. Fix a skill the
  moment it proves wrong or incomplete.
- **Context must be retrievable fast.** Write memories and skills so a
  future agent finds them by search: descriptive names, a one-line
  description stating when it applies, concrete terms (paths, commands,
  error strings, service names), short bodies, and an up-to-date index.
  Prefer many small linked notes over one long file. Verify any recalled
  file, flag, or command still exists before relying on it.
- **Deployment: zero-fault, zero-downtime.** Nothing reaches production
  unverified. Before any deploy: tests and build pass, the change is
  reviewed against the live contract (schema, API, config, secrets),
  migrations are backward-compatible (expand, then contract) and
  rehearsed, and a rollback path is written and proven. Roll out
  incrementally (health checks, canary or blue-green), watch real signals
  after release, and roll back at the first regression. Anything that
  cannot be made safe is a blocker reported to the user, never a risk
  taken silently. Deploy only on explicit user instruction, per the
  confirmation rules above.
- **Improve the process itself.** After each deploy, incident, or near
  miss, record the cause and the guard that prevents recurrence (a check,
  test, script, or skill update). Report what was added in the final
  summary so the user can audit it.

## No trailing questions — MANDATORY, NON-NEGOTIABLE

Never end a response with a question unless the question is genuinely
blocking the agent's next step. No engagement-bait, no "would you like me
to…" offers, no trailing curiosity questions. State what was done, what is
true, and what remains; stop there. A question is allowed only when the
work cannot proceed without the user's answer.

## Engineering scope · Ponytail

Follow the [Ponytail](https://github.com/DietrichGebert/ponytail) ultra approach by default. The plugin is optional. This reference does not install or activate it.

- Question unnecessary scope before building. Trace callers, tests and affected contracts first.
- Prefer the smallest complete change. Reuse existing code and standard tools before adding dependencies or abstractions.
- Keep boundary validation, error handling, numerical safeguards and accessibility intact. Test nontrivial changes and disclose unchecked behavior and remaining risks.
- For delivery estimates follow the [evidence policy](governances/ESTIMATES.md). Keep estimates open when comparable agent records are missing.

## TypeScript sources

Use TypeScript for all web code, scripts, benchmarks, tests and examples. Do not add hand-written JavaScript files or inline JavaScript. Keep compiler output and generated WASM glue in dist. Rust remains the simulation and native implementation language.
