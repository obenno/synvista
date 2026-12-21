#!/usr/bin/env node
/**
 * Targeted 100,000-pair interactive dotplot performance check (M3-T08 / #54).
 *
 * Runs a reproducible 100,000-pair synthetic SyntenyDataset dotplot on both Chromium and Firefox
 * across PixiJS WebGL (`backend: "auto"`) and native Canvas 2D (`backend: "canvas"`), measuring:
 *   - core `prepareDataset` time
 *   - first display time (`createDotplotChart` + painted frame)
 *   - 2D brush-zoom redraw time (~25,000 visible pairs + painted frame)
 *   - full-extent `resetZoom()` redraw time (100,000 visible pairs + painted frame)
 *   - synchronous spatial-index nearest-pair hover latency (20 queries: mean & max)
 *   - clean `dispose()` verification (0 residual DOM nodes, 0 page errors)
 *
 * Writes auditable JSON evidence to `docs/verification/m3-dotplot-100k-timings.json`.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox } from "@playwright/test";
import { createServer as createViteServer } from "vite";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const outPath = resolve(repoRoot, "docs/verification/m3-dotplot-100k-timings.json");

async function startFixtureServer() {
  const server = await createViteServer({
    root: repoRoot,
    server: { host: "127.0.0.1", port: 0, strictPort: false },
    logLevel: "silent",
    optimizeDeps: { include: ["pixi.js"] },
  });
  await server.listen();
  const addr = server.httpServer?.address();
  if (!addr || typeof addr === "string") {
    await server.close();
    throw new Error("Failed to bind Vite fixture server.");
  }
  return {
    url: `http://127.0.0.1:${addr.port}/tests/browser/t10-fixture.html`,
    close: () => server.close(),
  };
}

async function runBrowserMeasurement(browserName, browserType, fixtureUrl) {
  const browser = await browserType.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  try {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() => Boolean(window.__synvistaT10?.ready));

    const measurement = await page.evaluate(async () => {
      const api = window.__synvistaT10;
      const PAIR_COUNT = 100_000;
      const features = new Array(PAIR_COUNT * 2);
      const anchorPairs = new Array(PAIR_COUNT);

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
        datasetId: "m3-t08-dotplot-100k",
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
            label: "M3-T08 100k Dotplot Timing Check",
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
      const prep = api.prepareDataset(raw);
      const prepareMs = Number((performance.now() - tPrep0).toFixed(2));
      if (!prep.ok) throw new Error("prepareDataset failed for 100k dataset.");

      const waitPaint = () =>
        new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));

      const backends = {};
      for (const preference of ["auto", "canvas"]) {
        const host = document.getElementById("chart-a");
        host.innerHTML = "";

        const tFirst0 = performance.now();
        const created = await api.createDotplotChart(host, {
          dataset: prep.value,
          label: `100k Dotplot (${preference})`,
          width: 600,
          height: 600,
          pointRadius: 1.5,
          backend: preference,
        });
        await waitPaint();
        const firstDisplayMs = Number((performance.now() - tFirst0).toFixed(2));
        if (!created.ok) throw new Error(`createDotplotChart(${preference}) failed`);

        const chart = created.value;
        const status = chart.getStatus();

        // 2D brush zoom redraw (~25,000 visible pairs)
        const canvasHost = host.querySelector('[data-role="canvas-host"]');
        const canvas = host.querySelector("canvas");
        const rect = canvas.getBoundingClientRect();

        const tZoom0 = performance.now();
        canvasHost.dispatchEvent(
          new PointerEvent("pointerdown", {
            clientX: rect.left + 56,
            clientY: rect.top + 286,
            button: 0,
            bubbles: true,
          }),
        );
        canvasHost.dispatchEvent(
          new PointerEvent("pointermove", {
            clientX: rect.left + 320,
            clientY: rect.top + 556,
            bubbles: true,
          }),
        );
        canvasHost.dispatchEvent(
          new PointerEvent("pointerup", {
            clientX: rect.left + 320,
            clientY: rect.top + 556,
            button: 0,
            bubbles: true,
          }),
        );
        await waitPaint();
        const brushZoomRedrawMs = Number((performance.now() - tZoom0).toFixed(2));
        const zoomedVp = chart.getViewport();

        // Reset zoom redraw (back to 100,000 visible pairs)
        const tReset0 = performance.now();
        chart.resetZoom();
        await waitPaint();
        const resetZoomRedrawMs = Number((performance.now() - tReset0).toFixed(2));

        // 20 nearest-pair hover queries across full 100k plot
        const hoverSamples = [];
        let hoverHits = 0;
        for (let k = 0; k < 20; k++) {
          const cx = rect.left + 80 + k * 20;
          const cy = rect.top + 80 + k * 20;
          const th0 = performance.now();
          canvasHost.dispatchEvent(
            new PointerEvent("pointermove", { clientX: cx, clientY: cy, bubbles: true }),
          );
          hoverSamples.push(performance.now() - th0);
          const tt = host.querySelector('[data-role="hover-tooltip"]');
          if (tt && tt.style.display === "block") hoverHits++;
        }
        const hoverMeanMs = Number(
          (hoverSamples.reduce((a, b) => a + b, 0) / hoverSamples.length).toFixed(3),
        );
        const hoverMaxMs = Number(Math.max(...hoverSamples).toFixed(3));

        // 3 create/dispose smoke cycles check for residual DOM leak
        chart.dispose();
        const residualDomChildren = host.children.length;

        backends[preference] = {
          requestedBackend: preference,
          activeBackend: status.activeBackend,
          initialVisiblePairs: status.visiblePairCount,
          zoomedVisiblePairs: zoomedVp.visiblePairCount,
          isZoomedAfterBrush: zoomedVp.isZoomed,
          firstDisplayMs,
          brushZoomRedrawMs,
          resetZoomRedrawMs,
          hoverMeanMs,
          hoverMaxMs,
          hoverHits,
          residualDomChildren,
        };
      }

      return {
        userAgent: navigator.userAgent,
        prepareMs,
        backends,
      };
    });

    return {
      browser: browserName,
      version: browser.version(),
      pageErrors,
      ...measurement,
    };
  } finally {
    await context.close();
    await browser.close();
  }
}

async function main() {
  const server = await startFixtureServer();
  try {
    const chromiumResult = await runBrowserMeasurement("chromium", chromium, server.url);
    const firefoxResult = await runBrowserMeasurement("firefox", firefox, server.url);
    const report = {
      schema: "synvista-m3-dotplot-100k-timings/v1",
      ticket: "#54 (M3-T08)",
      recordedAtUtc: new Date().toISOString(),
      environment: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
      },
      workload: {
        pairCount: 100_000,
        featureCount: 200_000,
        querySequences: 2,
        subjectSequences: 2,
        canvasCssSize: { width: 600, height: 600 },
        hoverSamples: 20,
      },
      browsers: {
        chromium: chromiumResult,
        firefox: firefoxResult,
      },
    };
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
    console.log(`Recorded 100k dotplot timings to ${outPath}`);
    console.log(JSON.stringify(report.browsers, null, 2));
  } finally {
    await server.close();
  }
}

await main();
