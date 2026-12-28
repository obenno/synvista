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

function makeExportDataset(): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "m3-t05-export-scene",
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
      { assemblyId: "aq", id: "Q1", length: 1000 },
      { assemblyId: "aq", id: "Q2", length: 900 },
      { assemblyId: "as", id: "S1", length: 1100 },
      { assemblyId: "as", id: "S2", length: 850 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [],
    anchorPairs: [],
    observations: [],
    blocks: [
      {
        id: "blk-forward",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 50, end: 550 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 80, end: 620 },
        orientation: "forward",
        membershipCoverage: "unavailable",
        sourceIds: ["export-src"],
        metrics: [],
      },
      {
        id: "blk-reverse",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q2" }, start: 100, end: 750 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S2" }, start: 100, end: 700 },
        orientation: "reverse",
        membershipCoverage: "unavailable",
        sourceIds: ["export-src"],
        metrics: [],
      },
      {
        id: "blk-unknown",
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 600, end: 950 },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 700, end: 1050 },
        orientation: "unknown",
        membershipCoverage: "unavailable",
        sourceIds: ["export-src"],
        metrics: [],
      },
    ],
    memberships: [],
    sources: [
      {
        id: "export-src",
        kind: "synthetic",
        label: "M3-T05 Export Test Fixture",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["export-src"], transformations: [] },
  };
}

test.describe("M3-T05 Publication SVG & offscreen Canvas 2D PNG export", () => {
  for (const backend of ["auto", "canvas"] as const) {
    test(`ParallelChart & CircularChart exportSvg and exportPng round-trip under backend="${backend}"`, async ({
      page,
      browserName,
    }) => {
      await page.goto(fixtureUrl);
      await page.waitForFunction(() =>
        Boolean(
          (window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready,
        ),
      );

      const dataset = makeExportDataset();

      const report = await page.evaluate(
        async ({ ds, requestedBackend }: { ds: unknown; requestedBackend: "auto" | "canvas" }) => {
          const api = (window as unknown as { __synvistaT10: Record<string, any> }).__synvistaT10;

          const probeCanvas = document.createElement("canvas");
          const probeGl = probeCanvas.getContext("webgl2");
          const webgl2Supported = Boolean(probeGl);
          probeGl?.getExtension("WEBGL_lose_context")?.loseContext();

          async function decodePng(blob: Blob): Promise<{
            width: number;
            height: number;
            data: Uint8ClampedArray;
          }> {
            const url = URL.createObjectURL(blob);
            try {
              const img = new Image();
              img.src = url;
              await img.decode();
              const c = document.createElement("canvas");
              c.width = img.naturalWidth;
              c.height = img.naturalHeight;
              const ctx = c.getContext("2d")!;
              ctx.drawImage(img, 0, 0);
              const imgData = ctx.getImageData(0, 0, c.width, c.height);
              return { width: c.width, height: c.height, data: imgData.data };
            } finally {
              URL.revokeObjectURL(url);
            }
          }

          function countPixelStats(data: Uint8ClampedArray) {
            let nonWhite = 0;
            let blueDominant = 0;
            let redDominant = 0;
            let darkTextLike = 0;
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i]!;
              const g = data[i + 1]!;
              const b = data[i + 2]!;
              const a = data[i + 3]!;
              if (a === 0) continue;
              if (r < 245 || g < 245 || b < 245) nonWhite++;
              if (b > r + 40 && b > 140) blueDominant++;
              if (r > b + 40 && r > 140) redDominant++;
              if (r < 60 && g < 60 && b < 80) darkTextLike++;
            }
            return { nonWhite, blueDominant, redDominant, darkTextLike };
          }

          function diffPixelCount(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
            let diff = 0;
            for (let i = 0; i < a.length; i += 4) {
              if (
                Math.abs(a[i]! - b[i]!) > 12 ||
                Math.abs(a[i + 1]! - b[i + 1]!) > 12 ||
                Math.abs(a[i + 2]! - b[i + 2]!) > 12 ||
                Math.abs(a[i + 3]! - b[i + 3]!) > 12
              ) {
                diff++;
              }
            }
            return diff;
          }

          function inspectSvg(svgStr: string) {
            const doc = new DOMParser().parseFromString(svgStr, "image/svg+xml");
            const parserErrors = doc.getElementsByTagName("parsererror").length;
            const foreignObjects = doc.getElementsByTagName("foreignObject").length;
            const root = doc.documentElement;
            const layers = Array.from(doc.querySelectorAll("g[data-layer]")).map((g) =>
              g.getAttribute("data-layer"),
            );
            const texts = Array.from(doc.querySelectorAll("text")).map((t) => t.textContent ?? "");
            return {
              parserErrors,
              foreignObjects,
              rootTag: root.tagName,
              xmlns: root.getAttribute("xmlns"),
              width: root.getAttribute("width"),
              height: root.getAttribute("height"),
              viewBox: root.getAttribute("viewBox"),
              layers,
              texts,
              hasSelectedPath: Boolean(doc.querySelector('[data-selected="true"]')),
              hasSelectionStroke: Boolean(doc.querySelector('[data-state="selected"]')),
            };
          }

          const seqLabels = {
            "aq\0Q1": `Chr & <Q1> "A" 'B'`,
            S1: `Subj <S1>`,
          };

          const colors = {
            forwardFill: "#2563eb",
            reverseFill: "#dc2626",
            unknownFill: "#8b5cf6",
            unknownStroke: "#4c1d95",
            trackQueryFill: "#cbd5e1",
            trackSubjectFill: "#94a3b8",
            trackStroke: "#334155",
            selectedStroke: "#f59e0b",
            backgroundColor: "#ffffff",
          };

          // 1. ParallelChart
          const parallelHost = document.createElement("div");
          parallelHost.style.width = "640px";
          document.body.appendChild(parallelHost);

          const pCreated = await api.createParallelChart(parallelHost, {
            dataset: ds,
            label: "Browser Export Parallel",
            width: 640,
            height: 320,
            backend: requestedBackend,
            colors,
            sequenceLabels: seqLabels,
          });
          if (!pCreated.ok) throw new Error("Parallel chart creation failed");
          const pChart = pCreated.value;
          const pBackend = pChart.getStatus().activeBackend;
          pChart.selectBlock("blk-forward");

          const pSvgRes = pChart.exportSvg({ title: `Parallel <Title> & "1"` });
          if (!pSvgRes.ok) throw new Error("Parallel exportSvg failed");
          const pSvgInfo = inspectSvg(pSvgRes.value.svg);

          const pPngWithLabels = await pChart.exportPng({ scale: 2, background: "#ffffff" });
          const pPngNoLabels = await pChart.exportPng({
            scale: 2,
            background: "#ffffff",
            includeLabels: false,
          });
          const pPngTransparent = await pChart.exportPng({ scale: 1, background: "transparent" });
          if (!pPngWithLabels.ok || !pPngNoLabels.ok || !pPngTransparent.ok) {
            throw new Error("Parallel exportPng failed");
          }

          const pDecoded = await decodePng(pPngWithLabels.value.blob);
          const pDecodedNoLabels = await decodePng(pPngNoLabels.value.blob);
          const pDecodedTrans = await decodePng(pPngTransparent.value.blob);
          const pStats = countPixelStats(pDecoded.data);
          // Compare the central quarter, clear of labels. Allow minor WebKit
          // raster differences; the former footer displaced 30% of this crop.
          function markDifference(a: typeof pDecoded, b: typeof pDecoded) {
            const { width, height } = a;
            let changed = 0;
            for (let y = height / 4; y < (3 * height) / 4; y++) {
              const start = 4 * y * width + width;
              const end = start + 2 * width;
              changed += diffPixelCount(a.data.subarray(start, end), b.data.subarray(start, end));
            }
            return changed / ((width * height) / 4);
          }
          const pLabelDiffPixels = diffPixelCount(pDecoded.data, pDecodedNoLabels.data);
          const pCornerAlpha = pDecodedTrans.data[3]!;

          // Dispose and confirm structured non-throwing failure
          pChart.dispose();
          const pDisposedSvg = pChart.exportSvg();
          const pDisposedPng = await pChart.exportPng();

          // 2. CircularChart
          const circularHost = document.createElement("div");
          circularHost.style.width = "520px";
          document.body.appendChild(circularHost);

          const cCreated = await api.createCircularChart(circularHost, {
            dataset: ds,
            label: "Browser Export Circular",
            width: 520,
            height: 520,
            backend: requestedBackend,
            colors,
            sequenceLabels: seqLabels,
          });
          if (!cCreated.ok) throw new Error("Circular chart creation failed");
          const cChart = cCreated.value;
          const cBackend = cChart.getStatus().activeBackend;
          cChart.selectBlock("blk-reverse");

          const cSvgRes = cChart.exportSvg({ title: `Circular <Title> & '2'` });
          if (!cSvgRes.ok) throw new Error("Circular exportSvg failed");
          const cSvgInfo = inspectSvg(cSvgRes.value.svg);

          const cPngWithLabels = await cChart.exportPng({ scale: 2, background: "#ffffff" });
          const cPngNoLabels = await cChart.exportPng({
            scale: 2,
            background: "#ffffff",
            includeLabels: false,
            includeTickLabels: false,
          });
          const cPngTransparent = await cChart.exportPng({ scale: 1, background: null });
          if (!cPngWithLabels.ok || !cPngNoLabels.ok || !cPngTransparent.ok) {
            throw new Error("Circular exportPng failed");
          }

          const cDecoded = await decodePng(cPngWithLabels.value.blob);
          const cDecodedNoLabels = await decodePng(cPngNoLabels.value.blob);
          const cDecodedTrans = await decodePng(cPngTransparent.value.blob);
          const cStats = countPixelStats(cDecoded.data);
          const cLabelDiffPixels = diffPixelCount(cDecoded.data, cDecodedNoLabels.data);
          const cCornerAlpha = cDecodedTrans.data[3]!;

          // Verify downloadBlob works cleanly in real browser DOM
          const dlSvg = api.downloadBlob(cSvgRes.value.svg, "circular.svg");
          const dlPng = api.downloadBlob(cPngWithLabels.value.blob, "circular.png");

          cChart.dispose();
          const cDisposedSvg = cChart.exportSvg();
          const cDisposedPng = await cChart.exportPng();

          // 3. Zero-size suspended chart returns structured diagnostics without throwing
          const zeroHost = document.createElement("div");
          zeroHost.style.width = "0px";
          document.body.appendChild(zeroHost);
          const suspCreated = await api.createCircularChart(zeroHost, {
            dataset: ds,
            label: "Zero-size Suspended Circular",
            height: 400,
            backend: requestedBackend,
          });
          if (!suspCreated.ok) throw new Error("Suspended circular creation failed");
          const suspSvg = suspCreated.value.exportSvg();
          const suspPng = await suspCreated.value.exportPng();
          suspCreated.value.dispose();

          return {
            webgl2Supported,
            parallel: {
              backend: pBackend,
              svg: pSvgInfo,
              pngMeta: {
                width: pPngWithLabels.value.width,
                height: pPngWithLabels.value.height,
                blobSize: pPngWithLabels.value.blob.size,
                blobType: pPngWithLabels.value.blob.type,
              },
              decodedWidth: pDecoded.width,
              decodedHeight: pDecoded.height,
              stats: pStats,
              labelDiffPixels: pLabelDiffPixels,
              markDifference: markDifference(pDecoded, pDecodedNoLabels),
              cornerAlpha: pCornerAlpha,
              disposedSvgOk: pDisposedSvg.ok,
              disposedSvgCode: pDisposedSvg.ok ? null : pDisposedSvg.diagnostics[0]?.code,
              disposedPngOk: pDisposedPng.ok,
              disposedPngCode: pDisposedPng.ok ? null : pDisposedPng.diagnostics[0]?.code,
            },
            circular: {
              backend: cBackend,
              svg: cSvgInfo,
              pngMeta: {
                width: cPngWithLabels.value.width,
                height: cPngWithLabels.value.height,
                blobSize: cPngWithLabels.value.blob.size,
                blobType: cPngWithLabels.value.blob.type,
              },
              decodedWidth: cDecoded.width,
              decodedHeight: cDecoded.height,
              stats: cStats,
              labelDiffPixels: cLabelDiffPixels,
              markDifference: markDifference(cDecoded, cDecodedNoLabels),
              cornerAlpha: cCornerAlpha,
              disposedSvgOk: cDisposedSvg.ok,
              disposedSvgCode: cDisposedSvg.ok ? null : cDisposedSvg.diagnostics[0]?.code,
              disposedPngOk: cDisposedPng.ok,
              disposedPngCode: cDisposedPng.ok ? null : cDisposedPng.diagnostics[0]?.code,
            },
            downloadOk: dlSvg.ok && dlPng.ok,
            suspended: {
              svgOk: suspSvg.ok,
              svgCode: suspSvg.ok ? null : suspSvg.diagnostics[0]?.code,
              pngOk: suspPng.ok,
              pngCode: suspPng.ok ? null : suspPng.diagnostics[0]?.code,
            },
          };
        },
        { ds: dataset as unknown, requestedBackend: backend },
      );

      // Parallel & Circular backend assertions
      if (backend === "canvas") {
        expect(report.parallel.backend).toBe("canvas2d");
        expect(report.circular.backend).toBe("canvas2d");
      } else {
        if (browserName === "chromium") {
          expect(report.webgl2Supported).toBe(true);
        }
        const expectedAuto = report.webgl2Supported ? "pixi-webgl" : "canvas2d";
        expect(report.parallel.backend).toBe(expectedAuto);
        expect(report.circular.backend).toBe(expectedAuto);
      }

      expect(report.parallel.svg.parserErrors).toBe(0);
      expect(report.parallel.svg.foreignObjects).toBe(0);
      expect(report.parallel.svg.rootTag).toBe("svg");
      expect(report.parallel.svg.xmlns).toBe("http://www.w3.org/2000/svg");
      expect(report.parallel.svg.width).toBe("640");
      expect(report.parallel.svg.height).toBe("320");
      expect(report.parallel.svg.viewBox).toBe("0 0 640 320");
      expect(report.parallel.svg.layers).toEqual([
        "background",
        "ribbons",
        "selection",
        "tracks",
        "labels",
      ]);
      expect(report.parallel.svg.texts.some((t) => t.includes(`Chr & <Q1> "A" 'B'`))).toBe(true);
      expect(report.parallel.svg.texts.some((t) => t.includes(`Subj <S1>`))).toBe(true);
      expect(report.parallel.svg.hasSelectedPath).toBe(true);
      expect(report.parallel.svg.hasSelectionStroke).toBe(true);

      expect(report.parallel.pngMeta.blobType).toBe("image/png");
      expect(report.parallel.pngMeta.blobSize).toBeGreaterThan(500);
      expect(report.parallel.pngMeta.width).toBe(1280);
      expect(report.parallel.pngMeta.height).toBe(640);
      expect(report.parallel.decodedWidth).toBe(1280);
      expect(report.parallel.decodedHeight).toBe(640);
      expect(report.parallel.stats.nonWhite).toBeGreaterThan(5000);
      expect(report.parallel.stats.blueDominant).toBeGreaterThan(1000);
      expect(report.parallel.stats.redDominant).toBeGreaterThan(1000);
      expect(report.parallel.labelDiffPixels).toBeGreaterThan(200);
      expect(report.parallel.markDifference).toBeLessThan(0.005);
      expect(report.parallel.cornerAlpha).toBe(0);
      expect(report.parallel.disposedSvgOk).toBe(false);
      expect(report.parallel.disposedSvgCode).toBe("disposed-instance");
      expect(report.parallel.disposedPngOk).toBe(false);
      expect(report.parallel.disposedPngCode).toBe("disposed-instance");

      // Circular assertions
      expect(report.circular.svg.parserErrors).toBe(0);
      expect(report.circular.svg.foreignObjects).toBe(0);
      expect(report.circular.svg.rootTag).toBe("svg");
      expect(report.circular.svg.xmlns).toBe("http://www.w3.org/2000/svg");
      expect(report.circular.svg.width).toBe("520");
      expect(report.circular.svg.height).toBe("520");
      expect(report.circular.svg.viewBox).toBe("0 0 520 520");
      expect(report.circular.svg.layers).toEqual([
        "background",
        "chords",
        "selection",
        "arcs",
        "ticks",
        "labels",
      ]);
      expect(report.circular.svg.texts.some((t) => t.includes(`Chr & <Q1> "A" 'B'`))).toBe(true);
      expect(report.circular.svg.texts.some((t) => t.includes(`Subj <S1>`))).toBe(true);
      expect(report.circular.svg.hasSelectedPath).toBe(true);
      expect(report.circular.svg.hasSelectionStroke).toBe(true);

      expect(report.circular.pngMeta.blobType).toBe("image/png");
      expect(report.circular.pngMeta.blobSize).toBeGreaterThan(500);
      expect(report.circular.pngMeta.width).toBe(1040);
      expect(report.circular.pngMeta.height).toBe(1040);
      expect(report.circular.decodedWidth).toBe(1040);
      expect(report.circular.decodedHeight).toBe(1040);
      expect(report.circular.stats.nonWhite).toBeGreaterThan(5000);
      expect(report.circular.stats.blueDominant).toBeGreaterThan(1000);
      expect(report.circular.stats.redDominant).toBeGreaterThan(1000);
      expect(report.circular.labelDiffPixels).toBeGreaterThan(200);
      expect(report.circular.markDifference).toBeLessThan(0.005);
      expect(report.circular.cornerAlpha).toBe(0);
      expect(report.circular.disposedSvgOk).toBe(false);
      expect(report.circular.disposedSvgCode).toBe("disposed-instance");
      expect(report.circular.disposedPngOk).toBe(false);
      expect(report.circular.disposedPngCode).toBe("disposed-instance");

      expect(report.downloadOk).toBe(true);
      expect(report.suspended.svgOk).toBe(false);
      expect(report.suspended.svgCode).toBe("insufficient-size");
      expect(report.suspended.pngOk).toBe(false);
      expect(report.suspended.pngCode).toBe("insufficient-size");
    });
  }
});
