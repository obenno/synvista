import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { version } from "../../docs/site/consumer.mjs";
const home = `v${version}/`;

test("all published links, fragments, assets and API headings resolve under the project base", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60000);
  const dist = join("docs/site/dist/synvista", home);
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

test("reader can trace the comparison, explain excluded endpoints and reproduce a plate", async ({
  page,
}) => {
  await page.goto(home);
  await expect(page.getByRole("img", { name: /reverse/ })).toBeVisible();
  await page.getByText("Start the field guide", { exact: false }).press("Enter");
  await expect(page.getByRole("row", { name: /Declared.*8.*11/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /Contained.*7.*10/ })).toBeVisible();
  await page.getByRole("link", { name: "CLI pipeline" }).press("Enter");
  await expect(page).toHaveURL(home + "quick-starts.html#cli");
  await expect(page.getByText("synvista validate -", { exact: false })).toBeVisible();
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
    await expect(page.locator("canvas")).toHaveCount(1);
    const output = page.locator(".sheet>output");
    if (view === "Parallel" || view === "Circular") {
      await page.getByRole("button", { name: "Select reverse" }).press("Enter");
      await expect(output).toContainText("syn-block-reverse");
    } else if (view === "Density") {
      await page.getByRole("button", { name: "Brush reverse span" }).press("Enter");
      await expect(output).toContainText("[560,1080)");
    } else if (view === "Microsynteny") {
      await page.getByRole("button", { name: "Zoom in", exact: true }).press("Enter");
      await expect(output).toContainText("1.5×");
    } else {
      for (const [label, value] of [
        ["X start", 588],
        ["X end", 1030],
        ["Y start", 580],
        ["Y end", 1462],
      ])
        await page.getByLabel(label, { exact: true }).fill(String(value));
      await page.getByRole("button", { name: "Apply bounds" }).press("Enter");
      await expect(output).toContainText("2 pairs: pair-rev-1, pair-rev-2");
      await expect(output).toContainText("X [588,1030] · Y [580,1462]");
      await page.getByRole("button", { name: "Reset zoom" }).first().press("Enter");
      await expect(output).toContainText("5 pairs");
    }
    for (const format of ["SVG", "PNG"]) {
      const pending = page.waitForEvent("download");
      await page.getByRole("button", { name: `Save ${format}` }).click();
      const bytes = await readFile(await (await pending).path());
      if (format === "SVG") expect(bytes.toString()).toMatch(/<svg[\s\S]*<\/svg>/);
      else expect(bytes.toString("hex", 0, 8)).toBe("89504e470d0a1a0a");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
      page.viewportSize().width,
    );
  }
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

test("reverse block links to both tracks, can be cleared and unmounted", async ({ page }) => {
  await page.goto(home);
  await page.getByText("Explore live examples").press("Enter");
  await expect(page.locator("canvas")).toHaveCount(3);
  await page.getByRole("button", { name: "Select reverse" }).press("Enter");
  await expect(page.getByText("Brush: [560,1080) bp")).toBeVisible();
  await expect(page.getByText(/QChr1 \[560,1080\).*SChr1 \[820,1360\).*2 ribbons/)).toBeVisible();
  await page
    .getByRole("region", { name: "Parallel" })
    .getByRole("button", { name: "Clear selection" })
    .press("Enter");
  await expect(page.getByText("Brush: none ·")).toBeVisible();
  await page.getByRole("button", { name: "Close example" }).press("Enter");
  await expect(page.locator("canvas")).toHaveCount(0);
  await page.getByRole("button", { name: "Open example" }).press("Enter");
  await expect(page.locator("canvas")).toHaveCount(3);
});

for (const [example, count] of [
  ["browser", 1],
  ["linked", 3],
]) {
  test(`${example}: a delayed load cannot reclaim a restored page`, async ({ page }) => {
    if (example === "browser") await page.goto(home + "browser.html");
    else {
      await page.goto(home);
      await page.getByText("Explore live examples").press("Enter");
    }
    const ready = example === "browser" ? page.locator("#result") : page.locator("#toggle");
    await expect(ready).toContainText(example === "browser" ? "Retained" : "Close example");
    const hide = () =>
      page.evaluate(() => dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })));
    const show = () =>
      page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await hide();
    await expect(page.locator("canvas")).toHaveCount(0);
    // Hold the next two responses until a third restore is fully interactive.
    await page.evaluate(async () => {
      const fetchNow = window.fetch.bind(window);
      const comparison = await (await fetchNow("comparison.json")).json();
      const pending = [];
      window.fetch = (url, ...args) => {
        if (!String(url).endsWith("comparison.json") || pending.length === 2)
          return fetchNow(url, ...args);
        return new Promise((resolve, reject) => pending.push({ resolve, reject }));
      };
      window.finishOldLoads = () => {
        pending[0].resolve(Response.json(comparison));
        pending[1].reject(new Error("outdated request"));
      };
    });
    await show();
    await hide();
    await show();
    await hide();
    await show();
    await expect(page.locator("canvas")).toHaveCount(count);
    await expect(ready).toContainText(example === "browser" ? "Retained" : "Close example");
    await page.evaluate(() => window.finishOldLoads());
    if (example === "linked") {
      await expect(page.locator("#problem")).toBeEmpty();
      await page.getByRole("button", { name: "Select reverse" }).click();
      await expect(page.getByText("Brush: [560,1080) bp")).toBeVisible();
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

test("Project Pages opens the versioned research guide with skip navigation", async ({ page }) => {
  await page.goto("./");
  await expect(page).toHaveURL(home);
  await expect(page.getByRole("banner")).toContainText(`Preview ${version}`);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});
