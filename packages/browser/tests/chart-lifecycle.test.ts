import { beforeEach, describe, expect, it } from "vitest";
import {
  prepareDataset,
  selectBlock as coreSelectBlock,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import { createParallelChartInternal } from "../src/chart.js";
import {
  HEX_COLOR_PATTERN,
  SHINYSYN_CHART_COLORS,
  SHINYSYN_CHART_STYLE,
  createParallelChart,
} from "../src/index.js";
import {
  createFakeContainer,
  createMockWebGLAdapter,
  FakeDocument,
  FakeResizeObserver,
  loadCompactDatasets,
} from "./helpers/fake-dom.js";

const compactDatasets = loadCompactDatasets();

function makeUnavailableExtentsDataset(): SyntenyDataset {
  const base = structuredClone(compactDatasets["empty-anchors"]!.unfiltered);
  base.datasetId = "unavailable-extents-case";
  base.revision = "rev-1";
  base.features = [];
  base.anchorPairs = [];
  base.observations = [];
  base.blocks = [];
  base.memberships = [];
  base.sourceMappings = [];
  for (const seq of base.sequences) {
    seq.length = null;
  }
  return base;
}

describe("createParallelChart: creation, validation, semantics, and two-chart isolation", () => {
  beforeEach(() => {
    FakeResizeObserver.instances.length = 0;
  });

  it("rejects invalid container, label, colors, opacity, dimensions, and dataset without touching DOM or mutating input", async () => {
    const { container } = createFakeContainer();
    const raw = structuredClone(compactDatasets["scores-overlap"]!.unfiltered);
    const snapshotBefore = JSON.stringify(raw);

    // Invalid container
    const badContainer = await createParallelChart(null as unknown as HTMLElement, {
      dataset: raw,
      label: "Chart A",
      backend: "canvas",
    });
    expect(badContainer.ok).toBe(false);
    if (!badContainer.ok) {
      expect(badContainer.diagnostics[0]?.code).toBe("invalid-container");
    }

    // Invalid color syntax
    const badColor = await createParallelChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Chart A",
      backend: "canvas",
      colors: { forwardFill: "rgb(1, 2, 3)" },
    });
    expect(badColor.ok).toBe(false);
    if (!badColor.ok) {
      expect(badColor.diagnostics.some((d) => d.code === "invalid-style")).toBe(true);
    }
    expect(container.children).toHaveLength(0);

    // Invalid explicit negative height & NaN opacity
    const badOpts = await createParallelChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Chart A",
      backend: "canvas",
      height: -10,
      opacity: 1.5,
    });
    expect(badOpts.ok).toBe(false);
    expect(container.children).toHaveLength(0);

    // Invalid empty label
    const badLabel = await createParallelChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "   ",
      backend: "canvas",
    });
    expect(badLabel.ok).toBe(false);
    expect(container.children).toHaveLength(0);

    // Duplicate visibleBlockIds
    const blockId = raw.blocks[0]!.id;
    const dupFilter = await createParallelChart(container as unknown as HTMLElement, {
      dataset: raw,
      label: "Chart A",
      backend: "canvas",
      visibleBlockIds: [blockId, blockId],
    });
    expect(dupFilter.ok).toBe(false);
    if (!dupFilter.ok) {
      expect(dupFilter.diagnostics.some((d) => d.code === "duplicate-id")).toBe(true);
    }
    expect(container.children).toHaveLength(0);

    // Forged PreparedDataset handle returns invalid-prepared without throwing
    const forged = await createParallelChart(container as unknown as HTMLElement, {
      dataset: { datasetId: "x", revision: "1", fingerprint: "0".repeat(64) } as never,
      label: "Chart A",
      backend: "canvas",
    });
    expect(forged.ok).toBe(false);
    if (!forged.ok) {
      expect(forged.diagnostics[0]?.code).toBe("invalid-prepared");
    }
    expect(container.children).toHaveLength(0);

    // Caller input was never mutated
    expect(JSON.stringify(raw)).toBe(snapshotBefore);
  });

  it("renders valid raw and prepared datasets with zero-based half-open semantic summary, orientation unknown, block-only, and empty states", async () => {
    const doc = new FakeDocument();

    // 1. Unknown orientation (eligible-zero-covariance)
    const { container: cUnk } = createFakeContainer(doc);
    const unkRaw = structuredClone(compactDatasets["eligible-zero-covariance"]!.unfiltered);
    const unkBefore = JSON.stringify(unkRaw);
    const unkRes = await createParallelChart(cUnk as unknown as HTMLElement, {
      dataset: unkRaw,
      label: "Unknown Orientation Chart",
      backend: "canvas",
    });
    expect(unkRes.ok).toBe(true);
    if (!unkRes.ok) return;
    expect(JSON.stringify(unkRaw)).toBe(unkBefore);

    const unkChart = unkRes.value;
    const unkStatus = unkChart.getStatus();
    expect(unkStatus.state).toBe("ready");
    expect(unkStatus.activeBackend).toBe("canvas2d");
    expect(unkStatus.requestedBackend).toBe("canvas");
    expect(unkStatus.eligibleBlockCount).toBe(unkRaw.blocks.length);
    expect(unkStatus.emptyLabel).toBeNull();
    expect(unkChart.getSelection()).toBeNull();

    const unkSelect = cUnk.querySelector("select");
    expect(unkSelect).not.toBeNull();
    expect(unkSelect!.textContent).toContain("orientation unknown");
    const unkSummary = cUnk.querySelector('[data-role="semantic-summary"]');
    expect(unkSummary).not.toBeNull();
    expect(unkSummary!.textContent).toContain("zero-based half-open");

    // Select block via API and verify core-resolved details match @axonflux/synvista-core
    const unkBlockId = unkRaw.blocks[0]!.id;
    const selRes = unkChart.selectBlock(unkBlockId);
    expect(selRes.ok).toBe(true);
    const prepUnk = prepareDataset(unkRaw);
    expect(prepUnk.ok).toBe(true);
    if (selRes.ok && prepUnk.ok) {
      const coreSel = coreSelectBlock(prepUnk.value, unkBlockId);
      expect(coreSel.ok).toBe(true);
      if (coreSel.ok) {
        expect(selRes.value).toEqual(coreSel.value);
      }
    }
    const unkDetails = cUnk.querySelector('[data-role="details"]');
    expect(unkDetails!.textContent).toContain(unkBlockId);
    expect(unkDetails!.textContent).toContain("orientation unknown");
    unkChart.dispose();

    // 2. Empty blocks with valid tracks (empty-anchors -> "No blocks")
    const { container: cEmpty } = createFakeContainer(doc);
    const emptyPrep = prepareDataset(compactDatasets["empty-anchors"]!.unfiltered);
    expect(emptyPrep.ok).toBe(true);
    if (!emptyPrep.ok) return;
    const emptyRes = await createParallelChart(cEmpty as unknown as HTMLElement, {
      dataset: emptyPrep.value,
      label: "Empty Blocks Chart",
      backend: "canvas",
    });
    expect(emptyRes.ok).toBe(true);
    if (!emptyRes.ok) return;
    expect(emptyRes.value.getStatus().emptyLabel).toBe("No blocks");
    expect(emptyRes.value.getStatus().eligibleBlockCount).toBe(0);
    expect(cEmpty.textContent).toContain("No blocks");
    emptyRes.value.dispose();

    // 3. Unavailable extents ("No available extents")
    const { container: cUnavail } = createFakeContainer(doc);
    const unavailRes = await createParallelChart(cUnavail as unknown as HTMLElement, {
      dataset: makeUnavailableExtentsDataset(),
      label: "Unavailable Extents Chart",
      backend: "canvas",
    });
    expect(unavailRes.ok).toBe(true);
    if (!unavailRes.ok) return;
    expect(unavailRes.value.getStatus().emptyLabel).toBe("No available extents");
    expect(cUnavail.querySelector('[data-role="semantic-summary"]')!.textContent).toContain(
      "unavailable",
    );
    unavailRes.value.dispose();

    // 4. Block-only dataset (membershipCoverage: "unavailable")
    const { container: cBlockOnly } = createFakeContainer(doc);
    const blockOnlyRaw = compactDatasets["block-only"]!.unfiltered;
    const blockOnlyRes = await createParallelChart(cBlockOnly as unknown as HTMLElement, {
      dataset: blockOnlyRaw,
      label: "Block-Only Chart",
      backend: "canvas",
    });
    expect(blockOnlyRes.ok).toBe(true);
    if (!blockOnlyRes.ok) return;
    const boBlockId = blockOnlyRaw.blocks[0]!.id;
    const boSel = blockOnlyRes.value.selectBlock(boBlockId);
    expect(boSel.ok).toBe(true);
    if (boSel.ok) {
      expect(boSel.value.membershipCoverage).toBe("unavailable");
      expect(boSel.value.memberships).toHaveLength(0);
    }
    expect(cBlockOnly.querySelector('[data-role="details"]')!.textContent).toContain("unavailable");
    blockOnlyRes.value.dispose();
  });

  it("keeps two chart instances completely independent across IDs, selections, and disposal", async () => {
    const doc = new FakeDocument();
    const { container: cA } = createFakeContainer(doc);
    const { container: cB } = createFakeContainer(doc);

    const prep = prepareDataset(compactDatasets["scope-mapping"]!.unfiltered);
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const resA = await createParallelChart(cA as unknown as HTMLElement, {
      dataset: prep.value,
      label: "Chart Alpha",
      backend: "canvas",
    });
    const resB = await createParallelChart(cB as unknown as HTMLElement, {
      dataset: prep.value,
      label: "Chart Beta",
      backend: "canvas",
    });
    expect(resA.ok).toBe(true);
    expect(resB.ok).toBe(true);
    if (!resA.ok || !resB.ok) return;

    const chartA = resA.value;
    const chartB = resB.value;
    expect(chartA.instanceId).not.toBe(chartB.instanceId);

    // Unique per-instance DOM IDs
    const idsA = new Set(cA.querySelectorAll("[id]").map((el) => el.id));
    const idsB = new Set(cB.querySelectorAll("[id]").map((el) => el.id));
    expect(idsA.size).toBeGreaterThanOrEqual(4);
    for (const id of idsA) {
      expect(idsB.has(id)).toBe(false);
    }

    const block0 = compactDatasets["scope-mapping"]!.unfiltered.blocks[0]!.id;
    const block1 = compactDatasets["scope-mapping"]!.unfiltered.blocks[1]!.id;

    expect(chartA.selectBlock(block0).ok).toBe(true);
    expect(chartB.selectBlock(block1).ok).toBe(true);
    expect(chartA.getSelection()?.blockId).toBe(block0);
    expect(chartB.getSelection()?.blockId).toBe(block1);

    // Dispose chart A -> chart B stays completely usable and unchanged
    const dispA = chartA.dispose();
    expect(dispA.ok).toBe(true);
    expect(chartA.getStatus().state).toBe("disposed");
    expect(chartA.getSelection()).toBeNull();
    expect(cA.children).toHaveLength(0);

    // Repeated disposal is idempotent
    expect(chartA.dispose().ok).toBe(true);
    const lateSel = chartA.selectBlock(block0);
    expect(lateSel.ok).toBe(false);
    if (!lateSel.ok) {
      expect(lateSel.diagnostics[0]?.code).toBe("disposed-instance");
    }

    // Chart B unaffected
    expect(chartB.getStatus().state).toBe("ready");
    expect(chartB.getSelection()?.blockId).toBe(block1);
    expect(chartB.selectBlock(block0).ok).toBe(true);
    expect(chartB.getSelection()?.blockId).toBe(block0);
    expect(chartB.clearSelection().ok).toBe(true);
    expect(chartB.getSelection()).toBeNull();

    chartB.dispose();
    expect(cB.children).toHaveLength(0);
  });

  it("exports frozen SHINYSYN_CHART_STYLE preset matching upstream tracks, opacity, and hover/selection fill, and validates style bounds", async () => {
    expect(Object.isFrozen(SHINYSYN_CHART_COLORS)).toBe(true);
    expect(Object.isFrozen(SHINYSYN_CHART_STYLE)).toBe(true);
    for (const val of Object.values(SHINYSYN_CHART_COLORS)) {
      if (val !== null && val !== undefined) {
        expect(HEX_COLOR_PATTERN.test(val)).toBe(true);
      }
    }
    expect(SHINYSYN_CHART_COLORS.trackQueryFill).toBe("#69a3b2");
    expect(SHINYSYN_CHART_COLORS.trackSubjectFill).toBe("#b27869");
    expect(SHINYSYN_CHART_COLORS.trackStroke).toBe("#000000");
    expect(SHINYSYN_CHART_COLORS.forwardFill).toBe("#808080");
    expect(SHINYSYN_CHART_COLORS.reverseFill).toBe("#808080");
    expect(SHINYSYN_CHART_COLORS.hoverFill).toBe("#d47360");
    expect(SHINYSYN_CHART_COLORS.selectedFill).toBe("#c45542");
    expect(SHINYSYN_CHART_STYLE.trackHeight).toBe(15);
    expect(SHINYSYN_CHART_STYLE.trackCornerRadius).toBe(5);
    expect(SHINYSYN_CHART_STYLE.trackStrokeWidth).toBe(2);
    expect(SHINYSYN_CHART_STYLE.trackOpacity).toBe(0.8);
    expect(SHINYSYN_CHART_STYLE.gap).toBe(10);
    expect(SHINYSYN_CHART_STYLE.opacity).toBe(0.6);

    const doc = new FakeDocument();
    const { container } = createFakeContainer(doc, { width: 800, height: 400 });
    const mockGl = createMockWebGLAdapter(doc);
    const created = await createParallelChartInternal(
      container as unknown as HTMLElement,
      {
        ...SHINYSYN_CHART_STYLE,
        dataset: compactDatasets["eligible-reverse-unequal"]!.unfiltered,
        label: "ShinySyn Style Chart",
        backend: "auto",
      },
      { createWebglAdapter: () => mockGl.adapter },
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(mockGl.renderedFrames.length).toBeGreaterThanOrEqual(1);
    const st = mockGl.renderedFrames[0]!.state.style;
    expect(st.colors).toEqual(SHINYSYN_CHART_COLORS);
    expect(st.trackCornerRadius).toBe(5);
    expect(st.trackStrokeWidth).toBe(2);
    expect(st.trackOpacity).toBe(0.8);
    created.value.dispose();

    // Canvas 2D uses roundRect for rounded chromosome tracks and renders selection fill
    const { container: c2d } = createFakeContainer(doc, { width: 800, height: 400 });
    const created2d = await createParallelChart(c2d as unknown as HTMLElement, {
      ...SHINYSYN_CHART_STYLE,
      dataset: compactDatasets["eligible-reverse-unequal"]!.unfiltered,
      label: "ShinySyn Canvas2D Chart",
      backend: "canvas",
    });
    expect(created2d.ok).toBe(true);
    if (!created2d.ok) return;
    const canvas = c2d.querySelector("canvas")!;
    const blockId = compactDatasets["eligible-reverse-unequal"]!.unfiltered.blocks[0]!.id;
    canvas.ctx2dCalls.length = 0;
    expect(created2d.value.selectBlock(blockId).ok).toBe(true);
    const firstRoundRectIdx = canvas.ctx2dCalls.findIndex((c) => c.method === "roundRect");
    let lastBezierIdx = -1;
    for (let i = canvas.ctx2dCalls.length - 1; i >= 0; i--) {
      if (canvas.ctx2dCalls[i]!.method === "bezierCurveTo") {
        lastBezierIdx = i;
        break;
      }
    }
    expect(firstRoundRectIdx).toBeGreaterThan(-1);
    expect(lastBezierIdx).toBeGreaterThan(-1);
    expect(firstRoundRectIdx).toBeGreaterThan(lastBezierIdx);
    created2d.value.dispose();

    // Invalid track/highlight style options fail atomically before mounting DOM
    const { container: cBad } = createFakeContainer(doc, { width: 800, height: 400 });
    const bad = await createParallelChart(cBad as unknown as HTMLElement, {
      dataset: compactDatasets["eligible-reverse-unequal"]!.unfiltered,
      label: "Invalid Style Chart",
      backend: "canvas",
      trackCornerRadius: -1,
      trackStrokeWidth: -2,
      trackOpacity: 1.5,
      colors: { hoverFill: "red", selectedFill: "rgb(255,0,0)" },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.diagnostics.every((d) => d.code === "invalid-style")).toBe(true);
      expect(bad.diagnostics.length).toBe(5);
    }
    expect(cBad.children).toHaveLength(0);
  });
});
