import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { openDatabase } from "../adapters/duckdb-node.mjs";
import { testDirectory } from "./temp.mjs";

test("Node DuckDB owns a 300 MiB spill directory and removes it on close", async () => {
  const root = await testDirectory("co-duckdb-spill-");
  let db;
  try {
    db = await openDatabase({
      memoryBytes: 300 * 1024 * 1024,
      maxTempDirectoryBytes: 1024 * 1024 * 1024,
      tempRoot: root,
    });
    assert.deepEqual(
      {
        enabled: db.spill.enabled,
        memoryLimitBytes: db.spill.memoryLimitBytes,
        maxTempDirectoryBytes: db.spill.maxTempDirectoryBytes,
        owned: db.spill.owned,
      },
      {
        enabled: true,
        memoryLimitBytes: 300 * 1024 * 1024,
        maxTempDirectoryBytes: 1024 * 1024 * 1024,
        owned: true,
      },
    );
    assert.ok(existsSync(db.spill.directory));
    assert.match(db.spill.directory, /synvista-duckdb-spill-/);
    assert.deepEqual(readdirSync(db.spill.directory), []);
    await db.close();
    db = null;
    assert.equal(existsSync(root), true);
    assert.deepEqual(readdirSync(root), []);
  } finally {
    await db?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("Node DuckDB can place a writable database inside its owned scratch directory", async () => {
  const root = await testDirectory("co-duckdb-persistent-scratch-");
  let db;
  try {
    db = await openDatabase({
      memoryBytes: 300 * 1024 * 1024,
      maxTempDirectoryBytes: 1024 * 1024 * 1024,
      tempRoot: root,
      persistent: true,
    });
    await db.query(
      "CREATE TABLE encoded AS SELECT i, md5(i::VARCHAR) AS payload FROM range(10000) t(i)",
    );
    assert.equal(
      Number((await db.query("SELECT count(*) AS n FROM encoded")).getChild("n").get(0)),
      10_000,
    );
    assert.deepEqual(
      Object.fromEntries(
        Array.from(
          await db.query(
            "SELECT name, value FROM duckdb_settings() WHERE name IN ('memory_limit','max_temp_directory_size')",
          ),
          (row) => [row.name, row.value],
        ),
      ),
      { max_temp_directory_size: "1.0 GiB", memory_limit: "300.0 MiB" },
    );
    const io = (await db.memory()).spillIO;
    assert.ok(
      io.some(({ path, writeBytes }) => path.endsWith("database.duckdb") && writeBytes > 0),
    );
    assert.ok(
      io.some(({ path, writeBytes }) => path.endsWith("database.duckdb.wal") && writeBytes > 0),
    );
    await db.close();
    db = null;
    assert.deepEqual(readdirSync(root), []);
  } finally {
    await db?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("Node DuckDB completes a correct external sort with spill reads and writes", async () => {
  const root = await testDirectory("co-duckdb-external-sort-");
  const rows = 20_000_000;
  let db;
  try {
    db = await openDatabase({
      memoryBytes: 300 * 1024 * 1024,
      maxTempDirectoryBytes: 1024 * 1024 * 1024,
      tempRoot: root,
    });
    const result = (
      await db.query(
        `SELECT count(*)::DOUBLE AS rows, first(i)::DOUBLE AS first_value, last(i)::DOUBLE AS last_value, min(i)::DOUBLE AS minimum, max(i)::DOUBLE AS maximum, sum(i::DOUBLE) AS checksum FROM (SELECT i FROM range(${rows}) t(i) ORDER BY i DESC) ordered`,
      )
    )
      .get(0)
      .toJSON();
    assert.deepEqual(result, {
      rows,
      first_value: rows - 1,
      last_value: 0,
      minimum: 0,
      maximum: rows - 1,
      checksum: (rows * (rows - 1)) / 2,
    });
    const settings = Object.fromEntries(
        Array.from(
          await db.query(
            "SELECT name, value FROM duckdb_settings() WHERE name IN ('memory_limit','max_temp_directory_size','preserve_insertion_order')",
          ),
          (row) => [row.name, row.value],
        ),
      ),
      spill = (await db.memory()).spillIO;
    assert.deepEqual(settings, {
      max_temp_directory_size: "1.0 GiB",
      memory_limit: "300.0 MiB",
      preserve_insertion_order: "false",
    });
    assert.ok(spill.some(({ writeBytes }) => writeBytes > 0));
    assert.ok(spill.some(({ readBytes }) => readBytes > 0));
    assert.ok(readdirSync(db.spill.directory).length > 0);
    await db.close();
    db = null;
    assert.deepEqual(readdirSync(root), []);
  } finally {
    await db?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("Node DuckDB removes its spill directory when startup fails", async () => {
  const root = await testDirectory("co-duckdb-spill-failure-");
  try {
    await assert.rejects(
      () =>
        openDatabase({
          memoryBytes: 300 * 1024 * 1024,
          maxTempDirectoryBytes: 0,
          tempRoot: root,
        }),
      /Invalid DuckDB temporary-storage budget/,
    );
    assert.deepEqual(readdirSync(root), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("Node DuckDB removes owned temporary files after a query failure", async () => {
  const root = await testDirectory("co-duckdb-spill-query-failure-");
  let db;
  try {
    db = await openDatabase({
      memoryBytes: 300 * 1024 * 1024,
      maxTempDirectoryBytes: 1024 * 1024 * 1024,
      tempRoot: root,
    });
    writeFileSync(`${db.spill.directory}/failure-marker`, "owned scratch");
    await assert.rejects(() => db.query("SELECT * FROM missing_spill_fixture"), /does not exist/);
    await db.close();
    db = null;
    assert.deepEqual(readdirSync(root), []);
  } finally {
    await db?.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("Node DuckDB waits for spill cleanup before rejecting a streamed consumer failure", async () => {
  const root = await testDirectory("co-duckdb-spill-stream-failure-");
  let db;
  try {
    db = await openDatabase({
      memoryBytes: 300 * 1024 * 1024,
      maxTempDirectoryBytes: 1024 * 1024 * 1024,
      tempRoot: root,
    });
    writeFileSync(`${db.spill.directory}/failure-marker`, "owned scratch");
    await assert.rejects(
      () =>
        db.stream("SELECT i FROM range(100000) t(i)", () => {
          throw new Error("consumer failed");
        }),
      /consumer failed/,
    );
    assert.deepEqual(readdirSync(root), []);
    db = null;
  } finally {
    await db?.close();
    await rm(root, { recursive: true, force: true });
  }
});
