# Technical governance

How PhysZ is run. To use PhysZ, read [docs](../docs/GETTING-STARTED.md).

[Physical world models](docs/WORLD-MODELS.md) · [Feature plan](docs/PLAN.md) · [Requirements](docs/SRS.md) · [Architecture](docs/ARCHITECTURE.md) · [Documentation layout](adrs/ADR-013-usage-docs.md)

Snapfzz maintainers review technical changes. The owner approves license selection, public API breaks, publication and release. Do not include customer data, secrets or commercial service code here.

## Decisions and project memory

- [ADR-014 · The web is built for WebGPU, engines use their modern renderer](adrs/ADR-014-webgpu-default.md)
- [ADR-013 · Usage and governance live apart](adrs/ADR-013-usage-docs.md)
- [ADR-012 · One set of laws, two builds](adrs/ADR-012-two-builds.md)
- [ADR-011 · Whole before rich](adrs/ADR-011-whole-before-rich.md) · [Plan of the first universe](docs/UNIVERSE.md)
- [ADR-010 · PhysZ makes universes](adrs/ADR-010-vision-and-output.md)
- [ADR-009 · What PhysZ owns when an application shows a person](adrs/ADR-009-framework-boundary.md)
- [ADR-008 · Targeted checks during work, full checks at release](adrs/ADR-008-targeted-checks.md)
- [ADR-007 · Physics for photorealistic applications](adrs/ADR-007-photorealistic-applications.md)
- [ADR-006 · Continuous scientific review](adrs/ADR-006-scientific-review.md) · [Procedure](runbooks/RB-003-scientific-review.md) · [Research register](docs/RESEARCH.md)
- [Playground site](runbooks/RB-004-playground-site.md) · Deploy and roll back the public demonstration
- [ADR-005 · Rust ownership and binding acceptance](adrs/ADR-005-rust-ownership.md)
- [Review lesson · SDK demos and incomplete core coverage](memory/physics-ownership.md)
- [Cloth solver · convergence, jitter and tolerances](memory/cloth-solver.md)

## Physical model review

Follow [ADR-004](adrs/ADR-004-observed-phenomena.md). For each new mechanism, identify the conserved or exchanged quantities, initial and boundary conditions, state owner, units, assumptions and validity limits. Name the measurements that support each reported phenomenon. Check that removing a passive observer leaves the physical trace unchanged. Treat external interventions as recorded inputs.

## Contributions

Branch from current main. Use Conventional Commits such as `test(thermal): cover disconnected bodies`. Include the motivation, affected packages, evidence from [RB-001](runbooks/RB-001-check.md) and rollback in the review. A reviewer other than the author approves changes before merge. Do not approve your own release.

For a new dependency boundary, solver, serialization format or breaking API, propose an RFC in the review with alternatives, risks and acceptance criteria. Record the accepted outcome in adrs/ADR-NNN-topic.md with context, decision and consequences. Supersede merged records by linking a new record. Keep procedures in runbooks/, current architecture in governances/docs/ and usage in the root docs/.

## Compatibility and release

Track Rust and web API versions explicitly. Before 1.0 signal breaking changes with a minor bump. After 1.0 use SemVer and reserve breaking changes for major releases. Document replacements for at least one minor release before removal unless an urgent security fix prevents it. Version fixture schemas separately. Never silently reinterpret a unit.

Review lockfiles, target-specific dependencies, WASM output and bundled assets. Prefer MIT, BSD and Apache-2.0. Record obligations before shipping. Keep publish disabled until the owner approves the notices and exact release under [Apache-2.0](../LICENSE). Report vulnerabilities privately to the maintainer before public disclosure. Provide a minimal sanitized reproduction.

[ADR-001](adrs/ADR-001-workspaces.md) records the repository boundary.

Follow the [agent estimation policy](ESTIMATES.md) for forecasts. Link each feature to its requirements and acceptance evidence.
