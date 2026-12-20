# Snapfzz PhysZ agent rules

Read [technical governance](governances/README.md) and [the plan](docs/PLAN.md). Keep CLAUDE.md as a relative symlink to AGENTS.md.

- Scope this repository to the reusable framework. Business decisions live in solo-engineer-hq. Hosted service code, credentials and private game traces stay out.
- Keep Rust crates and Bun packages directly under packages/. Put plans in docs/, policies and decision records in governances/, correctness scenarios in evals/ and measurements in benchmarks/. Keep unit tests near code.
- Use a topic branch and Conventional Commits. Inspect changes before editing. Preserve unrelated work. Do not push, merge, publish, register names or change licensing without explicit owner approval.
- In the founder workspace edit sources on the Mac. Start ~/Workspace/Services/Tart/GumpboxDev/start-vm.sh --headless and issue the guest command in the same shell. Verify gumpbox-dev over pinned SSH. Install, build, test and serve only in isolated guest copies. Never mount host folders or transfer credentials or company files. Report VM blockers.
- Core owns units and timing. Modules declare inputs and outputs. Adapters own engine conventions. Keep a single solver per body and one clock per world. Reject invalid inputs at boundaries. Use SI internally and stable tick ordering.
- Keep runtime offline. Do not add starter generation, a CLI or framework dependencies without a concrete use. Pin dependency versions centrally and review transitive licenses and notices.
- Every model needs domain assumptions, an independent reference, units, edge cases, tolerances and a workload. Record target and revision. Never promote an unreviewed baseline or claim cross-platform determinism from a single run.
- Follow [RB-001](governances/runbooks/RB-001-check.md). Report checks run, skipped checks and risks. Document API changes and migration in the same change.
- Follow the [agent estimation policy](governances/ESTIMATES.md) for every forecast. Cite comparable accepted agent commits and measured work intervals. Mark insufficient evidence unestimated. Never infer effort from gaps between commits.
