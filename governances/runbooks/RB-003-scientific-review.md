# RB-003 · Review a simulation algorithm

Applies to physics laws, material parameters, discretization, integration, coupling, contact, approximations and optimization that can change numerical results. Follow [ADR-006](../adrs/ADR-006-scientific-review.md).

1. **Start from the decision chain.** Read the current PLAN, SRS, model revision, Rust owner, prior review and failing or limiting fixtures. State the physical question, units, regime and suspected error. At the start of simulation work, compare active models with the register. Flag any model missing a review for the previous quarter or an earlier due date. Review overdue models first. Each quarter and before release, inventory all active models, including unchanged ones. Record the next due quarter and owner for each open gap. A failed search remains open.
2. **Search beyond the existing bibliography.** Refresh the search for original work, later refinements, independent replication, negative findings, corrections and retractions. Record date, queries, repositories consulted and access limits. Use domain journals, peer-reviewed conferences, standards bodies, national laboratories and university archives worldwide. Examples include ACM Digital Library, Eurographics, ASME, AGU, APS, NASA and NIST. Select by relevance, methods and evidence. Use indexes for discovery. Read the original source and identify its version, section or equation. Label preprints and distinguish university hosting from publication review. Never infer a result from a search snippet or AI summary.
3. **Compare methods.** Record authors, year, venue, persistent link, assumptions, discretization, stability limits and competing explanations. Explain applicability to the target regime. Separate reported findings from local reproductions. Check licensing before importing code, data or assets. Cite the method even for an independent implementation.
4. **Define acceptance before tuning.** Fix a baseline commit, candidate revision, independent analytic or measured reference, held-out cases, tolerances with units, convergence and stability criteria, conservation residuals, performance and memory budgets. Specify hardware, precision, seeds, time and space resolutions and sample count. Mark uncalibrated parameters. Where a baseline is absent, start from the reference case and record the gap.
5. **Implement and compare.** Use the shared Rust owner. Run the same fixtures on baseline and candidate across claimed bindings. Check resolution refinement, boundary and failure cases, replay, latency distribution and peak memory. Preserve commands and raw results under benchmarks. Record unsuccessful trials. A passing parity test establishes agreement only. Keep evaluation data separate from calibration data.
6. **Decide and revisit.** Append a dated entry to the register, link the affected feature, SRS IDs, implementation and evidence, and state adopt, retain, reject or defer with reasons. Document residual risk, next trigger and rollback. Adopt only after reproducible improvement on a declared objective, mandatory gates passing and independent review. Update PLAN, SRS and affected API docs, version changed behavior and preserve historical evidence. If sources are unavailable, record what could not be verified and leave the claim open.

At every applicable PR, cite the register entry and outstanding evidence. At release, record the reviewed model inventory, gaps and follow-up owners. Reopen any affected claim when a source is corrected or withdrawn.

## Inventory check

Update [MODELS.md](../docs/MODELS.md) when adding, moving or deleting
model sources. Run `node benchmarks/requirements.ts` to reconcile paths
and report open groups and overdue quarters (UTC). A due quarter remains
current through its final day. Run `node benchmarks/requirements.ts --require-review`
independently if a preceding release check fails. Preserve model-review-v1.
An empty list still requires checking the register for dated revisions,
evidence, independent verdicts and changes within existing files. Classify
new physical laws as models even if implemented inside an adapter.

### Source revisions

Run `node benchmarks/requirements.ts --review-revisions` from the root.
After independent approval, put the group's 64-character SHA-256 value,
a space, a middle dot, a space and the exact dated level-two RESEARCH.md
heading without its Markdown prefix in the reviewed row's evidence cell.
The digest includes sorted relative paths, byte lengths and file contents.
Any source edit, including embedded tests, or a missing heading reopens
the group in model-review-v1 and blocks strict review. Reassess the diff
before replacing the recorded digest. Inspect external dependencies,
fixtures, evidence text and reviewer independence manually. A matching
digest alone cannot establish approval.

Use a unique heading such as `2026-12-21 · F48 · Rust distance pass`.
Retain every separator after the digest. Strict release review requires
a decision dated in the current UTC quarter, through today. A group can
be due this quarter without being overdue yet and still need a fresh
decision for release. A future or invalid date also reopens the group.
