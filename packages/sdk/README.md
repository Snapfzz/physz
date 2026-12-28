# @snapfzz/physz

PhysZ is a physics framework for photorealistic applications. The solvers run in Rust and WebAssembly. This package is the TypeScript SDK.

**Experimental.** The water@1 and solar checks have known failures. Do not use it for safety-critical work.

```sh
npm install --save-exact @snapfzz/physz
```

```ts
import { initialize } from "@snapfzz/physz";

const physz = await initialize();
const shot = physz.launchOnSand(36, 50, true);
shot.advance(1 / 60);
shot.dispose();
```

Heat, cloth, free flight, impacts, rain, soil and lake models have their own entries, for example `@snapfzz/physz/cloth.js`. `forest.js` opens a forest with a river, sun, air, mist, wind and drifting wood from one JSON file.

[Playground](https://snapfzz.com/forest) · [Getting started](https://github.com/Snapfzz/physz/blob/main/governances/docs/GETTING-STARTED.md) · [Models and limits](https://github.com/Snapfzz/physz/blob/main/governances/docs/MODELS.md)

Apache-2.0. See LICENSE and THIRD_PARTY_NOTICES.
