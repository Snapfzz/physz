# ADR-005 · Shared physics belongs in Rust

Accepted 2026-12-20. Clarifies the [architecture](../docs/ARCHITECTURE.md) and extends [ADR-004](ADR-004-observed-phenomena.md).

## Context

A solver implemented only in a host SDK would require a JavaScript runtime or a second implementation in native engines. Independent implementations can silently disagree about units, time, validation and replay.

## Decision

- Rust core owns common world and entity invariants, time, scheduling, dependency resolution and transactions. Rust domain crates own their physical laws, material responses and state transitions. Keep a single authoritative implementation for each quantity.
- WASM and the native ABI expose that implementation. TypeScript, Three.js and engine adapters translate inputs, manage host resources and display results. Hosts may provide explicit inputs and external solver observations under a declared ownership contract.
- Independent reference calculations belong in benchmarks. Existing SDK-only implementations are migration work. Keep their current interfaces usable while replacing calculations with bindings. Never silently fall back to a host solver.
- Before accepting a shared capability, identify its Rust owner, test it directly, and run the same versioned fixture through WASM and the native ABI. Compare observables, units, tolerances and invalid inputs. Claim engine support only with separate host evidence.

## Amendment 2026-12-22 · Glue is physics, and a gate enforces it

Conversions, derived levels, running totals, tick remainders, material constants and verdicts belong to the Rust owner together with the solver. New code never starts in the SDK as migration work. `benchmarks/ownership.ts` runs in `bun run lint` and rejects such arithmetic in the SDK, playground and engine adapters. A `host input` comment admits one line that only builds an authored input. Follow the [procedure](../../.claude/skills/physz-rust-ownership/SKILL.md).

## Amendment 2026-12-29 · Laws that only draw belong to Rust too

The owner asked again for all physical logic in PhysZ and chose the widest scope: every law and every physical number, also where nothing feeds back. This narrows the earlier allowance that a renderer may add such detail. Rust gives the numbers and the curves. A shader may evaluate a decay along its own path for a pixel with a rate from Rust. Noise, textures, shapes, camera, input and game rules stay in the host. Every page has moved. `law` in [laws.rs](../../packages/core/src/laws.rs) hands such numbers out by name, and `benchmarks/ownership.ts` checks all pages without exceptions.

## Consequences

Start with the smallest vertical slice. For ENTITY-3 use sphere and box mass properties before moving world integration and scheduling. Reuse existing crates where possible. A new directory alone establishes no capability. Replacing the shared runtime with parallel SDK implementations requires a superseding decision.

[Review lesson](../memory/physics-ownership.md)
