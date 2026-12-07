import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { createServer, type ViteDevServer } from "vite";
import type { SyntenyDataset } from "@synvista/core";

const compactDatasets = JSON.parse(
  readFileSync(resolve(process.cwd(), "fixtures/canonical/compact/datasets.json"), "utf8"),
) as Record<string, { unfiltered: SyntenyDataset; referenceFiltered: SyntenyDataset }>;

let viteServer: ViteDevServer | null = null;
let fixtureUrl = "";

test.beforeAll(async () => {
  viteServer = await createServer({
    root: process.cwd(),
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
    },
    logLevel: "silent",
  });
  await viteServer.listen();
  const addr = viteServer.httpServer?.address() as AddressInfo | null;
  if (!addr) throw new Error("Failed to bind Vite test server.");
  fixtureUrl = `http://127.0.0.1:${addr.port}/tests/browser/t10-fixture.html`;
});

test.afterAll(async () => {
  if (viteServer) {
    await viteServer.close();
    viteServer = null;
  }
});

test.describe("T10 browser rendering, sizing, picking, isolation, and backend recovery", () => {
  test("renders two independent charts (PixiJS WebGL + Canvas 2D), fills both reverse lobes cleanly, and isolates disposal", async ({
    page,
    browserName,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const reverseDs = compactDatasets["eligible-reverse-unequal"]!.unfiltered;
    const scopeDs = compactDatasets["scope-mapping"]!.unfiltered;

    const initInfo = await page.evaluate(
      async ({ reverseDs: rds, scopeDs: sds }) => {
        const api = (
          window as unknown as {
            __synvistaT10: {
              createParallelChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{
                ok: boolean;
                value?: Record<string, unknown>;
                diagnostics?: unknown[];
              }>;
              prepareDataset: (d: unknown) => { ok: boolean; value?: unknown };
              layoutParallel: (
                p: unknown,
                o: Record<string, unknown>,
              ) => {
                ok: boolean;
                value?: {
                  status: string;
                  ribbons: Array<{ commands: Array<{ type: string; x?: number; y?: number }> }>;
                };
              };
              charts: Record<string, Record<string, unknown>>;
            };
          }
        ).__synvistaT10;

        const elA = document.getElementById("chart-a")!;
        const elB = document.getElementById("chart-b")!;

        const resA = await api.createParallelChart(elA, {
          dataset: rds,
          label: "Reverse WebGL Chart",
          width: 600,
          height: 360,
          backend: "auto",
        });
        const resB = await api.createParallelChart(elB, {
          dataset: sds,
          label: "Scope Canvas Chart",
          width: 600,
          height: 360,
          backend: "canvas",
        });
        if (!resA.ok || !resA.value || !resB.ok || !resB.value) {
          throw new Error("Chart creation failed");
        }
        api.charts["a"] = resA.value;
        api.charts["b"] = resB.value;

        // Wait one animation frame for presentation
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        // Sample upper and lower lobes of the reverse ribbon on Chart A
        const prep = api.prepareDataset(rds);
        const geom = api.layoutParallel(prep.value, { width: 600, height: 360 });
        const ribbon = geom.value!.ribbons[0]!;
        const c0 = ribbon.commands[0]!;
        const c1 = ribbon.commands[1]!;
        const c2 = ribbon.commands[2]!;
        const c3 = ribbon.commands[3]!;
        const upperX = 0.5 * (c0.x! + c3.x!);
        const upperY = c0.y! + 16;
        const lowerX = 0.5 * (c1.x! + c2.x!);
        const lowerY = c1.y! - 16;

        const canvasA = elA.querySelector("canvas")!;
        const dpr = window.devicePixelRatio || 1;
        const probe = document.createElement("canvas");
        probe.width = canvasA.width;
        probe.height = canvasA.height;
        const pctx = probe.getContext("2d")!;
        pctx.drawImage(canvasA, 0, 0);

        const readRgb = (cssX: number, cssY: number): [number, number, number] => {
          const px = Math.min(probe.width - 1, Math.max(0, Math.round(cssX * dpr)));
          const py = Math.min(probe.height - 1, Math.max(0, Math.round(cssY * dpr)));
          const data = pctx.getImageData(px, py, 1, 1).data;
          return [data[0]!, data[1]!, data[2]!];
        };

        const statusA = (resA.value["getStatus"] as () => Record<string, unknown>)();
        const statusB = (resB.value["getStatus"] as () => Record<string, unknown>)();

        const idsA = [...elA.querySelectorAll("[id]")].map((n) => n.id);
        const idsB = [...elB.querySelectorAll("[id]")].map((n) => n.id);

        const glProbe = document.createElement("canvas");
        const gl2 = glProbe.getContext("webgl2");
        const webgl2Supported = Boolean(gl2);
        gl2?.getExtension("WEBGL_lose_context")?.loseContext();

        return {
          statusA,
          statusB,
          idsA,
          idsB,
          webgl2Supported,
          upperRgb: readRgb(upperX, upperY),
          lowerRgb: readRgb(lowerX, lowerY),
          bgRgb: readRgb(595, 10),
        };
      },
      { reverseDs: reverseDs as unknown, scopeDs: scopeDs as unknown },
    );

    expect(initInfo.statusA["state"]).toBe("ready");
    if (browserName === "chromium" || initInfo.webgl2Supported) {
      expect(initInfo.statusA["activeBackend"]).toBe("pixi-webgl");
    } else {
      expect(initInfo.statusA["activeBackend"]).toBe("canvas2d");
    }
    expect(initInfo.statusB["state"]).toBe("ready");
    expect(initInfo.statusB["activeBackend"]).toBe("canvas2d");

    // Unique per-instance DOM IDs
    const setA = new Set(initInfo.idsA);
    for (const id of initInfo.idsB) {
      expect(setA.has(id)).toBe(false);
    }

    // Both upper and lower lobes of the reverse ribbon must be visibly filled (not white background)
    // Reverse fill #ef4444 at 0.6 opacity over #ffffff -> ~(245, 143, 143)
    expect(initInfo.bgRgb[0]).toBeGreaterThan(245);
    expect(initInfo.bgRgb[1]).toBeGreaterThan(245);
    expect(initInfo.bgRgb[2]).toBeGreaterThan(245);
    expect(initInfo.upperRgb[0]).toBeGreaterThan(initInfo.upperRgb[1] + 40);
    expect(initInfo.lowerRgb[0]).toBeGreaterThan(initInfo.lowerRgb[1] + 40);

    // Select independently in A and B, dispose A, verify B stays fully functional
    const blockA = reverseDs.blocks[0]!.id;
    const blockB0 = scopeDs.blocks[0]!.id;
    const blockB1 = scopeDs.blocks[1]!.id;

    await page.locator("#chart-a select").selectOption(blockA);
    await page.locator("#chart-b select").selectOption(blockB0);

    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(blockA);
    await expect(page.locator('#chart-b [data-role="details"]')).toContainText(blockB0);

    const afterDispose = await page.evaluate(
      ({ nextB }) => {
        const charts = (
          window as unknown as {
            __synvistaT10: { charts: Record<string, Record<string, () => unknown>> };
          }
        ).__synvistaT10.charts;
        charts["a"]!["dispose"]!();
        const statusA = charts["a"]!["getStatus"]!();
        const selA = charts["a"]!["getSelection"]!();
        (charts["b"]!["selectBlock"] as unknown as (id: string) => unknown)(nextB);
        const statusB = charts["b"]!["getStatus"]!();
        const selB = charts["b"]!["getSelection"]!();
        return {
          statusA,
          selA,
          statusB,
          selB,
          chartAChildren: document.getElementById("chart-a")!.children.length,
        };
      },
      { nextB: blockB1 },
    );

    expect((afterDispose.statusA as Record<string, unknown>)["state"]).toBe("disposed");
    expect(afterDispose.selA).toBeNull();
    expect(afterDispose.chartAChildren).toBe(0);
    expect((afterDispose.statusB as Record<string, unknown>)["state"]).toBe("ready");
    expect((afterDispose.selB as Record<string, unknown>)["blockId"]).toBe(blockB1);
    await expect(page.locator('#chart-b [data-role="details"]')).toContainText(blockB1);
  });

  test("handles CSS-scaled pointer picking, ResizeObserver zero-size suspend/resume, unknown orientation, empty and block-only states", async ({
    page,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const unkDs = compactDatasets["eligible-zero-covariance"]!.unfiltered;
    const emptyDs = compactDatasets["empty-anchors"]!.unfiltered;
    const blockOnlyDs = compactDatasets["block-only"]!.unfiltered;

    // Mount unknown-orientation chart with autoSize enabled, plus empty & block-only charts
    const pickTarget = await page.evaluate(
      async ({ unkDs: uds, emptyDs: eds, blockOnlyDs: bds }) => {
        const api = (
          window as unknown as {
            __synvistaT10: {
              createParallelChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              prepareDataset: (d: unknown) => { ok: boolean; value?: unknown };
              layoutParallel: (
                p: unknown,
                o: Record<string, unknown>,
              ) => {
                ok: boolean;
                value?: {
                  ribbons: Array<{ commands: Array<{ type: string; x?: number; y?: number }> }>;
                };
              };
              charts: Record<string, Record<string, unknown>>;
            };
          }
        ).__synvistaT10;

        const elA = document.getElementById("chart-a")!;
        elA.style.width = "600px";
        elA.style.padding = "0px";
        elA.style.border = "none";

        const resA = await api.createParallelChart(elA, {
          dataset: uds,
          label: "Unknown Chart",
          height: 320,
          autoSize: true,
          backend: "canvas",
        });
        const resB = await api.createParallelChart(document.getElementById("chart-b")!, {
          dataset: eds,
          label: "Empty Chart",
          width: 500,
          height: 260,
          backend: "canvas",
        });
        const resC = await api.createParallelChart(document.getElementById("chart-c")!, {
          dataset: bds,
          label: "Block-Only Chart",
          width: 500,
          height: 260,
          backend: "canvas",
        });

        api.charts["a"] = resA.value!;
        api.charts["b"] = resB.value!;
        api.charts["c"] = resC.value!;

        // Apply CSS transform scaling to canvas host to verify client->CSS coordinate mapping
        const canvas = elA.querySelector("canvas")!;
        canvas.style.transformOrigin = "top left";
        canvas.style.transform = "scale(0.75)";
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

        const prep = api.prepareDataset(uds);
        const geom = api.layoutParallel(prep.value, { width: 600, height: 320 });
        const ribbon = geom.value!.ribbons[0]!;
        const c0 = ribbon.commands[0]!;
        const c3 = ribbon.commands[3]!;
        const cssX = 0.5 * (c0.x! + c3.x!);
        const cssY = c0.y! + 18;
        const rect = canvas.getBoundingClientRect();

        return {
          clickX: rect.left + (cssX / 600) * rect.width,
          clickY: rect.top + (cssY / 320) * rect.height,
          bgX: rect.left + (596 / 600) * rect.width,
          bgY: rect.top + (8 / 320) * rect.height,
        };
      },
      { unkDs: unkDs as unknown, emptyDs: emptyDs as unknown, blockOnlyDs: blockOnlyDs as unknown },
    );

    // Verify unknown orientation label, empty "No blocks", and block-only "unavailable"
    await expect(page.locator('#chart-a [data-role="semantic-summary"]')).toContainText(
      "orientation unknown",
    );
    await expect(page.locator("#chart-b")).toContainText("No blocks");
    await expect(page.locator("#chart-c select")).toContainText("coverage: unavailable");

    // Pointer click through CSS-scaled canvas selects the unknown-orientation block
    await page.mouse.click(pickTarget.clickX, pickTarget.clickY);
    const unkBlockId = unkDs.blocks[0]!.id;
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(unkBlockId);
    await expect(page.locator('#chart-a [data-role="details"]')).toContainText(
      "orientation unknown",
    );

    // ResizeObserver zero-size suspend -> preserves selection and revision -> adequate resize resumes
    await page.evaluate(() => {
      const elA = document.getElementById("chart-a")!;
      elA.style.width = "0px";
    });
    await page.waitForFunction(() => {
      const charts = (
        window as unknown as {
          __synvistaT10: { charts: Record<string, { getStatus: () => { state: string } }> };
        }
      ).__synvistaT10.charts;
      return charts["a"]!.getStatus().state === "suspended";
    });

    const suspendedCheck = await page.evaluate(() => {
      const chart = (
        window as unknown as {
          __synvistaT10: {
            charts: Record<
              string,
              {
                getStatus: () => Record<string, unknown>;
                getSelection: () => Record<string, unknown> | null;
              }
            >;
          };
        }
      ).__synvistaT10.charts["a"]!;
      return { status: chart.getStatus(), selection: chart.getSelection() };
    });
    expect(suspendedCheck.status["state"]).toBe("suspended");
    expect(suspendedCheck.status["revision"]).toBe(unkDs.revision);
    expect(suspendedCheck.selection?.["blockId"]).toBe(unkBlockId);

    // Restore width -> resumes ready without changing revision or losing selection
    await page.evaluate(() => {
      const elA = document.getElementById("chart-a")!;
      elA.style.width = "520px";
    });
    await page.waitForFunction(() => {
      const charts = (
        window as unknown as {
          __synvistaT10: {
            charts: Record<string, { getStatus: () => { state: string; width: number } }>;
          };
        }
      ).__synvistaT10.charts;
      const st = charts["a"]!.getStatus();
      return st.state === "ready" && st.width === 520;
    });

    const resumedCheck = await page.evaluate(() => {
      const chart = (
        window as unknown as {
          __synvistaT10: {
            charts: Record<
              string,
              {
                getStatus: () => Record<string, unknown>;
                getSelection: () => Record<string, unknown> | null;
              }
            >;
          };
        }
      ).__synvistaT10.charts["a"]!;
      return { status: chart.getStatus(), selection: chart.getSelection() };
    });
    expect(resumedCheck.status["state"]).toBe("ready");
    expect(resumedCheck.status["revision"]).toBe(unkDs.revision);
    expect(resumedCheck.selection?.["blockId"]).toBe(unkBlockId);
    expect(
      (resumedCheck.status["diagnostics"] as Array<{ code: string }>).some(
        (d) => d.code === "insufficient-size",
      ),
    ).toBe(false);
    await expect(page.locator('#chart-a [data-role="status"]')).not.toContainText(
      "[insufficient-size]",
    );
  });

  test("recovers from real WEBGL_lose_context to Canvas 2D preserving selection and handles dual-backend render-error", async ({
    page,
    browserName,
  }) => {
    await page.goto(fixtureUrl);
    await page.waitForFunction(() =>
      Boolean((window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready),
    );

    const scopeDs = compactDatasets["scope-mapping"]!.unfiltered;
    const block0 = scopeDs.blocks[0]!.id;
    const block1 = scopeDs.blocks[1]!.id;

    const recoveryResult = await page.evaluate(
      async ({ ds, b0, b1 }) => {
        const api = (
          window as unknown as {
            __synvistaT10: {
              createParallelChart: (
                c: HTMLElement,
                o: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              createParallelChartInternal: (
                c: HTMLElement,
                o: Record<string, unknown>,
                hooks?: Record<string, unknown>,
              ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
              charts: Record<string, Record<string, unknown>>;
            };
          }
        ).__synvistaT10;

        const elA = document.getElementById("chart-a")!;
        const resA = await api.createParallelChart(elA, {
          dataset: ds,
          label: "WebGL Loss Chart",
          width: 600,
          height: 360,
          backend: "auto",
        });
        const chartA = resA.value!;
        const initialStatus = (chartA["getStatus"] as () => Record<string, unknown>)();

        (chartA["selectBlock"] as (id: string) => unknown)(b0);

        const selEvents: unknown[] = [];
        const statusStates: string[] = [];
        (chartA["on"] as (ev: string, fn: (p: unknown) => void) => unknown)(
          "selectionchange",
          (e) => {
            selEvents.push(e);
          },
        );
        (chartA["on"] as (ev: string, fn: (p: { status: { state: string } }) => void) => unknown)(
          "statuschange",
          (e) => {
            statusStates.push(e.status.state);
          },
        );

        let triggeredRealWebglLoss = false;
        if (initialStatus["activeBackend"] === "pixi-webgl") {
          const canvas = elA.querySelector("canvas")!;
          const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
          const loseExt = gl?.getExtension("WEBGL_lose_context");
          if (loseExt) {
            triggeredRealWebglLoss = true;
            loseExt.loseContext();
            // Wait until recovery completes to ready + canvas2d
            const deadline = Date.now() + 5000;
            while (Date.now() < deadline) {
              const st = (chartA["getStatus"] as () => Record<string, unknown>)();
              if (st["state"] === "ready" && st["activeBackend"] === "canvas2d") break;
              await new Promise((r) => setTimeout(r, 20));
            }
          }
        }

        const recoveredStatus = (chartA["getStatus"] as () => Record<string, unknown>)();
        const recoveredSel = (chartA["getSelection"] as () => Record<string, unknown> | null)();

        // Dual-backend failure on chart-b leaves semantic controls usable in render-error
        const elB = document.getElementById("chart-b")!;
        const resB = await api.createParallelChartInternal(
          elB,
          {
            dataset: ds,
            label: "Dual Failure Chart",
            width: 600,
            height: 360,
            backend: "auto",
          },
          { failWebglInit: true, failCanvasInit: true },
        );
        const chartB = resB.value!;
        const errStatusB = (chartB["getStatus"] as () => Record<string, unknown>)();
        const selBRes = (chartB["selectBlock"] as (id: string) => { ok: boolean })(b1);
        const detailsBText = elB.querySelector('[data-role="details"]')?.textContent ?? "";

        (chartA["dispose"] as () => void)();
        (chartB["dispose"] as () => void)();

        const glProbe = document.createElement("canvas");
        const gl2 = glProbe.getContext("webgl2");
        const webgl2Supported = Boolean(gl2);
        gl2?.getExtension("WEBGL_lose_context")?.loseContext();

        return {
          webgl2Supported,
          initialBackend: initialStatus["activeBackend"],
          triggeredRealWebglLoss,
          recoveredStatus,
          recoveredSel,
          selEventCountAfterLoss: selEvents.length,
          statusStates,
          errStatusB,
          selBOk: selBRes.ok,
          detailsBText,
        };
      },
      { ds: scopeDs as unknown, b0: block0, b1: block1 },
    );

    if (browserName === "chromium" || recoveryResult.webgl2Supported) {
      expect(recoveryResult.initialBackend).toBe("pixi-webgl");
      expect(recoveryResult.triggeredRealWebglLoss).toBe(true);
      expect(recoveryResult.recoveredStatus["state"]).toBe("ready");
      expect(recoveryResult.recoveredStatus["activeBackend"]).toBe("canvas2d");
      expect(recoveryResult.recoveredSel?.["blockId"]).toBe(block0);
      expect(recoveryResult.selEventCountAfterLoss).toBe(0);
      expect(recoveryResult.statusStates).toContain("recovering");
      expect(recoveryResult.statusStates).toContain("ready");
    } else {
      // Headless environment without WebGL2 still fell back cleanly to Canvas 2D
      expect(recoveryResult.recoveredStatus["activeBackend"]).toBe("canvas2d");
      expect(recoveryResult.recoveredSel?.["blockId"]).toBe(block0);
    }
    console.log(
      `[T10 recovery] initialBackend=${String(recoveryResult.initialBackend)} realWebglLoss=${String(recoveryResult.triggeredRealWebglLoss)}`,
    );

    expect(recoveryResult.errStatusB["state"]).toBe("render-error");
    expect(recoveryResult.errStatusB["activeBackend"]).toBeNull();
    expect(recoveryResult.selBOk).toBe(true);
    expect(recoveryResult.detailsBText).toContain(block1);
  });

  test("allocates DPR 2 backing store and renders/picks subpixel display treatment within 2 CSS px tolerance", async ({
    browser,
  }) => {
    const context = await browser.newContext({ deviceScaleFactor: 2 });
    const page = await context.newPage();
    try {
      await page.goto(fixtureUrl);
      await page.waitForFunction(() =>
        Boolean(
          (window as unknown as { __synvistaT10?: { ready?: boolean } }).__synvistaT10?.ready,
        ),
      );

      // Construct a valid dataset with a 1-base block on a 1,000,000-base chromosome so its screen width is subpixel (<1 CSS px)
      const subpixelDs: SyntenyDataset = structuredClone(
        compactDatasets["scores-overlap"]!.unfiltered,
      );
      subpixelDs.datasetId = "subpixel-browser-test";
      subpixelDs.revision = "rev-subpixel";
      subpixelDs.features = [];
      subpixelDs.anchorPairs = [];
      subpixelDs.observations = [];
      subpixelDs.memberships = [];
      subpixelDs.sourceMappings = [];
      for (const seq of subpixelDs.sequences) {
        seq.length = 1_000_000;
      }
      const firstBlock = subpixelDs.blocks[0]!;
      firstBlock.id = "subpixel-block-1";
      firstBlock.query.start = 500_000;
      firstBlock.query.end = 500_001;
      firstBlock.subject.start = 500_000;
      firstBlock.subject.end = 500_001;
      firstBlock.orientation = "forward";
      firstBlock.membershipCoverage = "unavailable";
      subpixelDs.blocks = [firstBlock];

      const info = await page.evaluate(
        async ({ ds }) => {
          const api = (
            window as unknown as {
              __synvistaT10: {
                createParallelChart: (
                  c: HTMLElement,
                  o: Record<string, unknown>,
                ) => Promise<{ ok: boolean; value?: Record<string, unknown> }>;
                prepareDataset: (d: unknown) => { ok: boolean; value?: unknown };
                layoutParallel: (
                  p: unknown,
                  o: Record<string, unknown>,
                ) => {
                  ok: boolean;
                  value?: {
                    ribbons: Array<{
                      subpixel: boolean;
                      displayTreatment: string;
                      bounds: { x: number; y: number; width: number; height: number };
                    }>;
                  };
                };
                charts: Record<string, Record<string, unknown>>;
              };
            }
          ).__synvistaT10;

          const elA = document.getElementById("chart-a")!;
          const res = await api.createParallelChart(elA, {
            dataset: ds,
            label: "Subpixel DPR2 Chart",
            width: 600,
            height: 360,
            backend: "auto",
          });
          if (!res.ok || !res.value) throw new Error("Failed to create subpixel chart");
          api.charts["sub"] = res.value;
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

          const status = (res.value["getStatus"] as () => Record<string, unknown>)();
          const canvas = elA.querySelector("canvas")!;
          const rect = canvas.getBoundingClientRect();

          const prep = api.prepareDataset(ds);
          const geom = api.layoutParallel(prep.value, { width: 600, height: 360 });
          const ribbon = geom.value!.ribbons[0]!;
          const targetCssX = ribbon.bounds.x + ribbon.bounds.width + 1.4;
          const targetCssY = ribbon.bounds.y + ribbon.bounds.height * 0.5;

          return {
            status,
            backingWidth: canvas.width,
            backingHeight: canvas.height,
            subpixel: ribbon.subpixel,
            displayTreatment: ribbon.displayTreatment,
            clickX: rect.left + (targetCssX / 600) * rect.width,
            clickY: rect.top + (targetCssY / 360) * rect.height,
            optionText: elA.querySelector("select")?.textContent ?? "",
          };
        },
        { ds: subpixelDs as unknown },
      );

      expect(info.status["dpr"]).toBe(2);
      expect(info.backingWidth).toBe(1200);
      expect(info.backingHeight).toBe(720);
      expect(info.subpixel).toBe(true);
      expect(info.displayTreatment).toBe("subpixel-outline");
      expect(info.optionText).toContain("display treatment: subpixel-outline");

      // Click 1.4 CSS px away from the subpixel ribbon contour -> hits within 2 CSS px tolerance!
      await page.mouse.click(info.clickX, info.clickY);
      await expect(page.locator('#chart-a [data-role="details"]')).toContainText(
        "subpixel-block-1",
      );
      await expect(page.locator('#chart-a [data-role="details"]')).toContainText(
        "Display treatment: subpixel-outline",
      );
    } finally {
      await context.close();
    }
  });
});
