import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { prepareFixture } from "../dist/index.js";
import { fixture, requests } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";

const wasm = new WebAssembly.Module(readFileSync(new URL("../dist/kernel.wasm", import.meta.url)));
test("follow-up rejects supplied null/undefined modes and preserves valid default results", () => {
  const data = fixture(100);
  const source = requests(data, "broad", 1)[0];
  const request = { query: source.query, subject: source.subject };
  for (const backend of ["typescript", wasm]) {
    const prepared = prepareFixture(data, backend);
    assert.equal(prepared.ok, true);
    const handle = prepared.value;
    for (const side of ["query", "subject"])
      for (const mode of [null, undefined, "unsupported"])
        for (const operation of ["selectRegions", "profileQuery"]) {
          const key = `${side}Mode`;
          assert.deepEqual(handle[operation]({ ...request, [key]: mode }), {
            ok: false,
            diagnostics: [
              {
                code: "invalid-shape",
                severity: "error",
                path: mode === undefined ? [key] : [side, "mode"],
                message: "invalid-shape",
              },
            ],
          });
        }
    assert.deepEqual(handle.selectRegions(request), { ok: true, value: oracle(data, request) });
    assert.deepEqual(handle.profileQuery(request).value.value, oracle(data, request));
    handle.dispose();
  }
});
