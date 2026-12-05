import * as resident from "../dist/index.js";
import {
  createArrowFileCandidate,
  createPagedArrowFileCandidate,
  createParquetFileCandidate,
} from "../adapters/storage-node.mjs";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { generateDataset, generateRequests } from "../consumers/generate.mjs";
import { unwrap } from "../consumers/assert.mjs";

const features = Number(process.argv[2] ?? 20_000),
  profile = process.argv[3] ?? "balanced",
  seed = Number(process.argv[4] ?? 11),
  input = generateDataset({ features, profile, seed }),
  request = generateRequests(input)[3],
  root = "/data/tmp/opencode/synvista-persisted-smoke",
  candidates = [
    [
      "TS-row-optimized",
      resident,
      () =>
        resident.prepareDataset(input, {
          construction: "dense",
          stores: {
            coordinates: "typed",
            indexes: "typed",
            adjacency: "typed",
            selections: "typed",
          },
        }),
    ],
    ["arrow-paged", createPagedArrowFileCandidate({ tempRoot: root }), null],
    ["parquet-relational", createParquetFileCandidate({ tempRoot: root }), null],
  ];

await rm(root, { recursive: true, force: true });
await mkdir(root, { recursive: true });

async function measure(operation) {
  const start = performance.now(),
    value = unwrap(await operation());
  return { value, wallMs: performance.now() - start };
}

const results = [];
for (const [name, api, prepare] of candidates) {
  let manifest;
  const prepared = await measure(async () => {
      if (prepare) return prepare();
      const writer = name === "arrow-paged" ? createArrowFileCandidate({ tempRoot: root }) : api;
      manifest = unwrap(await writer.persistFiles(input, join(root, `${name}-source`)));
      return api.loadFiles(manifest);
    }),
    p = prepared.value;
  try {
    const summary = api.summarizeDataset
      ? await measure(() => api.summarizeDataset(p))
      : { wallMs: null, value: null };
    const counts = await measure(async () => {
      let value;
      for (let i = 0; i < 5; i++) value = unwrap(await api.countRegions(p, request));
      return { ok: true, value, diagnostics: [] };
    });
    const inspection = await measure(async () => {
      const selected = unwrap(await api.selectRegionHandle(p, request));
      try {
        return await api.inspectSelection(selected);
      } finally {
        unwrap(await api.disposeSelection(selected));
      }
    });
    const block =
      input.blocks.length && api.selectBlock
        ? await measure(() => api.selectBlock(p, input.blocks[0].id))
        : { wallMs: 0, value: null };
    const inventory = api.allocationInventory ? unwrap(await api.allocationInventory(p)) : null;
    results.push({
      candidate: name,
      prepareMs: prepared.wallMs,
      summaryMs: summary.wallMs,
      count5Ms: counts.wallMs,
      inspectMs: inspection.wallMs,
      blockMs: block.wallMs,
      typedIndexBytes: inventory?.indexes?.typedBytes ?? null,
      memoryContract: inventory?.memoryContract ?? null,
      persistedBytes: manifest?.files.reduce((n, file) => n + file.byteLength, 0) ?? null,
      databaseTimings: inventory?.timings ?? null,
    });
  } finally {
    unwrap(await api.disposePrepared(p));
  }
}
await rm(root, { recursive: true, force: true });

console.log(
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      input: { features, profile, seed },
      scope:
        "single-process diagnostic; warm modules and host caches; five identical counts; no controlled speed ranking",
      results,
    },
    null,
    2,
  ),
);
