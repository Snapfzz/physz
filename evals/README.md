# Thermal reference evaluations

Run `bun run eval` for the independent Node reference and `bun run test` for Rust. The suites currently mirror cases manually. Cross-runtime trace comparison remains planned.

Two isolated bodies start at 350 K and 250 K. Each has heat capacity 100 J/K unless the second is set to 200 J/K. At 60 Hz for 300 ticks, the analytic temperature gap decays as exp(−G × t × (1/C₁ + 1/C₂)) times the initial gap. G starts at 10 W/K. Disconnection at the start of tick 120 leaves 119 conducting ticks.

Check final temperature within 0.01 K, energy drift at most 1e-5 relative, no inversion, and invalid configuration rejection. Keep benchmark timing separate from correctness.

## Planned scene evaluations

Use the [winter cases](../governances/docs/WORLD-MODELS.md) for development. Independently label a separate held-out set before running the evaluator. Vary season alone, remove the source, change only the listener path and introduce future or conflicting evidence. Report counts and denominators for each verdict, false contradictions, missed contradictions and abstentions. Separate interpretation errors from physics errors. Use synthetic or licensed fixtures only.

## Planned environmental checks

Apply 10 mm of rain over 100 m² with 0.25 m³ leaving and all other fluxes explicitly zero. Expect a storage gain of 0.75 m³. Repeat with 5 mm/h for two hours and with different tick sizes. Remove the outflow observation and expect an unresolved balance. Run the [flooded crossing](../governances/docs/WORLD-MODELS.md) with a mismatched datum and with a dry seasonal baseline. Only the datum mismatch should prevent the level comparison.
