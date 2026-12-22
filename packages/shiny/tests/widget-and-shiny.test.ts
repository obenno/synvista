import { describe, expect, it } from "vitest";
import type { BrowserResult, ChartStatus, ParallelChart } from "@synvista/browser";
import {
  SYNVISTA_PROXY_MESSAGE_TYPE,
  createSynvistaBridge,
  packSynvistaColumnar,
} from "../src/index.js";
import { createFakeShiny, createHostElement, makeTestDataset } from "./helpers/test-env.js";

describe("@synvista/shiny widget controller, Shiny inputs, and proxy commands", () => {
  it("mounts all 5 views via real @synvista/browser charts, emits _status, handles resize, and disposes idempotently", async () => {
    const shiny = createFakeShiny();
    const bridge = createSynvistaBridge({ shiny: shiny.runtime });
    const dataset = makeTestDataset();
    const columnar = packSynvistaColumnar(dataset);

    const viewCases = [
      {
        id: "w-parallel",
        view: "parallel" as const,
        options: { backend: "canvas", label: "Parallel" },
      },
      {
        id: "w-circular",
        view: "circular" as const,
        options: { backend: "canvas", label: "Circular" },
      },
      {
        id: "w-density",
        view: "density" as const,
        options: {
          backend: "canvas",
          label: "Density",
          side: "query",
          sequence: { assemblyId: "aq", sequenceId: "Q1" },
        },
      },
      {
        id: "w-micro",
        view: "micro" as const,
        options: {
          backend: "canvas",
          label: "Micro",
          queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
        },
      },
      {
        id: "w-dotplot",
        view: "dotplot" as const,
        options: { backend: "canvas", label: "Dotplot" },
      },
    ];

    for (const tc of viewCases) {
      const host = createHostElement(tc.id, { width: 640, height: 320 });
      const widget = bridge.createWidget(host.el, { width: 640, height: 320 });
      const mounted = await widget.renderValue({
        view: tc.view,
        dataset: columnar,
        options: tc.options,
      });

      expect(mounted.ok, `${tc.view}: ${JSON.stringify(mounted)}`).toBe(true);
      if (!mounted.ok) continue;
      expect(mounted.value.state).toBe("ready");
      expect(mounted.value.activeBackend).toBe("canvas2d");
      expect(widget.getView()).toBe(tc.view);
      expect(bridge.getWidget(tc.id)).toBe(widget);

      // Resize through htmlwidgets lifecycle
      host.raw.setRect({ width: 520, height: 280 });
      const resized = await widget.resize(520, 280);
      expect(resized.ok).toBe(true);
      if (resized.ok && resized.value) {
        expect(resized.value.width).toBe(520);
        expect(resized.value.height).toBe(280);
      }

      // Status event emitted under <id>_status
      const statusEvents = shiny.inputs.filter((i) => i.name === `${tc.id}_status`);
      expect(statusEvents.length).toBeGreaterThanOrEqual(1);

      widget.dispose();
      widget.dispose(); // idempotent
      expect(widget.disposed).toBe(true);
      expect(bridge.getWidget(tc.id)).toBeNull();
    }

    bridge.dispose();
  });

  it("emits _select, _brush, _viewport, _focus, and _status to Shiny and runs cleanly in standalone non-Shiny mode", async () => {
    const shiny = createFakeShiny();
    const bridge = createSynvistaBridge({ shiny: shiny.runtime });
    const dataset = makeTestDataset();

    // 1. Macro _select
    const macroHost = createHostElement("macro1");
    const macroWidget = bridge.createWidget(macroHost.el);
    await macroWidget.renderValue({
      view: "parallel",
      dataset,
      options: { backend: "canvas" },
    });
    const selRes = await bridge.handleProxyMessage({
      id: "macro1",
      action: "selectBlock",
      blockId: "blk-1",
    });
    expect(selRes.ok).toBe(true);
    const selectEvent = shiny.inputs.find((i) => i.name === "macro1_select");
    expect(selectEvent?.value).toMatchObject({
      outputId: "macro1",
      view: "parallel",
      kind: "block",
      blockId: "blk-1",
      datasetId: "shiny-test-ds",
      revision: "r1",
    });
    expect(selectEvent?.options).toEqual({ priority: "event" });

    // 2. Density _brush
    const densityHost = createHostElement("dens1");
    const densityWidget = bridge.createWidget(densityHost.el);
    await densityWidget.renderValue({
      view: "density",
      dataset,
      options: {
        backend: "canvas",
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
      },
    });
    const brushRes = await bridge.handleProxyMessage({
      id: "dens1",
      action: "setBrushWindow",
      window: { start: 1000, end: 5000 },
    });
    expect(brushRes.ok).toBe(true);
    const brushEvent = shiny.inputs.find((i) => i.name === "dens1_brush");
    expect(brushEvent?.value).toMatchObject({
      outputId: "dens1",
      view: "density",
      window: { start: 1000, end: 5000 },
    });

    const clearRes = await bridge.handleProxyMessage({ id: "dens1", action: "clearBrush" });
    expect(clearRes.ok).toBe(true);
    const brushEvents = shiny.inputs.filter((i) => i.name === "dens1_brush");
    expect(
      (brushEvents[brushEvents.length - 1]?.value as Record<string, unknown>).window,
    ).toBeNull();

    // 3. Micro _focus + _viewport (zoom) + resetZoom
    const microHost = createHostElement("micro1");
    const microWidget = bridge.createWidget(microHost.el);
    await microWidget.renderValue({
      view: "micro",
      dataset,
      options: {
        backend: "canvas",
        queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      },
    });
    const centerRes = await bridge.handleProxyMessage({
      id: "micro1",
      action: "centerOnFeature",
      feature: { annotationSetId: "annq", featureId: "qf2" },
      options: { windowSpan: 4000 },
    });
    expect(centerRes.ok).toBe(true);
    const focusEvent = shiny.inputs.find((i) => i.name === "micro1_focus");
    expect(focusEvent?.value).toMatchObject({
      outputId: "micro1",
      view: "micro",
      feature: { annotationSetId: "annq", featureId: "qf2" },
    });
    const microReset = await bridge.handleProxyMessage({ id: "micro1", action: "resetZoom" });
    expect(microReset.ok).toBe(true);

    // 4. Dotplot _viewport + setViewport + resetZoom
    const dotHost = createHostElement("dot1");
    const dotWidget = bridge.createWidget(dotHost.el);
    await dotWidget.renderValue({
      view: "dotplot",
      dataset,
      options: { backend: "canvas" },
    });
    const vpRes = await bridge.handleProxyMessage({
      id: "dot1",
      action: "setViewport",
      viewport: { xDomain: { start: 0, end: 15000 }, yDomain: { start: 0, end: 15000 } },
    });
    expect(vpRes.ok).toBe(true);
    const vpEvent = shiny.inputs.find((i) => i.name === "dot1_viewport");
    expect(vpEvent?.value).toMatchObject({
      outputId: "dot1",
      view: "dotplot",
      isZoomed: true,
    });
    const dotReset = await bridge.handleProxyMessage({ id: "dot1", action: "resetZoom" });
    expect(dotReset.ok).toBe(true);

    // 5. Standalone non-Shiny mode (shiny: null) — zero throws, charts fully functional
    const standalone = createSynvistaBridge({ shiny: null });
    expect(standalone.attachShiny(null)).toBe(false);
    const soloHost = createHostElement("solo1");
    const soloWidget = standalone.createWidget(soloHost.el);
    const soloMount = await soloWidget.renderValue({
      view: "parallel",
      dataset,
      options: { backend: "canvas" },
    });
    expect(soloMount.ok).toBe(true);
    const soloSelect = await standalone.handleProxyMessage({
      id: "solo1",
      action: "selectBlock",
      blockId: "blk-2",
    });
    expect(soloSelect.ok).toBe(true);

    bridge.dispose();
    standalone.dispose();
  });

  it("handles atomic same-view updates, preserves valid state on invalid updates, supports proxy exportSvg/exportPng, and fences dispose during pending async mount", async () => {
    const shiny = createFakeShiny();
    const downloads: Array<{ filename: string; mimeType?: string }> = [];
    const bridge = createSynvistaBridge({
      shiny: shiny.runtime,
      factories: {
        downloadBlob(_data, filename, mimeType) {
          downloads.push(mimeType !== undefined ? { filename, mimeType } : { filename });
          return { ok: true, value: null, diagnostics: [] };
        },
      },
    });

    const host = createHostElement("w-atomic");
    const widget = bridge.createWidget(host.el);
    const r1 = makeTestDataset({ revision: "r1" });
    const r2 = makeTestDataset({ revision: "r2" });

    const m1 = await widget.renderValue({
      view: "parallel",
      dataset: r1,
      options: { backend: "canvas" },
    });
    expect(m1.ok).toBe(true);
    const firstChart = widget.getChart();

    // Atomic same-view update reuses same chart instance and updates revision
    const u2 = await bridge.handleProxyMessage({
      id: "w-atomic",
      action: "update",
      dataset: r2,
      options: { opacity: 0.75 },
    });
    expect(u2.ok).toBe(true);
    expect(widget.getChart()).toBe(firstChart);
    expect(widget.getDataset()?.revision).toBe("r2");

    // Invalid candidate update fails cleanly and preserves r2 state
    const badUpdate = await widget.renderValue({
      view: "parallel",
      dataset: "{bad json",
    });
    expect(badUpdate.ok).toBe(false);
    expect(widget.getDataset()?.revision).toBe("r2");
    expect(widget.getStatus()?.state).toBe("ready");

    // Proxy exportSvg & exportPng
    const svgRes = await bridge.handleProxyMessage({
      id: "w-atomic",
      action: "exportSvg",
      filename: "macro.svg",
      download: true,
    });
    expect(svgRes.ok).toBe(true);
    if (svgRes.ok) {
      expect((svgRes.value as { svg: string }).svg).toContain("<svg");
    }
    const pngRes = await bridge.handleProxyMessage({
      id: "w-atomic",
      action: "exportPng",
      filename: "macro.png",
      download: true,
    });
    expect(pngRes.ok).toBe(true);
    expect(downloads).toEqual([
      { filename: "macro.svg", mimeType: "image/svg+xml" },
      { filename: "macro.png", mimeType: "image/png" },
    ]);

    // Proxy message handler registered under "synvista:proxy"
    expect(shiny.handlers.has(SYNVISTA_PROXY_MESSAGE_TYPE)).toBe(true);

    // Unknown widget / wrong action diagnostics
    const unknownRes = await bridge.handleProxyMessage({
      id: "does-not-exist",
      action: "resetZoom",
    });
    expect(unknownRes.ok).toBe(false);
    if (!unknownRes.ok) {
      expect(unknownRes.diagnostics[0]?.code).toBe("unknown-widget");
    }

    const wrongAction = await bridge.handleProxyMessage({
      id: "w-atomic",
      action: "setBrushWindow",
      window: { start: 0, end: 100 },
    });
    expect(wrongAction.ok).toBe(false);
    if (!wrongAction.ok) {
      expect(wrongAction.diagnostics[0]?.code).toBe("unsupported-action");
    }

    // Disposal before async mount settles MUST immediately dispose the late-resolving chart
    let resolveLateMount!: (res: BrowserResult<ParallelChart>) => void;
    let lateChartDisposed = false;
    const raceBridge = createSynvistaBridge({
      shiny: null,
      factories: {
        createParallelChart() {
          return new Promise<BrowserResult<ParallelChart>>((resolve) => {
            resolveLateMount = resolve;
          });
        },
      },
    });
    const raceHost = createHostElement("w-race");
    const raceWidget = raceBridge.createWidget(raceHost.el);
    const pendingMount = raceWidget.renderValue({ view: "parallel", dataset: r1 });

    // Dispose while mount is still pending
    raceWidget.dispose();

    const fakeChart: ParallelChart = {
      instanceId: "late-chart",
      async update() {
        return { ok: true, value: {} as ChartStatus, diagnostics: [] };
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
        return { state: "ready" } as ChartStatus;
      },
      resize() {
        return { ok: true, value: {} as ChartStatus, diagnostics: [] };
      },
      exportSvg() {
        return { ok: false, diagnostics: [] };
      },
      async exportPng() {
        return { ok: false, diagnostics: [] };
      },
      on() {
        return { ok: true, value: () => {}, diagnostics: [] };
      },
      dispose() {
        lateChartDisposed = true;
        return { ok: true, value: null, diagnostics: [] };
      },
    };

    resolveLateMount({ ok: true, value: fakeChart, diagnostics: [] });
    const raceRes = await pendingMount;
    expect(raceRes.ok).toBe(false);
    expect(lateChartDisposed).toBe(true);
    expect(raceWidget.getChart()).toBeNull();

    bridge.dispose();
    raceBridge.dispose();
  });
});
