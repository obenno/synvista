import { describe, expect, it } from "vitest";
import type { DensityChart, MicroChart } from "@axonflux/synvista-browser";
import { createSynvistaBridge, type ShinyDiagnostic } from "../src/index.js";
import { createFakeShiny, createHostElement, makeTestDataset } from "./helpers/test-env.js";

describe("@axonflux/synvista-shiny declarative cross-view linking registry & htmlwidgets factory", () => {
  it("activates macro-density-micro link across out-of-order mounts, cross-view switch, revision updates, and disposal/remount without disposing siblings", async () => {
    const shiny = createFakeShiny();
    const linkDiagnostics: Array<{ diagnostic: ShinyDiagnostic; linkId: string }> = [];
    const bridge = createSynvistaBridge({
      shiny: shiny.runtime,
      onLinkDiagnostic(diagnostic, linkId) {
        linkDiagnostics.push({ diagnostic, linkId });
      },
    });

    const r1 = makeTestDataset({ revision: "r1" });
    const r2 = makeTestDataset({ revision: "r2" });

    // 1. Declare link BEFORE any widget mounts
    const reg = bridge.registerLink({
      kind: "macro-density-micro",
      id: "main-link",
      macroId: "macro",
      densityId: "dens",
      microId: "micro",
      options: {
        initialBrush: "full",
        onMacroDeselect: "clear-brush",
      },
    });
    expect(reg.ok).toBe(true);
    expect(bridge.getLinkStatus("main-link")).toBe("pending");

    // 2. Mount out of order: micro -> density -> macro
    const microHost = createHostElement("micro");
    const microWidget = bridge.createWidget(microHost.el);
    await microWidget.renderValue({
      view: "micro",
      dataset: r1,
      options: {
        backend: "canvas",
        queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      },
    });
    expect(bridge.getLinkStatus("main-link")).toBe("pending");

    const densHost = createHostElement("dens");
    const densWidget = bridge.createWidget(densHost.el);
    await densWidget.renderValue({
      view: "density",
      dataset: r1,
      options: {
        backend: "canvas",
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
      },
    });
    expect(bridge.getLinkStatus("main-link")).toBe("pending");

    const macroHost = createHostElement("macro");
    const macroWidget = bridge.createWidget(macroHost.el);
    await macroWidget.renderValue({
      view: "parallel",
      dataset: r1,
      options: { backend: "canvas" },
    });
    expect(bridge.getLinkStatus("main-link")).toBe("active");

    // 3. Selecting blk-1 on macro cascades to density brush & micro queryRegion
    const sel1 = await bridge.handleProxyMessage({
      id: "macro",
      action: "selectBlock",
      blockId: "blk-1",
    });
    expect(sel1.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 15));

    const densChart = densWidget.getChart() as DensityChart;
    const microChart = microWidget.getChart() as MicroChart;
    expect(densChart.getBrushWindow()).toEqual({
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 0,
      end: 10000,
    });
    expect(microChart.getStatus().queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 0,
      end: 10000,
    });

    // 4. Switch macro view parallel -> circular; link automatically re-binds to circular chart
    const switchRes = await macroWidget.renderValue({
      view: "circular",
      dataset: r1,
      options: { backend: "canvas" },
    });
    expect(switchRes.ok).toBe(true);
    expect(bridge.getLinkStatus("main-link")).toBe("active");

    const sel2 = await bridge.handleProxyMessage({
      id: "macro",
      action: "selectBlock",
      blockId: "blk-2",
    });
    expect(sel2.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 15));
    expect(densChart.getBrushWindow()).toEqual({
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      start: 0,
      end: 8000,
    });

    // 5. Revision update propagates via setDataset without errors
    await macroWidget.renderValue({
      view: "circular",
      dataset: r2,
      options: { backend: "canvas" },
    });
    await densWidget.renderValue({ view: "density", dataset: r2, options: { backend: "canvas" } });
    await microWidget.renderValue({ view: "micro", dataset: r2, options: { backend: "canvas" } });
    expect(bridge.getLinkStatus("main-link")).toBe("active");
    expect(linkDiagnostics).toHaveLength(0);

    // 6. Disposing density tears down link to "pending" WITHOUT disposing macro or micro
    densWidget.dispose();
    expect(bridge.getLinkStatus("main-link")).toBe("pending");
    expect(macroWidget.getStatus()?.state).toBe("ready");
    expect(microWidget.getStatus()?.state).toBe("ready");

    // 7. Re-mounting density under same ID re-activates link automatically
    const densHost2 = createHostElement("dens");
    const densWidget2 = bridge.createWidget(densHost2.el);
    await densWidget2.renderValue({
      view: "density",
      dataset: r2,
      options: {
        backend: "canvas",
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
      },
    });
    expect(bridge.getLinkStatus("main-link")).toBe("active");

    bridge.dispose();
  });

  it("validates the entire link list before replacing owned links or updating the chart", async () => {
    const bridge = createSynvistaBridge({ shiny: null });
    const widget = bridge.createWidget(createHostElement("owner").el);
    const link = {
      kind: "density-micro",
      id: "original",
      densityId: "owner",
      microId: "micro",
    } as const;
    const dataset = makeTestDataset({ revision: "r1" });
    const options = {
      backend: "canvas",
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
    };
    expect(
      (await widget.renderValue({ view: "density", dataset, options, links: [link] })).ok,
    ).toBe(true);
    const original = widget.getChart();
    const links = [
      { ...link, id: "partial" },
      { ...link, id: "bad", microId: "" },
    ];
    const next = makeTestDataset({ revision: "r2" });
    const changed = await widget.renderValue({ view: "density", dataset: next, links });
    expect(changed).toMatchObject({ ok: false, diagnostics: [{ code: "link-error" }] });
    expect(widget.getStatus()?.revision).toBe("r1");
    expect(widget.getDataset()?.revision).toBe("r1");
    expect(bridge.linkRegistry.replaceOwnedLinks("owner", links).ok).toBe(false);
    const switched = await bridge.handleProxyMessage({
      id: "owner",
      action: "update",
      view: "parallel",
      dataset: next,
      options: { backend: "canvas" },
      links: [links[0], { ...link, id: 42 }],
    });
    expect(switched).toMatchObject({ ok: false, diagnostics: [{ code: "link-error" }] });
    expect(widget.getChart()).toBe(original);
    expect(widget.getView()).toBe("density");
    expect(widget.getDataset()?.revision).toBe("r1");
    expect(bridge.listLinks()).toMatchObject([{ id: "original", ownerWidgetId: "owner" }]);
    widget.dispose();
    expect(bridge.listLinks()).toHaveLength(0);
  });

  it("manages widget-owned declarative density-micro links and reports role mismatches cleanly", async () => {
    const linkDiagnostics: Array<{ diagnostic: ShinyDiagnostic; linkId: string }> = [];
    const bridge = createSynvistaBridge({
      shiny: null,
      onLinkDiagnostic(diagnostic, linkId) {
        linkDiagnostics.push({ diagnostic, linkId });
      },
    });
    const dataset = makeTestDataset();

    // Widget-owned link declared via renderValue({ links })
    const densHost = createHostElement("d-own");
    const microHost = createHostElement("m-own");
    const densWidget = bridge.createWidget(densHost.el);
    const microWidget = bridge.createWidget(microHost.el);

    await densWidget.renderValue({
      view: "density",
      dataset,
      options: {
        backend: "canvas",
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
      },
      links: [
        {
          kind: "density-micro",
          id: "owned-dm",
          densityId: "d-own",
          microId: "m-own",
          options: { regionMode: "overlap" },
        },
      ],
    });
    expect(bridge.getLinkStatus("owned-dm")).toBe("pending");

    await microWidget.renderValue({
      view: "micro",
      dataset,
      options: {
        backend: "canvas",
        queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      },
    });
    expect(bridge.getLinkStatus("owned-dm")).toBe("active");

    // Brush density -> updates micro
    await bridge.handleProxyMessage({
      id: "d-own",
      action: "setBrushWindow",
      window: { start: 1000, end: 5000 },
    });
    await new Promise((r) => setTimeout(r, 15));
    expect((microWidget.getChart() as MicroChart).getStatus().queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 1000,
      end: 5000,
    });

    // Disposing owner widget removes its owned link declaration while leaving micro intact
    densWidget.dispose();
    expect(bridge.getLinkStatus("owned-dm")).toBeNull();
    expect(microWidget.getStatus()?.state).toBe("ready");

    // Incompatible view role emits link-error diagnostic
    const dotHost = createHostElement("wrong-macro");
    const dotWidget = bridge.createWidget(dotHost.el);
    await dotWidget.renderValue({
      view: "dotplot",
      dataset,
      options: { backend: "canvas" },
    });
    const densHost2 = createHostElement("d-own-2");
    const densWidget2 = bridge.createWidget(densHost2.el);
    await densWidget2.renderValue({
      view: "density",
      dataset,
      options: {
        backend: "canvas",
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
      },
    });
    bridge.registerLink({
      kind: "macro-density-micro",
      id: "bad-role-link",
      macroId: "wrong-macro",
      densityId: "d-own-2",
      microId: "m-own",
    });
    expect(bridge.getLinkStatus("bad-role-link")).toBe("error");
    expect(
      linkDiagnostics.some(
        (d) => d.linkId === "bad-role-link" && d.diagnostic.code === "link-error",
      ),
    ).toBe(true);

    bridge.dispose();
  });

  it("exposes standard htmlwidgets factory and disposes cleanly on shiny:unbound event", async () => {
    const shiny = createFakeShiny();
    const bridge = createSynvistaBridge({ shiny: shiny.runtime });
    const def = bridge.createHtmlWidgetFactory();
    expect(def.name).toBe("synvista");
    expect(def.type).toBe("output");

    const host = createHostElement("hw-1", { width: 700, height: 350 });
    const instance = def.factory(host.el, 700, 350);
    const mounted = await instance.renderValue({
      view: "parallel",
      dataset: makeTestDataset(),
      options: { backend: "canvas" },
    });
    expect(mounted.ok).toBe(true);
    expect(bridge.getWidget("hw-1")).not.toBeNull();

    // Simulate Shiny output unbinding DOM event
    host.raw.dispatchEvent("shiny:unbound");
    expect(bridge.getWidget("hw-1")).toBeNull();

    // Idempotent dispose after shiny:unbound
    instance.dispose();
    bridge.dispose();
  });

  it("disposes htmlwidgets instance on jQuery-dispatched shiny:unbound and detaches jQuery listener on manual dispose", async () => {
    const jQueryHandlers = new Map<HTMLElement, Map<string, Set<() => void>>>();
    const offCalls: Array<{ el: HTMLElement; event: string }> = [];
    const fakeJQuery = (el: HTMLElement) => ({
      on(event: string, fn: () => void) {
        let byEvent = jQueryHandlers.get(el);
        if (!byEvent) {
          byEvent = new Map();
          jQueryHandlers.set(el, byEvent);
        }
        let set = byEvent.get(event);
        if (!set) {
          set = new Set();
          byEvent.set(event, set);
        }
        set.add(fn);
      },
      off(event: string, fn: () => void) {
        offCalls.push({ el, event });
        jQueryHandlers.get(el)?.get(event)?.delete(fn);
      },
    });
    const triggerJQuery = (el: HTMLElement, event: string) => {
      const set = jQueryHandlers.get(el)?.get(event);
      if (!set) return;
      for (const fn of [...set]) fn();
    };

    const g = globalThis as { jQuery?: unknown };
    const prevJQuery = g.jQuery;
    g.jQuery = fakeJQuery;
    try {
      const shiny = createFakeShiny();
      const bridge = createSynvistaBridge({ shiny: shiny.runtime });
      const def = bridge.createHtmlWidgetFactory();

      // 1. jQuery-only shiny:unbound (without native DOM dispatchEvent) disposes widget
      const host1 = createHostElement("hw-jq-1", { width: 700, height: 350 });
      const inst1 = def.factory(host1.el, 700, 350);
      const mounted1 = await inst1.renderValue({
        view: "parallel",
        dataset: makeTestDataset(),
        options: { backend: "canvas" },
      });
      expect(mounted1.ok).toBe(true);
      expect(bridge.getWidget("hw-jq-1")).not.toBeNull();
      expect(jQueryHandlers.get(host1.el)?.get("shiny:unbound")?.size).toBe(1);

      triggerJQuery(host1.el, "shiny:unbound");
      expect(bridge.getWidget("hw-jq-1")).toBeNull();
      expect(jQueryHandlers.get(host1.el)?.get("shiny:unbound")?.size).toBe(0);

      // Idempotent double trigger / manual dispose
      triggerJQuery(host1.el, "shiny:unbound");
      inst1.dispose();

      // 2. Manual dispose detaches jQuery listener via .off("shiny:unbound", ...)
      const host2 = createHostElement("hw-jq-2", { width: 700, height: 350 });
      const inst2 = def.factory(host2.el, 700, 350);
      const mounted2 = await inst2.renderValue({
        view: "parallel",
        dataset: makeTestDataset(),
        options: { backend: "canvas" },
      });
      expect(mounted2.ok).toBe(true);
      expect(jQueryHandlers.get(host2.el)?.get("shiny:unbound")?.size).toBe(1);

      const offBefore = offCalls.length;
      inst2.dispose();
      expect(bridge.getWidget("hw-jq-2")).toBeNull();
      expect(jQueryHandlers.get(host2.el)?.get("shiny:unbound")?.size).toBe(0);
      expect(
        offCalls.slice(offBefore).some((c) => c.el === host2.el && c.event === "shiny:unbound"),
      ).toBe(true);

      bridge.dispose();
    } finally {
      if (prevJQuery === undefined) {
        delete g.jQuery;
      } else {
        g.jQuery = prevJQuery;
      }
    }
  });

  it("keeps live resolveDataset across 2nd+ revision switches (r1 -> r2 -> r3) while a block is selected", async () => {
    const linkDiagnostics: Array<{ diagnostic: ShinyDiagnostic; linkId: string }> = [];
    const bridge = createSynvistaBridge({
      shiny: null,
      onLinkDiagnostic(diagnostic, linkId) {
        linkDiagnostics.push({ diagnostic, linkId });
      },
    });

    const r1 = makeTestDataset({ revision: "r1" });
    const r2 = makeTestDataset({ revision: "r2" });
    const r3Base = makeTestDataset({ revision: "r3" });
    const r3 = {
      ...r3Base,
      blocks: r3Base.blocks.map((b) =>
        b.id === "blk-1"
          ? {
              ...b,
              query: { ...b.query, start: 500, end: 9500 },
              subject: { ...b.subject, start: 600, end: 11500 },
            }
          : b,
      ),
    };

    const macroHost = createHostElement("rev-macro");
    const densHost = createHostElement("rev-dens");
    const microHost = createHostElement("rev-micro");
    const macroWidget = bridge.createWidget(macroHost.el);
    const densWidget = bridge.createWidget(densHost.el);
    const microWidget = bridge.createWidget(microHost.el);

    bridge.registerLink({
      kind: "macro-density-micro",
      id: "rev-link",
      macroId: "rev-macro",
      densityId: "rev-dens",
      microId: "rev-micro",
      options: { initialBrush: "full" },
    });

    await macroWidget.renderValue({
      view: "parallel",
      dataset: r1,
      options: { backend: "canvas" },
    });
    await densWidget.renderValue({
      view: "density",
      dataset: r1,
      options: {
        backend: "canvas",
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
      },
    });
    await microWidget.renderValue({
      view: "micro",
      dataset: r1,
      options: {
        backend: "canvas",
        queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      },
    });
    expect(bridge.getLinkStatus("rev-link")).toBe("active");

    // Select blk-1 on r1
    expect(
      (
        await bridge.handleProxyMessage({
          id: "rev-macro",
          action: "selectBlock",
          blockId: "blk-1",
        })
      ).ok,
    ).toBe(true);
    await new Promise((r) => setTimeout(r, 15));

    // 1st revision switch: r1 -> r2 while blk-1 is selected
    expect(
      (
        await macroWidget.renderValue({
          view: "parallel",
          dataset: r2,
          options: { backend: "canvas" },
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await densWidget.renderValue({
          view: "density",
          dataset: r2,
          options: { backend: "canvas" },
        })
      ).ok,
    ).toBe(true);
    expect(
      (
        await microWidget.renderValue({
          view: "micro",
          dataset: r2,
          options: { backend: "canvas" },
        })
      ).ok,
    ).toBe(true);
    await new Promise((r) => setTimeout(r, 15));

    // 2nd revision switch: r2 -> r3 while blk-1 is still selected (would fail if setDataset froze source to r2)
    expect(
      (
        await macroWidget.renderValue({
          view: "parallel",
          dataset: r3,
          options: { backend: "canvas" },
        })
      ).ok,
    ).toBe(true);
    await new Promise((r) => setTimeout(r, 20));

    const densChart = densWidget.getChart() as DensityChart;
    const microChart = microWidget.getChart() as MicroChart;
    expect(linkDiagnostics).toHaveLength(0);
    expect(bridge.getLinkStatus("rev-link")).toBe("active");
    expect(densChart.getStatus().revision).toBe("r3");
    expect(microChart.getStatus().revision).toBe("r3");
    expect(densChart.getBrushWindow()).toEqual({
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 500,
      end: 9500,
    });
    expect(microChart.getStatus().queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 500,
      end: 9500,
    });

    bridge.dispose();
  });

  it("clears owned links on same-view renderValue when links are omitted, while proxy update preserves them", async () => {
    const bridge = createSynvistaBridge({ shiny: null });
    const r1 = makeTestDataset({ revision: "r1" });
    const r2 = makeTestDataset({ revision: "r2" });

    const densHost = createHostElement("own-clear-d");
    const microHost = createHostElement("own-clear-m");
    const densWidget = bridge.createWidget(densHost.el);
    const microWidget = bridge.createWidget(microHost.el);

    await microWidget.renderValue({
      view: "micro",
      dataset: r1,
      options: {
        backend: "canvas",
        queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      },
    });
    await densWidget.renderValue({
      view: "density",
      dataset: r1,
      options: {
        backend: "canvas",
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
      },
      links: [
        {
          kind: "density-micro",
          id: "owned-clearable",
          densityId: "own-clear-d",
          microId: "own-clear-m",
        },
      ],
    });
    expect(bridge.getLinkStatus("owned-clearable")).toBe("active");

    // Proxy update omitting links MUST preserve existing owned links
    const proxyRes = await bridge.handleProxyMessage({
      id: "own-clear-d",
      action: "update",
      dataset: r2,
      options: { backend: "canvas" },
    });
    expect(proxyRes.ok).toBe(true);
    expect(bridge.getLinkStatus("owned-clearable")).toBe("active");

    // Same-view renderValue omitting links (e.g., links = NULL in R) MUST clear stale owned links
    const rerenderRes = await densWidget.renderValue({
      view: "density",
      dataset: r2,
      options: { backend: "canvas" },
    });
    expect(rerenderRes.ok).toBe(true);
    expect(bridge.getLinkStatus("owned-clearable")).toBeNull();
    expect(bridge.listLinks()).toHaveLength(0);

    bridge.dispose();
  });

  it("preserves widget-owned links on cross-view proxy update without links, and clears them on proxy links: [] or cross-view renderValue omitting links", async () => {
    const bridge = createSynvistaBridge({ shiny: null });
    const dataset = makeTestDataset({ revision: "r1" });

    const macroHost = createHostElement("cv-macro");
    const densHost = createHostElement("cv-dens");
    const microHost = createHostElement("cv-micro");
    const macroWidget = bridge.createWidget(macroHost.el);
    const densWidget = bridge.createWidget(densHost.el);
    const microWidget = bridge.createWidget(microHost.el);

    await densWidget.renderValue({
      view: "density",
      dataset,
      options: {
        backend: "canvas",
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
      },
    });
    await microWidget.renderValue({
      view: "micro",
      dataset,
      options: {
        backend: "canvas",
        queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
      },
    });
    await macroWidget.renderValue({
      view: "parallel",
      dataset,
      options: { backend: "canvas" },
      links: [
        {
          kind: "macro-density-micro",
          id: "macro-owned-link",
          macroId: "cv-macro",
          densityId: "cv-dens",
          microId: "cv-micro",
          options: { initialBrush: "full" },
        },
      ],
    });
    expect(bridge.getLinkStatus("macro-owned-link")).toBe("active");

    // 1. Cross-view proxy update omitting links MUST preserve owned links and re-bind to circular chart
    const switchToCircular = await bridge.handleProxyMessage({
      id: "cv-macro",
      action: "update",
      view: "circular",
      options: { backend: "canvas" },
    });
    expect(switchToCircular.ok).toBe(true);
    expect(macroWidget.getView()).toBe("circular");
    expect(bridge.getLinkStatus("macro-owned-link")).toBe("active");

    // Verify re-bound circular chart actively propagates block selection to density & micro
    const selRes = await bridge.handleProxyMessage({
      id: "cv-macro",
      action: "selectBlock",
      blockId: "blk-2",
    });
    expect(selRes.ok).toBe(true);
    await new Promise((r) => setTimeout(r, 15));
    expect((densWidget.getChart() as DensityChart).getBrushWindow()).toEqual({
      side: "query",
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      start: 0,
      end: 8000,
    });
    expect((microWidget.getChart() as MicroChart).getStatus().queryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q2" },
      start: 0,
      end: 8000,
    });

    // 2. Cross-view proxy update with explicit links: [] MUST clear owned links
    const clearViaProxy = await bridge.handleProxyMessage({
      id: "cv-macro",
      action: "update",
      view: "parallel",
      options: { backend: "canvas" },
      links: [],
    });
    expect(clearViaProxy.ok).toBe(true);
    expect(macroWidget.getView()).toBe("parallel");
    expect(bridge.getLinkStatus("macro-owned-link")).toBeNull();
    expect(bridge.listLinks()).toHaveLength(0);

    // 3. Re-register owned link, then cross-view renderValue omitting links MUST clear owned links
    await macroWidget.renderValue({
      view: "parallel",
      dataset,
      options: { backend: "canvas" },
      links: [
        {
          kind: "macro-density-micro",
          id: "macro-owned-link-2",
          macroId: "cv-macro",
          densityId: "cv-dens",
          microId: "cv-micro",
        },
      ],
    });
    expect(bridge.getLinkStatus("macro-owned-link-2")).toBe("active");

    const clearViaRenderValue = await macroWidget.renderValue({
      view: "circular",
      dataset,
      options: { backend: "canvas" },
    });
    expect(clearViaRenderValue.ok).toBe(true);
    expect(macroWidget.getView()).toBe("circular");
    expect(bridge.getLinkStatus("macro-owned-link-2")).toBeNull();
    expect(bridge.listLinks()).toHaveLength(0);

    bridge.dispose();
  });
});
