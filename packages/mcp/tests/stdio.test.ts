import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { afterEach, describe, expect, test } from "vitest";
import { MCP_APP_MIME_TYPE, MCP_APP_RESOURCE_URI, parseCliArgs } from "../src/index.js";
import { createScoredCanonicalDataset, createTempWorkspace } from "./helpers.js";

const execFileAsync = promisify(execFile);
const binPath = fileURLToPath(new URL("../dist/bin.js", import.meta.url));
const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) await fn();
  }
});

describe("@axonflux/synvista-mcp Slice 7: CLI flags and real synvista-mcp stdio subprocess", () => {
  test("parseCliArgs supports repeatable --allow-root and numeric bounds", () => {
    const parsed = parseCliArgs([
      "--allow-root",
      "/tmp/a",
      "--allow-root",
      "/tmp/b",
      "--output-dir",
      "/tmp/out",
      "--allow-write",
      "--max-cache-entries",
      "32",
      "--max-inline-svg-bytes",
      "1024",
      "--max-read-bytes",
      "4096",
      "--max-app-dataset-bytes",
      "8192",
    ]);
    expect(parsed.help).toBe(false);
    expect(parsed.version).toBe(false);
    expect(parsed.options).toEqual({
      allowRoots: ["/tmp/a", "/tmp/b"],
      outputDir: "/tmp/out",
      allowWrite: true,
      maxCacheEntries: 32,
      maxInlineSvgBytes: 1024,
      maxReadBytes: 4096,
      maxAppDatasetBytes: 8192,
    });

    expect(parseCliArgs(["--help"]).help).toBe(true);
    expect(parseCliArgs(["-v"]).version).toBe(true);
    expect(() => parseCliArgs(["--max-cache-entries", "0"])).toThrow();
    expect(() => parseCliArgs(["--max-cache-entries", "abc"])).toThrow();
    expect(() => parseCliArgs(["--unknown-flag"])).toThrow();
  });

  test("synvista-mcp --help, --version, and invalid flags behave cleanly without stdout noise", async () => {
    const helpRes = await execFileAsync(process.execPath, [binPath, "--help"]);
    expect(helpRes.stdout).toBe("");
    expect(helpRes.stderr).toContain("synvista-mcp");
    expect(helpRes.stderr).toContain("--allow-root");
    expect(helpRes.stderr).toContain("--max-app-dataset-bytes");

    const verRes = await execFileAsync(process.execPath, [binPath, "--version"]);
    expect(verRes.stdout).toBe("");
    expect(verRes.stderr.trim()).toBe("synvista-mcp 0.2.2");

    let exitCode: number | undefined;
    let stderrText = "";
    try {
      await execFileAsync(process.execPath, [binPath, "--bogus-flag"]);
    } catch (err) {
      const e = err as { code?: number; stderr?: string };
      exitCode = e.code;
      stderrText = e.stderr ?? "";
    }
    expect(exitCode).toBe(2);
    expect(stderrText).toContain("synvista-mcp:");
  });

  test("spawns real synvista-mcp stdio server and executes handshake, tool calls, render, and security guard", async () => {
    const allowed = await createTempWorkspace();
    const outDir = await createTempWorkspace();
    const outside = await createTempWorkspace();
    cleanups.push(allowed.cleanup, outDir.cleanup, outside.cleanup);

    const datasetPath = await allowed.writeJson("stdio.json", createScoredCanonicalDataset());
    const outsidePath = await outside.writeJson("outside.json", createScoredCanonicalDataset());

    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [binPath, "--allow-root", allowed.dir, "--output-dir", outDir.dir],
      stderr: "pipe",
    });
    const client = new Client({ name: "stdio-e2e-client", version: "0.0.0" });
    cleanups.push(async () => {
      await client.close();
      await transport.close();
    });

    await client.connect(transport);

    const { tools } = await client.listTools();
    expect(tools).toHaveLength(13);

    const { resources } = await client.listResources();
    const viewerResource = resources.find((r) => r.uri === MCP_APP_RESOURCE_URI);
    expect(viewerResource).toBeDefined();
    expect(viewerResource?.mimeType).toBe(MCP_APP_MIME_TYPE);

    const readViewer = await client.readResource({ uri: MCP_APP_RESOURCE_URI });
    expect(readViewer.contents).toHaveLength(1);
    const viewerContent = readViewer.contents[0] as {
      uri: string;
      mimeType?: string;
      text?: string;
      _meta?: { ui?: { csp?: Record<string, unknown> } };
    };
    expect(viewerContent.mimeType).toBe(MCP_APP_MIME_TYPE);
    expect(viewerContent.text?.startsWith("<!DOCTYPE html>\n")).toBe(true);
    expect(viewerContent.text).toContain("SynVistaBrowser");
    expect(viewerContent._meta?.ui?.csp).toEqual({});

    const loadRes = await client.callTool({
      name: "load_dataset",
      arguments: { datasetPath },
    });
    expect(loadRes.isError, JSON.stringify(loadRes.content)).not.toBe(true);
    const refId = (loadRes.structuredContent as { datasetRef: { refId: string } }).datasetRef.refId;

    const previewRes = await client.callTool({
      name: "show_plot",
      arguments: { datasetRef: refId, view: "linked", title: "Stdio Inline Preview" },
    });
    expect(previewRes.isError, JSON.stringify(previewRes.content)).not.toBe(true);
    expect(previewRes.structuredContent).toMatchObject({
      mode: "inline-ui",
      view: "linked",
      title: "Stdio Inline Preview",
      cacheHit: true,
    });

    const fetchRes = await client.callTool({
      name: "fetch_app_dataset",
      arguments: { datasetRef: refId },
    });
    expect(fetchRes.isError, JSON.stringify(fetchRes.content)).not.toBe(true);
    const fetchData = fetchRes.structuredContent as {
      bytes: number;
      dataset: { datasetId: string };
    };
    expect(fetchData.bytes).toBeGreaterThan(100);
    expect(fetchData.dataset.datasetId).toBe("mcp-scored-test");

    const sumRes = await client.callTool({
      name: "summarize_dataset",
      arguments: { datasetRef: refId },
    });
    expect(sumRes.isError).not.toBe(true);
    expect(
      (sumRes.structuredContent as { summary: { counts: { blocks: number } } }).summary.counts
        .blocks,
    ).toBe(3);

    const renderRes = await client.callTool({
      name: "render_svg",
      arguments: {
        datasetRef: refId,
        view: "parallel",
        width: 640,
        height: 320,
        outputPath: "stdio-figure.svg",
      },
    });
    expect(renderRes.isError, JSON.stringify(renderRes.content)).not.toBe(true);
    const writtenPath = (renderRes.structuredContent as { artifact: { path: string } }).artifact
      .path;
    expect(writtenPath).toContain("stdio-figure.svg");
    expect(await readFile(writtenPath, "utf8")).toContain("<svg");

    const htmlRes = await client.callTool({
      name: "render_html",
      arguments: {
        datasetRef: refId,
        view: "linked",
        outputPath: "stdio-linked.html",
      },
    });
    expect(htmlRes.isError, JSON.stringify(htmlRes.content)).not.toBe(true);
    const writtenHtmlPath = (htmlRes.structuredContent as { artifact: { path: string } }).artifact
      .path;
    expect(writtenHtmlPath).toContain("stdio-linked.html");
    const htmlText = await readFile(writtenHtmlPath, "utf8");
    expect(htmlText.startsWith("<!DOCTYPE html>\n")).toBe(true);
    expect(htmlText).toContain("SynVistaBrowser");

    // Security guard active over stdio
    const blockedRes = await client.callTool({
      name: "load_dataset",
      arguments: { datasetPath: outsidePath },
    });
    expect(blockedRes.isError).toBe(true);
    expect((blockedRes.content as Array<{ text: string }>)[0]!.text).toContain("path-not-allowed");

    // Also verify non-permitted write path fails over stdio
    const blockedWrite = await client.callTool({
      name: "render_svg",
      arguments: {
        datasetRef: refId,
        view: "parallel",
        outputPath: join(outside.dir, "nope.svg"),
      },
    });
    expect(blockedWrite.isError).toBe(true);
  });
});
