import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { get as httpGet } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import { startStaticServer } from "../scripts/check-packed.mjs";
import {
  prepareDataset,
  selectBlock,
  summarizeDataset,
  validateDataset,
  type PreparedDataset,
} from "@synvista/core";
import type {
  BrowserResult,
  ChartEventMap,
  ChartStatus,
  ParallelChart,
  ParallelChartOptions,
  ParallelChartUpdateInput,
} from "@synvista/browser";
import {
  DEMO_SCENES,
  createInvalidUpdateProbe,
  createNextRevisionDataset,
  getDemoSceneById,
} from "../demo/src/scenes.ts";
import { formatCoreDetailReport } from "../demo/src/details.ts";
import { FakeDocument, FakeElement } from "../packages/browser/tests/helpers/fake-dom.ts";

describe("T12 demo scenes and core-resolved detail formatting", () => {
  test("all required demo scenes (reference, synthetic, empty, block-only) validate and prepare cleanly", () => {
    const ids = DEMO_SCENES.map((s) => s.id);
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

function buildDemoPanelDom(doc: FakeDocument, panelId: string): FakeElement {
  const panel = doc.createElement("section");
  panel.setAttribute("data-demo-panel", panelId);
  const add = (tag: string, attr: string, val: string): FakeElement => {
    const el = doc.createElement(tag);
    el.setAttribute(attr, val);
    panel.appendChild(el);
    return el;
  };
  add("select", "data-control", "scene");
  add("select", "data-control", "backend");
  add("select", "data-control", "filter");
  add("button", "data-control", "revision");
  add("button", "data-control", "resize");
  add("button", "data-control", "invalid-update");
  add("button", "data-control", "dispose-toggle");
  add("p", "data-output", "scene-summary");
  add("div", "data-output", "status");
  add("div", "data-output", "chart-frame");
  add("div", "data-output", "chart-host");
  add("pre", "data-output", "core-details");
  add("pre", "data-output", "diagnostics");
  doc.body.appendChild(panel);
  return panel;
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

describe("DemoChartPanel mount concurrency (B7) and atomic panel state / selectionchange sync (B8)", () => {
  test("fences concurrent mount() calls and immediately disposes stale resolved charts (B7)", async () => {
    const doc = new FakeDocument();
    buildDemoPanelDom(doc, "test-b7");
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = doc;

    const pending: Array<{
      resolve: (res: BrowserResult<ParallelChart>) => void;
      prepared: PreparedDataset;
    }> = [];

    vi.resetModules();
    vi.doMock("@synvista/browser", () => ({
      SHINYSYN_CHART_STYLE: {},
      createParallelChart: (_host: HTMLElement, opts: ParallelChartOptions) =>
        new Promise<BrowserResult<ParallelChart>>((resolve) => {
          pending.push({ resolve, prepared: opts.dataset as PreparedDataset });
        }),
    }));

    try {
      const { DemoChartPanel } = await import("../demo/src/main.ts");
      const panel = new DemoChartPanel({
        panelId: "test-b7",
        label: "B7 Panel",
        initialSceneId: "reference-reverse",
        initialBackend: "auto",
      });

      const m1 = panel.mount();
      const m2 = panel.mount();
      expect(pending).toHaveLength(2);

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
      vi.doUnmock("@synvista/browser");
      vi.resetModules();
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document?: unknown }).document = prevDoc;
    }
  });

  test("commits panel state atomically on update() success and refreshes currentPrepared before selectionchange (B8)", async () => {
    const doc = new FakeDocument();
    const panelEl = buildDemoPanelDom(doc, "test-b8");
    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document?: unknown }).document = doc;

    const initialScene = getDemoSceneById("reference-reverse")!;
    let nextUpdateMode: "fail" | "succeed-with-selectionchange" = "fail";
    let lastRequestedRevision: string | null = null;
    let detailsDuringSelectionChange = "";

    vi.resetModules();
    vi.doMock("@synvista/browser", () => ({
      SHINYSYN_CHART_STYLE: {},
      createParallelChart: async (_host: HTMLElement, opts: ParallelChartOptions) => {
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
                reason: "dataset-replaced",
              });
              detailsDuringSelectionChange = panelEl.querySelector(
                '[data-output="core-details"]',
              )!.textContent;
            }
            return {
              ok: true,
              value: {
                instanceId: "chart-b8",
                label: "B8 Panel",
                state: "ready",
                requestedBackend: "auto",
                activeBackend: "canvas2d",
                datasetId: ds?.datasetId ?? initialScene.dataset.datasetId,
                revision: ds?.revision ?? initialScene.dataset.revision,
                generation: 2,
                width: 640,
                height: 300,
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
      },
    }));

    try {
      const { DemoChartPanel } = await import("../demo/src/main.ts");
      const panel = new DemoChartPanel({
        panelId: "test-b8",
        label: "B8 Panel",
        initialSceneId: "reference-reverse",
        initialBackend: "auto",
      });
      await panel.mount();

      const sceneSelect = panelEl.querySelector('[data-control="scene"]')!;
      const revisionBtn = panelEl.querySelector('[data-control="revision"]')!;
      const summaryEl = panelEl.querySelector('[data-output="scene-summary"]')!;
      expect(summaryEl.textContent).toBe(initialScene.summary);

      // 1. Rejected scene update must NOT overwrite sceneSummaryEl or currentSceneId
      nextUpdateMode = "fail";
      sceneSelect.value = "synthetic-mixed";
      sceneSelect.dispatchEvent("change");
      await new Promise((r) => setTimeout(r, 10));
      expect(summaryEl.textContent).toBe(initialScene.summary);

      // 2. Rejected revision click must NOT advance revisionStep
      revisionBtn.dispatchEvent("click");
      await new Promise((r) => setTimeout(r, 10));
      expect(lastRequestedRevision).toContain("-rev2");

      nextUpdateMode = "succeed-with-selectionchange";
      revisionBtn.dispatchEvent("click");
      await new Promise((r) => setTimeout(r, 10));
      // Must still request -rev2 (not -rev3!)
      expect(lastRequestedRevision).toContain("-rev2");

      // 3. Synchronous selectionchange fired inside update() must see the NEW prepared dataset
      detailsDuringSelectionChange = "";
      sceneSelect.value = "synthetic-mixed";
      sceneSelect.dispatchEvent("change");
      await new Promise((r) => setTimeout(r, 10));
      const syntheticScene = getDemoSceneById("synthetic-mixed")!;
      expect(detailsDuringSelectionChange).toContain(syntheticScene.dataset.datasetId);
      expect(summaryEl.textContent).toBe(syntheticScene.summary);
    } finally {
      vi.doUnmock("@synvista/browser");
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
