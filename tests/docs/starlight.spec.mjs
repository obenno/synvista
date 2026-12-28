import { test, expect } from "@playwright/test";
import { version } from "../../docs/site/paths.mjs";

const home = `v${version}/`;

test("the versioned quick starts use bundled examples without downloads and link to the R API", async ({
  page,
}) => {
  for (const slug of ["r", "shiny", "typescript", "counts", "mcp", "quick-starts"]) {
    await page.goto(home + slug + ".html");
    await expect(page.locator("main a[download]")).toHaveCount(0);
  }
  await page.goto(home + "r.html");
  await page.getByRole("link", { name: "R API index" }).click();
  await expect(page).toHaveURL(home + "reference.html#R");
  await expect(page.locator("#synvista_parallel")).toHaveText("synvista_parallel");
  await expect(page.locator("#synvista_example")).toHaveText("synvista_example");
});

test("search indexes release instructions without obsolete publication notices", async ({
  page,
}) => {
  await page.goto(home);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  const field = dialog.locator('input[type="text"], input[type="search"]');
  // An unquoted query also matches unrelated code through Pagefind's fuzzy search.
  await field.fill('"preview"');
  await expect(dialog).toContainText(/no results|zero results|0 results/i);
  await field.fill("R-universe");
  await dialog.locator('a[href*="/r.html"]').first().press("Enter");
  await expect(page).toHaveURL((url) => url.pathname.endsWith(`/${home}r.html`));
  await expect(page.getByRole("main")).toContainText(`packageVersion("synvista")) == "${version}"`);
});

test("native menu switches theme without replacing the selected figure", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto(home + "choose-a-plot.html");
  const menu = page.getByRole("button", { name: /menu/i });
  const phone = page.viewportSize().width < 768;
  if (phone) await menu.press("Enter");
  const sidebar = page.getByRole("navigation", { name: "Main" });
  await expect(
    sidebar.locator("details").filter({ hasText: "Live gallery" }).getByRole("link"),
  ).toHaveText(["Macrosynteny", "Microsynteny", "Linked plots", "Dotplot"]);
  await sidebar.getByRole("link", { name: "Linked plots" }).press("Enter");
  await expect(page).toHaveURL(home + "linked.html");
  await page.getByRole("button", { name: "Gap", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Brush gap" }).press("Enter");
  const density = page.getByRole("region", { name: "Density", exact: true });
  const canvas = density.locator("canvas");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  for (const theme of ["dark", "light"]) {
    if (phone) await menu.press("Enter");
    await page.getByRole("combobox", { name: /Select theme/ }).selectOption(theme);
    if (phone) await page.keyboard.press("Escape");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await canvas.scrollIntoViewIfNeeded();
    await expect(canvas).toBeInViewport({ ratio: 1 });
    expect((await canvas.boundingBox()).width).toBeGreaterThan(phone ? 315 : 850);
    await expect(density.locator(".plot")).toHaveCSS("background-color", "rgb(255, 255, 255)");
    await expect(density.locator(".plot")).toHaveCSS("color-scheme", "light");
    await expect(density.locator("output")).toContainText("[2000000,2700000)");
  }
  if (phone) {
    await page.setViewportSize({ width: 320, height: 720 });
    const brand = page.getByRole("banner").getByRole("link", { name: "SynVista" });
    await expect(brand).toBeInViewport({ ratio: 1 });
    await canvas.scrollIntoViewIfNeeded();
    await expect(canvas).toBeInViewport({ ratio: 1 });
    await expect(density.locator("output")).toContainText("[2000000,2700000)");
  }
});

test("Markdown index exposes complete executable examples without navigation", async ({ page }) => {
  await page.goto(home + "typescript.html");
  const alternate = page.locator('link[rel="alternate"][type="text/markdown"]');
  await expect(alternate).toHaveCount(1);
  const source = await page.request.get(await alternate.evaluate((el) => el.href));
  const index = await (await page.request.get(home + "llms.txt")).text();
  expect(index).toContain("typescript.md");
  expect(index).toMatch(/gallery\.md[\s\S]*micro\.md[\s\S]*linked\.md[\s\S]*dotplot\.md/);
  expect(index).not.toMatch(/(?:parallel|circular|density)\.md/);
  const gallery = await (await page.request.get(home + "gallery.md")).text();
  expect(gallery).toContain("createParallelChart");
  expect(gallery).toContain("createCircularChart");
  const linked = await (await page.request.get(home + "linked.md")).text();
  for (const item of [
    "feature-count",
    "anchor-count",
    "heatmap",
    "linkMacroDensityMicro",
    "linked.json",
  ])
    expect(linked).toContain(item);
  const md = await source.text();
  expect(md).toContain('import { prepareDataset } from "@axonflux/synvista-core";');
  expect(md).not.toMatch(/Skip to content|\.astro["']|Select theme/);
  const quickStarts = await (await page.request.get(home + "quick-starts.md")).text();
  expect(quickStarts).toContain("synvista example copy .");
  expect(quickStarts).toContain("synvista convert --query-bed mcscan-query.bed");
  expect(quickStarts).toContain("synvista validate - < mixed-orientations.json");
  expect(quickStarts).toContain("synvista render linked mixed-orientations.json --format html");
  expect(quickStarts).not.toMatch(/plot\.sh|pipeline\.sh/);
  for (const [slug, expectedSnippets] of Object.entries({
    typescript: [
      '<script type="module" src="./browser.ts"></script>',
      "@axonflux/synvista-core/examples/mixed-orientations.json",
      "createParallelChart(host,",
    ],
    mcp: [
      'name: "summarize_dataset"',
      'command: "synvista-mcp"',
      "@axonflux/synvista-core/examples/mixed-orientations.json",
    ],
    counts: [
      "@axonflux/synvista-core/examples/declared-vs-contained.json",
      "selectBlock(ds, input.blocks[0].id)",
      "selectRegions(ds,",
    ],
    r: [
      'read_synvista_json(synvista_example("mixed-orientations.json"))',
      "htmlwidgets::saveWidget(figure,",
    ],
    shiny: [
      'read_synvista_json(synvista_example("mixed-orientations.json"))',
      "synvistaProxy(",
      "shinyApp(ui, server)",
    ],
  })) {
    const mirror = await (await page.request.get(home + slug + ".md")).text();
    for (const snippet of expectedSnippets) {
      expect(mirror).toContain(snippet);
    }
    expect(mirror).not.toMatch(
      /Download (?:standalone\.R|app\.R|counts\.mjs|client\.mjs|browser\.ts|index\.html)/,
    );
  }
});

test("legacy guide, package and example bookmarks retain their destinations", async ({ page }) => {
  for (const [slug, fragments] of Object.entries({
    "quick-starts": ["inputs", "node", "browser", "cli", "mcp", "r", "shiny"],
    guide: ["coordinates", "reverse", "support", "scores", "linking", "caption"],
    reference: ["core", "browser", "mcscan", "mcscan/node", "cli", "mcp", "shiny", "R"],
    browser: ["chart", "error", "result", "retry"],
  })) {
    await page.goto(home + slug + ".html");
    for (const id of ["main", ...fragments])
      await expect(page.locator(`[id="${id}"]`)).toHaveCount(1);
  }
  for (const [id, target] of Object.entries({
    browser: "typescript",
    r: "r",
    mcp: "mcp",
    shiny: "shiny",
  })) {
    await page.goto(`${home}quick-starts.html#${id}`);
    await page.locator(`:target`).press("Enter");
    await expect(page).toHaveURL(`${home}${target}.html`);
    await expect(page.locator("main")).toContainText("Prerequisites");
  }
  await page.goto(home + "reference.html#mcscan/node");
  await expect(page.locator(":target")).toHaveText("@axonflux/synvista-mcscan/node");
  await expect(page.locator(":target")).toBeInViewport();
});

test("static search opens by keyboard and reaches an API entry inside the version", async ({
  page,
  baseURL,
}) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url());
  });
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && !r.url().startsWith(baseURL + home)) errors.push(r.url());
  });
  await page.goto(home);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("button", { name: /Search/ })).toBeEnabled();
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog");
  const input = search.locator('input[type="text"], input[type="search"]');
  await expect(input).toBeVisible();
  if (!(await input.evaluate((el) => el === document.activeElement))) {
    await input.focus();
  }
  await expect(input).toBeFocused();
  await input.fill("circularChordWindingNumber");
  const result = search.getByRole("link", { name: /circularChordWindingNumber/ });
  await expect(result).toBeVisible();
  await result.press("Enter");
  await expect(page).toHaveURL(home + "reference.html#circularChordWindingNumber");
  await expect(page.locator("#circularChordWindingNumber")).toBeInViewport();
  expect(errors).toEqual([]);
});

test("search finds the linked gene density example without duplicating legacy layouts", async ({
  page,
}) => {
  await page.goto(home);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog");
  await search.locator('input[type="text"], input[type="search"]').fill("gene density");
  const result = search.locator('a[href*="linked.html"]');
  await expect(result.first()).toBeVisible();
  await expect(search.locator('a[href*="density.html"]')).toHaveCount(0);
  await result.first().press("Enter");
  await expect(page.locator("canvas")).toHaveCount(3);
});
