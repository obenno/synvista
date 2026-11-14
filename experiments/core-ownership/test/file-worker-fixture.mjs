import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createArrowFileCandidate, createParquetFileCandidate } from "../adapters/storage-node.mjs";
import { tiny, broad, unwrap } from "./fixtures.mjs";
import { oracleRegions } from "./oracle.mjs";
const [kind, action, source, tempRoot] = process.argv.slice(2);
const api = (kind === "Arrow" ? createArrowFileCandidate : createParquetFileCandidate)({
  tempRoot,
});
if (action === "write") {
  const manifest = unwrap(await api.persistFiles(tiny(), source));
  await writeFile(join(source, "manifest.json"), JSON.stringify(manifest));
} else {
  const p = unwrap(
    await api.loadFiles(JSON.parse(await readFile(join(source, "manifest.json"), "utf8"))),
  );
  try {
    assert.deepEqual(unwrap(await api.exportSnapshot(p)), tiny());
    assert.deepEqual(unwrap(await api.selectRegions(p, broad)), oracleRegions(tiny(), broad));
  } finally {
    await api.disposePrepared(p);
  }
}
