import { createHash } from "node:crypto";
import { readFile, readdir, lstat } from "node:fs/promises";
import { join } from "node:path";

// Include the full executed codec/engine package graphs, not only manifest pins.
export async function storageRuntimeHashes(root) {
  const hashes = {};
  async function walk(path, name) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      const next = join(path, entry.name),
        key = `${name}/${entry.name}`;
      if (entry.isDirectory()) await walk(next, key);
      else if ((await lstat(next)).isFile())
        hashes[key] = createHash("sha256")
          .update(await readFile(next))
          .digest("hex");
    }
  }
  await walk(join(root, "node_modules"), "node_modules");
  const extension = join(root, ".local/extensions/wasm_eh.wasm");
  hashes["parquet-extension"] = createHash("sha256")
    .update(await readFile(extension))
    .digest("hex");
  return hashes;
}
