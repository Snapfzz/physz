# ADR-013 · Usage and governance live apart

Accepted 2026-12-29 on the owner's instruction. Supersedes the documentation location in [ADR-002](ADR-002-docs.md) for usage documents.

**Context.** `governances/docs/` held guides for people who use PhysZ beside the plan, requirements and evidence of the people who build it. A user had to read past both to find an install command.

**Decision.** `docs/` answers "how do I use PhysZ": install, examples, input formats, SDK calls. `governances/` answers "how is PhysZ run": decisions, plan, requirements, architecture, research, model review, runbooks and lessons. The package README on npm links to `docs/` for use. A page that would serve both is split, and each half links to the other. HRLWM uses the same layout.

**Consequences.** `governances/docs/GETTING-STARTED.md` stays as a pointer, because the npm README of 0.0.8 and earlier links to it and cannot be changed. Release trials and the upkeep of playground assets moved from the guide to [RB-002](../runbooks/RB-002-candidate.md) and [RB-004](../runbooks/RB-004-playground-site.md).
