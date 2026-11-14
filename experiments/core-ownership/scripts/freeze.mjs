import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { candidates } from "../consumers/corpus.mjs";
import { resourceLimits } from "../dist/index.js";
import {
  featureCap,
  requiredSizes,
  artifactByteCap,
  planDataset,
} from "../consumers/benchmark-input.mjs";
const root = fileURLToPath(new URL("../", import.meta.url));
const destination = resolve(process.argv[2]);
await mkdir(destination);
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const files = {};
async function tree(path, prefix) {
  for (const entry of (await readdir(path, { withFileTypes: true })).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    if (entry.isDirectory()) await tree(join(path, entry.name), `${prefix}/${entry.name}`);
    else {
      const bytes = await readFile(join(path, entry.name));
      files[`${prefix}/${entry.name}`] = { sha256: hash(bytes), bytes: bytes.length };
    }
  }
}
for (const name of [
  "src",
  "authoring",
  "schemas",
  "consumers",
  "scripts",
  "test",
  "dist",
  "adapters",
])
  await tree(join(root, name), name);
for (const name of [
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "tsconfig.authoring.json",
  "LICENSE",
  "CONTRACT.md",
  "STORES.md",
  "README.md",
  "provenance.json",
  "provenance-amended.json",
  "AMENDMENT-2026-11-14.md",
  "REVIEW-AMENDED.md",
])
  files[name] = { sha256: hash(await readFile(join(root, name))) };
const contextRoot = "/data/tmp/opencode/synvista-co/context";
const executionInputs = {};
for (const name of [
  "authority-exploration.md",
  "oracle-plan.md",
  "maintainer-decisions-2026-11-13.md",
  "workflow.md",
])
  executionInputs[name] = {
    path: join(contextRoot, name),
    ...(await readFile(join(contextRoot, name))
      .then((bytes) => ({ sha256: hash(bytes), status: "available" }))
      .catch((error) => ({ status: "unavailable", reason: error.code }))),
  };
const derivativeInputs = [];
for (const path of [
  "packages/core/src/schema/dataset.ts",
  "packages/core/src/json-input.ts",
  "packages/core/src/ownership.ts",
  "packages/core/src/diagnostics.ts",
  "packages/core/src/references.ts",
  "packages/core/src/semantics.ts",
  "packages/core/src/fingerprint.ts",
  "packages/core/tests/prepare.test.ts",
]) {
  const commit = "bdb61c70099b9d059ab26fe479ed56d9e294d56c";
  const read = spawnSync("git", ["--no-replace-objects", "show", `${commit}:${path}`], {
    cwd: root,
  });
  if (read.status !== 0) throw new Error(`Missing derivative ${path}`);
  derivativeInputs.push({
    commit,
    path,
    sha256: hash(read.stdout),
    license: "MIT, Copyright (c) 2026 obenno",
  });
}
const sourceIdentity = hash(JSON.stringify(files));
const manifest = {
  schemaVersion: 1,
  scope: "CO-A source/configuration identity; not campaign Freeze A/B",
  sourceIdentity,
  gitHead: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim(),
  files,
  executionInputs,
  derivativeInputs,
  resourceLimits,
  campaign: {
    featureCap,
    requiredSizes,
    artifactByteCap,
    profiles: requiredSizes.flatMap((size) =>
      ["balanced", "evidence-heavy"].map((profile) => ({
        size,
        profile,
        ...planDataset(size, profile),
      })),
    ),
  },
  candidates: [
    ...candidates,
    {
      id: "TS-arrow",
      options: {},
      engine:
        "Node/Bun: apache-arrow@21.2.0 IPC file + lz4js@0.2.0 LZ4_FRAME; pinned length-prefix correction; shared JS indexes",
      variants: ["node-bun-compressed-os-file", "legacy-arrow17-browser-and-byte-buffer"],
    },
    {
      id: "TS-parquet-db",
      options: {},
      engine: "@duckdb/duckdb-wasm@1.32.0; DuckDB v1.4.3; EH; threads=1",
      variants: [
        "node-bun-worker-os-files-zstd-level3",
        "legacy-browser-worker-local-http-memory-file",
      ],
    },
  ].map((candidate) => ({
    ...candidate,
    configurationSha256: hash(JSON.stringify(candidate)),
    sourceIdentity,
    qualification:
      "consult DISK-STORAGE-2026-11-14.md and external current receipts; historical ledgers do not qualify changed source",
    performanceWinner: false,
  })),
  biologicalRawIncluded: false,
  acquisitionComplete: Object.values(executionInputs).every(
    (input) => input.status === "available",
  ),
  allHostQualified: false,
  finalMeasurement: false,
};
await writeFile(join(destination, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", {
  flag: "wx",
  mode: 0o444,
});
console.log(
  JSON.stringify({
    manifest: join(destination, "manifest.json"),
    sourceIdentity,
    candidates: manifest.candidates.length,
  }),
);
