import { expect, test } from "@playwright/test";
import { startT10FixtureServer, type FixtureServerHandle } from "./fixture-server.ts";

let fixture: FixtureServerHandle;
test.beforeAll(async () => {
  fixture = await startT10FixtureServer();
});
test.afterAll(async () => {
  await fixture.close();
});

test("UX06: TypeScript examples render, explain rejection and retry in place", async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1440, height: 1000 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(fixture.url);
    for (const custom of [false, true]) {
      const result = await page.evaluate(
        async ({ custom, src }) => {
          const { examples, recolor }: typeof import("../../docs/examples/five-views.ts") =
            await import(src);
          const host = document.createElement("div");
          host.style.width = "90vw";
          document.body.appendChild(host);
          const data = await (await fetch("/tests/shiny-e2e/canonical-fixture.json")).json();
          const views = examples(host, data, custom);
          const status = [];
          for (const mount of Object.values(views)) {
            const rendered = await mount();
            if (!rendered.ok) throw new Error(JSON.stringify(rendered.diagnostics));
            const chart = rendered.value;
            const svg = chart.exportSvg();
            if (!svg.ok) throw new Error(JSON.stringify(svg.diagnostics));
            status.push({
              ...chart.getStatus(),
              customFill: svg.value.svg.includes("#2962aa"),
            });
            chart.dispose();
          }
          const rendered = await views.parallel();
          if (!rendered.ok) throw new Error(JSON.stringify(rendered.diagnostics));
          const chart = rendered.value;
          const notice = document.createElement("p");
          notice.setAttribute("role", "alert");
          document.body.appendChild(notice);
          chart.selectBlock("cblk-2");
          await recolor(chart, "red", notice);
          const message = notice.innerText;
          await recolor(chart, "#2962aa", notice);
          const selected = chart.getSelection()?.blockId;
          const svg = chart.exportSvg();
          chart.dispose();
          return {
            message,
            after: notice.innerText,
            selected,
            retried: svg.ok && svg.value.svg.includes("#2962aa"),
            status,
            canvases: host.querySelectorAll("canvas").length,
          };
        },
        { custom, src: "/docs/examples/five-views.ts" },
      );
      expect(result.message).toMatch(/colors\.forwardFill.*#RRGGBB/);
      expect(result).toMatchObject({ after: "", selected: "cblk-2", retried: true, canvases: 0 });
      expect(result.status.map((s) => s.state)).toEqual(Array(5).fill("ready"));
      expect(result.status[0]?.customFill).toBe(custom);
      expect(result.status[2]).toMatchObject(
        custom
          ? { displayMode: "bars", metric: "anchor-count" }
          : { displayMode: "heatmap", metric: "feature-count" },
      );
      expect(result.status[3]).toMatchObject(
        custom
          ? { scaleMode: "shared", glyph: "rect" }
          : { scaleMode: "independent", glyph: "arrow" },
      );
      expect(result.status[4]).toMatchObject({ colorBy: custom ? "orientation" : "uniform" });
    }
  }
});
