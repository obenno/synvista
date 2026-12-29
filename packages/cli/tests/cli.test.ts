import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { validateDataset, type SyntenyDataset } from "@axonflux/synvista-core";
import { convertMcscan } from "@axonflux/synvista-mcscan";
import { EXIT_OK, runCli } from "../src/index.js";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const CLI_BIN = join(REPO_ROOT, "packages/cli/dist/bin.js");

const tempDirs: string[] = [];

async function makeTempDir(prefix = "synvista-cli-test-"): Promise<string> {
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

interface CliRunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function execCli(args: readonly string[], stdinText?: string): Promise<CliRunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [CLI_BIN, ...args], {
      cwd: REPO_ROOT,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => outChunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => errChunks.push(chunk));
    child.on("error", reject);
    child.on("close", (code) => {
      resolve({
        code,
        stdout: Buffer.concat(outChunks).toString("utf8"),
        stderr: Buffer.concat(errChunks).toString("utf8"),
      });
    });
    if (stdinText !== undefined) {
      child.stdin.end(stdinText, "utf8");
    } else {
      child.stdin.end();
    }
  });
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function makeSampleDatasetJson(): string {
  const queryBed = [
    "qChr1\t0\t100\tq1\t0\t+",
    "qChr1\t100\t200\tq2\t0\t+",
    "qChr1\t200\t300\tq3\t0\t-",
    "qChr2\t50\t150\tq4\t0\t+",
    "qChr2\t200\t300\tq5\t0\t-",
  ].join("\n");
  const subjectBed = [
    "sChr1\t0\t100\ts1\t0\t+",
    "sChr1\t100\t200\ts2\t0\t+",
    "sChr1\t200\t300\ts3\t0\t-",
    "sChr2\t10\t110\ts4\t0\t+",
    "sChr2\t150\t250\ts5\t0\t+",
  ].join("\n");
  const seed = [
    "###",
    "q1\ts1\t100",
    "q2\ts2\t80",
    "q3\ts3\t60",
    "###",
    "q4\ts5\t55",
    "q5\ts4\t45",
  ].join("\n");
  const res = convertMcscan({
    datasetId: "cli-sample",
    query: { bed: queryBed, assemblyId: "asmQ", annotationSetId: "annQ" },
    subject: { bed: subjectBed, assemblyId: "asmS", annotationSetId: "annS" },
    seed,
    scoreDefinition: { id: "bitscore", direction: "higher" },
  });
  if (!res.ok) {
    throw new Error(`Failed to generate sample dataset: ${JSON.stringify(res.diagnostics)}`);
  }
  return JSON.stringify(res.dataset);
}

describe("@axonflux/synvista-cli — help, version, exit codes, and validate", () => {
  test("--help and --version exit 0", async () => {
    const helpRes = await execCli(["--help"]);
    expect(helpRes.code).toBe(0);
    expect(helpRes.stderr).toBe("");
    expect(helpRes.stdout).toContain("synvista");
    expect(helpRes.stdout).toContain("convert");
    expect(helpRes.stdout).toContain("validate");
    expect(helpRes.stdout).toContain("render");

    const verRes = await execCli(["--version"]);
    expect(verRes.code).toBe(0);
    expect(verRes.stderr).toBe("");
    expect(verRes.stdout.trim()).toBe("synvista 0.2.2");
  });

  test("unknown subcommand and unknown flag exit 2 with structured stderr JSON", async () => {
    const badCmd = await execCli(["no-such-cmd"]);
    expect(badCmd.code).toBe(2);
    expect(badCmd.stdout).toBe("");
    const err1 = JSON.parse(badCmd.stderr) as Record<string, unknown>;
    expect(err1.ok).toBe(false);
    expect(err1.exitCode).toBe(2);

    const badFlag = await execCli(["validate", "--unknown-flag", "-"], "{}");
    expect(badFlag.code).toBe(2);
    expect(badFlag.stdout).toBe("");
    const err2 = JSON.parse(badFlag.stderr) as Record<string, unknown>;
    expect(err2.ok).toBe(false);
    expect(err2.exitCode).toBe(2);
  });

  test("validate accepts canonical 0.1.0 JSON from file path and stdin -", async () => {
    const dir = await makeTempDir();
    const datasetJson = makeSampleDatasetJson();
    const filePath = join(dir, "dataset.json");
    await writeFile(filePath, datasetJson, "utf8");

    const fromFile = await execCli(["validate", filePath]);
    expect(fromFile.code).toBe(0);
    expect(fromFile.stderr).toBe("");
    const parsedFile = JSON.parse(fromFile.stdout) as {
      ok: boolean;
      value: { datasetId: string; schemaVersion: string };
      diagnostics: unknown[];
    };
    expect(parsedFile.ok).toBe(true);
    expect(parsedFile.value.datasetId).toBe("cli-sample");
    expect(parsedFile.value.schemaVersion).toBe("0.1.0");
    expect(parsedFile.diagnostics).toEqual([]);

    const fromStdin = await execCli(["validate", "-"], datasetJson);
    expect(fromStdin.code).toBe(0);
    expect(fromStdin.stderr).toBe("");
    expect(fromStdin.stdout).toBe(fromFile.stdout);
  });

  test("validate --out writes JSON artifact and prints SHA-256 receipt", async () => {
    const dir = await makeTempDir();
    const datasetJson = makeSampleDatasetJson();
    const outPath = join(dir, "validation.json");

    const res = await execCli(["validate", "-", "--pretty", "--out", outPath], datasetJson);
    expect(res.code).toBe(0);
    expect(res.stderr).toBe("");

    const receipt = JSON.parse(res.stdout) as {
      ok: boolean;
      command: string;
      path: string;
      bytes: number;
      sha256: string;
    };
    expect(receipt.ok).toBe(true);
    expect(receipt.command).toBe("validate");
    expect(receipt.path).toBe(outPath);

    const written = await readFile(outPath, "utf8");
    expect(written).toContain('\n  "ok": true');
    expect(receipt.bytes).toBe(Buffer.byteLength(written, "utf8"));
    expect(receipt.sha256).toBe(sha256Hex(written));
  });

  test("validate exits 1 on invalid canonical dataset and 2 on missing file or broken JSON", async () => {
    const dir = await makeTempDir();
    const invalidDataset = JSON.stringify({ schemaVersion: "0.1.0", datasetId: "broken" });

    const invalidRes = await execCli(["validate", "-"], invalidDataset);
    expect(invalidRes.code).toBe(1);
    expect(invalidRes.stdout).toBe("");
    const invalidErr = JSON.parse(invalidRes.stderr) as {
      ok: boolean;
      exitCode: number;
      diagnostics: Array<{ code: string }>;
    };
    expect(invalidErr.ok).toBe(false);
    expect(invalidErr.exitCode).toBe(1);
    expect(invalidErr.diagnostics.length).toBeGreaterThan(0);

    const missingRes = await execCli(["validate", join(dir, "missing.json")]);
    expect(missingRes.code).toBe(2);
    expect(missingRes.stdout).toBe("");
    const missingErr = JSON.parse(missingRes.stderr) as { ok: boolean; exitCode: number };
    expect(missingErr.ok).toBe(false);
    expect(missingErr.exitCode).toBe(2);

    const badJsonRes = await execCli(["validate", "-"], "{not-json");
    expect(badJsonRes.code).toBe(2);
    expect(badJsonRes.stdout).toBe("");
    const badJsonErr = JSON.parse(badJsonRes.stderr) as { ok: boolean; exitCode: number };
    expect(badJsonErr.ok).toBe(false);
    expect(badJsonErr.exitCode).toBe(2);
  });
});

async function writeMcscanFixtureFiles(dir: string): Promise<{
  queryBed: string;
  subjectBed: string;
  seed: string;
  lifted: string;
  querySizes: string;
  subjectSizes: string;
}> {
  const queryBed = join(dir, "query.bed");
  const subjectBed = join(dir, "subject.bed");
  const seed = join(dir, "seed.anchors");
  const lifted = join(dir, "lifted.anchors");
  const querySizes = join(dir, "query.chrom.sizes");
  const subjectSizes = join(dir, "subject.fai");

  await writeFile(
    queryBed,
    [
      "qChr1\t0\t100\tq1\t0\t+",
      "qChr1\t100\t200\tq2\t0\t+",
      "qChr1\t200\t300\tq3\t0\t-",
      "qChr2\t50\t150\tq4\t0\t+",
      "qChr2\t200\t300\tq5\t0\t-",
    ].join("\n") + "\n",
    "utf8",
  );
  await writeFile(
    subjectBed,
    [
      "sChr1\t0\t100\ts1\t0\t+",
      "sChr1\t100\t200\ts2\t0\t+",
      "sChr1\t200\t300\ts3\t0\t-",
      "sChr2\t10\t110\ts4\t0\t+",
      "sChr2\t150\t250\ts5\t0\t+",
    ].join("\n") + "\n",
    "utf8",
  );
  await writeFile(
    seed,
    ["###", "q1\ts1\t100", "q2\ts2\t80", "q3\ts3\t60", "###", "q4\ts5\t55", "q5\ts4\t45"].join(
      "\n",
    ) + "\n",
    "utf8",
  );
  await writeFile(
    lifted,
    ["###", "q1\ts1\t100", "q2\ts2\t80L", "q1\ts2\t25L"].join("\n") + "\n",
    "utf8",
  );
  await writeFile(querySizes, "qChr1\t1000\nqChr2\t1000\n", "utf8");
  await writeFile(subjectSizes, "sChr1\t1200\t0\t60\t61\nsChr2\t1200\t0\t60\t61\n", "utf8");

  return { queryBed, subjectBed, seed, lifted, querySizes, subjectSizes };
}

describe("@axonflux/synvista-cli — convert", () => {
  test.each(["queryBed", "subjectBed", "seed", "lifted", "querySizes", "subjectSizes"] as const)(
    "convert accepts %s on stdin with source provenance",
    async (key) => {
      const files = await writeMcscanFixtureFiles(await makeTempDir());
      const text = await readFile(files[key], "utf8");
      const f = { ...files, [key]: "-" };
      const result = await execCli(
        [
          "convert",
          "--query-bed",
          f.queryBed,
          "--subject-bed",
          f.subjectBed,
          "--seed",
          f.seed,
          "--lifted",
          f.lifted,
          "--query-chrom-sizes",
          f.querySizes,
          "--subject-chrom-sizes",
          f.subjectSizes,
        ],
        text,
      );
      expect(result.code, result.stderr).toBe(0);
      const dataset = JSON.parse(result.stdout) as SyntenyDataset;
      expect(validateDataset(dataset).ok).toBe(true);
      expect(dataset.datasetId).toBe("query-vs-subject");
      expect(dataset.blocks).toHaveLength(2);
      expect(dataset.sources).toContainEqual(
        expect.objectContaining({
          kind: "manual",
          label: "stdin",
          uri: null,
          sha256: sha256Hex(text),
        }),
      );
      for (const path of Object.values(f)) {
        if (path === "-") continue;
        expect(dataset.sources).toContainEqual(
          expect.objectContaining({
            kind: "file",
            uri: path,
            sha256: sha256Hex(await readFile(path, "utf8")),
          }),
        );
      }
    },
  );

  test("convert diagnoses invalid stdin and rejects multiple stdin sources as usage", async () => {
    const f = await writeMcscanFixtureFiles(await makeTempDir());
    const args = [
      "convert",
      "--query-bed",
      f.queryBed,
      "--subject-bed",
      f.subjectBed,
      "--seed",
      "-",
    ];
    const invalid = await execCli(args, "###\nmissing_gene\ts1\t50\n");
    expect(invalid.code).toBe(1);
    expect(invalid.stdout).toBe("");
    expect(JSON.parse(invalid.stderr)).toMatchObject({
      diagnostics: [{ code: "unresolved-endpoint" }],
    });
    const multiple = await execCli([...args, "--lifted", "-", "--lifted", f.lifted]);
    expect(multiple.code).toBe(2);
    expect(multiple.stdout).toBe("");
    expect(JSON.parse(multiple.stderr)).toMatchObject({
      error: { code: "usage-error", message: expect.stringContaining("stdin") },
    });
  });

  test("converts MCscan BED + seed + lifted + chrom.sizes to valid canonical 0.1.0 JSON on stdout", async () => {
    const dir = await makeTempDir();
    const f = await writeMcscanFixtureFiles(dir);

    const res = await execCli([
      "convert",
      "--query-bed",
      f.queryBed,
      "--subject-bed",
      f.subjectBed,
      "--seed",
      f.seed,
      "--lifted",
      f.lifted,
      "--query-chrom-sizes",
      f.querySizes,
      "--subject-chrom-sizes",
      f.subjectSizes,
      "--dataset-id",
      "converted-ds",
      "--query-assembly",
      "asmQ",
      "--subject-assembly",
      "asmS",
    ]);

    expect(res.code).toBe(0);
    expect(res.stderr).toBe("");
    const dataset = JSON.parse(res.stdout) as SyntenyDataset;
    expect(validateDataset(dataset).ok).toBe(true);
    expect(dataset.datasetId).toBe("converted-ds");
    expect(dataset.blocks.length).toBe(2);
    expect(dataset.scoreDefinitions).toEqual([]);
    const qChr1 = dataset.sequences.find((s) => s.assemblyId === "asmQ" && s.id === "qChr1");
    expect(qChr1?.length).toBe(1000);
    const sChr1 = dataset.sequences.find((s) => s.assemblyId === "asmS" && s.id === "sChr1");
    expect(sChr1?.length).toBe(1200);
  });

  test("convert supports opt-in score definition, --min-contained, and --out receipt", async () => {
    const dir = await makeTempDir();
    const f = await writeMcscanFixtureFiles(dir);
    const outPath = join(dir, "out.json");

    const res = await execCli([
      "convert",
      "--query-bed",
      f.queryBed,
      "--subject-bed",
      f.subjectBed,
      "--seed",
      f.seed,
      "--dataset-id",
      "scored-ds",
      "--query-assembly",
      "asmQ",
      "--subject-assembly",
      "asmS",
      "--score-definition",
      "bitscore",
      "--score-direction",
      "higher",
      "--min-contained",
      "3",
      "--out",
      outPath,
      "--pretty",
    ]);

    expect(res.code).toBe(0);
    expect(res.stderr).toBe("");
    const receipt = JSON.parse(res.stdout) as {
      ok: boolean;
      command: string;
      path: string;
      bytes: number;
      sha256: string;
      datasetId: string;
      schemaVersion: string;
      warnings: unknown[];
    };
    expect(receipt.ok).toBe(true);
    expect(receipt.command).toBe("convert");
    expect(receipt.path).toBe(outPath);
    expect(receipt.datasetId).toBe("scored-ds");
    expect(receipt.schemaVersion).toBe("0.1.0");

    const written = await readFile(outPath, "utf8");
    expect(receipt.bytes).toBe(Buffer.byteLength(written, "utf8"));
    expect(receipt.sha256).toBe(sha256Hex(written));

    const dataset = JSON.parse(written) as SyntenyDataset;
    expect(dataset.blocks.length).toBe(1);
    expect(dataset.scoreDefinitions).toHaveLength(1);
    expect(dataset.scoreDefinitions[0]?.id).toBe("bitscore");
    expect(dataset.scoreDefinitions[0]?.direction).toBe("higher");
    expect(dataset.observations.every((o) => o.scores[0]?.numericValue !== null)).toBe(true);
  });

  test("convert exits 1 on domain/parse error and 2 on missing file or invalid CLI flags", async () => {
    const dir = await makeTempDir();
    const f = await writeMcscanFixtureFiles(dir);
    const badSeed = join(dir, "bad.anchors");
    await writeFile(badSeed, "###\nmissing_gene\ts1\t50\n", "utf8");

    const domainRes = await execCli([
      "convert",
      "--query-bed",
      f.queryBed,
      "--subject-bed",
      f.subjectBed,
      "--seed",
      badSeed,
    ]);
    expect(domainRes.code).toBe(1);
    expect(domainRes.stdout).toBe("");
    const domainErr = JSON.parse(domainRes.stderr) as {
      ok: boolean;
      exitCode: number;
      diagnostics: Array<{ code: string }>;
    };
    expect(domainErr.ok).toBe(false);
    expect(domainErr.exitCode).toBe(1);
    expect(domainErr.diagnostics.some((d) => d.code === "unresolved-endpoint")).toBe(true);

    const ioRes = await execCli([
      "convert",
      "--query-bed",
      join(dir, "nope.bed"),
      "--subject-bed",
      f.subjectBed,
      "--seed",
      f.seed,
    ]);
    expect(ioRes.code).toBe(2);
    expect(ioRes.stdout).toBe("");

    const usageRes = await execCli([
      "convert",
      "--query-bed",
      f.queryBed,
      "--subject-bed",
      f.subjectBed,
      "--seed",
      f.seed,
      "--score-direction",
      "higher",
    ]);
    expect(usageRes.code).toBe(2);
    expect(usageRes.stdout).toBe("");
  });
});

function makeMultiHitScoredDatasetJson(): string {
  const queryBed = [
    "qChr1\t0\t100\tq1\t0\t+",
    "qChr1\t100\t200\tq2\t0\t+",
    "qChr1\t200\t300\tq3\t0\t+",
  ].join("\n");
  const subjectBed = [
    "sChr1\t0\t100\ts1\t0\t+",
    "sChr1\t100\t200\ts2\t0\t+",
    "sChr1\t200\t300\ts3\t0\t+",
  ].join("\n");
  const seed = ["###", "q1\ts1\t100", "q1\ts2\t50", "q2\ts2\t75", "q2\ts3\t75", "q3\ts3\tNA"].join(
    "\n",
  );
  const res = convertMcscan({
    datasetId: "multi-hit-scored",
    query: { bed: queryBed, assemblyId: "asmQ", annotationSetId: "annQ" },
    subject: { bed: subjectBed, assemblyId: "asmS", annotationSetId: "annS" },
    seed,
    scoreDefinition: { id: "bitscore", direction: "higher" },
  });
  if (!res.ok) {
    throw new Error(`Failed to generate multi-hit dataset: ${JSON.stringify(res.diagnostics)}`);
  }
  return JSON.stringify(res.dataset);
}

describe("@axonflux/synvista-cli — query commands (summarize, blocks, lookup, select, reduce)", () => {
  test("summarize emits dataset metadata and summarizeDataset output from file and stdin", async () => {
    const dir = await makeTempDir();
    const datasetJson = makeSampleDatasetJson();
    const filePath = join(dir, "sample.json");
    await writeFile(filePath, datasetJson, "utf8");

    const fromFile = await execCli(["summarize", filePath]);
    expect(fromFile.code).toBe(0);
    expect(fromFile.stderr).toBe("");
    const parsed = JSON.parse(fromFile.stdout) as {
      ok: boolean;
      command: string;
      dataset: { datasetId: string; schemaVersion: string; fingerprint: string };
      summary: { counts: { features: number; pairs: number; blocks: number } };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.command).toBe("summarize");
    expect(parsed.dataset.datasetId).toBe("cli-sample");
    expect(parsed.dataset.schemaVersion).toBe("0.1.0");
    expect(parsed.dataset.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(parsed.summary.counts.features).toBe(10);
    expect(parsed.summary.counts.pairs).toBe(5);
    expect(parsed.summary.counts.blocks).toBe(2);

    const fromStdin = await execCli(["summarize", "-"], datasetJson);
    expect(fromStdin.code).toBe(0);
    expect(fromStdin.stdout).toBe(fromFile.stdout);
  });

  test("blocks supports orientation/sequence filters, pagination, and invalid filter exit 2", async () => {
    const datasetJson = makeSampleDatasetJson();

    const allRes = await execCli(["blocks", "-"], datasetJson);
    expect(allRes.code).toBe(0);
    const all = JSON.parse(allRes.stdout) as {
      ok: boolean;
      total: number;
      filtered: number;
      returned: number;
      hasMore: boolean;
      blocks: Array<{ id: string; orientation: string }>;
    };
    expect(all.ok).toBe(true);
    expect(all.total).toBe(2);
    expect(all.filtered).toBe(2);
    expect(all.returned).toBe(2);
    expect(all.hasMore).toBe(false);

    const fwdRes = await execCli(
      ["blocks", "-", "--orientation", "forward", "--query-seq", "qChr1", "--subject-seq", "sChr1"],
      datasetJson,
    );
    expect(fwdRes.code).toBe(0);
    const fwd = JSON.parse(fwdRes.stdout) as {
      filtered: number;
      blocks: Array<{ orientation: string }>;
    };
    expect(fwd.filtered).toBe(1);
    expect(fwd.blocks[0]?.orientation).toBe("forward");

    const pagedRes = await execCli(["blocks", "-", "--limit", "1", "--offset", "0"], datasetJson);
    expect(pagedRes.code).toBe(0);
    const paged = JSON.parse(pagedRes.stdout) as {
      returned: number;
      hasMore: boolean;
      offset: number;
      limit: number;
    };
    expect(paged.returned).toBe(1);
    expect(paged.hasMore).toBe(true);
    expect(paged.offset).toBe(0);
    expect(paged.limit).toBe(1);

    const badOrient = await execCli(["blocks", "-", "--orientation", "diagonal"], datasetJson);
    expect(badOrient.code).toBe(2);
    expect(badOrient.stdout).toBe("");
  });

  test("lookup resolves qualified feature via --annotation-set or --side and exits 1/2 on errors", async () => {
    const datasetJson = makeSampleDatasetJson();

    const byAnn = await execCli(
      ["lookup", "-", "--annotation-set", "annQ", "--feature", "q2"],
      datasetJson,
    );
    expect(byAnn.code).toBe(0);
    const foundQ = JSON.parse(byAnn.stdout) as {
      ok: boolean;
      feature: { id: string; annotationSetId: string; start: number; end: number };
    };
    expect(foundQ.ok).toBe(true);
    expect(foundQ.feature.id).toBe("q2");
    expect(foundQ.feature.annotationSetId).toBe("annQ");
    expect(foundQ.feature.start).toBe(100);
    expect(foundQ.feature.end).toBe(200);

    const bySide = await execCli(
      ["lookup", "-", "--side", "subject", "--feature", "s4"],
      datasetJson,
    );
    expect(bySide.code).toBe(0);
    const foundS = JSON.parse(bySide.stdout) as {
      feature: { id: string; annotationSetId: string };
    };
    expect(foundS.feature.id).toBe("s4");
    expect(foundS.feature.annotationSetId).toBe("annS");

    const missing = await execCli(
      ["lookup", "-", "--annotation-set", "annQ", "--feature", "no_such_gene"],
      datasetJson,
    );
    expect(missing.code).toBe(1);
    expect(missing.stdout).toBe("");
    expect(missing.stderr).toMatch(/annotationSetId.*featureId/);

    const badUsage = await execCli(["lookup", "-", "--feature", "q1"], datasetJson);
    expect(badUsage.code).toBe(2);
    expect(badUsage.stdout).toBe("");
  });

  test("select block and select regions support full output, --limit, --summary-only, and domain errors", async () => {
    const datasetJson = makeSampleDatasetJson();
    const dataset = JSON.parse(datasetJson) as SyntenyDataset;
    const blockId = dataset.blocks[0]!.id;

    const fullBlock = await execCli(["select", "block", "-", "--block", blockId], datasetJson);
    expect(fullBlock.code).toBe(0);
    const parsedBlock = JSON.parse(fullBlock.stdout) as {
      ok: boolean;
      truncated: boolean;
      counts: { pairs: number; queryFeatures: number };
      selection: { pairs: unknown[]; queryFeatures: unknown[] };
    };
    expect(parsedBlock.ok).toBe(true);
    expect(parsedBlock.truncated).toBe(false);
    expect(parsedBlock.counts.pairs).toBe(3);
    expect(parsedBlock.selection.pairs).toHaveLength(3);

    const limitedBlock = await execCli(
      ["select", "block", "-", "--block", blockId, "--limit", "1"],
      datasetJson,
    );
    expect(limitedBlock.code).toBe(0);
    const parsedLimited = JSON.parse(limitedBlock.stdout) as {
      truncated: boolean;
      limit: number;
      counts: { pairs: number };
      selection: { pairs: unknown[] };
    };
    expect(parsedLimited.truncated).toBe(true);
    expect(parsedLimited.limit).toBe(1);
    expect(parsedLimited.counts.pairs).toBe(3);
    expect(parsedLimited.selection.pairs).toHaveLength(1);

    const summaryBlock = await execCli(
      ["select", "block", "-", "--block", blockId, "--summary-only"],
      datasetJson,
    );
    expect(summaryBlock.code).toBe(0);
    const parsedSummaryBlock = JSON.parse(summaryBlock.stdout) as {
      summaryOnly: boolean;
      counts: { pairs: number };
      selection: Record<string, unknown>;
    };
    expect(parsedSummaryBlock.summaryOnly).toBe(true);
    expect(parsedSummaryBlock.counts.pairs).toBe(3);
    expect("pairs" in parsedSummaryBlock.selection).toBe(false);

    const missingBlock = await execCli(["select", "block", "-", "--block", "nope"], datasetJson);
    expect(missingBlock.code).toBe(1);
    expect(missingBlock.stderr).toMatch(/blockId.*list/i);

    const regionRes = await execCli(
      [
        "select",
        "regions",
        "-",
        "--query-seq",
        "qChr1",
        "--query-start",
        "0",
        "--query-end",
        "250",
        "--subject-seq",
        "sChr1",
        "--subject-start",
        "0",
        "--subject-end",
        "250",
        "--query-mode",
        "contained",
        "--subject-mode",
        "contained",
      ],
      datasetJson,
    );
    expect(regionRes.code).toBe(0);
    const parsedRegion = JSON.parse(regionRes.stdout) as {
      ok: boolean;
      counts: { queryFeatures: number; pairs: number };
      selection: { pairs: unknown[] };
    };
    expect(parsedRegion.ok).toBe(true);
    expect(parsedRegion.counts.queryFeatures).toBe(2);
    expect(parsedRegion.counts.pairs).toBe(2);

    const regionSummary = await execCli(
      [
        "select",
        "regions",
        "-",
        "--query-seq",
        "qChr1",
        "--query-start",
        "0",
        "--query-end",
        "250",
        "--subject-seq",
        "sChr1",
        "--subject-start",
        "0",
        "--subject-end",
        "250",
        "--summary-only",
      ],
      datasetJson,
    );
    expect(regionSummary.code).toBe(0);
    const parsedRegionSummary = JSON.parse(regionSummary.stdout) as {
      summaryOnly: boolean;
      counts: { pairs: number };
      selection: Record<string, unknown>;
    };
    expect(parsedRegionSummary.summaryOnly).toBe(true);
    expect(parsedRegionSummary.counts.pairs).toBe(2);
    expect("pairs" in parsedRegionSummary.selection).toBe(false);

    const badInterval = await execCli(
      [
        "select",
        "regions",
        "-",
        "--query-seq",
        "qChr1",
        "--query-start",
        "250",
        "--query-end",
        "100",
        "--subject-seq",
        "sChr1",
        "--subject-start",
        "0",
        "--subject-end",
        "250",
      ],
      datasetJson,
    );
    expect(badInterval.code).toBe(1);
  });

  test("reduce executes reduceOneBestHit with direction, missing-score, ties, and error handling", async () => {
    const datasetJson = makeMultiHitScoredDatasetJson();

    const keepTies = await execCli(
      [
        "reduce",
        "-",
        "--score-definition",
        "bitscore",
        "--direction",
        "higher-is-better",
        "--missing-score",
        "exclude",
        "--ties",
        "keep-all-ties",
      ],
      datasetJson,
    );
    expect(keepTies.code).toBe(0);
    const parsedTies = JSON.parse(keepTies.stdout) as {
      ok: boolean;
      reduction: {
        counts: {
          inputPairs: number;
          retainedPairs: number;
          excludedUnscoredPairs: number;
          tiedQueries: number;
        };
      };
    };
    expect(parsedTies.ok).toBe(true);
    expect(parsedTies.reduction.counts.inputPairs).toBe(5);
    expect(parsedTies.reduction.counts.excludedUnscoredPairs).toBe(1);
    expect(parsedTies.reduction.counts.tiedQueries).toBe(1);
    expect(parsedTies.reduction.counts.retainedPairs).toBe(3);

    const canonFirst = await execCli(
      [
        "reduce",
        "-",
        "--score-definition",
        "bitscore",
        "--missing-score",
        "rank-last",
        "--ties",
        "canonical-first",
      ],
      datasetJson,
    );
    expect(canonFirst.code).toBe(0);
    const parsedCanon = JSON.parse(canonFirst.stdout) as {
      reduction: { counts: { retainedPairs: number; unscoredPairs: number } };
    };
    expect(parsedCanon.reduction.counts.retainedPairs).toBe(3);
    expect(parsedCanon.reduction.counts.unscoredPairs).toBe(1);

    const missingScoreDef = await execCli(
      ["reduce", "-", "--score-definition", "no-such-score"],
      datasetJson,
    );
    expect(missingScoreDef.code).toBe(1);

    const badDirection = await execCli(
      ["reduce", "-", "--score-definition", "bitscore", "--direction", "sideways"],
      datasetJson,
    );
    expect(badDirection.code).toBe(2);
  });
});

function assertPureVectorSvg(svg: string, expectedWidth?: number, expectedHeight?: number): void {
  expect(svg.trimStart().startsWith("<svg")).toBe(true);
  expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
  expect(svg).not.toMatch(/<\s*(?:[a-zA-Z0-9_-]+:)?foreignObject\b/i);
  if (expectedWidth !== undefined) {
    expect(svg).toContain(`width="${expectedWidth}"`);
  }
  if (expectedHeight !== undefined) {
    expect(svg).toContain(`height="${expectedHeight}"`);
  }
}

describe("@axonflux/synvista-cli — render (all 5 views), dotplot overflow, and piped workflow", () => {
  test("renders all 5 views as standalone pure-vector SVG on stdout (zero foreignObject)", async () => {
    const datasetJson = makeSampleDatasetJson();

    const cases: Array<{
      view: string;
      args: string[];
      width: number;
      height: number;
    }> = [
      {
        view: "parallel",
        args: ["render", "parallel", "-", "--width", "800", "--height", "400", "--title", "Macro"],
        width: 800,
        height: 400,
      },
      {
        view: "circular",
        args: [
          "render",
          "circular",
          "-",
          "--width",
          "700",
          "--height",
          "700",
          "--allocation",
          "half-circle",
        ],
        width: 700,
        height: 700,
      },
      {
        view: "density",
        args: [
          "render",
          "density",
          "-",
          "--width",
          "720",
          "--height",
          "220",
          "--side",
          "query",
          "--sequence",
          "qChr1",
          "--mode",
          "bars",
        ],
        width: 720,
        height: 220,
      },
      {
        view: "micro",
        args: [
          "render",
          "micro",
          "-",
          "--width",
          "840",
          "--height",
          "360",
          "--query-seq",
          "qChr1",
          "--query-start",
          "0",
          "--query-end",
          "300",
          "--subject-seq",
          "sChr1",
          "--subject-start",
          "0",
          "--subject-end",
          "300",
          "--glyph",
          "arrow",
        ],
        width: 840,
        height: 360,
      },
      {
        view: "dotplot",
        args: [
          "render",
          "dotplot",
          "-",
          "--width",
          "600",
          "--height",
          "600",
          "--color-by",
          "score",
          "--score-definition",
          "bitscore",
        ],
        width: 600,
        height: 600,
      },
    ];

    for (const c of cases) {
      const res = await execCli(c.args, datasetJson);
      expect(res.code, `view=${c.view} stderr=${res.stderr}`).toBe(0);
      expect(res.stderr).toBe("");
      assertPureVectorSvg(res.stdout, c.width, c.height);
    }

    // Also verify density --style alias
    const densityStyle = await execCli(
      ["render", "density", "-", "--side", "subject", "--sequence", "sChr1", "--style", "heatmap"],
      datasetJson,
    );
    expect(densityStyle.code).toBe(0);
    assertPureVectorSvg(densityStyle.stdout);
  });

  test("render --out writes SVG file and prints SHA-256 JSON artifact receipt for all 5 views", async () => {
    const dir = await makeTempDir();
    const datasetJson = makeSampleDatasetJson();
    const datasetPath = join(dir, "sample.json");
    await writeFile(datasetPath, datasetJson, "utf8");

    const viewSpecs: Array<{
      view: "parallel" | "circular" | "density" | "micro" | "dotplot";
      extra: string[];
    }> = [
      { view: "parallel", extra: ["--width", "640", "--height", "360"] },
      { view: "circular", extra: ["--width", "500", "--height", "500"] },
      {
        view: "density",
        extra: ["--width", "600", "--height", "200", "--side", "query", "--sequence", "qChr1"],
      },
      {
        view: "micro",
        extra: [
          "--width",
          "640",
          "--height",
          "320",
          "--query-seq",
          "qChr1",
          "--query-start",
          "0",
          "--query-end",
          "300",
        ],
      },
      { view: "dotplot", extra: ["--width", "520", "--height", "520"] },
    ];

    for (const spec of viewSpecs) {
      const outPath = join(dir, `${spec.view}.svg`);
      const res = await execCli([
        "render",
        spec.view,
        datasetPath,
        ...spec.extra,
        "--out",
        outPath,
      ]);
      expect(res.code, `view=${spec.view} stderr=${res.stderr}`).toBe(0);
      expect(res.stderr).toBe("");

      const receipt = JSON.parse(res.stdout) as {
        ok: boolean;
        path: string;
        bytes: number;
        sha256: string;
        view: string;
        width: number;
        height: number;
        warnings: unknown[];
      };
      expect(receipt.ok).toBe(true);
      expect(receipt.path).toBe(outPath);
      expect(receipt.view).toBe(spec.view);
      expect(Array.isArray(receipt.warnings)).toBe(true);

      const svgBytes = await readFile(outPath, "utf8");
      assertPureVectorSvg(svgBytes, receipt.width, receipt.height);
      expect(receipt.bytes).toBe(Buffer.byteLength(svgBytes, "utf8"));
      expect(receipt.sha256).toBe(sha256Hex(svgBytes));
    }
  });

  test("render dotplot enforces --max-vector-points overflow policies (error, truncate, allow)", async () => {
    const dir = await makeTempDir();
    const datasetJson = makeSampleDatasetJson(); // 5 anchor pairs

    const errRes = await execCli(
      ["render", "dotplot", "-", "--max-vector-points", "2", "--overflow-policy", "error"],
      datasetJson,
    );
    expect(errRes.code).toBe(1);
    expect(errRes.stdout).toBe("");
    const errBody = JSON.parse(errRes.stderr) as {
      ok: boolean;
      exitCode: number;
      diagnostics: Array<{ code: string }>;
    };
    expect(errBody.ok).toBe(false);
    expect(errBody.exitCode).toBe(1);
    expect(errBody.diagnostics.some((d) => d.code === "resource-limit")).toBe(true);

    const truncPath = join(dir, "dotplot-trunc.svg");
    const truncRes = await execCli(
      [
        "render",
        "dotplot",
        "-",
        "--max-vector-points",
        "2",
        "--overflow-policy",
        "truncate",
        "--out",
        truncPath,
      ],
      datasetJson,
    );
    expect(truncRes.code).toBe(0);
    const truncReceipt = JSON.parse(truncRes.stdout) as {
      ok: boolean;
      totalPoints: number;
      emittedPoints: number;
      truncated: boolean;
      warnings: Array<{ code: string }>;
    };
    expect(truncReceipt.ok).toBe(true);
    expect(truncReceipt.totalPoints).toBe(5);
    expect(truncReceipt.emittedPoints).toBe(2);
    expect(truncReceipt.truncated).toBe(true);
    expect(truncReceipt.warnings.length).toBeGreaterThan(0);

    const allowPath = join(dir, "dotplot-allow.svg");
    const allowRes = await execCli(
      [
        "render",
        "dotplot",
        "-",
        "--max-vector-points",
        "2",
        "--overflow-policy",
        "allow",
        "--out",
        allowPath,
      ],
      datasetJson,
    );
    expect(allowRes.code).toBe(0);
    const allowReceipt = JSON.parse(allowRes.stdout) as {
      ok: boolean;
      totalPoints: number;
      emittedPoints: number;
      truncated: boolean;
    };
    expect(allowReceipt.ok).toBe(true);
    expect(allowReceipt.totalPoints).toBe(5);
    expect(allowReceipt.emittedPoints).toBe(5);
    expect(allowReceipt.truncated).toBe(false);
  });

  test("render exits 1 on suspended layout and 2 on unknown view, missing required micro flags, or unwritable --out", async () => {
    const dir = await makeTempDir();
    const datasetJson = makeSampleDatasetJson();

    const suspended = await execCli(
      ["render", "parallel", "-", "--width", "4", "--height", "4"],
      datasetJson,
    );
    expect(suspended.code).toBe(1);
    expect(suspended.stdout).toBe("");

    const unknownView = await execCli(["render", "heatmap3d", "-"], datasetJson);
    expect(unknownView.code).toBe(2);

    const missingMicro = await execCli(["render", "micro", "-"], datasetJson);
    expect(missingMicro.code).toBe(2);

    const badOut = await execCli(
      ["render", "parallel", "-", "--out", join(dir, "no-such-dir", "out.svg")],
      datasetJson,
    );
    expect(badOut.code).toBe(2);
  });

  test("piped workflow: convert | validate | render streams end-to-end across real subprocesses", async () => {
    const dir = await makeTempDir();
    const f = await writeMcscanFixtureFiles(dir);

    const pConvert = spawn(
      process.execPath,
      [
        CLI_BIN,
        "convert",
        "--query-bed",
        f.queryBed,
        "--subject-bed",
        f.subjectBed,
        "--seed",
        f.seed,
        "--query-chrom-sizes",
        f.querySizes,
        "--subject-chrom-sizes",
        f.subjectSizes,
      ],
      { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"] },
    );
    const pValidate = spawn(process.execPath, [CLI_BIN, "validate", "-"], {
      cwd: REPO_ROOT,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const pRender = spawn(
      process.execPath,
      [CLI_BIN, "render", "parallel", "-", "--width", "760", "--height", "420"],
      { cwd: REPO_ROOT, stdio: ["pipe", "pipe", "pipe"] },
    );

    pConvert.stdout.pipe(pValidate.stdin);
    pValidate.stdout.pipe(pRender.stdin);

    const svgChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    pRender.stdout.on("data", (c: Buffer) => svgChunks.push(c));
    pConvert.stderr.on("data", (c: Buffer) => errChunks.push(c));
    pValidate.stderr.on("data", (c: Buffer) => errChunks.push(c));
    pRender.stderr.on("data", (c: Buffer) => errChunks.push(c));

    const codes = await Promise.all([
      new Promise<number | null>((r) => pConvert.on("close", r)),
      new Promise<number | null>((r) => pValidate.on("close", r)),
      new Promise<number | null>((r) => pRender.on("close", r)),
    ]);

    expect(Buffer.concat(errChunks).toString("utf8")).toBe("");
    expect(codes).toEqual([0, 0, 0]);
    const svg = Buffer.concat(svgChunks).toString("utf8");
    assertPureVectorSvg(svg, 760, 420);
  });

  test("programmatic runCli export executes in-process with custom streams", async () => {
    const datasetJson = makeSampleDatasetJson();
    let stdout = "";
    let stderr = "";
    const code = await runCli(["summarize", "-"], {
      stdin: datasetJson,
      stdout: {
        write(chunk: string) {
          stdout += chunk;
          return true;
        },
      },
      stderr: {
        write(chunk: string) {
          stderr += chunk;
          return true;
        },
      },
    });
    expect(code).toBe(EXIT_OK);
    expect(stderr).toBe("");
    const parsed = JSON.parse(stdout) as { ok: boolean; summary: { counts: { blocks: number } } };
    expect(parsed.ok).toBe(true);
    expect(parsed.summary.counts.blocks).toBe(2);
  });

  test("dist/bin.js has node shebang and executable mode, and strict validate rejects envelopes", async () => {
    const binText = await readFile(CLI_BIN, "utf8");
    expect(binText.startsWith("#!/usr/bin/env node\n")).toBe(true);
    const info = await stat(CLI_BIN);
    expect((info.mode & 0o111) !== 0).toBe(true);

    const datasetJson = makeSampleDatasetJson();
    const valRes = await execCli(["validate", "-"], datasetJson);
    expect(valRes.code).toBe(0);
    // Feeding a ValidationResult envelope back into strict validate must fail with exit 1
    const doubleVal = await execCli(["validate", "-"], valRes.stdout);
    expect(doubleVal.code).toBe(1);

    // Using --pass-through emits raw canonical 0.1.0 JSON accepted by validate
    const passThrough = await execCli(["validate", "--pass-through", "-"], datasetJson);
    expect(passThrough.code).toBe(0);
    const revalidated = await execCli(["validate", "-"], passThrough.stdout);
    expect(revalidated.code).toBe(0);
  });

  test("render micro --block, dotplot --one-best-hit, and compact reference fixture conversion work end-to-end", async () => {
    const datasetJson = makeSampleDatasetJson();
    const dataset = JSON.parse(datasetJson) as SyntenyDataset;
    const blockId = dataset.blocks[0]!.id;

    const microByBlock = await execCli(["render", "micro", "-", "--block", blockId], datasetJson);
    expect(microByBlock.code).toBe(0);
    assertPureVectorSvg(microByBlock.stdout);

    const multiHitJson = makeMultiHitScoredDatasetJson();
    const allHits = await execCli(["render", "dotplot", "-"], multiHitJson);
    expect(allHits.code).toBe(0);
    expect(allHits.stdout.match(/<circle\b/g)).toHaveLength(5);
    const obhDotplot = await execCli(
      [
        "render",
        "dotplot",
        "-",
        "--one-best-hit",
        "--score-definition",
        "bitscore",
        "--ties",
        "canonical-first",
      ],
      multiHitJson,
    );
    expect(obhDotplot.code).toBe(0);
    assertPureVectorSvg(obhDotplot.stdout);
    expect(obhDotplot.stdout.match(/<circle\b/g)).toHaveLength(3);

    const compactDir = join(REPO_ROOT, "fixtures/reference/compact/inputs");
    const convCompact = await execCli([
      "convert",
      "--query-bed",
      join(compactDir, "query.bed"),
      "--subject-bed",
      join(compactDir, "subject.bed"),
      "--seed",
      join(compactDir, "seed.anchors"),
      "--lifted",
      join(compactDir, "lifted.anchors"),
      "--dataset-id",
      "compact-cli-check",
    ]);
    expect(convCompact.code).toBe(0);
    const renderCompact = await execCli(["render", "circular", "-"], convCompact.stdout);
    expect(renderCompact.code).toBe(0);
    assertPureVectorSvg(renderCompact.stdout);
  });

  test("rejects conflicting or orphaned flags in render micro, render dotplot, and removed --mapping-evidence in convert with exit code 2", async () => {
    const datasetJson = makeSampleDatasetJson();
    const dataset = JSON.parse(datasetJson) as SyntenyDataset;
    const blockId = dataset.blocks[0]!.id;

    // 1. render micro: --block combined with --query-* or --query-assembly
    const blockAndQuery = await execCli(
      [
        "render",
        "micro",
        "-",
        "--block",
        blockId,
        "--query-seq",
        "qChr1",
        "--query-start",
        "0",
        "--query-end",
        "300",
      ],
      datasetJson,
    );
    expect(blockAndQuery.code).toBe(2);
    expect(blockAndQuery.stdout).toBe("");

    const blockAndQueryAsm = await execCli(
      ["render", "micro", "-", "--block", blockId, "--query-assembly", "asmQ"],
      datasetJson,
    );
    expect(blockAndQueryAsm.code).toBe(2);
    expect(blockAndQueryAsm.stdout).toBe("");

    // 2. render micro: orphaned one-best-hit flags without --score-definition
    for (const extra of [
      ["--direction", "higher-is-better"],
      ["--source", "src1"],
      ["--missing-score", "exclude"],
      ["--ties", "canonical-first"],
    ]) {
      const orphanedMicro = await execCli(
        ["render", "micro", "-", "--block", blockId, ...extra],
        datasetJson,
      );
      expect(orphanedMicro.code, `micro extra=${extra.join(" ")}`).toBe(2);
      expect(orphanedMicro.stdout).toBe("");
    }

    // 3. render dotplot: orphaned one-best-hit flags without --one-best-hit
    for (const extra of [
      ["--direction", "higher-is-better"],
      ["--missing-score", "exclude"],
      ["--ties", "canonical-first"],
    ]) {
      const orphanedDotplot = await execCli(["render", "dotplot", "-", ...extra], datasetJson);
      expect(orphanedDotplot.code, `dotplot extra=${extra.join(" ")}`).toBe(2);
      expect(orphanedDotplot.stdout).toBe("");
    }

    // 4. convert: --mapping-evidence is removed and rejected as unknown flag (exit code 2)
    const compactDir = join(REPO_ROOT, "fixtures/reference/compact/inputs");
    const removedFlag = await execCli([
      "convert",
      "--query-bed",
      join(compactDir, "query.bed"),
      "--subject-bed",
      join(compactDir, "subject.bed"),
      "--seed",
      join(compactDir, "seed.anchors"),
      "--mapping-evidence",
      join(compactDir, "seed.anchors"),
    ]);
    expect(removedFlag.code).toBe(2);
    expect(removedFlag.stdout).toBe("");
  });
});

function assertStandaloneHtml(html: string, expectedView: string): Record<string, unknown> {
  expect(html.startsWith("<!DOCTYPE html>\n")).toBe(true);
  expect(html).toContain("SynVistaBrowser");
  expect(html).toContain('role="alert"');
  expect(html).toContain("Save SVG");
  expect(html).toContain("Save PNG");
  expect(html).not.toMatch(/<script[^>]+src=/i);
  expect(html).not.toMatch(/<link[^>]+href=/i);
  const match = /<script id="synvista-payload" type="application\/json">([\s\S]*?)<\/script>/.exec(
    html,
  );
  expect(match).not.toBeNull();
  const payload = JSON.parse(match![1]!) as Record<string, unknown>;
  expect(payload.view).toBe(expectedView);
  return payload;
}

describe("@axonflux/synvista-cli — render --format html (all 6 views), receipts, flags, and XSS safety", () => {
  test("renders all 6 views as standalone interactive HTML on stdout", async () => {
    const datasetJson = makeSampleDatasetJson();
    const cases: Array<{ view: string; args: string[] }> = [
      {
        view: "parallel",
        args: ["render", "parallel", "-", "--format", "html", "--width", "820", "--height", "420"],
      },
      {
        view: "circular",
        args: [
          "render",
          "circular",
          "-",
          "--format",
          "html",
          "--allocation",
          "half-circle",
          "--backend",
          "canvas",
        ],
      },
      {
        view: "density",
        args: [
          "render",
          "density",
          "-",
          "--format",
          "html",
          "--side",
          "query",
          "--metric",
          "anchor-count",
        ],
      },
      {
        // Micro HTML auto-derives queryRegion when omitted
        view: "micro",
        args: ["render", "micro", "-", "--format", "html"],
      },
      {
        view: "dotplot",
        args: ["render", "dotplot", "-", "--format", "html", "--color-by", "orientation"],
      },
      {
        // Linked defaults to html without needing --format html
        view: "linked",
        args: [
          "render",
          "linked",
          "-",
          "--metric",
          "anchor-count",
          "--style",
          "heatmap",
          "--binning",
          "auto",
        ],
      },
    ];

    for (const c of cases) {
      const res = await execCli(c.args, datasetJson);
      expect(res.code, `view=${c.view} stderr=${res.stderr}`).toBe(0);
      expect(res.stderr).toBe("");
      const payload = assertStandaloneHtml(res.stdout, c.view);
      if (c.view === "circular") {
        expect(payload.backend).toBe("canvas");
      }
      if (c.view === "parallel" || c.view === "circular") {
        expect(res.stdout).toContain('data-action="layout"');
      }
      if (c.view === "linked") {
        expect(res.stdout).toContain("synvista-chart-macro");
        expect(res.stdout).toContain("synvista-chart-density");
        expect(res.stdout).toContain("synvista-chart-micro");
        expect(res.stdout).toContain("Clear brush");
      }
    }
  });

  test("render --format html --out writes HTML file and prints SHA-256 RenderReceipt JSON", async () => {
    const dir = await makeTempDir();
    const datasetJson = makeSampleDatasetJson();
    const dataset = JSON.parse(datasetJson) as SyntenyDataset;
    const blockId = dataset.blocks[0]!.id;
    const outPath = join(dir, "linked.html");

    const res = await execCli(
      [
        "render",
        "linked",
        "-",
        "--selected-block",
        blockId,
        "--backend",
        "canvas",
        "--out",
        outPath,
      ],
      datasetJson,
    );
    expect(res.code, res.stderr).toBe(0);
    expect(res.stderr).toBe("");

    const receipt = JSON.parse(res.stdout) as {
      ok: boolean;
      format: string;
      path: string;
      bytes: number;
      sha256: string;
      view: string;
      width: number;
      height: number;
      warnings: unknown[];
    };
    expect(receipt.ok).toBe(true);
    expect(receipt.format).toBe("html");
    expect(receipt.path).toBe(outPath);
    expect(receipt.view).toBe("linked");
    expect(Array.isArray(receipt.warnings)).toBe(true);

    const html = await readFile(outPath, "utf8");
    expect(receipt.bytes).toBe(Buffer.byteLength(html, "utf8"));
    expect(receipt.sha256).toBe(sha256Hex(html));
    const payload = assertStandaloneHtml(html, "linked");
    expect(payload.backend).toBe("canvas");
    expect((payload.options as Record<string, unknown>).selectedBlockId).toBe(blockId);
  });

  test("rejects linked --format svg, invalid --format/--backend, --backend with svg, and unknown --selected-block", async () => {
    const datasetJson = makeSampleDatasetJson();

    const linkedSvg = await execCli(["render", "linked", "-", "--format", "svg"], datasetJson);
    expect(linkedSvg.code).toBe(2);
    expect(linkedSvg.stdout).toBe("");

    const badFormat = await execCli(["render", "parallel", "-", "--format", "pdf"], datasetJson);
    expect(badFormat.code).toBe(2);
    expect(badFormat.stdout).toBe("");

    const badBackend = await execCli(
      ["render", "parallel", "-", "--format", "html", "--backend", "webgpu"],
      datasetJson,
    );
    expect(badBackend.code).toBe(2);
    expect(badBackend.stdout).toBe("");

    const backendOnSvg = await execCli(
      ["render", "parallel", "-", "--format", "svg", "--backend", "canvas"],
      datasetJson,
    );
    expect(backendOnSvg.code).toBe(2);
    expect(backendOnSvg.stdout).toBe("");

    const missingBlock = await execCli(
      ["render", "linked", "-", "--selected-block", "no-such-block"],
      datasetJson,
    );
    expect(missingBlock.code).toBe(1);
    expect(missingBlock.stdout).toBe("");
  });

  test("escapes XSS payloads in title, description, and dataset feature labels", async () => {
    const xss = "</script><script>alert(1)</script>";
    const base = JSON.parse(makeSampleDatasetJson()) as SyntenyDataset;
    const poisoned = {
      ...base,
      features: base.features.map((f, idx) => (idx === 0 ? { ...f, label: xss } : f)),
    };

    const res = await execCli(
      [
        "render",
        "parallel",
        "-",
        "--format",
        "html",
        "--title",
        xss,
        "--description",
        `Desc ${xss} & "quotes"`,
      ],
      JSON.stringify(poisoned),
    );
    expect(res.code, res.stderr).toBe(0);
    const html = res.stdout;
    expect(html).not.toContain(xss);
    expect(html).toContain("&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
    const payload = assertStandaloneHtml(html, "parallel");
    expect(payload.title).toBe(xss);
    const embeddedDataset = payload.dataset as SyntenyDataset;
    expect(embeddedDataset.features[0]?.label).toBe(xss);
  });

  test("supports --no-controls and --show-summary on HTML views and rejects them on SVG", async () => {
    const datasetJson = makeSampleDatasetJson();

    const pHtml = await execCli(
      ["render", "parallel", "-", "--format", "html", "--no-controls", "--show-summary"],
      datasetJson,
    );
    expect(pHtml.code, pHtml.stderr).toBe(0);
    const pPayload = assertStandaloneHtml(pHtml.stdout, "parallel");
    expect(pPayload.options).toMatchObject({ showControls: false, showSummary: true });

    const lHtml = await execCli(
      ["render", "linked", "-", "--no-controls", "--show-summary"],
      datasetJson,
    );
    expect(lHtml.code, lHtml.stderr).toBe(0);
    const lPayload = assertStandaloneHtml(lHtml.stdout, "linked");
    expect(lPayload.options).toMatchObject({ showControls: false, showSummary: true });

    const badSvgControls = await execCli(["render", "parallel", "-", "--no-controls"], datasetJson);
    expect(badSvgControls.code).toBe(2);
    expect(badSvgControls.stdout).toBe("");

    const badSvgSummary = await execCli(["render", "parallel", "-", "--show-summary"], datasetJson);
    expect(badSvgSummary.code).toBe(2);
    expect(badSvgSummary.stdout).toBe("");
  });
});

describe("@axonflux/synvista-cli — example (list, path, copy)", () => {
  test("lists, resolves, and copies all 6 bundled examples with overwrite protection", async () => {
    const listed = await execCli(["example", "list"]);
    expect(listed.code, listed.stderr).toBe(0);
    const parsedList = JSON.parse(listed.stdout) as {
      ok: boolean;
      command: string;
      examples: Array<{ name: string; bytes: number; path: string }>;
    };
    expect(parsedList.ok).toBe(true);
    expect(parsedList.command).toBe("example");
    expect(parsedList.examples.map((e) => e.name)).toEqual([
      "mixed-orientations.json",
      "declared-vs-contained.json",
      "linked-inversion.json",
      "mcscan-query.bed",
      "mcscan-subject.bed",
      "mcscan-seed.anchors",
    ]);
    for (const entry of parsedList.examples) {
      expect(entry.bytes).toBeGreaterThan(0);
    }

    const resolved = await execCli(["example", "path", "mixed-orientations.json"]);
    expect(resolved.code, resolved.stderr).toBe(0);
    expect(resolved.stdout.trim()).toMatch(/mixed-orientations\.json$/);

    const validated = await execCli(["validate", resolved.stdout.trim(), "--summary-only"]);
    expect(validated.code, validated.stderr).toBe(0);
    expect(JSON.parse(validated.stdout).ok).toBe(true);

    const dir = await makeTempDir();
    const outDir = join(dir, "examples-out");
    const copied = await execCli(["example", "copy", outDir]);
    expect(copied.code, copied.stderr).toBe(0);
    const copyReceipt = JSON.parse(copied.stdout) as {
      ok: boolean;
      files: Array<{ name: string; path: string; bytes: number; sha256: string }>;
    };
    expect(copyReceipt.ok).toBe(true);
    expect(copyReceipt.files).toHaveLength(6);

    const blocked = await execCli(["example", "copy", outDir]);
    expect(blocked.code).toBe(2);
    expect(blocked.stdout).toBe("");

    const forced = await execCli([
      "example",
      "copy",
      outDir,
      "--file",
      "mixed-orientations.json",
      "--force",
    ]);
    expect(forced.code, forced.stderr).toBe(0);
    expect(JSON.parse(forced.stdout).files).toHaveLength(1);

    const unknown = await execCli(["example", "path", "does-not-exist.json"]);
    expect(unknown.code).toBe(2);
    expect(unknown.stdout).toBe("");
  });
});
