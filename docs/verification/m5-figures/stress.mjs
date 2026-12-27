import assert from "node:assert/strict";
import { chromium } from "playwright";
import { startT10FixtureServer } from "../../../tests/browser/fixture-server.ts";

const server = await startT10FixtureServer();
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.goto(server.url, { waitUntil: "networkidle" });
  for (const width of [960, 330]) {
    if (width === 330) await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(async () => {
      window.probe = await import("/docs/verification/m5-ux/probe.ts");
    });
    console.log(
      await page.evaluate(() => window.probe.recovery(document.querySelector("#chart-a"))),
    );
    for (let i = 0; i < 3; i++)
      console.log(
        JSON.stringify(
          await page.evaluate(
            (w) => window.probe.stress(document.querySelector("#chart-a"), w),
            width,
          ),
        ),
      );
    for (const backend of ["auto", "canvas"]) {
      const id = await page.evaluate(
        async ({ width, backend }) => {
          const { createParallelChart } = await import("/packages/browser/src/index.ts");
          const result = await createParallelChart(document.querySelector("#chart-a"), {
            width,
            height: 360,
            backend,
            label: "Overlap",
            dataset: window.probe.crowded(),
          });
          if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
          window.overlap = result.value;
          return window.overlap.getStatus().activeBackend;
        },
        { width, backend },
      );
      assert.equal(id, backend === "auto" ? "pixi-webgl" : "canvas2d");
      const host = page.locator("#chart-a");
      const list = host.locator("[data-role=block-list]");
      await host
        .locator("canvas")
        .first()
        .click({ position: { x: width * 0.45, y: 360 * 0.23 } });
      assert.equal(await list.inputValue(), "copy-499");
      assert.match(await host.locator("[data-role=details]").innerText(), /unavailable/);
      await list.press("Home");
      await list.press("ArrowDown");
      await list.press("ArrowDown");
      await list.press("Enter");
      assert.equal(await list.inputValue(), "syn-block-reverse");
      assert.match(await host.locator("[data-role=details]").innerText(), /complete/);
      await page.evaluate(() => window.overlap.dispose());
    }
  }
} finally {
  await browser.close();
  await server.close();
}
