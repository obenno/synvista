import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, test } from "@playwright/test";
import { startStaticServer } from "../../scripts/check-packed.mjs";

const rootDir = process.cwd();
const demoDistDir = resolve(rootDir, "demo/dist");

let server: { url: string; close: () => Promise<void> } | null = null;
let demoUrl = "";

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

test.describe("T12 runnable Vite demo (built demo/dist)", () => {
  test("renders two independently labeled charts, explains coordinate/extent conventions & limitations, and resolves details through @synvista/core", async ({
    page,
    browserName,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(demoUrl);

    const panelA = page.locator('[data-demo-panel="a"]');
    const panelB = page.locator('[data-demo-panel="b"]');

    // Wait for both independent charts to become ready
    await expect(panelA.locator('[data-output="status"]')).toContainText("state=ready");
    await expect(panelB.locator('[data-output="status"]')).toContainText("state=ready");

    const webgl2Supported = await page.evaluate(() => {
      const c = document.createElement("canvas");
      const gl = c.getContext("webgl2");
      if (!gl) return false;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return true;
    });

    // Backend display: Chart A requested auto (requires pixi-webgl when WebGL2 is supported), Chart B requested canvas (canvas2d)
    await expect(panelA.locator('[data-output="status"]')).toContainText("requested=auto");
    await expect(panelA.locator('[data-output="status"]')).toContainText(
      browserName === "chromium" || webgl2Supported ? "active=pixi-webgl" : "active=canvas2d",
    );
    await expect(panelB.locator('[data-output="status"]')).toContainText("requested=canvas");
    await expect(panelB.locator('[data-output="status"]')).toContainText("active=canvas2d");

    // Coordinate/extent conventions and internal-alpha limitations text visible
    const bodyText = await page.locator("body").innerText();
    expect(bodyText).toContain("zero-based half-open");
    expect(bodyText).toContain("full length");
    expect(bodyText).toContain("data extent");
    expect(bodyText).toContain("unavailable extent");
    expect(bodyText).toContain("Internal-Alpha Limitations");

    // Core-resolved summary in Chart A (reference-reverse: 295 vs 585 data-extent)
    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      "data-extent [0, 295)",
    );
    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      "data-extent [0, 585)",
    );
    // Core-resolved summary in Chart B (synthetic-mixed: full-length, data-extent, unavailable)
    await expect(panelB.locator('[data-output="core-details"]')).toContainText("full-length");
    await expect(panelB.locator('[data-output="core-details"]')).toContainText("data-extent");
    await expect(panelB.locator('[data-output="core-details"]')).toContainText(
      "unavailable extent",
    );

    // Select block in Chart A via accessible block list; verify core-resolved details update without affecting Chart B
    const selectA = panelA.locator('[data-role="block-list"]');
    const firstBlockIdA = await selectA.locator("option").nth(1).getAttribute("value");
    expect(firstBlockIdA).toBeTruthy();
    await selectA.selectOption(firstBlockIdA!);

    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      `Selected Block: ${firstBlockIdA}`,
    );
    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      "Orientation: reverse",
    );
    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      "Membership coverage: complete",
    );
    // Chart B remains unselected
    await expect(panelB.locator('[data-output="core-details"]')).toContainText(
      "Selection: No block selected",
    );

    expect(pageErrors).toEqual([]);
  });

  test("switches scenes (reference, synthetic, empty, block-only), updates revision, filters, resizes, diagnoses invalid updates, toggles backend, and disposes independently", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.goto(demoUrl);

    const panelA = page.locator('[data-demo-panel="a"]');
    const panelB = page.locator('[data-demo-panel="b"]');

    await expect(panelA.locator('[data-output="status"]')).toContainText("state=ready");
    await expect(panelB.locator('[data-output="status"]')).toContainText("state=ready");

    // 1. Select block in Chart A then apply revision update -> revision increments, selection preserved (revision-refresh)
    const selectA = panelA.locator('[data-role="block-list"]');
    const blockA = (await selectA.locator("option").nth(1).getAttribute("value"))!;
    await selectA.selectOption(blockA);
    await panelA.locator('[data-control="revision"]').click();
    await expect(panelA.locator('[data-output="status"]')).toContainText("-rev2");
    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      `Selected Block: ${blockA}`,
    );
    await expect(panelA.locator('[data-output="diagnostics"]')).toContainText("revision-refresh");

    // 2. Simulate invalid update -> structured diagnostic shown, committed state & selection preserved
    await panelA.locator('[data-control="invalid-update"]').click();
    await expect(panelA.locator('[data-output="diagnostics"]')).toContainText("invalid-style");
    await expect(panelA.locator('[data-output="status"]')).toContainText("-rev2");
    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      `Selected Block: ${blockA}`,
    );

    // 3. Resize Chart A -> real container CSS width change (640 -> 460 -> 640) via chart.resize() while selection persists
    await expect(panelA.locator('[data-output="status"]')).toContainText("size=640x300");
    await panelA.locator('[data-control="resize"]').click();
    await expect(panelA.locator('[data-output="status"]')).toContainText("size=460x300");
    await expect(panelA.locator('[data-output="diagnostics"]')).toContainText(
      "statuschange reason=resize",
    );
    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      `Selected Block: ${blockA}`,
    );
    await panelA.locator('[data-control="resize"]').click();
    await expect(panelA.locator('[data-output="status"]')).toContainText("size=640x300");

    // 4. Filter Chart A to empty [] -> eligible=0, selection cleared with filtered-out
    await panelA.locator('[data-control="filter"]').selectOption("empty");
    await expect(panelA.locator('[data-output="status"]')).toContainText("eligible=0");
    await expect(panelA.locator('[data-output="diagnostics"]')).toContainText("filtered-out");
    await expect(panelA.locator('[data-output="core-details"]')).toContainText(
      "Selection: No block selected",
    );
    // Reset filter to all
    await panelA.locator('[data-control="filter"]').selectOption("all");
    await expect(panelA.locator('[data-output="status"]')).toContainText("eligible=1");

    // 5. Switch Chart A across empty, block-only, and unknown-orientation reference scenes
    await panelA.locator('[data-control="scene"]').selectOption("empty-no-blocks");
    await expect(panelA.locator('[data-output="status"]')).toContainText("empty=No blocks");
    await expect(panelA.locator('[data-output="status"]')).toContainText("eligible=0");

    await panelA.locator('[data-control="scene"]').selectOption("block-only");
    await expect(panelA.locator('[data-output="status"]')).toContainText("eligible=2");
    await expect(panelA.locator('[data-output="core-details"]')).toContainText("unavailable=1");

    await panelA.locator('[data-control="scene"]').selectOption("reference-unknown");
    await expect(panelA.locator('[data-output="core-details"]')).toContainText("unknown=1");

    // 6. Toggle Chart A backend to forced canvas
    await panelA.locator('[data-control="backend"]').selectOption("canvas");
    await expect(panelA.locator('[data-output="status"]')).toContainText("requested=canvas");
    await expect(panelA.locator('[data-output="status"]')).toContainText("active=canvas2d");

    // 7. Dispose Chart A -> Chart A is disposed while Chart B remains fully operational!
    await panelB.locator('[data-role="block-list"]').selectOption("syn-block-reverse");
    await expect(panelB.locator('[data-output="core-details"]')).toContainText(
      "Selected Block: syn-block-reverse",
    );

    await panelA.locator('[data-control="dispose-toggle"]').click();
    await expect(panelA.locator('[data-output="status"]')).toContainText("state=disposed");
    await expect(panelB.locator('[data-output="status"]')).toContainText("state=ready");
    await expect(panelB.locator('[data-output="core-details"]')).toContainText(
      "Selected Block: syn-block-reverse",
    );

    // 8. Recreate Chart A -> ready again
    await panelA.locator('[data-control="dispose-toggle"]').click();
    await expect(panelA.locator('[data-output="status"]')).toContainText("state=ready");

    expect(pageErrors).toEqual([]);
  });
});
