import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, expect, test } from "vitest";
import {
  prepareDataset,
  selectBlock,
  summarizeDataset,
  validateDataset,
} from "../../packages/core/src/index.js";

const root = fileURLToPath(new URL("../../", import.meta.url));
const reference = join(root, "fixtures/reference/compact");
const canonical = join(root, "fixtures/canonical");
let workspace: string;

beforeAll(() => {
  workspace = mkdtempSync(join(tmpdir(), "synvista-conversion-workspace-"));
  // Run the real npm command (including its standalone build) against a disposable
  // copy. Reuse installed dependencies, but resolve the workspace core locally.
  for (const path of [
    "package.json",
    "tsconfig.base.json",
    "packages/core/package.json",
    "packages/core/tsconfig.json",
    "packages/core/src",
    "packages/browser/package.json",
    "scripts/fixtures",
    "tools/fixtures",
    "tools/reference/source-pin.json",
    "fixtures/reference",
    "fixtures/canonical/manifest.json",
    "fixtures/canonical/synthetic-inputs.json",
  ]) {
    cpSync(join(root, path), join(workspace, path), {
      recursive: true,
      filter: (source) => basename(source) !== ".external",
    });
  }
  mkdirSync(join(workspace, "node_modules/@axonflux"), { recursive: true });
  for (const dependency of [".bin", "@noble", "zod"])
    symlinkSync(
      join(root, "node_modules", dependency),
      join(workspace, "node_modules", dependency),
      "junction",
    );
  symlinkSync(
    join(workspace, "packages/core"),
    join(workspace, "node_modules/@axonflux/synvista-core"),
    "junction",
  );
});

afterAll(() => rmSync(workspace, { recursive: true, force: true }));

function run(output: string, ...options: string[]) {
  return spawnSync("npm", ["run", "fixtures:convert", "--", "--output", output, ...options], {
    cwd: workspace,
    encoding: "utf8",
    timeout: 20_000,
  });
}

test("the fixture command preserves BED bounds, seed-only support, and supplied role order", () => {
  const workspaceBuild = join(root, "packages/core/dist/index.js");
  const before = statSync(workspaceBuild, { throwIfNoEntry: false, bigint: true })?.mtimeNs;
  const scratch = mkdtempSync(join(tmpdir(), "synvista-conversion-"));
  try {
    const output = join(scratch, "run");
    const result = run(output);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(statSync(workspaceBuild, { throwIfNoEntry: false, bigint: true })?.mtimeNs).toBe(before);
    const datasets = JSON.parse(readFileSync(join(output, "datasets.json"), "utf8"));
    expect(datasets["scores-overlap"].referenceFiltered.blocks).toEqual([]);
    expect(datasets).not.toHaveProperty("missing-references");
    const report = JSON.parse(readFileSync(join(output, "diagnostics.json"), "utf8"));
    expect(report["missing-references"].diagnostics).toContainEqual(
      expect.objectContaining({
        code: "unresolved-endpoint",
        severity: "error",
        raw: expect.stringContaining("qMissing"),
      }),
    );
    const inventory = JSON.parse(readFileSync(join(output, "inventory.json"), "utf8"));
    expect(inventory.outputs["datasets.json"]).toMatch(/^[a-f0-9]{64}$/);
    const ledger = JSON.parse(readFileSync(join(output, "correction-ledger.json"), "utf8"));
    expect(ledger.entries["half-open-widths"]).toMatchObject({
      evidenceClass: "executed-reference",
      legacy: { queryWidths: [11, 61], subjectWidths: [31, 121] },
      canonical: { queryWidths: [10, 60], subjectWidths: [30, 120] },
    });
    expect(ledger.entries["block-versus-region"]).toMatchObject({
      evidenceClass: "synthetic",
      legacy: null,
      canonical: { regionalOnly: [["b", "x"]], declaredOnly: [] },
    });
    expect(datasets["different-annotations-self"].unfiltered.comparison).toEqual({
      query: { assemblyId: "fixture-self", annotationSetId: "genes", sequenceIds: ["Chr"] },
      subject: { assemblyId: "fixture-self", annotationSetId: "transcripts", sequenceIds: ["Chr"] },
    });
    const blockOnly = prepareDataset(datasets["block-only"].unfiltered);
    if (!blockOnly.ok) throw new Error(JSON.stringify(blockOnly.diagnostics));
    expect(summarizeDataset(blockOnly.value)).toMatchObject({
      coverageCounts: { complete: 1, partial: 0, unavailable: 1 },
      query: [
        {
          length: null,
          observedExtent: null,
          displayDomain: { start: 5, end: 11 },
          extentBasis: "data-extent",
        },
      ],
    });
    const prepared = prepareDataset(datasets["scores-overlap"].unfiltered);
    if (!prepared.ok) throw new Error(JSON.stringify(prepared.diagnostics));
    const summary = summarizeDataset(prepared.value);
    expect(
      summary.query.map((row) => [row.sequence.sequenceId, row.length, row.displayDomain]),
    ).toEqual([
      ["Q2", null, { start: 100, end: 110 }],
      ["Q1", null, { start: 0, end: 60 }],
    ]);

    const selected = selectBlock(
      prepared.value,
      datasets["scores-overlap"].unfiltered.blocks[0].id,
    );
    if (!selected.ok) throw new Error(JSON.stringify(selected.diagnostics));
    expect(selected.value.block).toMatchObject({
      query: { start: 0, end: 40 },
      subject: { start: 0, end: 80 },
      orientation: "forward",
    });
    expect(
      selected.value.pairs.map((pair) => [pair.query.featureId, pair.subject.featureId]),
    ).toContainEqual(["q3", "s3"]);
    const firstPair = selected.value.pairs.find(
      (pair) => pair.query.featureId === "q1" && pair.subject.featureId === "s1",
    );
    expect(
      selected.value.observations
        .filter((o) => o.pairId === firstPair?.id)
        .map((o) => [o.sourceRecord, o.scores[0]?.raw]),
    ).toEqual([
      ["2", "100"],
      ["2", "99"],
      ["5", "99"],
    ]);
    const tiny = selected.value.pairs.find((pair) => pair.query.featureId === "qTiny");
    expect(selected.value.relations.find((row) => row.pairId === tiny?.id)).toMatchObject({
      query: "outside",
      subject: "outside",
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 25_000);

test.each([false, true])(
  "the command rejects corrupted expected-success evidence (artifact rehashed in manifest: %s)",
  (rehash) => {
    const scratch = mkdtempSync(join(tmpdir(), "synvista-conversion-"));
    try {
      const modified = join(scratch, "compact");
      cpSync(reference, modified, { recursive: true });
      const anchorPath = join(modified, "inputs/seed.anchors");
      const badAnchor = "###\nqMissing\ts1\t100\n";
      writeFileSync(anchorPath, badAnchor);
      if (rehash) {
        const manifestPath = join(modified, "manifest.json");
        const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
        manifest.artifacts.find(({ id }: { id: string }) => id === "input-seed.anchors").sha256 =
          createHash("sha256").update(badAnchor).digest("hex");
        writeFileSync(manifestPath, JSON.stringify(manifest));
      }
      const output = join(scratch, "out");
      const result = run(output, "--reference", modified);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        rehash ? "T03 compact manifest SHA-256 mismatch" : "SHA-256 mismatch: input-seed.anchors",
      );
      expect(existsSync(output)).toBe(false);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
  25_000,
);

test("a rehashed copy cannot publish an altered compact capture as executed reference evidence", () => {
  const scratch = mkdtempSync(join(tmpdir(), "synvista-altered-reference-"));
  try {
    const modified = join(scratch, "compact");
    cpSync(reference, modified, { recursive: true });
    const manifestPath = join(modified, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    const artifact = manifest.artifacts.find(({ id }: { id: string }) => id === "raw-results");
    const path = join(modified, artifact.path);
    const results = JSON.parse(readFileSync(path, "utf8"));
    results.find(
      ({ id }: { id: string }) => id === "scores-overlap",
    ).macro.queryChrInfo.chrLength[0] = 777;
    const bytes = JSON.stringify(results);
    writeFileSync(path, bytes);
    artifact.sha256 = createHash("sha256").update(bytes).digest("hex");
    writeFileSync(manifestPath, JSON.stringify(manifest));

    const output = join(scratch, "out");
    const result = run(output, "--reference", modified);
    expect(result.status, result.stdout + result.stderr).toBe(1);
    expect(result.stderr).toContain("T03 compact manifest SHA-256 mismatch");
    expect(existsSync(output)).toBe(false);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 25_000);

test("compact conversion checks the synthetic input against its reviewed byte hash", () => {
  const path = join(workspace, "fixtures/canonical/synthetic-inputs.json");
  const original = readFileSync(path);
  const scratch = mkdtempSync(join(tmpdir(), "synvista-synthetic-hash-"));
  try {
    writeFileSync(path, Buffer.concat([original, Buffer.from("\n")]));
    const output = join(scratch, "run");
    const result = run(output);
    expect(result.status, result.stdout + result.stderr).toBe(1);
    expect(result.stderr).toContain("SHA-256 mismatch: synthetic-input");
    expect(existsSync(output)).toBe(false);
  } finally {
    writeFileSync(path, original);
    rmSync(scratch, { recursive: true, force: true });
  }
}, 25_000);

test("block-only conversion reports which empty membership account is complete and which evidence is missing", () => {
  const scratch = mkdtempSync(join(tmpdir(), "synvista-block-only-account-"));
  try {
    const output = join(scratch, "run");
    const result = run(output);
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const {
      "block-only": { unfiltered },
    } = JSON.parse(readFileSync(join(output, "datasets.json"), "utf8"));
    const { "block-only": report } = JSON.parse(
      readFileSync(join(output, "diagnostics.json"), "utf8"),
    );
    const account = {
      available: [],
      expectedMissing: [
        { label: "supporting anchor observations", scope: ["explicit-unavailable"] },
      ],
    };
    const blockCoverage = [
      { id: "explicit-unavailable", membershipCoverage: "unavailable" },
      { id: "explicit-complete-empty", membershipCoverage: "complete" },
    ];
    expect(unfiltered.provenance.transformations[0].options).toMatchObject({
      evidenceAccount: account,
      blockCoverage,
    });
    expect(report.options).toMatchObject({ evidenceAccount: account, blockCoverage });
    const prepared = prepareDataset(unfiltered);
    if (!prepared.ok) throw new Error(JSON.stringify(prepared.diagnostics));
    for (const { id, membershipCoverage } of blockCoverage) {
      const selection = selectBlock(prepared.value, id);
      if (!selection.ok) throw new Error(JSON.stringify(selection.diagnostics));
      expect(selection.value).toMatchObject({ membershipCoverage, memberships: [] });
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 25_000);

test("explicit compact conversion agrees byte-for-byte across two outputs and with reviewed committed fixtures", () => {
  const scratch = mkdtempSync(join(tmpdir(), "synvista-repeat-"));
  try {
    const outputs = [join(scratch, "first"), join(scratch, "second")];
    const expected = readFileSync(join(canonical, "expected.json"));
    const committed = join(canonical, "compact");
    const files = ["correction-ledger.json", "datasets.json", "diagnostics.json", "inventory.json"];
    const copy = join(scratch, "recording-copy");
    cpSync(reference, copy, { recursive: true });
    for (const [i, output] of outputs.entries()) {
      const result = run(output, ...(i === 1 ? ["--reference", copy] : []));
      expect(result.status, result.stdout + result.stderr).toBe(0);
      expect(readdirSync(output).sort()).toEqual(files);
    }
    const inventory = JSON.parse(readFileSync(join(outputs[0]!, "inventory.json"), "utf8"));
    for (const name of files) {
      const bytes = readFileSync(join(outputs[0]!, name));
      expect(bytes.equals(readFileSync(join(outputs[1]!, name))), name).toBe(true);
      expect(bytes.equals(readFileSync(join(committed, name))), name).toBe(true);
      if (name !== "inventory.json")
        expect(inventory.outputs[name], name).toBe(
          createHash("sha256").update(bytes).digest("hex"),
        );
    }
    const ledger = JSON.parse(readFileSync(join(outputs[0]!, "correction-ledger.json"), "utf8"));
    const assertions = JSON.parse(expected.toString()).assertions;
    expect(Object.keys(ledger.entries).sort()).toEqual(Object.keys(assertions).sort());
    for (const [id, assertion] of Object.entries(assertions)) {
      expect(ledger.entries[id], id).toMatchObject(assertion as object);
      expect(ledger.entries[id].assertionId).toBe(id);
    }
    const datasets = JSON.parse(readFileSync(join(outputs[0]!, "datasets.json"), "utf8"));
    for (const [id, variants] of Object.entries(datasets))
      for (const [variant, dataset] of Object.entries(variants as Record<string, unknown>))
        expect(validateDataset(dataset).ok, `${id}/${variant}`).toBe(true);
    const reused = run(outputs[0]!);
    expect(reused.status).toBe(1);
    expect(reused.stderr).toContain("EEXIST");
    expect(readFileSync(join(canonical, "expected.json"))).toEqual(expected);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 65_000);

test("full conversion refuses hard-linked artifact aliases, including optional copies", () => {
  const scratch = mkdtempSync(join(tmpdir(), "synvista-aliased-reference-"));
  try {
    const copy = join(scratch, "full");
    cpSync(join(workspace, "fixtures/reference/full"), copy, { recursive: true });
    const manifest = JSON.parse(readFileSync(join(copy, "manifest.json"), "utf8"));
    const artifact = (wanted: string) =>
      join(copy, manifest.artifacts.find(({ id }: { id: string }) => id === wanted).path);
    const raw = artifact("raw-results");
    mkdirSync(dirname(raw), { recursive: true });
    // Only an identity probe: these stand-in bytes must never be read as evidence.
    writeFileSync(raw, "not a T03 capture");
    linkSync(raw, artifact("untapped-results"));

    const output = join(scratch, "run");
    const result = run(output, "--full", "--reference", copy);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      "Hard-linked artifact alias: untapped-results shares a file with raw-results",
    );
    expect(existsSync(output)).toBe(false);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 25_000);

test("full conversion fails when declared external evidence has not been retrieved", () => {
  const scratch = mkdtempSync(join(tmpdir(), "synvista-missing-external-"));
  try {
    const copy = join(workspace, "fixtures/reference/full");
    const output = join(scratch, "run");
    const result = run(output, "--full", "--reference", copy);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("External artifact unavailable: input-");
    expect(result.stderr).toContain("Retrieve explicitly:");
    expect(existsSync(output)).toBe(false);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}, 25_000);
