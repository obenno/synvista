import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";
import {
  decodeUtf8,
  openVerifiedManifest,
  parseUtf8Json,
  readFixtureFile,
  sha256,
} from "../../scripts/fixtures/files.mjs";
import { referenceRecording } from "../../tools/fixtures/recording.mjs";

const cli = fileURLToPath(new URL("../../scripts/fixtures/check.mjs", import.meta.url));
const seed = fileURLToPath(new URL("../../fixtures/synthetic/integrity", import.meta.url));
const temporaryDirectories: string[] = [];

async function fixtureCopy() {
  const directory = await mkdtemp(join(tmpdir(), "synvista-fixtures-"));
  temporaryDirectories.push(directory);
  const root = join(directory, "fixtures");
  await cp(seed, root, { recursive: true });
  return { root, directory };
}

function check(root: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [cli, "--root", root, ...args], {
    encoding: "utf8",
    timeout: 10_000,
  });
  if (result.error) throw result.error;
  return { status: result.status, output: result.stdout + result.stderr };
}

async function editManifest(root: string, edit: (manifest: Record<string, any>) => void) {
  // Deliberately untrusted JSON: negative CLI cases must be able to violate the contract.
  const path = join(root, "manifest.json");
  const manifest = JSON.parse(await readFile(path, "utf8"));
  edit(manifest);
  await writeFile(path, JSON.stringify(manifest));
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

test("fixture CLI rejects a changed input with its path and both hashes", async () => {
  const { root } = await fixtureCopy();
  await writeFile(join(root, "input.txt"), "corrupted input\n");

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("hash-mismatch");
  expect(result.output).toContain("input.txt");
  expect(result.output).toContain(
    "expected edeaaff3f1774ad2888673770c6d64097e391bc362d7d6fb34982ddf0efd18cb",
  );
  expect(result.output).toMatch(/actual [a-f0-9]{64}/);
});

test("compact committed fixtures pass without writing expected outputs", async () => {
  const { root } = await fixtureCopy();
  const before = await readFile(join(root, "expected.json"));

  const result = check(root);

  expect(result.status).toBe(0);
  expect(result.output).toContain("1 manifest(s), 0 error(s)");
  expect(result.output).toContain("Integrity only; not biological validation");
  expect(await readFile(join(root, "expected.json"))).toEqual(before);
});

test("fixture CLI reports a missing committed expected output without refreshing it", async () => {
  const { root } = await fixtureCopy();
  await rm(join(root, "expected.json"));

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("missing-artifact");
  expect(result.output).toContain("expected.json");
  expect(result.output).toContain("Restore");
});

test.each(["reconstructed-reference", "executed-reference", "source-inspection"])(
  "fixture CLI rejects unsupported or unsupported-by-provenance evidence class %s",
  async (evidenceClass) => {
    const { root } = await fixtureCopy();
    await editManifest(root, (manifest) => {
      manifest.evidenceClass = evidenceClass;
    });

    const result = check(root);

    expect(result.status).toBe(1);
    expect(result.output).toContain("invalid-manifest");
    expect(result.output).toMatch(/evidenceClass|provenance/);
  },
);

test.each([
  "no-expectations",
  "input-as-expected",
  "unreviewed-output",
  "same-path",
  "duplicate-id",
])(
  "fixture CLI rejects a self-validating or incomplete expectation account: %s",
  async (scenario) => {
    const { root } = await fixtureCopy();
    await editManifest(root, (manifest) => {
      if (scenario === "no-expectations") manifest.expectations = [];
      if (scenario === "input-as-expected") manifest.expectations[0].artifactId = "input";
      if (scenario === "unreviewed-output") manifest.artifacts[1].id = "other-expected";
      if (scenario === "same-path") {
        manifest.artifacts[1].path = "input.txt";
        manifest.artifacts[1].sha256 = manifest.artifacts[0].sha256;
      }
      if (scenario === "duplicate-id") manifest.artifacts[1].id = "input";
    });

    const result = check(root);

    expect(result.status).toBe(1);
    expect(result.output).toContain("invalid-manifest");
    expect(result.output).toMatch(/expectations|artifacts/);
  },
);

test.each([
  "../outside.txt",
  "/etc/passwd",
  "nested/../../outside.txt",
  "C:\\outside.txt",
  "nested\\input.txt",
  "./input.txt",
])("fixture CLI rejects non-contained or non-portable artifact path %s", async (path) => {
  const { root } = await fixtureCopy();
  await editManifest(root, (manifest) => {
    manifest.artifacts[0].path = path;
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("invalid-manifest");
  expect(result.output).toContain("artifacts.0.path");
});

test.each(["artifact", "ancestor", "manifest"])(
  "fixture CLI rejects %s symlinks, including directory escapes",
  async (target) => {
    const { root, directory } = await fixtureCopy();
    const outside = join(directory, "outside");
    await mkdir(outside);
    await writeFile(join(outside, "input.txt"), "abc\n");
    if (target === "artifact") {
      await rm(join(root, "input.txt"));
      await symlink(join(outside, "input.txt"), join(root, "input.txt"));
    } else if (target === "ancestor") {
      await symlink(outside, join(root, "linked"), "dir");
      await editManifest(root, (manifest) => {
        manifest.artifacts[0].path = "linked/input.txt";
      });
    } else {
      await cp(join(root, "manifest.json"), join(outside, "manifest.json"));
      await rm(join(root, "manifest.json"));
      await symlink(join(outside, "manifest.json"), join(root, "manifest.json"));
    }

    const result = check(root);

    expect(result.status).toBe(1);
    expect(result.output).toContain("unsafe-path");
    expect(result.output).toContain("symlink");
  },
);

test("fixture CLI rejects expected output hard-linked to an input", async () => {
  const { root } = await fixtureCopy();
  await rm(join(root, "expected.json"));
  await link(join(root, "input.txt"), join(root, "expected.json"));
  await editManifest(root, (manifest) => {
    manifest.artifacts[1].format = "text";
    manifest.artifacts[1].sha256 = manifest.artifacts[0].sha256;
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("aliased-artifact");
});

test.each([
  "malformed-manifest",
  "malformed-expected",
  "directory-artifact",
  "empty-tree",
  "missing-root",
])(
  "fixture CLI reports an actionable failure for %s instead of passing or crashing",
  async (scenario) => {
    const { root } = await fixtureCopy();
    let checkedRoot = root;
    let diagnostic = "";
    if (scenario === "malformed-manifest") {
      await writeFile(join(root, "manifest.json"), "{ not JSON");
      diagnostic = "invalid-json";
    }
    if (scenario === "malformed-expected") {
      const malformed = "{ not JSON\n";
      await writeFile(join(root, "expected.json"), malformed);
      await editManifest(root, (manifest) => {
        manifest.artifacts[1].sha256 = createHash("sha256").update(malformed).digest("hex");
      });
      diagnostic = "invalid-json";
    }
    if (scenario === "directory-artifact") {
      await rm(join(root, "expected.json"));
      await mkdir(join(root, "expected.json"));
      diagnostic = "unreadable-artifact";
    }
    if (scenario === "empty-tree") {
      await rm(join(root, "manifest.json"));
      diagnostic = "no-manifests";
    }
    if (scenario === "missing-root") {
      checkedRoot = join(root, "missing");
      diagnostic = "invalid-root";
    }

    const result = check(checkedRoot);

    expect(result.status).toBe(1);
    expect(result.output).toContain(`[${diagnostic}]`);
    expect(result.output).not.toContain("at async");
  },
);

test("fixture check rejects update flags and leaves the expected bytes untouched", async () => {
  const { root } = await fixtureCopy();
  const before = await readFile(join(root, "expected.json"));

  const result = check(root, "--update");

  expect(result.status).toBe(1);
  expect(result.output).toContain("usage");
  expect(result.output).toContain("read-only");
  expect(await readFile(join(root, "expected.json"))).toEqual(before);
});

test.each([
  { mode: "routine", args: [], status: 0 },
  { mode: "strict", args: ["--require-external"], status: 1 },
])(
  "optional external inputs report unavailability and retrieval in $mode mode",
  async ({ args, status }) => {
    const { root } = await fixtureCopy();
    await editManifest(root, (manifest) => {
      manifest.artifacts[0].path = `.external/${manifest.artifacts[0].sha256}/input.txt`;
      manifest.artifacts[0].retrieval = {
        required: false,
        command: "copy the pinned input from approved storage",
        uri: null,
      };
    });

    const result = check(root, ...args);

    expect(result.status).toBe(status);
    expect(result.output).toContain("external-unavailable");
    expect(result.output).toContain("copy the pinned input from approved storage");
    expect(result.output).toContain("1 unavailable external");
  },
);

test("source-inspection provenance is usable without claiming an executed capture", async () => {
  const { root } = await fixtureCopy();
  const source = "// Fabricated source for manifest mechanics, not legacy behavior.\n";
  await writeFile(join(root, "source.js"), source);
  await editManifest(root, (manifest) => {
    manifest.evidenceClass = "source-inspection";
    manifest.provenance.source = {
      repository: "test-only-repository",
      revision: "a".repeat(40),
      files: [{ path: "source.js", artifactId: "source" }],
    };
    manifest.artifacts.push({
      ...manifest.artifacts[0],
      id: "source",
      kind: "source",
      path: "source.js",
      sha256: createHash("sha256").update(source).digest("hex"),
    });
    manifest.expectations[0].basis = "source-inspection";
    manifest.expectations[0].evidenceArtifactIds = ["source"];
  });

  const result = check(root);

  expect(result.status).toBe(0);
  expect(result.output).toContain("not biological validation");
});

test("executed-reference manifests can account for locked capture artifacts without certifying biological truth", async () => {
  const { root } = await fixtureCopy();
  await addCapture(root);

  const result = check(root);

  expect(result.status).toBe(0);
  expect(result.output).toContain("not biological validation");
});

test("one pinned source path cannot claim conflicting source artifact hashes", async () => {
  const { root } = await fixtureCopy();
  await addCapture(root);
  const otherSource = "// A different source revision, not the pinned source bytes.\n";
  await writeFile(join(root, "other-source.js"), otherSource);
  await editManifest(root, (manifest) => {
    manifest.artifacts.push({
      ...manifest.artifacts.find((artifact: { id: string }) => artifact.id === "source"),
      id: "other-source",
      path: "other-source.js",
      sha256: createHash("sha256").update(otherSource).digest("hex"),
    });
    manifest.provenance.source.files.push({ path: "source.js", artifactId: "other-source" });
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("invalid-manifest");
  expect(result.output).toContain("provenance.source.files.1.path");
  expect(result.output).toContain("unique");
});

async function addCapture(root: string) {
  const source = "// Test-only capture metadata example. No actual R execution.\n";
  const records = [
    { id: "source", kind: "source", path: "source.js", bytes: source, format: "text" },
    {
      id: "instrumentation",
      kind: "instrumentation",
      path: "instrumentation.patch",
      bytes: "test-only patch\n",
      format: "text",
    },
    {
      id: "lock",
      kind: "environment-lock",
      path: "capture.lock",
      bytes: "test-only lock\n",
      format: "text",
    },
    {
      id: "session",
      kind: "session-info",
      path: "session.txt",
      bytes: "test-only session info\n",
      format: "text",
    },
    { id: "messages", kind: "raw-messages", path: "messages.json", bytes: "[]\n", format: "json" },
    { id: "results", kind: "raw-results", path: "results.json", bytes: "[]\n", format: "json" },
    { id: "actions", kind: "action-log", path: "actions.json", bytes: "[]\n", format: "json" },
  ];
  await Promise.all(records.map((record) => writeFile(join(root, record.path), record.bytes)));
  await editManifest(root, (manifest) => {
    manifest.evidenceClass = "executed-reference";
    manifest.provenance.source = {
      repository: "test-only-repository",
      revision: "a".repeat(40),
      files: [{ path: "source.js", artifactId: "source" }],
    };
    manifest.provenance.capture = {
      capturedAt: "2026-11-10T00:00:00Z",
      mode: "controlled-harness",
      commands: ["pixi run --locked capture-reference"],
      instrumentation: {
        artifactId: "instrumentation",
        description: "Test-only record; no execution/parity claim.",
      },
      environment: {
        platform: "test-only-platform",
        pixiVersion: "test-only-version",
        pixiLockArtifactId: "lock",
        rVersion: "test-only-version",
        rPackages: [{ name: "test-only-package", version: "test-only-version" }],
        sessionInfoArtifactId: "session",
        browser: { name: "test-only-browser", version: "test-only-version" },
        assets: [
          { role: "served", artifactId: "source", version: null },
          { role: "readable", artifactId: "source", version: null },
        ],
      },
      rawMessagesArtifactId: "messages",
      rawResultsArtifactId: "results",
      actionLogArtifactId: "actions",
      serialization:
        "Test-only JSON arrays; actual captures must describe columnar/null/number serialization.",
      transportNormalization: { description: "None", removedFields: [] },
    };
    manifest.context = {
      query: {
        assemblyId: "test-query",
        assemblyAccession: null,
        annotationSetId: "test-query-annotations",
        sequenceIds: ["chr1"],
      },
      subject: {
        assemblyId: "test-subject",
        assemblyAccession: null,
        annotationSetId: "test-subject-annotations",
        sequenceIds: ["chr1"],
      },
      inputScope: "full",
      options: {},
      witnesses: [],
    };
    for (const { bytes, ...record } of records)
      manifest.artifacts.push({
        ...manifest.artifacts[0],
        ...record,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
    manifest.expectations[0].basis = "executed-reference";
    manifest.expectations[0].evidenceArtifactIds = ["messages", "results"];
  });
}

test.each([
  "missing-lock",
  "wrong-kind",
  "no-readable-asset",
  "no-context",
  "no-raw-citation",
  "self-citation",
  "synthetic-capture",
  "unlocked-command",
])("capture provenance rejects inconsistent evidence: %s", async (scenario) => {
  const { root } = await fixtureCopy();
  await addCapture(root);
  await editManifest(root, (manifest) => {
    const capture = manifest.provenance.capture;
    if (scenario === "missing-lock") capture.environment.pixiLockArtifactId = "missing";
    if (scenario === "wrong-kind") capture.rawMessagesArtifactId = "input";
    if (scenario === "no-readable-asset") capture.environment.assets[1].role = "served";
    if (scenario === "no-context") manifest.context = null;
    if (scenario === "no-raw-citation") manifest.expectations[0].evidenceArtifactIds = [];
    if (scenario === "self-citation") manifest.expectations[0].evidenceArtifactIds = ["expected"];
    if (scenario === "synthetic-capture") manifest.evidenceClass = "synthetic";
    if (scenario === "unlocked-command") capture.commands = ["Rscript capture.R"];
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("invalid-manifest");
});

test.each(["expected-external", "not-content-addressed", "missing-command"])(
  "external artifact declarations cannot bypass compact expectations: %s",
  async (scenario) => {
    const { root } = await fixtureCopy();
    await editManifest(root, (manifest) => {
      const artifact = manifest.artifacts[scenario === "expected-external" ? 1 : 0];
      artifact.path =
        scenario === "not-content-addressed"
          ? ".external/unpinned/input.txt"
          : `.external/${artifact.sha256}/input.txt`;
      artifact.retrieval = {
        required: false,
        command: scenario === "missing-command" ? "" : "retrieve pinned input",
        uri: null,
      };
    });

    const result = check(root);

    expect(result.status).toBe(1);
    expect(result.output).toContain("invalid-manifest");
  },
);

test("reviewed expected outputs cannot hide in a nested ignored external directory", async () => {
  const { root } = await fixtureCopy();
  const hidden = join("nested", ".external", "expected.json");
  await mkdir(join(root, "nested", ".external"), { recursive: true });
  await cp(join(root, "expected.json"), join(root, hidden));
  await editManifest(root, (manifest) => {
    manifest.artifacts[1].path = "nested/.external/expected.json";
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("invalid-manifest");
  expect(result.output).toContain("artifacts.1.path");
  expect(result.output).toContain(".external");
});

test("required external artifacts fail when unavailable", async () => {
  const { root } = await fixtureCopy();
  let externalPath = "";
  await editManifest(root, (manifest) => {
    externalPath = `.external/${manifest.artifacts[0].sha256}/input.txt`;
    manifest.artifacts[0].path = externalPath;
    manifest.artifacts[0].retrieval = {
      required: true,
      command: "retrieve pinned input",
      uri: null,
    };
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("external-unavailable");
});

test("optional present external artifacts fail on corruption", async () => {
  const { root } = await fixtureCopy();
  const externalPath =
    ".external/edeaaff3f1774ad2888673770c6d64097e391bc362d7d6fb34982ddf0efd18cb/input.txt";

  await mkdir(join(root, externalPath, ".."), { recursive: true });
  await writeFile(join(root, externalPath), "corrupted input\n");
  await editManifest(root, (manifest) => {
    manifest.artifacts[0].path = externalPath;
    manifest.artifacts[0].retrieval = {
      required: false,
      command: "retrieve pinned input",
      uri: null,
    };
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("hash-mismatch");
});

test("retrieved external inputs are explicitly reported as verified without running retrieval", async () => {
  const { root } = await fixtureCopy();
  const path =
    ".external/edeaaff3f1774ad2888673770c6d64097e391bc362d7d6fb34982ddf0efd18cb/input.txt";
  await mkdir(join(root, path, ".."), { recursive: true });
  await writeFile(join(root, path), "abc\n");
  await editManifest(root, (manifest) => {
    manifest.artifacts[0].path = path;
    manifest.artifacts[0].retrieval = {
      required: false,
      command: "must never be executed by the checker",
      uri: null,
    };
  });

  const result = check(root, "--require-external");

  expect(result.status).toBe(0);
  expect(result.output).toContain("external-verified");
  expect(result.output).toContain(path);
});

test("conversion provenance can retain canonical output, diagnostics and correction ledger for T05", async () => {
  const { root } = await fixtureCopy();
  await addCapture(root);
  await addConversion(root);

  const result = check(root);

  expect(result.status).toBe(0);
});

async function addConversion(root: string) {
  const records = [
    { id: "canonical", kind: "canonical", path: "canonical.json", bytes: "{}\n" },
    { id: "diagnostics", kind: "diagnostics", path: "diagnostics.json", bytes: "[]\n" },
    { id: "corrections", kind: "correction-ledger", path: "corrections.json", bytes: "[]\n" },
  ];
  await Promise.all(records.map((record) => writeFile(join(root, record.path), record.bytes)));
  await editManifest(root, (manifest) => {
    manifest.conversion = {
      name: "test-only-converter",
      version: "test-only-version",
      commands: ["test-only-explicit-command"],
      options: { minimumContainedFeaturesPerSide: 0 },
      canonicalArtifactId: "canonical",
      diagnosticsArtifactId: "diagnostics",
      correctionLedgerArtifactId: "corrections",
    };
    for (const { bytes, ...record } of records)
      manifest.artifacts.push({
        ...manifest.artifacts[0],
        ...record,
        format: "json",
        sha256: createHash("sha256").update(bytes).digest("hex"),
      });
  });
}

test.each([
  "missing-output",
  "wrong-kind",
  "unreviewed-canonical",
  "bad-witness",
  "duplicate-order",
])("manifest rejects inconsistent conversion or contextual provenance: %s", async (scenario) => {
  const { root } = await fixtureCopy();
  await addCapture(root);
  await addConversion(root);
  await editManifest(root, (manifest) => {
    if (scenario === "missing-output") manifest.conversion.canonicalArtifactId = "missing";
    if (scenario === "wrong-kind") manifest.conversion.diagnosticsArtifactId = "input";
    if (scenario === "unreviewed-canonical") manifest.artifacts[1].kind = "canonical";
    if (scenario === "bad-witness")
      manifest.context.witnesses = [
        { artifactId: "missing", rows: [1], groups: [], description: "Nonexistent witness" },
      ];
    if (scenario === "duplicate-order") manifest.context.query.sequenceIds = ["chr1", "chr1"];
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("invalid-manifest");
});

test("duplicate fixture identities fail with both manifest paths", async () => {
  const { root } = await fixtureCopy();
  await cp(seed, join(root, "duplicate"), { recursive: true });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("duplicate-fixture");
  expect(result.output).toContain("integrity-sentinel");
  expect(result.output).toContain(join("duplicate", "manifest.json"));
});

test("external payload directories are not recursively interpreted as fixture manifests", async () => {
  const { root } = await fixtureCopy();
  const external = join(root, ".external", "a".repeat(64));
  await mkdir(external, { recursive: true });
  await writeFile(
    join(external, "manifest.json"),
    "An arbitrary external data file, not a SynVista fixture.",
  );

  const result = check(root);

  expect(result.status).toBe(0);
  expect(result.output).toContain("1 manifest(s)");
});

test("declared JSON rejects invalid UTF-8 bytes even when the digest matches", async () => {
  const { root } = await fixtureCopy();
  const malformed = Buffer.from([0x22, 0xc0, 0x22]);
  await writeFile(join(root, "expected.json"), malformed);
  await editManifest(root, (manifest) => {
    manifest.artifacts[1].sha256 = createHash("sha256").update(malformed).digest("hex");
  });

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("invalid-json");
});

test("checks preserve expected bytes even when an input hash fails", async () => {
  const { root } = await fixtureCopy();
  const expectedBefore = await readFile(join(root, "expected.json"));
  const manifestBefore = await readFile(join(root, "manifest.json"));
  await writeFile(join(root, "input.txt"), "deliberately corrupted\n");

  const result = check(root);

  expect(result.status).toBe(1);
  expect(result.output).toContain("hash-mismatch");
  expect(await readFile(join(root, "expected.json"))).toEqual(expectedBefore);
  expect(await readFile(join(root, "manifest.json"))).toEqual(manifestBefore);
});

test("verified fixture store enforces containment, aliases, digests, and fatal UTF-8", async () => {
  const { root } = await fixtureCopy();
  const aliases = new Map<string, string>();
  const inputPath = join(root, "input.txt");
  const expectedDigest = sha256(await readFile(inputPath));

  const read = await readFixtureFile(root, inputPath, {
    aliases,
    aliasLabel: "input.txt",
    expectedSha256: expectedDigest,
  });
  expect(decodeUtf8(read.bytes)).toBe("abc\n");
  expect(read.sha256).toBe(expectedDigest);

  await expect(
    readFixtureFile(root, inputPath, { aliases, aliasLabel: "alias.txt" }),
  ).rejects.toThrow(/Hard-linked artifact alias: alias\.txt shares a file with input\.txt/);

  await expect(
    readFixtureFile(root, inputPath, { expectedSha256: "0".repeat(64), label: "input" }),
  ).rejects.toThrow("SHA-256 mismatch: input");

  expect(() => parseUtf8Json(Buffer.from([0x22, 0xc0, 0x22]))).toThrow(TypeError);
});

test("openVerifiedManifest verifies remaining files without polluting consumedArtifacts and supports targeted reads", async () => {
  const { root } = await fixtureCopy();
  const store = await openVerifiedManifest(root, root);
  expect(await store.text("input")).toBe("abc\n");
  expect(store.consumedArtifacts().map((entry: { id: string }) => entry.id)).toEqual(["input"]);
  await store.verifyRemaining();
  expect(store.consumedArtifacts().map((entry: { id: string }) => entry.id)).toEqual(["input"]);

  // Targeted mode (inspectAllArtifacts: false) reads a single artifact even when siblings are absent,
  // rejects verifyRemaining(), maps missing externals to external-unavailable, and rejects invalid UTF-8
  // and hard-link aliases with manifest.json without polluting consumedArtifacts().
  await rm(join(root, "input.txt"));
  const targeted = await openVerifiedManifest(root, root, { inspectAllArtifacts: false });
  await expect(targeted.verifyRemaining()).rejects.toThrow(/inspectAllArtifacts: true/);
  expect(await targeted.json("expected")).toMatchObject({
    description: expect.any(String),
  });

  // Corrupted artifact rejection must not pollute consumedArtifacts().
  await writeFile(join(root, "input.txt"), "corrupted\n");
  const badStore = await openVerifiedManifest(root, root);
  await expect(badStore.text("input")).rejects.toThrow("SHA-256 mismatch: input");
  expect(badStore.consumedArtifacts()).toEqual([]);

  // Invalid UTF-8 rejected through openVerifiedManifest.json().
  const malformed = Buffer.from([0x22, 0xc0, 0x22]);
  await writeFile(join(root, "expected.json"), malformed);
  await editManifest(root, (manifest) => {
    manifest.artifacts[1].sha256 = sha256(malformed);
  });
  const utf8Store = await openVerifiedManifest(root, root, { inspectAllArtifacts: false });
  await expect(utf8Store.json("expected")).rejects.toThrow(TypeError);

  // Missing external in targeted mode maps to external-unavailable.
  await rm(join(root, "input.txt"));
  await editManifest(root, (manifest) => {
    manifest.artifacts[0].path = `.external/${manifest.artifacts[0].sha256}/input.txt`;
    manifest.artifacts[0].retrieval = {
      required: false,
      uri: "local://external/input.txt",
      command: "echo retrieve",
    };
  });
  const extStore = await openVerifiedManifest(root, root, { inspectAllArtifacts: false });
  await expect(extStore.text("input")).rejects.toMatchObject({ code: "external-unavailable" });

  await rm(join(root, "expected.json"));
  await link(join(root, "manifest.json"), join(root, "expected.json"));
  const aliased = await openVerifiedManifest(root, root, { inspectAllArtifacts: false });
  await expect(aliased.json("expected")).rejects.toThrow(
    /Hard-linked artifact alias: expected shares a file with manifest\.json/,
  );
  expect(aliased.consumedArtifacts()).toEqual([]);

  // Unknown recording mode must never bypass the T03 manifest SHA-256 pin.
  await expect(referenceRecording(root, "unknown")).rejects.toThrow(
    "Unsupported T03 recording mode",
  );
});
