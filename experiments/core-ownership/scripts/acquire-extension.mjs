import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
const directory = new URL("../.local/extensions/", import.meta.url);
await mkdir(directory, { recursive: true });
const url = "https://extensions.duckdb.org/v1.4.3/wasm_eh/parquet.duckdb_extension.wasm";
const hash = "22765c8f7dc741cda2b571a66ac7bb355295d7d69a6c37e5315b265672984f55";
const target = new URL("wasm_eh.wasm", directory);
let bytes;
try {
  bytes = await readFile(target);
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  const run = spawnSync("curl", ["-fL", "--max-time", "60", url], { maxBuffer: 8 * 1024 * 1024 });
  if (run.status !== 0) throw new Error(`Extension download failed: ${run.stderr}`);
  bytes = run.stdout;
}
if (createHash("sha256").update(bytes).digest("hex") !== hash)
  throw new Error("Extension hash mismatch; expected identity is never refreshed");
try {
  await writeFile(target, bytes, { flag: "wx" });
} catch (e) {
  if (e.code !== "EEXIST") throw e;
}
const browser = new URL("v1.4.3/wasm_eh/", directory);
await mkdir(browser, { recursive: true });
await writeFile(new URL("parquet.duckdb_extension.wasm", browser), bytes);
console.log(JSON.stringify({ url, sha256: hash, bytes: bytes.length, target: target.pathname }));
