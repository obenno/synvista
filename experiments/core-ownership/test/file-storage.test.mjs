import assert from "node:assert/strict";
import test from "node:test";
import { readdir, rm, stat, readFile, writeFile, truncate } from "node:fs/promises";
import { testDirectory } from "./temp.mjs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { tiny, broad, unwrap } from "./fixtures.mjs";
import { oracleRegions, oracleBlock, oracleSummary } from "./oracle.mjs";
import {
  createArrowFileCandidate,
  createPagedArrowFileCandidate,
  createParquetFileCandidate,
} from "../adapters/storage-node.mjs";
import { openDatabase } from "../adapters/duckdb-node.mjs";

const factory = { Arrow: createArrowFileCandidate, Parquet: createParquetFileCandidate };
async function refresh(manifest, file) {
  const bytes = await readFile(file.path);
  file.byteLength = bytes.length;
  file.sha256 = createHash("sha256").update(bytes).digest("hex");
  return manifest;
}

for (const kind of ["Arrow", "Parquet"]) {
  test(`${kind} file preparation reads compressed OS files and retains the original revision until final disposal`, async () => {
    const factories = await import("../adapters/storage-node.mjs");
    const root = await testDirectory("co-file-test-");
    const api = factories[`create${kind}FileCandidate`]({ tempRoot: root });
    const input = tiny();
    input.features[1].start = -0;
    input.features[0].label = "\ud800😀\u0000";
    input.provenance.transformations[0].options = JSON.parse(
      '{"__proto__":[null,{"2":"two","10":"ten"}]}',
    );
    input.provenance.transformations[0].options.zero = -0;
    const expected = structuredClone(input);
    try {
      const preparing = api.prepareDataset(input);
      input.features.length = 0;
      const p = unwrap(await preparing);
      const inventory = unwrap(await api.allocationInventory(p));
      assert.equal(inventory.storage.type, "os-files");
      assert.equal(inventory.storage.retainedSerializedBytes, 0);
      assert.equal(inventory.storage.files.length, 19);
      if (kind === "Parquet") {
        assert.ok(inventory.timings.totalCalls > 0);
        assert.ok(inventory.timings.totalWallMs >= 0);
        assert.equal(
          inventory.timings.totalCalls,
          Object.values(inventory.timings.byKind).reduce((n, item) => n + item.calls, 0),
        );
      }
      for (const file of inventory.storage.files) {
        const s = await stat(file.path);
        assert.ok(s.isFile());
        assert.equal(s.size, file.byteLength);
        assert.ok(file.sha256.match(/^[a-f0-9]{64}$/));
      }
      assert.deepEqual(unwrap(await api.exportSnapshot(p)), expected);
      assert.deepEqual(unwrap(await api.summarizeDataset(p)), oracleSummary(expected));
      assert.deepEqual(unwrap(await api.selectBlock(p, "b")), oracleBlock(expected, "b"));
      const selecting = api.selectRegionHandle(p, broad);
      const [selected] = await Promise.all([selecting, api.disposePrepared(p)]);
      assert.equal((await api.selectRegions(p, broad)).ok, false);
      assert.ok((await readdir(root)).length);
      const s = unwrap(selected);
      const materializing = api.materializeSelection(s);
      const [result] = await Promise.all([materializing, api.disposeSelection(s)]);
      assert.deepEqual(unwrap(result), oracleRegions(expected, broad));
      assert.ok(Object.isFrozen(result.value.observations));
      assert.deepEqual(await readdir(root), []);
      unwrap(await api.disposePrepared(p));
      unwrap(await api.disposeSelection(s));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

for (const kind of ["Arrow", "Parquet"]) {
  test(`${kind} fresh process reads writer-released files; borrowed bytes and metadata stay caller-owned`, async () => {
    const root = await testDirectory("co-fresh-test-");
    const source = join(root, "source"),
      tempRoot = join(root, "owned");
    await (await import("node:fs/promises")).mkdir(tempRoot);
    const helper = fileURLToPath(new URL("./file-worker-fixture.mjs", import.meta.url));
    try {
      for (const action of ["write", "read"]) {
        const r = spawnSync(process.execPath, [helper, kind, action, source, tempRoot], {
          encoding: "utf8",
          timeout: 30000,
        });
        assert.equal(r.status, 0, r.stderr);
      }
      const input = JSON.parse(await readFile(join(source, "manifest.json"), "utf8"));
      const api = factory[kind]({ tempRoot });
      const annotation = { note: "caller-owned" };
      input.files[0].annotation = annotation;
      const loading = api.loadFiles(input);
      input.files[0].rows = 999;
      await writeFile(input.files[0].path, "caller mutation");
      const p = unwrap(await loading);
      assert.deepEqual(unwrap(await api.exportSnapshot(p)), tiny());
      assert.equal(Object.isFrozen(annotation), false);
      const inv = unwrap(await api.allocationInventory(p));
      assert.ok(Object.isFrozen(inv.storage.files[0]));
      const invalid = await api.lookupFeature(p, {});
      assert.ok(Object.isFrozen(invalid.diagnostics[0].path));
      await api.disposePrepared(p);
      assert.equal(await readFile(input.files[0].path, "utf8"), "caller mutation");
      assert.deepEqual(await readdir(tempRoot), []);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  for (const damage of ["truncation", "corruption"])
    test(`${kind} rejects ${damage} with failure cleanup and no source deletion`, async () => {
      const root = await testDirectory("co-corrupt-test-");
      const api = factory[kind]({ tempRoot: root });
      try {
        const m = structuredClone(unwrap(await api.persistFiles(tiny(), join(root, "source"))));
        const f = m.files.find((f) => f.name === "features");
        if (damage === "truncation") await truncate(f.path, 32);
        else await writeFile(f.path, new Uint8Array(100));
        await refresh(m, f); // valid delivery hash must not hide malformed format
        await assert.rejects(() => api.loadFiles(m));
        assert.deepEqual(await readdir(root), ["source"]);
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    });
  test(`${kind} file admission rejects oversized declared revisions before opening paths`, async () => {
    const root = await testDirectory("co-file-cap-");
    try {
      const api = factory[kind]({ tempRoot: root });
      const m = structuredClone(unwrap(await api.persistFiles(tiny(), join(root, "source"))));
      m.files.find((f) => f.name === "features").rows = 200001;
      for (const f of m.files) f.path = "/nonexistent/persisted-file";
      await assert.rejects(() => api.loadFiles(m), /200000/);
      assert.deepEqual(await readdir(root), ["source"]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  test(`${kind} never overwrites or removes an existing persistence destination`, async () => {
    const root = await testDirectory("co-file-existing-");
    try {
      const marker = join(root, "caller.txt");
      await writeFile(marker, "keep");
      await assert.rejects(() => factory[kind]().persistFiles(tiny(), root), /EEXIST/);
      assert.equal(await readFile(marker, "utf8"), "keep");
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}

test("Arrow file metadata advertises LZ4 frames with actual uncompressed lengths, not compressed lengths", async () => {
  const { Footer } = await import("apache-arrow-ipc/ipc/metadata/file");
  const { Message } = await import("apache-arrow-ipc/ipc/metadata/message");
  const { default: lz4 } = await import("lz4js");
  const root = await testDirectory("co-codec-test-");
  try {
    const input = tiny();
    input.features[0].label = "compressible evidence ".repeat(1000);
    const m = unwrap(await createArrowFileCandidate().persistFiles(input, join(root, "source")));
    let compressed = 0;
    for (const f of m.files) {
      const b = await readFile(f.path),
        dv = new DataView(b.buffer, b.byteOffset, b.length);
      const footer = Footer.decode(
        b.subarray(b.length - 10 - dv.getInt32(b.length - 10, true), b.length - 10),
      );
      for (const block of footer.recordBatches()) {
        const off = Number(block.offset),
          header = Message.decode(b.subarray(off + 8, off + block.metaDataLength)).header();
        assert.equal(header.compression.type, 0); // format LZ4_FRAME enum
        for (const r of header.buffers) {
          if (!r.length) continue;
          const start = off + block.metaDataLength + r.offset,
            n = Number(dv.getBigInt64(start, true));
          if (n === -1) continue;
          const frame = b.subarray(start + 8, start + r.length);
          assert.equal(frame.readUInt32LE(0), 0x184d2204);
          assert.equal(lz4.decompress(frame).length, n);
          assert.ok(n > frame.length);
          compressed++;
        }
      }
    }
    assert.ok(compressed > 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Parquet footer independently reports ZSTD and rejects altered cited-observation projection", async () => {
  const root = await testDirectory("co-projection-test-");
  const api = createParquetFileCandidate({ tempRoot: root });
  try {
    const m = structuredClone(unwrap(await api.persistFiles(tiny(), join(root, "source"))));
    const f = m.files.find((f) => f.name === "citations"),
      path = join(root, "changed.parquet");
    const db = await openDatabase();
    try {
      const rows = Array.from(
        await db.query(`SELECT DISTINCT compression FROM parquet_metadata('${f.path}')`),
        (r) => r.compression,
      );
      assert.deepEqual(rows, ["ZSTD"]);
      await db.query(
        `COPY (SELECT * REPLACE (999::UINTEGER AS "observationOrdinal") FROM read_parquet('${f.path}')) TO '${path}' (FORMAT PARQUET, COMPRESSION ZSTD, COMPRESSION_LEVEL 3, USE_TMP_FILE false)`,
      );
    } finally {
      await db.close();
    }
    f.path = path;
    await refresh(m, f);
    await assert.rejects(() => api.loadFiles(m), /certificate|mapping/);
    assert.deepEqual((await readdir(root)).sort(), ["changed.parquet", "source"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("paged Arrow rejects a valid compressed file whose projected bounds contradict its canonical payload", async () => {
  const root = await testDirectory("co-arrow-projection-");
  try {
    const writer = createArrowFileCandidate({ tempRoot: root }),
      api = createPagedArrowFileCandidate({ tempRoot: root });
    const m = structuredClone(unwrap(await writer.persistFiles(tiny(), join(root, "source"))));
    const f = m.files.find((f) => f.name === "features");
    const a = await import("apache-arrow-ipc");
    const { ipcWriter } = await import("../adapters/arrow-ipc.mjs");
    const { withWriter } = await import("../adapters/files-node.mjs");
    const table = a.tableFromIPC(await readFile(f.path));
    table.getChild("start").set(0, 999);
    await rm(f.path);
    withWriter(f.path, (write) => {
      const writer = ipcWriter(write);
      writer.write(table);
      writer.close();
    });
    await refresh(m, f);
    Object.assign(
      m.certificate.files.find((entry) => entry.name === f.name),
      { byteLength: f.byteLength, sha256: f.sha256 },
    );
    await assert.rejects(() => api.loadFiles(m), /mapping/);
    assert.deepEqual(await readdir(root), ["source"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Parquet rejects extra citation rows beyond the canonical ordinal range", async () => {
  const root = await testDirectory("co-extra-citation-");
  const api = createParquetFileCandidate({ tempRoot: root });
  try {
    const m = structuredClone(unwrap(await api.persistFiles(tiny(), join(root, "source"))));
    const f = m.files.find((f) => f.name === "citations"),
      path = join(root, "extra.parquet");
    const db = await openDatabase();
    try {
      await db.query(
        `COPY (SELECT * FROM read_parquet('${f.path}') UNION ALL SELECT 999::UINTEGER, 0::UINTEGER, 0::UINTEGER) TO '${path}' (FORMAT PARQUET, COMPRESSION ZSTD, COMPRESSION_LEVEL 3, USE_TMP_FILE false)`,
      );
    } finally {
      await db.close();
    }
    f.path = path;
    f.rows++;
    await refresh(m, f);
    await assert.rejects(async () => {
      const p = await api.loadFiles(m);
      if (p.ok) await api.disposePrepared(p.value);
    }, /certificate|mapping/);
    assert.deepEqual((await readdir(root)).sort(), ["extra.parquet", "source"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const kind of ["Arrow", "Parquet"]) {
  test(
    `${kind} multi-batch files preserve cross-batch feature, pair and citation ordinals`,
    { timeout: 300000 },
    async () => {
      const { generateDataset, generateRequests } = await import("../consumers/generate.mjs");
      const input = generateDataset({ features: 2200, profile: "evidence-heavy", seed: 23 });
      const api = factory[kind](),
        p = unwrap(await api.prepareDataset(input));
      try {
        assert.deepEqual(unwrap(await api.exportSnapshot(p)), input);
        const request = generateRequests(input)[3];
        assert.deepEqual(
          unwrap(await api.selectRegions(p, request)),
          oracleRegions(input, request),
        );
        const id = input.blocks.at(-1).id;
        assert.deepEqual(unwrap(await api.selectBlock(p, id)), oracleBlock(input, id));
      } finally {
        await api.disposePrepared(p);
      }
    },
  );
  test(
    `${kind} file path completes independent literals, scans, geometry and retained revisions`,
    { timeout: 300000 },
    async () => {
      const { qualifyStorage } = await import("../consumers/storage-corpus.mjs");
      const { verifyCompletedSession } = await import("../consumers/completed-replay.mjs");
      const api = factory[kind]();
      await qualifyStorage(api);
      await verifyCompletedSession(api, tiny(), [broad], "Revisions10-retained");
    },
  );
}
