import { beforeEach, describe, expect, it } from "vitest";
import {
  layoutCircular,
  prepareDataset,
  type CircularGeometry,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import { createCircularChartInternal } from "../src/circular-chart.js";
import { SHINYSYN_CHART_STYLE, createCircularChart, createParallelChart } from "../src/index.js";
import {
  createFakeContainer,
  createFailingAdapter,
  createMockWebGLAdapter,
  FakeDocument,
  FakeResizeObserver,
  loadCompactDatasets,
  makeOccludedDataset,
  removeBlock,
} from "./helpers/fake-dom.js";

const compactDatasets = loadCompactDatasets();

describe("createCircularChart: lifecycle, validation, updates, recovery, interaction, and coexistence", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("rejects invalid container, options, colors, arcAllocation, and dataset without touching DOM, and accepts SHINYSYN_CHART_STYLE", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 600, height: 600 });
    const raw = structuredClone(compactDatasets["eligible-reverse-unequal"]!.unfiltered);
    const beforeJson = JSON.stringify(raw);

    const badContainer = await createCircularChart(null as unknown as HTMLElement, {
      dataset: raw,
      label: "Circular A",
      backend: "canvas",
    });
    expect(badContainer.ok).toBe(false);
    if (!badContainer.ok) {
      expect(badContainer.diagnostics[0]?.code).toBe("invalid-container");
    }

    const badAlloc = await createCircularChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Circular A",
      backend: "canvas",
      arcAllocation: "diagonal" as never,
    });
    expect(badAlloc.ok).toBe(false);
    if (!badAlloc.ok) {
      expect(badAlloc.diagnostics.some((d) => d.code === "invalid-option")).toBe(true);
    }
    expect(container.children).toHaveLength(0);

    const badColor = await createCircularChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Circular A",
      backend: "canvas",
      colors: { reverseFill: "not-a-hex" },
    });
    expect(badColor.ok).toBe(false);
    if (!badColor.ok) {
      expect(badColor.diagnostics.some((d) => d.code === "invalid-style")).toBe(true);
    }
    expect(container.children).toHaveLength(0);

    // Valid creation with SHINYSYN_CHART_STYLE spread + half-circle allocation
    const res = await createCircularChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "ShinySyn Circular",
      width: 600,
      height: 600,
      backend: "canvas",
      arcAllocation: "half-circle",
      ...SHINYSYN_CHART_STYLE,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.getStatus().state).toBe("ready");
    expect(res.value.getStatus().activeBackend).toBe("canvas2d");
    expect(JSON.stringify(raw)).toBe(beforeJson);

    // Upright labels & radial ticks mounted in overlay
    const overlay = container.querySelector('[data-role="circular-labels"]');
    expect(overlay).not.toBeNull();
    expect(overlay!.children.length).toBeGreaterThan(0);

    res.value.dispose();
    expect(container.children).toHaveLength(0);
  });

  it("enforces atomic invalid-update rollback and chart-local revision fingerprint registry", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 600, height: 600 });
    const ds1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const res = await createCircularChart(container as unknown as HTMLElement, {
      dataset: ds1,
      label: "Atomic Circular",
      width: 600,
      height: 600,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const firstBlockId = ds1.blocks[0]!.id;
    const selRes = chart.selectBlock(firstBlockId);
    expect(selRes.ok).toBe(true);
    expect(chart.getSelection()?.blockId).toBe(firstBlockId);

    // Invalid update (bad color + unknown sequence filter) must roll back completely
    const badUpdate = await chart.update({
      options: {
        colors: { forwardFill: "rgb(1,2,3)" },
        querySequenceIds: ["NONEXISTENT"],
      },
    });
    expect(badUpdate.ok).toBe(false);
    expect(chart.getStatus().datasetId).toBe(ds1.datasetId);
    expect(chart.getStatus().revision).toBe(ds1.revision);
    expect(chart.getSelection()?.blockId).toBe(firstBlockId);

    // Same (datasetId, revision) with mutated content => revision-fingerprint-mismatch
    const forgedSameRev = structuredClone(ds1);
    forgedSameRev.blocks[0]!.orientation =
      forgedSameRev.blocks[0]!.orientation === "forward" ? "reverse" : "forward";
    const mismatchRes = await chart.update({ dataset: forgedSameRev });
    expect(mismatchRes.ok).toBe(false);
    if (!mismatchRes.ok) {
      expect(mismatchRes.diagnostics[0]?.code).toBe("revision-fingerprint-mismatch");
    }
    expect(chart.getSelection()?.blockId).toBe(firstBlockId);

    // Valid new revision removing selected block clears selection with reason "block-removed"
    const events: Array<{ blockId: string | null; reason: string }> = [];
    chart.on("selectionchange", (ev) => events.push({ blockId: ev.blockId, reason: ev.reason }));
    const ds2 = removeBlock(ds1, "rev-2", firstBlockId);
    const okUpdate = await chart.update({ dataset: ds2 });
    expect(okUpdate.ok).toBe(true);
    expect(chart.getSelection()).toBeNull();
    expect(events).toEqual([{ blockId: null, reason: "block-removed" }]);

    chart.dispose();
  });

  it("latches fallback to Canvas 2D on WebGL failure, recovers from WEBGL_lose_context preserving selection, and keeps controls usable in render-error", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 600 });
    const raw = structuredClone(compactDatasets["eligible-reverse-unequal"]!.unfiltered);

    // 1. WebGL init failure latches permanently to Canvas 2D
    const fallbackRes = await createCircularChartInternal(
      container as unknown as HTMLElement,
      { dataset: raw, label: "Fallback Circular", width: 600, height: 600, backend: "auto" },
      { createWebglAdapter: () => createFailingAdapter<CircularGeometry>("pixi-webgl") },
    );
    expect(fallbackRes.ok).toBe(true);
    if (!fallbackRes.ok) return;
    expect(fallbackRes.value.getStatus().state).toBe("ready");
    expect(fallbackRes.value.getStatus().activeBackend).toBe("canvas2d");
    fallbackRes.value.dispose();

    // 2. Runtime WebGL context loss recovers cleanly to Canvas 2D preserving dataset & selection
    const { container: c2 } = createFakeContainer(doc, { width: 600, height: 600 });
    const mockGl = createMockWebGLAdapter<CircularGeometry>(doc);
    const glRes = await createCircularChartInternal(
      c2 as unknown as HTMLElement,
      { dataset: raw, label: "Recovery Circular", width: 600, height: 600, backend: "auto" },
      { createWebglAdapter: () => mockGl.adapter },
    );
    expect(glRes.ok).toBe(true);
    if (!glRes.ok) return;
    const chart = glRes.value;
    expect(chart.getStatus().activeBackend).toBe("pixi-webgl");
    const blkId = raw.blocks[0]!.id;
    expect(chart.selectBlock(blkId).ok).toBe(true);

    const statusReasons: string[] = [];
    chart.on("statuschange", (ev) => statusReasons.push(ev.reason));

    mockGl.triggerLost("Simulated circular WebGL context loss");
    // Wait for async recovery microtasks
    await new Promise((r) => setTimeout(r, 20));

    expect(mockGl.disposed).toBe(true);
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getStatus().activeBackend).toBe("canvas2d");
    expect(chart.getSelection()?.blockId).toBe(blkId);
    expect(statusReasons).toContain("context-loss");
    expect(statusReasons).toContain("recovered-to-canvas");
    chart.dispose();

    // 3. Both WebGL and Canvas 2D fail -> render-error with usable semantic/keyboard controls
    const { container: c3 } = createFakeContainer(doc, { width: 600, height: 600 });
    const errRes = await createCircularChartInternal(
      c3 as unknown as HTMLElement,
      { dataset: raw, label: "Error Circular", width: 600, height: 600, backend: "auto" },
      {
        createWebglAdapter: () => createFailingAdapter<CircularGeometry>("pixi-webgl"),
        createCanvasAdapter: () => createFailingAdapter<CircularGeometry>("canvas2d"),
      },
    );
    expect(errRes.ok).toBe(true);
    if (!errRes.ok) return;
    expect(errRes.value.getStatus().state).toBe("render-error");
    expect(errRes.value.selectBlock(blkId).ok).toBe(true);
    expect(errRes.value.getSelection()?.blockId).toBe(blkId);
    errRes.value.dispose();
  });

  it("supports last-drawn pointer picking, XSS-safe hover tooltip, keyboard block list, and zero-size suspend/resume", async () => {
    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 600, height: 600 });
    const ds = makeOccludedDataset("circular-occluded", "blk-bottom", "blk-top");

    const res = await createCircularChart(container as unknown as HTMLElement, {
      dataset: ds,
      label: "Interactive Circular",
      height: 600,
      backend: "canvas",
      sequenceLabels: {
        Q1: "<img src=x onerror=alert(1)>",
      },
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    // Compute a point guaranteed inside both overlapping chords
    const prep = prepareDataset(ds);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    const geom = layoutCircular(prep.value, { width: 600, height: 600 });
    expect(geom.ok).toBe(true);
    if (!geom.ok || geom.value.status !== "ready") return;
    const chord = geom.value.chords[0]!;
    const midAngle = 0.5 * (chord.source.startAngle + chord.source.endAngle);
    const hitX = geom.value.center.x + chord.radius * 0.75 * Math.sin(midAngle);
    const hitY = geom.value.center.y - chord.radius * 0.75 * Math.cos(midAngle);

    const canvasHost = container.querySelector('[data-role="canvas-host"]')!;
    const canvas = container.querySelector("canvas")!;
    canvas.setRect({ left: 0, top: 0, width: 600, height: 600 });

    // Hover picks top-most (last-drawn) chord and shows XSS-safe textContent tooltip
    canvasHost.dispatchEvent("pointermove", { clientX: hitX, clientY: hitY });
    const tooltipEl = container.querySelector('[data-role="hover-tooltip"]');
    expect(tooltipEl).not.toBeNull();
    expect(tooltipEl!.style.display).not.toBe("none");
    expect(tooltipEl!.textContent).toContain("blk-top");
    expect(tooltipEl!.querySelector("img")).toBeNull();

    // Pointer click selects top-most chord
    canvasHost.dispatchEvent("click", { clientX: hitX, clientY: hitY });
    expect(chart.getSelection()?.blockId).toBe("blk-top");

    // Keyboard select chooses occluded bottom block, Escape clears selection
    const selectEl = container.querySelector('[data-role="block-list"]')!;
    selectEl.value = "blk-bottom";
    selectEl.dispatchEvent("change", {});
    expect(chart.getSelection()?.blockId).toBe("blk-bottom");
    selectEl.dispatchEvent("keydown", { key: "Escape", preventDefault() {} });
    expect(chart.getSelection()).toBeNull();

    // Re-select and test ResizeObserver zero-size suspend/resume preserving selection
    expect(chart.selectBlock("blk-bottom").ok).toBe(true);
    container.setRect({ width: 0, height: 600 });
    for (const ro of FakeResizeObserver.instances) ro.triggerFor(container);
    expect(chart.getStatus().state).toBe("suspended");
    expect(chart.getSelection()?.blockId).toBe("blk-bottom");

    container.setRect({ width: 600, height: 600 });
    for (const ro of FakeResizeObserver.instances) ro.triggerFor(container);
    expect(chart.getStatus().state).toBe("ready");
    expect(chart.getSelection()?.blockId).toBe("blk-bottom");

    chart.dispose();
  });

  it("allows two circular charts and a parallel+circular chart pair to coexist independently", async () => {
    const doc = new FakeDocument();
    const { container: cA } = createFakeContainer(doc, { width: 500, height: 500 });
    const { container: cB } = createFakeContainer(doc, { width: 500, height: 500 });
    const { container: cP } = createFakeContainer(doc, { width: 500, height: 360 });

    const dsA = structuredClone(compactDatasets["eligible-reverse-unequal"]!.unfiltered);
    const dsB = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);

    const resA = await createCircularChart(cA as unknown as HTMLElement, {
      dataset: dsA,
      label: "Circular One",
      width: 500,
      height: 500,
      backend: "canvas",
    });
    const resB = await createCircularChart(cB as unknown as HTMLElement, {
      dataset: dsB,
      label: "Circular Two",
      width: 500,
      height: 500,
      backend: "canvas",
    });
    const resP = await createParallelChart(cP as unknown as HTMLElement, {
      dataset: dsB,
      label: "Parallel Companion",
      width: 500,
      height: 360,
      backend: "canvas",
    });

    expect(resA.ok && resB.ok && resP.ok).toBe(true);
    if (!resA.ok || !resB.ok || !resP.ok) return;

    const circA = resA.value;
    const circB = resB.value;
    const par = resP.value;

    // Distinct instance IDs
    expect(new Set([circA.instanceId, circB.instanceId, par.instanceId]).size).toBe(3);

    expect(circA.selectBlock(dsA.blocks[0]!.id).ok).toBe(true);
    expect(circB.selectBlock(dsB.blocks[0]!.id).ok).toBe(true);
    expect(par.selectBlock(dsB.blocks[1]!.id).ok).toBe(true);

    // Dispose Circular One -> Circular Two and Parallel remain completely usable
    circA.dispose();
    expect(circA.getStatus().state).toBe("disposed");
    expect(cA.children).toHaveLength(0);
    expect(circB.getStatus().state).toBe("ready");
    expect(circB.getSelection()?.blockId).toBe(dsB.blocks[0]!.id);
    expect(par.getStatus().state).toBe("ready");
    expect(par.getSelection()?.blockId).toBe(dsB.blocks[1]!.id);

    // Dispose Parallel -> Circular Two remains usable and can change selection
    par.dispose();
    expect(par.getStatus().state).toBe("disposed");
    expect(circB.selectBlock(dsB.blocks[1]!.id).ok).toBe(true);
    expect(circB.getSelection()?.blockId).toBe(dsB.blocks[1]!.id);

    circB.dispose();
    expect(circB.getStatus().state).toBe("disposed");
  });

  it("S1: emits selectionchange -> statuschange -> diagnostic during update()", async () => {
    const { container } = createFakeContainer(new FakeDocument(), { width: 600, height: 600 });
    const ds1 = structuredClone(compactDatasets["scope-mapping"]!.unfiltered);
    const res = await createCircularChart(container as unknown as HTMLElement, {
      dataset: ds1,
      label: "Circular Event Order",
      width: 600,
      height: 600,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    expect(chart.selectBlock(ds1.blocks[0]!.id).ok).toBe(true);

    const order: string[] = [];
    chart.on("selectionchange", () => order.push("selectionchange"));
    chart.on("statuschange", () => order.push("statuschange"));
    chart.on("diagnostic", (d) => order.push(`diagnostic:${d.code}`));

    // Replace dataset (clears selection) + shrink to insufficient-size to trigger diagnostic
    const ds2 = structuredClone(compactDatasets["eligible-reverse-unequal"]!.unfiltered);
    const upd = await chart.update({ dataset: ds2, options: { width: 20, height: 20 } });
    expect(upd.ok).toBe(true);
    expect(order).toEqual(["selectionchange", "statuschange", "diagnostic:insufficient-size"]);

    chart.dispose();
  });
});
