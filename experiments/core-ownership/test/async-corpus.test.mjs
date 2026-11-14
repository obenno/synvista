import test from "node:test";
import { createArrowCandidate } from "../adapters/arrow.mjs";
import { createParquetCandidate } from "../adapters/parquet.mjs";
import { openDatabase } from "../adapters/duckdb-node.mjs";
import { qualifyLiteralsAsync } from "../consumers/literals-async.mjs";

test("Arrow completes the independent full literal corpus", () =>
  qualifyLiteralsAsync(createArrowCandidate()));
test("Parquet completes the independent full literal corpus", { timeout: 120000 }, () =>
  qualifyLiteralsAsync(createParquetCandidate(openDatabase)),
);
