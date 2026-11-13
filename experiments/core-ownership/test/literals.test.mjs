import test from "node:test";
import * as core from "../dist/index.js";
import { qualifyLiterals } from "../consumers/literals.mjs";
test("independent public literals cover all output semantics, diagnostic limits and G1/G3–G7 geometry", () => {
  for (const options of [
    {},
    {
      ownership: "compact",
      stores: { coordinates: "typed", indexes: "typed", adjacency: "typed", selections: "typed" },
    },
  ])
    qualifyLiterals(core, options);
});
