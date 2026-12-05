import test from "node:test";
import { createArrowCandidate } from "../adapters/arrow.mjs";
import { createParquetCandidate } from "../adapters/parquet.mjs";
import { openDatabase } from "../adapters/duckdb-node.mjs";
import { qualifyStorage } from "../consumers/storage-corpus.mjs";
test("Arrow persisted input, two instances, conflicts and 240 independent requests", () =>
  qualifyStorage(createArrowCandidate(), { literals: false }));
test(
  "Parquet persisted input, two instances, conflicts and 240 independent requests",
  { timeout: 120000 },
  () => qualifyStorage(createParquetCandidate(openDatabase), { literals: false }),
);
