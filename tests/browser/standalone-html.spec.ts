import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test, type Page } from "@playwright/test";
import { EXIT_OK, runCli } from "@axonflux/synvista-cli";
import { convertMcscan } from "@axonflux/synvista-mcscan";

function makeSampleDatasetJson(): string {
  const queryBed = [
    "qChr1\t0\t100\tq1\t0\t+",
    "qChr1\t100\t200\tq2\t0\t+",
    "qChr1\t200\t300\tq3\t0\t-",
    "qChr2\t50\t150\tq4\t0\t+",
    "qChr2\t200\t300\tq5\t0\t-",
  ].join("\n");
  const subjectBed = [
    "sChr1\t0\t100\ts1\t0\t+",
    "sChr1\t100\t200\ts2\t0\t+",
    "sChr1\t200\t300\ts3\t0\t-",
    "sChr2\t10\t110\ts4\t0\t+",
    "sChr2\t150\t250\ts5\t0\t+",
  ].join("\n");
  const seed = [
    "###",
    "q1\ts1\t100",
    "q2\ts2\t80",
    "q3\ts3\t60",
    "###",
    "q4\ts5\t55",
    "q5\ts4\t45",
  ].join("\n");
  const res = convertMcscan({
    datasetId: "standalone-html-e2e",
    query: { bed: queryBed, assemblyId: "asmQ", annotationSetId: "annQ" },
    subject: { bed: subjectBed, assemblyId: "asmS", annotationSetId: "annS" },
    seed,
    scoreDefinition: { id: "bitscore", direction: "higher" },
  });
  if (!res.ok) {
    throw new Error(`Sample dataset conversion failed: ${JSON.stringify(res.diagnostics)}`);
  }
  return JSON.stringify(res.dataset);
}

async function renderHtmlFile(args: readonly string[], datasetPath: string, outPath: string) {
  let stdout = "";
  let stderr = "";
  const code = await runCli([...args, datasetPath, "--out", outPath], {
    stdout: {
      write(chunk: string) {
        stdout += chunk;
        return true;
      },
    },
    stderr: {
      write(chunk: string) {
        stderr += chunk;
        return true;
      },
    },
  });
  expect(code, `CLI stderr: ${stderr}`).toBe(EXIT_OK);
  expect(stderr).toBe("");
  const receipt = JSON.parse(stdout) as { ok: boolean; format: string; path: string };
  expect(receipt.ok).toBe(true);
  expect(receipt.format).toBe("html");
  expect(receipt.path).toBe(outPath);
}

function attachGuards(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const externalRequests: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text());
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("request", (req) => {
    const url = req.url();
    if (!url.startsWith("file:") && !url.startsWith("blob:") && !url.startsWith("data:")) {
      externalRequests.push(url);
    }
  });

  return { consoleErrors, pageErrors, externalRequests };
}

test.describe("Standalone interactive HTML via file://", () => {
  let workDir = "";
  let datasetPath = "";
  let parallelHtmlPath = "";
  let dotplotHtmlPath = "";
  let linkedHtmlPath = "";

  test.beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "synvista-standalone-e2e-"));
    datasetPath = join(workDir, "dataset.json");
    await writeFile(datasetPath, makeSampleDatasetJson(), "utf8");

    parallelHtmlPath = join(workDir, "parallel.html");
    dotplotHtmlPath = join(workDir, "dotplot.html");
    linkedHtmlPath = join(workDir, "linked.html");

    await renderHtmlFile(
      ["render", "parallel", "--format", "html", "--width", "900", "--height", "440"],
      datasetPath,
      parallelHtmlPath,
    );
    await renderHtmlFile(
      ["render", "dotplot", "--format", "html", "--width", "700", "--height", "520"],
      datasetPath,
      dotplotHtmlPath,
    );
    await renderHtmlFile(["render", "linked", "--width", "1000"], datasetPath, linkedHtmlPath);
  });

  test.afterAll(async () => {
    if (workDir) {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  test("parallel opens offline via file://, switches Parallel<->Circular, and exports valid SVG", async ({
    page,
  }) => {
    const guards = attachGuards(page);
    await page.goto(pathToFileURL(parallelHtmlPath).href);

    const canvas = page.locator("#synvista-chart-main canvas").first();
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);
    await expect(page.locator("#synvista-alert")).toBeHidden();

    // Switch Parallel -> Circular
    const circularBtn = page.locator('button[data-action="layout"][data-layout="circular"]');
    const parallelBtn = page.locator('button[data-action="layout"][data-layout="parallel"]');
    await circularBtn.click();
    await expect(circularBtn).toHaveAttribute("aria-pressed", "true");
    await expect(parallelBtn).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#synvista-chart-main canvas").first()).toBeVisible({
      timeout: 15_000,
    });
    const circularBox = await page.locator("#synvista-chart-main canvas").first().boundingBox();
    expect(circularBox).not.toBeNull();
    expect(circularBox!.width).toBeGreaterThan(0);
    expect(circularBox!.height).toBeGreaterThan(0);

    // Switch back Circular -> Parallel
    await parallelBtn.click();
    await expect(parallelBtn).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#synvista-chart-main canvas").first()).toBeVisible({
      timeout: 15_000,
    });

    // Save SVG triggers a valid <svg> download
    const downloadPromise = page.waitForEvent("download");
    await page.locator('button[data-action="export-svg"][data-panel="main"]').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.svg$/);
    const savedPath = await download.path();
    expect(savedPath).not.toBeNull();
    const svg = await readFile(savedPath!, "utf8");
    expect(svg.trimStart().startsWith("<svg")).toBe(true);
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);

    await expect(page.locator("#synvista-alert")).toBeHidden();
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
    expect(guards.externalRequests).toEqual([]);
  });

  test("dotplot opens offline via file://, renders canvas, and exports valid SVG", async ({
    page,
  }) => {
    const guards = attachGuards(page);
    await page.goto(pathToFileURL(dotplotHtmlPath).href);

    const canvas = page.locator("#synvista-chart-main canvas").first();
    await expect(canvas).toBeVisible({ timeout: 15_000 });
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.width).toBeGreaterThan(0);
    expect(box!.height).toBeGreaterThan(0);

    const downloadPromise = page.waitForEvent("download");
    await page.locator('button[data-action="export-svg"][data-panel="main"]').click();
    const download = await downloadPromise;
    const savedPath = await download.path();
    expect(savedPath).not.toBeNull();
    const svg = await readFile(savedPath!, "utf8");
    expect(svg.trimStart().startsWith("<svg")).toBe(true);
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);

    await expect(page.locator("#synvista-alert")).toBeHidden();
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
    expect(guards.externalRequests).toEqual([]);
  });

  test("linked opens offline via file://, mounts 3 synchronized canvases, and exports valid SVG", async ({
    page,
  }) => {
    const guards = attachGuards(page);
    await page.goto(pathToFileURL(linkedHtmlPath).href);

    const canvases = page.locator(".plot canvas");
    await expect(canvases).toHaveCount(3, { timeout: 15_000 });
    for (let i = 0; i < 3; i++) {
      const box = await canvases.nth(i).boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThan(0);
      expect(box!.height).toBeGreaterThan(0);
    }

    // Switch density metric to Anchor pairs and click Clear brush without errors
    const anchorBtn = page.locator('button[data-action="metric"][data-metric="anchor-count"]');
    await anchorBtn.click();
    await expect(anchorBtn).toHaveAttribute("aria-pressed", "true");
    await page.locator('button[data-action="clear-brush"]').click();

    // Save SVG on macro panel triggers a valid <svg> download
    const downloadPromise = page.waitForEvent("download");
    await page.locator('button[data-action="export-svg"][data-panel="macro"]').click();
    const download = await downloadPromise;
    const savedPath = await download.path();
    expect(savedPath).not.toBeNull();
    const svg = await readFile(savedPath!, "utf8");
    expect(svg.trimStart().startsWith("<svg")).toBe(true);
    expect(svg.trimEnd().endsWith("</svg>")).toBe(true);

    await expect(page.locator("#synvista-alert")).toBeHidden();
    expect(guards.consoleErrors).toEqual([]);
    expect(guards.pageErrors).toEqual([]);
    expect(guards.externalRequests).toEqual([]);
  });
});
