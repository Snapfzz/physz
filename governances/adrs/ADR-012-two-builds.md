# ADR-012 · One set of laws, two builds

Accepted 2026-12-24 by the owner, who asked for replay state in the debug build and no instrumentation in production. Extends [ADR-005](ADR-005-rust-ownership.md) and [ADR-011](ADR-011-whole-before-rich.md).

## Context

The [application runtime](../../packages/sdk/application.ts) always copies, checks and freezes the state and records every command. Over 1,200 ticks of the Valley at 8eeda2d those functions took 14.9% of the tick and garbage collection 1.8%. In a [probe of the forest](../docs/UNIVERSE.md#what-we-measured) full bookkeeping made a river step 8 to 12 times slower.

## Decision

| | Debug | Production |
|---|---|---|
| Replay: state of past ticks, step back and forth | Yes | No |
| Digest of the state, books of water, heat, carbon and nitrogen | Every tick | No |
| Time and events per law | Yes | No |
| Check of the description when a universe is opened | Yes | Yes |
| Stop when a number is no longer finite | Yes | Yes |
| Save and continue on request | Yes | Yes |

- Instruments read. They never change a value, an order or a rounding.
- The instruments are left out when compiling. A switch at run time would keep their cost and their size.
- Both builds of one version give the same bits. A test compares them for every version.
- Production records no actions unless the host asks. With that short list and the starting state, the debug build can replay what happened in production.

## Consequences

A fault seen in production cannot be inspected there. It has to be repeated in the debug build, and only a host that kept the actions can do that.

The existing SDK keeps its recording. Changing it would break its public interface, and the solvers take 70.9% of its tick, so it would gain little.

## Verification

Run the same description and actions in both builds and compare the digest, computed outside the timed run. Compare size and time per tick of both.
