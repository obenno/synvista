import { expect, test } from "@playwright/test";
import type { SyntenyDataset } from "@axonflux/synvista-core";
import { loadCompactDatasets } from "../../packages/browser/tests/helpers/fake-dom.ts";
import { startT10FixtureServer, type FixtureServerHandle } from "./fixture-server.ts";

const compactDatasets = loadCompactDatasets();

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

function makeOracleDataset(
  id: string,
  qLen: number,
  sLen: number,
  qStart: number,
  qEnd: number,
  sStart: number,
  sEnd: number,
  orientation: "forward" | "reverse" | "unknown",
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
      { assemblyId: "aq", id: "Q1", length: qLen },
      { assemblyId: "as", id: "S1", length: sLen },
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
        id: `${id}-blk`,
        query: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: qStart, end: qEnd },
        subject: { sequence: { assemblyId: "as", sequenceId: "S1" }, start: sStart, end: sEnd },
        orientation,
        membershipCoverage: "unavailable",
        sourceIds: ["oracle"],
        metrics: [],
      },
    ],
    memberships: [],
    sources: [
      {
        id: "oracle",
        kind: "synthetic",
        label: "Circular Raster Oracle Scene",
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

test.describe("M3-T04 Circular macro synteny browser acceptance & analytical raster oracle", () => {
  test("analytical reverse-chord raster oracle achieves 0-pixel self-intersection defects on PixiJS WebGL and Canvas 2D across forward, reverse, unknown, subpixel, and cross-diameter scenes", async ({
    page,
    browserName,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const scenes: Array<{
      name: string;
      dataset: SyntenyDataset;
      arcAllocation: "shared-scale" | "half-circle";
      subpixel?: boolean;
    }> = [
      {
        name: "forward",
        dataset: makeOracleDataset("oracle-fwd", 1000, 1000, 100, 450, 120, 480, "forward"),
        arcAllocation: "shared-scale",
      },
      {
        name: "reverse",
        dataset: makeOracleDataset("oracle-rev", 1000, 1600, 150, 550, 200, 900, "reverse"),
        arcAllocation: "shared-scale",
      },
      {
        name: "unknown",
        dataset: makeOracleDataset("oracle-unk", 1000, 1000, 200, 600, 250, 650, "unknown"),
        arcAllocation: "shared-scale",
      },
      {
        name: "subpixel",
        dataset: makeOracleDataset(
          "oracle-sub",
          1_000_000,
          1_000_000,
          400_000,
          400_050,
          400_000,
          400_050,
          "forward",
        ),
        arcAllocation: "shared-scale",
        subpixel: true,
      },
      {
        name: "cross-diameter",
        dataset: makeOracleDataset("oracle-diam", 1000, 1000, 200, 800, 200, 800, "reverse"),
        arcAllocation: "half-circle",
      },
    ];

    const report = await page.evaluate(
      async ({ scenes: sceneList }) => {
        const api = (
          window as unknown as {
            __synvistaT10: {
              createCircularChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{
                ok: boolean;
                value?: {
                  getStatus: () => Record<string, unknown>;
                  dispose: () => unknown;
                };
              }>;
              prepareDataset: (d: unknown) => { ok: boolean; value?: unknown };
              layoutCircular: (
                p: unknown,
                o: Record<string, unknown>,
              ) => {
                ok: boolean;
                value?: {
                  center: { x: number; y: number };
                  chords: Array<{
                    blockId: string;
                    radius: number;
                    twisted: boolean;
                    subpixel: boolean;
                    source: { startAngle: number; endAngle: number; anticlockwise: boolean };
                    target: { startAngle: number; endAngle: number; anticlockwise: boolean };
                    bounds: { x: number; y: number; width: number; height: number };
                  }>;
                };
              };
              circularChordWindingNumber: (
                px: number,
                py: number,
                chord: unknown,
                center: { x: number; y: number },
              ) => number;
              distanceToCircularChordBoundary: (
                px: number,
                py: number,
                chord: unknown,
                center: { x: number; y: number },
              ) => number;
            };
          }
        ).__synvistaT10;

        const glProbe = document.createElement("canvas");
        const gl2 = glProbe.getContext("webgl2");
        const webgl2Supported = Boolean(gl2);
        gl2?.getExtension("WEBGL_lose_context")?.loseContext();

        const host = document.getElementById("chart-a")!;
        const results: Array<{
          scene: string;
          requestedBackend: string;
          activeBackend: unknown;
          falseNegatives: number;
          falsePositives: number;
          verifiedInside: number;
          verifiedOutside: number;
          visibleChordPixels: number;
        }> = [];

        const size = 400;
        const dpr = window.devicePixelRatio || 1;

        for (const scene of sceneList) {
          for (const requestedBackend of ["auto", "canvas"] as const) {
            host.replaceChildren();
            const chartRes = await api.createCircularChart(host, {
              dataset: scene.dataset,
              label: `Oracle ${scene.name} ${requestedBackend}`,
              width: size,
              height: size,
              arcAllocation: scene.arcAllocation,
              opacity: 0.7,
              backend: requestedBackend,
              colors: {
                forwardFill: "#2563eb",
                reverseFill: "#dc2626",
                unknownFill: "#7c3aed",
                unknownStroke: "#4c1d95",
                backgroundColor: "#ffffff",
              },
            });
            if (!chartRes.ok || !chartRes.value) {
              throw new Error(`Failed creating circular oracle chart for ${scene.name}`);
            }
            const chart = chartRes.value;
            const status = chart.getStatus();

            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

            const canvas = host.querySelector("canvas")!;
            const probe = document.createElement("canvas");
            probe.width = canvas.width;
            probe.height = canvas.height;
            const pctx = probe.getContext("2d")!;
            pctx.drawImage(canvas, 0, 0);
            const img = pctx.getImageData(0, 0, probe.width, probe.height).data;

            const prep = api.prepareDataset(scene.dataset);
            const geomRes = api.layoutCircular(prep.value, {
              width: size,
              height: size,
              arcAllocation: scene.arcAllocation,
              opacity: 0.7,
            });
            const geom = geomRes.value!;
            const chord = geom.chords[0]!;
            const { x: cx, y: cy } = geom.center;
            const innerDiskLimit = chord.radius - 2.5;

            let falseNegatives = 0;
            let falsePositives = 0;
            let verifiedInside = 0;
            let verifiedOutside = 0;
            let visibleChordPixels = 0;

            for (let py = 0; py < probe.height; py++) {
              const cssY = (py + 0.5) / dpr;
              for (let px = 0; px < probe.width; px++) {
                const cssX = (px + 0.5) / dpr;
                if (Math.hypot(cssX - cx, cssY - cy) >= innerDiskLimit) continue;

                const off = (py * probe.width + px) * 4;
                const r = img[off]!;
                const g = img[off + 1]!;
                const b = img[off + 2]!;
                const isBg = r >= 245 && g >= 245 && b >= 245;
                const isColored = Math.min(r, g, b) <= 230;
                if (isColored) visibleChordPixels++;

                const dist = api.distanceToCircularChordBoundary(cssX, cssY, chord, geom.center);
                if (scene.subpixel) {
                  if (dist > 4.0) {
                    verifiedOutside++;
                    if (!isBg) falsePositives++;
                  }
                  continue;
                }

                if (dist <= 2.2) continue; // Ignore anti-aliased boundary strip
                const winding = api.circularChordWindingNumber(cssX, cssY, chord, geom.center);
                if (winding !== 0) {
                  verifiedInside++;
                  if (!isColored) falseNegatives++;
                } else {
                  verifiedOutside++;
                  if (!isBg) falsePositives++;
                }
              }
            }

            results.push({
              scene: scene.name,
              requestedBackend,
              activeBackend: status["activeBackend"],
              falseNegatives,
              falsePositives,
              verifiedInside,
              verifiedOutside,
              visibleChordPixels,
            });
            chart.dispose();
          }
        }
        return { webgl2Supported, results };
      },
      {
        scenes: scenes as unknown as Array<{
          name: string;
          dataset: unknown;
          arcAllocation: "shared-scale" | "half-circle";
          subpixel?: boolean;
        }>,
      },
    );

    for (const row of report.results) {
      if (row.requestedBackend === "canvas") {
        expect(row.activeBackend, `${row.scene} canvas`).toBe("canvas2d");
      } else if (browserName === "chromium" || report.webgl2Supported) {
        expect(row.activeBackend, `${row.scene} auto`).toBe("pixi-webgl");
      }
      expect(row.falseNegatives, `${row.scene} [${row.activeBackend}] falseNegatives`).toBe(0);
      expect(row.falsePositives, `${row.scene} [${row.activeBackend}] falsePositives`).toBe(0);
      if (row.scene === "subpixel") {
        expect(
          row.visibleChordPixels,
          `${row.scene} [${row.activeBackend}] visible`,
        ).toBeGreaterThan(20);
      } else {
        expect(row.verifiedInside, `${row.scene} [${row.activeBackend}] inside`).toBeGreaterThan(
          200,
        );
      }
    }
  });

  test("coexistence (2 circular + parallel+circular), pointer picking, hover tooltip, keyboard selection, invalid-update rollback, suspend/resume, and real WEBGL_lose_context recovery", async ({
    page,
    browserName,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const revDs = compactDatasets["eligible-reverse-unequal"]!.unfiltered;
    const scopeDs = compactDatasets["scope-mapping"]!.unfiltered;

    // 1. Mount two circular charts (A: WebGL, B: Canvas) and one parallel chart (C: Canvas)
    const setupInfo = await page.evaluate(
      async ({ revDs: rds, scopeDs: sds }) => {
        const api = (
          window as unknown as {
            __synvistaT10: {
              createCircularChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              createParallelChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              prepareDataset: (d: unknown) => { ok: boolean; value?: unknown };
              layoutCircular: (
                p: unknown,
                o: Record<string, unknown>,
              ) => {
                ok: boolean;
                value?: {
                  center: { x: number; y: number };
                  chords: Array<{
                    blockId: string;
                    radius: number;
                    source: { startAngle: number; endAngle: number };
                  }>;
                };
              };
              SHINYSYN_CHART_STYLE: Record<string, unknown>;
              charts: Record<string, Record<string, unknown>>;
            };
          }
        ).__synvistaT10;

        const elA = document.getElementById("chart-a")!;
        const elB = document.getElementById("chart-b")!;
        const elC = document.getElementById("chart-c")!;
        elA.style.width = "500px";
        elA.style.padding = "0px";
        elA.style.border = "none";

        const resA = await api.createCircularChart(elA, {
          dataset: rds,
          label: "Circular WebGL",
          height: 440,
          autoSize: true,
          backend: "auto",
        });
        const resB = await api.createCircularChart(elB, {
          dataset: sds,
          label: "Circular Canvas",
          width: 460,
          height: 440,
          backend: "canvas",
          arcAllocation: "half-circle",
          ...api.SHINYSYN_CHART_STYLE,
        });
        const resC = await api.createParallelChart(elC, {
          dataset: sds,
          label: "Parallel Companion",
          width: 460,
          height: 300,
          backend: "canvas",
        });
        if (!resA.ok || !resA.value || !resB.ok || !resB.value || !resC.ok || !resC.value) {
          throw new Error("Failed to mount coexistence charts");
        }
        api.charts["circA"] = resA.value;
        api.charts["circB"] = resB.value;
        api.charts["parC"] = resC.value;

        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const prep = api.prepareDataset(rds);
        const geom = api.layoutCircular(prep.value, { width: 500, height: 440 }).value!;
        const chord = geom.chords[0]!;
        const midAngle = 0.5 * (chord.source.startAngle + chord.source.endAngle);
        const hitCssX = geom.center.x + chord.radius * 0.72 * Math.sin(midAngle);
        const hitCssY = geom.center.y - chord.radius * 0.72 * Math.cos(midAngle);

        const canvasA = elA.querySelector("canvas")!;
        const rect = canvasA.getBoundingClientRect();

        return {
          statusA: (resA.value["getStatus"] as () => Record<string, unknown>)(),
          statusB: (resB.value["getStatus"] as () => Record<string, unknown>)(),
          statusC: (resC.value["getStatus"] as () => Record<string, unknown>)(),
          blockIdA: chord.blockId,
          hitClientX: rect.left + hitCssX,
          hitClientY: rect.top + hitCssY,
        };
      },
      { revDs: revDs as unknown, scopeDs: scopeDs as unknown },
    );

    expect(setupInfo.statusA["state"]).toBe("ready");
    expect(setupInfo.statusB["state"]).toBe("ready");
    expect(setupInfo.statusC["state"]).toBe("ready");

    // 2. Real pointer hover shows tooltip + pointer click selects chord on Circular A
    await page.mouse.move(setupInfo.hitClientX, setupInfo.hitClientY);
    const tooltipA = page.locator('#chart-a [data-role="hover-tooltip"]');
    await expect(tooltipA).toBeVisible();
    await expect(tooltipA).toContainText("Q1 → S1");
    await expect(tooltipA).toContainText("Reverse (inverted)");

    await page.mouse.click(setupInfo.hitClientX, setupInfo.hitClientY);
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(setupInfo.blockIdA);

    // 3. Keyboard selection on Circular B & Parallel C + invalid-update rollback preserving selection on Circular A
    const blkB0 = scopeDs.blocks[0]!.id;
    const blkB1 = scopeDs.blocks[1]!.id;
    await page.locator("#chart-b select").selectOption(blkB0);
    await page.locator("#chart-c select").selectOption(blkB1);
    await expect(page.locator('#chart-b [data-role="details"]')).toContainText(blkB0);
    await expect(page.locator('#chart-c [data-role="details"]')).toContainText(blkB1);

    const rollbackResult = await page.evaluate(async () => {
      const charts = (
        window as unknown as {
          __synvistaT10: { charts: Record<string, Record<string, (...a: unknown[]) => unknown>> };
        }
      ).__synvistaT10.charts;
      const circA = charts["circA"]!;

      const badRes = (await circA["update"]!({
        options: { colors: { forwardFill: "bad-color" } },
      })) as { ok: boolean };
      const selAfterBad = circA["getSelection"]!();

      // Trigger zero-size suspend via ResizeObserver
      const elA = document.getElementById("chart-a")!;
      elA.style.width = "0px";

      return {
        badOk: badRes.ok,
        selAfterBad,
      };
    });

    await page.waitForFunction(() => {
      const charts = (
        window as unknown as {
          __synvistaT10: { charts: Record<string, { getStatus: () => { state: string } }> };
        }
      ).__synvistaT10.charts;
      return charts["circA"]!.getStatus().state === "suspended";
    });

    const suspendedState = await page.evaluate(() => {
      const charts = (
        window as unknown as {
          __synvistaT10: { charts: Record<string, Record<string, (...a: unknown[]) => unknown>> };
        }
      ).__synvistaT10.charts;
      const circA = charts["circA"]!;
      const statusSuspended = circA["getStatus"]!();
      const selSuspended = circA["getSelection"]!();

      // Restore width -> resumes ready via ResizeObserver
      const elA = document.getElementById("chart-a")!;
      elA.style.width = "500px";

      return { statusSuspended, selSuspended };
    });

    await page.waitForFunction(() => {
      const charts = (
        window as unknown as {
          __synvistaT10: {
            charts: Record<string, { getStatus: () => { state: string; width: number } }>;
          };
        }
      ).__synvistaT10.charts;
      const st = charts["circA"]!.getStatus();
      return st.state === "ready" && st.width === 500;
    });

    const resumedState = await page.evaluate(() => {
      const charts = (
        window as unknown as {
          __synvistaT10: { charts: Record<string, Record<string, (...a: unknown[]) => unknown>> };
        }
      ).__synvistaT10.charts;
      const circA = charts["circA"]!;
      return {
        statusResumed: circA["getStatus"]!(),
        selResumed: circA["getSelection"]!(),
      };
    });

    expect(rollbackResult.badOk).toBe(false);
    expect((rollbackResult.selAfterBad as Record<string, unknown>)["blockId"]).toBe(
      setupInfo.blockIdA,
    );
    expect((suspendedState.statusSuspended as Record<string, unknown>)["state"]).toBe("suspended");
    expect((suspendedState.selSuspended as Record<string, unknown>)["blockId"]).toBe(
      setupInfo.blockIdA,
    );
    expect((resumedState.statusResumed as Record<string, unknown>)["state"]).toBe("ready");
    expect((resumedState.selResumed as Record<string, unknown>)["blockId"]).toBe(
      setupInfo.blockIdA,
    );

    // 4. Real WEBGL_lose_context recovery on Circular A (when running on WebGL2)
    if (setupInfo.statusA["activeBackend"] === "pixi-webgl") {
      const recovery = await page.evaluate(async () => {
        const charts = (
          window as unknown as {
            __synvistaT10: { charts: Record<string, Record<string, (...a: unknown[]) => unknown>> };
          }
        ).__synvistaT10.charts;
        const circA = charts["circA"]!;
        const reasons: string[] = [];
        circA["on"]!("statuschange", (ev: { reason: string }) => reasons.push(ev.reason));

        const elA = document.getElementById("chart-a")!;
        const glCanvas = elA.querySelector("canvas")!;
        const gl = glCanvas.getContext("webgl2");
        const ext = gl?.getExtension("WEBGL_lose_context");
        ext?.loseContext();

        const deadline = Date.now() + 5000;
        while (Date.now() < deadline) {
          const st = circA["getStatus"]!() as { state: string; activeBackend: string | null };
          if (st.state === "ready" && st.activeBackend === "canvas2d") break;
          await new Promise((r) => setTimeout(r, 25));
        }
        return {
          status: circA["getStatus"]!(),
          selection: circA["getSelection"]!(),
          reasons,
        };
      });

      expect((recovery.status as Record<string, unknown>)["state"]).toBe("ready");
      expect((recovery.status as Record<string, unknown>)["activeBackend"]).toBe("canvas2d");
      expect((recovery.selection as Record<string, unknown>)["blockId"]).toBe(setupInfo.blockIdA);
      expect(recovery.reasons).toContain("context-loss");
      expect(recovery.reasons).toContain("recovered-to-canvas");
    } else if (browserName === "chromium") {
      throw new Error(
        "Expected Chromium to boot Circular A on pixi-webgl for real WEBGL_lose_context test",
      );
    }

    // 5. Dispose Circular A and Parallel C -> Circular B stays completely usable
    const afterDispose = await page.evaluate(
      ({ nextB }) => {
        const charts = (
          window as unknown as {
            __synvistaT10: { charts: Record<string, Record<string, (...a: unknown[]) => unknown>> };
          }
        ).__synvistaT10.charts;
        charts["circA"]!["dispose"]!();
        charts["parC"]!["dispose"]!();
        charts["circB"]!["selectBlock"]!(nextB);
        return {
          statusA: charts["circA"]!["getStatus"]!(),
          statusC: charts["parC"]!["getStatus"]!(),
          statusB: charts["circB"]!["getStatus"]!(),
          selB: charts["circB"]!["getSelection"]!(),
        };
      },
      { nextB: blkB1 },
    );

    expect((afterDispose.statusA as Record<string, unknown>)["state"]).toBe("disposed");
    expect((afterDispose.statusC as Record<string, unknown>)["state"]).toBe("disposed");
    expect((afterDispose.statusB as Record<string, unknown>)["state"]).toBe("ready");
    expect((afterDispose.selB as Record<string, unknown>)["blockId"]).toBe(blkB1);
  });
});
