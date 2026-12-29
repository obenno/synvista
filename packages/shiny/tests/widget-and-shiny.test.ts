import { describe, expect, it } from "vitest";
import type {
  BrowserResult,
  ChartPngExportResult,
  ChartStatus,
  MicroChartStatus,
  ParallelChart,
} from "@axonflux/synvista-browser";
import type { SyntenyDataset } from "@axonflux/synvista-core";
import {
  SYNVISTA_PROXY_MESSAGE_TYPE,
  createLinkRegistry,
  createSynvistaBridge,
  createSynvistaWidget,
  packSynvistaColumnar,
  type RegisteredWidgetEntry,
  type SynvistaLinkRegistry,
} from "../src/index.js";
import { createFakeShiny, createHostElement, makeTestDataset } from "./helpers/test-env.js";

describe("@axonflux/synvista-shiny widget controller, Shiny inputs, and proxy commands", () => {
  it.each([
    ["parallel", "visibleBlockIds", "blk-1"],
    ["circular", "visibleBlockIds", "blk-1"],
    ["dotplot", "blockIds", "blk-1"],
    ["density", "pairIds", "p1"],
    ["micro", "pairIds", "p1"],
  ] as const)(
    "%s gives an indexed filter remedy and accepts a corrected retry",
    async (view, field, id) => {
      const widget = createSynvistaWidget(createHostElement(view).el, { id: view });
      const dataset = makeTestDataset();
      const options =
        view === "density" ? { backend: "canvas", metric: "anchor-count" } : { backend: "canvas" };
      expect((await widget.renderValue({ view, dataset, options })).ok).toBe(true);
      const update = (ids: string[]) =>
        widget.handleProxy({
          id: view,
          action: "update",
          dataset: { ...dataset, revision: "next" },
          options: { [field]: ids },
        });
      expect(await update([id, "missing"])).toMatchObject({
        ok: false,
        diagnostics: [
          {
            code: "unresolved-reference",
            path: [field, 1],
            message: expect.stringMatching(/missing.*(Choose|Remove).*revision/i),
          },
        ],
      });
      expect(widget.getStatus()?.revision).toBe("r1");
      expect(await update([id])).toMatchObject({ ok: true, value: { revision: "next" } });
      widget.dispose();
    },
  );
  it("keeps a newer SVG failure visible when an earlier PNG completes", async () => {
    const shiny = createFakeShiny();
    const host = createHostElement("dot");
    const id = "dot";
    const widget = createSynvistaWidget(host.el, { id, getShiny: () => shiny.runtime });
    await widget.renderValue({
      view: "dotplot",
      dataset: makeTestDataset(),
      options: { backend: "canvas" },
    });
    const png = { id, action: "exportPng" as const, download: false };
    const pending = widget.handleProxy(png);
    const failed = await widget.handleProxy({
      id,
      action: "exportSvg",
      download: false,
      options: { maxVectorPoints: 1 },
    });
    expect(failed).toMatchObject({ ok: false, diagnostics: [{ code: "resource-limit" }] });
    await pending;
    expect(host.raw.children).toHaveLength(2);
    expect(shiny.inputs.at(-1)?.value).toMatchObject({ reason: "export-failed" });
    expect((await widget.handleProxy(png)).ok).toBe(true);
    expect(host.raw.children).toHaveLength(1);
    widget.dispose();
  });
  it("reports proxy validation failures on the widget's status channel and stays silent after disposal", async () => {
    const shiny = createFakeShiny();
    const bridge = createSynvistaBridge({ shiny: shiny.runtime });
    const host = createHostElement("module-plot");
    const widget = bridge.createWidget(host.el);
    const id = widget.id;
    for (const message of [
      { action: "update", view: "parallel" },
      { action: "resetZoom" },
    ] as const) {
      const res = await bridge.handleProxyMessage({ id, ...message });
      expect(res.ok).toBe(false);
      expect(shiny.inputs.at(-1)).toMatchObject({
        name: `${id}_status`,
        value: { state: "error", diagnostics: res.diagnostics },
      });
    }
    await widget.renderValue({
      view: "parallel",
      dataset: makeTestDataset(),
      options: { backend: "canvas" },
    });
    const before = widget.getStatus();
    for (const message of [
      { action: "update", view: "unknown" },
      { action: "resetZoom" },
      { action: "clearBrush" },
      { action: "setBrushWindow" },
      { action: "centerOnFeature" },
      { action: "setViewport" },
      { action: "unknown" },
    ] as const) {
      const res = await bridge.handleProxyMessage({ id, ...message });
      expect(res.ok).toBe(false);
      expect(shiny.inputs.at(-1)).toMatchObject({
        name: `${id}_status`,
        value: { state: "error", diagnostics: res.diagnostics },
      });
      expect(widget.getStatus()).toEqual(before);
    }
    bridge.dispose();
    const count = shiny.inputs.length;
    await widget.handleProxy({ id, action: "resetZoom" });
    expect(shiny.inputs).toHaveLength(count);
  });
  it("directs widget callers to exactly one options wrapper on mount and retry", async () => {
    const widget = createSynvistaWidget(createHostElement("macro").el, { id: "macro" });
    const view = "parallel";
    const dataset = makeTestDataset();
    const options = { colors: { forwardFill: "#abc" } };
    const error = {
      ok: false,
      diagnostics: [
        {
          path: ["options", "options", "colors"],
          message: expect.stringContaining("Use options.colors"),
        },
      ],
    };
    expect(await widget.renderValue({ view, dataset, options: { options } })).toMatchObject(error);
    expect(
      (await widget.renderValue({ view, dataset, options: { backend: "canvas", ...options } })).ok,
    ).toBe(true);
    const proxy = { id: widget.id, action: "update" as const };
    expect(await widget.handleProxy({ ...proxy, options: { options } })).toMatchObject(error);
    expect((await widget.handleProxy({ ...proxy, options })).ok).toBe(true);
    widget.dispose();
  });
  it.each(["renderValue", "proxy"])(
    "%s keeps committed revision identities across view changes",
    async (entry) => {
      const shiny = createFakeShiny();
      const bridge = createSynvistaBridge({ shiny: shiny.runtime });
      const host = createHostElement("macro");
      const widget = bridge.createWidget(host.el);
      const dataset = makeTestDataset();
      const changed = {
        ...dataset,
        sequences: dataset.sequences.map((s) => (s.id === "Q1" ? { ...s, length: 21000 } : s)),
      };
      const options = { backend: "canvas" };
      const change = (dataset: SyntenyDataset) =>
        entry === "proxy"
          ? widget.handleProxy({
              id: widget.id,
              action: "update",
              view: "circular",
              dataset,
              options,
            })
          : widget.renderValue({ view: "circular", dataset, options, outputId: "other" });
      await widget.renderValue({
        view: "parallel",
        dataset,
        options,
        links: [
          {
            kind: "macro-density-micro",
            id: "owned",
            macroId: widget.id,
            densityId: "d",
            microId: "m",
          },
        ],
      });
      await widget.handleProxy({ id: widget.id, action: "selectBlock", blockId: "blk-1" });
      const chart = widget.getChart() as ParallelChart;
      const original = widget.getDataset();
      const conflict = {
        ok: false,
        diagnostics: [
          {
            code: "revision-fingerprint-mismatch",
            path: ["dataset", "revision"],
            message: expect.stringContaining("new revision"),
          },
        ],
      };
      expect(await change(changed)).toMatchObject(conflict);
      expect(widget.getChart()).toBe(chart);
      expect(widget.getDataset()).toBe(original);
      expect(chart.getSelection()).toMatchObject({ blockId: "blk-1" });
      expect(bridge.getLinkStatus("owned")).toBe("pending");
      expect(shiny.inputs.at(-1)).toMatchObject({
        name: "macro_status",
        value: { state: "error", diagnostics: conflict.diagnostics },
      });
      expect(host.raw.children).toHaveLength(2);
      const fresh = { ...changed, revision: "r2" };
      expect(
        (
          await widget.renderValue({
            view: "circular",
            dataset: { ...dataset, revision: "r2" },
            options: { height: -1 },
          })
        ).ok,
      ).toBe(false);
      expect(await change(fresh)).toMatchObject({ ok: true, value: { revision: "r2" } });
      expect(host.raw.children).toHaveLength(1);
      expect(await change(changed)).toMatchObject(conflict);
      expect(widget.getDataset()?.revision).toBe("r2");
      expect((await change({ ...changed, datasetId: "other" })).ok).toBe(true);
      bridge.dispose();
    },
  );
  it("rejects a widget or proxy color outside options and supports standalone retry and disposal", async () => {
    const host = createHostElement("standalone");
    const widget = createSynvistaWidget(host.el, { id: "standalone" });
    const dataset = makeTestDataset();
    const payload = { view: "parallel" as const, dataset, options: { backend: "canvas" } };
    const colors = { forwardFill: "#abc" };
    const error = {
      ok: false,
      diagnostics: [{ path: ["colors"], message: expect.stringContaining("options.colors") }],
    };
    expect(await widget.renderValue({ ...payload, ...{ colors } })).toMatchObject(error);
    expect(widget.getChart()).toBeNull();
    expect((await widget.renderValue(payload)).ok).toBe(true);
    const update = { action: "update" as const, id: widget.id };
    const status = widget.getStatus();
    expect(await widget.handleProxy({ ...update, ...{ colors } })).toMatchObject(error);
    expect(widget.getStatus()).toEqual(status);
    expect((await widget.handleProxy({ ...update, options: { colors } })).ok).toBe(true);
    expect((await widget.resize(540, 350)).ok).toBe(true);
    expect(
      (await widget.handleProxy({ id: widget.id, action: "selectBlock", blockId: "absent" })).ok,
    ).toBe(false);
    widget.dispose();
    expect(host.raw.children).toHaveLength(0);
  });
  it("checks settings for the target view before replacing data, selection or owned links", async () => {
    const bridge = createSynvistaBridge();
    const widget = bridge.createWidget(createHostElement("macro").el);
    const dataset = makeTestDataset();
    const next = makeTestDataset({ revision: "r2" });
    const options = { backend: "canvas" };
    const view = "parallel";
    const links = [
      {
        kind: "macro-density-micro" as const,
        id: "owned",
        macroId: widget.id,
        densityId: "d",
        microId: "m",
      },
    ];
    await widget.renderValue({ view, dataset, options, links });
    await widget.handleProxy({ id: widget.id, action: "selectBlock", blockId: "blk-1" });
    const chart = widget.getChart() as ParallelChart;
    const proxy = { id: widget.id, action: "update" as const, dataset: next };
    const error = (key: string) => ({
      ok: false,
      diagnostics: [{ path: [key], message: expect.stringContaining(`options.${key}`) }],
    });
    const filter = { visibleBlockIds: ["blk-1"] };
    expect(await widget.renderValue({ view, dataset: next, ...filter })).toMatchObject(
      error("visibleBlockIds"),
    );
    expect(await widget.handleProxy({ ...proxy, ...filter })).toMatchObject(
      error("visibleBlockIds"),
    );
    for (const [view, key] of [
      ["dotplot", "pointRadius"],
      ["density", "binning"],
      ["micro", "glyph"],
      ["circular", "ringThickness"],
      ["parallel", "sequenceLabels"],
    ] as const) {
      expect(await widget.handleProxy({ ...proxy, view, [key]: -42, links: [] })).toMatchObject(
        error(key),
      );
    }
    expect(widget.getChart()).toBe(chart);
    expect(chart.getSelection()).toMatchObject({ blockId: "blk-1", revision: "r1" });
    expect(widget.getDataset()?.revision).toBe("r1");
    expect(bridge.getLinkStatus("owned")).toBe("pending");
    expect(
      (await widget.handleProxy({ ...proxy, options: filter, ...{ hostMetadata: true } })).ok,
    ).toBe(true);
    expect(chart.getSelection()).toMatchObject({ blockId: "blk-1", revision: "r2" });
    expect(bridge.getLinkStatus("owned")).toBe("pending");
    expect(
      (
        await widget.renderValue({
          view: "dotplot",
          dataset: next,
          options: { ...options, pointRadius: 2 },
        })
      ).ok,
    ).toBe(true);
    bridge.dispose();
  });
  it("mounts all 5 views via real @axonflux/synvista-browser charts, emits _status, handles resize, and disposes idempotently", async () => {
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

  it("routes same-view status and subsequent actions to the last successful outputId", async () => {
    const shiny = createFakeShiny();
    const bridge = createSynvistaBridge({ shiny: shiny.runtime });
    const widget = bridge.createWidget(createHostElement("original").el);
    const render = (revision: string, outputId: string, height = 320) =>
      widget.renderValue({
        view: "parallel",
        dataset: makeTestDataset({ revision }),
        outputId,
        options: { backend: "canvas", height },
      });
    expect((await render("r1", "original")).ok).toBe(true);
    shiny.clearInputs();
    expect((await render("r2", "next")).ok).toBe(true);
    expect(shiny.inputs.find((i) => i.name === "next_status")?.value).toMatchObject({
      outputId: "next",
      revision: "r2",
    });
    expect(shiny.inputs.some((i) => i.name === "original_status")).toBe(false);

    shiny.clearInputs();
    expect((await render("r3", "rejected", -1)).ok).toBe(false);
    expect(shiny.inputs.find((i) => i.name === "next_status")?.value).toMatchObject({
      outputId: "next",
    });
    const selected = await widget.handleProxy({
      id: widget.id,
      action: "selectBlock",
      blockId: "blk-1",
    });
    expect(selected.ok).toBe(true);
    expect(shiny.inputs.find((i) => i.name === "next_select")?.value).toMatchObject({
      outputId: "next",
      revision: "r2",
    });
    expect(shiny.inputs.some((i) => i.name.startsWith("rejected_"))).toBe(false);

    shiny.clearInputs();
    const superseded = render("r4", "stale");
    const latest = widget.renderValue({
      view: "parallel",
      dataset: makeTestDataset({ revision: "r5" }),
    });
    expect(await superseded).toMatchObject({
      ok: false,
      diagnostics: [{ code: "superseded-update" }],
    });
    expect((await latest).ok).toBe(true);
    expect(shiny.inputs.find((i) => i.name === "next_status")?.value).toMatchObject({
      outputId: "next",
      revision: "r5",
    });
    expect(shiny.inputs.some((i) => i.name.startsWith("stale_"))).toBe(false);
    bridge.dispose();
  });

  it("keeps the chart, subscriptions, links and responsive sizing until a replacement succeeds", async () => {
    const shiny = createFakeShiny();
    const bridge = createSynvistaBridge({ shiny: shiny.runtime });
    const host = createHostElement("original", { width: 650, height: 350 });
    const widget = bridge.createWidget(host.el);
    const dataset = makeTestDataset({ revision: "r1" });
    const next = makeTestDataset({ revision: "r2" });
    const mounted = await widget.renderValue({
      view: "parallel",
      dataset,
      options: { backend: "canvas" },
      links: [
        {
          kind: "macro-density-micro",
          id: "owned",
          macroId: "original",
          densityId: "density",
          microId: "micro",
        },
      ],
    });
    expect(mounted.ok).toBe(true);
    const chart = widget.getChart();
    const root = host.raw.children[0];
    const invalid = { backend: "canvas", width: 700, height: -1 };
    const failed = await widget.renderValue({
      view: "circular",
      dataset: next,
      options: invalid,
      outputId: "rejected",
    });
    expect(failed.ok).toBe(false);
    expect(widget.getChart()).toBe(chart);
    expect(host.raw.children).toHaveLength(2);
    expect(host.raw.children).toContain(root);
    expect(widget.getDataset()?.revision).toBe("r1");
    expect(bridge.getLinkStatus("owned")).toBe("pending");
    const failedUpdate = await widget.handleProxy({
      id: widget.id,
      action: "update",
      options: invalid,
    });
    expect(failedUpdate.ok).toBe(false);
    host.raw.setRect({ width: 540, height: 350 });
    expect(await widget.resize(420)).toMatchObject({
      ok: true,
      value: { width: 540, revision: "r1" },
    });
    expect(
      (await widget.handleProxy({ id: widget.id, action: "selectBlock", blockId: "blk-1" })).ok,
    ).toBe(true);
    expect(shiny.inputs.find((i) => i.name === "original_select")?.value).toMatchObject({
      blockId: "blk-1",
      revision: "r1",
    });

    const superseded = widget.renderValue({
      view: "circular",
      dataset: next,
      options: { backend: "canvas" },
    });
    expect(widget.getChart()).toBe(chart);
    const replacement = widget.renderValue({
      view: "dotplot",
      dataset: next,
      options: { backend: "canvas", width: 600 },
    });
    expect(await superseded).toMatchObject({
      ok: false,
      diagnostics: [{ code: "superseded-update" }],
    });
    expect(await replacement).toMatchObject({ ok: true, value: { revision: "r2" } });
    expect(chart?.getStatus().state).toBe("disposed");
    expect(widget.getView()).toBe("dotplot");
    expect(bridge.listLinks()).toHaveLength(0);
    expect(host.raw.children).toHaveLength(1);
    expect(await widget.resize(470)).toMatchObject({ ok: true, value: { width: 470 } });
    widget.dispose();
    expect(host.raw.children).toHaveLength(0);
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

  it("guards async proxy update, exportPng, and resize against disposal/supersession, computes UTF-8 bytes in exportSvg, validates payload options/links/outputId, and detaches shiny:unbound listeners", async () => {
    const r1 = makeTestDataset({ revision: "r1" });
    const r2 = makeTestDataset({ revision: "r2" });
    const r3 = makeTestDataset({ revision: "r3" });

    // 1. Validate malformed payload options/links/outputId without mutating committed state
    const shinyVal = createFakeShiny();
    const valBridge = createSynvistaBridge({ shiny: shinyVal.runtime });
    const valHost = createHostElement("w-val");
    const valWidget = valBridge.createWidget(valHost.el);

    const mountOk = await valWidget.renderValue({
      outputId: "orig-out",
      view: "parallel",
      dataset: r1,
      options: { backend: "canvas" },
    });
    expect(mountOk.ok).toBe(true);

    // Invalid view must NOT mutate committed outputId
    shinyVal.clearInputs();
    const badView = await valWidget.renderValue({
      outputId: "mutated-out",
      view: "bogus" as unknown as "parallel",
      dataset: r2,
    });
    expect(badView.ok).toBe(false);
    expect(shinyVal.inputs.every((i) => i.name.startsWith("orig-out_"))).toBe(true);

    // Non-plain-object options rejected cleanly without mutating state
    for (const badOpts of [[1, 2], "bad", null, 123]) {
      const badOptRes = await valWidget.renderValue({
        view: "parallel",
        dataset: r2,
        options: badOpts as unknown as Record<string, unknown>,
      });
      expect(badOptRes.ok).toBe(false);
      if (!badOptRes.ok) {
        expect(badOptRes.diagnostics[0]?.code).toBe("invalid-payload");
      }
      expect(valWidget.getDataset()?.revision).toBe("r1");
    }

    // Non-array links rejected BEFORE mounting or mutating state
    for (const badLinks of [null, { kind: "density-micro" }, "bad"]) {
      const badLinkRes = await valWidget.renderValue({
        view: "parallel",
        dataset: r2,
        links: badLinks as unknown as [],
      });
      expect(badLinkRes.ok).toBe(false);
      if (!badLinkRes.ok) {
        expect(badLinkRes.diagnostics[0]?.code).toBe("invalid-payload");
      }
      expect(valWidget.getDataset()?.revision).toBe("r1");
    }

    // Invalid link spec surfaces replaceOwnedLinks diagnostic
    const badLinkSpec = await valWidget.renderValue({
      view: "parallel",
      dataset: r2,
      links: [{ kind: "invalid-kind" } as unknown as never],
    });
    expect(badLinkSpec.ok).toBe(false);
    valBridge.dispose();

    // 2. Non-ASCII SVG reports UTF-8 byte count (not UTF-16 .length)
    const nonAsciiSvg =
      '<svg xmlns="http://www.w3.org/2000/svg"><title>Synteny — αβγ 🧬</title></svg>';
    const expectedUtf8Bytes = new TextEncoder().encode(nonAsciiSvg).byteLength;
    expect(expectedUtf8Bytes).toBeGreaterThan(nonAsciiSvg.length);

    let resolvePendingUpdate!: (res: BrowserResult<ChartStatus>) => void;
    let resolvePendingPng!: (res: BrowserResult<ChartPngExportResult>) => void;
    let updateCallCount = 0;
    const downloadCalls: string[] = [];

    const makeControllableChart = (): ParallelChart => {
      const baseStatus = {
        state: "ready",
        activeBackend: "canvas",
        requestedBackend: "canvas",
        datasetId: r1.datasetId,
        revision: r1.revision,
        generation: 1,
        width: 800,
        height: 400,
        dpr: 1,
        emptyLabel: null,
        diagnostics: [],
      } as unknown as ChartStatus;
      return {
        instanceId: "ctrl-chart",
        async update() {
          updateCallCount += 1;
          return new Promise<BrowserResult<ChartStatus>>((resolve) => {
            resolvePendingUpdate = resolve;
          });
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
          return baseStatus;
        },
        resize() {
          return { ok: true, value: baseStatus, diagnostics: [] };
        },
        exportSvg() {
          return {
            ok: true,
            value: { svg: nonAsciiSvg, width: 800, height: 400 },
            diagnostics: [],
          };
        },
        async exportPng() {
          return new Promise((resolve) => {
            resolvePendingPng = resolve;
          });
        },
        on() {
          return { ok: true, value: () => {}, diagnostics: [] };
        },
        dispose() {
          return { ok: true, value: null, diagnostics: [] };
        },
      };
    };

    const shinyRace = createFakeShiny();
    const asyncBridge = createSynvistaBridge({
      shiny: shinyRace.runtime,
      factories: {
        async createParallelChart() {
          return { ok: true, value: makeControllableChart(), diagnostics: [] };
        },
        downloadBlob(_data, filename) {
          downloadCalls.push(filename);
          return { ok: true, value: null, diagnostics: [] };
        },
      },
    });

    const svgHost = createHostElement("w-utf8");
    const svgWidget = asyncBridge.createWidget(svgHost.el);
    await svgWidget.renderValue({ view: "parallel", dataset: r1 });
    shinyRace.clearInputs();
    const svgOut = await asyncBridge.handleProxyMessage({
      id: "w-utf8",
      action: "exportSvg",
      filename: "utf8.svg",
      download: false,
    });
    expect(svgOut.ok).toBe(true);
    const statusEvt = shinyRace.inputs.find((i) => i.name === "w-utf8_status")?.value as {
      exportResult?: { bytes: number };
    };
    expect(statusEvt?.exportResult?.bytes).toBe(expectedUtf8Bytes);

    // 3. Disposal during in-flight proxy exportPng must NOT crash or trigger downloadBlob
    const pngPromise = asyncBridge.handleProxyMessage({
      id: "w-utf8",
      action: "exportPng",
      filename: "should-not-download.png",
      download: true,
    });
    svgWidget.dispose();
    resolvePendingPng({
      ok: true,
      value: {
        blob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
        width: 800,
        height: 400,
        cssWidth: 800,
        cssHeight: 400,
        scale: 2,
      },
      diagnostics: [],
    });
    const pngAfterDispose = await pngPromise;
    expect(pngAfterDispose.ok).toBe(false);
    if (!pngAfterDispose.ok) {
      expect(pngAfterDispose.diagnostics[0]?.code).toBe("disposed-instance");
    }
    expect(downloadCalls).toEqual([]);

    // 4. Disposal during in-flight same-view proxy update must NOT mutate dataset or re-attach links
    const updHost = createHostElement("w-upd-dispose");
    const updWidget = asyncBridge.createWidget(updHost.el);
    await updWidget.renderValue({ view: "parallel", dataset: r1 });
    const pendingProxyUpdate = asyncBridge.handleProxyMessage({
      id: "w-upd-dispose",
      action: "update",
      dataset: r2,
      links: [
        {
          id: "stale-link",
          kind: "density-micro",
          densityId: "d1",
          microId: "m1",
        },
      ],
    });
    updWidget.dispose();
    resolvePendingUpdate({
      ok: true,
      value: { state: "ready" } as ChartStatus,
      diagnostics: [],
    });
    const updDisposeRes = await pendingProxyUpdate;
    expect(updDisposeRes.ok).toBe(false);
    if (!updDisposeRes.ok) {
      expect(updDisposeRes.diagnostics[0]?.code).toBe("disposed-instance");
    }
    expect(updWidget.getDataset()).toBeNull();
    expect(asyncBridge.getLinkStatus("stale-link")).toBeNull();

    // 5. Supersession during in-flight same-view proxy update
    const supHost = createHostElement("w-upd-sup");
    const supWidget = asyncBridge.createWidget(supHost.el);
    await supWidget.renderValue({ view: "parallel", dataset: r1 });
    const firstUpd = asyncBridge.handleProxyMessage({
      id: "w-upd-sup",
      action: "update",
      dataset: r2,
    });
    const resolveFirst = resolvePendingUpdate;
    const secondUpd = asyncBridge.handleProxyMessage({
      id: "w-upd-sup",
      action: "update",
      dataset: r3,
    });
    const resolveSecond = resolvePendingUpdate;
    expect(updateCallCount).toBeGreaterThanOrEqual(2);
    resolveSecond({ ok: true, value: { state: "ready" } as ChartStatus, diagnostics: [] });
    const secondRes = await secondUpd;
    expect(secondRes.ok).toBe(true);
    expect(supWidget.getDataset()?.revision).toBe("r3");

    resolveFirst({ ok: true, value: { state: "ready" } as ChartStatus, diagnostics: [] });
    const firstRes = await firstUpd;
    expect(firstRes.ok).toBe(false);
    if (!firstRes.ok) {
      expect(firstRes.diagnostics[0]?.code).toBe("superseded-update");
    }
    expect(supWidget.getDataset()?.revision).toBe("r3");

    // 6. Disposal during in-flight resize
    const resHost = createHostElement("w-resize-dispose");
    const resWidget = asyncBridge.createWidget(resHost.el);
    await resWidget.renderValue({ view: "parallel", dataset: r1 });
    const pendingResize = resWidget.resize(800, 600);
    resWidget.dispose();
    resolvePendingUpdate({ ok: true, value: { state: "ready" } as ChartStatus, diagnostics: [] });
    const resizeAfterDispose = await pendingResize;
    expect(resizeAfterDispose.ok).toBe(false);
    if (!resizeAfterDispose.ok) {
      expect(resizeAfterDispose.diagnostics[0]?.code).toBe("disposed-instance");
    }

    asyncBridge.dispose();

    // 7. shiny:unbound listener removal across shiny:unbound, bridge.dispose(), and widget replacement
    const trackListeners = (host: ReturnType<typeof createHostElement>) => {
      let activeUnbound = 0;
      const origAdd = host.raw.addEventListener.bind(host.raw);
      const origRemove = host.raw.removeEventListener.bind(host.raw);
      host.raw.addEventListener = (type, fn) => {
        if (type === "shiny:unbound") activeUnbound += 1;
        origAdd(type, fn);
      };
      host.raw.removeEventListener = (type, fn) => {
        if (type === "shiny:unbound") activeUnbound -= 1;
        origRemove(type, fn);
      };
      return () => activeUnbound;
    };

    const unboundBridge = createSynvistaBridge({ shiny: null });
    const htmlFactory = unboundBridge.createHtmlWidgetFactory();

    // Case A: shiny:unbound fires -> removes listener
    const hA = createHostElement("w-unbound-a");
    const countA = trackListeners(hA);
    htmlFactory.factory(hA.el, 400, 300);
    expect(countA()).toBe(1);
    hA.raw.dispatchEvent("shiny:unbound");
    expect(countA()).toBe(0);
    expect(unboundBridge.getWidget("w-unbound-a")).toBeNull();

    // Case B: bridge.dispose() -> removes listener
    const hB = createHostElement("w-unbound-b");
    const countB = trackListeners(hB);
    htmlFactory.factory(hB.el, 400, 300);
    expect(countB()).toBe(1);
    unboundBridge.dispose();
    expect(countB()).toBe(0);

    // Case C: replacing same id -> removes old listener, keeps only new listener
    const replaceBridge = createSynvistaBridge({ shiny: null });
    const replaceFactory = replaceBridge.createHtmlWidgetFactory();
    const hC = createHostElement("w-unbound-c");
    const countC = trackListeners(hC);
    replaceFactory.factory(hC.el, 400, 300);
    expect(countC()).toBe(1);
    replaceFactory.factory(hC.el, 400, 300);
    expect(countC()).toBe(1);
    replaceBridge.dispose();
    expect(countC()).toBe(0);
  });

  it("does not clobber pendingDataset during overlapping resize() or superseded dataset updates", async () => {
    const r1 = makeTestDataset({ revision: "r1" });
    const r2 = makeTestDataset({ revision: "r2" });
    const r3 = makeTestDataset({ revision: "r3" });

    let currentRevision = r1.revision;
    let currentHeight = 400;
    const resolvers: Array<() => void> = [];

    const makeStatus = (): ChartStatus =>
      ({
        state: "ready",
        activeBackend: "canvas2d",
        requestedBackend: "canvas",
        datasetId: r1.datasetId,
        revision: currentRevision,
        generation: 1,
        width: 800,
        height: currentHeight,
        dpr: 1,
        emptyLabel: null,
        diagnostics: [],
      }) as unknown as ChartStatus;

    const chart: ParallelChart = {
      instanceId: "overlap-chart",
      async update(input) {
        if (input?.dataset) {
          currentRevision = input.dataset.revision;
        }
        if (input?.options?.height !== undefined) {
          currentHeight = input.options.height;
        }
        return new Promise<BrowserResult<ChartStatus>>((resolve) => {
          resolvers.push(() => resolve({ ok: true, value: makeStatus(), diagnostics: [] }));
        });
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
        return makeStatus();
      },
      resize() {
        return { ok: true, value: makeStatus(), diagnostics: [] };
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
        return { ok: true, value: null, diagnostics: [] };
      },
    };

    const innerRegistry = createLinkRegistry();
    const captured: { entry: RegisteredWidgetEntry | null } = { entry: null };
    const spyRegistry: SynvistaLinkRegistry = {
      ...innerRegistry,
      registerWidget(entry) {
        captured.entry = entry;
        innerRegistry.registerWidget(entry);
      },
    };

    const host = createHostElement("w-overlap");
    const widget = createSynvistaWidget(host.el, {
      id: "w-overlap",
      linkRegistry: spyRegistry,
      factories: {
        async createParallelChart() {
          return { ok: true, value: chart, diagnostics: [] };
        },
      },
    });

    const mountRes = await widget.renderValue({ view: "parallel", dataset: r1 });
    expect(mountRes.ok).toBe(true);
    expect(captured.entry?.getDataset?.().revision).toBe("r1");

    // 1. Overlapping resize() during in-flight r1 -> r2 update must NOT clobber pendingDataset (r2)
    const r2Promise = widget.renderValue({ view: "parallel", dataset: r2 });
    const resolveR2 = resolvers.shift()!;
    expect(captured.entry?.getDataset?.().revision).toBe("r2");

    const resizePromise = widget.resize(800, 600);
    const resolveResize = resolvers.shift()!;
    expect(captured.entry?.getDataset?.().revision).toBe("r2");

    resolveResize();
    const resizeRes = await resizePromise;
    expect(resizeRes.ok).toBe(true);
    // After resize finishes, pendingDataset MUST still be r2 while r2 update is in-flight
    expect(captured.entry?.getDataset?.().revision).toBe("r2");

    // 2. Overlapping r3 update starts before r2 settles; r2's finally MUST NOT clobber pendingDataset (r3)
    const r3Promise = widget.renderValue({ view: "parallel", dataset: r3 });
    const resolveR3 = resolvers.shift()!;
    expect(captured.entry?.getDataset?.().revision).toBe("r3");

    resolveR2();
    const r2Res = await r2Promise;
    expect(r2Res.ok).toBe(false);
    // After superseded r2 settles, pendingDataset MUST still be r3
    expect(captured.entry?.getDataset?.().revision).toBe("r3");

    resolveR3();
    const r3Res = await r3Promise;
    expect(r3Res.ok).toBe(true);
    expect(widget.getDataset()?.revision).toBe("r3");
    expect(captured.entry?.getDataset?.().revision).toBe("r3");

    widget.dispose();
    innerRegistry.dispose();
  });

  it("preserves an explicit micro subject across auto-query refresh until a null reset", async () => {
    const widget = createSynvistaWidget(createHostElement("subject").el, { id: "subject" });
    const subjectRegion = {
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: 0,
      end: 12000,
    };
    const mounted = await widget.renderValue({
      view: "micro",
      dataset: makeTestDataset(),
      options: { backend: "canvas", subjectRegion },
    });
    expect(mounted).toMatchObject({
      ok: true,
      value: { subjectRegion, subjectRegionDerived: false },
    });
    const refreshed = await widget.handleProxy({
      id: widget.id,
      action: "update",
      dataset: makeTestDataset({ revision: "r2" }),
    });
    expect(refreshed).toMatchObject({
      ok: true,
      value: { revision: "r2", subjectRegion, subjectRegionDerived: false },
    });
    const reset = await widget.renderValue({
      view: "micro",
      dataset: makeTestDataset({ revision: "r3" }),
      options: { subjectRegion: null },
    });
    expect(reset).toMatchObject({
      ok: true,
      value: { revision: "r3", subjectRegionDerived: true },
    });
    widget.dispose();
  });

  it("re-derives micro queryRegion on same-view dataset updates only when auto-derived, and preserves explicit queryRegion", async () => {
    const datasetA = makeTestDataset({ datasetId: "micro-a", revision: "r1" });
    const datasetACompat = makeTestDataset({ datasetId: "micro-a", revision: "r2" });
    const datasetB: SyntenyDataset = {
      schemaVersion: "0.1.0",
      datasetId: "micro-b",
      revision: "r1",
      coordinateSystem: "zero-based-half-open",
      comparison: {
        query: { assemblyId: "bq", annotationSetId: "bannq", sequenceIds: ["BQ1"] },
        subject: { assemblyId: "bs", annotationSetId: "banns", sequenceIds: ["BS1"] },
      },
      assemblies: [
        { id: "bq", accession: null },
        { id: "bs", accession: null },
      ],
      sequences: [
        { assemblyId: "bq", id: "BQ1", label: "B Query 1", length: 5000 },
        { assemblyId: "bs", id: "BS1", label: "B Subject 1", length: 6000 },
      ],
      annotationSets: [
        { id: "bannq", assemblyId: "bq", version: null },
        { id: "banns", assemblyId: "bs", version: null },
      ],
      features: [
        {
          annotationSetId: "bannq",
          id: "bqf1",
          sequence: { assemblyId: "bq", sequenceId: "BQ1" },
          start: 500,
          end: 1500,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "bannq",
          id: "bqf2",
          sequence: { assemblyId: "bq", sequenceId: "BQ1" },
          start: 2000,
          end: 3000,
          kind: "gene",
          strand: "reverse",
        },
        {
          annotationSetId: "banns",
          id: "bsf1",
          sequence: { assemblyId: "bs", sequenceId: "BS1" },
          start: 600,
          end: 1600,
          kind: "gene",
          strand: "forward",
        },
        {
          annotationSetId: "banns",
          id: "bsf2",
          sequence: { assemblyId: "bs", sequenceId: "BS1" },
          start: 2200,
          end: 3200,
          kind: "gene",
          strand: "reverse",
        },
      ],
      anchorPairs: [
        {
          id: "bp1",
          query: { annotationSetId: "bannq", featureId: "bqf1" },
          subject: { annotationSetId: "banns", featureId: "bsf1" },
        },
        {
          id: "bp2",
          query: { annotationSetId: "bannq", featureId: "bqf2" },
          subject: { annotationSetId: "banns", featureId: "bsf2" },
        },
      ],
      observations: [
        {
          id: "bo1",
          pairId: "bp1",
          sourceId: "bsrc",
          sourceGroup: null,
          sourceRecord: "1",
          tags: [],
          scores: [{ raw: "88", definitionId: "score", numericValue: 88 }],
        },
        {
          id: "bo2",
          pairId: "bp2",
          sourceId: "bsrc",
          sourceGroup: null,
          sourceRecord: "2",
          tags: [],
          scores: [{ raw: "92", definitionId: "score", numericValue: 92 }],
        },
      ],
      blocks: [
        {
          id: "bblk-1",
          query: { sequence: { assemblyId: "bq", sequenceId: "BQ1" }, start: 0, end: 4000 },
          subject: { sequence: { assemblyId: "bs", sequenceId: "BS1" }, start: 0, end: 4500 },
          membershipCoverage: "complete",
          orientation: "forward",
          sourceIds: ["bsrc"],
          metrics: [],
        },
      ],
      memberships: [
        { blockId: "bblk-1", pairId: "bp1", observationIds: ["bo1"] },
        { blockId: "bblk-1", pairId: "bp2", observationIds: ["bo2"] },
      ],
      sources: [
        {
          id: "bsrc",
          kind: "synthetic",
          label: "B Fixture",
          uri: null,
          sha256: null,
          producer: { name: null, version: null },
        },
      ],
      sourceGroups: [],
      sourceMappings: [],
      scoreDefinitions: [
        { id: "score", name: "score", description: "Score", units: null, direction: "higher" },
      ],
      provenance: { sourceIds: ["bsrc"], transformations: [] },
    };

    const bridge = createSynvistaBridge({ shiny: null });

    // 1. Auto-derived micro mount -> renderValue with different assemblies/shorter coordinates
    const hRender = createHostElement("w-micro-auto-render");
    const wRender = bridge.createWidget(hRender.el);
    const mountRender = await wRender.renderValue({
      view: "micro",
      dataset: datasetA,
      options: { backend: "canvas" },
    });
    expect(mountRender.ok).toBe(true);
    if (mountRender.ok) {
      expect((mountRender.value as MicroChartStatus).queryRegion).toEqual({
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 0,
        end: 20000,
      });
    }

    // Invalid explicit queryRegion update must NOT clear auto-derived tracking
    const badExplicit = await wRender.handleProxy({
      id: "w-micro-auto-render",
      action: "update",
      options: {
        queryRegion: { sequence: { assemblyId: "missing", sequenceId: "X" }, start: 0, end: 100 },
      },
    });
    expect(badExplicit.ok).toBe(false);

    const chartBeforeRender = wRender.getChart();
    const updRender = await wRender.renderValue({
      view: "micro",
      dataset: datasetB,
      options: { backend: "canvas" },
    });
    expect(updRender.ok, JSON.stringify(updRender)).toBe(true);
    expect(wRender.getChart()).toBe(chartBeforeRender);
    if (updRender.ok) {
      const st = updRender.value as MicroChartStatus;
      expect(st.datasetId).toBe("micro-b");
      expect(st.queryRegion).toEqual({
        sequence: { assemblyId: "bq", sequenceId: "BQ1" },
        start: 0,
        end: 5000,
      });
      expect(st.subjectRegionDerived).toBe(true);
    }

    // 2. Auto-derived micro mount -> handleProxy update with datasetB
    const hProxy = createHostElement("w-micro-auto-proxy");
    const wProxy = bridge.createWidget(hProxy.el);
    const mountProxy = await wProxy.renderValue({
      view: "micro",
      dataset: datasetA,
      options: { backend: "canvas" },
    });
    expect(mountProxy.ok).toBe(true);

    const updProxy = await wProxy.handleProxy({
      id: "w-micro-auto-proxy",
      action: "update",
      dataset: datasetB,
    });
    expect(updProxy.ok, JSON.stringify(updProxy)).toBe(true);
    if (updProxy.ok) {
      const st = updProxy.value as MicroChartStatus;
      expect(st.datasetId).toBe("micro-b");
      expect(st.queryRegion).toEqual({
        sequence: { assemblyId: "bq", sequenceId: "BQ1" },
        start: 0,
        end: 5000,
      });
    }

    // 3. Explicit queryRegion mount -> compatible dataset update without queryRegion preserves explicit region
    const explicitRegion = {
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 500,
      end: 6000,
    };
    const hExplicit = createHostElement("w-micro-explicit");
    const wExplicit = bridge.createWidget(hExplicit.el);
    const mountExplicit = await wExplicit.renderValue({
      view: "micro",
      dataset: datasetA,
      options: { backend: "canvas", queryRegion: explicitRegion },
    });
    expect(mountExplicit.ok).toBe(true);

    const updExplicit = await wExplicit.handleProxy({
      id: "w-micro-explicit",
      action: "update",
      dataset: datasetACompat,
    });
    expect(updExplicit.ok, JSON.stringify(updExplicit)).toBe(true);
    if (updExplicit.ok) {
      const st = updExplicit.value as MicroChartStatus;
      expect(st.revision).toBe("r2");
      expect(st.queryRegion).toEqual(explicitRegion);
    }

    bridge.dispose();
  });

  it("forwards showControls and showSummary at mount and proxy update and rejects non-booleans", async () => {
    const shiny = createFakeShiny();
    const bridge = createSynvistaBridge({ shiny: shiny.runtime });
    const host = createHostElement("w-chrome");
    const widget = bridge.createWidget(host.el);
    const ds = makeTestDataset({ datasetId: "chrome-ds", revision: "r1" });

    const mountRes = await widget.renderValue({
      view: "parallel",
      dataset: ds,
      options: { backend: "canvas", showControls: false, showSummary: true },
    });
    expect(mountRes.ok).toBe(true);
    const findByRole = (
      node: {
        getAttribute?: (name: string) => string | null;
        children?: readonly unknown[];
        style?: { display: string };
      },
      role: string,
    ): { style: { display: string } } | null => {
      if (node.getAttribute?.("data-role") === role && node.style) {
        return node as { style: { display: string } };
      }
      for (const child of node.children ?? []) {
        const hit = findByRole(child as typeof node, role);
        if (hit) return hit;
      }
      return null;
    };
    const listEl = findByRole(host.el as unknown as Parameters<typeof findByRole>[0], "block-list");
    const summaryEl = findByRole(
      host.el as unknown as Parameters<typeof findByRole>[0],
      "semantic-summary",
    );
    expect(listEl?.style.display).toBe("none");
    expect(summaryEl?.style.display).toBe("");

    const updRes = await widget.handleProxy({
      id: "w-chrome",
      action: "update",
      options: { showControls: true, showSummary: false },
    });
    expect(updRes.ok).toBe(true);
    expect(listEl?.style.display).toBe("block");
    expect(summaryEl?.style.display).toBe("none");

    const badRes = await widget.handleProxy({
      id: "w-chrome",
      action: "update",
      options: { showControls: "nope" as unknown as boolean },
    });
    expect(badRes.ok).toBe(false);
    expect(listEl?.style.display).toBe("block");

    bridge.dispose();
  });

  it("forwards showExtentBasis on parallel/circular and labelRotation on dotplot at mount and proxy update", async () => {
    const shiny = createFakeShiny();
    const bridge = createSynvistaBridge({ shiny: shiny.runtime });
    const ds = makeTestDataset({ datasetId: "label-opts-ds", revision: "r1" });

    // Parallel: showExtentBasis default false -> proxy update true -> reject invalid
    const pHost = createHostElement("w-p-basis", { width: 700, height: 360 });
    const pWidget = bridge.createWidget(pHost.el);
    const pMount = await pWidget.renderValue({
      view: "parallel",
      dataset: ds,
      options: { backend: "canvas", showExtentBasis: false },
    });
    expect(pMount.ok).toBe(true);
    const pSvgFalse = (
      pWidget.getChart() as { exportSvg: () => { ok: boolean; value?: { svg: string } } }
    ).exportSvg();
    expect(pSvgFalse.ok).toBe(true);
    expect(pSvgFalse.value?.svg).not.toContain("(full)</text>");
    expect(pSvgFalse.value?.svg).not.toContain("(data)</text>");

    const pUpd = await pWidget.handleProxy({
      id: "w-p-basis",
      action: "update",
      options: { showExtentBasis: true },
    });
    expect(pUpd.ok).toBe(true);
    const pSvgTrue = (
      pWidget.getChart() as { exportSvg: () => { ok: boolean; value?: { svg: string } } }
    ).exportSvg();
    expect(pSvgTrue.ok).toBe(true);
    expect(pSvgTrue.value?.svg).toMatch(/\((full|data)\)<\/text>/);

    const pBad = await pWidget.handleProxy({
      id: "w-p-basis",
      action: "update",
      options: { showExtentBasis: "nope" as unknown as boolean },
    });
    expect(pBad.ok).toBe(false);

    // Circular: showExtentBasis mount false -> proxy update true
    const cHost = createHostElement("w-c-basis", { width: 620, height: 620 });
    const cWidget = bridge.createWidget(cHost.el);
    const cMount = await cWidget.renderValue({
      view: "circular",
      dataset: ds,
      options: { backend: "canvas", showExtentBasis: false },
    });
    expect(cMount.ok).toBe(true);
    const cSvgFalse = (
      cWidget.getChart() as { exportSvg: () => { ok: boolean; value?: { svg: string } } }
    ).exportSvg();
    expect(cSvgFalse.ok).toBe(true);
    expect(cSvgFalse.value?.svg).not.toContain("(full)</text>");
    expect(cSvgFalse.value?.svg).not.toContain("(data)</text>");

    const cUpd = await cWidget.handleProxy({
      id: "w-c-basis",
      action: "update",
      options: { showExtentBasis: true },
    });
    expect(cUpd.ok).toBe(true);
    const cSvgTrue = (
      cWidget.getChart() as { exportSvg: () => { ok: boolean; value?: { svg: string } } }
    ).exportSvg();
    expect(cSvgTrue.ok).toBe(true);
    expect(cSvgTrue.value?.svg).toMatch(/\((full|data)\)<\/text>/);

    // Dotplot: labelRotation mount "auto" -> proxy update "none" -> reject invalid
    const dHost = createHostElement("w-d-rot", { width: 520, height: 480 });
    const dWidget = bridge.createWidget(dHost.el);
    const dMount = await dWidget.renderValue({
      view: "dotplot",
      dataset: ds,
      options: { backend: "canvas", labelRotation: "auto" },
    });
    expect(dMount.ok).toBe(true);
    const dUpd = await dWidget.handleProxy({
      id: "w-d-rot",
      action: "update",
      options: { labelRotation: "none" },
    });
    expect(dUpd.ok).toBe(true);
    const dBad = await dWidget.handleProxy({
      id: "w-d-rot",
      action: "update",
      options: { labelRotation: "bogus" as unknown as "auto" },
    });
    expect(dBad.ok).toBe(false);

    bridge.dispose();
  });

  it("relaxes fixed htmlwidgets inline height to auto on mount, ignores auto-expanded resize height, and restores on dispose", async () => {
    const bridge = createSynvistaBridge({ shiny: null });
    const def = bridge.createHtmlWidgetFactory();
    const ds = makeTestDataset({ datasetId: "auto-height-ds", revision: "r1" });

    // 1. Visible mount with fixed inline height (e.g. synvistaOutput(..., height = "320px"))
    const host = createHostElement("hw-auto-height", { width: 760, height: 320 });
    host.raw.style.height = "320px";
    const inst = def.factory(host.el, 760, 320);
    expect(host.raw.style.height).toBe("320px");

    const mounted = await inst.renderValue({
      view: "parallel",
      dataset: ds,
      options: { backend: "canvas" },
    });
    expect(mounted.ok).toBe(true);
    expect(host.raw.style.height).toBe("auto");
    expect(bridge.getWidget("hw-auto-height")?.getStatus()?.height).toBe(320);

    // Subsequent htmlwidgets resize passes auto-expanded offsetHeight (canvas + controls = 410px).
    // Width updates cleanly while canvas height stays pinned at 320px (no vertical feedback loop).
    host.raw.setRect({ width: 600, height: 410 });
    const resized = await inst.resize(600, 410);
    expect(resized.ok).toBe(true);
    if (resized.ok && resized.value) {
      expect(resized.value.width).toBe(600);
      expect(resized.value.height).toBe(320);
    }

    inst.dispose();
    expect(host.raw.style.height).toBe("320px");

    // 2. Hidden tab (initial 0x0) keeps inline height until first positive resize reveals boxHeight
    const hiddenHost = createHostElement("hw-hidden-tab", { width: 0, height: 0 });
    hiddenHost.raw.style.height = "280px";
    const hiddenInst = def.factory(hiddenHost.el, 0, 0);
    const hiddenMount = await hiddenInst.renderValue({
      view: "parallel",
      dataset: ds,
      options: { backend: "canvas" },
    });
    expect(hiddenMount.ok).toBe(true);
    expect(hiddenHost.raw.style.height).toBe("280px");

    hiddenHost.raw.setRect({ width: 700, height: 280 });
    const revealed = await hiddenInst.resize(700, 280);
    expect(revealed.ok).toBe(true);
    expect(hiddenHost.raw.style.height).toBe("auto");
    if (revealed.ok && revealed.value) {
      expect(revealed.value.height).toBe(280);
    }

    hiddenHost.raw.setRect({ width: 640, height: 370 });
    const afterReveal = await hiddenInst.resize(640, 370);
    expect(afterReveal.ok).toBe(true);
    if (afterReveal.ok && afterReveal.value) {
      expect(afterReveal.value.width).toBe(640);
      expect(afterReveal.value.height).toBe(280);
    }

    bridge.dispose();
    expect(hiddenHost.raw.style.height).toBe("280px");
  });
});
