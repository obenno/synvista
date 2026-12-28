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

function makeDensityFixtureDataset(featureCount: number, revision = "r1"): SyntenyDataset {
  const features: SyntenyDataset["features"] = [];
  const pairs: SyntenyDataset["anchorPairs"] = [];
  for (let i = 0; i < featureCount; i++) {
    const start = Math.floor((i * 1000) / Math.max(1, featureCount));
    const end = Math.min(1000, start + 25);
    features.push({
      annotationSetId: "annq",
      id: `qf_${i}`,
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start,
      end: Math.max(start + 1, end),
      kind: "gene",
      strand: "forward",
    });
    features.push({
      annotationSetId: "anns",
      id: `sf_${i}`,
      sequence: { assemblyId: "as", sequenceId: "S1" },
      start: start * 2,
      end: Math.min(2000, start * 2 + 40),
      kind: "gene",
      strand: "forward",
    });
    if (i % 2 === 0) {
      pairs.push({
        id: `pair_${i}`,
        query: { annotationSetId: "annq", featureId: `qf_${i}` },
        subject: { annotationSetId: "anns", featureId: `sf_${i}` },
      });
    }
  }
  return {
    schemaVersion: "0.1.0",
    datasetId: "m3-t06-density-pw",
    revision,
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: "Chr Q1", length: 1000 },
      { assemblyId: "as", id: "S1", label: "Chr S1", length: 2000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features,
    anchorPairs: pairs,
    observations: [],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "M3-T06 PW Fixture",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["src1"], transformations: [] },
  };
}

test.describe("M3-T06 1D density + interactive brush view in real browsers", () => {
  test("renders heatmap & bars, feature-count & anchor-count, <100 & 0 counts, pointer drag & keyboard brush", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const sparseDs = makeDensityFixtureDataset(24, "r-sparse");
    const emptyDs = makeDensityFixtureDataset(0, "r-empty");

    const mountRes = await page.evaluate(
      async (payload: { sparse: unknown; empty: unknown }) => {
        const { sparse, empty } = payload;
        const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
        const root = document.getElementById("chart-a")!;
        root.style.width = "640px";
        root.innerHTML = "";

        const res = await api.createDensityChart(root, {
          dataset: sparse,
          label: "Density Sparse",
          width: 640,
          height: 130,
          displayMode: "heatmap",
          metric: "feature-count",
          backend: "auto",
        });
        if (!res.ok) return { ok: false, diagnostics: res.diagnostics };
        const chart = res.value;
        api.charts.density = chart;
        (window as unknown as { __brushEvents: any[] }).__brushEvents = [];
        chart.on("brushchange", (ev: any) => {
          (window as unknown as { __brushEvents: any[] }).__brushEvents.push(ev);
        });

        // Also verify empty 0-feature bars chart mounts cleanly in chart-b
        const rootB = document.getElementById("chart-b")!;
        rootB.style.width = "640px";
        rootB.innerHTML = "";
        const emptyRes = await api.createDensityChart(rootB, {
          dataset: empty,
          label: "Density Empty Bars",
          width: 640,
          height: 130,
          displayMode: "bars",
          metric: "anchor-count",
          backend: "canvas",
        });
        if (!emptyRes.ok) return { ok: false, diagnostics: emptyRes.diagnostics };
        api.charts.densityEmpty = emptyRes.value;

        return {
          ok: true,
          sparseStatus: chart.getStatus(),
          emptyStatus: emptyRes.value.getStatus(),
        };
      },
      { sparse: sparseDs as unknown, empty: emptyDs as unknown },
    );

    expect(mountRes.ok).toBe(true);
    expect(mountRes.sparseStatus.state).toBe("ready");
    expect(mountRes.sparseStatus.totalCount).toBe(24);
    expect(mountRes.sparseStatus.binCount).toBe(5);
    expect(mountRes.emptyStatus.state).toBe("ready");
    expect(mountRes.emptyStatus.displayMode).toBe("bars");
    expect(mountRes.emptyStatus.totalCount).toBe(0);
    expect(mountRes.emptyStatus.binCount).toBe(5);

    // Real pointer hover displays tooltip with bin interval & count
    const canvasHost = page.locator('#chart-a [data-role="canvas-host"]');
    const box = (await canvasHost.boundingBox())!;
    expect(box.width).toBeGreaterThan(200);
    await page.mouse.move(box.x + box.width * 0.25, box.y + 45);
    await expect(page.locator('#chart-a [data-role="hover-tooltip"]')).toBeVisible();
    await expect(page.locator('#chart-a [data-role="hover-tooltip"]')).toContainText("Interval:");
    await expect(page.locator('#chart-a [data-role="hover-tooltip"]')).toContainText("Features:");

    // Real pointer drag creates continuous brush window
    await page.mouse.move(box.x + 120, box.y + 45);
    await page.mouse.down();
    await page.mouse.move(box.x + 320, box.y + 45, { steps: 6 });
    await page.mouse.up();

    const afterDrag = await page.evaluate(() => {
      const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
      const events = (window as unknown as { __brushEvents: any[] }).__brushEvents;
      return {
        window: api.charts.density.getBrushWindow(),
        lastEvent: events[events.length - 1],
      };
    });
    expect(afterDrag.window).not.toBeNull();
    expect(afterDrag.window.end).toBeGreaterThan(afterDrag.window.start);
    expect(afterDrag.lastEvent.reason).toBe("pointer");

    // Keyboard nudge & Shift+ArrowRight resize & Escape clear
    const brushControl = page.locator('#chart-a [data-role="brush-control"]');
    await brushControl.focus();
    const startBefore = afterDrag.window.start;
    const widthBefore = afterDrag.window.end - afterDrag.window.start;
    await page.keyboard.press("ArrowRight");
    const afterNudge = await page.evaluate(() =>
      (window as unknown as { __synvistaT10: any }).__synvistaT10.charts.density.getBrushWindow(),
    );
    expect(afterNudge.start).toBeGreaterThan(startBefore);
    expect(afterNudge.end - afterNudge.start).toBe(widthBefore);

    await page.keyboard.press("Shift+ArrowRight");
    const afterResize = await page.evaluate(() =>
      (window as unknown as { __synvistaT10: any }).__synvistaT10.charts.density.getBrushWindow(),
    );
    expect(afterResize.end).toBeGreaterThan(afterNudge.end);

    await page.keyboard.press("Escape");
    const afterClear = await page.evaluate(() =>
      (window as unknown as { __synvistaT10: any }).__synvistaT10.charts.density.getBrushWindow(),
    );
    expect(afterClear).toBeNull();

    // Update live chart to bars + anchor-count
    const switched = await page.evaluate(async () => {
      const chart = (window as unknown as { __synvistaT10: any }).__synvistaT10.charts.density;
      const res = await chart.update({ options: { displayMode: "bars", metric: "anchor-count" } });
      return { ok: res.ok, status: chart.getStatus() };
    });
    expect(switched.ok).toBe(true);
    expect(switched.status.displayMode).toBe("bars");
    expect(switched.status.metric).toBe("anchor-count");
    expect(switched.status.totalCount).toBe(12);

    expect(pageErrors).toEqual([]);
  });

  test("preserves active brush across real WEBGL_lose_context and exports SVG + non-blank PNG reflecting brush under WebGL & Canvas 2D", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const ds = makeDensityFixtureDataset(40, "r-export");

    const result = await page.evaluate(async (dataset: unknown) => {
      const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;

      const decodePngSignatureAndColors = async (blob: Blob) => {
        const bitmap = await createImageBitmap(blob);
        const canvas = document.createElement("canvas");
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(bitmap, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let nonWhitePixels = 0;
        let blueTintedPixels = 0;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i]!;
          const g = data[i + 1]!;
          const b = data[i + 2]!;
          const a = data[i + 3]!;
          if (a > 0 && (r < 250 || g < 250 || b < 250)) nonWhitePixels++;
          // Brush fill #2563eb / stroke #1d4ed8 has noticeably stronger B than R
          if (a > 0 && b > r + 25) blueTintedPixels++;
        }
        bitmap.close();
        return {
          width: canvas.width,
          height: canvas.height,
          nonWhitePixels,
          blueTintedPixels,
        };
      };

      // Mount auto (WebGL when available) density chart
      const hostA = document.getElementById("chart-a")!;
      hostA.style.width = "640px";
      hostA.innerHTML = "";
      const resA = await api.createDensityChart(hostA, {
        dataset,
        label: "Density WebGL Export",
        width: 640,
        height: 130,
        displayMode: "heatmap",
        backend: "auto",
      });
      if (!resA.ok) return { ok: false, error: "initA failed" };
      const chartA = resA.value;
      const initialBackend = chartA.getStatus().activeBackend;

      // Export PNG before brush, then set brush and export SVG + PNG
      const pngUnbrushedRes = await chartA.exportPng({ scale: 2 });
      if (!pngUnbrushedRes.ok) return { ok: false, error: "pngUnbrushed failed" };
      const unbrushedStats = await decodePngSignatureAndColors(pngUnbrushedRes.value.blob);

      chartA.setBrushWindow({ start: 200, end: 600 });
      const svgRes = chartA.exportSvg({ title: "Density & <Brush>" });
      if (!svgRes.ok) return { ok: false, error: "svgA failed" };
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(svgRes.value.svg, "image/svg+xml");
      const xmlParseError = xmlDoc.querySelector("parsererror")?.textContent ?? null;
      const hasBrushLayer = Boolean(xmlDoc.querySelector('[data-layer="brush"]'));
      const hasForeignObject = Boolean(xmlDoc.querySelector("foreignObject"));

      const pngBrushedRes = await chartA.exportPng({ scale: 2 });
      if (!pngBrushedRes.ok) return { ok: false, error: "pngBrushed failed" };
      const brushedStats = await decodePngSignatureAndColors(pngBrushedRes.value.blob);

      // Trigger real WEBGL_lose_context if running on pixi-webgl and verify recovery preserves brush
      let triggeredRealContextLoss = false;
      if (initialBackend === "pixi-webgl") {
        const canvas = hostA.querySelector("canvas")!;
        const gl =
          (canvas.getContext("webgl2") as WebGL2RenderingContext | null) ??
          (canvas.getContext("webgl") as WebGLRenderingContext | null);
        const loseExt = gl?.getExtension("WEBGL_lose_context");
        if (loseExt) {
          triggeredRealContextLoss = true;
          loseExt.loseContext();
          // Wait for recovery to settle on canvas2d
          const deadline = Date.now() + 5000;
          while (Date.now() < deadline && chartA.getStatus().activeBackend !== "canvas2d") {
            await new Promise((r) => setTimeout(r, 25));
          }
        }
      }

      const postLossBackend = chartA.getStatus().activeBackend;
      const postLossState = chartA.getStatus().state;
      const postLossBrush = chartA.getBrushWindow();

      // Export PNG after fallback to Canvas 2D and verify brush still renders
      const pngPostLossRes = await chartA.exportPng({ scale: 2 });
      const postLossStats = pngPostLossRes.ok
        ? await decodePngSignatureAndColors(pngPostLossRes.value.blob)
        : null;

      chartA.dispose();

      return {
        ok: true,
        initialBackend,
        triggeredRealContextLoss,
        postLossBackend,
        postLossState,
        postLossBrush,
        xmlParseError,
        hasBrushLayer,
        hasForeignObject,
        unbrushedStats,
        brushedStats,
        postLossStats,
      };
    }, ds as unknown);

    expect(result.ok).toBe(true);
    expect(result.xmlParseError).toBeNull();
    expect(result.hasBrushLayer).toBe(true);
    expect(result.hasForeignObject).toBe(false);
    expect(result.unbrushedStats!.nonWhitePixels).toBeGreaterThan(500);
    expect(result.brushedStats!.width).toBe(1280);
    expect(result.brushedStats!.height).toBe(260);
    expect(result.brushedStats!.nonWhitePixels).toBeGreaterThan(500);
    // Brushed PNG has substantially more blue-tinted pixels from the brush overlay than unbrushed PNG
    expect(result.brushedStats!.blueTintedPixels).toBeGreaterThan(
      result.unbrushedStats!.blueTintedPixels + 500,
    );

    if (result.triggeredRealContextLoss) {
      expect(result.postLossBackend).toBe("canvas2d");
      expect(result.postLossState).toBe("ready");
    }
    expect(result.postLossBrush).toMatchObject({ start: 200, end: 600 });
    expect(result.postLossStats!.blueTintedPixels).toBeGreaterThan(500);
    expect(pageErrors).toEqual([]);
  });
});
