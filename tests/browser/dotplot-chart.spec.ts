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

function makeInteractiveDotplotDataset(): SyntenyDataset {
  const features: SyntenyDataset["features"] = [];
  const anchorPairs: SyntenyDataset["anchorPairs"] = [];
  const observations: SyntenyDataset["observations"] = [];
  const memberships: SyntenyDataset["memberships"] = [];

  // 20 forward diagonal pairs on Q1 x S1
  for (let i = 0; i < 20; i++) {
    const qId = `q1_${i}`;
    const sId = `s1_${i}`;
    const pId = `p_fwd_${i}`;
    const oId = `o_fwd_${i}`;
    features.push(
      {
        annotationSetId: "annq",
        id: qId,
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000 + i * 4000,
        end: 1400 + i * 4000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: sId,
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 1000 + i * 4000,
        end: 1600 + i * 4000,
        kind: "gene",
        strand: "forward",
      },
    );
    anchorPairs.push({
      id: pId,
      query: { annotationSetId: "annq", featureId: qId },
      subject: { annotationSetId: "anns", featureId: sId },
    });
    observations.push({
      id: oId,
      pairId: pId,
      sourceId: "seed",
      sourceGroup: null,
      sourceRecord: String(i),
      tags: ["seed"],
      scores: [{ raw: String(100 + i * 10), definitionId: "score", numericValue: 100 + i * 10 }],
    });
    memberships.push({ blockId: "blk-fwd", pairId: pId, observationIds: [oId] });
  }

  // 15 reverse anti-diagonal pairs on Q2 x S2
  for (let i = 0; i < 15; i++) {
    const qId = `q2_${i}`;
    const sId = `s2_${i}`;
    const pId = `p_rev_${i}`;
    const oId = `o_rev_${i}`;
    features.push(
      {
        annotationSetId: "annq",
        id: qId,
        sequence: { assemblyId: "aq", sequenceId: "Q2" },
        start: 2000 + i * 5000,
        end: 2500 + i * 5000,
        kind: "gene",
        strand: "reverse",
      },
      {
        annotationSetId: "anns",
        id: sId,
        sequence: { assemblyId: "as", sequenceId: "S2" },
        start: 80000 - i * 5000,
        end: 80600 - i * 5000,
        kind: "gene",
        strand: "reverse",
      },
    );
    anchorPairs.push({
      id: pId,
      query: { annotationSetId: "annq", featureId: qId },
      subject: { annotationSetId: "anns", featureId: sId },
    });
    observations.push({
      id: oId,
      pairId: pId,
      sourceId: "seed",
      sourceGroup: null,
      sourceRecord: String(100 + i),
      tags: ["seed"],
      scores: [{ raw: String(300 + i * 15), definitionId: "score", numericValue: 300 + i * 15 }],
    });
    memberships.push({ blockId: "blk-rev", pairId: pId, observationIds: [oId] });
  }

  return {
    schemaVersion: "0.1.0",
    datasetId: "pw-dotplot-interactive",
    revision: "r1",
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
      { assemblyId: "aq", id: "Q1", label: "Query 1", length: 100_000 },
      { assemblyId: "aq", id: "Q2", label: "Query 2", length: 100_000 },
      { assemblyId: "as", id: "S1", label: "Subject 1", length: 100_000 },
      { assemblyId: "as", id: "S2", label: "Subject 2", length: 100_000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features,
    anchorPairs,
    observations,
    blocks: [
      {
        id: "blk-fwd",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 100_000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 100_000 },
        orientation: "forward",
        membershipCoverage: "complete",
        sourceIds: ["seed"],
        metrics: [],
      },
      {
        id: "blk-rev",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 0, end: 100_000 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 0, end: 100_000 },
        orientation: "reverse",
        membershipCoverage: "complete",
        sourceIds: ["seed"],
        metrics: [],
      },
    ],
    memberships,
    sources: [
      {
        id: "seed",
        kind: "synthetic",
        label: "Playwright Dotplot Source",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [
      { id: "score", name: "Score", description: "Anchor score", units: null, direction: "higher" },
    ],
    provenance: { sourceIds: ["seed"], transformations: [] },
  };
}

test.describe("M3-T08 Dotplot end-to-end (2D brush zoom, hover, colorBy, recovery, export, 100k perf)", () => {
  for (const backend of ["auto", "canvas"] as const) {
    test(`2D brush zoom, clipped labels, double-click/resetZoom, nearest-pair hover, colorBy, and export under backend="${backend}"`, async ({
      page,
    }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await page.goto(fixtureUrl);
      await page.waitForFunction(() =>
        Boolean((window as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
      );

      const ds = makeInteractiveDotplotDataset();
      const setup = await page.evaluate(
        async ({ datasetJson, pref }) => {
          const dataset = JSON.parse(datasetJson) as unknown;
          const api = (window as unknown as { __synvistaT10: Record<string, unknown> })
            .__synvistaT10;
          const createDotplotChart = api.createDotplotChart as (
            el: HTMLElement,
            opts: Record<string, unknown>,
          ) => Promise<{ ok: boolean; value?: Record<string, unknown>; diagnostics?: unknown }>;

          const host = document.getElementById("chart-a")!;
          host.style.width = "520px";
          host.style.height = "560px";

          const res = await createDotplotChart(host, {
            dataset,
            label: "Playwright Dotplot",
            width: 500,
            height: 500,
            paddingLeft: 50,
            paddingRight: 50,
            paddingTop: 50,
            paddingBottom: 50,
            pointRadius: 3,
            backend: pref,
          });
          if (!res.ok || !res.value) {
            return { ok: false, diagnostics: res.diagnostics };
          }
          const chart = res.value;
          const events: unknown[] = [];
          (chart.on as (ev: string, fn: (p: unknown) => void) => void)("viewportchange", (p) =>
            events.push(p),
          );
          (api.charts as Record<string, unknown>).dot = chart;
          (window as unknown as Record<string, unknown>).__dotEvents = events;

          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const canvas = host.querySelector("canvas")!;
          const rect = canvas.getBoundingClientRect();
          const status = (chart.getStatus as () => Record<string, unknown>)();
          const vp = (chart.getViewport as () => Record<string, unknown>)();
          return {
            ok: true,
            status,
            vp,
            rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          };
        },
        { datasetJson: JSON.stringify(ds), pref: backend },
      );

      expect(setup.ok, JSON.stringify(setup)).toBe(true);
      if (!setup.ok) return;
      expect(setup.status!.state).toBe("ready");
      if (backend === "canvas") {
        expect(setup.status!.activeBackend).toBe("canvas2d");
      } else {
        expect(["pixi-webgl", "canvas2d"]).toContain(setup.status!.activeBackend);
      }
      expect(setup.vp!.visiblePairCount).toBe(35);

      // Nearest-pair hover over p_fwd_0: accX = 1200, accY = 1300 on [0, 200000] in plot [50..450]x[50..450]
      const p0X = setup.rect!.left + 50 + (1200 / 200_000) * 400;
      const p0Y = setup.rect!.top + 450 - (1300 / 200_000) * 400;
      await page.mouse.move(p0X, p0Y);
      const tooltipText = await page.locator('#chart-a [data-role="hover-tooltip"]').textContent();
      expect(tooltipText).toContain("q1_0");
      expect(tooltipText).toContain("s1_0");
      expect(tooltipText).toContain("blk-fwd");

      // 2D brush drag over lower-left quadrant (Q1 x S1): plot x [50..240], plot y [260..450]
      await page.mouse.move(setup.rect!.left + 50, setup.rect!.top + 260);
      await page.mouse.down();
      await page.mouse.move(setup.rect!.left + 240, setup.rect!.top + 450, { steps: 5 });
      await page.mouse.up();

      const afterBrush = await page.evaluate(() => {
        const api = (
          window as unknown as {
            __synvistaT10: { charts: Record<string, Record<string, unknown>> };
          }
        ).__synvistaT10;
        const chart = api.charts.dot!;
        const vp = (chart.getViewport as () => Record<string, unknown>)();
        const ids = (
          chart.getVisiblePairIds as () => { ok: boolean; value: { pairIds: string[] } }
        )();
        const xLabels = Array.from(
          document.querySelectorAll('#chart-a [data-role="dotplot-x-label"]'),
        ).map((el) => ({
          seq: el.getAttribute("data-sequence-id"),
          text: el.textContent,
          left: Number.parseFloat((el as HTMLElement).style.left),
        }));
        const yLabels = Array.from(
          document.querySelectorAll('#chart-a [data-role="dotplot-y-label"]'),
        ).map((el) => ({
          seq: el.getAttribute("data-sequence-id"),
          text: el.textContent,
          top: Number.parseFloat((el as HTMLElement).style.top),
        }));
        const events = (window as unknown as { __dotEvents: Array<Record<string, unknown>> })
          .__dotEvents;
        return {
          vp,
          ids: ids.value.pairIds,
          xLabels,
          yLabels,
          lastEvent: events[events.length - 1],
        };
      });

      expect(afterBrush.vp.isZoomed).toBe(true);
      expect(afterBrush.vp.visiblePairCount).toBe(20);
      expect(afterBrush.ids).toHaveLength(20);
      expect(afterBrush.lastEvent?.reason).toBe("brush");
      // Q1 & S1 labels clipped and re-centered at exact plot midpoint (250 px)!
      expect(afterBrush.xLabels).toHaveLength(1);
      expect(afterBrush.xLabels[0]?.seq).toBe("Q1");
      expect(afterBrush.xLabels[0]?.left).toBeCloseTo(250, 0);
      expect(afterBrush.yLabels).toHaveLength(1);
      expect(afterBrush.yLabels[0]?.seq).toBe("S1");
      expect(afterBrush.yLabels[0]?.top).toBeCloseTo(250, 0);

      // Double-click restores full zoom
      await page.mouse.dblclick(setup.rect!.left + 200, setup.rect!.top + 200);
      const afterDblClick = await page.evaluate(() => {
        const api = (
          window as unknown as {
            __synvistaT10: { charts: Record<string, Record<string, unknown>> };
          }
        ).__synvistaT10;
        const chart = api.charts.dot!;
        const events = (window as unknown as { __dotEvents: Array<Record<string, unknown>> })
          .__dotEvents;
        return {
          vp: (chart.getViewport as () => Record<string, unknown>)(),
          lastReason: events[events.length - 1]?.reason,
        };
      });
      expect(afterDblClick.vp.isZoomed).toBe(false);
      expect(afterDblClick.vp.visiblePairCount).toBe(35);
      expect(afterDblClick.lastReason).toBe("double-click");

      // Switch colorBy to orientation and score, then test exportSvg overflow & decoded non-blank exportPng
      const exportCheck = await page.evaluate(async () => {
        const api = (
          window as unknown as {
            __synvistaT10: { charts: Record<string, Record<string, unknown>> };
          }
        ).__synvistaT10;
        const chart = api.charts.dot!;
        const updOrient = await (chart.update as (i: unknown) => Promise<{ ok: boolean }>)({
          options: { colorBy: "orientation" },
        });
        const axisText = document.querySelector(
          '#chart-a [data-role="dotplot-labels"]',
        )?.textContent;
        // At 2×, p_fwd_10 and p_rev_5 are centered on (264.8,734.8) and (609,278.8).
        // A direction stroke through the center would obscure the original blue/red fills.
        const oriented = await (
          chart.exportPng as (o: unknown) => Promise<{ value: { blob: Blob } }>
        )({ scale: 2, background: "#ffffff" });
        const points = await createImageBitmap(oriented.value.blob);
        const surface = document.createElement("canvas");
        surface.width = points.width;
        surface.height = points.height;
        const ctx = surface.getContext("2d")!;
        ctx.drawImage(points, 0, 0);
        points.close();
        const blue = ctx.getImageData(264, 734, 1, 1).data[2];
        const red = ctx.getImageData(609, 278, 1, 1).data[0];
        const updScore = await (chart.update as (i: unknown) => Promise<{ ok: boolean }>)({
          options: { colorBy: "score", scoreDefinitionId: "score" },
        });

        // SVG export under & above maxVectorPoints
        const svgOk = (
          chart.exportSvg as (o?: unknown) => {
            ok: boolean;
            value?: { svg: string; emittedPoints: number; truncated: boolean };
          }
        )({ title: "PW Dotplot" });
        const parser = new DOMParser();
        const xmlDoc = svgOk.ok ? parser.parseFromString(svgOk.value!.svg, "image/svg+xml") : null;
        const xmlParseError = xmlDoc ? xmlDoc.querySelector("parsererror") !== null : true;

        const svgErr = (
          chart.exportSvg as (o?: unknown) => { ok: boolean; diagnostics?: Array<{ code: string }> }
        )({
          maxVectorPoints: 5,
          overflowPolicy: "error",
        });
        const svgTrunc = (
          chart.exportSvg as (o?: unknown) => {
            ok: boolean;
            value?: { emittedPoints: number; truncated: boolean };
            diagnostics?: Array<{ code: string; severity: string }>;
          }
        )({
          maxVectorPoints: 5,
          overflowPolicy: "truncate",
        });

        // PNG export + decode non-blank pixel verification
        const pngRes = await (
          chart.exportPng as (o?: unknown) => Promise<{
            ok: boolean;
            value?: { blob: Blob; width: number; height: number };
          }>
        )({ scale: 2, background: "#ffffff" });

        let decodedW = 0;
        let decodedH = 0;
        let nonWhitePixels = 0;
        if (pngRes.ok && pngRes.value) {
          const bmp = await createImageBitmap(pngRes.value.blob);
          decodedW = bmp.width;
          decodedH = bmp.height;
          const off = document.createElement("canvas");
          off.width = bmp.width;
          off.height = bmp.height;
          const ctx = off.getContext("2d")!;
          ctx.drawImage(bmp, 0, 0);
          bmp.close();
          const pixels = ctx.getImageData(0, 0, off.width, off.height).data;
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i]! < 250 || pixels[i + 1]! < 250 || pixels[i + 2]! < 250) {
              nonWhitePixels++;
            }
          }
        }

        (chart.dispose as () => void)();
        return {
          updOrientOk: updOrient.ok,
          axisText,
          blue,
          red,
          updScoreOk: updScore.ok,
          svgOk: svgOk.ok,
          svgHasForeignObject: svgOk.value?.svg.includes("foreignObject") ?? true,
          svgEmitted: svgOk.value?.emittedPoints ?? 0,
          xmlParseError,
          svgErrCode: svgErr.diagnostics?.[0]?.code ?? null,
          svgTruncEmitted: svgTrunc.value?.emittedPoints ?? 0,
          svgTruncWarnCode: svgTrunc.diagnostics?.[0]?.code ?? null,
          pngOk: pngRes.ok,
          decodedW,
          decodedH,
          nonWhitePixels,
        };
      });

      expect(exportCheck.updOrientOk).toBe(true);
      expect(exportCheck.axisText).toBe("Query 1Query 2Subject 1Subject 2");
      expect(exportCheck.blue).toBeGreaterThan(235);
      expect(exportCheck.red).toBeGreaterThan(230);
      expect(exportCheck.updScoreOk).toBe(true);
      expect(exportCheck.svgOk).toBe(true);
      expect(exportCheck.svgHasForeignObject).toBe(false);
      expect(exportCheck.svgEmitted).toBe(35);
      expect(exportCheck.xmlParseError).toBe(false);
      expect(exportCheck.svgErrCode).toBe("resource-limit");
      expect(exportCheck.svgTruncEmitted).toBe(5);
      expect(exportCheck.svgTruncWarnCode).toBe("resource-limit");
      expect(exportCheck.pngOk).toBe(true);
      expect(exportCheck.decodedW).toBe(1000);
      expect(exportCheck.decodedH).toBe(1000);
      expect(exportCheck.nonWhitePixels).toBeGreaterThan(500);
      expect(pageErrors).toEqual([]);
    });
  }

  test("real WEBGL_lose_context recovers permanently to Canvas 2D and preserves zoomed viewport", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const result = await page.evaluate(async (datasetJson) => {
      const dataset = JSON.parse(datasetJson) as unknown;
      const api = (window as unknown as { __synvistaT10: Record<string, unknown> }).__synvistaT10;
      const createDotplotChart = api.createDotplotChart as (
        el: HTMLElement,
        opts: Record<string, unknown>,
      ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;

      const host = document.getElementById("chart-a")!;
      const res = await createDotplotChart(host, {
        dataset,
        label: "Context Loss Dotplot",
        width: 480,
        height: 480,
        backend: "auto",
      });
      if (!res.ok || !res.value) return { ok: false, skipped: false };
      const chart = res.value;
      const beforeStatus = (chart.getStatus as () => { activeBackend: string; state: string })();
      if (beforeStatus.activeBackend !== "pixi-webgl") {
        (chart.dispose as () => void)();
        return { ok: true, skipped: true, beforeBackend: beforeStatus.activeBackend };
      }

      // Zoom before context loss
      (chart.setViewport as (v: unknown) => void)({
        xDomain: { start: 0, end: 100_000 },
        yDomain: { start: 0, end: 100_000 },
      });

      const reasons: string[] = [];
      (chart.on as (ev: string, fn: (p: { reason: string }) => void) => void)("statuschange", (p) =>
        reasons.push(p.reason),
      );

      // Trigger real WEBGL_lose_context
      const webglCanvas = host.querySelector(
        'canvas[data-backend="pixi-webgl"]',
      ) as HTMLCanvasElement;
      const gl = webglCanvas.getContext("webgl2") ?? webglCanvas.getContext("webgl");
      const loseExt = gl?.getExtension("WEBGL_lose_context");
      loseExt?.loseContext();

      // Wait for automatic recovery to canvas2d
      const deadline = performance.now() + 5000;
      while (performance.now() < deadline) {
        const st = (chart.getStatus as () => { activeBackend: string; state: string })();
        if (st.activeBackend === "canvas2d" && st.state === "ready") break;
        await new Promise((r) => setTimeout(r, 20));
      }

      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const afterStatus = (chart.getStatus as () => { activeBackend: string; state: string })();
      const afterVp = (
        chart.getViewport as () => { isZoomed: boolean; visiblePairCount: number }
      )();
      const canvas2d = host.querySelector(
        'canvas[data-backend="canvas2d"]',
      ) as HTMLCanvasElement | null;
      let nonWhite = 0;
      if (canvas2d) {
        const ctx = canvas2d.getContext("2d")!;
        const data = ctx.getImageData(0, 0, canvas2d.width, canvas2d.height).data;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i]! < 250 || data[i + 1]! < 250 || data[i + 2]! < 250) nonWhite++;
        }
      }
      (chart.dispose as () => void)();
      return {
        ok: true,
        skipped: false,
        beforeBackend: beforeStatus.activeBackend,
        afterBackend: afterStatus.activeBackend,
        afterState: afterStatus.state,
        afterVp,
        reasons,
        nonWhite,
      };
    }, JSON.stringify(makeInteractiveDotplotDataset()));

    expect(result.ok).toBe(true);
    if (!result.skipped) {
      expect(result.beforeBackend).toBe("pixi-webgl");
      expect(result.afterBackend).toBe("canvas2d");
      expect(result.afterState).toBe("ready");
      expect(result.afterVp?.isZoomed).toBe(true);
      expect(result.afterVp?.visiblePairCount).toBe(20);
      expect(result.reasons).toContain("context-loss");
      expect(result.reasons).toContain("recovered-to-canvas");
      expect(result.nonWhite).toBeGreaterThan(200);
    }
    expect(pageErrors).toEqual([]);
  });

  test("targeted 100,000-pair interactive workload completes cleanly on WebGL and Canvas 2D without crash or leak", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const metrics = await page.evaluate(async () => {
      const api = (window as unknown as { __synvistaT10: Record<string, unknown> }).__synvistaT10;
      const prepareDataset = api.prepareDataset as (d: unknown) => { ok: boolean; value?: unknown };
      const createDotplotChart = api.createDotplotChart as (
        el: HTMLElement,
        opts: Record<string, unknown>,
      ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;

      const PAIR_COUNT = 100_000;
      const features: unknown[] = new Array(PAIR_COUNT * 2);
      const anchorPairs: unknown[] = new Array(PAIR_COUNT);
      for (let i = 0; i < PAIR_COUNT; i++) {
        const qSeq = i < 50_000 ? "Q1" : "Q2";
        const sSeq = i < 50_000 ? "S1" : "S2";
        const qPos = (i % 50_000) * 100;
        const sPos = ((i * 7 + (i % 13) * 17) % 50_000) * 100;
        const qId = `qf${i}`;
        const sId = `sf${i}`;
        features[i * 2] = {
          annotationSetId: "annq",
          id: qId,
          sequence: { assemblyId: "aq", sequenceId: qSeq },
          start: qPos,
          end: qPos + 50,
          kind: "gene",
          strand: "forward",
        };
        features[i * 2 + 1] = {
          annotationSetId: "anns",
          id: sId,
          sequence: { assemblyId: "as", sequenceId: sSeq },
          start: sPos,
          end: sPos + 50,
          kind: "gene",
          strand: "forward",
        };
        anchorPairs[i] = {
          id: `p${i}`,
          query: { annotationSetId: "annq", featureId: qId },
          subject: { annotationSetId: "anns", featureId: sId },
        };
      }

      const raw = {
        schemaVersion: "0.1.0",
        datasetId: "dotplot-100k-perf",
        revision: "r1",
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
          { assemblyId: "aq", id: "Q1", length: 5_000_000 },
          { assemblyId: "aq", id: "Q2", length: 5_000_000 },
          { assemblyId: "as", id: "S1", length: 5_000_000 },
          { assemblyId: "as", id: "S2", length: 5_000_000 },
        ],
        annotationSets: [
          { id: "annq", assemblyId: "aq", version: null },
          { id: "anns", assemblyId: "as", version: null },
        ],
        features,
        anchorPairs,
        observations: [],
        blocks: [],
        memberships: [],
        sources: [
          {
            id: "synth-100k",
            kind: "synthetic",
            label: "100k Dotplot Benchmark",
            uri: null,
            sha256: null,
            producer: { name: null, version: null },
          },
        ],
        sourceGroups: [],
        sourceMappings: [],
        scoreDefinitions: [],
        provenance: { sourceIds: ["synth-100k"], transformations: [] },
      };

      const tPrep0 = performance.now();
      const prep = prepareDataset(raw);
      const prepareMs = performance.now() - tPrep0;
      if (!prep.ok || !prep.value) return { ok: false };

      const waitPaint = () =>
        new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

      const results: Record<string, unknown> = { prepareMs };
      for (const pref of ["auto", "canvas"] as const) {
        const host = document.getElementById("chart-a")!;
        host.innerHTML = "";

        const t0 = performance.now();
        const res = await createDotplotChart(host, {
          dataset: prep.value,
          label: `100k Dotplot (${pref})`,
          width: 600,
          height: 600,
          pointRadius: 1.5,
          backend: pref,
        });
        await waitPaint();
        const firstDisplayMs = performance.now() - t0;
        if (!res.ok || !res.value) return { ok: false, failedPref: pref };
        const chart = res.value;
        const status = (
          chart.getStatus as () => { activeBackend: string; visiblePairCount: number }
        )();

        // Measure 2D brush zoom redraw via setViewport (quarter genome -> ~25k points)
        const tZoom0 = performance.now();
        (chart.setViewport as (v: unknown) => void)({
          xDomain: { start: 0, end: 2_500_000 },
          yDomain: { start: 0, end: 2_500_000 },
        });
        await waitPaint();
        const brushZoomRedrawMs = performance.now() - tZoom0;
        const zoomedCount = (chart.getViewport as () => { visiblePairCount: number })()
          .visiblePairCount;

        // Measure 20 synchronous nearest-pair hover lookups
        const canvasHost = host.querySelector('[data-role="canvas-host"]')!;
        const canvas = host.querySelector("canvas")!;
        const rect = canvas.getBoundingClientRect();
        const hoverTimes: number[] = [];
        let hoverHits = 0;
        for (let k = 0; k < 20; k++) {
          const cx = rect.left + 80 + k * 20;
          const cy = rect.top + 80 + k * 20;
          const th0 = performance.now();
          canvasHost.dispatchEvent(
            new PointerEvent("pointermove", { clientX: cx, clientY: cy, bubbles: true }),
          );
          hoverTimes.push(performance.now() - th0);
          const tt = host.querySelector('[data-role="hover-tooltip"]') as HTMLElement | null;
          if (tt && tt.style.display === "block") hoverHits++;
        }
        const hoverMeanMs = hoverTimes.reduce((a, b) => a + b, 0) / hoverTimes.length;
        const hoverMaxMs = Math.max(...hoverTimes);

        (chart.dispose as () => void)();
        const residualChildren = host.children.length;

        results[pref] = {
          activeBackend: status.activeBackend,
          initialVisiblePairs: status.visiblePairCount,
          zoomedVisiblePairs: zoomedCount,
          firstDisplayMs: Number(firstDisplayMs.toFixed(2)),
          brushZoomRedrawMs: Number(brushZoomRedrawMs.toFixed(2)),
          hoverMeanMs: Number(hoverMeanMs.toFixed(3)),
          hoverMaxMs: Number(hoverMaxMs.toFixed(3)),
          hoverHits,
          residualChildren,
        };
      }

      return { ok: true, results };
    });

    expect(metrics.ok).toBe(true);
    const res = metrics.results as Record<
      string,
      {
        activeBackend: string;
        initialVisiblePairs: number;
        zoomedVisiblePairs: number;
        firstDisplayMs: number;
        brushZoomRedrawMs: number;
        hoverMeanMs: number;
        hoverMaxMs: number;
        hoverHits: number;
        residualChildren: number;
      }
    >;
    expect(res.auto!.initialVisiblePairs).toBe(100_000);
    expect(res.auto!.zoomedVisiblePairs).toBeGreaterThan(10_000);
    expect(res.auto!.residualChildren).toBe(0);
    expect(res.canvas!.activeBackend).toBe("canvas2d");
    expect(res.canvas!.initialVisiblePairs).toBe(100_000);
    expect(res.canvas!.zoomedVisiblePairs).toBeGreaterThan(10_000);
    expect(res.canvas!.residualChildren).toBe(0);
    expect(pageErrors).toEqual([]);
  });
});
