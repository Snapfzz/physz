# Cloth solver: what looked like tuning was a missing check

Read before changing [cloth.rs](../../packages/thermal/src/cloth.rs), its steps,
stiffness or contacts, or before loosening a cloth tolerance.

- Ask first whether the solver converged. Run it with 100 sweeps. If the error
  goes away, the scene is sound and the steps are the problem. Two earlier trials
  of small steps were rejected on a strain reading that folds dominated.
- A rule that acts every step changes force when the step changes. Scale fold
  stiffness by the split, and give a push made once per substep the time of the
  whole substep. Otherwise folds stiffen or kick.
- When a fixture disagrees across hosts, measure before raising the tolerance.
  The Unreal check failed at 1e-9 m. The cause was a sheet that jittered at 5 mm/s
  and never came to rest, invisible in strain, in pictures and in every other
  check. `sheet_rests_on_a_limb` now guards it. Only the rest, rounding grown by
  a swinging sheet, justified a wider tolerance.
- Prove that a new test fails on the old code. Two drafts of one test passed
  on both.
- Search for patents before adding a solver method from a vendor's paper, and
  prefer the simpler method when the results are close.
- Seams must stay last in the sweep. Any constraint after them opens the seam.
- Before cutting vertices or steps for speed, profile with the wasm name section kept.
  A sweep whose next row shares a vertex runs one row at a time. `interleave` sorts
  rows into waves that share none: the same bits in a third of the time. Hash the
  cloth state before and after such a change.
- Measure a page by its Step button. A slow frame runs several ticks to catch up, so
  frame time exaggerates the cost of a tick.
- Time old and new in alternating runs. Host load doubled some readings.

[Evidence](../docs/RESEARCH.md#2026-12-22--f48f52--smaller-steps-for-cloth)
