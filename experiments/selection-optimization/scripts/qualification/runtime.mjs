import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { browserRuntime } from "./browser.mjs";
import { sha } from "./io.mjs";
export async function nodeRuntime(artifact, spec) {
  const start = performance.now();
  const loaded = await import(pathToFileURL(join(artifact.consumer, "measurement-import.mjs")));
  const importMs = performance.now() - start,
    moduleStart = performance.now();
  const module =
    spec.backend === "typescript"
      ? "typescript"
      : new WebAssembly.Module(readFileSync(new URL(loaded.wasm)));
  const moduleMs = performance.now() - moduleStart;
  const harness = await import(
    pathToFileURL(join(artifact.served, "bench/qualified-workload.mjs"))
  );
  let workloadIdentity;
  const identify = (input, workloads) => {
    workloadIdentity = {
      fixtureSha256: sha(JSON.stringify(input)),
      requestsSha256: sha(JSON.stringify(workloads)),
    };
  };
  const result =
    spec.mode === "memory"
      ? harness.runMemory(
          loaded.api,
          module,
          spec,
          () => process.memoryUsage(),
          () => global.gc(),
        )
      : spec.mode === "gather"
        ? (
            await import(pathToFileURL(join(artifact.served, "bench/qualified-gather.mjs")))
          ).runGather(loaded.api, module, spec)
        : await harness.runTrial(loaded.api, module, spec, {
            identify,
            progress: (data) => console.log(JSON.stringify({ partialCompletedCell: data })),
          });
  if (workloadIdentity) result.workloadIdentity = workloadIdentity;
  return {
    identity: {
      engine: "node",
      version: process.version,
      executable: process.execPath,
      executableSha256: sha(readFileSync(process.execPath)),
      versions: process.versions,
      pid: process.pid,
      argv: process.execArgv,
      resolvedEntry: loaded.entry,
      resolvedWasm: loaded.wasm,
      importMs,
      moduleMs,
      gc: "two explicit requests per memory observation only",
    },
    result,
  };
}
export async function runBrowser(artifact, spec) {
  const receipt = await browserRuntime(spec.engine, artifact.served, async (page) =>
    page.evaluate(async (spec) => {
      const started = performance.now(),
        api = await import("/pkg/dist/index.js"),
        imported = performance.now();
      const backend =
        spec.backend === "typescript"
          ? "typescript"
          : await WebAssembly.compile(await (await fetch("/pkg/dist/kernel.wasm")).arrayBuffer());
      const compiled = performance.now(),
        harness = await import("/bench/qualified-workload.mjs");
      const memory = () => ({
        heapUsed: performance.memory?.usedJSHeapSize ?? null,
        heapTotal: performance.memory?.totalJSHeapSize ?? null,
        heapLimit: performance.memory?.jsHeapSizeLimit ?? null,
        rss: null,
        external: null,
        arrayBuffers: null,
      });
      let workloadIdentity;
      const hash = async (value) =>
        Array.from(
          new Uint8Array(
            await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value))),
          ),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("");
      const identify = async (input, workloads) => {
        workloadIdentity = {
          fixtureSha256: await hash(input),
          requestsSha256: await hash(workloads),
        };
      };
      const result =
        spec.mode === "memory"
          ? harness.runMemory(api, backend, spec, memory, () => {})
          : spec.mode === "gather"
            ? (await import("/bench/qualified-gather.mjs")).runGather(api, backend, spec)
            : await harness.runTrial(api, backend, spec, {
                identify,
                progress: (data) => console.log(JSON.stringify({ partialCompletedCell: data })),
              });
      if (workloadIdentity) result.workloadIdentity = workloadIdentity;
      return { importMs: imported - started, fetchAndCompileMs: compiled - imported, result };
    }, spec),
  );
  for (const r of receipt.responses) {
    const expected = r.path.startsWith("/pkg/")
      ? artifact.members.find((m) => `/pkg/${m.path}` === r.path)
      : artifact.harness.find((m) => `/${m.path}` === (r.path === "/" ? "/index.html" : r.path));
    assert(expected, `Uninventoried HTTP ${r.path}`);
    assert.equal(r.status, 200);
    assert.equal(r.sha256, expected.sha256);
  }
  assert(receipt.responses.some((r) => r.type === "script" && r.path === "/pkg/dist/index.js"));
  return receipt;
}
export function resultOf(receipt) {
  return receipt.result?.result ?? receipt.result;
}
export function verifyResult(receipt, spec) {
  const result = resultOf(receipt);
  assert.equal(receipt.identity.engine, spec.engine);
  assert.equal(result.candidate.id, spec.candidate.id);
  assert.deepEqual(result.candidate, spec.candidate);
  assert.equal(result.size, spec.size);
  if (spec.mode === "gather") {
    assert.equal(result.cells.length, 4);
    for (const source of ["rows", "columns"])
      for (const access of ["sequential", "indexed"]) {
        const cells = result.cells.filter((c) => c.source === source && c.access === access);
        assert.equal(cells.length, 1);
        assert.equal(cells[0].individual.length, spec.sampling.individual);
        assert.equal(cells[0].batches.length, spec.sampling.batches);
        for (const s of cells[0].individual) assert.equal(s.sum, result.expectedSum);
        for (const b of cells[0].batches) assert.equal(b.sum, result.expectedSum * b.operations);
      }
  } else if (spec.mode === "memory") {
    assert.equal(result.order, spec.order);
    assert.equal(result.several, spec.several);
    assert.deepEqual(
      result.points.map((p) => p.stage),
      spec.order === "prepared-first"
        ? [
            "zero-results",
            "one-before-consumer",
            "one-after-consumer-one-output",
            "several-after-consumer-one-output",
            "prepared-disposed-results-live",
            "selections-disposed-row-results-still-live",
            "all-handles-released-output-live",
            "all-references-released",
          ]
        : [
            "zero-results",
            "one-before-consumer",
            "one-after-consumer-one-output",
            "several-after-consumer-one-output",
            "selections-disposed-prepared-live",
            "results-released-prepared-live",
            "all-handles-released-output-live",
            "all-references-released",
          ],
    );
  } else {
    assert.equal(result.cells.length, 3 * spec.candidate.tasks.length);
    for (const kind of ["sparse", "medium", "broad"])
      for (const task of spec.candidate.tasks) {
        const cells = result.cells.filter((c) => c.kind === kind && c.task === task);
        assert.equal(cells.length, 1);
        const c = cells[0],
          expected = result.references.find((r) => r.kind === kind).outputs;
        assert.equal(c.individual.length, spec.sampling.individual);
        assert.equal(c.batches.length, spec.sampling.batches);
        assert.equal(c.diagnostics.length, spec.sampling.diagnostic);
        assert.equal(
          c.repeatedExistingSelection.length,
          spec.candidate.representation === "direct" ? 0 : spec.sampling.repeated,
        );
        for (const sample of [...c.individual, ...c.diagnostics]) {
          assert.equal(sample.checksum, expected[sample.request].checksums[task]);
          assert(Number.isFinite(sample.queryPlusConsumerMs ?? sample.queryWallMs));
        }
        for (const batch of c.batches) {
          assert.equal(batch.operations, spec.sampling.batchSizes[kind]);
          assert.equal(batch.checksums.length, batch.operations);
          batch.checksums.forEach((checksum, i) =>
            assert.equal(checksum, expected[i % expected.length].checksums[task]),
          );
        }
        for (const s of c.repeatedExistingSelection)
          assert.equal(s.checksum, expected[0].checksums[task]);
      }
  }
  return result;
}
