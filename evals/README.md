# Thermal reference evaluations

Run `bun run eval` for the independent Node reference and `bun run test` for Rust. The suites currently mirror cases manually. Cross-runtime trace comparison remains planned.

Two isolated bodies start at 350 K and 250 K. Each has heat capacity 100 J/K unless the second is set to 200 J/K. At 60 Hz for 300 ticks, the analytic temperature gap decays as exp(−G × t × (1/C₁ + 1/C₂)) times the initial gap. G starts at 10 W/K. Disconnection at the start of tick 120 leaves 119 conducting ticks.

Check final temperature within 0.01 K, energy drift at most 1e-5 relative, no inversion, and invalid configuration rejection. Keep benchmark timing separate from correctness.
