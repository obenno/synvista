import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { base, version } from "../../docs/site/paths.mjs";
const home = `v${version}/`;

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
  for (const file of files.filter((file) => file.endsWith(".html") && file !== "starter.html")) {
    await page.goto(home + file, { waitUntil: "networkidle" });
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
    const file = name || "index.html";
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
  await expect(page.locator(".plot")).toContainText(`${data.anchorPairs.length} anchors`);
});

test("density exports one continuous heatmap band and the current brush", async ({ page }) => {
  await page.goto(home + "density.html");
  const output = page.locator(".sheet>output");
  await expect(output).toContainText("Brush: none");
  const { x, y, width, height } = await page.locator("canvas").boundingBox();
  await page.mouse.move(x + width / 4, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.up();
  await expect(output).toContainText("Brush: [");
  const control = page.getByRole("group", { name: /brush controls/i });
  await control.press("Escape");
  await expect(output).toContainText("Brush: none");
  await page.getByRole("button", { name: "Brush gap" }).click();
  await control.press("Shift+ArrowRight");
  await expect(output).toContainText("[2000000,2748000)");

  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save SVG" }).click();
  const download = await pending;
  const svg = await readFile(await download.path(), "utf8");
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
  expect(bins[0].height).toBeGreaterThan(0);
  for (const [i, bin] of bins.entries()) {
    expect(bin.width).toBeGreaterThan(0);
    expect(bin.y).toBe(bins[0].y);
    expect(bin.height).toBe(bins[0].height);
    if (i) expect(bin.x).toBeCloseTo(bins[i - 1].x + bins[i - 1].width);
  }
  expect(brush).toBe("Brush [2000000,2748000) bp");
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

test("all five views support keyboard exploration and genuine SVG and PNG downloads", async ({
  page,
}) => {
  test.setTimeout(60000);
  await page.goto(home + "gallery.html");
  for (const view of ["Parallel", "Circular", "Density", "Microsynteny", "Dotplot"]) {
    await page.getByRole("link", { name: view, exact: true }).press("Enter");
    const slug = view === "Microsynteny" ? "micro" : view.toLowerCase();
    await expect(page).toHaveURL(home + `${slug}.html`);
    await expect(page.getByRole("heading", { name: view, level: 1 })).toBeVisible();
    await expect(page.getByText("Synthetic · gallery-" + slug)).toBeVisible();
    await expect(page.getByRole("link", { name: `${slug}.json` })).toHaveAttribute(
      "href",
      `${slug}.json`,
    );
    await expect(page.locator("canvas")).toHaveCount(1);
    await expect(page.locator("canvas")).toBeInViewport({ ratio: 1 });
    const output = page.locator(".sheet>output");
    await expect(output).toContainText(/ready.*(pixi-webgl|canvas2d)/);
    if (view === "Parallel") {
      await page.getByRole("button", { name: "Select reverse" }).press("Enter");
      await expect(output).toContainText("Selected: inversion");
    } else if (view === "Circular") {
      await expect(output).toContainText("Selected: none");
      await page.getByRole("button", { name: "Trace Q1 → S2" }).press("Enter");
      await expect(output).toContainText("Selected: Q1-S2");
    } else if (view === "Density") {
      await expect(output).toContainText("48 bins · peak 18");
      await page.getByRole("button", { name: "Brush gap" }).press("Enter");
      await expect(output).toContainText("[2000000,2700000)");
    } else if (view === "Microsynteny") {
      await expect(output).toContainText("7 ribbons");
      await page.getByRole("button", { name: "Select D" }).press("Enter");
      await expect(output).toContainText("Selected: D");
      await page.getByRole("button", { name: "Zoom in", exact: true }).press("Enter");
      await expect(output).toContainText("1.5×");
    } else {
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
    for (const format of ["SVG", "PNG"]) {
      const pending = page.waitForEvent("download");
      await page.getByRole("button", { name: `Save ${format}` }).click();
      const download = await pending;
      expect(download.suggestedFilename()).toBe(`${slug}.${format.toLowerCase()}`);
      const bytes = await readFile(await download.path());
      if (format === "SVG") {
        const svg = bytes.toString();
        expect(svg).toMatch(/<svg[\s\S]*<\/svg>/);
        if (view === "Dotplot") {
          expect(svg.match(/data-orientation="reverse"/g)).toHaveLength(25);
          expect(svg.match(/data-orientation="forward"/g)).toHaveLength(115);
        }
      } else expect(bytes.toString("hex", 0, 8)).toBe("89504e470d0a1a0a");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize().width,
    );
  }
});

test("invalid plot data reports the affected file and leaves navigation usable", async ({
  page,
}) => {
  await page.route("**/circular.json", (route) => route.fulfill({ json: {} }));
  await page.goto(home + "circular.html");
  await expect(page.getByRole("alert")).toContainText(/circular.json.*Reload to retry/);
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Save SVG" })).toHaveCount(0);
  await page.getByRole("link", { name: "Dotplot" }).press("Enter");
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

test("gallery opens directly on one interactive Parallel plot with five destinations", async ({
  page,
}) => {
  await page.goto(home);
  await page.getByText("Explore live examples").press("Enter");
  await expect(page).toHaveURL(home + "gallery.html");
  const nav = page.getByRole("navigation", { name: "Gallery examples" });
  await expect(nav.getByRole("link")).toHaveText([
    "Parallel",
    "Circular",
    "Density",
    "Microsynteny",
    "Dotplot",
  ]);
  await expect(nav.locator("[aria-current]")).toHaveText("Parallel");
  await expect(page.getByRole("button", { name: /open example|close example/i })).toHaveCount(0);
  await expect(page.locator("canvas")).toHaveCount(1);
  await expect(page.locator("output")).toContainText(/ready.*(pixi-webgl|canvas2d)/);
  await expect(page.locator("canvas")).toBeInViewport({ ratio: 1 });
  await page.getByRole("button", { name: "Select reverse" }).press("Enter");
  await expect(page.locator("output")).toContainText("Selected: inversion");
  await page.getByRole("button", { name: "Clear selection" }).press("Enter");
  await expect(page.locator("output")).toContainText("Selected: none");
  await expect(page.getByRole("link", { name: "parallel.json" })).toBeVisible();
});

for (const example of ["browser", "gallery"]) {
  test(`${example}: a delayed load cannot reclaim a restored page`, async ({ page }) => {
    if (example === "browser") await page.goto(home + "browser.html");
    else {
      await page.goto(home);
      await page.getByText("Explore live examples").press("Enter");
    }
    const ready = page.locator("output");
    const state = example === "browser" ? "Retained" : "Selected: none";
    await expect(ready).toContainText(state);
    const hide = () =>
      page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    const show = () =>
      page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await hide();
    await expect(page.locator("canvas")).toHaveCount(0);
    // Hold the next two responses until a third restore is fully interactive.
    await page.evaluate(
      async (file) => {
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
      },
      example === "browser" ? "comparison.json" : "parallel.json",
    );
    await show();
    await hide();
    await show();
    await hide();
    await show();
    await expect(page.locator("canvas")).toHaveCount(1);
    await expect(ready).toContainText(state);
    await page.evaluate(() => window.finishOldLoads());
    if (example === "gallery") {
      await expect(page.locator("#problem")).toBeEmpty();
      await page.getByRole("button", { name: "Select reverse" }).click();
      await expect(ready).toContainText("Selected: inversion");
    } else {
      await page.getByRole("button", { name: "Retry with hex" }).click();
      await expect(ready).toContainText("Applied #2962aa");
      await expect(page.locator("#error")).toBeEmpty();
    }
    await expect(page.locator("canvas")).toHaveCount(1);
    await hide();
    await expect(page.locator("canvas")).toHaveCount(0);
  });
}

test("root, guide and every downloadable HTML page resolve the same SVG favicon", async ({
  page,
  baseURL,
}) => {
  const icon = `${baseURL}${home}mark.svg`;
  const response = await page.request.get(icon);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toContain("image/svg+xml");
  const files = readdirSync(join("docs/site/dist", base), { recursive: true });
  for (const file of files.filter((f) => f.endsWith(".html"))) {
    // Inspect the root before its immediate redirect. The starter is TypeScript source for Vite.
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
  await expect(page.getByRole("banner")).toContainText(`Preview ${version}`);
  const brand = page.getByRole("banner").getByRole("link", { name: "SynVista" });
  const icon = page.locator('link[rel="icon"]');
  await expect(icon).toHaveAttribute("href", /\.svg$/);
  await expect(brand.locator("img")).toHaveAttribute("src", await icon.getAttribute("href"));
  expect(await brand.locator("img").evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});
