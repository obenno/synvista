import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { prepareDataset, summarizeDataset, validateDataset } from "@synvista/core";
import {
  loadAnchorsFile,
  loadBedFile,
  loadChromSizesFile,
  loadMcscanFiles,
  readUtf8File,
} from "../src/node.js";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const COMPACT_INPUTS = join(REPO_ROOT, "fixtures/reference/compact/inputs");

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

describe("@synvista/mcscan/node — readUtf8File", () => {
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
    const capped = await readUtf8File(bigFile, { maxBytes: 5 });
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(capped.diagnostics[0]?.code).toBe("io-error");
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
});

describe("@synvista/mcscan/node — convenience parsers & loadMcscanFiles", () => {
  test("loads real repository MCscan fixture files into a validated and prepared canonical dataset", async () => {
    const res = await loadMcscanFiles({
      datasetId: "compact-node-load",
      query: {
        bedPath: join(COMPACT_INPUTS, "query.bed"),
        assemblyId: "compact-q",
        annotationSetId: "compact-q-ann",
      },
      subject: {
        bedPath: join(COMPACT_INPUTS, "subject.bed"),
        assemblyId: "compact-s",
        annotationSetId: "compact-s-ann",
      },
      seedPath: join(COMPACT_INPUTS, "seed.anchors"),
      liftedPaths: [join(COMPACT_INPUTS, "lifted.anchors")],
      allowRoots: [COMPACT_INPUTS],
    });

    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(validateDataset(res.dataset).ok).toBe(true);
    const prepared = prepareDataset(res.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const summary = summarizeDataset(prepared.value);
    expect(summary.counts.blocks).toBeGreaterThan(0);
    expect(summary.counts.observations).toBeGreaterThan(0);
    expect(res.dataset.sources.every((s) => s.kind === "file" && s.sha256 !== null)).toBe(true);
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

    const mainPkg = await import("@synvista/mcscan");
    const nodePkg = await import("@synvista/mcscan/node");
    expect(typeof mainPkg.convertMcscan).toBe("function");
    expect(typeof mainPkg.parseBed).toBe("function");
    expect(typeof mainPkg.parseAnchors).toBe("function");
    expect(typeof mainPkg.parseChromSizes).toBe("function");
    expect(typeof nodePkg.readUtf8File).toBe("function");
    expect(typeof nodePkg.loadMcscanFiles).toBe("function");
  });
});
