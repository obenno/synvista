import { expect, test, type Page } from "@playwright/test";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const THIS_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(THIS_DIR, "../..");
const R_PKG_DIR = join(REPO_ROOT, "r");
const R_ARCHIVE = process.env.SYNVISTA_R_ARCHIVE;
const APP_DIR = THIS_DIR;

interface RLauncher {
  readonly command: string;
  readonly prefixArgs: readonly string[];
  readonly label: string;
}

function canExecute(command: string, args: readonly string[]): boolean {
  try {
    execFileSync(command, args, { cwd: REPO_ROOT, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

function detectRLauncher(): RLauncher {
  const override = process.env.SYNVISTA_RSCRIPT?.trim();
  if (override) {
    return { command: override, prefixArgs: [], label: `SYNVISTA_RSCRIPT (${override})` };
  }
  if (
    canExecute("Rscript", [
      "-e",
      'quit(status = if (requireNamespace("shiny", quietly = TRUE) && requireNamespace("htmlwidgets", quietly = TRUE) && requireNamespace("pkgload", quietly = TRUE)) 0L else 1L)',
    ])
  ) {
    return { command: "Rscript", prefixArgs: [], label: "Rscript on PATH" };
  }
  const rPixiManifest = join(R_PKG_DIR, "pixi.toml");
  if (canExecute("pixi", ["run", "--manifest-path", rPixiManifest, "Rscript", "--version"])) {
    return {
      command: "pixi",
      prefixArgs: ["run", "--manifest-path", rPixiManifest, "Rscript"],
      label: "pixi run --manifest-path r/pixi.toml Rscript",
    };
  }
  throw new Error(
    "Unable to find an Rscript launcher. Set SYNVISTA_RSCRIPT, install Rscript on PATH, or install pixi for r/pixi.toml.",
  );
}

async function allocateFreePort(): Promise<number> {
  return new Promise((resolvePort, rejectPort) => {
    const srv = createServer();
    srv.unref();
    srv.once("error", rejectPort);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => rejectPort(new Error("Failed to allocate ephemeral TCP port")));
        return;
      }
      const { port } = addr;
      srv.close((closeErr) => {
        if (closeErr) rejectPort(closeErr);
        else resolvePort(port);
      });
    });
  });
}

async function waitForHttpReady(
  url: string,
  child: ChildProcess,
  getLogs: () => string,
  timeoutMs = 30_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Shiny server exited early (code=${child.exitCode}). Logs:\n${getLogs()}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) {
        return;
      }
    } catch {
      // Server still starting up.
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for Shiny server at ${url}. Logs:\n${getLogs()}`);
}

async function stopProcessTree(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.killed) {
    return;
  }
  const pid = child.pid;
  const sendSignal = (signal: NodeJS.Signals): void => {
    if (pid === undefined) return;
    try {
      if (process.platform !== "win32") {
        process.kill(-pid, signal);
      } else {
        child.kill(signal);
      }
    } catch {
      try {
        child.kill(signal);
      } catch {
        // Process already terminated.
      }
    }
  };

  const exited = new Promise<void>((resolveExit) => {
    child.once("exit", () => resolveExit());
  });
  sendSignal("SIGTERM");
  await Promise.race([exited, new Promise((r) => setTimeout(r, 5_000))]);
  if (child.exitCode === null) {
    sendSignal("SIGKILL");
    await Promise.race([exited, new Promise((r) => setTimeout(r, 2_000))]);
  }
}

interface ShinyServerHandle {
  readonly url: string;
  readonly stop: () => Promise<void>;
}

async function startShinyFixtureServer(): Promise<ShinyServerHandle> {
  const launcher = detectRLauncher();
  const tempLib = await mkdtemp(join(tmpdir(), "synvista-shiny-e2e-lib-"));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    R_LIBS_USER: process.env.R_LIBS_USER
      ? `${tempLib}${delimiter}${process.env.R_LIBS_USER}`
      : tempLib,
  };

  try {
    // With an explicit archive, never fall back to a source install.
    const source = R_ARCHIVE === undefined ? R_PKG_DIR : resolve(R_ARCHIVE);
    const installExpr = [
      `lib <- ${JSON.stringify(tempLib)}`,
      `pkg <- ${JSON.stringify(source)}`,
      ...(R_ARCHIVE === undefined ? [] : ["stopifnot(file.exists(pkg), !dir.exists(pkg))"]),
      `rc <- system2(file.path(R.home("bin"), "R"), c("CMD", "INSTALL", "--no-multiarch", shQuote(paste0("--library=", lib)), shQuote(pkg)))`,
      `if (!identical(rc, 0L)) quit(status = if (is.numeric(rc) && rc != 0L) rc else 1L)`,
      `stopifnot(dir.exists(file.path(lib, "synvista")))`,
    ].join("; ");

    execFileSync(launcher.command, [...launcher.prefixArgs, "-e", installExpr], {
      cwd: REPO_ROOT,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

    const port = await allocateFreePort();
    const runExpr = [
      `.libPaths(c(${JSON.stringify(tempLib)}, .libPaths()))`,
      `stopifnot(identical(normalizePath(find.package("synvista")), normalizePath(file.path(${JSON.stringify(tempLib)}, "synvista"))))`,
      `options(shiny.launch.browser = FALSE)`,
      `shiny::runApp(${JSON.stringify(APP_DIR)}, host = "127.0.0.1", port = ${port}L, launch.browser = FALSE)`,
    ].join("; ");

    const logs: string[] = [];
    const child = spawn(launcher.command, [...launcher.prefixArgs, "-e", runExpr], {
      cwd: REPO_ROOT,
      env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));
    child.stderr?.on("data", (chunk: Buffer) => logs.push(chunk.toString("utf8")));

    const url = `http://127.0.0.1:${port}/`;
    try {
      await waitForHttpReady(url, child, () => logs.join(""), 30_000);
    } catch (err) {
      await stopProcessTree(child);
      throw new Error(`Failed starting Shiny (${launcher.label}): ${String(err)}`);
    }

    return {
      url,
      stop: async () => {
        await stopProcessTree(child);
        await rm(tempLib, { recursive: true, force: true }).catch(() => {});
      },
    };
  } catch (err) {
    await rm(tempLib, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

async function waitForJsonOutput<T extends Record<string, unknown>>(
  page: Page,
  outputId: string,
  predicate: (parsed: T) => boolean,
  timeout = 15_000,
): Promise<T> {
  const handle = await page.waitForFunction(
    ({ id }) => {
      const el = document.getElementById(id);
      if (!el) return null;
      const text = (el.textContent ?? "").trim();
      if (!text || text === "null") return null;
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    },
    { id: outputId },
    { timeout },
  );
  void handle;

  const deadline = Date.now() + timeout;
  let lastParsed: unknown = null;
  while (Date.now() < deadline) {
    const raw = (await page.locator(`#${outputId}`).textContent())?.trim() ?? "";
    if (raw && raw !== "null") {
      try {
        const parsed = JSON.parse(raw) as T;
        lastParsed = parsed;
        if (predicate(parsed)) {
          return parsed;
        }
      } catch {
        // Ignore transient partial update.
      }
    }
    await page.waitForTimeout(75);
  }
  throw new Error(
    `Timed out waiting for #${outputId} condition. Last value: ${JSON.stringify(lastParsed)}`,
  );
}

let shinyServer: ShinyServerHandle | null = null;

test.beforeAll(async () => {
  shinyServer = await startShinyFixtureServer();
});

test.afterAll(async () => {
  if (shinyServer) {
    await shinyServer.stop();
    shinyServer = null;
  }
});

function microSequence(page: Page) {
  return page.evaluate(() => {
    const api = (
      window as Window & {
        SynVistaShiny?: {
          getWidget(id: string): import("@axonflux/synvista-shiny").SynvistaWidgetController | null;
        };
      }
    ).SynVistaShiny;
    const status = api?.getWidget("micro_plot")?.getStatus();
    return status && "queryRegion" in status ? status.queryRegion?.sequence.sequenceId : null;
  });
}

test.describe("Live Shiny Playwright E2E (r/ synvista package)", () => {
  test("wrong-view proxy reports to the targeted output, retaining the selection until a valid action", async ({
    page,
  }) => {
    if (!shinyServer) throw new Error("Shiny server was not initialized");
    await page.goto(shinyServer.url);
    await waitForJsonOutput(page, "out_parallel_status", (s) => s.state === "ready");
    await page.click("#btn_select_blk1");
    await waitForJsonOutput(page, "out_parallel_select", (s) => s.blockId === "blk-1");
    await page.click("#wrong_view");
    const alert = page.locator("#parallel_plot").getByRole("alert");
    await expect(alert).toContainText(/action.*resetZoom.*micro.*dotplot/i);
    const status = await waitForJsonOutput(page, "out_parallel_status", (s) => s.state === "error");
    expect(status).toMatchObject({
      outputId: "parallel_plot",
      view: "parallel",
      diagnostics: [{ code: "unsupported-action", path: ["action"] }],
    });
    await expect(page.locator("#parallel_plot select")).toHaveValue("blk-1");
    await page.click("#next_block");
    await waitForJsonOutput(page, "out_parallel_select", (s) => s.blockId === "blk-2");
    await waitForJsonOutput(page, "out_parallel_status", (s) => s.state === "ready");
    await expect(alert).toHaveCount(0);
    await expect.poll(() => microSequence(page)).toBe("Q2");
  });
  for (const size of [
    { width: 390, height: 844 },
    { width: 1440, height: 1000 },
  ]) {
    for (const backend of ["auto", "canvas"]) {
      test(`UX06: report rejection and retain linked selection on retry (${size.width}px, ${backend})`, async ({
        page,
      }) => {
        if (!shinyServer) throw new Error("Shiny server was not initialized");
        await page.setViewportSize(size);
        await page.goto(shinyServer.url + (backend === "canvas" ? "?canvas" : ""));
        const initial = await waitForJsonOutput(
          page,
          "out_parallel_status",
          (s) => s.state === "ready",
        );
        expect(initial.requestedBackend).toBe(backend);
        if (backend === "canvas") expect(initial.activeBackend).toBe("canvas2d");
        await page.click("#btn_select_blk1");
        await waitForJsonOutput(page, "out_parallel_select", (s) => s.blockId === "blk-1");
        const alert = page.locator("#parallel_plot").getByRole("alert");
        for (const [button, reason, remedy] of [
          ["misplaced_color", "update-failed", /options\.options\.colors.*Use options\.colors/],
          ["bad_dataset", "invalid-dataset", /features\.0\.end.*start < end/],
          ["conflict", "update-failed", /dataset\.revision.*new revision/],
        ] as const) {
          await page.click(`#${button}`);
          await expect(alert).toContainText(remedy);
          await waitForJsonOutput(page, "out_parallel_status", (s) => s.reason === reason);
          await expect(page.locator("#parallel_plot select")).toHaveValue("blk-1");
        }
        await page.click("#bad_color");
        const failed = await waitForJsonOutput(
          page,
          "out_parallel_status",
          (s) =>
            s.reason === "update-failed" && JSON.stringify(s.diagnostics).includes("invalid-style"),
        );
        expect(failed.diagnostics).toMatchObject([
          { code: "invalid-style", path: ["colors", "forwardFill"] },
        ]);
        await expect(alert).toBeVisible();
        await expect(alert).toContainText(/colors\.forwardFill.*#RRGGBB/);
        await page.click("#retry_color");
        await waitForJsonOutput(
          page,
          "out_parallel_status",
          (s) =>
            s.reason === "update" && s.revision === initial.revision && s.width === initial.width,
        );
        await expect(alert).toHaveCount(0);
        await expect(page.locator("#parallel_plot select")).toHaveValue("blk-1");
        await page.click("#missing_block");
        await expect(alert).toContainText(/blockId.*missing.*Choose/);
        await waitForJsonOutput(
          page,
          "out_parallel_status",
          (s) => s.reason === "selectBlock-failed",
        );
        await expect(page.locator("#parallel_plot select")).toHaveValue("blk-1");
        await page.click("#next_block");
        await waitForJsonOutput(page, "out_parallel_select", (s) => s.blockId === "blk-2");
        await waitForJsonOutput(page, "out_parallel_status", (s) => s.state === "ready");
        await expect(alert).toHaveCount(0);
        await expect.poll(() => microSequence(page)).toBe("Q2");
      });
    }
  }
  test("UX06: retry a dotplot that exceeds its SVG limit as PNG", async ({ page }) => {
    if (!shinyServer) throw new Error("Shiny server was not initialized");
    await page.goto(shinyServer.url);
    await waitForJsonOutput(page, "out_dotplot_status", (s) => s.state === "ready");
    await page.click("#overflow");
    const overflow = page.locator("#dotplot_plot").getByRole("alert");
    await expect(overflow).toContainText(/points.*PNG/);
    const failedExport = await waitForJsonOutput(
      page,
      "out_dotplot_status",
      (s) => s.reason === "export-failed",
    );
    expect(failedExport.diagnostics).toMatchObject([{ code: "resource-limit" }]);
    const download = page.waitForEvent("download");
    await page.click("#btn_export_png");
    expect((await download).suggestedFilename()).toBe("e2e-dotplot.png");
    await waitForJsonOutput(page, "out_dotplot_status", (s) => s.reason === "export-png");
    await expect(overflow).toHaveCount(0);
  });
  test("reactive rebuilds propagate automatic revisions to linked views", async ({ page }) => {
    if (!shinyServer) throw new Error("Shiny server was not initialized");
    await page.goto(shinyServer.url, { waitUntil: "domcontentloaded" });
    const original = await waitForJsonOutput(
      page,
      "out_parallel_status",
      (s) => s.state === "ready",
    );
    expect(original.revision).toMatch(/^r:[0-9a-f]{64}$/);
    for (const view of ["density", "micro"]) {
      await waitForJsonOutput(page, `out_${view}_status`, (s) => s.revision === original.revision);
    }

    await page.click("#btn_refresh");
    const updated = await waitForJsonOutput(
      page,
      "out_parallel_status",
      (s) => s.state === "ready" && s.revision !== original.revision,
    );
    expect(updated.datasetId).toBe(original.datasetId);
    expect(updated.revision).toMatch(/^r:[0-9a-f]{64}$/);
    await page.click("#btn_select_blk1");
    const selection = await waitForJsonOutput(
      page,
      "out_parallel_select",
      (s) => s.blockId === "blk-1",
    );
    expect(selection.revision).toBe(updated.revision);
    for (const view of ["density", "micro"]) {
      await waitForJsonOutput(
        page,
        `out_${view}_status`,
        (s) => s.state === "ready" && s.revision === updated.revision,
      );
    }

    await page.click("#btn_refresh");
    await waitForJsonOutput(
      page,
      "out_parallel_status",
      (s) => s.state === "ready" && s.revision === original.revision,
    );
  });

  test("renders all 5 views, exercises columnar + canonical JSON transport, proxy commands, Shiny input round-trips, linking, and SVG/PNG export", async ({
    page,
  }) => {
    if (!shinyServer) {
      throw new Error("Shiny server was not initialized");
    }

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        consoleErrors.push(msg.text());
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.goto(shinyServer.url, { waitUntil: "domcontentloaded" });

    // 1. Wait for all 5 widgets to report ready status through Shiny server round-trips.
    const parallelStatus = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_parallel_status",
      (s) => s.state === "ready" && s.view === "parallel" && s.datasetId === "shiny-e2e-columnar",
    );
    const circularStatus = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_circular_status",
      (s) => s.state === "ready" && s.view === "circular" && s.datasetId === "shiny-e2e-canonical",
    );
    const densityStatus = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_density_status",
      (s) => s.state === "ready" && s.view === "density" && s.datasetId === "shiny-e2e-columnar",
    );
    const microStatus = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_micro_status",
      (s) => s.state === "ready" && s.view === "micro" && s.datasetId === "shiny-e2e-columnar",
    );
    const dotplotStatus = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_dotplot_status",
      (s) => s.state === "ready" && s.view === "dotplot" && s.datasetId === "shiny-e2e-columnar",
    );

    for (const st of [parallelStatus, circularStatus, densityStatus, microStatus, dotplotStatus]) {
      expect(["pixi-webgl", "canvas2d"]).toContain(st.activeBackend);
      expect(Number(st.width)).toBeGreaterThan(0);
      expect(Number(st.height)).toBeGreaterThan(0);
    }

    // 2. Assert every view mounted a visible rendered <canvas> frame with positive dimensions.
    for (const widgetId of [
      "parallel_plot",
      "circular_plot",
      "density_plot",
      "micro_plot",
      "dotplot_plot",
    ]) {
      await expect(page.locator(`#${widgetId}`)).not.toContainText(
        /Twists indicate|dashed envelope|− reverse|Reading guide/,
      );
      const canvasMetrics = await page
        .locator(`#${widgetId} canvas`)
        .first()
        .evaluate((el) => {
          const canvas = el as HTMLCanvasElement;
          const rect = canvas.getBoundingClientRect();
          return {
            attrWidth: canvas.width,
            attrHeight: canvas.height,
            cssWidth: rect.width,
            cssHeight: rect.height,
          };
        });
      expect(canvasMetrics.attrWidth, `${widgetId} canvas width`).toBeGreaterThan(0);
      expect(canvasMetrics.attrHeight, `${widgetId} canvas height`).toBeGreaterThan(0);
      expect(canvasMetrics.cssWidth, `${widgetId} css width`).toBeGreaterThan(0);
      expect(canvasMetrics.cssHeight, `${widgetId} css height`).toBeGreaterThan(0);
    }

    const densityGenBeforeLink = Number(densityStatus.generation);
    const microGenBeforeLink = Number(microStatus.generation);

    // 3. Proxy synvista_select_block("blk-1") -> verifies <id>_select round-trip AND
    //    declarative synvista_link_macro_density_micro cascading to density + micro!
    await page.click("#btn_select_blk1");

    const selectEvent = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_parallel_select",
      (ev) => ev.blockId === "blk-1" && ev.view === "parallel",
    );
    expect(selectEvent.kind).toBe("block");
    expect(selectEvent.datasetId).toBe("shiny-e2e-columnar");

    const densityAfterMacroLink = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_density_status",
      (st) => Number(st.generation) > densityGenBeforeLink,
    );
    expect(densityAfterMacroLink.state).toBe("ready");

    const microAfterMacroLink = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_micro_status",
      (st) => Number(st.generation) > microGenBeforeLink,
    );
    expect(microAfterMacroLink.state).toBe("ready");

    const linkedClientState = await page.evaluate(() => {
      const api = (
        window as unknown as {
          SynVistaShiny?: {
            bridge?: { getLinkStatus?: (id: string) => string | null };
            getWidget?: (id: string) => {
              getChart?: () => {
                getBrushWindow?: () => { start: number; end: number } | null;
                getStatus?: () => { queryRegion?: { start: number; end: number } | null };
              } | null;
            } | null;
          };
        }
      ).SynVistaShiny;
      return {
        linkStatus: api?.bridge?.getLinkStatus?.("e2e-macro-density-micro") ?? null,
        densityBrush: api?.getWidget?.("density_plot")?.getChart?.()?.getBrushWindow?.() ?? null,
        microQueryRegion:
          api?.getWidget?.("micro_plot")?.getChart?.()?.getStatus?.()?.queryRegion ?? null,
      };
    });
    expect(linkedClientState.linkStatus).toBe("active");
    expect(linkedClientState.densityBrush?.start).toBe(100);
    expect(linkedClientState.densityBrush?.end).toBe(540);
    expect(linkedClientState.microQueryRegion?.start).toBe(100);
    expect(linkedClientState.microQueryRegion?.end).toBe(540);

    // 4. Proxy synvista_set_brush(150, 480) -> verifies <id>_brush round-trip & micro sync.
    const microGenBeforeBrush = Number(microAfterMacroLink.generation);
    await page.click("#btn_set_brush");
    const manualBrush = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_density_brush",
      (ev) => {
        const w = ev.window as { start?: number; end?: number } | null | undefined;
        return Boolean(w && w.start === 150 && w.end === 480);
      },
    );
    expect(manualBrush.datasetId).toBe("shiny-e2e-columnar");

    await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_micro_status",
      (st) => Number(st.generation) > microGenBeforeBrush,
    );

    // 5. Proxy synvista_center_feature("ann-q", "qf2") -> verifies <id>_focus round-trip.
    await page.click("#btn_center_feature");
    const focusEvent = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_micro_focus",
      (ev) => {
        const feat = ev.feature as { annotationSetId?: string; featureId?: string } | undefined;
        return feat?.annotationSetId === "ann-q" && feat?.featureId === "qf2";
      },
    );
    expect(focusEvent.view).toBe("micro");
    expect(focusEvent.side).toBe("query");

    // 6. Proxy synvista_clear_brush() -> verifies brush clears to null.
    await page.click("#btn_clear_brush");
    const clearedBrush = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_density_brush",
      (ev) => ev.window === null,
    );
    expect(clearedBrush.view).toBe("density");

    // 7. Proxy synvista_select_block(NULL) -> verifies block selection clears to null.
    await page.click("#btn_clear_blk");
    const clearedSelect = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_parallel_select",
      (ev) => ev.blockId === null,
    );
    expect(clearedSelect.view).toBe("parallel");

    // 8. Proxy synvista_update(dataset = ds_columnar_r2) on circular_plot -> updates canonical JSON
    //    widget in-place with columnar r2 dataset and emits <id>_status with revision "r2".
    await page.click("#btn_update_circular");
    const updatedCircular = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_circular_status",
      (st) => st.state === "ready" && st.datasetId === "shiny-e2e-columnar" && st.revision === "r2",
    );
    expect(updatedCircular.view).toBe("circular");

    // 9. Proxy synvista_set_viewport + synvista_reset_zoom on dotplot_plot -> verifies <id>_viewport.
    await page.click("#btn_set_viewport");
    const zoomedViewport = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_dotplot_viewport",
      (ev) => ev.isZoomed === true && ev.view === "dotplot",
    );
    const xDom = zoomedViewport.xDomain as { start: number; end: number };
    const yDom = zoomedViewport.yDomain as { start: number; end: number };
    expect(xDom.start).toBe(50);
    expect(xDom.end).toBe(600);
    expect(yDom.start).toBe(100);
    expect(yDom.end).toBe(700);

    await page.click("#btn_reset_zoom");
    const resetViewport = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_dotplot_viewport",
      (ev) => ev.isZoomed === false && ev.view === "dotplot",
    );
    expect(resetViewport.isZoomed).toBe(false);

    // 10. Proxy synvista_export (SVG & PNG) -> verifies real browser downloads AND <id>_status exportResult.
    const [svgDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#btn_export_svg"),
    ]);
    expect(svgDownload.suggestedFilename()).toBe("e2e-parallel.svg");
    const svgPath = await svgDownload.path();
    expect(svgPath).toBeTruthy();
    const svgText = await readFile(svgPath!, "utf8");
    expect(svgText).toContain("<svg");
    expect(svgText).not.toContain("foreignObject");

    const parallelExportStatus = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_parallel_status",
      (st) => st.reason === "export-svg",
    );
    const svgMeta = parallelExportStatus.exportResult as Record<string, unknown>;
    expect(svgMeta.kind).toBe("svg");
    expect(svgMeta.filename).toBe("e2e-parallel.svg");
    expect(svgMeta.downloaded).toBe(true);
    expect(Number(svgMeta.bytes)).toBeGreaterThan(100);

    const [pngDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.click("#btn_export_png"),
    ]);
    expect(pngDownload.suggestedFilename()).toBe("e2e-dotplot.png");
    const pngPath = await pngDownload.path();
    expect(pngPath).toBeTruthy();
    const pngBytes = await readFile(pngPath!);
    // Valid PNG magic header: 89 50 4E 47 0D 0A 1A 0A
    expect([...pngBytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(pngBytes.byteLength).toBeGreaterThan(200);

    const dotplotExportStatus = await waitForJsonOutput<Record<string, unknown>>(
      page,
      "out_dotplot_status",
      (st) => st.reason === "export-png",
    );
    const pngMeta = dotplotExportStatus.exportResult as Record<string, unknown>;
    expect(pngMeta.kind).toBe("png");
    expect(pngMeta.filename).toBe("e2e-dotplot.png");
    expect(pngMeta.downloaded).toBe(true);
    expect(Number(pngMeta.bytes)).toBeGreaterThan(200);

    expect(consoleErrors, `Console errors: ${consoleErrors.join("; ")}`).toEqual([]);
    expect(pageErrors, `Page errors: ${pageErrors.join("; ")}`).toEqual([]);
  });
});
