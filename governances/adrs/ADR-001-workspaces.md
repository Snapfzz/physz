# ADR-001 · Shared repository, separate workspaces

Accepted for the foundation on 2026-12-20.

Rust supplies portable simulation. TypeScript describes the web-facing contract. Their build tools need separate manifests and lockfiles.

Cargo lists crates explicitly. Bun discovers package manifests under packages/*. Core has no engine dependency. Thermal depends on core. The SDK initially exported types only. It now exposes runtime APIs. Future WASM and native bridges depend inward on models. Keep model evaluation independent of production solvers.

Adding a crate requires updating Cargo.toml. Adding a web package requires registering its build and lint checks. Governance and documentation live in governances. Benchmarks and correctness evaluations share benchmarks, with separate metrics.
