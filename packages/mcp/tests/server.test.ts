import { createHash } from "node:crypto";
import { readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import { DatasetCache } from "../src/cache.js";
import { createFilesystemPolicy } from "../src/security.js";
import {
  connectInMemoryMcp,
  createScoredCanonicalDataset,
  createTempWorkspace,
  loadCompactFixtureDataset,
  parseErrorPayload,
} from "./helpers.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("@axonflux/synvista-mcp Slice 1: tool discovery, load_dataset, validate_dataset, summarize_dataset", () => {
  test("publishes all 13 tools with explicit inputSchema, outputSchema, and annotations", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const { tools } = await conn.client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "convert_mcscan",
      "fetch_app_dataset",
      "list_blocks",
      "load_dataset",
      "lookup_feature",
      "reduce_one_best_hit",
      "render_html",
      "render_svg",
      "select_block",
      "select_regions",
      "show_plot",
      "summarize_dataset",
      "validate_dataset",
    ]);

    for (const tool of tools) {
      expect(tool.inputSchema).toBeDefined();
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.outputSchema).toBeDefined();
      expect(tool.outputSchema?.type).toBe("object");
      expect(tool.annotations).toBeDefined();
      expect(tool.annotations?.openWorldHint).toBe(false);
      expect(typeof tool.annotations?.readOnlyHint).toBe("boolean");
      expect(typeof tool.annotations?.idempotentHint).toBe("boolean");
      expect(tool.annotations?.destructiveHint).toBe(false);
    }
  });

  test("load_dataset, validate_dataset, and summarize_dataset work across datasetPath and datasetRef", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson("dataset.json", createScoredCanonicalDataset());
    const invalidPath = await ws.writeJson("invalid.json", { schemaVersion: "0.1.0" });

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const loadRes = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath },
    });
    expect(loadRes.isError, JSON.stringify(loadRes.content)).not.toBe(true);
    const loadData = loadRes.structuredContent as Record<string, unknown>;
    expect(loadData.schemaVersion).toBe("0.1.0");
    expect(loadData.cacheHit).toBe(false);
    const datasetRef = loadData.datasetRef as {
      refId: string;
      datasetId: string;
      revision: string;
      fingerprint: string;
    };
    expect(datasetRef.refId).toMatch(/^ds_/);
    expect(datasetRef.datasetId).toBe("mcp-scored-test");
    expect(datasetRef.revision).toBe("rev-1");
    expect(datasetRef.fingerprint).toMatch(/^[0-9a-f]{64}$/);

    const sumByRef = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef: datasetRef.refId },
    });
    expect(sumByRef.isError).not.toBe(true);
    const sumData = sumByRef.structuredContent as {
      cacheHit: boolean;
      datasetRef: { refId: string };
      summary: { counts: { blocks: number; features: number; pairs: number } };
    };
    expect(sumData.cacheHit).toBe(true);
    expect(sumData.datasetRef.refId).toBe(datasetRef.refId);
    expect(sumData.summary.counts.blocks).toBe(3);
    expect(sumData.summary.counts.features).toBe(15);
    expect(sumData.summary.counts.pairs).toBe(9);

    const sumByObj = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef },
    });
    expect(sumByObj.isError).not.toBe(true);
    expect((sumByObj.structuredContent as { cacheHit: boolean }).cacheHit).toBe(true);

    const sumByPath = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetPath },
    });
    expect(sumByPath.isError).not.toBe(true);
    expect((sumByPath.structuredContent as { cacheHit: boolean }).cacheHit).toBe(true);

    const valOk = await conn.client.callTool({
      name: "validate_dataset",
      arguments: { datasetPath },
    });
    expect(valOk.isError).not.toBe(true);
    expect((valOk.structuredContent as { valid: boolean }).valid).toBe(true);

    const valBad = await conn.client.callTool({
      name: "validate_dataset",
      arguments: { datasetPath: invalidPath },
    });
    expect(valBad.isError).not.toBe(true);
    const valBadData = valBad.structuredContent as {
      valid: boolean;
      diagnostics: Array<{ code: string; severity: string }>;
    };
    expect(valBadData.valid).toBe(false);
    expect(valBadData.diagnostics.length).toBeGreaterThan(0);
  });
});

describe("@axonflux/synvista-mcp Slice 2: bounded LRU cache and automatic file-change invalidation", () => {
  test("invalidates cached datasetPath and stale datasetRef when underlying file changes or is removed", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson(
      "mutable.json",
      createScoredCanonicalDataset({ revision: "rev-1", blockCount: 2 }),
    );

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const firstLoad = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath },
    });
    expect(firstLoad.isError).not.toBe(true);
    const ref1 = (
      firstLoad.structuredContent as { datasetRef: { refId: string; revision: string } }
    ).datasetRef;
    expect(ref1.revision).toBe("rev-1");

    // Second call via datasetPath hits cache
    const cachedSum = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetPath },
    });
    expect((cachedSum.structuredContent as { cacheHit: boolean }).cacheHit).toBe(true);

    // Mutate file on disk
    await writeFile(
      datasetPath,
      JSON.stringify(createScoredCanonicalDataset({ revision: "rev-2", blockCount: 4 })),
      "utf8",
    );

    // Old datasetRef is automatically invalidated on use
    const staleRes = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef: ref1.refId },
    });
    expect(staleRes.isError).toBe(true);
    expect(parseErrorPayload(staleRes).error.code).toBe("stale-dataset-ref");
    expect(conn.handle.getCacheStats().invalidations).toBe(1);

    // Querying via datasetPath reloads fresh content transparently
    const freshSum = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetPath },
    });
    expect(freshSum.isError).not.toBe(true);
    const freshData = freshSum.structuredContent as {
      cacheHit: boolean;
      datasetRef: { refId: string; revision: string };
      summary: { counts: { blocks: number } };
    };
    expect(freshData.cacheHit).toBe(false);
    expect(freshData.datasetRef.refId).not.toBe(ref1.refId);
    expect(freshData.datasetRef.revision).toBe("rev-2");
    expect(freshData.summary.counts.blocks).toBe(4);

    // Mutating file again and calling via datasetPath directly also invalidates & reloads
    await writeFile(
      datasetPath,
      JSON.stringify(createScoredCanonicalDataset({ revision: "rev-3", blockCount: 5 })),
      "utf8",
    );
    const rev3Sum = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetPath },
    });
    expect(rev3Sum.isError).not.toBe(true);
    const rev3Data = rev3Sum.structuredContent as {
      cacheHit: boolean;
      datasetRef: { refId: string; revision: string };
      summary: { counts: { blocks: number } };
    };
    expect(rev3Data.cacheHit).toBe(false);
    expect(rev3Data.datasetRef.revision).toBe("rev-3");
    expect(rev3Data.summary.counts.blocks).toBe(5);
    expect(conn.handle.getCacheStats().invalidations).toBe(2);

    // Removing file invalidates cached datasetRef
    await rm(datasetPath);
    const deletedRefRes = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef: rev3Data.datasetRef.refId },
    });
    expect(deletedRefRes.isError).toBe(true);
    expect(parseErrorPayload(deletedRefRes).error.code).toBe("stale-dataset-ref");
  });

  test("an in-flight ref check cannot resurrect an evicted entry", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const policy = createFilesystemPolicy({ allowRoots: [ws.dir] });
    const cache = new DatasetCache(1);
    const path = await ws.writeJson("a.json", createScoredCanonicalDataset());
    const a = await cache.resolveFromFile(policy, path);
    if (!a.ok) throw new Error(a.message);

    const pending = cache.resolveFromRef(policy, a.entry.datasetRef);
    const b = cache.putMcscanDataset(a.entry.prepared, a.entry.dataset, [], "b");
    expect(await pending).toMatchObject({ ok: false, code: "unknown-dataset-ref" });
    expect(cache.getStats()).toMatchObject({ size: 1, hits: 0, evictions: 1, invalidations: 0 });
    expect(await cache.resolveFromRef(policy, a.entry.datasetRef)).toMatchObject({ ok: false });
    expect(await cache.resolveFromRef(policy, b.entry.datasetRef)).toMatchObject({ ok: true });
  });

  test("enforces bounded LRU eviction order (maxCacheEntries: 2)", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const p1 = await ws.writeJson("d1.json", createScoredCanonicalDataset({ datasetId: "d1" }));
    const p2 = await ws.writeJson("d2.json", createScoredCanonicalDataset({ datasetId: "d2" }));
    const p3 = await ws.writeJson("d3.json", createScoredCanonicalDataset({ datasetId: "d3" }));

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir], maxCacheEntries: 2 });
    cleanups.push(conn.close);

    const r1 = (
      (await conn.client.callTool({ name: "load_dataset", arguments: { datasetPath: p1 } }))
        .structuredContent as { datasetRef: { refId: string } }
    ).datasetRef.refId;
    const r2 = (
      (await conn.client.callTool({ name: "load_dataset", arguments: { datasetPath: p2 } }))
        .structuredContent as { datasetRef: { refId: string } }
    ).datasetRef.refId;

    // Touch r1 so r2 becomes least-recently-used
    const touch1 = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef: r1 },
    });
    expect(touch1.isError).not.toBe(true);

    // Loading d3 evicts r2, keeping r1 and r3
    const r3 = (
      (await conn.client.callTool({ name: "load_dataset", arguments: { datasetPath: p3 } }))
        .structuredContent as { datasetRef: { refId: string } }
    ).datasetRef.refId;

    const stats = conn.handle.getCacheStats();
    expect(stats.size).toBe(2);
    expect(stats.evictions).toBe(1);

    const checkR1 = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef: r1 },
    });
    expect(checkR1.isError).not.toBe(true);

    const checkR3 = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef: r3 },
    });
    expect(checkR3.isError).not.toBe(true);

    const checkR2 = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef: r2 },
    });
    expect(checkR2.isError).toBe(true);
    expect(parseErrorPayload(checkR2).error.code).toBe("unknown-dataset-ref");
  });

  test("rejects missing or ambiguous datasetPath + datasetRef inputs", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson("d.json", createScoredCanonicalDataset());

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const neither = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: {},
    });
    expect(neither.isError).toBe(true);
    expect(parseErrorPayload(neither).error.code).toBe("invalid-input");

    const both = await conn.client.callTool({
      name: "summarize_dataset",
      arguments: { datasetPath, datasetRef: "ds_fake" },
    });
    expect(both.isError).toBe(true);
    expect(parseErrorPayload(both).error.code).toBe("invalid-input");
  });
});

describe("@axonflux/synvista-mcp Slice 3: list_blocks, lookup_feature, select_block, select_regions, reduce_one_best_hit", () => {
  test("list_blocks supports filtering and bounded pagination", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson(
      "blocks.json",
      createScoredCanonicalDataset({ blockCount: 6 }),
    );
    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const page1 = await conn.client.callTool({
      name: "list_blocks",
      arguments: { datasetPath, limit: 2, offset: 0 },
    });
    expect(page1.isError).not.toBe(true);
    const p1Data = page1.structuredContent as {
      blocks: Array<{ id: string }>;
      limit: number;
      offset: number;
      totalCount: number;
      truncated: boolean;
    };
    expect(p1Data.blocks.map((b) => b.id)).toEqual(["block_0", "block_1"]);
    expect(p1Data.limit).toBe(2);
    expect(p1Data.offset).toBe(0);
    expect(p1Data.totalCount).toBe(6);
    expect(p1Data.truncated).toBe(true);

    const pageLast = await conn.client.callTool({
      name: "list_blocks",
      arguments: { datasetPath, limit: 2, offset: 4 },
    });
    const pLastData = pageLast.structuredContent as {
      blocks: Array<{ id: string }>;
      truncated: boolean;
    };
    expect(pLastData.blocks.map((b) => b.id)).toEqual(["block_4", "block_5"]);
    expect(pLastData.truncated).toBe(false);

    const revOnly = await conn.client.callTool({
      name: "list_blocks",
      arguments: { datasetPath, orientation: "reverse" },
    });
    const revData = revOnly.structuredContent as {
      blocks: Array<{ id: string; orientation: string }>;
      totalCount: number;
    };
    expect(revData.totalCount).toBe(3);
    expect(revData.blocks.every((b) => b.orientation === "reverse")).toBe(true);

    // Enforces max limit (1000)
    const overMax = await conn.client.callTool({
      name: "list_blocks",
      arguments: { datasetPath, limit: 1001 },
    });
    expect(overMax.isError).toBe(true);
  });

  test("lookup_feature, select_block, select_regions, and reduce_one_best_hit return bounded structuredContent", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson(
      "scored.json",
      createScoredCanonicalDataset({ blockCount: 3 }),
    );
    const compactPath = await ws.writeJson(
      "compact.json",
      await loadCompactFixtureDataset("scores-overlap", "unfiltered"),
    );

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    // lookup_feature hit + miss
    const featHit = await conn.client.callTool({
      name: "lookup_feature",
      arguments: { datasetPath, annotationSetId: "ann-q", featureId: "q_0_1" },
    });
    expect(featHit.isError).not.toBe(true);
    expect(
      (featHit.structuredContent as { feature: { id: string; start: number } }).feature,
    ).toMatchObject({
      id: "q_0_1",
      start: 0,
    });

    const featMiss = await conn.client.callTool({
      name: "lookup_feature",
      arguments: { datasetPath, annotationSetId: "ann-q", featureId: "does_not_exist" },
    });
    expect(featMiss.isError).toBe(true);
    expect(parseErrorPayload(featMiss).error.code).toBe("unresolved-reference");
    expect(parseErrorPayload(featMiss).error.message).toMatch(/annotationSetId.*featureId/);

    // select_block paginated + summaryOnly + missing
    const selBlock = await conn.client.callTool({
      name: "select_block",
      arguments: { datasetPath, blockId: "block_0", limit: 2, offset: 0 },
    });
    expect(selBlock.isError).not.toBe(true);
    const sbData = selBlock.structuredContent as {
      counts: { pairs: number; memberships: number };
      pairs: Array<{ id: string }>;
      totalCount: number;
      truncated: boolean;
    };
    expect(sbData.counts.pairs).toBe(3);
    expect(sbData.pairs).toHaveLength(2);
    expect(sbData.totalCount).toBe(3);
    expect(sbData.truncated).toBe(true);

    const selBlockSummary = await conn.client.callTool({
      name: "select_block",
      arguments: { datasetPath, blockId: "block_0", summaryOnly: true },
    });
    expect(selBlockSummary.isError).not.toBe(true);
    expect(
      selBlockSummary.structuredContent as { pairs: unknown[]; truncated: boolean },
    ).toMatchObject({
      pairs: [],
      truncated: true,
    });

    const selBlockMiss = await conn.client.callTool({
      name: "select_block",
      arguments: { datasetPath, blockId: "missing_block" },
    });
    expect(selBlockMiss.isError).toBe(true);
    expect(parseErrorPayload(selBlockMiss).error.message).toMatch(/blockId.*list/i);

    // select_regions contained vs overlap on compact fixture
    const regContained = await conn.client.callTool({
      name: "select_regions",
      arguments: {
        datasetPath: compactPath,
        query: { sequence: { assemblyId: "fixture-query", sequenceId: "Q1" }, start: 0, end: 20 },
        subject: {
          sequence: { assemblyId: "fixture-subject", sequenceId: "S1" },
          start: 0,
          end: 40,
        },
        queryMode: "contained",
        subjectMode: "contained",
        limit: 2,
      },
    });
    expect(regContained.isError).not.toBe(true);
    const rcData = regContained.structuredContent as {
      counts: { queryFeatures: number; pairs: number };
      pairs: unknown[];
      truncated: boolean;
    };
    expect(rcData.counts.queryFeatures).toBe(2);
    expect(rcData.counts.pairs).toBe(4);
    expect(rcData.pairs).toHaveLength(2);
    expect(rcData.truncated).toBe(true);

    const regOverlap = await conn.client.callTool({
      name: "select_regions",
      arguments: {
        datasetPath: compactPath,
        query: { sequence: { assemblyId: "fixture-query", sequenceId: "Q1" }, start: 0, end: 20 },
        subject: {
          sequence: { assemblyId: "fixture-subject", sequenceId: "S1" },
          start: 0,
          end: 40,
        },
        queryMode: "overlap",
        subjectMode: "overlap",
      },
    });
    expect(regOverlap.isError).not.toBe(true);
    expect(
      (regOverlap.structuredContent as { counts: { queryFeatures: number } }).counts.queryFeatures,
    ).toBe(3);

    // reduce_one_best_hit
    const red = await conn.client.callTool({
      name: "reduce_one_best_hit",
      arguments: {
        datasetPath,
        scoreDefinitionId: "bitscore",
        includeDroppedPairIds: true,
        limit: 3,
      },
    });
    expect(red.isError).not.toBe(true);
    const redData = red.structuredContent as {
      counts: { inputPairs: number; retainedPairs: number; droppedPairs: number };
      retainedPairIds: string[];
      droppedPairIds: string[];
      totalCount: number;
      truncated: boolean;
    };
    expect(redData.counts.inputPairs).toBe(9);
    expect(redData.counts.retainedPairs).toBe(6);
    expect(redData.counts.droppedPairs).toBe(3);
    expect(redData.retainedPairIds).toHaveLength(3);
    expect(redData.droppedPairIds).toHaveLength(3);
    expect(redData.totalCount).toBe(6);
    expect(redData.truncated).toBe(true);
  });
});

describe("@axonflux/synvista-mcp Slice 4: convert_mcscan end-to-end", () => {
  test.each(["query", "subject", "seed", "qSizes", "sSizes", "lifted", "evidence"] as const)(
    "rechecks %s on concurrent reads of a converted ref and invalidates it once",
    async (changed) => {
      const ws = await createTempWorkspace();
      cleanups.push(ws.cleanup);
      const files = {
        query: await ws.writeText("q.bed", "Q\t0\t10\tq1\nQ\t20\t30\tq2\n"),
        subject: await ws.writeText("s.bed", "S\t0\t10\ts1\nS\t20\t30\ts2\n"),
        seed: await ws.writeText("seed.anchors", "###\nq1\ts1\t100\nq2\ts2\t90\n"),
        qSizes: await ws.writeText("q.sizes", "Q\t100\n"),
        sSizes: await ws.writeText("s.sizes", "S\t100\n"),
        lifted: await ws.writeText("lifted.anchors", "###\nq1\ts1\t100\n"),
        evidence: await ws.writeText("evidence.txt", "supported\n"),
      };
      const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
      cleanups.push(conn.close);
      const converted = await conn.client.callTool({
        name: "convert_mcscan",
        arguments: {
          datasetId: "mutable",
          queryAssemblyId: "Q",
          subjectAssemblyId: "S",
          queryBedPath: files.query,
          subjectBedPath: files.subject,
          seedAnchorsPath: files.seed,
          queryChromSizesPath: files.qSizes,
          subjectChromSizesPath: files.sSizes,
          liftedAnchorsPaths: [files.lifted],
          mappingEvidencePath: files.evidence,
        },
      });
      expect(converted.isError, JSON.stringify(converted.content)).not.toBe(true);
      const { datasetRef } = converted.structuredContent as { datasetRef: { refId: string } };
      const query = () => conn.client.callTool({ name: "list_blocks", arguments: { datasetRef } });
      for (const result of await Promise.all([query(), query()])) {
        expect(result.structuredContent).toMatchObject({ datasetRef, cacheHit: true });
      }
      if (changed === "seed") await rm(files.seed);
      else await writeFile(files[changed], "changed\n");
      const stale = await Promise.all([query(), query()]);
      for (const result of stale) expect(result.isError).toBe(true);
      expect(stale.map((r) => parseErrorPayload(r).error.code).sort()).toEqual([
        "stale-dataset-ref",
        "unknown-dataset-ref",
      ]);
      expect(conn.handle.getCacheStats()).toMatchObject({ size: 0, hits: 2, invalidations: 1 });
    },
  );

  test("converts MCscan BED + anchors + chrom.sizes with opt-in scoreDefinition, caches datasetRef, and gates outputPath", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const outWs = await createTempWorkspace();
    cleanups.push(outWs.cleanup);

    const qBed = await ws.writeText(
      "query.bed",
      ["chrQ1\t0\t100\tq1\t0\t+", "chrQ1\t200\t300\tq2\t0\t+", "chrQ1\t400\t500\tq3\t0\t-"].join(
        "\n",
      ) + "\n",
    );
    const sBed = await ws.writeText(
      "subject.bed",
      ["chrS1\t0\t120\ts1\t0\t+", "chrS1\t240\t360\ts2\t0\t+", "chrS1\t480\t600\ts3\t0\t-"].join(
        "\n",
      ) + "\n",
    );
    const seed = await ws.writeText(
      "seed.anchors",
      ["###", "q1\ts1\t250", "q2\ts2\t190", "q3\ts3\t140"].join("\n") + "\n",
    );
    const lifted = await ws.writeText(
      "lifted.anchors",
      ["###", "q1\ts1\t250", "q1\ts2\t95L"].join("\n") + "\n",
    );
    const qSizes = await ws.writeText("q.chrom.sizes", "chrQ1\t1000\n");

    const conn = await connectInMemoryMcp({
      allowRoots: [ws.dir, outWs.dir],
      outputDir: outWs.dir,
    });
    cleanups.push(conn.close);

    const convRes = await conn.client.callTool({
      name: "convert_mcscan",
      arguments: {
        datasetId: "mcscan-e2e",
        queryBedPath: qBed,
        subjectBedPath: sBed,
        seedAnchorsPath: seed,
        liftedAnchorsPaths: [lifted],
        queryChromSizesPath: qSizes,
        queryAssemblyId: "Q",
        subjectAssemblyId: "S",
        scoreDefinition: { id: "bitscore", direction: "higher" },
        outputPath: "converted.json",
      },
    });
    expect(convRes.isError, JSON.stringify(convRes.content)).not.toBe(true);
    const convData = convRes.structuredContent as {
      datasetRef: { refId: string; datasetId: string };
      counts: { blocks: number; pairs: number; features: number };
      writtenFile: { path: string; bytes: number; sha256: string };
    };
    expect(convData.datasetRef.datasetId).toBe("mcscan-e2e");
    expect(convData.counts.blocks).toBe(1);
    expect(convData.counts.pairs).toBe(4);
    expect(convData.writtenFile.bytes).toBeGreaterThan(100);

    // Downstream query via returned datasetRef works directly
    const red = await conn.client.callTool({
      name: "reduce_one_best_hit",
      arguments: { datasetRef: convData.datasetRef, scoreDefinitionId: "bitscore" },
    });
    expect(red.isError, JSON.stringify(red.content)).not.toBe(true);
    expect(
      (red.structuredContent as { counts: { retainedPairs: number } }).counts.retainedPairs,
    ).toBe(3);

    // Written JSON file can also be loaded via load_dataset
    const reload = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath: convData.writtenFile.path },
    });
    expect(reload.isError, JSON.stringify(reload.content)).not.toBe(true);
  });
});

describe("@axonflux/synvista-mcp Slice 5: render_svg across all 5 views, inline cap, and disk output", () => {
  test("renders pure vector SVG inline for all 5 views and supports dotplot overflow policy", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson(
      "render.json",
      createScoredCanonicalDataset({ blockCount: 3 }),
    );
    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const views: Array<{
      view: "parallel" | "circular" | "density" | "micro" | "dotplot";
      layoutOptions?: Record<string, unknown>;
      extraArgs?: Record<string, unknown>;
    }> = [
      { view: "parallel" },
      { view: "circular" },
      { view: "density", layoutOptions: { side: "query", metric: "feature-count" } },
      {
        view: "micro",
        layoutOptions: {
          queryRegion: {
            sequence: { assemblyId: "asm-q", sequenceId: "chrQ1" },
            start: 0,
            end: 500,
          },
        },
      },
      { view: "dotplot", extraArgs: { maxVectorPoints: 4, overflowPolicy: "truncate" } },
    ];

    for (const item of views) {
      const res = await conn.client.callTool({
        name: "render_svg",
        arguments: {
          datasetPath,
          view: item.view,
          width: 800,
          height: 400,
          ...(item.layoutOptions ? { layoutOptions: item.layoutOptions } : {}),
          ...(item.extraArgs ?? {}),
        },
      });
      expect(res.isError, `${item.view}: ${JSON.stringify(res.content)}`).not.toBe(true);
      const data = res.structuredContent as {
        mode: string;
        svg: string;
        artifact: {
          path: string | null;
          bytes: number;
          sha256: string;
          view: string;
          width: number;
          height: number;
          dotplot?: { totalPoints: number; emittedPoints: number; truncated: boolean };
        };
      };
      expect(data.mode).toBe("inline");
      expect(data.artifact.path).toBeNull();
      expect(data.artifact.view).toBe(item.view);
      expect(data.svg).toContain("<svg");
      expect(data.svg).toContain("</svg>");
      expect(data.svg.toLowerCase()).not.toContain("<foreignobject");
      const actualBytes = Buffer.byteLength(data.svg, "utf8");
      const actualHash = createHash("sha256").update(data.svg, "utf8").digest("hex");
      expect(data.artifact.bytes).toBe(actualBytes);
      expect(data.artifact.sha256).toBe(actualHash);

      if (item.view === "dotplot") {
        expect(data.artifact.dotplot?.totalPoints).toBe(9);
        expect(data.artifact.dotplot?.emittedPoints).toBe(4);
        expect(data.artifact.dotplot?.truncated).toBe(true);
      }
    }

    // Dotplot overflowPolicy: "error" triggers actionable isError
    const dotErr = await conn.client.callTool({
      name: "render_svg",
      arguments: {
        datasetPath,
        view: "dotplot",
        maxVectorPoints: 2,
        overflowPolicy: "error",
      },
    });
    expect(dotErr.isError).toBe(true);
  });

  test("enforces inline SVG byte cap and allows gated file output with metadata receipt", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const outWs = await createTempWorkspace();
    cleanups.push(outWs.cleanup);
    const datasetPath = await ws.writeJson("cap.json", createScoredCanonicalDataset());

    const conn = await connectInMemoryMcp({
      allowRoots: [ws.dir],
      outputDir: outWs.dir,
      maxInlineSvgBytes: 256,
    });
    cleanups.push(conn.close);

    // Inline exceeds 256-byte cap -> actionable isError
    const tooBig = await conn.client.callTool({
      name: "render_svg",
      arguments: { datasetPath, view: "parallel", width: 800, height: 400 },
    });
    expect(tooBig.isError).toBe(true);
    const err = parseErrorPayload(tooBig).error;
    expect(err.code).toBe("svg-inline-limit-exceeded");
    expect(err.message).toContain("outputPath");

    // Writing to outputPath inside --output-dir succeeds with receipt
    const written = await conn.client.callTool({
      name: "render_svg",
      arguments: {
        datasetPath,
        view: "parallel",
        width: 800,
        height: 400,
        outputPath: "nested/figure.svg",
      },
    });
    expect(written.isError, JSON.stringify(written.content)).not.toBe(true);
    const wData = written.structuredContent as {
      mode: string;
      svg: string | null;
      artifact: { path: string; bytes: number; sha256: string };
    };
    expect(wData.mode).toBe("file");
    expect(wData.svg).toBeNull();
    const diskBytes = await readFile(wData.artifact.path);
    expect(diskBytes.byteLength).toBe(wData.artifact.bytes);
    expect(createHash("sha256").update(diskBytes).digest("hex")).toBe(wData.artifact.sha256);
    expect(diskBytes.toString("utf8")).toContain("<svg");
  });

  test("render_svg respects layoutOptions.width/height fallback, all dataset tools propagate validation diagnostics, and write-enabled tools set destructiveHint=true", async () => {
    const ws = await createTempWorkspace();
    const outWs = await createTempWorkspace();
    cleanups.push(ws.cleanup, outWs.cleanup);

    const datasetPath = await ws.writeJson("valid.json", createScoredCanonicalDataset());
    const invalidPath = await ws.writeJson("invalid.json", { schemaVersion: "0.1.0" });

    // 1. Write-enabled server advertises destructiveHint: true on write-capable tools only
    const writeConn = await connectInMemoryMcp({
      allowRoots: [ws.dir],
      outputDir: outWs.dir,
    });
    cleanups.push(writeConn.close);
    const { tools } = await writeConn.client.listTools();
    expect(tools.find((t) => t.name === "render_svg")?.annotations?.destructiveHint).toBe(true);
    expect(tools.find((t) => t.name === "convert_mcscan")?.annotations?.destructiveHint).toBe(true);
    expect(tools.find((t) => t.name === "load_dataset")?.annotations?.destructiveHint).toBe(false);

    // 2. render_svg falls back to layoutOptions.width / layoutOptions.height when top-level args are omitted
    const fromLayoutOpts = await writeConn.client.callTool({
      name: "render_svg",
      arguments: {
        datasetPath,
        view: "parallel",
        layoutOptions: { width: 777, height: 333 },
      },
    });
    expect(fromLayoutOpts.isError, JSON.stringify(fromLayoutOpts.content)).not.toBe(true);
    const fromLayoutData = fromLayoutOpts.structuredContent as {
      artifact: { width: number; height: number };
    };
    expect(fromLayoutData.artifact.width).toBe(777);
    expect(fromLayoutData.artifact.height).toBe(333);

    // Top-level width/height still takes precedence over layoutOptions
    const topLevelWins = await writeConn.client.callTool({
      name: "render_svg",
      arguments: {
        datasetPath,
        view: "parallel",
        width: 888,
        height: 444,
        layoutOptions: { width: 777, height: 333 },
      },
    });
    expect(topLevelWins.isError, JSON.stringify(topLevelWins.content)).not.toBe(true);
    const topData = topLevelWins.structuredContent as {
      artifact: { width: number; height: number };
    };
    expect(topData.artifact.width).toBe(888);
    expect(topData.artifact.height).toBe(444);

    // 3. All 5 formerly-dropping tools propagate core validation diagnostics on invalid datasetPath
    const toolCalls: Array<{ name: string; arguments: Record<string, unknown> }> = [
      {
        name: "lookup_feature",
        arguments: { datasetPath: invalidPath, annotationSetId: "annQ", featureId: "q1" },
      },
      {
        name: "select_block",
        arguments: { datasetPath: invalidPath, blockId: "blk1" },
      },
      {
        name: "select_regions",
        arguments: {
          datasetPath: invalidPath,
          query: { sequence: { assemblyId: "asmQ", sequenceId: "qChr1" }, start: 0, end: 100 },
          subject: { sequence: { assemblyId: "asmS", sequenceId: "sChr1" }, start: 0, end: 100 },
        },
      },
      {
        name: "reduce_one_best_hit",
        arguments: { datasetPath: invalidPath, scoreDefinitionId: "bitscore" },
      },
      {
        name: "render_svg",
        arguments: { datasetPath: invalidPath, view: "parallel" },
      },
    ];

    for (const call of toolCalls) {
      const res = await writeConn.client.callTool(call);
      expect(res.isError, `expected error for ${call.name}`).toBe(true);
      const contentArr = res.content as Array<{ text: string }>;
      const parsed = JSON.parse(contentArr[0]!.text) as {
        error: { code: string; diagnostics?: unknown[] };
      };
      expect(parsed.error.code).toBe("validation-failed");
      expect(
        Array.isArray(parsed.error.diagnostics) && parsed.error.diagnostics.length > 0,
        `expected non-empty diagnostics for ${call.name}`,
      ).toBe(true);
    }
  });
});

describe("@axonflux/synvista-mcp Slice 8: render_html standalone interactive HTML", () => {
  test("renders from datasetPath, cached datasetRef, convert_mcscan datasetRef, and linked view", async () => {
    const ws = await createTempWorkspace();
    const outDir = await createTempWorkspace();
    cleanups.push(ws.cleanup, outDir.cleanup);

    const dataset = createScoredCanonicalDataset();
    const datasetPath = await ws.writeJson("dataset.json", dataset);
    const qBed = await ws.writeText("q.bed", "chr1\t0\t100\tq1\t0\t+\nchr1\t150\t250\tq2\t0\t+\n");
    const sBed = await ws.writeText("s.bed", "chr1\t0\t100\ts1\t0\t+\nchr1\t150\t250\ts2\t0\t+\n");
    const seed = await ws.writeText("seed.anchors", "###\nq1\ts1\t100\nq2\ts2\t80\n");

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir], outputDir: outDir.dir });
    cleanups.push(conn.close);

    // 1. datasetPath -> parallel HTML
    const fromPath = await conn.client.callTool({
      name: "render_html",
      arguments: {
        datasetPath,
        view: "parallel",
        width: 800,
        height: 450,
        title: "Parallel Interactive",
        outputPath: "parallel.html",
      },
    });
    expect(fromPath.isError, JSON.stringify(fromPath.content)).not.toBe(true);
    const fromPathData = fromPath.structuredContent as {
      datasetRef: { refId: string };
      cacheHit: boolean;
      mode: string;
      artifact: {
        path: string;
        bytes: number;
        sha256: string;
        format: string;
        view: string;
        width: number;
        height: number;
        warnings: unknown[];
      };
    };
    expect(fromPathData.cacheHit).toBe(false);
    expect(fromPathData.mode).toBe("file");
    expect(fromPathData.artifact.format).toBe("html");
    expect(fromPathData.artifact.view).toBe("parallel");
    expect(fromPathData.artifact.width).toBe(800);
    expect(fromPathData.artifact.height).toBe(450);

    const parallelHtml = await readFile(fromPathData.artifact.path, "utf8");
    expect(parallelHtml.startsWith("<!DOCTYPE html>\n")).toBe(true);
    expect(parallelHtml).toContain("SynVistaBrowser");
    expect(parallelHtml).toContain('id="synvista-instructions"');
    expect(parallelHtml).toContain("Hover ribbons to inspect synteny blocks");
    const parallelPayloadMatch =
      /<script id="synvista-payload" type="application\/json">([\s\S]*?)<\/script>/.exec(
        parallelHtml,
      );
    expect(parallelPayloadMatch).not.toBeNull();
    const parallelPayload = JSON.parse(parallelPayloadMatch![1]!) as {
      options: Record<string, unknown>;
    };
    expect(parallelPayload.options.showControls).toBe(false);
    expect(fromPathData.artifact.bytes).toBe(Buffer.byteLength(parallelHtml, "utf8"));
    expect(fromPathData.artifact.sha256).toBe(
      createHash("sha256").update(Buffer.from(parallelHtml, "utf8")).digest("hex"),
    );

    // 2. cached datasetRef -> linked view with selectedBlockId
    const linkedRes = await conn.client.callTool({
      name: "render_html",
      arguments: {
        datasetRef: fromPathData.datasetRef.refId,
        view: "linked",
        backend: "canvas",
        options: { selectedBlockId: dataset.blocks[0]!.id, metric: "anchor-count" },
        outputPath: "linked.html",
      },
    });
    expect(linkedRes.isError, JSON.stringify(linkedRes.content)).not.toBe(true);
    const linkedData = linkedRes.structuredContent as {
      cacheHit: boolean;
      artifact: { path: string; view: string; format: string };
    };
    expect(linkedData.cacheHit).toBe(true);
    expect(linkedData.artifact.view).toBe("linked");
    expect(linkedData.artifact.format).toBe("html");
    const linkedHtml = await readFile(linkedData.artifact.path, "utf8");
    expect(linkedHtml).toContain("synvista-chart-macro");
    expect(linkedHtml).toContain("synvista-chart-density");
    expect(linkedHtml).toContain("synvista-chart-micro");

    // 3. convert_mcscan datasetRef -> micro HTML (auto-derived queryRegion)
    const convRes = await conn.client.callTool({
      name: "convert_mcscan",
      arguments: {
        datasetId: "mcscan-html",
        queryBedPath: qBed,
        subjectBedPath: sBed,
        seedAnchorsPath: seed,
        queryAssemblyId: "Q",
        subjectAssemblyId: "S",
      },
    });
    expect(convRes.isError, JSON.stringify(convRes.content)).not.toBe(true);
    const convRef = (convRes.structuredContent as { datasetRef: { refId: string } }).datasetRef
      .refId;

    const microRes = await conn.client.callTool({
      name: "render_html",
      arguments: {
        datasetRef: convRef,
        view: "micro",
        outputPath: "mcscan-micro.html",
      },
    });
    expect(microRes.isError, JSON.stringify(microRes.content)).not.toBe(true);
    const microPath = (microRes.structuredContent as { artifact: { path: string } }).artifact.path;
    const microHtml = await readFile(microPath, "utf8");
    expect(microHtml).toContain("mcscan-html");

    // 4. invalid selectedBlockId or invalid queryRegion fails cleanly without writing a file
    const badBlockPath = join(outDir.dir, "never-written-block.html");
    const badBlock = await conn.client.callTool({
      name: "render_html",
      arguments: {
        datasetRef: fromPathData.datasetRef.refId,
        view: "linked",
        options: { selectedBlockId: "no-such-block" },
        outputPath: badBlockPath,
      },
    });
    expect(badBlock.isError).toBe(true);
    await expect(readFile(badBlockPath)).rejects.toMatchObject({ code: "ENOENT" });

    const badRegionPath = join(outDir.dir, "never-written-region.html");
    const badRegion = await conn.client.callTool({
      name: "render_html",
      arguments: {
        datasetRef: fromPathData.datasetRef.refId,
        view: "micro",
        options: {
          queryRegion: {
            sequence: { assemblyId: "asmQ", sequenceId: "no-seq" },
            start: 0,
            end: 10,
          },
        },
        outputPath: badRegionPath,
      },
    });
    expect(badRegion.isError).toBe(true);
    await expect(readFile(badRegionPath)).rejects.toMatchObject({ code: "ENOENT" });
  });

  test("enforces write-disabled, overwrite protection, symlink/outside-root guards, and XSS escaping", async () => {
    const ws = await createTempWorkspace();
    const outDir = await createTempWorkspace();
    const outside = await createTempWorkspace();
    cleanups.push(ws.cleanup, outDir.cleanup, outside.cleanup);

    const xss = "</script><script>alert(1)</script>";
    const base = createScoredCanonicalDataset();
    const poisoned = {
      ...base,
      features: base.features.map((f, idx) => (idx === 0 ? { ...f, label: xss } : f)),
    };
    const datasetPath = await ws.writeJson("xss.json", poisoned);

    // 1. Read-only mode -> write-disabled
    const roConn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(roConn.close);
    const { tools: roTools } = await roConn.client.listTools();
    expect(roTools.find((t) => t.name === "render_html")?.annotations?.readOnlyHint).toBe(true);

    const roRes = await roConn.client.callTool({
      name: "render_html",
      arguments: { datasetPath, view: "parallel", outputPath: join(ws.dir, "nope.html") },
    });
    expect(roRes.isError).toBe(true);
    expect(parseErrorPayload(roRes).error.code).toBe("write-disabled");

    // 2. Write-enabled mode -> file-exists / overwrite / symlink / outside-root / XSS
    const rwConn = await connectInMemoryMcp({ allowRoots: [ws.dir], outputDir: outDir.dir });
    cleanups.push(rwConn.close);
    const { tools: rwTools } = await rwConn.client.listTools();
    expect(rwTools.find((t) => t.name === "render_html")?.annotations?.readOnlyHint).toBe(false);

    const first = await rwConn.client.callTool({
      name: "render_html",
      arguments: {
        datasetPath,
        view: "parallel",
        title: xss,
        description: `Desc ${xss}`,
        outputPath: "report.html",
      },
    });
    expect(first.isError, JSON.stringify(first.content)).not.toBe(true);
    const reportPath = (first.structuredContent as { artifact: { path: string } }).artifact.path;
    const html = await readFile(reportPath, "utf8");
    expect(html).not.toContain(xss);
    expect(html).toContain("&lt;/script&gt;&lt;script&gt;alert(1)&lt;/script&gt;");
    const payloadMatch =
      /<script id="synvista-payload" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
    expect(payloadMatch).not.toBeNull();
    const payload = JSON.parse(payloadMatch![1]!) as {
      title: string;
      dataset: { features: Array<{ label?: string }> };
    };
    expect(payload.title).toBe(xss);
    expect(payload.dataset.features[0]?.label).toBe(xss);

    const dup = await rwConn.client.callTool({
      name: "render_html",
      arguments: { datasetPath, view: "parallel", outputPath: "report.html" },
    });
    expect(dup.isError).toBe(true);
    expect(parseErrorPayload(dup).error.code).toBe("file-exists");

    const overwritten = await rwConn.client.callTool({
      name: "render_html",
      arguments: {
        datasetPath,
        view: "dotplot",
        outputPath: "report.html",
        overwrite: true,
      },
    });
    expect(overwritten.isError, JSON.stringify(overwritten.content)).not.toBe(true);

    // Outside root rejected
    const outsideRes = await rwConn.client.callTool({
      name: "render_html",
      arguments: {
        datasetPath,
        view: "parallel",
        outputPath: join(outside.dir, "escape.html"),
      },
    });
    expect(outsideRes.isError).toBe(true);
    expect(parseErrorPayload(outsideRes).error.code).toBe("path-not-allowed");

    // Symlink escape rejected
    const victim = await outside.writeText("victim.html", "KEEP");
    await symlink(victim, join(outDir.dir, "symlink-escape.html"));
    const symRes = await rwConn.client.callTool({
      name: "render_html",
      arguments: {
        datasetPath,
        view: "parallel",
        outputPath: "symlink-escape.html",
        overwrite: true,
      },
    });
    expect(symRes.isError).toBe(true);
    expect(["path-not-allowed", "symlink-not-allowed"]).toContain(
      parseErrorPayload(symRes).error.code,
    );
    expect(await readFile(victim, "utf8")).toBe("KEEP");
  });
});
