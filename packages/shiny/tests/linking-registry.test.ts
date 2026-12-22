import { describe, expect, it } from "vitest";
import type { DensityChart, MicroChart } from "@synvista/browser";
import { createSynvistaBridge, type ShinyDiagnostic } from "../src/index.js";
import { createFakeShiny, createHostElement, makeTestDataset } from "./helpers/test-env.js";

describe("@synvista/shiny declarative cross-view linking registry & htmlwidgets factory", () => {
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
});
