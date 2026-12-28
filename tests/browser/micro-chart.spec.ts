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

function makeMicroOracleDataset(
  id: string,
  qStrand: "forward" | "reverse" | "unknown",
  sStrand: "forward" | "reverse" | "unknown",
  qStart = 1500,
  qEnd = 4500,
  sStart = 3500,
  sEnd = 7500,
): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: id,
    revision: "r1",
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
      { assemblyId: "aq", id: "Q1", label: "Query Chr1", length: 50000 },
      { assemblyId: "as", id: "S1", label: "Subject Chr1", length: 50000 },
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
        start: qStart,
        end: qEnd,
        kind: "gene",
        strand: qStrand,
        label: "QueryGene1",
      },
      {
        annotationSetId: "anns",
        id: "sf1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: sStart,
        end: sEnd,
        kind: "gene",
        strand: sStrand,
        label: "SubjectGene1",
      },
    ],
    anchorPairs: [
      {
        id: "pair-1",
        query: { annotationSetId: "annq", featureId: "qf1" },
        subject: { annotationSetId: "anns", featureId: "sf1" },
      },
    ],
    observations: [],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "oracle",
        kind: "synthetic",
        label: "Micro Raster Oracle",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["oracle"], transformations: [] },
  };
}

function makeInteractiveMicroDataset(): SyntenyDataset {
  return {
    schemaVersion: "0.1.0",
    datasetId: "micro-e2e-interactive",
    revision: "r1",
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
      { assemblyId: "aq", id: "Q1", label: "Query 1", length: 50000 },
      { assemblyId: "as", id: "S1", label: "Subject 1", length: 80000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "qf_fwd",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 2600,
        kind: "gene",
        strand: "forward",
        label: "ForwardGene",
      },
      {
        annotationSetId: "annq",
        id: "qf_rev",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 3800,
        end: 5800,
        kind: "gene",
        strand: "reverse",
        label: "ReverseGene",
      },
      {
        annotationSetId: "annq",
        id: "qf_narrow",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 6500,
        end: 6530,
        kind: "gene",
        strand: "forward",
        label: "NarrowGene",
      },
      {
        annotationSetId: "annq",
        id: "qf_unk",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 7400,
        end: 9000,
        kind: "gene",
        strand: "unknown",
        label: "UnknownGene",
      },
      {
        annotationSetId: "annq",
        id: "qf_far",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 24000,
        end: 26000,
        kind: "gene",
        strand: "forward",
        label: "FarGene",
      },
      {
        annotationSetId: "anns",
        id: "sf_fwd",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 2000,
        end: 5000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf_rev",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 7000,
        end: 11000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf_unk",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 14000,
        end: 17000,
        kind: "gene",
        strand: "unknown",
      },
      {
        annotationSetId: "anns",
        id: "sf_far",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 48000,
        end: 52000,
        kind: "gene",
        strand: "forward",
      },
    ],
    anchorPairs: [
      {
        id: "p_fwd",
        query: { annotationSetId: "annq", featureId: "qf_fwd" },
        subject: { annotationSetId: "anns", featureId: "sf_fwd" },
      },
      {
        id: "p_rev",
        query: { annotationSetId: "annq", featureId: "qf_rev" },
        subject: { annotationSetId: "anns", featureId: "sf_rev" },
      },
      {
        id: "p_unk",
        query: { annotationSetId: "annq", featureId: "qf_unk" },
        subject: { annotationSetId: "anns", featureId: "sf_unk" },
      },
      {
        id: "p_far",
        query: { annotationSetId: "annq", featureId: "qf_far" },
        subject: { annotationSetId: "anns", featureId: "sf_far" },
      },
    ],
    observations: [],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "Interactive E2E",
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

test.describe("M3-T07 Microsynteny browser E2E & twisted ribbon raster oracle", () => {
  test("0-pixel twisted opposite-strand ribbon raster oracle on PixiJS WebGL and Canvas 2D", async ({
    page,
    browserName,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const scenes = [
      {
        name: "twisted-opposite-strand",
        dataset: makeMicroOracleDataset("micro-rev", "forward", "reverse", 1500, 5000, 4000, 8500),
        scaleMode: "independent" as const,
        glyph: "arrow" as const,
      },
      {
        name: "twisted-shared-scale-rect",
        dataset: makeMicroOracleDataset(
          "micro-rev-shared",
          "reverse",
          "forward",
          1000,
          4000,
          2000,
          8000,
        ),
        scaleMode: "shared" as const,
        glyph: "rect" as const,
      },
      {
        name: "forward-same-strand",
        dataset: makeMicroOracleDataset("micro-fwd", "forward", "forward", 1500, 4500, 3000, 7000),
        scaleMode: "independent" as const,
        glyph: "arrow" as const,
      },
    ];

    const results = await page.evaluate(async (rawScenesJson: string) => {
      const sceneList = JSON.parse(rawScenesJson) as Array<{
        name: string;
        dataset: unknown;
        scaleMode: "independent" | "shared";
        glyph: "arrow" | "rect";
      }>;
      const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
      const out: Array<{
        scene: string;
        backend: string;
        actualBackend: string | null;
        checkedInterior: number;
        missingInterior: number;
        falseExterior: number;
        twisted: boolean;
        lobeCount: number;
      }> = [];

      const qRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 };
      const sRegion = { sequence: { assemblyId: "as", sequenceId: "S1" }, start: 0, end: 12000 };

      for (const scene of sceneList) {
        const prep = api.prepareDataset(scene.dataset);
        if (!prep.ok) throw new Error("prepareDataset failed");
        const geomRes = api.layoutMicro(prep.value, {
          width: 480,
          height: 300,
          queryRegion: qRegion,
          subjectRegion: sRegion,
          scaleMode: scene.scaleMode,
          glyph: scene.glyph,
          opacity: 1,
        });
        if (!geomRes.ok || geomRes.value.status !== "ready") {
          throw new Error("layoutMicro failed");
        }
        const ribbon = geomRes.value.ribbons[0];
        const yMin = Math.ceil(geomRes.value.queryTrack.y + geomRes.value.queryTrack.height + 3);
        const yMax = Math.floor(geomRes.value.subjectTrack.y - 3);

        for (const pref of ["auto", "canvas"] as const) {
          const host = document.createElement("div");
          host.style.width = "480px";
          document.body.appendChild(host);

          const chartRes = await api.createMicroChart(host, {
            dataset: prep.value,
            label: `${scene.name}-${pref}`,
            queryRegion: qRegion,
            subjectRegion: sRegion,
            scaleMode: scene.scaleMode,
            glyph: scene.glyph,
            width: 480,
            height: 300,
            opacity: 1,
            backend: pref,
            colors: {
              backgroundColor: "#ffffff",
              forwardRibbonFill: "#0000ff",
              reverseRibbonFill: "#ff0000",
            },
          });
          if (!chartRes.ok) throw new Error(`createMicroChart failed: ${scene.name}/${pref}`);
          const chart = chartRes.value;
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

          const canvas = host.querySelector("canvas") as HTMLCanvasElement;
          const readCanvas = document.createElement("canvas");
          readCanvas.width = 480;
          readCanvas.height = 300;
          const rctx = readCanvas.getContext("2d")!;
          rctx.drawImage(canvas, 0, 0, 480, 300);
          const pixels = rctx.getImageData(0, 0, 480, 300).data;

          let checkedInterior = 0;
          let missingInterior = 0;
          let falseExterior = 0;

          for (let y = yMin; y <= yMax; y++) {
            for (let x = 20; x < 460; x++) {
              const px = x + 0.5;
              const py = y + 0.5;
              const dist = api.distanceToRibbonBoundary(px, py, ribbon);
              if (dist <= 2.0) continue; // exclude anti-aliased boundary pixels
              const inside = api.windingNumber(px, py, ribbon) !== 0;
              const off = (y * 480 + x) * 4;
              const isWhite =
                pixels[off]! > 245 && pixels[off + 1]! > 245 && pixels[off + 2]! > 245;
              if (inside) {
                checkedInterior++;
                if (isWhite) missingInterior++;
              } else if (!isWhite) {
                falseExterior++;
              }
            }
          }

          out.push({
            scene: scene.name,
            backend: pref,
            actualBackend: chart.getStatus().activeBackend,
            checkedInterior,
            missingInterior,
            falseExterior,
            twisted: ribbon.twisted,
            lobeCount: ribbon.lobes.length,
          });
          chart.dispose();
          host.remove();
        }
      }
      return out;
    }, JSON.stringify(scenes));

    for (const r of results) {
      expect(r.checkedInterior, `${r.scene}/${r.backend}`).toBeGreaterThan(200);
      expect(r.missingInterior, `${r.scene}/${r.backend} (${r.actualBackend})`).toBe(0);
      expect(r.falseExterior, `${r.scene}/${r.backend} (${r.actualBackend})`).toBe(0);
      if (r.scene.startsWith("twisted")) {
        expect(r.twisted).toBe(true);
        expect(r.lobeCount).toBe(2);
      }
      if (browserName === "chromium" && r.backend === "auto") {
        expect(r.actualBackend).toBe("pixi-webgl");
      }
    }
  });

  test("1x-10x zoom/pan hit-testing, feature & pair selection, centerOnFeature, WEBGL_lose_context recovery, and SVG/PNG export", async ({
    page,
    browserName,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const dataset = makeInteractiveMicroDataset();

    const report = await page.evaluate(async (rawDatasetJson: string) => {
      const ds = JSON.parse(rawDatasetJson) as unknown;
      const api = (window as unknown as { __synvistaT10: any }).__synvistaT10;
      const host = document.createElement("div");
      host.style.width = "760px";
      document.body.appendChild(host);

      const qRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 };
      const chartRes = await api.createMicroChart(host, {
        dataset: ds,
        label: "Micro E2E",
        queryRegion: qRegion,
        width: 760,
        height: 320,
        zoomExtent: [1, 10],
      });
      if (!chartRes.ok) throw new Error("createMicroChart failed");
      const chart = chartRes.value;
      const initialBackend = chart.getStatus().activeBackend;

      const prep = api.prepareDataset(ds);
      const geomRes = api.layoutMicro(prep.value, {
        width: 760,
        height: 320,
        queryRegion: qRegion,
      });
      const geom = geomRes.value;
      const plotLeft = geom.queryTrack.x;
      const qfRev = geom.queryFeatures.find((f: any) => f.featureId === "qf_rev");
      const revRibbon = geom.ribbons.find((r: any) => r.pairId === "p_rev");

      const selLog: any[] = [];
      const focusLog: any[] = [];
      chart.on("selectionchange", (ev: any) => selLog.push(ev));
      chart.on("focuschange", (ev: any) => focusLog.push(ev));

      const canvasHost = host.querySelector('[data-role="canvas-host"]') as HTMLElement;
      const getRect = () =>
        (host.querySelector("canvas") as HTMLCanvasElement).getBoundingClientRect();

      // 1. Zoom to 4x and pan -250px, verify tick overlays moved and clicking zoomed qf_rev hits qf_rev
      const tickBefore = host.querySelector('[data-tick-side="query"]') as HTMLElement | null;
      const tickLeftBefore = tickBefore?.style.left ?? "";
      chart.setZoom({ scale: 4, translateX: -250 });
      await new Promise((r) => requestAnimationFrame(r));
      const tickAfter = host.querySelector('[data-tick-side="query"]') as HTMLElement | null;
      const tickLeftAfter = tickAfter?.style.left ?? "";

      const rect = getRect();
      const qfScreenX = plotLeft + (qfRev.x + qfRev.width / 2 - plotLeft) * 4 - 250;
      const qfScreenY = qfRev.y + qfRev.height / 2;
      canvasHost.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          clientX: rect.left + qfScreenX,
          clientY: rect.top + qfScreenY,
        }),
      );
      const zoomedFeatureSel = chart.getSelection();

      // 2. Reset to 1x, click directly inside upper lobe of twisted p_rev ribbon -> selects pair p_rev
      chart.resetZoom();
      await new Promise((r) => requestAnimationFrame(r));
      const rect1x = getRect();
      const upperLobe = revRibbon.lobes[0];
      const lobeMidX = upperLobe.bounds.x + upperLobe.bounds.width / 2;
      const lobeMidY = upperLobe.bounds.y + upperLobe.bounds.height * 0.35;
      canvasHost.dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          clientX: rect1x.left + lobeMidX,
          clientY: rect1x.top + lobeMidY,
        }),
      );
      const pairSel = chart.getSelection();

      // 3. Keyboard select via <select>
      const selectEl = host.querySelector('[data-role="micro-item-list"]') as HTMLSelectElement;
      selectEl.value = "feature:annq\0qf_unk";
      selectEl.dispatchEvent(new Event("change", { bubbles: true }));
      const keyboardSel = chart.getSelection();

      // 4. centerOnFeature on off-window qf_far -> shifts queryRegion & emits focuschange
      const centerRes = chart.centerOnFeature({ annotationSetId: "annq", featureId: "qf_far" });
      await new Promise((r) => requestAnimationFrame(r));

      // 5. exportSvg() strict XML check via DOMParser
      const svgRes = chart.exportSvg({ title: "Micro <E2E> & Export" });
      let svgParseError = false;
      let svgHasForeignObject = true;
      if (svgRes.ok) {
        const parsed = new DOMParser().parseFromString(svgRes.value.svg, "image/svg+xml");
        svgParseError = Boolean(parsed.querySelector("parsererror"));
        svgHasForeignObject = svgRes.value.svg.includes("foreignObject");
      }

      // 6. exportPng({ scale: 2 }) decoded via createImageBitmap & non-blank pixel check
      const pngRes = await chart.exportPng({ scale: 2 });
      let pngDecodedWidth = 0;
      let pngDecodedHeight = 0;
      let pngNonWhitePixels = 0;
      if (pngRes.ok) {
        const bitmap = await createImageBitmap(pngRes.value.blob);
        pngDecodedWidth = bitmap.width;
        pngDecodedHeight = bitmap.height;
        const c = document.createElement("canvas");
        c.width = bitmap.width;
        c.height = bitmap.height;
        const ctx = c.getContext("2d")!;
        ctx.drawImage(bitmap, 0, 0);
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i]! < 245 || data[i + 1]! < 245 || data[i + 2]! < 245) pngNonWhitePixels++;
        }
        bitmap.close();
      }

      // 7. Real WEBGL_lose_context recovery if on pixi-webgl
      let recoveredBackend: string | null = null;
      let recoveredState: string | null = null;
      if (initialBackend === "pixi-webgl") {
        const canvas = host.querySelector("canvas") as HTMLCanvasElement;
        const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
        const loseExt = gl?.getExtension("WEBGL_lose_context");
        if (loseExt) {
          const recovered = new Promise<void>((resolve) => {
            chart.on("statuschange", (ev: any) => {
              if (ev.reason === "recovered-to-canvas") resolve();
            });
          });
          loseExt.loseContext();
          await recovered;
          recoveredBackend = chart.getStatus().activeBackend;
          recoveredState = chart.getStatus().state;
        }
      }

      chart.dispose();
      host.remove();

      return {
        initialBackend,
        tickLeftBefore,
        tickLeftAfter,
        zoomedFeatureSel,
        pairSel,
        keyboardSel,
        centerOk: centerRes.ok,
        centerQueryRegion: centerRes.ok ? centerRes.value.queryRegion : null,
        focusLogLen: focusLog.length,
        svgOk: svgRes.ok,
        svgParseError,
        svgHasForeignObject,
        pngOk: pngRes.ok,
        pngDecodedWidth,
        pngDecodedHeight,
        pngNonWhitePixels,
        recoveredBackend,
        recoveredState,
      };
    }, JSON.stringify(dataset));

    expect(report.tickLeftAfter).not.toBe(report.tickLeftBefore);
    expect(report.zoomedFeatureSel).toMatchObject({
      kind: "feature",
      feature: { annotationSetId: "annq", featureId: "qf_rev" },
    });
    expect(report.pairSel).toMatchObject({ kind: "pair", pairId: "p_rev" });
    expect(report.keyboardSel).toMatchObject({
      kind: "feature",
      feature: { annotationSetId: "annq", featureId: "qf_unk" },
    });
    expect(report.centerOk).toBe(true);
    expect(report.centerQueryRegion).toEqual({
      sequence: { assemblyId: "aq", sequenceId: "Q1" },
      start: 20000,
      end: 30000,
    });
    expect(report.focusLogLen).toBe(1);
    expect(report.svgOk).toBe(true);
    expect(report.svgParseError).toBe(false);
    expect(report.svgHasForeignObject).toBe(false);
    expect(report.pngOk).toBe(true);
    expect(report.pngDecodedWidth).toBe(1520);
    expect(report.pngDecodedHeight).toBe(640);
    expect(report.pngNonWhitePixels).toBeGreaterThan(500);
    if (browserName === "chromium") {
      expect(report.initialBackend).toBe("pixi-webgl");
      expect(report.recoveredBackend).toBe("canvas2d");
      expect(report.recoveredState).toBe("ready");
    }
  });
});
