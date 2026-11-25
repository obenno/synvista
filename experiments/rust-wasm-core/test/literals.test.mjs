import { readFile } from "node:fs/promises";
import test from "node:test";
import { qualifyLiterals } from "../../core-ownership/consumers/literals.mjs";

test("Rust/Wasm matches the complete independent CO literal corpus", async () => {
  const api = await import("../dist/src/index.js");
  const bytes = await readFile(new URL("../dist/core.wasm", import.meta.url));
  const core = await api.createCore(bytes);
  qualifyLiterals(core, {
    construction: "dense",
    stores: {
      coordinates: "typed",
      indexes: "typed",
      adjacency: "typed",
      selections: "typed",
    },
  });
});
