// Harness-only tiny real-engine controls. Whole-file buffers never used in capacity.
import { tiny, broad } from "../test/fixtures.mjs";
import { oracleBlock, oracleRegions } from "../test/oracle.mjs";
import { check, equal, unwrap } from "./assert.mjs";
import { verifyRetained } from "./capacity-oracle.mjs";
import { browserIdentity, incrementalSHA256, verifyBrowserHash } from "./browser-identity.mjs";
import { artifactByteCap, tableNames } from "./benchmark-input.mjs";
import { Footer } from "apache-arrow-ipc/ipc/metadata/file";
import { Message } from "apache-arrow-ipc/ipc/metadata/message";
import {
  arrow,
  ipcWriter,
} from "../node_modules/@synvista-experiment/core-ownership/adapters/arrow-ipc.mjs";
import { openDatabase } from "@synvista-experiment/core-ownership/duckdb-browser";

export const controlCases = [
  "identity",
  "bounds",
  "ordinal",
  "citation",
  "manifest",
  "prepared-operation",
  "region-acquisition",
  "block-acquisition",
  "selection-operation",
];
export const opfsEntries = async () => {
  const root = await navigator.storage.getDirectory(),
    names = [];
  for await (const name of root.keys()) if (name.startsWith("synvista-")) names.push(name);
  return names.sort();
};
const read = async (dir, name) =>
  new Uint8Array(await (await (await dir.getFileHandle(name)).getFile()).arrayBuffer());
const write = async (dir, name, bytes) => {
  const h = await (await dir.getFileHandle(name, { create: true })).createSyncAccessHandle();
  try {
    h.truncate(0);
    for (let at = 0; at < bytes.length;) {
      const n = h.write(bytes.subarray(at, at + 65536), { at });
      check(n > 0, "fixture write progress");
      at += n;
    }
    h.flush();
  } finally {
    h.close();
  }
};
const identity = (bytes) => ({
  byteLength: bytes.length,
  sha256: incrementalSHA256().update(bytes).digest(),
});
async function rejected(operation, reason) {
  let error;
  try {
    await operation();
  } catch (e) {
    error = String(e);
  }
  check(error && reason.test(error), `specific rejection ${reason}: ${error}`);
  return error;
}

export async function browserControl(api, spec, timer) {
  const phase = (n, c, f) => timer.phase(n, c, f),
    kind = spec.control;
  if (kind === "identity") {
    const hash = await phase("independent-hash-calibration", "oracle", verifyBrowserHash);
    const input = tiny();
    input.features[0].label = "\ud800😀";
    input.features[1].start = -0;
    const p = await phase("prepare", "processing", async () =>
      unwrap(await api.prepareDataset(input)),
    );
    const original = await phase("independent-identities", "oracle", () => {
      const expected = browserIdentity(input, true).sha256;
      equal(p.fingerprint, expected, "candidate independent identity");
      return { serialized: browserIdentity(input), fingerprint: expected };
    });
    const snapshot = await phase("snapshot-export", "processing", async () =>
      unwrap(await api.exportSnapshot(p)),
    );
    await phase("snapshot-oracle", "oracle", () => {
      equal(snapshot, input, "full identity snapshot");
      equal(browserIdentity(snapshot), original.serialized, "serialized snapshot");
    });
    await phase("dispose-prepared", "processing", () => api.disposePrepared(p));
    return { control: kind, hash, original, accepted: true };
  }
  if (kind === "manifest") {
    const root = await navigator.storage.getDirectory(),
      before = await opfsEntries();
    const base = {
      version: 1,
      format: spec.format,
      directory: "synvista-00000000-0000-0000-0000-000000000000",
      files: tableNames.map((name) => ({
        name,
        rows: 1,
        collection: ![
          "schemaVersion",
          "datasetId",
          "revision",
          "coordinateSystem",
          "comparison",
          "provenance",
        ].includes(name),
        auxiliary: name === "citations",
        byteLength: 1,
        sha256: "a".repeat(64),
      })),
    };
    const cases = [
        ["absent", (m) => m.files.pop(), /Incomplete persisted table manifest/],
        [
          "duplicate",
          (m) => (m.files[1] = structuredClone(m.files[0])),
          /duplicate persisted table/,
        ],
        [
          "feature-overcap",
          (m) => (m.files.find((f) => f.name === "features").rows = 200001),
          /0\.\.200000 total canonical features/,
        ],
        [
          "byte-overcap",
          (m) => (m.files[0].byteLength = artifactByteCap),
          /Invalid OPFS file identity/,
        ],
      ],
      receipts = [];
    // The source does not exist. An I/O failure is not accepted as admission proof.
    let absent = false;
    try {
      await root.getDirectoryHandle(base.directory);
    } catch (e) {
      absent = e.name === "NotFoundError";
    }
    check(absent, "admission sentinel absent");
    for (const [name, mutate, reason] of cases) {
      const manifest = structuredClone(base);
      mutate(manifest);
      const original = structuredClone(manifest);
      const error = await phase(`reject-${name}`, "processing", () =>
        rejected(() => api.loadFiles(manifest), reason),
      );
      await phase(`verify-${name}`, "oracle", async () => {
        equal(manifest, original, "caller manifest unchanged");
        equal(await opfsEntries(), before, "no allocated OPFS root");
      });
      receipts.push({ name, error, preallocation: true, callerUnchanged: true });
    }
    return { control: kind, cases: receipts, accepted: true };
  }
  if (
    [
      "prepared-operation",
      "region-acquisition",
      "block-acquisition",
      "selection-operation",
    ].includes(kind)
  ) {
    const input = tiny(),
      p = await phase("prepare", "processing", async () => unwrap(await api.prepareDataset(input)));
    let full;
    const witness = await phase("accepted-operation-and-disposal", "processing", async () => {
      if (kind === "prepared-operation") {
        const pending = api.exportSnapshot(p);
        await api.disposePrepared(p);
        full = unwrap(await pending);
        check(!(await api.exportSnapshot(p)).ok, "later prepared call rejects");
        unwrap(await api.disposePrepared(p));
      } else {
        const block = kind === "block-acquisition";
        const pending = block
          ? api.selectBlockHandle(p, input.blocks[0].id)
          : api.selectRegionHandle(p, broad);
        // Start acquisition before disposal. For Arrow it finishes synchronously;
        // Parquet holds a private accepted-operation lease across awaits.
        const selection = kind === "selection-operation" ? unwrap(await pending) : null;
        await api.disposePrepared(p);
        const accepted = selection ?? unwrap(await pending);
        check(!(await api.selectRegionHandle(p, broad)).ok, "later acquisition rejects");
        const operation = block
          ? api.materializeBlockSelection(accepted)
          : api.materializeSelection(accepted);
        await api.disposeSelection(accepted);
        full = unwrap(await operation);
        check(
          !(
            await (block
              ? api.materializeBlockSelection(accepted)
              : api.materializeSelection(accepted))
          ).ok,
          "later selection operation rejects",
        );
        unwrap(await api.disposeSelection(accepted));
        unwrap(await api.disposePrepared(p));
      }
      return {
        acceptedBeforeDisposal: true,
        laterUseRejected: true,
        idempotent: true,
        semantics:
          spec.format === "arrow"
            ? "synchronous core completion"
            : "asynchronous private operation lease",
      };
    });
    await phase("independent-post-release-oracle", "oracle", () => {
      if (kind === "prepared-operation")
        equal(full, input, "accepted full snapshot after disposal");
      else if (kind === "block-acquisition")
        equal(full, oracleBlock(input, input.blocks[0].id), "accepted block after disposal");
      else verifyRetained(full, input, broad);
      const frozen = (v) => {
        if (v && typeof v === "object") {
          check(Object.isFrozen(v), "post-release deeply frozen");
          for (const x of Object.values(v)) frozen(x);
        }
      };
      frozen(full);
    });
    return { control: kind, ...witness, fullSha256: browserIdentity(full).sha256, accepted: true };
  }
  const input = tiny();
  if (kind === "prefix") input.features[0].label = "compressible original fixture ".repeat(1000);
  const manifest = structuredClone(
    await phase("persist-fixture", "processing", async () => unwrap(await api.persistFiles(input))),
  );
  const root = await navigator.storage.getDirectory(),
    dir = await root.getDirectoryHandle(manifest.directory),
    table = kind === "citation" ? "citations" : "features",
    filename = `${table}.${spec.format}`,
    file = manifest.files.find((f) => f.name === table);
  const before = await opfsEntries();
  let compressed = null;
  await phase("independent-file-mutation", "overhead", async () => {
    const bytes = await read(dir, filename);
    if (kind === "prefix") {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        footer = Footer.decode(
          bytes.subarray(
            bytes.length - 10 - view.getInt32(bytes.length - 10, true),
            bytes.length - 10,
          ),
        );
      let target,
        fallbacks = 0;
      for (const block of footer.recordBatches()) {
        const offset = Number(block.offset),
          header = Message.decode(
            bytes.subarray(offset + 8, offset + block.metaDataLength),
          ).header();
        equal(header.compression.type, 0, "LZ4 frame enum");
        for (const region of header.buffers) {
          if (!region.length) continue;
          const start = offset + block.metaDataLength + region.offset,
            length = view.getBigInt64(start, true);
          if (length === -1n) fallbacks++;
          else if (length > 1n && !target) {
            equal(view.getUint32(start + 8, true), 0x184d2204, "independent LZ4 frame magic");
            target = { start, length };
          }
        }
      }
      check(target && fallbacks > 0, "compressed and fallback witnesses");
      const original = bytes.slice();
      view.setBigInt64(target.start, 1n, true);
      equal(
        Array.from(bytes.subarray(0, target.start)),
        Array.from(original.subarray(0, target.start)),
        "prefix-only prelude",
      );
      equal(
        Array.from(bytes.subarray(target.start + 8)),
        Array.from(original.subarray(target.start + 8)),
        "prefix-only suffix",
      );
      compressed = { decodedLength: String(target.length), changedDecodedLength: 1, fallbacks };
      await write(dir, filename, bytes);
    } else if (spec.format === "arrow") {
      const decoded = arrow.tableFromIPC(bytes),
        column =
          kind === "bounds" ? "start" : kind === "ordinal" ? "ordinal" : "observationOrdinal";
      decoded.getChild(column).set(0, 999);
      const chunks = [],
        writer = ipcWriter((b) => chunks.push(b.slice()));
      writer.write(decoded);
      writer.close();
      const encoded = new Uint8Array(chunks.reduce((n, b) => n + b.length, 0));
      let at = 0;
      for (const b of chunks) {
        encoded.set(b, at);
        at += b.length;
      }
      await write(dir, filename, encoded);
    } else {
      const db = await openDatabase();
      try {
        await db.registerHandle("source.parquet", await dir.getFileHandle(filename));
        await db.registerHandle(
          "changed.parquet",
          await dir.getFileHandle("changed.parquet", { create: true }),
        );
        const expression =
          kind === "bounds"
            ? '999::DOUBLE AS "start"'
            : kind === "ordinal"
              ? "999::UINTEGER AS ordinal"
              : '999::UINTEGER AS "observationOrdinal"';
        await db.query(
          `COPY (SELECT * REPLACE (${expression}) FROM read_parquet('source.parquet')) TO 'changed.parquet' (FORMAT PARQUET, COMPRESSION ZSTD, COMPRESSION_LEVEL 3, ROW_GROUP_SIZE 2048, USE_TMP_FILE false)`,
        );
      } finally {
        await db.close();
      }
      await write(dir, filename, await read(dir, "changed.parquet"));
      await dir.removeEntry("changed.parquet");
    }
    Object.assign(file, identity(await read(dir, filename)));
    const certified = manifest.certificate.files.find((entry) => entry.name === file.name);
    certified.byteLength = file.byteLength;
    certified.sha256 = file.sha256;
  });
  const originalManifest = structuredClone(manifest),
    sourceHashes = {};
  await phase("borrowed-identities-before", "oracle", async () => {
    for (const f of manifest.files)
      sourceHashes[f.name] = identity(await read(dir, `${f.name}.${spec.format}`));
  });
  const error = await phase("load-malformed-valid-hash", "processing", () =>
    rejected(
      () => api.loadFiles(manifest),
      kind === "prefix" ? /Arrow uncompressed length mismatch/ : /mapping/,
    ),
  );
  await phase("borrowed-preservation", "oracle", async () => {
    equal(manifest, originalManifest, "caller manifest unchanged");
    equal(await opfsEntries(), before, "failed private copy removed");
    for (const f of manifest.files)
      equal(
        identity(await read(dir, `${f.name}.${spec.format}`)),
        sourceHashes[f.name],
        "borrowed bytes unchanged",
      );
  });
  await phase("remove-caller-fixture", "overhead", () =>
    root.removeEntry(manifest.directory, { recursive: true }),
  );
  return {
    control: kind,
    error,
    table,
    rows: file.rows,
    validDeliveryIdentity: true,
    sourceHashes,
    compressed,
    borrowedPreserved: true,
    privateCopyRemoved: true,
    accepted: true,
  };
}
