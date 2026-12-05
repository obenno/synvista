import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { testDirectory } from "./temp.mjs";
import { join } from "node:path";
import { Footer } from "apache-arrow-ipc/ipc/metadata/file";
import { Message } from "apache-arrow-ipc/ipc/metadata/message";
import { createArrowFileCandidate } from "../adapters/storage-node.mjs";
import { tiny, unwrap } from "./fixtures.mjs";

for (const variant of ["valid", "too-small-positive", "zero", "too-large"]) {
  test(
    `Arrow persisted LZ4 prefix ${variant} preserves source files and cleans owned copies`,
    { timeout: 30000 },
    async () => {
      const root = await testDirectory("co-file-prefix-");
      const source = join(root, "source"),
        api = createArrowFileCandidate({ tempRoot: root });
      let prepared;
      try {
        const input = tiny();
        input.features[0].label = "compressible parent review ".repeat(1000);
        const manifest = structuredClone(unwrap(await api.persistFiles(input, source)));
        const file = manifest.files.find((f) => f.name === "features");
        const bytes = await readFile(file.path);
        // Parse raw persisted metadata rather than using the loader's validator or
        // decoder as the test oracle. Change only a length prefix, not the LZ4 frame.
        const footer = Footer.decode(
          bytes.subarray(
            bytes.length - 10 - bytes.readInt32LE(bytes.length - 10),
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
          assert.equal(header.compression.type, 0); // IPC LZ4_FRAME enum
          for (const region of header.buffers) {
            if (!region.length) continue;
            const start = offset + block.metaDataLength + region.offset,
              length = bytes.readBigInt64LE(start);
            if (length === -1n) fallbacks++;
            else if (length > 1n && !target) {
              assert.equal(bytes.readUInt32LE(start + 8), 0x184d2204);
              target = { start, length };
            }
          }
        }
        assert.ok(target, "fixture must contain a compressed LZ4 buffer");
        assert.ok(fallbacks > 0, "fixture must also retain valid -1 fallback buffers");

        if (variant !== "valid") {
          const changed = Buffer.from(bytes);
          const length =
            variant === "zero" ? 0n : variant === "too-small-positive" ? 1n : target.length + 1n;
          changed.writeBigInt64LE(length, target.start);
          assert.notDeepEqual(changed, bytes);
          assert.deepEqual(changed.subarray(0, target.start), bytes.subarray(0, target.start));
          assert.deepEqual(changed.subarray(target.start + 8), bytes.subarray(target.start + 8));
          await writeFile(file.path, changed);
          // A correct delivery hash must not make malformed IPC metadata acceptable.
          file.sha256 = createHash("sha256").update(changed).digest("hex");
          file.byteLength = changed.length;
          await assert.rejects(async () => {
            prepared = unwrap(await api.loadFiles(manifest));
          }, /Arrow uncompressed length mismatch/);
        } else {
          prepared = unwrap(await api.loadFiles(manifest));
          assert.deepEqual(unwrap(await api.exportSnapshot(prepared)), input);
          unwrap(await api.disposePrepared(prepared));
          prepared = null;
        }
        assert.deepEqual(await readdir(root), ["source"]);
        // All borrowed files, including the deliberately altered one, survive intact.
        for (const f of manifest.files) {
          const sourceBytes = await readFile(f.path);
          assert.equal(sourceBytes.length, f.byteLength);
          assert.equal(createHash("sha256").update(sourceBytes).digest("hex"), f.sha256);
        }
      } finally {
        if (prepared) await api.disposePrepared(prepared);
        await rm(root, { recursive: true, force: true });
      }
    },
  );
}
