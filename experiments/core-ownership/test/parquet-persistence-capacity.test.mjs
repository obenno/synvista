import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { readdir, rm } from "node:fs/promises";
import { createParquetFileCandidate } from "../adapters/storage-node.mjs";
import { openDatabase } from "../adapters/duckdb-node.mjs";
import { decode } from "../adapters/encoding.mjs";
import { generateDataset } from "../consumers/generate.mjs";
import { testDirectory } from "./temp.mjs";

test(
  "Parquet persistence writes a spill-sized evidence-heavy workload within the 300 MiB engine limit",
  { timeout: 90_000 },
  async () => {
    const root = await testDirectory("co-parquet-persist-capacity-");
    let db;
    try {
      const input = generateDataset({ features: 175_000, profile: "evidence-heavy", seed: 11 }),
        result = await createParquetFileCandidate({ tempRoot: root }).persistFiles(
          input,
          join(root, "source"),
        );
      assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
      assert.equal(result.value.files.length, 19);
      assert.equal(result.value.certificate.counts.observations, 1_050_000);
      assert.equal(result.value.certificate.counts.sourceMappings, 2);
      assert.deepEqual(await readdir(root), ["source"]);
      const mappingFile = result.value.files.find(({ name }) => name === "sourceMappings");
      db = await openDatabase({ tempRoot: root });
      await db.registerPath("sourceMappings.parquet", mappingFile.path);
      const mappings = Array.from(
        (
          await db.query(
            "SELECT payload FROM read_parquet('sourceMappings.parquet') ORDER BY ordinal",
          )
        ).getChild("payload"),
        decode,
      );
      assert.deepEqual(mappings, input.sourceMappings);
      await db.close();
      db = null;
      assert.deepEqual(await readdir(root), ["source"]);
    } finally {
      await db?.close();
      await rm(root, { recursive: true, force: true });
    }
  },
);

test(
  "Parquet persistence preserves mappings after cumulative balanced-writer churn",
  { timeout: 60_000 },
  async () => {
    const root = await testDirectory("co-parquet-persist-balanced-");
    let db;
    try {
      const input = generateDataset({ features: 200_000, profile: "balanced", seed: 11 }),
        result = await createParquetFileCandidate({ tempRoot: root }).persistFiles(
          input,
          join(root, "source"),
        );
      assert.equal(result.ok, true, JSON.stringify(result.diagnostics));
      const mappingFile = result.value.files.find(({ name }) => name === "sourceMappings");
      db = await openDatabase({ tempRoot: root });
      await db.registerPath("sourceMappings.parquet", mappingFile.path);
      const mappings = Array.from(
        (
          await db.query(
            "SELECT payload FROM read_parquet('sourceMappings.parquet') ORDER BY ordinal",
          )
        ).getChild("payload"),
        decode,
      );
      assert.deepEqual(mappings, input.sourceMappings);
    } finally {
      await db?.close();
      await rm(root, { recursive: true, force: true });
    }
  },
);
