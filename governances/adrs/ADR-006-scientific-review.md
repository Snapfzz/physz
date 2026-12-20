# ADR-006 · Continuous scientific review of simulation algorithms

Accepted 2026-12-20. Extends [Rust ownership](ADR-005-rust-ownership.md) and [observed phenomena](ADR-004-observed-phenomena.md).

## Context

A passing regression test can preserve an inaccurate model. A paper can also show a gain under assumptions that do not hold for a PhysZ workload. Both evidence streams matter.

## Decision

Agents shall revisit the scientific basis of each affected simulation algorithm when planning, implementing or reviewing a change. Revisit active models at release review and reopen decisions when contradictory evidence, corrections, unexplained residuals or failures appear. Use [RB-003](../runbooks/RB-003-scientific-review.md) and maintain the [review register](../docs/RESEARCH.md) in the same change.

## Consequences

Keep a traceable history of adopted, rejected, retained and deferred approaches. A newer publication alone never warrants replacement. An unverified candidate remains experimental. Record the limits of existing models as they are reviewed. Do not grant retrospective validation to unreviewed features.
