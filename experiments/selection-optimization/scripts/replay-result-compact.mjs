/** Untimed installed-artifact replay; command durations are not benchmark samples. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { fixture, requests, seed } from "../bench/fixture.mjs";
import { oracle } from "../bench/oracle.mjs";
import { expectedConsumers } from "../bench/consumer-oracle.mjs";

const installed = resolve(process.argv[2]);
const output = resolve(process.argv[3]);
const api = await import(pathToFileURL(join(installed, "dist/index.js")).href);
const wasm = new WebAssembly.Module(readFileSync(join(installed, "dist/kernel.wasm")));
const value = (result) => {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
};
const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const data = fixture(10000, seed);
const workloads = ["sparse", "medium", "broad"].map((kind) => ({
  kind,
  requests: requests(data, kind, 8, seed + 1),
}));
const expected = workloads.map((workload) =>
  workload.requests.map((request) => expectedConsumers(oracle(data, request))),
);
const cells = [];
for (const [backendName, backend] of [
  ["typescript", "typescript"],
  ["rust-wasm", wasm],
])
  for (const snapshotArrayBuilder of ["control", "dense"])
    for (const resultArrayBuilder of ["control", "indexed-fill"]) {
      const prepared = value(
        api.prepareFixture(data, backend, { snapshotArrayBuilder, resultArrayBuilder }),
      );
      let selections = 0;
      let completedOutputs = 0;
      let diagnosticQueries = 0;
      let sink = 0;
      const checksums = [];
      try {
        for (const [wi, workload] of workloads.entries())
          for (const [ri, request] of workload.requests.entries()) {
            const eager = value(prepared.selectRegions(request));
            const compact = value(prepared.selectCompact(request));
            selections += 2;
            try {
              const outputs = [
                [api.consumeCount(eager), expected[wi][ri].count],
                [api.consumeInspection(eager), expected[wi][ri].inspect],
                [api.consumeCoordinates(eager), expected[wi][ri].coordinates],
                [api.consumeFullRows(eager), expected[wi][ri]["full-rows"]],
                [value(api.consumeCompactCount(compact)), expected[wi][ri].count],
                [value(api.consumeCompactInspection(compact)), expected[wi][ri].inspect],
                [value(api.consumeCompactFullRows(compact)), expected[wi][ri]["full-rows"]],
              ];
              const materialized = value(compact.materialize());
              outputs.push([api.consumeFullRows(materialized), expected[wi][ri]["full-rows"]]);
              // Explicit row compatibility geometry only, not compact extraction.
              outputs.push([api.consumeCoordinates(materialized), expected[wi][ri].coordinates]);
              for (const [actual, reference] of outputs) {
                assert.deepEqual(actual, reference);
                completedOutputs++;
                sink = (sink + actual.checksum) >>> 0;
              }
              for (const key of ["queryFeatures", "subjectFeatures", "anchorPairs"])
                materialized[key].forEach((row, position) =>
                  assert.equal(row, eager[key][position]),
                );
              const profile = value(prepared.profileQuery(request));
              diagnosticQueries++;
              assert.equal(profile.resultArrayBuilder, resultArrayBuilder);
              assert.deepEqual(api.consumeFullRows(profile.value), expected[wi][ri]["full-rows"]);
              const profiledCompact = value(prepared.profileCompactQuery(request)).value;
              diagnosticQueries++;
              try {
                assert.deepEqual(
                  value(api.consumeCompactFullRows(profiledCompact)),
                  expected[wi][ri]["full-rows"],
                );
              } finally {
                profiledCompact.dispose();
              }
              checksums.push({
                kind: workload.kind,
                request: ri,
                fullRows: outputs[3][0].checksum,
                returnedReferences: outputs[3][0].consumedRows,
              });
            } finally {
              compact.dispose();
            }
          }
      } finally {
        prepared.dispose();
      }
      cells.push({
        backend: backendName,
        snapshotArrayBuilder,
        resultArrayBuilder,
        selections,
        completedOutputs,
        diagnostics: diagnosticQueries,
        sink,
        checksums,
      });
    }
assert.equal(new Set(cells.map((cell) => cell.sink)).size, 1);
const receipt = {
  protocol: "so-02-reconcile-untimed-completion-v1",
  installed,
  scope:
    "Untimed combined installed-artifact oracle replay; no performance, allocation, browser or final combination measurement.",
  features: 10000,
  fixtureSeed: seed,
  requestSeed: seed + 1,
  fixtureHash: hash(data),
  workloadHash: hash(workloads),
  sparseMediumCoincideAt10k: hash(workloads[0].requests) === hash(workloads[1].requests),
  cells,
  selections: cells.reduce((sum, cell) => sum + cell.selections, 0),
  completedOutputs: cells.reduce((sum, cell) => sum + cell.completedOutputs, 0),
  diagnosticQueries: cells.reduce((sum, cell) => sum + cell.diagnostics, 0),
};
writeFileSync(output, JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
console.log(
  JSON.stringify({
    cells: cells.length,
    selections: receipt.selections,
    completedOutputs: receipt.completedOutputs,
    diagnosticQueries: receipt.diagnosticQueries,
    sink: cells[0].sink,
    timed: false,
  }),
);
