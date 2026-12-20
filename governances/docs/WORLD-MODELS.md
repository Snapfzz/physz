# Physical world models · proposed contract

A host can ask whether a mechanism fits a scene, even when a complete simulation is impossible. A novel, historical reconstruction, educational tool and game can use the same mechanism. The caller supplies the interpretation. PhysZ assesses the physical claim within an explicit model. It does not judge prose, intent, historical truth or literary quality.

## HRLWM boundary

Reviewed [HRLWM world model](https://github.com/Snapfzz/hrlwm/blob/2c8a4a96455ae3e51e36d0bba26c701008d20a4a/docs/world-model.md), [book integration](https://github.com/Snapfzz/hrlwm/blob/2c8a4a96455ae3e51e36d0bba26c701008d20a4a/docs/book-integration.md) and [scene example](https://github.com/Snapfzz/hrlwm/blob/2c8a4a96455ae3e51e36d0bba26c701008d20a4a/examples/book-world/chapters/ch01.world.tsv). This proposal adds no dependency on HRLWM.

1. A book or reading layer interprets prose, retains the original span privately and identifies literal or metaphorical readings. Pass a stable span ID rather than manuscript text. Skip figurative claims unless the caller supplies a literal hypothesis.
2. HRLWM validates the scene references (scene, t, rel, ref, note). Preserve provision paths, content IDs when available, source references and inclusive validity intervals. A missing or invalid reference is an evidence problem. A character knowing a fact does not make it physically true, nor does ignorance make it false.
3. The host supplies a separate versioned annotation mapping references to typed physical facts. Record origin as observed, inferred or assumed. Include world, branch, checkpoint, clock unit and location. A year cannot determine weather at an instant. Never treat story ticks as SI seconds without a conversion. Do not invent new HRLWM relations or parse free-text notes as measurements.
4. PhysZ returns a derived report for the caller. Branches inherit only the selected checkpoint and their own subsequent evidence. Cache by input facts, branch, time, rule version and assumptions. Changing a world law creates a separate profile. Keep historical checks and author-defined fictional laws distinguishable.

## Decision contract

For each claim return claim ID, scope, verdict, model and version, reasoning code, evidence IDs, assumptions and missing conditions. Include units and tolerance for numerical comparisons. Reject malformed ranges. If evidence conflicts, preserve alternatives and return insufficient evidence until resolved.

| Verdict | Required evidence |
|---|---|
| plausible | A supported mechanism satisfies the stated conditions. This says nothing about whether the event occurred. |
| contradicted | An explicit fact excludes a necessary condition for the exact mechanism under the selected laws. |
| insufficient_evidence | Available inputs leave a necessary condition unresolved. Return the smallest useful missing fact. |
| unsupported | No model covers this mechanism or validity range. |

## Example · wind rustling in winter

Winter is context. It does not entail bare trees, still air, snow or silence. Some trees retain dry leaves through winter, as documented by the [Arnold Arboretum](https://arboretum.harvard.edu/stories/the-essence-of-marcescence/). That observation establishes a possible mechanism, not the species or conditions in a particular scene.

| Evidence under ordinary terrestrial conditions | Claim | Expected result |
|---|---|---|
| Winter only | Wind rustled leaves at this location | insufficient_evidence · identify a moving medium and a source |
| Wind agitates loose dry leaves in air | Leaves can rustle | plausible |
| Same source, unknown listener location and masking noise | The character heard it | insufficient_evidence · assess propagation and perception |
| No leaves anywhere in the specified source region | Wind rustled those leaves | contradicted · other sources such as reeds or fabric remain possible |
| Continuous vacuum gap and no alternate path | Sound reached the listener through air across the gap | contradicted · source motion remains possible |
| A fictional transmission mechanism without a defined model | An observer heard it through that mechanism | unsupported |

A direct hearing claim also requires source strength, distance, obstacles, background noise and observer sensitivity or equivalent evidence. Avoid an invented decibel cutoff. An authored assumption can support a conditional result only when labeled. No rule may infer that absence of evidence means silence.

## First book integration · a flooded crossing

Start with a direct PhysZ request. A book supplies a claim that the river overtopped a particular bank at dusk. A level of 3.2 m and a bank elevation of 3.0 m at the same point, time and datum with negligible uncertainty support the claim. A wet season and upstream rain alone leave it unresolved. Neither case establishes whether a character could swim across.

Once the direct cases pass, run them through a book-side adapter using synthetic HRLWM references. Compare verdict, missing conditions and evidence mapping. Change the level in one branch and verify the other branch and the original book remain unchanged. This integration can ship independently of climate data ingestion or a river flow solver.

## F27 · Direct assessment in the TypeScript SDK

Run `bun run sdk` and import the standalone entry below. It runs synchronously without initializing a world, loading WASM or reading a clock. The caller must resolve all measurements to the same location, story time and elevation datum before submitting them.

```ts
import { assessScene } from "./dist/sdk/scene.js";

const report = assessScene({
  claimId: "crossing-01",
  scope: { location: "east-bank", time: "dusk", datum: "local-zero" },
  model: "bank_overtopping",
  version: 1,
  toleranceM: 0,
  facts: [
    { id: "gauge", quantity: "waterLevel", unit: "m", range: [3.2, 3.2] },
    { id: "survey", quantity: "bankElevation", unit: "m", range: [3, 3] }
  ],
  assumptions: []
});
```

This returns `plausible` with reason `above_bank`. The rule tests whether the water surface exceeds the bank. Equality at zero tolerance contradicts strict overtopping. A positive tolerance widens the undecided region. The lower water bound must exceed the upper bank bound plus tolerance for a plausible result. The upper water bound must be at or below the lower bank bound minus tolerance for a contradiction.

An absent quantity or a null range means unknown. Zero is a measured value. Put conditional measurements in assumptions using the same format and unique IDs. Compatible bounds intersect. Disjoint bounds produce an abstention and preserve the conflicting alternatives. Invalid inputs throw TypeError. Unknown models or versions return unsupported with no applied rule version. Only direct elevation claims are implemented here. Branch resolution and sound rules remain separate milestones.

## Evidence and environment entry points

`evidence.js` accepts caller-validated references and typed annotations. assessCrossing selects only the requested branch and checkpoint, inclusive validity bounds and observations available by the query time. To inherit facts, materialize the chosen checkpoint in the new branch. This adapter consumes structured metadata. It does not read a manuscript or validate a live HRLWM repository. The winter model accepts explicit necessary conditions. The host must supply the effective path and listener assessment, including masking and sensitivity. No meteorology or hearing thresholds are inferred. assessBatch returns results keyed by unique claim ID.

`environment.js` accepts SI quantities, explicit rainfall in millimetres and temperature in degrees Celsius. Use rainfall to integrate disjoint half-open intervals before calling waterBalance. A missing flux prevents a prediction. An observed end storage is required to compute an independent residual. flood assumes constant plan area and a known bed datum. It cannot predict current velocity. phaseChange works only at the melting point, consumes snow before ice and returns unused energy. Supply latent heat in J/kg. weather requires matching location, height and complete time coverage. Conflicts remain unresolved. climate selects a supplied versioned temperature interval by exact region, elevation, season, calendar, period and origin. An anomaly is descriptive. These functions do not bundle historical datasets.
