import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { readFile, writeFile, rm } from "node:fs/promises";
import { testDirectory } from "./temp.mjs";
import { broad, tiny, unwrap } from "./fixtures.mjs";
import { oracleRegions } from "./oracle.mjs";
import {
  createArrowFileCandidate,
  createPagedArrowFileCandidate,
} from "../adapters/storage-node.mjs";
import { arrow, ipcWriter } from "../adapters/arrow-ipc.mjs";

const refreshIdentity = async (manifest, file) => {
  const bytes = await readFile(file.path);
  file.byteLength = bytes.length;
  file.sha256 = createHash("sha256").update(bytes).digest("hex");
  const certified = manifest.certificate.files.find((entry) => entry.name === file.name);
  certified.byteLength = file.byteLength;
  certified.sha256 = file.sha256;
};

const rewriteProjection = async (manifest, name, column, value) => {
  const file = manifest.files.find((entry) => entry.name === name),
    table = arrow.tableFromIPC(await readFile(file.path));
  table.getChild(column).set(0, value);
  const chunks = [],
    writer = ipcWriter((chunk) => chunks.push(chunk.slice()));
  writer.write(table);
  writer.close();
  await writeFile(file.path, Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))));
  await refreshIdentity(manifest, file);
};

test("paged Arrow opens certified IPC lazily with a byte-bounded cache and rereads evicted batches", async () => {
  const { generateDataset, generateRequests } = await import("../consumers/generate.mjs"),
    root = await testDirectory("co-paged-arrow-"),
    source = join(root, "source"),
    input = generateDataset({ features: 4_200, profile: "balanced", seed: 11 }),
    writer = createArrowFileCandidate(),
    manifest = unwrap(await writer.persistFiles(input, source)),
    api = createPagedArrowFileCandidate({
      tempRoot: root,
      memoryBudget: { decodedCacheBytes: 2_000_000, indexBytes: 1_000_000 },
    });
  try {
    assert.equal(manifest.certificate.validatorVersion, "synvista-persisted-validator/1");
    assert.equal(manifest.certificate.indexVersion, "synvista-persisted-index/2");
    const p = unwrap(await api.loadFiles(manifest)),
      request = generateRequests(input)[3];
    try {
      assert.deepEqual(unwrap(await api.selectRegions(p, request)), oracleRegions(input, request));
      await api.exportSnapshot(p);
      await api.selectRegions(p, request);
      const inventory = unwrap(await api.allocationInventory(p));
      assert.equal(inventory.memoryContract.mode, "lazy-ipc-file");
      assert.ok(inventory.memoryContract.decodedCache.retainedBytes <= 2_000_000);
      assert.ok(inventory.memoryContract.decodedCache.evictions > 0);
      assert.ok(inventory.memoryContract.decodedCache.rereads > 0);
      assert.ok(
        inventory.memoryContract.indexes.retainedBytes <=
          inventory.memoryContract.indexes.budgetBytes,
      );
    } finally {
      await api.disposePrepared(p);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow binds the validation certificate to immutable file hashes", async () => {
  const root = await testDirectory("co-paged-arrow-cert-"),
    source = join(root, "source"),
    writer = createArrowFileCandidate(),
    manifest = structuredClone(unwrap(await writer.persistFiles(tiny(), source))),
    api = createPagedArrowFileCandidate({ tempRoot: root });
  try {
    manifest.certificate.validatorVersion = "wrong";
    await assert.rejects(() => api.loadFiles(manifest), /certificate/);
    const valid = structuredClone(
      unwrap(await writer.persistFiles(tiny(), join(root, "source-2"))),
    );
    valid.certificate.files[0].sha256 = "0".repeat(64);
    await assert.rejects(() => api.loadFiles(valid), /certificate/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow detects canonical-byte changes even when a caller rewrites the delivery identity", async () => {
  const root = await testDirectory("co-paged-arrow-fingerprint-"),
    source = join(root, "source"),
    writer = createArrowFileCandidate(),
    manifest = structuredClone(unwrap(await writer.persistFiles(tiny(), source))),
    featureFile = manifest.files.find((file) => file.name === "features");
  try {
    const bytes = await readFile(featureFile.path);
    bytes[64] ^= 1;
    await writeFile(featureFile.path, bytes);
    await assert.rejects(() =>
      createPagedArrowFileCandidate({ tempRoot: root }).loadFiles(manifest),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow validates canonical and auxiliary ordinal projections after certificate rebinding", async () => {
  const root = await testDirectory("co-paged-arrow-projections-"),
    writer = createArrowFileCandidate();
  try {
    for (const [table, column] of [
      ["features", "ordinal"],
      ["citations", "observationOrdinal"],
    ]) {
      const manifest = structuredClone(
        unwrap(await writer.persistFiles(tiny(), join(root, `source-${table}`))),
      );
      await rewriteProjection(manifest, table, column, 999);
      await assert.rejects(
        () => createPagedArrowFileCandidate({ tempRoot: root }).loadFiles(manifest),
        /mapping/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow validates every persisted query projection after certificate rebinding", async () => {
  const root = await testDirectory("co-paged-arrow-query-projections-"),
    writer = createArrowFileCandidate(),
    cases = [
      ["features", "start", 999],
      ["anchorPairs", "queryOrdinal", 999],
      ["observations", "pairOrdinal", 999],
      ["memberships", "blockOrdinal", 999],
    ];
  try {
    for (const [table, column, value] of cases) {
      const manifest = structuredClone(
        unwrap(await writer.persistFiles(tiny(), join(root, `source-${table}-${column}`))),
      );
      await rewriteProjection(manifest, table, column, value);
      await assert.rejects(
        () => createPagedArrowFileCandidate({ tempRoot: root }).loadFiles(manifest),
        /mapping/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow selection handles retain query descriptors rather than complete ordinal arrays", async () => {
  const root = await testDirectory("co-paged-arrow-descriptor-"),
    source = join(root, "source"),
    writer = createArrowFileCandidate(),
    manifest = unwrap(await writer.persistFiles(tiny(), source)),
    api = createPagedArrowFileCandidate({ tempRoot: root }),
    p = unwrap(await api.loadFiles(manifest));
  try {
    const selected = unwrap(await api.selectRegionHandle(p, broad));
    await api.disposePrepared(p);
    assert.deepEqual(
      unwrap(await api.materializeSelection(selected)),
      oracleRegions(tiny(), broad),
    );
    await api.disposeSelection(selected);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow accepted async reads retain the store across concurrent handle disposal", async () => {
  const root = await testDirectory("co-paged-arrow-operation-lease-"),
    source = join(root, "source"),
    writer = createArrowFileCandidate(),
    manifest = unwrap(await writer.persistFiles(tiny(), source)),
    api = createPagedArrowFileCandidate({ tempRoot: root }),
    snapshotPrepared = unwrap(await api.loadFiles(manifest));
  try {
    const pendingSnapshot = api.exportSnapshot(snapshotPrepared);
    await api.disposePrepared(snapshotPrepared);
    assert.deepEqual(unwrap(await pendingSnapshot), tiny());

    const selectionPrepared = unwrap(await api.loadFiles(manifest)),
      selected = unwrap(await api.selectRegionHandle(selectionPrepared, broad)),
      pendingSelection = api.materializeSelection(selected);
    await api.disposePrepared(selectionPrepared);
    await api.disposeSelection(selected);
    assert.deepEqual(unwrap(await pendingSelection), oracleRegions(tiny(), broad));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow counts and bounded inspection avoid retaining global selected ordinals", async () => {
  const root = await testDirectory("co-paged-arrow-counts-"),
    source = join(root, "source"),
    writer = createArrowFileCandidate(),
    manifest = unwrap(await writer.persistFiles(tiny(), source)),
    api = createPagedArrowFileCandidate({
      tempRoot: root,
      memoryBudget: { decodedCacheBytes: 1_000_000, indexBytes: 1_000_000 },
    }),
    p = unwrap(await api.loadFiles(manifest));
  try {
    const selected = unwrap(await api.selectRegionHandle(p, broad));
    try {
      assert.deepEqual(unwrap(await api.selectionCounts(selected)), {
        queryFeatures: 3,
        subjectFeatures: 2,
        pairs: 3,
        observations: 4,
      });
      const inspected = unwrap(await api.inspectSelection(selected)),
        expected = oracleRegions(tiny(), broad);
      assert.deepEqual(inspected.queryFeatures, expected.queryFeatures);
      assert.deepEqual(inspected.subjectFeatures, expected.subjectFeatures);
      assert.deepEqual(inspected.pairs, expected.pairs);
      assert.deepEqual(inspected.observations, expected.observations);
      assert.deepEqual(inspected.totals, {
        queryFeatures: 3,
        subjectFeatures: 2,
        pairs: 3,
        observations: 4,
      });
      const inventory = unwrap(await api.allocationInventory(p));
      assert.match(inventory.memoryContract.indexes.kind, /record-batch row offsets/);
      assert.ok(
        inventory.memoryContract.indexes.retainedBytes <=
          inventory.memoryContract.indexes.budgetBytes,
      );
      assert.equal(inventory.memoryContract.duckdbWorkerWasm.applicable, false);
    } finally {
      await api.disposeSelection(selected);
    }
  } finally {
    await api.disposePrepared(p);
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow rejects query scratch larger than the declared index budget", async () => {
  const { generateDataset, generateRequests } = await import("../consumers/generate.mjs");
  const root = await testDirectory("co-paged-arrow-scratch-"),
    source = join(root, "source"),
    writer = createArrowFileCandidate(),
    input = generateDataset({ features: 4_200, profile: "balanced", seed: 11 }),
    request = generateRequests(input)[3],
    manifest = unwrap(await writer.persistFiles(input, source)),
    api = createPagedArrowFileCandidate({
      tempRoot: root,
      memoryBudget: { decodedCacheBytes: 2_000_000, indexBytes: 256 },
    });
  let p;
  try {
    p = unwrap(await api.loadFiles(manifest));
    await assert.rejects(async () => {
      const result = await api.countRegions(p, request);
      if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
    }, /query scratch/);
  } finally {
    if (p) await api.disposePrepared(p);
    await rm(root, { recursive: true, force: true });
  }
});
