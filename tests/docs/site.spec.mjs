import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { base, version } from "../../docs/site/paths.mjs";
const home = `v${version}/`;

async function downloadPlot(page, scope, name, format) {
  const pending = page.waitForEvent("download");
  await scope.getByRole("button", { name: `Save ${format}` }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toBe(`${name}.${format.toLowerCase()}`);
  const bytes = await readFile(await download.path());
  const { height } = await scope.locator("canvas").boundingBox();
  if (format === "PNG") {
    expect(bytes.toString("hex", 0, 8)).toBe("89504e470d0a1a0a");
    expect(bytes.readUInt32BE(20)).toBe(2 * height);
  } else {
    expect(bytes.toString()).toMatch(/<svg[\s\S]*<\/svg>/);
    expect(bytes.toString()).toMatch(new RegExp(`<svg\\b[^>]* height="${height}"`));
    return bytes.toString();
  }
}

test("switching macrosynteny layout keeps the block on one plot and exports that layout", async ({
  page,
}) => {
  const inputs = [];
  page.on("request", (request) => {
    if (request.url().endsWith(".json")) inputs.push(request.url().split("/").pop());
  });
  await page.goto(home + "gallery.html");
  const layout = page.getByRole("group", { name: "Layout", exact: true });
  const parallel = layout.getByRole("button", { name: "Parallel" });
  const circular = layout.getByRole("button", { name: "Circular" });
  await expect(parallel).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Select reverse" }).press("Enter");
  for (const [choice, name, layer] of [
    [circular, "circular", "chords"],
    [parallel, "parallel", "ribbons"],
  ]) {
    await choice.press("Space");
    await expect(choice).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("output")).toContainText(/Selected: inversion.*ready/);
    await expect(choice).toBeFocused();
    await expect(page.locator("canvas")).toHaveCount(1);
    await expect(page.locator("canvas")).toBeInViewport({ ratio: 1 });
    const svg = await downloadPlot(page, page, name, "SVG");
    expect(svg).toContain(`data-layer="${layer}"`);
    expect(svg).toMatch(/data-block-id="inversion"[^>]+data-selected="true"/);
    await downloadPlot(page, page, name, "PNG");
  }
  await expect(page).toHaveURL(home + "gallery.html");
  expect(inputs).toEqual(["parallel.json"]);
});

test("legacy layouts preserve a different selected ID through rapid switches and resize", async ({
  page,
}) => {
  for (const layout of ["Parallel", "Circular"]) {
    await page.goto(`${home}${layout.toLowerCase()}.html`);
    await expect(page.getByRole("button", { name: layout, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator("output")).toContainText("Selected: none");
    await expect(page.locator("canvas")).toHaveCount(1);
  }
  const blocks = page.getByRole("listbox");
  await blocks.press("ArrowDown");
  await expect(page.locator("output")).toContainText("Selected: left");
  const wide = page.viewportSize().width > 1000;
  await page.setViewportSize({ width: wide ? 390 : 1440, height: 900 });
  await page.getByRole("group", { name: "Layout", exact: true }).evaluate((group) => {
    const [parallel, circular] = group.querySelectorAll("button");
    parallel.click();
    circular.click();
    parallel.click();
  });
  await expect(page.locator("output")).toContainText(/Selected: left.*ready/);
  await expect(page.locator("canvas")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Save SVG" })).toHaveCount(1);
  await expect(blocks).toHaveValue("left");
});

test("all published links, fragments, assets and API headings resolve under the project base", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60000);
  const dist = join("docs/site/dist", base, home);
  const files = readdirSync(dist, { recursive: true });
  const links = new Set();
  const ids = new Map();
  expect(files).toContain("reference.html");
  for (const file of files.filter((file) => file.endsWith(".html"))) {
    await page.goto(home + file, { waitUntil: "networkidle" });
    await expect(page.getByRole("banner").getByText(`v${version}`, { exact: true })).toBeVisible();
    if (process.env.SYNVISTA_DOCS_SHOTS)
      await page.screenshot({
        path: join(process.env.SYNVISTA_DOCS_SHOTS, `${page.viewportSize().width}-${file}.png`),
      });
    const headings = await page.locator("[id]").evaluateAll((list) => list.map((el) => el.id));
    ids.set(file, headings);
    for (const href of await page
      .locator("a[href],link[href],img[src],script[src]")
      .evaluateAll((list) => list.map((el) => el.href || el.src))) {
      if (
        href &&
        !href.startsWith("data:") &&
        !href.startsWith("https://github.com/obenno/synvista")
      )
        links.add(href);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth), file).toBe(
      page.viewportSize().width,
    );
  }
  for (const link of links) {
    expect(link).toMatch(new RegExp(`^${baseURL}${home}`));
    const [name, fragment] = link.slice(baseURL.length + home.length).split("#");
    // A favicon cache key belongs to the request, not the filename on disk.
    const file = name.split("?")[0] || "index.html";
    expect(files, link).toContain(file);
    if (fragment) expect(ids.get(file), link).toContain(fragment);
  }
  console.log(`PASS ${ids.size} guide pages and ${links.size} local targets`);
});

test("reader can plot prepared MCscan output and distinguish optional linked exploration", async ({
  page,
}) => {
  await page.goto(home);
  await expect(page.getByRole("img", { name: /reverse/ })).toBeVisible();
  await expect(page.getByRole("main")).toContainText("MCscan");
  await page.getByText("Start the field guide", { exact: false }).press("Enter");
  await expect(page.locator("#linking")).toContainText("rectangular brush");
  await expect(page.locator("#linking")).toContainText("anchor-count");
  await expect(page.getByRole("row", { name: /Declared.*8.*11/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Contained.*7.*10/ })).toBeVisible();
  await page.getByRole("link", { name: "CLI pipeline" }).press("Enter");
  await expect(page).toHaveURL(home + "quick-starts.html#cli");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("synteny");
  await expect(page.getByRole("main")).toContainText("synvista convert --query-bed");
  await expect(page.getByText("synvista validate -", { exact: false })).toBeVisible();
});

test("linked plots keep the standalone Parallel and Microsynteny heights", async ({ page }) => {
  const height = async (scope) => (await scope.locator("canvas").boundingBox()).height;
  await page.goto(home + "gallery.html");
  const parallel = await height(page);
  await page.goto(home + "micro.html");
  const micro = await height(page);
  expect([parallel, micro]).toEqual([320, 280]);

  for (const route of ["linked", "density"]) {
    await page.goto(`${home}${route}.html`);
    await page.getByText("Reproduce this plot").click();
    for (const [name, expected] of [
      ["Macrosynteny", parallel],
      ["Density", 90],
      ["Microsynteny", micro],
    ]) {
      expect(await height(page.getByRole("region", { name, exact: true }))).toBe(expected);
      await expect(page.getByText(`"height": ${expected}`)).toBeVisible();
    }
  }
});

test("linked block selection changes the gene heatmap and brushing narrows microsynteny", async ({
  page,
}) => {
  await page.goto(home + "linked.html");
  const macro = page.getByRole("region", { name: "Macrosynteny", exact: true });
  const band = page.getByRole("region", { name: "Density", exact: true });
  const micro = page.getByRole("region", { name: "Microsynteny", exact: true });
  await expect(page.locator("canvas")).toHaveCount(3);
  await expect(macro.locator("output")).toContainText("Selected: inversion");
  await expect(macro.getByRole("listbox")).toHaveCount(0);
  await expect(band.locator("output")).toContainText("Q [5000000,6200000) bp · 28 genes");
  await expect(micro.locator("output")).toContainText(
    "Q [5000000,6200000) bp · 28 genes · 24 ribbons",
  );
  await band.getByRole("button", { name: "Brush middle" }).press("Enter");
  await expect(micro.locator("output")).toContainText(
    "Q [5300000,5900000) bp · 14 genes · 12 ribbons",
  );
  await micro.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect(micro.locator("output")).toContainText("1.5×");
  await band.getByRole("group", { name: /brush controls/i }).press("Escape");
  await expect(micro.locator("output")).toContainText("28 genes · 24 ribbons");
  await expect(micro.locator("output")).toContainText("1×");
  const overview = macro.locator("canvas");
  await overview.scrollIntoViewIfNeeded();
  const box = await overview.boundingBox();
  await page.mouse.click(box.x + box.width / 3, box.y + box.height / 2);
  await expect(macro.getByRole("button", { name: "Gap", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(band.locator("output")).toContainText("Q [0,4800000) bp · 264 genes");
  await expect(micro.locator("output")).toContainText("Q [0,4800000) bp · 264 genes · 257 ribbons");
  await band.getByRole("button", { name: "Brush gap" }).click();
  await expect(micro.locator("output")).toContainText(
    "Q [2000000,2700000) bp · 7 genes · 0 ribbons",
  );
  await band.getByRole("button", { name: "Anchor pairs" }).click();
  await expect(band.locator("output")).toContainText("257 anchor pairs · 48 bins · peak 18");
  await expect(band.locator("output")).toContainText("Brush: [2000000,2700000)");
  await band.getByRole("button", { name: "Genes", exact: true }).click();
  await band.getByRole("button", { name: "Clear brush", exact: true }).click();
  await expect(micro.locator("output")).toContainText("257 ribbons");
  await macro.getByRole("button", { name: /Clear selection/ }).press("Enter");
  await expect(band.locator("output")).toContainText("Q [0,7800000) bp · 310 genes");
  await expect(micro.locator("output")).toContainText("Q [0,7800000) bp · 310 genes · 299 ribbons");
  await macro.getByRole("button", { name: "Flank", exact: true }).press("Enter");
  await expect(band.locator("output")).toContainText("Q [6400000,7600000) bp · 18 genes");
  await expect(micro.locator("output")).toContainText("18 genes · 18 ribbons");
  await macro.getByRole("button", { name: "Flank", exact: true }).press("Escape");
  await expect(macro.locator("output")).toContainText("Selected: none");
  await expect(band.locator("output")).toContainText("310 genes");
});

test("Genes and Anchor pairs change the same heatmap while keeping the brush", async ({ page }) => {
  await page.goto(home + "linked.html");
  const band = page.getByRole("region", { name: "Density", exact: true });
  const output = band.locator("output");
  await expect(band.getByRole("button", { name: "Genes", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await band.getByRole("button", { name: "Brush middle" }).click();
  for (const [mode, total] of [
    ["Anchor pairs", 24],
    ["Genes", 28],
  ]) {
    await band.getByRole("button", { name: mode, exact: true }).press("Enter");
    await expect(output).toContainText(`${total} ${mode.toLowerCase()}`);
    await expect(output).toContainText("Brush: [5300000,5900000)");
    const svg = await downloadPlot(page, band, "density", "SVG");
    const counts = Array.from(svg.matchAll(/data-count="(\d+)"/g), ([, count]) => Number(count));
    expect(counts).toHaveLength(48);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(total);
    expect(svg).toContain("Brush [5300000,5900000) bp");
  }
  await expect(page.locator("canvas")).toHaveCount(3);
});

test("density counts anchor pairs, including zero across a gap with annotated genes", async ({
  page,
}) => {
  await page.goto(home + "density.html");
  const data = await (await page.request.get(home + "density.json")).json();
  const genes = data.features.filter(
    (g) => g.sequence.sequenceId === "Q" && g.start >= 2_000_000 && g.start < 2_700_000,
  );
  expect(genes.length).toBeGreaterThan(0);
  expect(data.anchorPairs).toHaveLength(257);
  expect(data.anchorPairs.some((pair) => genes.some((g) => g.id === pair.query.featureId))).toBe(
    false,
  );
  await expect(
    page.getByRole("region", { name: "Density", exact: true }).locator(".plot"),
  ).toContainText(`${data.anchorPairs.length} anchors`);
});

test("the compact density band keeps its labels clear and exports the current brush", async ({
  page,
}) => {
  await page.goto(home + "density.html");
  const band = page.getByRole("region", { name: "Density", exact: true });
  const output = band.locator("output");
  await expect(output).toContainText("Brush: none");
  await band.locator("canvas").scrollIntoViewIfNeeded();
  const { x, y, width, height } = await band.locator("canvas").boundingBox();
  await page.mouse.move(x + width / 4, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.up();
  await expect(output).toContainText("Brush: [");
  const interval = (await output.textContent()).match(/Brush: (\[\d+,\d+\))/)[1];
  const micro = page.getByRole("region", { name: "Microsynteny", exact: true });
  await expect(micro.locator("output")).toContainText(interval);
  const control = page.getByRole("group", { name: /brush controls/i });
  await control.press("Escape");
  await expect(output).toContainText("Brush: none");
  await page.getByRole("button", { name: "Brush gap" }).click();
  await control.press("Shift+ArrowRight");
  await expect(output).toContainText("[2000000,2748000)");

  await expect(micro.locator("output")).toContainText("[2000000,2748000)");
  const svg = await downloadPlot(page, band, "density", "SVG");
  const { bins, brush } = await page.evaluate((text) => {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const bins = Array.from(doc.querySelectorAll("rect[data-count]"), (rect) => ({
      x: Number(rect.getAttribute("x")),
      y: Number(rect.getAttribute("y")),
      width: Number(rect.getAttribute("width")),
      height: Number(rect.getAttribute("height")),
      fill: rect.getAttribute("fill"),
      count: Number(rect.dataset.count),
    }));
    const brush = doc
      .querySelector('rect[data-role="brush-selection"]')
      ?.getAttribute("aria-label");
    return { bins, brush };
  }, svg);
  expect(bins).toHaveLength(48);
  expect(bins.filter((bin) => bin.count === 0)).toHaveLength(7);
  expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(257);
  expect(new Set(bins.map((bin) => bin.fill)).size).toBeGreaterThan(2);
  expect(bins[0].height).toBe(36);
  const canvas = await band.locator("canvas").boundingBox();
  const title = await band.getByText(/Q · .*Anchors: 257/).boundingBox();
  const tick = await band.getByText("4.8 Mb", { exact: true }).boundingBox();
  expect(title.y).toBeGreaterThanOrEqual(canvas.y);
  expect(title.y + title.height).toBeLessThanOrEqual(canvas.y + bins[0].y);
  expect(tick.y).toBeGreaterThanOrEqual(canvas.y + bins[0].y + bins[0].height);
  expect(tick.y + tick.height).toBeLessThanOrEqual(canvas.y + canvas.height);
  for (const [i, bin] of bins.entries()) {
    expect(bin.width).toBeGreaterThan(0);
    expect(bin.y).toBe(bins[0].y);
    expect(bin.height).toBe(bins[0].height);
    if (i) expect(bin.x).toBeCloseTo(bins[i - 1].x + bins[i - 1].width);
  }
  expect(brush).toBe("Brush [2000000,2748000) bp");
  await downloadPlot(page, band, "density", "PNG");
});

test("browser quick start retains the selected block through invalid color and retry", async ({
  page,
}) => {
  await page.goto(home + "browser.html");
  await expect(page.getByRole("alert")).toContainText("colors.forwardFill");
  await expect(page.getByRole("status").filter({ hasText: "Retained" })).toContainText(
    "syn-block-reverse",
  );
  await page.getByRole("button", { name: "Retry with hex" }).click();
  await expect(page.getByRole("alert")).toBeEmpty();
  await expect(page.getByText("Applied #2962aa · syn-block-reverse")).toBeVisible();
});

test("the four modules support keyboard exploration and genuine SVG and PNG downloads", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto(home + "gallery.html");
  const nav = page.getByRole("navigation", { name: "Gallery examples" });
  for (const [view, route, slug] of [
    ["Macrosynteny", "gallery", "parallel"],
    ["Microsynteny", "micro", "micro"],
    ["Linked plots", "linked", "linked"],
    ["Dotplot", "dotplot", "dotplot"],
  ]) {
    await nav.getByRole("link", { name: view, exact: true }).press("Enter");
    await expect(page).toHaveURL(home + `${route}.html`);
    await expect(page.getByRole("heading", { name: view, level: 1 })).toBeVisible();
    if (slug === "linked") {
      await expect(page.locator("canvas")).toHaveCount(3);
      await page.getByRole("button", { name: "Brush middle" }).press("Enter");
      for (const [label, name] of [
        ["Macrosynteny", "parallel"],
        ["Density", "density"],
        ["Microsynteny", "micro"],
      ]) {
        const region = page.getByRole("region", { name: label, exact: true });
        await expect(region.locator("output")).toContainText(/ready.*(pixi-webgl|canvas2d)/);
        const svg = await downloadPlot(page, region, name, "SVG");
        if (name === "parallel")
          expect(svg).toMatch(/data-block-id="inversion"[^>]+data-selected="true"/);
        if (name === "density") expect(svg).toContain("Brush [5300000,5900000) bp");
        if (name === "micro") expect(svg.match(/data-pair-id="inv-/g)).toHaveLength(12);
        await downloadPlot(page, region, name, "PNG");
      }
      await page.getByText("Reproduce this plot").click();
      await expect(page.getByText("Synthetic · gallery-" + slug)).toBeVisible();
      await expect(page.getByRole("link", { name: `${slug}.json` })).toHaveAttribute(
        "href",
        `${slug}.json`,
      );
      continue;
    }
    await expect(page.locator("canvas")).toHaveCount(1);
    await expect(page.locator("canvas")).toBeInViewport({ ratio: 1 });
    const output = page.locator(".sheet>output");
    await expect(output).toContainText(/ready.*(pixi-webgl|canvas2d)/);
    if (slug === "parallel") {
      await page.getByRole("button", { name: "Select reverse" }).press("Enter");
      await expect(output).toContainText("Selected: inversion");
    } else if (view === "Microsynteny") {
      await expect(output).toContainText("7 ribbons");
      await page.getByRole("button", { name: "Select D" }).press("Enter");
      await expect(output).toContainText("Selected: D");
      await page.getByRole("button", { name: "Zoom in", exact: true }).press("Enter");
      await expect(output).toContainText("1.5×");
    } else {
      const box = await page.locator("canvas").boundingBox();
      expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(32);
      await expect(output).toContainText("140 pairs");
      await page.getByRole("button", { name: "Isolate reverse" }).press("Enter");
      await expect(output).toContainText("25 pairs");
      for (const [label, value] of [
        ["X start", 4_020_000],
        ["X end", 4_060_000],
        ["Y start", 4_940_000],
        ["Y end", 4_980_000],
      ])
        await page.getByLabel(label, { exact: true }).fill(String(value));
      await page.getByRole("button", { name: "Apply bounds" }).press("Enter");
      await expect(output).toContainText("2 pairs: reverse-1, reverse-2");
      await expect(output).toContainText("X [4020000,4060000] · Y [4940000,4980000]");
      await page.getByRole("button", { name: "Reset zoom" }).press("Enter");
      await expect(output).toContainText("140 pairs");
    }
    const svg = await downloadPlot(page, page, slug, "SVG");
    if (view === "Dotplot") {
      expect(svg.match(/data-orientation="reverse"/g)).toHaveLength(25);
      expect(svg.match(/data-orientation="forward"/g)).toHaveLength(115);
    }
    await downloadPlot(page, page, slug, "PNG");
    await page.getByText("Reproduce this plot").click();
    await expect(page.getByText("Synthetic · gallery-" + slug)).toBeVisible();
    await expect(page.getByRole("link", { name: `${slug}.json` })).toHaveAttribute(
      "href",
      `${slug}.json`,
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize().width,
    );
  }
});

test("invalid plot data reports the affected file and leaves navigation usable", async ({
  page,
}) => {
  await page.route("**/parallel.json", (route) => route.fulfill({ json: {} }));
  await page.goto(home + "circular.html");
  await expect(page.getByRole("alert")).toContainText(/parallel.json.*Reload to retry/);
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save SVG" })).toHaveCount(0);
  await page.getByRole("main").getByRole("link", { name: "Dotplot" }).press("Enter");
  await expect(page.locator("output")).toContainText("140 pairs");
});

test.beforeEach(async ({ page, baseURL }) => {
  const errors = [];
  page.on("console", (entry) => {
    if (entry.type() === "error") errors.push(entry.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    if (!request.url().startsWith(baseURL) && /^https?:/.test(request.url()))
      errors.push(request.url());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) errors.push(response.url());
  });
  page.errors = errors;
});

test.afterEach(async ({ page }) => {
  expect(page.errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    page.viewportSize().width,
  );
});

test("home and gallery present four destinations starting with one live Parallel plot", async ({
  page,
}) => {
  await page.goto(home);
  const modules = ["Macrosynteny", "Microsynteny", "Linked plots", "Dotplot"];
  await page.getByRole("link", { name: "Read the docs" }).press("Enter");
  await expect(page).toHaveURL(home + "choose-a-plot.html");
  await expect(page.getByRole("table").getByRole("link")).toHaveText(modules);
  await page.getByText("Explore live examples").press("Enter");
  await expect(page).toHaveURL(home + "gallery.html");
  const nav = page.getByRole("navigation", { name: "Gallery examples" });
  await expect(nav.getByRole("link")).toHaveText(modules);
  await expect(nav.locator("[aria-current]")).toHaveText("Macrosynteny");
  await expect(page.getByRole("button", { name: /open example|close example/i })).toHaveCount(0);
  await expect(page.locator("canvas")).toHaveCount(1);
  await expect(page.locator("output")).toContainText(/ready.*(pixi-webgl|canvas2d)/);
  await expect(page.locator("canvas")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Select reverse" }).press("Enter");
  await expect(page.locator("output")).toContainText("Selected: inversion");
  await page.getByRole("button", { name: "Clear selection" }).press("Enter");
  await expect(page.locator("output")).toContainText("Selected: none");
  await page.getByText("Reproduce this plot").click();
  await expect(page.getByRole("link", { name: "parallel.json" })).toBeVisible();
});

for (const example of ["browser", "gallery", "linked"]) {
  test(`${example}: a delayed load cannot reclaim a restored page`, async ({ page }) => {
    if (example !== "gallery") await page.goto(`${home}${example}.html`);
    else {
      await page.goto(home);
      await page.getByText("Explore live examples").press("Enter");
    }
    const ready = page.locator("output").first();
    const state = { browser: "Retained", gallery: "Selected: none", linked: "Selected: inversion" }[
      example
    ];
    const count = example === "linked" ? 3 : 1;
    await expect(ready).toContainText(state);
    const hide = () =>
      page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    const show = () =>
      page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await hide();
    await expect(page.locator("canvas")).toHaveCount(0);
    // Hold the next two responses until a third restore is fully interactive.
    await page.evaluate(async (file) => {
      const fetchNow = window.fetch.bind(window);
      const comparison = await (await fetchNow(file)).json();
      const pending = [];
      window.fetch = (url, ...args) => {
        if (!String(url).endsWith(file) || pending.length === 2) return fetchNow(url, ...args);
        return new Promise((resolve, reject) => pending.push({ resolve, reject }));
      };
      window.finishOldLoads = () => {
        pending[0].resolve(Response.json(comparison));
        pending[1].reject(new Error("outdated request"));
      };
    }, { browser: "mixed-orientations.json", gallery: "parallel.json", linked: "linked.json" }[example]);
    await show();
    await hide();
    await show();
    await hide();
    await show();
    await expect(page.locator("canvas")).toHaveCount(count);
    await expect(ready).toContainText(state);
    await page.evaluate(() => window.finishOldLoads());
    if (example === "linked") {
      await expect(page.locator("#problem")).toBeEmpty();
      await page.getByRole("button", { name: "Brush middle" }).click();
      await expect(page.locator("output").last()).toContainText("14 genes · 12 ribbons");
      await expect(page.getByRole("button", { name: "Save SVG" })).toHaveCount(3);
    } else if (example === "gallery") {
      await expect(page.locator("#problem")).toBeEmpty();
      await page.getByRole("button", { name: "Select reverse" }).click();
      await expect(ready).toContainText("Selected: inversion");
    } else {
      await page.getByRole("button", { name: "Retry with hex" }).click();
      await expect(ready).toContainText("Applied #2962aa");
      await expect(page.locator("#error")).toBeEmpty();
    }
    await expect(page.locator("canvas")).toHaveCount(count);
    await hide();
    await expect(page.locator("canvas")).toHaveCount(0);
  });
}

test("root, guide and every downloadable HTML page resolve the same SVG favicon", async ({
  page,
  baseURL,
}) => {
  const icon = `${baseURL}${home}mark.svg?ribbon2`;
  const response = await page.request.get(icon);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/svg+xml");
  const files = readdirSync(join("docs/site/dist", base), { recursive: true });
  for (const file of files.filter((f) => f.endsWith(".html"))) {
    // Inspect the root before its immediate redirect.
    const html = await (await page.request.get(file)).text();
    const icons = await page.evaluate(
      ({ html, url }) => {
        const doc = new DOMParser().parseFromString(html, "text/html");
        return [...doc.querySelectorAll('link[rel="icon"]')].map(
          (link) => new URL(link.getAttribute("href"), url).href,
        );
      },
      { html, url: baseURL + file },
    );
    expect(icons, file).toEqual([icon]);
  }
});

test("Project Pages opens the versioned research guide with skip navigation", async ({ page }) => {
  await page.goto("./");
  await expect(page).toHaveURL(home);
  await expect(page.getByRole("banner").getByText(`v${version}`, { exact: true })).toBeVisible();
  const brand = page.getByRole("banner").getByRole("link", { name: "SynVista" });
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute("href", /\.svg\?ribbon2$/);
  await expect(brand.locator("img")).toHaveAttribute("src", await icon.getAttribute("href"));
  expect(await brand.locator("img").evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});
