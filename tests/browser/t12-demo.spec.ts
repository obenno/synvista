import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { expect, test, type Download, type Locator, type Page } from "@playwright/test";
import { startStaticServer } from "../../scripts/check-packed.mjs";

const rootDir = process.cwd();
const demoDistDir = resolve(rootDir, "demo/dist");

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let server: { url: string; close: () => Promise<void> } | null = null;
let demoUrl = "";

async function readDownloadBytes(download: Download): Promise<Buffer> {
  const filePath = await download.path();
  expect(filePath, `Missing download path for ${download.suggestedFilename()}`).toBeTruthy();
  return readFile(filePath!);
}

async function verifyPanelSvgAndPngExports(
  page: Page,
  panel: Locator,
  expectedPrefix: string,
): Promise<void> {
  const [svgDownload] = await Promise.all([
    page.waitForEvent("download"),
    panel.locator('[data-control="export-svg"]').click(),
  ]);
  expect(svgDownload.suggestedFilename()).toContain(expectedPrefix);
  expect(svgDownload.suggestedFilename()).toMatch(/\.svg$/);
  const svgText = (await readDownloadBytes(svgDownload)).toString("utf8");
  expect(svgText).toContain("<svg");
  expect(svgText).toContain("</svg>");
  expect(svgText).not.toContain("foreignObject");
  expect(svgText).not.toMatch(/figure-key|Twist:|Arrows:|− reverse|per bin|scale\(/);
  expect(svgText).toContain('data-layer="labels"');

  const [pngDownload] = await Promise.all([
    page.waitForEvent("download"),
    panel.locator('[data-control="export-png"]').click(),
  ]);
  expect(pngDownload.suggestedFilename()).toContain(expectedPrefix);
  expect(pngDownload.suggestedFilename()).toMatch(/\.png$/);
  const pngBytes = await readDownloadBytes(pngDownload);
  expect(pngBytes.byteLength).toBeGreaterThan(200);
  expect(pngBytes.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
}

test.beforeAll(async () => {
  execFileSync("npm", ["run", "demo:build"], { cwd: rootDir, stdio: "inherit" });
  server = await startStaticServer(demoDistDir);
  demoUrl = server.url;
});

test.afterAll(async () => {
  if (server) {
    await server.close();
    server = null;
  }
});

test.describe("M3-T10 multi-view linked Vite demo (built demo/dist)", () => {
  test("distinguishes local adapters from future release channels", async ({ page }) => {
    await page.goto(demoUrl);
    const scope = page.getByRole("article").filter({ hasText: "@axonflux/synvista-mcscan" });
    await expect(scope).toContainText(/Available locally:.*R.*Shiny.*CLI.*stdio MCP/s);
    await expect(scope).toContainText(/Pending:.*npm.*R-universe/s);
  });

  test("figure guidance stays in the demo, outside the live charts", async ({ page }) => {
    await page.goto(demoUrl);
    await page.locator('[data-control="workspace-scene"]').selectOption("synthetic-mixed");
    await page.locator('[data-control="dotplot-color-by"]').selectOption("orientation");
    for (const [panel, view, cue] of [
      ["macro", "parallel", "twist"],
      ["macro", "circular", "twist"],
      ["density", "density", "Empty bin"],
      ["micro", "micro", "strand"],
      ["dotplot", "dotplot", "red reverse"],
    ] as const) {
      const area = page.locator(`[data-demo-panel="${panel}"]`);
      if (view === "circular") await page.locator('[data-control="macro-mode"]').selectOption(view);
      const host = area.locator('[data-output="chart-host"]');
      await expect(host.locator("canvas").first()).toBeVisible();
      await expect(host).not.toContainText(
        /Twists indicate|dashed envelope|− reverse|Reading guide/,
      );
      await expect(area.getByRole("note")).toContainText(cue);
      await expect(host.getByRole("note")).toHaveCount(0);
    }
  });

  test("centering retains keyboard focus and moving to a different sequence clears feature focus", async ({
    page,
  }) => {
    await page.goto(demoUrl);
    await page.locator('[data-control="workspace-scene"]').selectOption("synthetic-mixed");
    const blocks = page.locator('[data-demo-panel="macro"] [data-output="chart-host"] select');
    const status = page.locator('[data-demo-panel="micro"] [data-output="status"]');
    await blocks.selectOption("syn-block-reverse");
    await expect(status).toContainText("QChr1[560,1080)");
    const center = page.getByRole("button", { name: "qg3 ↔ sg4" });
    await center.press("Enter");
    await expect(status).toContainText("focus=qg3");
    await expect(center).toBeFocused();
    await expect(page.locator('[data-demo-panel="density"] [data-output="status"]')).toContainText(
      "clipped from [420,940)",
    );
    await blocks.selectOption("syn-block-unknown");
    await expect(status).toContainText("QChr2[40,240)");
    await expect(status).toContainText("focus=none");
  });
  test("the narrow workspace explains declared and contained evidence at the block bounds", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(demoUrl);
    await page.locator('[data-control="workspace-scene"]').selectOption("reference-scores");
    const list = page.locator('[data-role="block-list"]');
    await list.selectOption({ index: 1 });
    await expect(page.locator('[data-output="core-details"]')).toContainText(
      "Contained: 7 pairs, 10 observations",
    );
    await expect(page.locator('[data-output="core-details"]')).toContainText("qTiny [40,41)");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    expect((await list.boundingBox())!.width).toBeLessThan(390);
  });
  test("keyboard bounds reach both reverse pairs and reset the independent dotplot", async ({
    page,
  }) => {
    await page.goto(demoUrl);
    await page.locator('[data-control="workspace-scene"]').selectOption("synthetic-mixed");
    const plot = page.locator('[data-demo-panel="dotplot"]');
    const ids = plot.locator('[data-output="dotplot-anchors"]');
    await expect(ids).toContainText("5 of 5");
    for (const [label, value] of [
      ["X start", "588"],
      ["X end", "1030"],
      ["Y start", "580"],
      ["Y end", "1462"],
    ] as const) {
      const field = plot.getByLabel(label, { exact: true });
      await field.press("ControlOrMeta+a");
      await field.pressSequentially(value);
      await field.press("Tab");
    }
    const apply = plot.getByRole("button", { name: "Apply bounds" });
    await expect(apply).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(ids).toContainText("2 of 2");
    for (const id of ["pair-rev-1", "pair-rev-2"]) await expect(ids).toContainText(id);
    await plot.locator('[data-role="reset-zoom"]').press("Enter");
    await expect(ids).toContainText("5 of 5");
  });
  test("mounts linked multi-view Arabidopsis showcase with live backend badges, Parallel <-> Circular switching, style toggle, and SVG/PNG exports on all five views", async ({
    page,
    browserName,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto(demoUrl);

    const macroPanel = page.locator('[data-demo-panel="macro"]');
    const densityPanel = page.locator('[data-demo-panel="density"]');
    const microPanel = page.locator('[data-demo-panel="micro"]');
    const dotplotPanel = page.locator('[data-demo-panel="dotplot"]');

    for (const panel of [macroPanel, densityPanel, microPanel, dotplotPanel]) {
      await expect(panel.locator('[data-output="status"]')).toContainText("state=ready", {
        timeout: 15_000,
      });
    }

    const webgl2Supported = await page.evaluate(() => {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2");
      if (!gl) return false;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return true;
    });
    const expectedAutoBadge =
      browserName === "chromium" || webgl2Supported ? "pixi-webgl" : "canvas2d";

    for (const panel of [macroPanel, densityPanel, microPanel, dotplotPanel]) {
      await expect(panel.locator('[data-output="backend-badge"]')).toHaveText(expectedAutoBadge);
    }

    // Export Parallel macro view (View 1)
    await verifyPanelSvgAndPngExports(page, macroPanel, "parallel");

    // Toggle SHINYSYN_CHART_STYLE <-> Default style on Parallel
    await macroPanel.locator('[data-control="macro-style"]').selectOption("default");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("state=ready");
    await macroPanel.locator('[data-control="macro-style"]').selectOption("shinysyn");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("state=ready");

    // Switch Parallel -> Circular macro view (View 2) + test arcAllocation + export SVG/PNG
    await macroPanel.locator('[data-control="macro-mode"]').selectOption("circular");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("mode=circular");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("state=ready");
    await expect(macroPanel.locator('[data-output="backend-badge"]')).toHaveText(expectedAutoBadge);

    await macroPanel.locator('[data-control="macro-arc-allocation"]').selectOption("half-circle");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("state=ready");
    await macroPanel.locator('[data-control="macro-arc-allocation"]').selectOption("shared-scale");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("state=ready");

    await verifyPanelSvgAndPngExports(page, macroPanel, "circular");

    // Export Density (View 3), Microsynteny (View 4), and Dotplot (View 5)
    await verifyPanelSvgAndPngExports(page, densityPanel, "density");
    await verifyPanelSvgAndPngExports(page, microPanel, "micro");
    await verifyPanelSvgAndPngExports(page, dotplotPanel, "dotplot");

    // Toggle global backend policy to forced Canvas 2D and verify all 4 live badges update
    await page.locator('[data-control="workspace-backend"]').selectOption("canvas");
    for (const panel of [macroPanel, densityPanel, microPanel, dotplotPanel]) {
      await expect(panel.locator('[data-output="backend-badge"]')).toHaveText("canvas2d", {
        timeout: 15_000,
      });
    }

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test("executes linked macro selection -> density 1D brush -> micro controls/zoom/click-to-center and dotplot colorBy + 2D brush zoom/reset with zero errors", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    await page.goto(demoUrl);

    const macroPanel = page.locator('[data-demo-panel="macro"]');
    const densityPanel = page.locator('[data-demo-panel="density"]');
    const microPanel = page.locator('[data-demo-panel="micro"]');
    const dotplotPanel = page.locator('[data-demo-panel="dotplot"]');

    for (const panel of [macroPanel, densityPanel, microPanel, dotplotPanel]) {
      await expect(panel.locator('[data-output="status"]')).toContainText("state=ready", {
        timeout: 15_000,
      });
    }

    // 1. Macro selection -> updates Density domain/brush and Microsynteny queryRegion via linkMacroDensityMicro
    const blockList = macroPanel.locator('[data-role="block-list"]');
    await blockList.selectOption("at-blk-chr1-fwd");
    await expect(macroPanel.locator('[data-output="core-details"]')).toContainText(
      "Selected Block: at-blk-chr1-fwd",
    );
    await expect(densityPanel.locator('[data-output="status"]')).toContainText("AtChr1");
    await expect(densityPanel.locator('[data-output="status"]')).toContainText("brush=[5000,");
    await expect(microPanel.locator('[data-output="status"]')).toContainText(
      "query=AtChr1[5000,58000)",
    );

    // 2. Density displayMode/metric toggle + pointer 1D horizontal brush drag -> updates Microsynteny queryRegion
    await densityPanel.locator('[data-control="density-display"]').selectOption("bars");
    await expect(densityPanel.locator('[data-output="status"]')).toContainText("display=bars");
    await densityPanel.locator('[data-control="density-display"]').selectOption("heatmap");

    // Clear initial full-block brush so dragging creates a new sub-interval brush window
    await densityPanel.locator('[data-control="density-clear-brush"]').click();
    await expect(densityPanel.locator('[data-output="status"]')).toContainText("brush=none");

    const densityCanvas = densityPanel.locator('[data-output="chart-host"] canvas').first();
    await densityCanvas.scrollIntoViewIfNeeded();
    const densityBox = await densityCanvas.boundingBox();
    expect(densityBox).not.toBeNull();
    const brushY = densityBox!.y + densityBox!.height * 0.4;
    await page.mouse.move(densityBox!.x + densityBox!.width * 0.2, brushY);
    await page.mouse.down();
    await page.mouse.move(densityBox!.x + densityBox!.width * 0.65, brushY, { steps: 6 });
    await page.mouse.up();

    // Brushed sub-interval must be narrower than the full [5000, 58000) block span
    await expect(densityPanel.locator('[data-output="status"]')).not.toContainText("brush=none");
    await expect(microPanel.locator('[data-output="status"]')).not.toContainText(
      "query=AtChr1[5000,58000)",
    );

    // Clear brush to restore full block window so tandem multi-hits are in view
    await densityPanel.locator('[data-control="density-clear-brush"]').click();
    await expect(microPanel.locator('[data-output="status"]')).toContainText(
      "query=AtChr1[5000,58000)",
    );

    // 3. Microsynteny controls: oneBestHit reduction, scaleMode, glyph, zoom/reset, and click-to-center anchor list
    await expect(microPanel.locator('[data-output="status"]')).toContainText("ribbons=10");
    await microPanel.locator('[data-control="micro-one-best-hit"]').check();
    await expect(microPanel.locator('[data-output="status"]')).toContainText("ribbons=8");
    await microPanel.locator('[data-control="micro-one-best-hit"]').uncheck();
    await expect(microPanel.locator('[data-output="status"]')).toContainText("ribbons=10");

    await microPanel.locator('[data-control="micro-scale-mode"]').selectOption("shared");
    await expect(microPanel.locator('[data-output="status"]')).toContainText("scale=shared");
    await microPanel.locator('[data-control="micro-glyph"]').selectOption("rect");
    await expect(microPanel.locator('[data-output="status"]')).toContainText("glyph=rect");
    await microPanel.locator('[data-control="micro-glyph"]').selectOption("arrow");

    await microPanel.locator('[data-control="micro-zoom-in"]').click();
    await expect(microPanel.locator('[data-output="status"]')).toContainText("zoom=2.00x");
    await microPanel.locator('[data-control="micro-zoom-reset"]').click();
    await expect(microPanel.locator('[data-output="status"]')).toContainText("zoom=1.00x");

    const firstAnchorBtn = microPanel.locator('[data-control="center-anchor"]').first();
    await expect(firstAnchorBtn).toBeVisible();
    const targetFeatureId = await firstAnchorBtn.getAttribute("data-feature-id");
    expect(targetFeatureId).toBeTruthy();
    await firstAnchorBtn.click();
    await expect(microPanel.locator('[data-output="status"]')).toContainText(
      `focus=${targetFeatureId}`,
    );

    // 4. Dotplot colorBy switcher, bounded visible-anchor readout, 2D brush zoom + reset
    await expect(dotplotPanel.locator('[data-output="dotplot-anchors"]')).toContainText(
      "visible anchor pairs",
    );
    await dotplotPanel.locator('[data-control="dotplot-color-by"]').selectOption("orientation");
    await expect(dotplotPanel.locator('[data-output="status"]')).toContainText(
      "colorBy=orientation",
    );
    await dotplotPanel.locator('[data-control="dotplot-color-by"]').selectOption("score");
    await expect(dotplotPanel.locator('[data-output="status"]')).toContainText("colorBy=score");

    const dotCanvas = dotplotPanel.locator('[data-output="chart-host"] canvas').first();
    await dotCanvas.scrollIntoViewIfNeeded();
    const dotBox = await dotCanvas.boundingBox();
    expect(dotBox).not.toBeNull();
    await page.mouse.move(dotBox!.x + dotBox!.width * 0.18, dotBox!.y + dotBox!.height * 0.25);
    await page.mouse.down();
    await page.mouse.move(dotBox!.x + dotBox!.width * 0.55, dotBox!.y + dotBox!.height * 0.65, {
      steps: 8,
    });
    await page.mouse.up();

    await expect(dotplotPanel.locator('[data-output="status"]')).toContainText("zoomed=true");
    await dotplotPanel.locator('[data-control="dotplot-reset-zoom"]').click();
    await expect(dotplotPanel.locator('[data-output="status"]')).toContainText("zoomed=false");

    // 5. Switch across synthetic & edge-case canonical scenes, plus revision and invalid-update resilience
    const sceneSelect = page.locator('[data-control="workspace-scene"]');
    await sceneSelect.selectOption("synthetic-mixed");
    await expect(macroPanel.locator('[data-output="core-details"]')).toContainText("full-length");
    await expect(macroPanel.locator('[data-output="core-details"]')).toContainText(
      "unavailable extent",
    );

    await sceneSelect.selectOption("empty-no-blocks");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("empty=No blocks");
    await expect(dotplotPanel.locator('[data-output="status"]')).toContainText(
      "empty=No anchor pairs",
    );

    await sceneSelect.selectOption("block-only");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("eligible=2");

    await sceneSelect.selectOption("arabidopsis-synteny");
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("eligible=5");

    await page.locator('[data-control="workspace-revision"]').click();
    await expect(macroPanel.locator('[data-output="status"]')).toContainText("-rev2");

    await page.locator('[data-control="workspace-invalid-update"]').click();
    await expect(page.locator('[data-output="workspace-diagnostics"]')).toContainText(
      "invalid-style",
    );

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
