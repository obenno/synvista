import { expect, test } from "@playwright/test";
import type { SyntenyDataset } from "@axonflux/synvista-core";
import { startT10FixtureServer, type FixtureServerHandle } from "./fixture-server.ts";

let fixtureServer: FixtureServerHandle | null = null;
let fixtureUrl = "";

test.beforeAll(async () => {
  fixtureServer = await startT10FixtureServer();
  fixtureUrl = fixtureServer.url;
});

test.afterAll(async () => {
  if (fixtureServer) {
    await fixtureServer.close();
    fixtureServer = null;
  }
});

function makeLinkingE2EDataset(revision = "r1"): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "m3-t09-linking-pw",
    revision,
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1", "Q2"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1", "S2"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: "Query Chr1", length: 12000 },
      { assemblyId: "aq", id: "Q2", label: "Query Chr2", length: 10000 },
      { assemblyId: "as", id: "S1", label: "Subject Chr1", length: 15000 },
      { assemblyId: "as", id: "S2", label: "Subject Chr2", length: 12000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "qf1",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 800,
        end: 1800,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "qf2",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 3500,
        end: 4500,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "annq",
        id: "qf3",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 7200,
        end: 8200,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "annq",
        id: "qf4",
        sequence: { assemblyId: "aq", sequenceId: "Q2" },
        start: 1500,
        end: 3000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 1000,
        end: 2200,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf2",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 4200,
        end: 5400,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf3",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 8500,
        end: 9800,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "anns",
        id: "sf4",
        sequence: { assemblyId: "as", sequenceId: "S2" },
        start: 2000,
        end: 3600,
        kind: "gene",
        strand: "forward",
      },
    ],
    anchorPairs: [
      {
        id: "p1",
        query: { annotationSetId: "annq", featureId: "qf1" },
        subject: { annotationSetId: "anns", featureId: "sf1" },
      },
      {
        id: "p2",
        query: { annotationSetId: "annq", featureId: "qf2" },
        subject: { annotationSetId: "anns", featureId: "sf2" },
      },
      {
        id: "p3",
        query: { annotationSetId: "annq", featureId: "qf3" },
        subject: { annotationSetId: "anns", featureId: "sf3" },
      },
      {
        id: "p4",
        query: { annotationSetId: "annq", featureId: "qf4" },
        subject: { annotationSetId: "anns", featureId: "sf4" },
      },
    ],
    observations: [
      {
        id: "o1",
        pairId: "p1",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "1",
        tags: [],
        scores: [{ raw: "100", definitionId: "score", numericValue: 100 }],
      },
      {
        id: "o2",
        pairId: "p2",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "2",
        tags: [],
        scores: [{ raw: "90", definitionId: "score", numericValue: 90 }],
      },
      {
        id: "o3",
        pairId: "p3",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "3",
        tags: [],
        scores: [{ raw: "80", definitionId: "score", numericValue: 80 }],
      },
      {
        id: "o4",
        pairId: "p4",
        sourceId: "src1",
        sourceGroup: null,
        sourceRecord: "4",
        tags: [],
        scores: [{ raw: "95", definitionId: "score", numericValue: 95 }],
      },
    ],
    blocks: [
      {
        id: "blk-1",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 12000 },
        membershipCoverage: "complete",
        orientation: "forward",
        sourceIds: ["src1"],
        metrics: [],
      },
      {
        id: "blk-2",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 0, end: 8000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 0, end: 9000 },
        membershipCoverage: "complete",
        orientation: "reverse",
        sourceIds: ["src1"],
        metrics: [],
      },
    ],
    memberships: [
      { blockId: "blk-1", pairId: "p1", observationIds: ["o1"] },
      { blockId: "blk-1", pairId: "p2", observationIds: ["o2"] },
      { blockId: "blk-1", pairId: "p3", observationIds: ["o3"] },
      { blockId: "blk-2", pairId: "p4", observationIds: ["o4"] },
    ],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "M3-T09 PW Linking Fixture",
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
    provenance: { sourceIds: ["src1"], transformations: [] },
  };
}

test.describe("M3-T09 cross-view linking helpers in real browsers", () => {
  for (const macroKind of ["parallel", "circular"] as const) {
    test(`links ${macroKind} macro -> density -> micro end-to-end (select, brush drag, centerOnFeature, revision switch, deselect, dispose)`, async ({
      page,
    }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.goto(fixtureUrl);
      await page.waitForFunction(() =>
        Boolean((window as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
      );

      const ds1 = makeLinkingE2EDataset("r1");
      const ds2 = makeLinkingE2EDataset("r2");

      const mounted = await page.evaluate(
        async (payload: { kind: "parallel" | "circular"; ds: unknown }) => {
          const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
          const macroHost = document.getElementById("chart-a")!;
          const densityHost = document.getElementById("chart-b")!;
          const microHost = document.getElementById("chart-c")!;
          macroHost.innerHTML = "";
          densityHost.innerHTML = "";
          microHost.innerHTML = "";

          const macroRes =
            payload.kind === "parallel"
              ? await api.createParallelChart(macroHost, {
                  dataset: payload.ds,
                  label: "Linked Parallel Macro",
                  width: 600,
                  height: 240,
                })
              : await api.createCircularChart(macroHost, {
                  dataset: payload.ds,
                  label: "Linked Circular Macro",
                  width: 420,
                  height: 360,
                });
          if (!macroRes.ok) return { ok: false, step: "macro", diags: macroRes.diagnostics };

          const densityRes = await api.createDensityChart(densityHost, {
            dataset: payload.ds,
            label: "Linked Density",
            width: 600,
            height: 120,
          });
          if (!densityRes.ok) return { ok: false, step: "density", diags: densityRes.diagnostics };

          const microRes = await api.createMicroChart(microHost, {
            dataset: payload.ds,
            label: "Linked Micro",
            queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
            width: 600,
            height: 240,
          });
          if (!microRes.ok) return { ok: false, step: "micro", diags: microRes.diagnostics };

          const linkDiagnostics: unknown[] = [];
          const link = api.linkMacroDensityMicro({
            macro: macroRes.value,
            density: densityRes.value,
            micro: microRes.value,
            dataset: payload.ds,
            selectionMode: "block",
            initialBrush: { kind: "fraction", fraction: 0.6, align: "start" },
            onDiagnostic: (d: unknown) => linkDiagnostics.push(d),
          });

          api.charts.macro = macroRes.value;
          api.charts.density = densityRes.value;
          api.charts.micro = microRes.value;
          (window as unknown as Record<string, unknown>).__m3Link = link;
          (window as unknown as Record<string, unknown>).__m3LinkDiagnostics = linkDiagnostics;

          return {
            ok: true,
            macroState: macroRes.value.getStatus().state,
            densityState: densityRes.value.getStatus().state,
            microState: microRes.value.getStatus().state,
          };
        },
        { kind: macroKind, ds: ds1 as unknown },
      );

      expect(mounted.ok).toBe(true);
      expect(mounted.macroState).toBe("ready");
      expect(mounted.densityState).toBe("ready");
      expect(mounted.microState).toBe("ready");

      // 1. Select macro block blk-1 via the accessible block selector in the real browser UI
      const blockSelect = page.locator("#chart-a select");
      await blockSelect.selectOption("blk-1");

      await page.waitForFunction(() => {
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        const win = api.charts.density.getBrushWindow();
        const microRegion = api.charts.micro.getStatus().queryRegion;
        return (
          win !== null &&
          win.start === 0 &&
          win.end === 6000 &&
          microRegion !== null &&
          microRegion.start === 0 &&
          microRegion.end === 6000
        );
      });

      const afterMacroSelect = await page.evaluate(() => {
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        return {
          densitySeq: api.charts.density.getStatus().sequence?.sequenceId,
          brush: api.charts.density.getBrushWindow(),
          microStatus: api.charts.micro.getStatus(),
        };
      });
      expect(afterMacroSelect.densitySeq).toBe("Q1");
      expect(afterMacroSelect.brush).toMatchObject({ start: 0, end: 6000 });
      expect(afterMacroSelect.microStatus.queryRegion).toMatchObject({ start: 0, end: 6000 });
      expect(afterMacroSelect.microStatus.ribbonCount).toBe(2);

      // 2. Real pointer drag on density canvas to select a narrower sub-window -> micro updates
      const densityCanvasHost = page.locator('#chart-b [data-role="canvas-host"]');
      await densityCanvasHost.scrollIntoViewIfNeeded();
      const box = (await densityCanvasHost.boundingBox())!;
      expect(box.width).toBeGreaterThan(200);

      // Drag over the left ~35% of the density plot (starting past brush overlay? Clear or redraw by dragging outside current selection: right side [65%, 95%])
      await page.mouse.move(box.x + box.width * 0.65, box.y + 45);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.92, box.y + 45, { steps: 6 });
      await page.mouse.up();

      await page.waitForFunction(() => {
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        const win = api.charts.density.getBrushWindow();
        const microRegion = api.charts.micro.getStatus().queryRegion;
        return (
          win !== null &&
          win.start > 5000 &&
          microRegion !== null &&
          microRegion.start === win.start &&
          microRegion.end === win.end
        );
      });

      const afterBrushDrag = await page.evaluate(() => {
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        return {
          brush: api.charts.density.getBrushWindow(),
          microRegion: api.charts.micro.getStatus().queryRegion,
        };
      });
      expect(afterBrushDrag.brush.start).toBeGreaterThan(5000);
      expect(afterBrushDrag.microRegion.start).toBe(afterBrushDrag.brush.start);
      expect(afterBrushDrag.microRegion.end).toBe(afterBrushDrag.brush.end);

      // 3. micro.centerOnFeature(qf2) -> density brush repositions cleanly ONCE with zero feedback loop
      const afterCenter = await page.evaluate(async () => {
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        let brushEvents = 0;
        const probe = api.charts.density.on("brushchange", () => {
          brushEvents += 1;
        });
        const microGenBefore = api.charts.micro.getStatus().generation;
        const centerRes = api.charts.micro.centerOnFeature(
          { annotationSetId: "annq", featureId: "qf2" },
          { windowSpan: 2400 },
        );
        await new Promise((r) => setTimeout(r, 40));
        if (probe.ok) probe.value();
        return {
          ok: centerRes.ok,
          brushEvents,
          microGenDelta: api.charts.micro.getStatus().generation - microGenBefore,
          brush: api.charts.density.getBrushWindow(),
          microRegion: api.charts.micro.getStatus().queryRegion,
        };
      });

      expect(afterCenter.ok).toBe(true);
      expect(afterCenter.brushEvents).toBe(0);
      expect(afterCenter.microGenDelta).toBe(1);
      expect(afterCenter.brush.start).toBe(afterCenter.microRegion.start);
      expect(afterCenter.brush.end).toBe(afterCenter.microRegion.end);
      expect(afterCenter.brush.start).toBeLessThan(3500);
      expect(afterCenter.brush.end).toBeGreaterThan(4500);

      // 4. Dataset revision switch (r1 -> r2) propagates cleanly across all three charts
      const afterRevisionSwitch = await page.evaluate(async (nextDs: unknown) => {
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        const link = (window as unknown as { __m3Link: any }).__m3Link;
        const setRes = link.setDataset(nextDs);
        const updRes = await api.charts.macro.update({ dataset: nextDs });
        await new Promise((r) => setTimeout(r, 40));
        return {
          setOk: setRes.ok,
          updOk: updRes.ok,
          macroRev: api.charts.macro.getStatus().revision,
          densityRev: api.charts.density.getStatus().revision,
          microRev: api.charts.micro.getStatus().revision,
        };
      }, ds2 as unknown);
      expect(afterRevisionSwitch).toEqual({
        setOk: true,
        updOk: true,
        macroRev: "r2",
        densityRev: "r2",
        microRev: "r2",
      });

      // 5. Clear macro selection -> clears density brush cleanly
      const afterClear = await page.evaluate(async () => {
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        api.charts.macro.clearSelection();
        await new Promise((r) => setTimeout(r, 40));
        return {
          macroSel: api.charts.macro.getSelection(),
          brush: api.charts.density.getBrushWindow(),
        };
      });
      expect(afterClear.macroSel).toBeNull();
      expect(afterClear.brush).toBeNull();

      // 6. Dispose link -> charts stay alive and operate independently
      const afterDispose = await page.evaluate(async () => {
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        const link = (window as unknown as { __m3Link: any }).__m3Link;
        const diags = (window as unknown as { __m3LinkDiagnostics: unknown[] }).__m3LinkDiagnostics;

        link.dispose();
        link.dispose();

        const microGenBefore = api.charts.micro.getStatus().generation;
        const densitySeqBefore = api.charts.density.getStatus().sequence?.sequenceId;

        const selRes = api.charts.macro.selectBlock("blk-2");
        await new Promise((r) => setTimeout(r, 40));

        const brushRes = api.charts.density.setBrushWindow({ start: 1000, end: 4000 });
        await new Promise((r) => setTimeout(r, 40));

        return {
          disposed: link.disposed,
          macroState: api.charts.macro.getStatus().state,
          densityState: api.charts.density.getStatus().state,
          microState: api.charts.micro.getStatus().state,
          selOk: selRes.ok,
          brushOk: brushRes.ok,
          densitySeqUnchanged:
            api.charts.density.getStatus().sequence?.sequenceId === densitySeqBefore,
          microGenUnchanged: api.charts.micro.getStatus().generation === microGenBefore,
          diagCount: diags.length,
        };
      });

      expect(afterDispose).toEqual({
        disposed: true,
        macroState: "ready",
        densityState: "ready",
        microState: "ready",
        selOk: true,
        brushOk: true,
        densitySeqUnchanged: true,
        microGenUnchanged: true,
        diagCount: 0,
      });

      expect(pageErrors).toEqual([]);
    });
  }
});
