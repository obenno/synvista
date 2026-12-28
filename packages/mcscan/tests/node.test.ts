import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import {
  prepareDataset,
  summarizeDataset,
  validateDataset,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  loadAnchorsFile,
  loadBedFile,
  loadChromSizesFile,
  loadMcscanFiles,
  readUtf8File,
} from "../src/node.js";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const COMPACT_INPUTS = join(REPO_ROOT, "fixtures/reference/compact/inputs");
const COMPACT_CANONICAL = join(REPO_ROOT, "fixtures/canonical/compact/datasets.json");

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe("@axonflux/synvista-mcscan/node — readUtf8File", () => {
  test("reads UTF-8 file with exact sha256 and metadata", async () => {
    const dir = await makeTempDir("synvista-mcscan-");
    const file = join(dir, "sample.bed");
    const content = "chr1\t0\t100\tgene1\t0\t+\n";
    await writeFile(file, content, "utf8");

    const res = await readUtf8File(file, { allowRoots: [dir] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.source.kind).toBe("file");
    expect(res.source.text).toBe(content);
    expect(res.source.label).toBe("sample.bed");
    expect(res.source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(res.bytes).toBe(Buffer.byteLength(content, "utf8"));
  });

  test("rejects invalid UTF-8 bytes with structured io-error diagnostic", async () => {
    const dir = await makeTempDir("synvista-mcscan-utf8-");
    const badFile = join(dir, "invalid.bed");
    await writeFile(badFile, Buffer.from([0x63, 0x68, 0x72, 0xff, 0xfe, 0x0a]));

    const res = await readUtf8File(badFile, { allowRoots: [dir] });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.diagnostics[0]?.code).toBe("io-error");
    expect(res.diagnostics[0]?.message).toMatch(/UTF-8/i);
  });

  test("returns structured io-error for missing files, directories, and maxBytes overflow", async () => {
    const dir = await makeTempDir("synvista-mcscan-io-");
    const missing = await readUtf8File(join(dir, "nope.bed"));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.diagnostics[0]?.code).toBe("io-error");

    const isDir = await readUtf8File(dir);
    expect(isDir.ok).toBe(false);
    if (!isDir.ok) expect(isDir.diagnostics[0]?.code).toBe("io-error");

    const bigFile = join(dir, "big.bed");
    await writeFile(bigFile, "0123456789", "utf8");
    const exactOk = await readUtf8File(bigFile, { maxBytes: 10 });
    expect(exactOk.ok).toBe(true);
    if (exactOk.ok) {
      expect(exactOk.bytes).toBe(10);
      expect(exactOk.source.text).toBe("0123456789");
    }
    const overByOne = await readUtf8File(bigFile, { maxBytes: 9 });
    expect(overByOne.ok).toBe(false);
    if (!overByOne.ok) expect(overByOne.diagnostics[0]?.code).toBe("io-error");

    const emptyFile = join(dir, "empty.bed");
    await writeFile(emptyFile, "", "utf8");
    const zeroOk = await readUtf8File(emptyFile, { maxBytes: 0 });
    expect(zeroOk.ok).toBe(true);
    const oneOverZero = await readUtf8File(bigFile, { maxBytes: 0 });
    expect(oneOverZero.ok).toBe(false);
    if (!oneOverZero.ok) expect(oneOverZero.diagnostics[0]?.code).toBe("io-error");
  });

  test("enforces allowRoots containment against path traversal, sibling prefix collisions, and escaping symlinks", async () => {
    const base = await makeTempDir("synvista-mcscan-root-");
    const allowed = join(base, "allowed");
    const sibling = join(base, "allowed-sibling");
    await mkdir(allowed);
    await mkdir(sibling);

    const outsideFile = join(sibling, "secret.bed");
    await writeFile(outsideFile, "chr1\t0\t10\tg1\n", "utf8");
    const escapeLink = join(allowed, "escape.bed");
    await symlink(outsideFile, escapeLink);

    const insideFile = join(allowed, "ok.bed");
    await writeFile(insideFile, "chr1\t0\t10\tg1\n", "utf8");
    const insideLink = join(allowed, "local-link.bed");
    await symlink(insideFile, insideLink);

    // Traversal outside root
    const trav = await readUtf8File(join(allowed, "../allowed-sibling/secret.bed"), {
      allowRoots: [allowed],
    });
    expect(trav.ok).toBe(false);

    // Sibling prefix collision (/allowed-sibling vs /allowed)
    const sib = await readUtf8File(outsideFile, { allowRoots: [allowed] });
    expect(sib.ok).toBe(false);

    // Symlink escaping outside allowRoots
    const esc = await readUtf8File(escapeLink, { allowRoots: [allowed] });
    expect(esc.ok).toBe(false);

    // Symlink staying inside allowRoots allowed by default, rejected when rejectSymlinks: true
    const inOk = await readUtf8File(insideLink, { allowRoots: [allowed] });
    expect(inOk.ok).toBe(true);
    const inBlocked = await readUtf8File(insideLink, {
      allowRoots: [allowed],
      rejectSymlinks: true,
    });
    expect(inBlocked.ok).toBe(false);
  });

  test("prevents outside-root existence/type/symlink/permission oracles and validates allowRoots before touching target paths", async () => {
    const base = await makeTempDir("synvista-mcscan-oracle-");
    const allowed = join(base, "allowed");
    const outside = join(base, "outside");
    await mkdir(allowed);
    await mkdir(outside);

    const outsideExisting = join(outside, "existing.bed");
    await writeFile(outsideExisting, "chr1\t0\t10\tg1\n", "utf8");
    const outsideMissing = join(outside, "does-not-exist.bed");
    const outsideEnotdir = join(outsideExisting, "child.bed");

    // Symlink loop outside allowRoots (ELOOP)
    const loopA = join(outside, "loop-a");
    const loopB = join(outside, "loop-b");
    await symlink(loopB, loopA);
    await symlink(loopA, loopB);

    // Symlink inside allowed pointing to outside regular file probed with child suffix (ENOTDIR)
    const symToOutsideFile = join(allowed, "sym-to-outside-file");
    await symlink(outsideExisting, symToOutsideFile);

    // Dangling symlink inside allowed pointing outside (ENOENT)
    const danglingToOutside = join(allowed, "dangling-outside.bed");
    await symlink(outsideMissing, danglingToOutside);

    // 1. Empty allowRoots: [] must return the empty-allowRoots error even on a nonexistent path
    const emptyRoots = await readUtf8File(outsideMissing, { allowRoots: [] });
    expect(emptyRoots.ok).toBe(false);
    if (!emptyRoots.ok) {
      expect(emptyRoots.diagnostics[0]?.code).toBe("io-error");
      expect(emptyRoots.diagnostics[0]?.message).toBe("allowRoots cannot be empty when specified.");
      expect(emptyRoots.diagnostics[0]?.message).not.toMatch(/ENOENT/i);
    }

    // 2. All-nonexistent allowRoots returns uniform escape diagnostic without touching target
    const missingRoots = await readUtf8File(outsideMissing, {
      allowRoots: [join(base, "nonexistent-root")],
    });
    expect(missingRoots.ok).toBe(false);
    if (!missingRoots.ok) {
      expect(missingRoots.diagnostics[0]?.code).toBe("io-error");
      expect(missingRoots.diagnostics[0]?.message).toBe(
        `Path "${outsideMissing}" escapes all permitted root directories.`,
      );
    }

    // 3. All outside probes return the exact same uniform escape diagnostic with zero OS errno leak
    const probes = [
      outsideExisting,
      outsideMissing,
      outsideEnotdir,
      loopA,
      join(loopA, "child.bed"),
      join(symToOutsideFile, "child.bed"),
      danglingToOutside,
    ];

    let lockedDir: string | undefined;
    if (
      process.platform !== "win32" &&
      typeof process.getuid === "function" &&
      process.getuid() !== 0
    ) {
      lockedDir = join(outside, "locked");
      await mkdir(lockedDir);
      await chmod(lockedDir, 0o000);
      probes.push(join(lockedDir, "secret.bed"));
    }

    try {
      for (const probe of probes) {
        const res = await readUtf8File(probe, { allowRoots: [allowed] });
        expect(res.ok, `expected rejection for ${probe}`).toBe(false);
        if (!res.ok) {
          expect(res.diagnostics[0]?.code).toBe("io-error");
          expect(res.diagnostics[0]?.message).toBe(
            `Path "${probe}" escapes all permitted root directories.`,
          );
          expect(res.diagnostics[0]?.message).not.toMatch(/ENOENT|ENOTDIR|ELOOP|EACCES/i);
        }
      }
    } finally {
      if (lockedDir !== undefined) {
        await chmod(lockedDir, 0o700).catch(() => {});
      }
    }

    // 4. Nonexistent path strictly inside an allowed root still reports "Cannot access file"
    const missingInside = join(allowed, "missing-inside.bed");
    const insideRes = await readUtf8File(missingInside, { allowRoots: [allowed] });
    expect(insideRes.ok).toBe(false);
    if (!insideRes.ok) {
      expect(insideRes.diagnostics[0]?.code).toBe("io-error");
      expect(insideRes.diagnostics[0]?.message).toMatch(/^Cannot access file /);
    }
  });

  test("rejects FIFOs immediately with O_NONBLOCK without hanging", async () => {
    if (process.platform === "win32") return;

    const dir = await makeTempDir("synvista-mcscan-fifo-");
    const fifoPath = join(dir, "input.fifo");
    const mk = spawnSync("mkfifo", [fifoPath], { stdio: "ignore" });
    if (mk.error || mk.status !== 0) return;

    const directRes = await readUtf8File(fifoPath, { allowRoots: [dir] });
    expect(directRes.ok).toBe(false);
    if (!directRes.ok) {
      expect(directRes.diagnostics[0]?.code).toBe("io-error");
      expect(directRes.diagnostics[0]?.message).toMatch(/not a regular file/i);
    }

    const qBed = join(dir, "q.bed");
    const sBed = join(dir, "s.bed");
    await writeFile(qBed, "chr1\t0\t10\tq1\n", "utf8");
    await writeFile(sBed, "chr1\t0\t10\ts1\n", "utf8");
    const loadRes = await loadMcscanFiles({
      datasetId: "fifo-test",
      query: { bedPath: qBed, assemblyId: "Q" },
      subject: { bedPath: sBed, assemblyId: "S" },
      seedPath: fifoPath,
      allowRoots: [dir],
    });
    expect(loadRes.ok).toBe(false);
    if (!loadRes.ok) {
      expect(loadRes.diagnostics[0]?.code).toBe("io-error");
      expect(loadRes.diagnostics[0]?.message).toMatch(/not a regular file/i);
    }
  });
});

describe("@axonflux/synvista-mcscan/node — convenience parsers & loadMcscanFiles", () => {
  test("matches committed T03/T05 compact canonical datasets across unfiltered and referenceFiltered modes", async () => {
    const casesRaw = JSON.parse(
      await readFile(join(COMPACT_INPUTS, "cases.json"), "utf8"),
    ) as Array<{
      id: string;
      query: string;
      subject: string;
      seed: string;
      lifted: string;
      queryOrder: string[];
      subjectOrder: string[];
    }>;
    const canonicalByCase = JSON.parse(await readFile(COMPACT_CANONICAL, "utf8")) as Record<
      string,
      { unfiltered: SyntenyDataset; referenceFiltered: SyntenyDataset }
    >;

    const parityCaseIds = [
      "scores-overlap",
      "eligible-reverse-unequal",
      "eligible-zero-covariance",
      "numeric-ties",
      "self-comparison",
    ] as const;

    const projectBlockSignature = (ds: SyntenyDataset) => {
      const pairById = new Map(ds.anchorPairs.map((p) => [p.id, p]));
      return ds.blocks.map((b) => {
        const memberPairs = ds.memberships
          .filter((m) => m.blockId === b.id)
          .map((m) => {
            const p = pairById.get(m.pairId);
            return p ? `${p.query.featureId}->${p.subject.featureId}` : m.pairId;
          })
          .sort();
        return {
          query: b.query,
          subject: b.subject,
          orientation: b.orientation,
          membershipCoverage: b.membershipCoverage,
          memberPairs,
        };
      });
    };

    for (const caseId of parityCaseIds) {
      const spec = casesRaw.find((c) => c.id === caseId);
      expect(spec, `missing case spec ${caseId}`).toBeDefined();
      const expectedBundle = canonicalByCase[caseId];
      expect(expectedBundle, `missing canonical dataset ${caseId}`).toBeDefined();

      const variants: Array<{
        name: "unfiltered" | "referenceFiltered";
        minimumContainedFeaturesPerSide: number;
      }> = [
        { name: "unfiltered", minimumContainedFeaturesPerSide: 0 },
        { name: "referenceFiltered", minimumContainedFeaturesPerSide: 30 },
      ];

      for (const variant of variants) {
        const expected = expectedBundle![variant.name];
        const res = await loadMcscanFiles({
          datasetId: expected.datasetId,
          query: {
            bedPath: join(COMPACT_INPUTS, spec!.query),
            assemblyId: expected.comparison.query.assemblyId,
            annotationSetId: expected.comparison.query.annotationSetId,
            sequenceOrder: spec!.queryOrder,
          },
          subject: {
            bedPath: join(COMPACT_INPUTS, spec!.subject),
            assemblyId: expected.comparison.subject.assemblyId,
            annotationSetId: expected.comparison.subject.annotationSetId,
            sequenceOrder: spec!.subjectOrder,
          },
          seedPath: join(COMPACT_INPUTS, spec!.seed),
          liftedPaths: [join(COMPACT_INPUTS, spec!.lifted)],
          minimumContainedFeaturesPerSide: variant.minimumContainedFeaturesPerSide,
          allowRoots: [COMPACT_INPUTS],
        });

        expect(res.ok, `${caseId} (${variant.name}) failed`).toBe(true);
        if (!res.ok) continue;
        expect(validateDataset(res.dataset).ok).toBe(true);
        const prepared = prepareDataset(res.dataset);
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) continue;

        const actualSummary = summarizeDataset(prepared.value);
        expect(actualSummary.counts.features).toBe(expected.features.length);
        expect(actualSummary.counts.pairs).toBe(expected.anchorPairs.length);
        expect(actualSummary.counts.observations).toBe(expected.observations.length);
        expect(actualSummary.counts.blocks).toBe(expected.blocks.length);
        expect(res.dataset.memberships.length).toBe(expected.memberships.length);
        expect(projectBlockSignature(res.dataset)).toEqual(projectBlockSignature(expected));
        expect(res.dataset.sources.every((s) => s.kind === "file" && s.sha256 !== null)).toBe(true);
      }
    }
  });

  test("loadBedFile, loadAnchorsFile, loadChromSizesFile, and loadMcscanFiles handle chromSizesPath and structured I/O errors", async () => {
    const dir = await makeTempDir("synvista-mcscan-full-");
    const qBed = join(dir, "q.bed");
    const sBed = join(dir, "s.bed");
    const seed = join(dir, "seed.anchors");
    const qFai = join(dir, "q.fa.fai");

    await writeFile(qBed, "chr1\t0\t100\tq1\t0\t+\nchr1\t100\t200\tq2\t0\t+\n", "utf8");
    await writeFile(sBed, "chrA\t0\t100\ts1\t0\t+\nchrA\t100\t200\ts2\t0\t+\n", "utf8");
    await writeFile(seed, "###\nq1\ts1\t50\nq2\ts2\t40\n", "utf8");
    await writeFile(qFai, "chr1\t500\t6\t60\t61\n", "utf8");

    const bedRes = await loadBedFile(qBed, { allowRoots: [dir] });
    expect(bedRes.ok).toBe(true);
    if (bedRes.ok) expect(bedRes.records).toHaveLength(2);

    const ancRes = await loadAnchorsFile(seed, { allowRoots: [dir] });
    expect(ancRes.ok).toBe(true);
    if (ancRes.ok) expect(ancRes.groups).toHaveLength(1);

    const faiRes = await loadChromSizesFile(qFai, { allowRoots: [dir] });
    expect(faiRes.ok).toBe(true);
    if (faiRes.ok) expect(faiRes.lengths[0]?.length).toBe(500);

    const loaded = await loadMcscanFiles({
      datasetId: "disk-with-fai",
      query: { bedPath: qBed, chromSizesPath: qFai, assemblyId: "asmQ" },
      subject: { bedPath: sBed, assemblyId: "asmS" },
      seedPath: seed,
      scoreDefinition: { id: "bitscore", direction: "higher" },
      allowRoots: [dir],
    });
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    expect(validateDataset(loaded.dataset).ok).toBe(true);
    expect(loaded.dataset.sequences.find((s) => s.id === "chr1")?.length).toBe(500);
    expect(loaded.dataset.observations[0]?.scores[0]?.numericValue).toBe(50);

    // Missing seed file returns structured io-error without throwing
    const missing = await loadMcscanFiles({
      datasetId: "missing-seed",
      query: { bedPath: qBed, assemblyId: "asmQ" },
      subject: { bedPath: sBed, assemblyId: "asmS" },
      seedPath: join(dir, "missing.anchors"),
      allowRoots: [dir],
    });
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(missing.diagnostics[0]?.code).toBe("io-error");
  });

  test("rejectSymlinks allows non-symlink files under symlinked ancestor roots and rejects intermediate directory symlinks", async () => {
    const base = await makeTempDir("synvista-mcscan-symroot-");
    const realRoot = join(base, "real-root");
    const subdir = join(realRoot, "sub");
    await mkdir(subdir, { recursive: true });
    const dataFile = join(subdir, "data.bed");
    await writeFile(dataFile, "chr1\t0\t10\tg1\n", "utf8");

    // Symlinked ancestor simulating macOS /tmp -> /private/tmp
    const aliasRoot = join(base, "alias-root");
    await symlink(realRoot, aliasRoot);

    // 1. Valid non-symlink file accessed via symlinked root ancestor should succeed with rejectSymlinks
    const viaAliasRoot = await readUtf8File(join(aliasRoot, "sub", "data.bed"), {
      allowRoots: [aliasRoot],
      rejectSymlinks: true,
    });
    expect(viaAliasRoot.ok).toBe(true);

    // 2. Intermediate symlinked directory INSIDE the root must be rejected with allowRoots + rejectSymlinks
    const linkInside = join(realRoot, "linked-sub");
    await symlink(subdir, linkInside);
    const viaInnerLink = await readUtf8File(join(aliasRoot, "linked-sub", "data.bed"), {
      allowRoots: [aliasRoot],
      rejectSymlinks: true,
    });
    expect(viaInnerLink.ok).toBe(false);

    // 3. Intermediate symlinked directory WITHOUT allowRoots must be rejected when rejectSymlinks is true
    const withoutRoots = await readUtf8File(join(linkInside, "data.bed"), {
      rejectSymlinks: true,
    });
    expect(withoutRoots.ok).toBe(false);
    if (!withoutRoots.ok) {
      expect(withoutRoots.diagnostics[0]?.code).toBe("io-error");
    }
  });

  test("emitted declaration files have zero Node or DOM type references and workspace exports resolve", async () => {
    const distDir = join(REPO_ROOT, "packages/mcscan/dist");
    const entries = await readdir(distDir);
    const dtsFiles = entries.filter((name) => name.endsWith(".d.ts"));
    expect(dtsFiles).toContain("index.d.ts");
    expect(dtsFiles).toContain("node.d.ts");

    for (const file of dtsFiles) {
      const content = await readFile(join(distDir, file), "utf8");
      expect(content).not.toMatch(/\bnode:/);
      expect(content).not.toMatch(/@types\/node/);
      expect(content).not.toMatch(/reference\s+types=/);
    }

    const mainPkg = await import("@axonflux/synvista-mcscan");
    const nodePkg = await import("@axonflux/synvista-mcscan/node");
    expect(typeof mainPkg.convertMcscan).toBe("function");
    expect(typeof mainPkg.parseBed).toBe("function");
    expect(typeof mainPkg.parseAnchors).toBe("function");
    expect(typeof mainPkg.parseChromSizes).toBe("function");
    expect(typeof nodePkg.readUtf8File).toBe("function");
    expect(typeof nodePkg.loadMcscanFiles).toBe("function");
  });
});
