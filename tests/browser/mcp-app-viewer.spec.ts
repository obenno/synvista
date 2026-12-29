import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, test, type Page } from "@playwright/test";
import { convertMcscan } from "@axonflux/synvista-mcscan";
import {
  MCP_APP_MIME_TYPE,
  MCP_APP_RESOURCE_URI,
  createSynvistaMcpServer,
  type SynvistaMcpServerOptions,
} from "@axonflux/synvista-mcp";

interface HostLog {
  initialize: Record<string, unknown> | null;
  initialized: boolean;
  toolCalls: Array<{ name: string; arguments: Record<string, unknown> }>;
  sizeChanged: Array<{ width: number; height: number }>;
  contextUpdates: Array<{
    content: Array<{ type: string; text: string }>;
    structuredContent?: Record<string, unknown>;
  }>;
  teardownResponses: Array<Record<string, unknown>>;
}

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
    datasetId: "mcp-app-e2e",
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

async function connectServer(options: SynvistaMcpServerOptions) {
  const handle = createSynvistaMcpServer(options);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "playwright-mcp-app-host", version: "0.0.0" });
  await Promise.all([handle.server.connect(serverTransport), client.connect(clientTransport)]);
  return {
    client,
    handle,
    async close() {
      await Promise.all([client.close(), handle.server.close()]);
    },
  };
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
    if (!url.startsWith("about:") && !url.startsWith("blob:") && !url.startsWith("data:")) {
      externalRequests.push(url);
    }
  });

  return { consoleErrors, pageErrors, externalRequests };
}

async function mountViewerInSandboxedHost(
  page: Page,
  viewerHtml: string,
  initialToolResult: Record<string, unknown>,
  client: Client,
) {
  await page.exposeFunction(
    "__mcpHostCallTool",
    async (name: string, args: Record<string, unknown>) => {
      return client.callTool({ name, arguments: args });
    },
  );

  await page.setContent(`<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>SEP-1865 Host Harness</title></head>
<body style="margin:0;padding:8px;background:#e2e8f0;">
  <iframe id="mcp-app-frame" sandbox="allow-scripts allow-downloads" style="width:980px;height:900px;border:0;"></iframe>
</body>
</html>`);

  await page.evaluate(
    ({ html, toolResult }) => {
      const iframe = document.getElementById("mcp-app-frame") as HTMLIFrameElement;
      const log: HostLog = {
        initialize: null,
        initialized: false,
        toolCalls: [],
        sizeChanged: [],
        contextUpdates: [],
        teardownResponses: [],
      };
      let nextHostReqId = 9000;
      const hostPending = new Map<number, (val: Record<string, unknown>) => void>();

      (window as unknown as Record<string, unknown>).__hostLog = log;
      (window as unknown as Record<string, unknown>).__sendHostContextChanged = (
        ctx: Record<string, unknown>,
      ) => {
        iframe.contentWindow?.postMessage(
          {
            jsonrpc: "2.0",
            method: "ui/notifications/host-context-changed",
            params: ctx,
          },
          "*",
        );
      };
      (window as unknown as Record<string, unknown>).__sendTeardown = () =>
        new Promise<Record<string, unknown>>((resolve) => {
          const id = nextHostReqId++;
          hostPending.set(id, resolve);
          iframe.contentWindow?.postMessage(
            {
              jsonrpc: "2.0",
              id,
              method: "ui/resource-teardown",
              params: {},
            },
            "*",
          );
        });

      window.addEventListener("message", async (event) => {
        if (event.source !== iframe.contentWindow) return;
        const msg = event.data as Record<string, unknown>;
        if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return;

        // Response to a host-initiated request (e.g. ui/resource-teardown)
        if ("id" in msg && typeof msg.method !== "string") {
          const id = msg.id as number;
          const resolver = hostPending.get(id);
          if (resolver) {
            hostPending.delete(id);
            const res = (msg.result ?? {}) as Record<string, unknown>;
            log.teardownResponses.push(res);
            resolver(res);
          }
          return;
        }

        const method = msg.method as string;
        if (method === "ui/initialize") {
          log.initialize = (msg.params ?? {}) as Record<string, unknown>;
          iframe.contentWindow?.postMessage(
            {
              jsonrpc: "2.0",
              id: msg.id,
              result: {
                protocolVersion: "2026-01-26",
                hostInfo: { name: "playwright-mcp-host", version: "1.0.0" },
                hostCapabilities: {},
                hostContext: {
                  theme: "light",
                  safeAreaInsets: { top: 4, right: 4, bottom: 4, left: 4 },
                },
              },
            },
            "*",
          );
          return;
        }

        if (method === "ui/notifications/initialized") {
          log.initialized = true;
          iframe.contentWindow?.postMessage(
            {
              jsonrpc: "2.0",
              method: "ui/notifications/tool-result",
              params: toolResult,
            },
            "*",
          );
          return;
        }

        if (method === "ui/notifications/size-changed") {
          const params = msg.params as { width: number; height: number };
          log.sizeChanged.push(params);
          if (params && typeof params.height === "number" && params.height > 0) {
            iframe.style.height = `${Math.max(params.height, 240)}px`;
          }
          return;
        }

        if (method === "ui/update-model-context") {
          log.contextUpdates.push(
            msg.params as {
              content: Array<{ type: string; text: string }>;
              structuredContent?: Record<string, unknown>;
            },
          );
          iframe.contentWindow?.postMessage({ jsonrpc: "2.0", id: msg.id, result: {} }, "*");
          return;
        }

        if (method === "tools/call") {
          const params = msg.params as { name: string; arguments: Record<string, unknown> };
          log.toolCalls.push(params);
          try {
            const callFn = (window as unknown as Record<string, unknown>).__mcpHostCallTool as (
              n: string,
              a: Record<string, unknown>,
            ) => Promise<Record<string, unknown>>;
            const result = await callFn(params.name, params.arguments ?? {});
            iframe.contentWindow?.postMessage({ jsonrpc: "2.0", id: msg.id, result }, "*");
          } catch (err) {
            iframe.contentWindow?.postMessage(
              {
                jsonrpc: "2.0",
                id: msg.id,
                error: { code: -32000, message: String(err) },
              },
              "*",
            );
          }
        }
      });

      iframe.srcdoc = html;
    },
    { html: viewerHtml, toolResult: initialToolResult },
  );
}

async function getHostLog(page: Page): Promise<HostLog> {
  return page.evaluate(() => (window as unknown as Record<string, unknown>).__hostLog as HostLog);
}

test.describe("MCP Apps (SEP-1865) sandboxed iframe viewer", () => {
  let workDir = "";
  let outDir = "";
  let datasetPath = "";
  let viewerHtml = "";

  test.beforeAll(async () => {
    workDir = await mkdtemp(join(tmpdir(), "synvista-mcp-app-e2e-"));
    outDir = await mkdtemp(join(tmpdir(), "synvista-mcp-app-out-"));
    datasetPath = join(workDir, "dataset.json");
    await writeFile(datasetPath, makeSampleDatasetJson(), "utf8");

    const conn = await connectServer({ allowRoots: [workDir] });
    try {
      const resource = await conn.client.readResource({ uri: MCP_APP_RESOURCE_URI });
      const first = resource.contents[0] as { mimeType?: string; text?: string };
      expect(first.mimeType).toBe(MCP_APP_MIME_TYPE);
      viewerHtml = first.text ?? "";
      expect(viewerHtml.startsWith("<!DOCTYPE html>\n")).toBe(true);
    } finally {
      await conn.close();
    }
  });

  test.afterAll(async () => {
    if (workDir) await rm(workDir, { recursive: true, force: true });
    if (outDir) await rm(outDir, { recursive: true, force: true });
  });

  test("parallel via show_plot (read-only) handshakes, renders, syncs layout/selection context, applies dark host theme with white plot, and tears down cleanly", async ({
    page,
  }) => {
    const guards = attachGuards(page);
    const conn = await connectServer({ allowRoots: [workDir] });

    try {
      const xssTitle =
        "Parallel <img src=x onerror=alert(1)></script><script>window.__xss=1</script>";
      const previewResult = await conn.client.callTool({
        name: "show_plot",
        arguments: {
          datasetPath,
          view: "parallel",
          width: 900,
          height: 400,
          title: xssTitle,
          description: "Read-only inline preview",
        },
      });
      expect(previewResult.isError).not.toBe(true);

      await mountViewerInSandboxedHost(
        page,
        viewerHtml,
        previewResult as Record<string, unknown>,
        conn.client,
      );

      const frame = page.frameLocator("#mcp-app-frame");
      const canvas = frame.locator("#synvista-chart-main canvas").first();
      await expect(canvas).toBeVisible({ timeout: 15_000 });
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThan(0);
      expect(box!.height).toBeGreaterThan(0);

      // Untrusted title rendered safely as literal text
      await expect(frame.locator("#synvista-title")).toHaveText(xssTitle);
      await expect(frame.locator("#synvista-alert")).toBeHidden();

      // Default MCP invocation hides inner chart control widgets and shows view-specific instructions
      await expect(frame.locator("#synvista-chart-main select")).toBeHidden();
      await expect(frame.locator("#synvista-instructions")).toBeVisible();
      await expect(frame.locator("#synvista-instructions")).toContainText(
        "Hover ribbons to inspect synteny blocks",
      );

      // Verify SEP-1865 handshake, fetch_app_dataset call, and size-changed notification
      await expect
        .poll(async () => (await getHostLog(page)).sizeChanged.length, { timeout: 10_000 })
        .toBeGreaterThan(0);
      const logAfterMount = await getHostLog(page);
      expect(logAfterMount.initialize).toMatchObject({ protocolVersion: "2026-01-26" });
      expect(logAfterMount.initialized).toBe(true);
      expect(logAfterMount.toolCalls).toHaveLength(1);
      expect(logAfterMount.toolCalls[0]!.name).toBe("fetch_app_dataset");
      expect(logAfterMount.sizeChanged[0]!.width).toBeGreaterThan(0);
      expect(logAfterMount.sizeChanged[0]!.height).toBeGreaterThan(0);

      // Interactive layout switch Parallel -> Circular emits ui/update-model-context
      await frame.locator('button[data-action="layout"][data-layout="circular"]').click();
      await expect(
        frame.locator('button[data-action="layout"][data-layout="circular"]'),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(frame.locator("#synvista-chart-main canvas").first()).toBeVisible({
        timeout: 15_000,
      });
      await expect(frame.locator("#synvista-instructions")).toContainText(
        "Hover chords to inspect synteny blocks",
      );
      await expect(frame.locator("#synvista-chart-main select")).toBeHidden();

      await expect
        .poll(
          async () =>
            (await getHostLog(page)).contextUpdates.some(
              (u) => u.structuredContent?.event === "layoutchange",
            ),
          { timeout: 10_000 },
        )
        .toBe(true);

      const logAfterSwitch = await getHostLog(page);
      const layoutUpdate = logAfterSwitch.contextUpdates.find(
        (u) => u.structuredContent?.event === "layoutchange",
      );
      expect(layoutUpdate?.structuredContent).toMatchObject({
        event: "layoutchange",
        view: "circular",
        datasetId: "mcp-app-e2e",
      });

      // Switch back to Parallel and click a ribbon to verify selectionchange context sync
      await frame.locator('button[data-action="layout"][data-layout="parallel"]').click();
      await expect(frame.locator("#synvista-chart-main canvas").first()).toBeVisible({
        timeout: 15_000,
      });
      await expect(frame.locator("#synvista-instructions")).toContainText(
        "Hover ribbons to inspect synteny blocks",
      );
      await expect(frame.locator("#synvista-chart-main select")).toBeHidden();
      const parallelBox = await frame.locator("#synvista-chart-main canvas").first().boundingBox();
      expect(parallelBox).not.toBeNull();
      await page.mouse.click(
        parallelBox!.x + parallelBox!.width * 0.25,
        parallelBox!.y + parallelBox!.height * 0.5,
      );
      await expect
        .poll(
          async () =>
            (await getHostLog(page)).contextUpdates.some(
              (u) =>
                u.structuredContent?.event === "selectionchange" &&
                typeof u.structuredContent?.blockId === "string",
            ),
          { timeout: 10_000 },
        )
        .toBe(true);

      // Host context change to dark theme preserves white .plot background
      await page.evaluate(() => {
        (
          (window as unknown as Record<string, unknown>).__sendHostContextChanged as (
            ctx: Record<string, unknown>,
          ) => void
        )({ theme: "dark" });
      });
      await expect(frame.locator(':root[data-theme="dark"]')).toHaveCount(1);
      const plotBg = await frame
        .locator("#synvista-chart-main")
        .evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(plotBg).toBe("rgb(255, 255, 255)");

      // Save SVG click in sandboxed iframe must never throw uncaught exceptions
      await frame.locator('button[data-action="export-svg"][data-panel="main"]').click();

      // Teardown disposes canvases and returns {}
      const teardownResult = await page.evaluate(() =>
        (
          (window as unknown as Record<string, unknown>).__sendTeardown as () => Promise<
            Record<string, unknown>
          >
        )(),
      );
      expect(teardownResult).toEqual({});
      await expect(frame.locator("#synvista-chart-main canvas")).toHaveCount(0);
      await expect(frame.locator("#synvista-instructions")).toBeHidden();

      expect(guards.consoleErrors).toEqual([]);
      expect(guards.pageErrors).toEqual([]);
      expect(guards.externalRequests).toEqual([]);
    } finally {
      await conn.close();
    }
  });

  test("dotplot via render_html payload renders in iframe and syncs viewportchange context on drag-zoom and reset", async ({
    page,
  }) => {
    const guards = attachGuards(page);
    const conn = await connectServer({ allowRoots: [workDir], outputDir: outDir });

    try {
      const renderResult = await conn.client.callTool({
        name: "render_html",
        arguments: {
          datasetPath,
          view: "dotplot",
          width: 720,
          height: 460,
          title: "Dotplot via render_html",
          outputPath: "dotplot-from-mcp.html",
        },
      });
      expect(renderResult.isError, JSON.stringify(renderResult.content)).not.toBe(true);

      await mountViewerInSandboxedHost(
        page,
        viewerHtml,
        renderResult as Record<string, unknown>,
        conn.client,
      );

      const frame = page.frameLocator("#mcp-app-frame");
      const canvas = frame.locator("#synvista-chart-main canvas").first();
      await expect(canvas).toBeVisible({ timeout: 15_000 });
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeGreaterThan(0);
      expect(box!.height).toBeGreaterThan(0);

      await expect(frame.locator("#synvista-title")).toHaveText("Dotplot via render_html");
      await expect(frame.locator("#synvista-alert")).toBeHidden();
      await expect(frame.locator("#synvista-chart-main input")).toHaveCount(4);
      await expect(frame.locator("#synvista-chart-main input").first()).toBeHidden();
      await expect(frame.locator("#synvista-instructions")).toBeVisible();
      await expect(frame.locator("#synvista-instructions")).toContainText("drag a 2D box to zoom");

      // Drag a brush box inside the plot area to zoom dotplot
      const startX = box!.x + box!.width * 0.25;
      const startY = box!.y + box!.height * 0.25;
      const endX = box!.x + box!.width * 0.7;
      const endY = box!.y + box!.height * 0.7;
      await page.mouse.move(startX, startY);
      await page.mouse.down();
      await page.mouse.move(endX, endY, { steps: 6 });
      await page.mouse.up();

      await expect
        .poll(
          async () =>
            (await getHostLog(page)).contextUpdates.some(
              (u) =>
                u.structuredContent?.event === "viewportchange" &&
                u.structuredContent?.isZoomed === true,
            ),
          { timeout: 10_000 },
        )
        .toBe(true);

      // Click Reset zoom -> viewportchange with isZoomed: false
      await frame.locator('button[data-action="reset-zoom"]').click();
      await expect
        .poll(
          async () =>
            (await getHostLog(page)).contextUpdates.some(
              (u) =>
                u.structuredContent?.event === "viewportchange" &&
                u.structuredContent?.isZoomed === false,
            ),
          { timeout: 10_000 },
        )
        .toBe(true);

      const teardownResult = await page.evaluate(() =>
        (
          (window as unknown as Record<string, unknown>).__sendTeardown as () => Promise<
            Record<string, unknown>
          >
        )(),
      );
      expect(teardownResult).toEqual({});
      await expect(frame.locator("#synvista-chart-main canvas")).toHaveCount(0);
      await expect(frame.locator("#synvista-instructions")).toBeHidden();

      expect(guards.consoleErrors).toEqual([]);
      expect(guards.pageErrors).toEqual([]);
      expect(guards.externalRequests).toEqual([]);
    } finally {
      await conn.close();
    }
  });

  test("linked 3-panel view via show_plot mounts 3 canvases, syncs metric switch context, and disposes on teardown", async ({
    page,
  }) => {
    const guards = attachGuards(page);
    const conn = await connectServer({ allowRoots: [workDir] });

    try {
      const previewResult = await conn.client.callTool({
        name: "show_plot",
        arguments: {
          datasetPath,
          view: "linked",
          width: 920,
          title: "Linked Inline Explorer",
        },
      });
      expect(previewResult.isError).not.toBe(true);

      await mountViewerInSandboxedHost(
        page,
        viewerHtml,
        previewResult as Record<string, unknown>,
        conn.client,
      );

      const frame = page.frameLocator("#mcp-app-frame");
      const canvases = frame.locator(".plot canvas");
      await expect(canvases).toHaveCount(3, { timeout: 15_000 });
      for (let i = 0; i < 3; i++) {
        const box = await canvases.nth(i).boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThan(0);
        expect(box!.height).toBeGreaterThan(0);
      }
      await expect(frame.locator("#synvista-alert")).toBeHidden();

      // Switch density metric to Anchor pairs -> emits ui/update-model-context
      const anchorBtn = frame.locator('button[data-action="metric"][data-metric="anchor-count"]');
      await anchorBtn.click();
      await expect(anchorBtn).toHaveAttribute("aria-pressed", "true");

      await expect
        .poll(
          async () =>
            (await getHostLog(page)).contextUpdates.some(
              (u) =>
                u.structuredContent?.event === "metricchange" &&
                u.structuredContent?.metric === "anchor-count",
            ),
          { timeout: 10_000 },
        )
        .toBe(true);

      // Clear brush works cleanly without errors
      await frame.locator('button[data-action="clear-brush"]').click();
      await expect(frame.locator("#synvista-instructions")).toContainText(
        "Click a ribbon in Parallel Macrosynteny",
      );
      await expect(frame.locator("#synvista-chart-macro select")).toBeHidden();

      // Teardown removes all 3 canvases
      const teardownResult = await page.evaluate(() =>
        (
          (window as unknown as Record<string, unknown>).__sendTeardown as () => Promise<
            Record<string, unknown>
          >
        )(),
      );
      expect(teardownResult).toEqual({});
      await expect(frame.locator(".plot canvas")).toHaveCount(0);

      expect(guards.consoleErrors).toEqual([]);
      expect(guards.pageErrors).toEqual([]);
      expect(guards.externalRequests).toEqual([]);
    } finally {
      await conn.close();
    }
  });

  test("explicit options.showControls=true re-enables inline chart control widgets and appends widget instructions", async ({
    page,
  }) => {
    const guards = attachGuards(page);
    const conn = await connectServer({ allowRoots: [workDir] });

    try {
      const previewResult = await conn.client.callTool({
        name: "show_plot",
        arguments: {
          datasetPath,
          view: "parallel",
          width: 900,
          height: 400,
          options: { showControls: true },
        },
      });
      expect(previewResult.isError).not.toBe(true);

      await mountViewerInSandboxedHost(
        page,
        viewerHtml,
        previewResult as Record<string, unknown>,
        conn.client,
      );

      const frame = page.frameLocator("#mcp-app-frame");
      await expect(frame.locator("#synvista-chart-main canvas").first()).toBeVisible({
        timeout: 15_000,
      });
      await expect(frame.locator("#synvista-chart-main select")).toBeVisible();
      await expect(frame.locator("#synvista-instructions")).toContainText("block picker");

      const teardownResult = await page.evaluate(() =>
        (
          (window as unknown as Record<string, unknown>).__sendTeardown as () => Promise<
            Record<string, unknown>
          >
        )(),
      );
      expect(teardownResult).toEqual({});
      expect(guards.consoleErrors).toEqual([]);
      expect(guards.pageErrors).toEqual([]);
      expect(guards.externalRequests).toEqual([]);
    } finally {
      await conn.close();
    }
  });
});
