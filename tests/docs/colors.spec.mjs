import { test, expect } from "@playwright/test";
import { version } from "../../docs/site/paths.mjs";

const home = `v${version}/`;

test("the mark and illustrated examples carry the chart palette", async ({ request }) => {
  const mark = await (await request.get(`${home}mark.svg`)).text();
  expect(mark, "mark").toContain("#4f8df7");
  expect(mark, "mark").toContain("#e76262");
  expect(mark, "mark").toContain("#8e6cf5");
  expect(mark, "mark").toContain("stroke-dasharray");
  for (const name of [
    "circle",
    "circle-dark",
    "macro-preview",
    "micro-preview",
    "dotplot-preview",
  ]) {
    const svg = await (await request.get(`${home}${name}.svg`)).text();
    expect(svg, name).toContain("#3b82f6");
    expect(svg, name).toContain("#ef4444");
  }
  const brush = await (await request.get(`${home}brush-preview.svg`)).text();
  expect(brush).toContain("#5b21b6");
  expect(brush).toContain("#1d4ed8");
});

// Check actual rendered sRGB pairs, including text on transparent descendants.
async function contrast(locator, property = "color") {
  await expect(locator.first()).toBeVisible();
  const ratios = await locator.evaluateAll((nodes, prop) => {
    function luminance(rgb) {
      const [r, g, b] = rgb.match(/\d+/g).map((n) => {
        const c = Number(n) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    return nodes.map((node) => {
      let surface = prop === "outlineColor" ? node.parentElement : node;
      while (getComputedStyle(surface).backgroundColor === "rgba(0, 0, 0, 0)")
        surface = surface.parentElement;
      const a = luminance(getComputedStyle(node)[prop]);
      const b = luminance(getComputedStyle(surface).backgroundColor);
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
  }, property);
  expect(Math.min(...ratios), String(locator)).toBeGreaterThanOrEqual(
    property === "color" ? 4.5 : 3,
  );
}

for (const theme of ["light", "dark"]) {
  test(`${theme} actions, focus, search and code keep their contrast`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto(home);
    const action = page.getByRole("link", { name: "Explore live examples" });
    const [r, g, b] = await action.evaluate((el) =>
      getComputedStyle(el).backgroundColor.match(/\d+/g).map(Number),
    );
    expect(b).toBeGreaterThan(Math.max(r, g));
    await contrast(action);
    await action.focus();
    await expect(action).toHaveCSS("outline-style", "solid");
    await contrast(action, "outlineColor");
    await action.hover();
    await contrast(action);

    await page.goto(home + "setup.html");
    const tokens = page.locator("pre code span");
    await contrast(tokens);
    const colors = await tokens.evaluateAll((spans) =>
      spans.map((span) => getComputedStyle(span).color),
    );
    expect(new Set(colors).size).toBeGreaterThan(1);
    if (page.viewportSize().width < 800)
      await page.getByRole("button", { name: /menu/i }).press("Enter");
    await contrast(
      page.getByRole("navigation", { name: "Main" }).locator('a[aria-current="page"]'),
    );
    await page.keyboard.press("Control+k");
    const search = page.getByRole("dialog");
    const input = search.locator('input[type="text"], input[type="search"]');
    await input.fill("gene density");
    await contrast(input);
    const result = search.getByRole("link", { name: "Linked plots" }).first();
    await result.focus();
    await contrast(result);
  });
}
