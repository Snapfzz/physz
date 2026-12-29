# Assess a scene

Ask whether a physical claim fits the evidence of a scene, without running a simulation. The verdicts are `plausible`, `contradicted`, `insufficient_evidence` and `unsupported`, as defined in the [decision contract](../governances/docs/WORLD-MODELS.md#decision-contract).

## Direct assessment in the TypeScript SDK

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
