# ADR-003 · General-purpose physical models

A game supplies a clock and mutable state. A historical or fictional scene may supply only partial evidence. Both need explicit physical assumptions.

Support interactive simulation, batch replay and on-demand [physical assessment](../docs/WORLD-MODELS.md) as separate host contracts. Keep shared units and physical models independent of each host. Games remain supported. HRLWM and book-specific data stay outside the core. The SDK exposes `assessWorld`. Assessment still requires its own evidence and evaluation gates.
