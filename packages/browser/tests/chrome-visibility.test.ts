import { describe, expect, it } from "vitest";
import { createParallelChartInternal } from "../src/chart.js";
import { createCircularChartInternal } from "../src/circular-chart.js";
import {
  createCircularChart,
  createDensityChart,
  createDotplotChart,
  createMicroChart,
  createParallelChart,
} from "../src/index.js";
import {
  createFakeContainer,
  createFailingAdapter,
  FakeDocument,
  type FakeElement,
  loadCompactDatasets,
} from "./helpers/fake-dom.js";

const dataset = loadCompactDatasets()["scope-mapping"]!.unfiltered;
const querySeq = dataset.comparison.query.sequenceIds[0]!;
const microQueryRegion = {
  sequence: { assemblyId: dataset.comparison.query.assemblyId, sequenceId: querySeq },
  start: 0,
  end: 1000,
};

function makeHost(): { readonly doc: FakeDocument; readonly container: FakeElement } {
  const doc = new FakeDocument();
  const { container } = createFakeContainer(doc, { width: 800, height: 400 });
  return { doc, container };
}

function byRole(root: FakeElement, role: string): FakeElement {
  const el = root.querySelector(`[data-role="${role}"]`);
  if (!el) throw new Error(`Missing [data-role="${role}"]`);
  return el;
}

describe("showControls (default true) & showSummary (default false) across all 5 views", () => {
  it("parallel: toggles controls and summary independently at create and update, and rejects non-booleans", async () => {
    const { container } = makeHost();
    const res = await createParallelChart(container as unknown as HTMLElement, {
      dataset,
      label: "Parallel chrome",
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    // Defaults: controls visible, summary/details/status hidden
    expect(byRole(container, "block-list").style.display).toBe("block");
    expect(byRole(container, "clear-selection").style.display).toBe("");
    expect(byRole(container, "semantic-summary").style.display).toBe("none");
    expect(byRole(container, "details").style.display).toBe("none");
    expect(byRole(container, "status").style.display).toBe("none");

    // Toggle both via update (must not be skipped by no-op short-circuit)
    const u1 = await chart.update({ options: { showControls: false, showSummary: true } });
    expect(u1.ok).toBe(true);
    expect(byRole(container, "block-list").style.display).toBe("none");
    expect(byRole(container, "clear-selection").style.display).toBe("none");
    expect(byRole(container, "semantic-summary").style.display).toBe("");
    expect(byRole(container, "details").style.display).toBe("");
    expect(byRole(container, "status").style.display).toBe("");

    // Both hidden
    const u2 = await chart.update({ options: { showControls: false, showSummary: false } });
    expect(u2.ok).toBe(true);
    expect(byRole(container, "block-list").style.display).toBe("none");
    expect(byRole(container, "semantic-summary").style.display).toBe("none");
    expect(byRole(container, "status").style.display).toBe("none");

    // Non-boolean rejected without mutating committed state
    const bad = await chart.update({
      options: { showControls: "no" as unknown as boolean },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.diagnostics[0]).toMatchObject({ code: "invalid-option", path: ["showControls"] });
    }
    expect(byRole(container, "block-list").style.display).toBe("none");

    chart.dispose();
  });

  it("circular: toggles controls and summary independently at create and update", async () => {
    const { container } = makeHost();
    const res = await createCircularChart(container as unknown as HTMLElement, {
      dataset,
      label: "Circular chrome",
      backend: "canvas",
      showControls: false,
      showSummary: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    expect(byRole(container, "block-list").style.display).toBe("none");
    expect(byRole(container, "clear-selection").style.display).toBe("none");
    expect(byRole(container, "semantic-summary").style.display).toBe("");
    expect(byRole(container, "details").style.display).toBe("");
    expect(byRole(container, "status").style.display).toBe("");

    const u1 = await chart.update({ options: { showControls: true, showSummary: false } });
    expect(u1.ok).toBe(true);
    expect(byRole(container, "block-list").style.display).toBe("block");
    expect(byRole(container, "clear-selection").style.display).toBe("");
    expect(byRole(container, "semantic-summary").style.display).toBe("none");
    expect(byRole(container, "details").style.display).toBe("none");
    expect(byRole(container, "status").style.display).toBe("none");

    chart.dispose();
  });

  it("density: decouples brush controls from brush summary, hint, and status across all 4 states", async () => {
    const { container } = makeHost();
    const res = await createDensityChart(container as unknown as HTMLElement, {
      dataset,
      label: "Density chrome",
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    // Default (true, false)
    expect(byRole(container, "density-controls").style.display).toBe("flex");
    expect(byRole(container, "brush-control").style.display).toBe("");
    expect(byRole(container, "clear-brush").style.display).toBe("");
    expect(byRole(container, "brush-summary").style.display).toBe("none");
    expect(byRole(container, "brush-hint").style.display).toBe("none");
    expect(byRole(container, "status").style.display).toBe("none");

    // (false, true): summary + hint stay visible even when controls are hidden
    const u1 = await chart.update({ options: { showControls: false, showSummary: true } });
    expect(u1.ok).toBe(true);
    expect(byRole(container, "density-controls").style.display).toBe("flex");
    expect(byRole(container, "brush-control").style.display).toBe("none");
    expect(byRole(container, "clear-brush").style.display).toBe("none");
    expect(byRole(container, "brush-summary").style.display).toBe("");
    expect(byRole(container, "brush-hint").style.display).toBe("");
    expect(byRole(container, "status").style.display).toBe("");

    // (false, false): entire bar collapses
    const u2 = await chart.update({ options: { showControls: false, showSummary: false } });
    expect(u2.ok).toBe(true);
    expect(byRole(container, "density-controls").style.display).toBe("none");
    expect(byRole(container, "status").style.display).toBe("none");

    chart.dispose();
  });

  it("micro: decouples selection/zoom controls from selection-details and status", async () => {
    const { container } = makeHost();
    const res = await createMicroChart(container as unknown as HTMLElement, {
      dataset,
      label: "Micro chrome",
      queryRegion: microQueryRegion,
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    expect(byRole(container, "micro-controls").style.display).toBe("flex");
    expect(byRole(container, "micro-item-list").style.display).toBe("");
    expect(byRole(container, "zoom-in").style.display).toBe("");
    expect(byRole(container, "selection-details").style.display).toBe("none");
    expect(byRole(container, "status").style.display).toBe("none");

    const u1 = await chart.update({ options: { showControls: false, showSummary: true } });
    expect(u1.ok).toBe(true);
    expect(byRole(container, "micro-controls").style.display).toBe("flex");
    expect(byRole(container, "micro-item-list").style.display).toBe("none");
    expect(byRole(container, "zoom-in").style.display).toBe("none");
    expect(byRole(container, "selection-details").style.display).toBe("");
    expect(byRole(container, "status").style.display).toBe("");

    const u2 = await chart.update({ options: { showControls: false, showSummary: false } });
    expect(u2.ok).toBe(true);
    expect(byRole(container, "micro-controls").style.display).toBe("none");

    chart.dispose();
  });

  it("dotplot: decouples bounds editor from viewport-summary and status", async () => {
    const { container } = makeHost();
    const res = await createDotplotChart(container as unknown as HTMLElement, {
      dataset,
      label: "Dotplot chrome",
      backend: "canvas",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const chart = res.value;

    const controls = byRole(container, "dotplot-controls");
    const editor = controls.children.find((c) => c.getAttribute("role") === "group") ?? null;
    expect(editor).not.toBeNull();
    expect(controls.style.display).toBe("flex");
    expect(editor!.style.display).toBe("flex");
    expect(byRole(container, "viewport-summary").style.display).toBe("none");
    expect(byRole(container, "status").style.display).toBe("none");

    const u1 = await chart.update({ options: { showControls: false, showSummary: true } });
    expect(u1.ok).toBe(true);
    expect(byRole(container, "dotplot-controls").style.display).toBe("flex");
    expect(editor!.style.display).toBe("none");
    expect(byRole(container, "viewport-summary").style.display).toBe("");
    expect(byRole(container, "status").style.display).toBe("");

    const u2 = await chart.update({ options: { showControls: false, showSummary: false } });
    expect(u2.ok).toBe(true);
    expect(byRole(container, "dotplot-controls").style.display).toBe("none");

    chart.dispose();
  });

  it("parallel and circular still surface [data-role=error] on render-error when showSummary is false", async () => {
    const pHost = makeHost();
    const pRes = await createParallelChartInternal(
      pHost.container as unknown as HTMLElement,
      { dataset, label: "Parallel err", backend: "auto", showSummary: false },
      {
        createWebglAdapter: () => createFailingAdapter("pixi-webgl", "init"),
        createCanvasAdapter: () => createFailingAdapter("canvas2d", "init"),
      },
    );
    expect(pRes.ok).toBe(true);
    if (pRes.ok) {
      expect(pRes.value.getStatus().state).toBe("render-error");
      expect(byRole(pHost.container, "status").style.display).toBe("none");
      expect(byRole(pHost.container, "error").style.display).toBe("block");
      expect(byRole(pHost.container, "error").textContent.length).toBeGreaterThan(0);
      pRes.value.dispose();
    }

    const cHost = makeHost();
    const cRes = await createCircularChartInternal(
      cHost.container as unknown as HTMLElement,
      { dataset, label: "Circular err", backend: "auto", showSummary: false },
      {
        createWebglAdapter: () => createFailingAdapter("pixi-webgl", "init"),
        createCanvasAdapter: () => createFailingAdapter("canvas2d", "init"),
      },
    );
    expect(cRes.ok).toBe(true);
    if (cRes.ok) {
      expect(cRes.value.getStatus().state).toBe("render-error");
      expect(byRole(cHost.container, "status").style.display).toBe("none");
      expect(byRole(cHost.container, "error").style.display).toBe("block");
      expect(byRole(cHost.container, "error").textContent.length).toBeGreaterThan(0);
      cRes.value.dispose();
    }
  });
});
