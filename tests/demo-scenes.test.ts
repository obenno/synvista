import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { get as httpGet } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { startStaticServer } from "../scripts/check-packed.mjs";
import {
  layoutDotplot,
  prepareDataset,
  reduceOneBestHit,
  selectBlock,
  summarizeDataset,
  validateDataset,
  type PreparedDataset,
} from "@axonflux/synvista-core";
import type {
  BrowserResult,
  ChartEventMap,
  ChartStatus,
  ParallelChart,
  ParallelChartOptions,
  ParallelChartUpdateInput,
} from "@axonflux/synvista-browser";
import {
  DEMO_SCENES,
  createInvalidUpdateProbe,
  createNextRevisionDataset,
  getDemoSceneById,
  getDefaultMicroQueryRegion,
  getPrimaryScoreDefinitionId,
} from "../demo/src/scenes.ts";
import { formatCoreDetailReport, formatVisibleAnchorsReport } from "../demo/src/details.ts";
import { FakeDocument, FakeElement } from "../packages/browser/tests/helpers/fake-dom.ts";

describe("T12 demo scenes and core-resolved detail formatting", () => {
  test("all required demo scenes (Arabidopsis showcase, reference, synthetic, empty, block-only) validate and prepare cleanly", () => {
    const ids = DEMO_SCENES.map((s) => s.id);
    expect(ids).toContain("arabidopsis-synteny");
    expect(ids).toContain("reference-reverse");
    expect(ids).toContain("reference-scores");
    expect(ids).toContain("reference-unknown");
    expect(ids).toContain("synthetic-mixed");
    expect(ids).toContain("empty-no-blocks");
    expect(ids).toContain("block-only");

    for (const scene of DEMO_SCENES) {
      const validated = validateDataset(scene.dataset);
      expect(validated.ok, `Scene ${scene.id} failed validation`).toBe(true);
      const prepared = prepareDataset(scene.dataset);
      expect(prepared.ok, `Scene ${scene.id} failed preparation`).toBe(true);
    }
  });

  test("arabidopsis-synteny scene supports multi-chromosome macro, oneBestHit reduction, density/micro regions, and scored dotplot", () => {
    const scene = getDemoSceneById("arabidopsis-synteny");
    expect(scene).toBeDefined();
    const prepared = prepareDataset(scene!.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const summary = summarizeDataset(prepared.value);
    expect(summary.query.length).toBeGreaterThanOrEqual(3);
    expect(summary.subject.length).toBeGreaterThanOrEqual(3);
    expect(summary.counts.blocks).toBeGreaterThanOrEqual(4);
    expect(summary.counts.features).toBeGreaterThanOrEqual(30);
    expect(summary.orientationCounts.forward).toBeGreaterThanOrEqual(2);
    expect(summary.orientationCounts.reverse).toBeGreaterThanOrEqual(1);
    expect(summary.orientationCounts.unknown).toBeGreaterThanOrEqual(1);

    const scoreDefId = getPrimaryScoreDefinitionId(scene!.dataset);
    expect(scoreDefId).toBeTruthy();

    const reduced = reduceOneBestHit(prepared.value, { scoreDefinitionId: scoreDefId! });
    expect(reduced.ok).toBe(true);
    if (!reduced.ok) return;
    expect(reduced.value.counts.droppedPairs).toBeGreaterThanOrEqual(1);
    expect(reduced.value.counts.retainedPairs).toBeGreaterThanOrEqual(10);

    const region = getDefaultMicroQueryRegion(prepared.value);
    expect(region).not.toBeNull();
    expect(region!.end).toBeGreaterThan(region!.start);

    const dotplot = layoutDotplot(prepared.value, {
      width: 500,
      height: 400,
      colorBy: "score",
      scoreDefinitionId: scoreDefId!,
    });
    expect(dotplot.ok).toBe(true);
    if (!dotplot.ok || dotplot.value.status !== "ready") return;
    expect(dotplot.value.points.length).toBeGreaterThanOrEqual(12);
    expect(dotplot.value.points.some((p) => p.score !== null)).toBe(true);
  });

  test("formatVisibleAnchorsReport formats bounded dotplot anchor readouts cleanly", () => {
    const text = formatVisibleAnchorsReport({
      datasetId: "arabidopsis-synteny",
      revision: "r1",
      totalVisible: 25,
      offset: 0,
      truncated: true,
      pairs: [
        {
          pairId: "pair-1",
          queryFeature: {
            annotationSetId: "at-genes",
            id: "AT1G01010",
            sequence: { assemblyId: "athaliana-syn", sequenceId: "AtChr1" },
            start: 1000,
            end: 3000,
            kind: "gene",
            strand: "forward",
          },
          subjectFeature: {
            annotationSetId: "al-genes",
            id: "AL1G01010",
            sequence: { assemblyId: "alyrata-syn", sequenceId: "AlChr1" },
            start: 1200,
            end: 3200,
            kind: "gene",
            strand: "forward",
          },
          queryMidpoint: 2000,
          subjectMidpoint: 2200,
          accumulatedX: 2000,
          accumulatedY: 2200,
          orientation: "forward",
          blockId: "at-blk-1",
          score: 420,
        },
      ],
    });
    expect(text).toContain("Showing 1 of 25 visible anchor pairs (bounded)");
    expect(text).toContain("AT1G01010");
    expect(text).toContain("AL1G01010");
    expect(text).toContain("score=420");
  });

  test("synthetic-mixed scene covers full-length, data-extent, unavailable-extent, and all three orientations", () => {
    const scene = getDemoSceneById("synthetic-mixed");
    expect(scene).toBeDefined();
    const prepared = prepareDataset(scene!.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const summary = summarizeDataset(prepared.value);
    const bases = new Set([...summary.query, ...summary.subject].map((s) => s.extentBasis));
    expect(bases.has("full-length")).toBe(true);
    expect(bases.has("data-extent")).toBe(true);
    expect(bases.has("unavailable")).toBe(true);
    expect(summary.orientationCounts.forward).toBeGreaterThanOrEqual(1);
    expect(summary.orientationCounts.reverse).toBeGreaterThanOrEqual(1);
    expect(summary.orientationCounts.unknown).toBeGreaterThanOrEqual(1);
    expect(summary.counts.blocks).toBeGreaterThanOrEqual(3);
  });

  test("createNextRevisionDataset produces a new valid immutable revision with distinct fingerprint without mutating source", () => {
    const scene = getDemoSceneById("reference-reverse")!;
    const originalCopy = structuredClone(scene.dataset);
    const p1 = prepareDataset(scene.dataset);
    expect(p1.ok).toBe(true);
    if (!p1.ok) return;

    const rev2 = createNextRevisionDataset(scene.dataset, 2);
    expect(scene.dataset).toEqual(originalCopy);
    expect(rev2.datasetId).toBe(scene.dataset.datasetId);
    expect(rev2.revision).not.toBe(scene.dataset.revision);

    const p2 = prepareDataset(rev2);
    expect(p2.ok).toBe(true);
    if (!p2.ok) return;
    expect(p2.value.fingerprint).not.toBe(p1.value.fingerprint);
    expect(rev2.blocks.map((b) => b.id)).toEqual(scene.dataset.blocks.map((b) => b.id));
  });

  test("createInvalidUpdateProbe provides an invalid update payload for diagnostic verification", () => {
    const probe = createInvalidUpdateProbe();
    expect(probe.options?.colors?.forwardFill).toBe("not-a-hex-color");
    expect(probe.options?.visibleBlockIds).toEqual(["__nonexistent_demo_block__"]);
  });

  test("formatCoreDetailReport uses core summarizeDataset and selectBlock without reimplementing joins", () => {
    const scene = getDemoSceneById("reference-reverse")!;
    const prepared = prepareDataset(scene.dataset);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;

    const blockId = scene.dataset.blocks[0]!.id;
    const expectedCoreBlock = selectBlock(prepared.value, blockId);
    expect(expectedCoreBlock.ok).toBe(true);
    if (!expectedCoreBlock.ok) return;

    const report = formatCoreDetailReport(prepared.value, blockId);
    expect(report).toContain("zero-based half-open [start, end)");
    expect(report).toContain("data-extent [0, 295)");
    expect(report).toContain("data-extent [0, 585)");
    expect(report).toContain(blockId);
    expect(report).toContain(`Orientation: ${expectedCoreBlock.value.block.orientation}`);
    expect(report).toContain(`Membership coverage: ${expectedCoreBlock.value.membershipCoverage}`);
    expect(report).toContain(`Declared pairs: ${expectedCoreBlock.value.pairs.length}`);
    expect(report).toContain(
      `Supporting observations: ${expectedCoreBlock.value.observations.length}`,
    );

    const syntheticPrep = prepareDataset(getDemoSceneById("synthetic-mixed")!.dataset);
    expect(syntheticPrep.ok).toBe(true);
    if (!syntheticPrep.ok) return;
    const synthReport = formatCoreDetailReport(syntheticPrep.value, null);
    expect(synthReport).toContain("full-length");
    expect(synthReport).toContain("data-extent");
    expect(synthReport).toContain("unavailable extent");
    expect(synthReport).toContain("No block selected");
  });
});

function buildDemoWorkspaceDom(doc: FakeDocument): {
  macroPanel: FakeElement;
  revisionBtn: FakeElement;
  coreDetailsEl: FakeElement;
} {
  const add = (parent: FakeElement, tag: string, attr: string, val: string): FakeElement => {
    const el = doc.createElement(tag);
    el.setAttribute(attr, val);
    parent.appendChild(el);
    return el;
  };

  add(doc.body, "select", "data-control", "workspace-scene");
  add(doc.body, "select", "data-control", "workspace-backend");
  const revisionBtn = add(doc.body, "button", "data-control", "workspace-revision");
  add(doc.body, "button", "data-control", "workspace-invalid-update");
  add(doc.body, "p", "data-output", "scene-summary");
  add(doc.body, "pre", "data-output", "workspace-diagnostics");

  const macroPanel = add(doc.body, "section", "data-demo-panel", "macro");
  add(macroPanel, "select", "data-control", "macro-mode");
  add(macroPanel, "select", "data-control", "macro-style");
  add(macroPanel, "select", "data-control", "macro-arc-allocation");
  add(macroPanel, "select", "data-control", "macro-filter");
  add(macroPanel, "button", "data-control", "export-svg");
  add(macroPanel, "button", "data-control", "export-png");
  add(macroPanel, "span", "data-output", "backend-badge");
  add(macroPanel, "div", "data-output", "status");
  add(macroPanel, "div", "data-output", "chart-host");
  const coreDetailsEl = add(macroPanel, "pre", "data-output", "core-details");

  const densityPanel = add(doc.body, "section", "data-demo-panel", "density");
  add(densityPanel, "select", "data-control", "density-metric");
  add(densityPanel, "select", "data-control", "density-display");
  add(densityPanel, "input", "data-control", "density-snap");
  add(densityPanel, "button", "data-control", "density-clear-brush");
  add(densityPanel, "button", "data-control", "export-svg");
  add(densityPanel, "button", "data-control", "export-png");
  add(densityPanel, "span", "data-output", "backend-badge");
  add(densityPanel, "div", "data-output", "status");
  add(densityPanel, "div", "data-output", "chart-host");

  const microPanel = add(doc.body, "section", "data-demo-panel", "micro");
  add(microPanel, "input", "data-control", "micro-one-best-hit");
  add(microPanel, "select", "data-control", "micro-scale-mode");
  add(microPanel, "select", "data-control", "micro-glyph");
  add(microPanel, "button", "data-control", "micro-zoom-in");
  add(microPanel, "button", "data-control", "micro-zoom-out");
  add(microPanel, "button", "data-control", "micro-zoom-reset");
  add(microPanel, "button", "data-control", "export-svg");
  add(microPanel, "button", "data-control", "export-png");
  add(microPanel, "span", "data-output", "backend-badge");
  add(microPanel, "div", "data-output", "status");
  add(microPanel, "div", "data-output", "chart-host");
  add(microPanel, "div", "data-output", "micro-anchor-list");

  const dotplotPanel = add(doc.body, "section", "data-demo-panel", "dotplot");
  add(dotplotPanel, "select", "data-control", "dotplot-color-by");
  add(dotplotPanel, "button", "data-control", "dotplot-reset-zoom");
  add(dotplotPanel, "button", "data-control", "export-svg");
  add(dotplotPanel, "button", "data-control", "export-png");
  add(dotplotPanel, "span", "data-output", "backend-badge");
  add(dotplotPanel, "div", "data-output", "status");
  add(dotplotPanel, "div", "data-output", "chart-host");
  add(dotplotPanel, "pre", "data-output", "dotplot-anchors");

  return { macroPanel, revisionBtn, coreDetailsEl };
}

function makeFakeChart(
  id: string,
  initialPrepared: PreparedDataset,
  onUpdate?: (
    input: ParallelChartUpdateInput,
    emit: <K extends keyof ChartEventMap>(event: K, payload: ChartEventMap[K]) => void,
  ) => Promise<BrowserResult<ChartStatus>>,
): {
  chart: ParallelChart;
  getDisposed: () => boolean;
} {
  let disposed = false;
  const listeners: Record<string, Array<(payload: unknown) => void>> = {
    selectionchange: [],
    statuschange: [],
    diagnostic: [],
  };
  const emit = <K extends keyof ChartEventMap>(event: K, payload: ChartEventMap[K]): void => {
    for (const fn of listeners[event] ?? []) fn(payload);
  };
  const makeStatus = (prep: PreparedDataset): ChartStatus => ({
    instanceId: id,
    label: id,
    state: disposed ? "disposed" : "ready",
    requestedBackend: "auto",
    activeBackend: disposed ? null : "canvas2d",
    datasetId: disposed ? null : prep.datasetId,
    revision: disposed ? null : prep.revision,
    generation: 1,
    width: 640,
    height: 300,
    dpr: 1,
    eligibleBlockCount: 1,
    emptyLabel: null,
    diagnostics: [],
  });
  let currentPrep = initialPrepared;
  const chart: ParallelChart = {
    instanceId: id,
    async update(input) {
      if (onUpdate) {
        return onUpdate(input, emit);
      }
      if (input.dataset && "fingerprint" in input.dataset) {
        currentPrep = input.dataset;
      }
      return { ok: true, value: makeStatus(currentPrep), diagnostics: [] };
    },
    selectBlock() {
      return { ok: false, diagnostics: [] };
    },
    clearSelection() {
      return { ok: true, value: null, diagnostics: [] };
    },
    getSelection() {
      return null;
    },
    getStatus() {
      return makeStatus(currentPrep);
    },
    resize() {
      return { ok: true, value: makeStatus(currentPrep), diagnostics: [] };
    },
    exportSvg() {
      return {
        ok: true,
        value: { svg: "<svg/>", width: 640, height: 300 },
        diagnostics: [],
      };
    },
    async exportPng() {
      return {
        ok: true,
        value: {
          blob: new Blob([], { type: "image/png" }),
          width: 1280,
          height: 600,
          cssWidth: 640,
          cssHeight: 300,
          scale: 2,
        },
        diagnostics: [],
      };
    },
    on(event, fn) {
      listeners[event]!.push(fn as (payload: unknown) => void);
      return { ok: true, value: () => {}, diagnostics: [] };
    },
    dispose() {
      disposed = true;
      return { ok: true, value: null, diagnostics: [] };
    },
  };
  return { chart, getDisposed: () => disposed };
}

function makeFakeStubBrowserModule(
  createParallelChartImpl: (
    host: HTMLElement,
    opts: ParallelChartOptions,
  ) => Promise<BrowserResult<ParallelChart>>,
) {
  return {
    DEFAULT_CHART_COLORS: {},
    SHINYSYN_CHART_STYLE: {},
    createParallelChart: createParallelChartImpl,
    createCircularChart: createParallelChartImpl,
    createDensityChart: async () => ({
      ok: false as const,
      diagnostics: [],
    }),
    createMicroChart: async () => ({
      ok: false as const,
      diagnostics: [],
    }),
    createDotplotChart: async () => ({
      ok: false as const,
      diagnostics: [],
    }),
    downloadBlob: () => ({ ok: true as const, value: null, diagnostics: [] }),
    linkMacroDensityMicro: () => ({
      disposed: false,
      setDataset: () => ({ ok: false as const, diagnostics: [] }),
      dispose: () => {},
    }),
  };
}

describe("DemoWorkspace mount concurrency (B7) and atomic revision / selectionchange sync (B8)", () => {
  test("fences concurrent mount() calls and immediately disposes stale resolved charts (B7)", async () => {
    const doc = new FakeDocument();
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = doc;

    const pending: Array<{
      resolve: (res: BrowserResult<ParallelChart>) => void;
      prepared: PreparedDataset;
    }> = [];

    vi.resetModules();
    vi.doMock("@axonflux/synvista-browser", () =>
      makeFakeStubBrowserModule(
        (_host: HTMLElement, opts: ParallelChartOptions) =>
          new Promise<BrowserResult<ParallelChart>>((resolve) => {
            pending.push({ resolve, prepared: opts.dataset as PreparedDataset });
          }),
      ),
    );

    try {
      const { DemoWorkspace } = await import("../demo/src/main.ts");
      buildDemoWorkspaceDom(doc);
      const workspace = new DemoWorkspace("reference-reverse");

      const m1 = workspace.mount();
      const m2 = workspace.mount();
      expect(pending.length).toBeGreaterThanOrEqual(2);

      const c1 = makeFakeChart("chart-1", pending[0]!.prepared);
      const c2 = makeFakeChart("chart-2", pending[1]!.prepared);

      // Resolve newer mount first, then older stale mount
      pending[1]!.resolve({ ok: true, value: c2.chart, diagnostics: [] });
      await m2;
      pending[0]!.resolve({ ok: true, value: c1.chart, diagnostics: [] });
      await m1;

      expect(c1.getDisposed()).toBe(true);
      expect(c2.getDisposed()).toBe(false);
    } finally {
      vi.doUnmock("@axonflux/synvista-browser");
      vi.resetModules();
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  test("commits revision state atomically on update() success and refreshes currentPrepared before selectionchange (B8)", async () => {
    const doc = new FakeDocument();
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = doc;

    const initialScene = getDemoSceneById("reference-reverse")!;
    let nextUpdateMode: "fail" | "succeed-with-selectionchange" = "fail";
    let lastRequestedRevision: string | null = null;
    let detailsDuringSelectionChange = "";
    let coreDetailsEl!: FakeElement;

    vi.resetModules();
    vi.doMock("@axonflux/synvista-browser", () =>
      makeFakeStubBrowserModule(async (_host: HTMLElement, opts: ParallelChartOptions) => {
        const fake = makeFakeChart(
          "chart-b8",
          opts.dataset as PreparedDataset,
          async (input, emit) => {
            const ds = input.dataset as PreparedDataset | undefined;
            if (ds) lastRequestedRevision = ds.revision;
            if (nextUpdateMode === "fail") {
              return {
                ok: false,
                diagnostics: [
                  {
                    code: "candidate-prepare-failed",
                    severity: "error",
                    path: ["update"],
                    message: "Injected update failure",
                  },
                ],
              };
            }
            // Mirror real ParallelChart.update(): emit selectionchange synchronously BEFORE resolving update()
            if (ds) {
              emit("selectionchange", {
                datasetId: ds.datasetId,
                revision: ds.revision,
                blockId: null,
                reason: "revision-refresh",
              });
              detailsDuringSelectionChange = coreDetailsEl.textContent;
            }
            return {
              ok: true,
              value: {
                instanceId: "chart-b8",
                label: "B8 Macro",
                state: "ready",
                requestedBackend: "auto",
                activeBackend: "canvas2d",
                datasetId: ds?.datasetId ?? initialScene.dataset.datasetId,
                revision: ds?.revision ?? initialScene.dataset.revision,
                generation: 2,
                width: 640,
                height: 360,
                dpr: 1,
                eligibleBlockCount: 1,
                emptyLabel: null,
                diagnostics: [],
              },
              diagnostics: [],
            };
          },
        );
        return { ok: true, value: fake.chart, diagnostics: [] };
      }),
    );

    try {
      const { DemoWorkspace } = await import("../demo/src/main.ts");
      const built = buildDemoWorkspaceDom(doc);
      coreDetailsEl = built.coreDetailsEl;
      const revisionBtn = built.revisionBtn;
      const workspace = new DemoWorkspace("reference-reverse");
      await workspace.mount();

      // 1. Rejected revision click must NOT advance revisionStep
      nextUpdateMode = "fail";
      revisionBtn.dispatchEvent("click");
      await new Promise((r) => setTimeout(r, 10));
      expect(lastRequestedRevision).toContain("-rev2");

      // 2. Subsequent succeeding revision click must still request -rev2 and update coreDetailsEl before selectionchange
      nextUpdateMode = "succeed-with-selectionchange";
      detailsDuringSelectionChange = "";
      revisionBtn.dispatchEvent("click");
      await new Promise((r) => setTimeout(r, 10));
      expect(lastRequestedRevision).toContain("-rev2");
      expect(detailsDuringSelectionChange).toContain("-rev2");
    } finally {
      vi.doUnmock("@axonflux/synvista-browser");
      vi.resetModules();
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  test("startStaticServer blocks sibling path-prefix traversal and encoded dot-dot escapes (B9)", async () => {
    const base = await mkdtemp(join(tmpdir(), "synvista-b9-"));
    const distDir = join(base, "dist");
    const siblingDir = join(base, "dist-secret");
    await mkdir(distDir, { recursive: true });
    await mkdir(siblingDir, { recursive: true });
    await writeFile(join(distDir, "index.html"), "<h1>ok</h1>");
    await writeFile(join(siblingDir, "secret.txt"), "TOP-SECRET");

    const server = await startStaticServer(distDir);
    const parsedUrl = new URL(server.url);
    const rawRequest = (rawPath: string): Promise<{ status: number; body: string }> =>
      new Promise((resolveReq, rejectReq) => {
        const req = httpGet(
          { hostname: parsedUrl.hostname, port: parsedUrl.port, path: rawPath },
          (res) => {
            const chunks: Buffer[] = [];
            res.on("data", (c: Buffer) => chunks.push(c));
            res.on("end", () =>
              resolveReq({
                status: res.statusCode ?? 0,
                body: Buffer.concat(chunks).toString("utf8"),
              }),
            );
          },
        );
        req.on("error", rejectReq);
      });
    try {
      const okRes = await rawRequest("/");
      expect(okRes.status).toBe(200);
      expect(okRes.body).toBe("<h1>ok</h1>");

      // Sibling directory matching prefix `dist` (`dist-secret`) must be forbidden (403), never 200!
      const traversalRes = await rawRequest("/../dist-secret/secret.txt");
      expect(traversalRes.status).toBe(403);
      expect(traversalRes.body).not.toContain("TOP-SECRET");

      const encodedRes = await rawRequest("/%2e%2e/dist-secret/secret.txt");
      expect(encodedRes.status).toBe(403);
      expect(encodedRes.body).not.toContain("TOP-SECRET");
    } finally {
      await server.close();
      await rm(base, { recursive: true, force: true });
    }
  });
});
