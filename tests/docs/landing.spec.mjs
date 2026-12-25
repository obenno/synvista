import { test, expect } from "@playwright/test";
import { version } from "../../docs/site/paths.mjs";

const home = `v${version}/`;

test("the home bookmarks and Markdown mirror retain the paths into the guide", async ({ page }) => {
  for (const id of ["main", "_top", "choose-a-plot", "plot-your-own-results"]) {
    await page.goto(`${home}#${id}`);
    await expect(page.locator(":target")).toBeInViewport();
  }
  const alternate = page.locator('link[rel="alternate"][type="text/markdown"]');
  const markdown = await (await page.request.get(await alternate.evaluate((el) => el.href))).text();
  expect(markdown).toContain("MCscan");
  expect(markdown).toContain("### [Macrosynteny](gallery.html)");
  expect(markdown.match(/^### /gm)).toHaveLength(4);
  expect(markdown).not.toMatch(/Select theme|Skip to content|Dependency credits/);
  for (const name of ["choose-a-plot", "gallery", "micro", "linked", "dotplot"])
    expect(markdown).toContain(`(${name}.html)`);
  const index = await (await page.request.get(home + "llms.txt")).text();
  for (const name of ["index", "choose-a-plot"]) expect(index).toContain(`/${name}.md)`);
  await page.goto("./#choose-a-plot");
  await expect(page).toHaveURL(home + "#choose-a-plot");
});

test("the project and brand open the cover, with a separate reading path", async ({ page }) => {
  await page.goto("./");
  await expect(page).toHaveURL(home);
  await expect(page.getByRole("navigation", { name: "Main", includeHidden: true })).toHaveCount(0);
  await expect(page.locator("aside")).toHaveCount(0);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toContainText(/synteny/i);
  await expect(main).toContainText("MCscan");
  await expect(main.getByRole("link", { name: "Explore live examples" })).toHaveAttribute(
    "href",
    "gallery.html",
  );
  await main.getByRole("link", { name: "Read the docs" }).press("Enter");
  await expect(page).toHaveURL(home + "choose-a-plot.html");
  await expect(main.getByRole("heading", { name: "Choose a plot" })).toBeVisible();
  await page.getByRole("banner").getByRole("link", { name: "SynVista" }).press("Enter");
  await expect(page).toHaveURL(home);
  await expect(main.getByRole("link", { name: "Read the docs" })).toBeInViewport();
});

test("the cover and its four illustrated examples work at the current width", async ({ page }) => {
  await page.goto(home);
  const cover = page.getByRole("figure").getByRole("img");
  await expect(cover).toBeInViewport();
  expect((await cover.boundingBox()).width).toBeGreaterThan(
    page.viewportSize().width < 800 ? 280 : 450,
  );
  const examples = page.getByRole("region", { name: "Choose a plot" });
  const links = examples.getByRole("link");
  await expect(links).toHaveCount(4);
  for (const [i, [title, path]] of [
    ["Macrosynteny", "gallery"],
    ["Microsynteny", "micro"],
    ["Linked plots", "linked"],
    ["Whole-genome dotplot", "dotplot"],
  ].entries()) {
    const entry = links.nth(i);
    await expect(entry).toContainText(title);
    await expect(entry).toHaveAttribute("href", `${path}.html`);
    await expect(examples.getByRole("article").nth(i).getByRole("img")).toBeVisible();
  }
  const heatmap = await (await page.request.get(home + "brush-preview.svg")).text();
  const counts = Array.from(heatmap.matchAll(/data-count="(\d+)"/g), ([, count]) => Number(count));
  expect(counts).toHaveLength(48);
  expect(counts.reduce((sum, n) => sum + n, 0)).toBe(28);
  expect(heatmap).toContain("Brush [5300000,5900000) bp");
  for (const theme of ["dark", "light"]) {
    await page.getByRole("combobox").selectOption(theme);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize().width,
    );
    for (const image of await page.locator("main img:visible").all()) {
      await expect.poll(() => image.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    }
  }
});
