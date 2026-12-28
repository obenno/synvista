import assert from "node:assert/strict";
import { lstat } from "node:fs/promises";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const consumerDir = fileURLToPath(new URL("./", import.meta.url));

for (const pkg of ["@axonflux/synvista-core", "@axonflux/synvista-mcscan"]) {
  const pkgDir = join(consumerDir, "node_modules", ...pkg.split("/"));
  assert.equal((await lstat(pkgDir)).isSymbolicLink(), false, `${pkg} must not be a symlink`);
}

assert.throws(() => require.resolve("zod"), { code: "MODULE_NOT_FOUND" });
assert.throws(() => require.resolve("@axonflux/synvista-mcscan/dist/parsers.js"), {
  code: "ERR_PACKAGE_PATH_NOT_EXPORTED",
});

// Strip Node and DOM host globals before importing @axonflux/synvista-core and @axonflux/synvista-mcscan root.
for (const name of [
  "process",
  "Buffer",
  "global",
  "window",
  "document",
  "TextEncoder",
  "TextDecoder",
  "crypto",
  "URL",
  "fetch",
  "performance",
  "setTimeout",
]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: undefined });
}

const core = await import("@axonflux/synvista-core");
const mcscan = await import("@axonflux/synvista-mcscan");

assert.deepEqual(Object.keys(mcscan).sort(), [
  "MCSCAN_CONVERTER_VERSION",
  "convertMcscan",
  "parseAnchors",
  "parseBed",
  "parseChromSizes",
  "sha256Utf8",
]);

const qBed = ["chrQ1\t10\t100\t#qg1\t0\t+", "chrQ1\t150\t260\tqg2\t0\t-"].join("\n") + "\n";
const sBed = ["chrS1\t20\t140\tsg1\t0\t+", "chrS1\t200\t360\tsg2\t0\t+"].join("\n") + "\n";
const seed = ["###", "#qg1\tsg1\t250", "qg2\tsg2\t190L"].join("\n") + "\n";
const qSizes = "chrQ1\t1000\n";
const sSizes = "chrS1\t1200\n";

assert.match(mcscan.sha256Utf8(qBed), /^[\da-f]{64}$/);
assert.equal(mcscan.parseBed(qBed).ok, true);
assert.equal(mcscan.parseAnchors(seed).ok, true);
assert.equal(mcscan.parseChromSizes(qSizes).ok, true);

const converted = mcscan.convertMcscan({
  datasetId: "host-neutral-mcscan",
  revision: "r1",
  query: {
    bed: { id: "q.bed", kind: "synthetic", label: "q.bed", text: qBed },
    assemblyId: "aq",
    chromSizes: { id: "q.sizes", kind: "synthetic", label: "q.sizes", text: qSizes },
  },
  subject: {
    bed: { id: "s.bed", kind: "synthetic", label: "s.bed", text: sBed },
    assemblyId: "as",
    chromSizes: { id: "s.sizes", kind: "synthetic", label: "s.sizes", text: sSizes },
  },
  seed: { id: "seed.anchors", kind: "synthetic", label: "seed.anchors", text: seed },
});

assert.equal(converted.ok, true);
assert.equal(converted.dataset.schemaVersion, core.schemaVersion);
assert.equal(converted.dataset.blocks.length, 1);
assert.equal(converted.dataset.blocks[0].orientation, "forward");

const validated = core.validateDataset(converted.dataset);
assert.equal(validated.ok, true);
const prepared = core.prepareDataset(converted.dataset);
assert.equal(prepared.ok, true);
assert.equal(core.summarizeDataset(prepared.value).counts.blocks, 1);
