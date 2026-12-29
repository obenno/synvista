import { rm, writeFile } from "node:fs/promises";
import { afterEach, describe, expect, test } from "vitest";
import { escapeInlineScript, escapeJsonForScript } from "../src/html.js";
import {
  DEFAULT_MAX_APP_DATASET_BYTES,
  MCP_APP_MIME_TYPE,
  MCP_APP_RESOURCE_URI,
} from "../src/index.js";
import { MCP_APP_PROTOCOL_VERSION, serializeMcpAppViewerHtml } from "../src/mcp-app.js";
import {
  connectInMemoryMcp,
  createScoredCanonicalDataset,
  createTempWorkspace,
  parseErrorPayload,
} from "./helpers.js";

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("@axonflux/synvista-mcp MCP Apps (SEP-1865) viewer resource and tool metadata", () => {
  test("registers ui://synvista/viewer.html with MCP App MIME type, empty offline CSP, and zero external URLs", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const { resources } = await conn.client.listResources();
    expect(resources).toHaveLength(1);
    const viewer = resources[0]!;
    expect(viewer.uri).toBe(MCP_APP_RESOURCE_URI);
    expect(viewer.mimeType).toBe(MCP_APP_MIME_TYPE);
    expect(viewer._meta).toEqual({ ui: { csp: {} } });

    const readRes = await conn.client.readResource({ uri: MCP_APP_RESOURCE_URI });
    expect(readRes.contents).toHaveLength(1);
    const content = readRes.contents[0] as {
      uri: string;
      mimeType?: string;
      text?: string;
      _meta?: Record<string, unknown>;
    };
    expect(content.uri).toBe(MCP_APP_RESOURCE_URI);
    expect(content.mimeType).toBe(MCP_APP_MIME_TYPE);
    expect(content._meta).toEqual({ ui: { csp: {} } });

    const html = content.text ?? "";
    expect(html.startsWith("<!DOCTYPE html>\n")).toBe(true);
    expect(html).toContain("SynVistaBrowser");
    expect(html).toContain(MCP_APP_PROTOCOL_VERSION);
    expect(html).toContain("ui/initialize");
    expect(html).toContain("ui/notifications/initialized");
    expect(html).toContain("ui/notifications/tool-result");
    expect(html).toContain("ui/notifications/size-changed");
    expect(html).toContain("ui/notifications/host-context-changed");
    expect(html).toContain("ui/update-model-context");
    expect(html).toContain("ui/resource-teardown");
    expect(html).toContain("fetch_app_dataset");
    expect(html).toContain("synvista-instructions");
    expect(html.toLowerCase()).not.toContain("<script src=");
    expect(html.toLowerCase()).not.toContain("<link ");
    expect(html).toBe(serializeMcpAppViewerHtml());
  });

  test("publishes 13 tools with correct _meta.ui resourceUri, visibility, and read-only annotations", async () => {
    const ws = await createTempWorkspace();
    const outDir = await createTempWorkspace();
    cleanups.push(ws.cleanup, outDir.cleanup);

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir], outputDir: outDir.dir });
    cleanups.push(conn.close);

    const { tools } = await conn.client.listTools();
    expect(tools).toHaveLength(13);

    const renderHtml = tools.find((t) => t.name === "render_html");
    const previewPlot = tools.find((t) => t.name === "show_plot");
    const fetchAppDataset = tools.find((t) => t.name === "fetch_app_dataset");

    expect(renderHtml?._meta).toEqual({
      ui: { resourceUri: MCP_APP_RESOURCE_URI },
    });
    expect(previewPlot?._meta).toEqual({
      ui: { resourceUri: MCP_APP_RESOURCE_URI, visibility: ["model", "app"] },
    });
    expect(previewPlot?.annotations).toMatchObject({
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
      openWorldHint: false,
    });
    expect(fetchAppDataset?._meta).toEqual({
      ui: { resourceUri: MCP_APP_RESOURCE_URI, visibility: ["app"] },
    });
    expect(fetchAppDataset?.annotations).toMatchObject({
      readOnlyHint: true,
      idempotentHint: true,
      destructiveHint: false,
      openWorldHint: false,
    });

    expect(DEFAULT_MAX_APP_DATASET_BYTES).toBe(32 * 1024 * 1024);
  });
});

describe("@axonflux/synvista-mcp show_plot (read-only inline MCP App)", () => {
  test("works in default read-only mode across datasetPath, cached datasetRef, convert_mcscan ref, and all 6 views", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);

    const dataset = createScoredCanonicalDataset();
    const datasetPath = await ws.writeJson("dataset.json", dataset);
    const qBed = await ws.writeText("q.bed", "chr1\t0\t100\tq1\t0\t+\nchr1\t150\t250\tq2\t0\t+\n");
    const sBed = await ws.writeText("s.bed", "chr1\t0\t100\ts1\t0\t+\nchr1\t150\t250\ts2\t0\t+\n");
    const seed = await ws.writeText("seed.anchors", "###\nq1\ts1\t100\nq2\ts2\t80\n");

    // Default read-only mode (no outputDir, no allowWrite)
    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    // 1. datasetPath -> parallel
    const first = await conn.client.callTool({
      name: "show_plot",
      arguments: {
        datasetPath,
        view: "parallel",
        width: 900,
        height: 460,
        title: "Inline Parallel",
        description: "Preview in read-only mode",
      },
    });
    expect(first.isError, JSON.stringify(first.content)).not.toBe(true);
    const firstData = first.structuredContent as {
      datasetRef: { refId: string; datasetId: string; revision: string; fingerprint: string };
      cacheHit: boolean;
      mode: string;
      view: string;
      width: number;
      height: number;
      title?: string;
      description?: string;
      backend: string;
      options: Record<string, unknown>;
      interactionInstructions: string;
      warnings: unknown[];
    };
    expect(firstData.cacheHit).toBe(false);
    expect(firstData.mode).toBe("inline-ui");
    expect(firstData.view).toBe("parallel");
    expect(firstData.width).toBe(900);
    expect(firstData.height).toBe(460);
    expect(firstData.title).toBe("Inline Parallel");
    expect(firstData.description).toBe("Preview in read-only mode");
    expect(firstData.backend).toBe("auto");
    expect(firstData.options).toEqual({ showControls: false });
    expect(firstData.interactionInstructions).toContain("Hover ribbons");
    expect(firstData.interactionInstructions).not.toContain("block picker");

    // Compact structuredContent (< 2 KiB) + clear interaction guide & non-UI fallback text
    expect(Buffer.byteLength(JSON.stringify(firstData), "utf8")).toBeLessThan(2048);
    const summaryText = (first.content as Array<{ text: string }>)[0]!.text;
    expect(summaryText).toContain("showControls=false");
    expect(summaryText).toContain(firstData.interactionInstructions);
    expect(summaryText).toContain("render_html");
    expect(summaryText).toContain("render_svg");

    // 2. Remaining views via cached datasetRef
    const remainingViews = [
      ["circular", "Hover chords"],
      ["density", "drag across the track to brush"],
      ["micro", "scroll mouse wheel to zoom horizontally"],
      ["dotplot", "drag a 2D box to zoom"],
      ["linked", "Click a ribbon in Parallel Macrosynteny"],
    ] as const;
    for (const [view, expectedCue] of remainingViews) {
      const res = await conn.client.callTool({
        name: "show_plot",
        arguments: {
          datasetRef: firstData.datasetRef.refId,
          view,
          backend: "canvas",
        },
      });
      expect(res.isError, `${view}: ${JSON.stringify(res.content)}`).not.toBe(true);
      const data = res.structuredContent as {
        cacheHit: boolean;
        mode: string;
        view: string;
        backend: string;
        options: Record<string, unknown>;
        interactionInstructions: string;
      };
      expect(data.cacheHit).toBe(true);
      expect(data.mode).toBe("inline-ui");
      expect(data.view).toBe(view);
      expect(data.backend).toBe("canvas");
      expect(data.options).toMatchObject({ showControls: false });
      expect(data.interactionInstructions).toContain(expectedCue);
      expect((res.content as Array<{ text: string }>)[0]!.text).toContain(
        data.interactionInstructions,
      );
      expect(Buffer.byteLength(JSON.stringify(data), "utf8")).toBeLessThan(2048);
    }

    // 3. convert_mcscan datasetRef -> show_plot in read-only mode
    const conv = await conn.client.callTool({
      name: "convert_mcscan",
      arguments: {
        datasetId: "mcscan-preview",
        queryBedPath: qBed,
        subjectBedPath: sBed,
        seedAnchorsPath: seed,
        queryAssemblyId: "Q",
        subjectAssemblyId: "S",
      },
    });
    expect(conv.isError, JSON.stringify(conv.content)).not.toBe(true);
    const convRef = (conv.structuredContent as { datasetRef: { refId: string } }).datasetRef.refId;

    const mcscanPreview = await conn.client.callTool({
      name: "show_plot",
      arguments: { datasetRef: convRef, view: "linked" },
    });
    expect(mcscanPreview.isError, JSON.stringify(mcscanPreview.content)).not.toBe(true);
    expect(mcscanPreview.structuredContent).toMatchObject({
      mode: "inline-ui",
      view: "linked",
      cacheHit: true,
    });
  });

  test("rejects invalid selectedBlockId, invalid queryRegion, and invalid dimensions", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson("dataset.json", createScoredCanonicalDataset());
    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const badBlock = await conn.client.callTool({
      name: "show_plot",
      arguments: {
        datasetPath,
        view: "linked",
        options: { selectedBlockId: "missing-block-id" },
      },
    });
    expect(badBlock.isError).toBe(true);

    const badRegion = await conn.client.callTool({
      name: "show_plot",
      arguments: {
        datasetPath,
        view: "micro",
        options: {
          queryRegion: {
            sequence: { assemblyId: "asm-q", sequenceId: "missing-chr" },
            start: 0,
            end: 100,
          },
        },
      },
    });
    expect(badRegion.isError).toBe(true);

    const badWidth = await conn.client.callTool({
      name: "show_plot",
      arguments: {
        datasetPath,
        view: "parallel",
        options: { width: -50 },
      },
    });
    expect(badWidth.isError).toBe(true);
    expect(parseErrorPayload(badWidth).error.code).toBe("invalid-option");
  });

  test("render_html also returns a compact viewer descriptor alongside backward-compatible artifact", async () => {
    const ws = await createTempWorkspace();
    const outDir = await createTempWorkspace();
    cleanups.push(ws.cleanup, outDir.cleanup);
    const datasetPath = await ws.writeJson("dataset.json", createScoredCanonicalDataset());
    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir], outputDir: outDir.dir });
    cleanups.push(conn.close);

    const res = await conn.client.callTool({
      name: "render_html",
      arguments: {
        datasetPath,
        view: "dotplot",
        width: 720,
        height: 540,
        title: "Dotplot Title",
        description: "Dotplot Subtitle",
        backend: "canvas",
        options: { colorBy: "orientation" },
        outputPath: "dotplot.html",
      },
    });
    expect(res.isError, JSON.stringify(res.content)).not.toBe(true);
    const sc = res.structuredContent as {
      mode: string;
      artifact: { format: string; view: string; width: number; height: number };
      viewer: {
        view: string;
        width: number;
        height: number;
        title?: string;
        description?: string;
        backend: string;
        options: Record<string, unknown>;
      };
      interactionInstructions: string;
    };
    expect(sc.mode).toBe("file");
    expect(sc.artifact.format).toBe("html");
    expect(sc.viewer).toEqual({
      view: "dotplot",
      width: 720,
      height: 540,
      title: "Dotplot Title",
      description: "Dotplot Subtitle",
      backend: "canvas",
      options: { colorBy: "orientation", showControls: false },
    });
    expect(sc.interactionInstructions).toContain("drag a 2D box to zoom");
    const htmlSummaryText = (res.content as Array<{ text: string }>)[0]!.text;
    expect(htmlSummaryText).toContain("showControls=false");
    expect(htmlSummaryText).toContain(sc.interactionInstructions);
  });
});

describe("@axonflux/synvista-mcp fetch_app_dataset (app-only cached dataset retrieval)", () => {
  test("returns cached dataset in structuredContent with short summary text, rejects unknown/stale refs, and enforces byte cap", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const dataset = createScoredCanonicalDataset({ revision: "rev-1", blockCount: 2 });
    const datasetPath = await ws.writeJson("mutable.json", dataset);

    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    // 1. Unknown ref rejected
    const unknown = await conn.client.callTool({
      name: "fetch_app_dataset",
      arguments: { datasetRef: "ds_nonexistent0000" },
    });
    expect(unknown.isError).toBe(true);
    expect(parseErrorPayload(unknown).error.code).toBe("unknown-dataset-ref");

    // 2. Load via show_plot then fetch via refId and full ref object
    const preview = await conn.client.callTool({
      name: "show_plot",
      arguments: { datasetPath, view: "parallel" },
    });
    expect(preview.isError, JSON.stringify(preview.content)).not.toBe(true);
    const ref = (
      preview.structuredContent as {
        datasetRef: { refId: string; datasetId: string; revision: string; fingerprint: string };
      }
    ).datasetRef;

    const fetched = await conn.client.callTool({
      name: "fetch_app_dataset",
      arguments: { datasetRef: ref },
    });
    expect(fetched.isError, JSON.stringify(fetched.content)).not.toBe(true);
    const fetchedData = fetched.structuredContent as {
      datasetRef: { refId: string };
      cacheHit: boolean;
      bytes: number;
      dataset: { datasetId: string; blocks: unknown[]; features: unknown[] };
    };
    expect(fetchedData.cacheHit).toBe(true);
    expect(fetchedData.datasetRef.refId).toBe(ref.refId);
    expect(fetchedData.dataset.datasetId).toBe("mcp-scored-test");
    expect(fetchedData.dataset.blocks).toHaveLength(2);
    expect(fetchedData.bytes).toBe(Buffer.byteLength(JSON.stringify(fetchedData.dataset), "utf8"));

    // Text content must remain a short summary (never dump dataset JSON into content[0].text)
    const text = (fetched.content as Array<{ text: string }>)[0]!.text;
    expect(text.length).toBeLessThan(256);
    expect(text).not.toContain('"anchorPairs"');

    // 3. Fingerprint mismatch rejected
    const badFp = await conn.client.callTool({
      name: "fetch_app_dataset",
      arguments: { datasetRef: { refId: ref.refId, fingerprint: "0".repeat(64) } },
    });
    expect(badFp.isError).toBe(true);
    expect(parseErrorPayload(badFp).error.code).toBe("stale-dataset-ref");

    // 4. Modify underlying file -> SHA-256 verification fails closed with stale-dataset-ref
    await writeFile(
      datasetPath,
      JSON.stringify(createScoredCanonicalDataset({ revision: "rev-2", blockCount: 3 })),
      "utf8",
    );
    const staleModified = await conn.client.callTool({
      name: "fetch_app_dataset",
      arguments: { datasetRef: ref.refId },
    });
    expect(staleModified.isError).toBe(true);
    expect(parseErrorPayload(staleModified).error.code).toBe("stale-dataset-ref");

    // 5. Reload then delete underlying file -> stale-dataset-ref
    const reload = await conn.client.callTool({
      name: "load_dataset",
      arguments: { datasetPath },
    });
    const ref2 = (reload.structuredContent as { datasetRef: { refId: string } }).datasetRef.refId;
    await rm(datasetPath);
    const staleDeleted = await conn.client.callTool({
      name: "fetch_app_dataset",
      arguments: { datasetRef: ref2 },
    });
    expect(staleDeleted.isError).toBe(true);
    expect(parseErrorPayload(staleDeleted).error.code).toBe("stale-dataset-ref");
  });

  test("enforces maxAppDatasetBytes with app-dataset-limit-exceeded", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson("capped.json", createScoredCanonicalDataset());

    const conn = await connectInMemoryMcp({
      allowRoots: [ws.dir],
      maxAppDatasetBytes: 512,
    });
    cleanups.push(conn.close);

    const preview = await conn.client.callTool({
      name: "show_plot",
      arguments: { datasetPath, view: "parallel" },
    });
    expect(preview.isError, JSON.stringify(preview.content)).not.toBe(true);
    const refId = (preview.structuredContent as { datasetRef: { refId: string } }).datasetRef.refId;

    const tooLarge = await conn.client.callTool({
      name: "fetch_app_dataset",
      arguments: { datasetRef: refId },
    });
    expect(tooLarge.isError).toBe(true);
    const payload = parseErrorPayload(tooLarge);
    expect(payload.error.code).toBe("app-dataset-limit-exceeded");
    expect(payload.error.message).toContain("--max-app-dataset-bytes");
  });
});

describe("@axonflux/synvista-mcp MCP App XSS escaping guarantees", () => {
  test("inline script and JSON escaping neutralize closing script tags and HTML injection", () => {
    const xss = "</script><script>alert(1)</script><img src=x onerror=alert(2)>";
    expect(escapeInlineScript(`var a = "${xss}";`).toLowerCase()).not.toContain("</script>");
    expect(escapeJsonForScript({ title: xss }).toLowerCase()).not.toContain("</script>");
    expect(escapeJsonForScript({ title: xss })).not.toContain("<");

    const viewerHtml = serializeMcpAppViewerHtml();
    // Exactly 2 <script> blocks (embedded browser bundle + MCP App runtime) with balanced closing tags
    const openScripts = viewerHtml.match(/<script>/g) ?? [];
    const closeScripts = viewerHtml.match(/<\/script>/gi) ?? [];
    expect(openScripts).toHaveLength(2);
    expect(closeScripts).toHaveLength(2);
    // Viewer DOM updates never use innerHTML
    expect(viewerHtml.slice(viewerHtml.lastIndexOf("<script>"))).not.toContain("innerHTML");
  });

  test("show_plot defaults showControls to false, accepts explicit opt-in true, and rejects non-booleans", async () => {
    const ws = await createTempWorkspace();
    cleanups.push(ws.cleanup);
    const datasetPath = await ws.writeJson("sample.json", createScoredCanonicalDataset());
    const conn = await connectInMemoryMcp({ allowRoots: [ws.dir] });
    cleanups.push(conn.close);

    const defaultRes = await conn.client.callTool({
      name: "show_plot",
      arguments: {
        datasetPath,
        view: "parallel",
      },
    });
    expect(defaultRes.isError).not.toBe(true);
    const defaultSc = defaultRes.structuredContent as {
      options: Record<string, unknown>;
      interactionInstructions: string;
    };
    expect(defaultSc.options).toEqual({ showControls: false });
    expect(defaultSc.interactionInstructions).not.toContain("block picker");
    expect((defaultRes.content as Array<{ text: string }>)[0]!.text).toContain(
      "showControls=false",
    );

    const optInRes = await conn.client.callTool({
      name: "show_plot",
      arguments: {
        datasetPath,
        view: "parallel",
        options: { showControls: true, showSummary: true },
      },
    });
    expect(optInRes.isError).not.toBe(true);
    const optInSc = optInRes.structuredContent as {
      options: Record<string, unknown>;
      interactionInstructions: string;
    };
    expect(optInSc.options).toMatchObject({ showControls: true, showSummary: true });
    expect(optInSc.interactionInstructions).toContain("block picker");
    expect((optInRes.content as Array<{ text: string }>)[0]!.text).toContain("showControls=true");

    const badRes = await conn.client.callTool({
      name: "show_plot",
      arguments: {
        datasetPath,
        view: "parallel",
        options: { showControls: "false" },
      },
    });
    expect(badRes.isError).toBe(true);
    expect(parseErrorPayload(badRes).error.code).toBe("invalid-option");
  });
});
