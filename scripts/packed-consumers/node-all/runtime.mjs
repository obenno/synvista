import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const consumerDir = fileURLToPath(new URL("./", import.meta.url));
const ALL_PACKAGES = [
  "@axonflux/synvista-core",
  "@axonflux/synvista-browser",
  "@axonflux/synvista-mcscan",
  "@axonflux/synvista-shiny",
  "@axonflux/synvista-cli",
  "@axonflux/synvista-mcp",
];

const pkgDir = (name) => join(consumerDir, "node_modules", ...name.split("/"));

// 1. Verify all 6 workspace packages are real installed directories (never symlinks).
for (const name of ALL_PACKAGES) {
  const stats = await lstat(pkgDir(name));
  assert.equal(stats.isSymbolicLink(), false, `${name} must not be a symlink`);
  assert.equal(stats.isDirectory(), true, `${name} must be an installed directory`);
}

// 2. Verify forbidden research deps and internal unexported paths remain sealed.
assert.throws(() => require.resolve("zrender"), { code: "MODULE_NOT_FOUND" });
for (const blocked of [
  "@axonflux/synvista-core/dist/prepared-index.js",
  "@axonflux/synvista-browser/dist/chart.js",
  "@axonflux/synvista-mcscan/dist/parsers.js",
  "@axonflux/synvista-shiny/dist/widget.js",
  "@axonflux/synvista-cli/dist/args.js",
  "@axonflux/synvista-mcp/dist/cache.js",
]) {
  assert.throws(() => require.resolve(blocked), { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
}

// 3. Verify shipped dist artifacts, maps, bundles, bins, and 23 schemas exist on disk.
for (const name of ALL_PACKAGES) {
  for (const rel of [
    "dist/index.js",
    "dist/index.js.map",
    "dist/index.d.ts",
    "dist/index.d.ts.map",
  ]) {
    await lstat(join(pkgDir(name), rel));
  }
}
for (const rel of ["dist/node.js", "dist/node.js.map", "dist/node.d.ts", "dist/node.d.ts.map"]) {
  await lstat(join(pkgDir("@axonflux/synvista-mcscan"), rel));
}
await lstat(join(pkgDir("@axonflux/synvista-browser"), "dist/bundle/synvista-browser.js"));
await lstat(join(pkgDir("@axonflux/synvista-browser"), "dist/bundle/synvista-browser.js.map"));
await lstat(join(pkgDir("@axonflux/synvista-shiny"), "dist/bundle/synvista-shiny.js"));
await lstat(join(pkgDir("@axonflux/synvista-shiny"), "dist/bundle/synvista-shiny.js.map"));
await lstat(join(pkgDir("@axonflux/synvista-cli"), "dist/bin.js"));
await lstat(join(pkgDir("@axonflux/synvista-cli"), "dist/assets/synvista-browser.js"));
await lstat(join(pkgDir("@axonflux/synvista-cli"), "dist/assets/synvista-browser.js.map"));
await lstat(join(pkgDir("@axonflux/synvista-mcp"), "dist/bin.js"));
await lstat(join(pkgDir("@axonflux/synvista-mcp"), "dist/assets/synvista-browser.js"));
await lstat(join(pkgDir("@axonflux/synvista-mcp"), "dist/assets/synvista-browser.js.map"));

// 4. Recursively scan EVERY dist/**/*.d.ts in @axonflux/synvista-browser AND @axonflux/synvista-shiny for zero pixi.js leaks.
async function collectDtsFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await collectDtsFiles(full)));
    else if (entry.name.endsWith(".d.ts")) out.push(full);
  }
  return out;
}

for (const [pkgName, requiredDts] of [
  [
    "@axonflux/synvista-browser",
    [
      "index.d.ts",
      "types.d.ts",
      "linking.d.ts",
      "density-types.d.ts",
      "micro-types.d.ts",
      "dotplot-types.d.ts",
    ],
  ],
  [
    "@axonflux/synvista-shiny",
    [
      "index.d.ts",
      "types.d.ts",
      "columnar.d.ts",
      "linking-registry.d.ts",
      "shiny-bridge.d.ts",
      "widget.d.ts",
    ],
  ],
]) {
  const distDir = join(pkgDir(pkgName), "dist");
  const dtsFiles = await collectDtsFiles(distDir);
  assert.ok(dtsFiles.length >= requiredDts.length, `${pkgName}: expected dist/**/*.d.ts files`);
  const relSet = new Set(dtsFiles.map((p) => p.slice(distDir.length + 1).replaceAll("\\", "/")));
  for (const expected of requiredDts) {
    assert.ok(relSet.has(expected), `${pkgName} missing dist/${expected}`);
  }
  for (const dtsPath of dtsFiles) {
    const dtsText = await readFile(dtsPath, "utf8");
    const withoutComments = dtsText.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    assert.equal(
      withoutComments.includes("pixi.js") || withoutComments.includes("@pixi/"),
      false,
      `${dtsPath} must not import or reference pixi.js/@pixi/ types`,
    );
  }
}

for (const asset of [
  "dataset",
  "dataset-reference",
  "diagnostic",
  "validation-result",
  "annotation-feature",
  "feature-ref",
  "dataset-summary",
  "region-request",
  "region-selection",
  "block-id",
  "block-selection",
  "one-best-hit-request",
  "one-best-hit-reduction",
  "layout-options",
  "parallel-geometry",
  "circular-layout-options",
  "circular-geometry",
  "density-layout-options",
  "density-geometry",
  "micro-layout-options",
  "micro-geometry",
  "dotplot-layout-options",
  "dotplot-geometry",
]) {
  const schemaPath = require.resolve(`@axonflux/synvista-core/schemas/${asset}.schema.json`);
  const schema = JSON.parse(await readFile(schemaPath, "utf8"));
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");
}

// 5. Undefine browser & Shiny globals before bare Node ESM import of all 6 packages.
for (const name of [
  "window",
  "document",
  "navigator",
  "HTMLElement",
  "HTMLCanvasElement",
  "ResizeObserver",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "devicePixelRatio",
  "matchMedia",
  "Shiny",
  "HTMLWidgets",
]) {
  Object.defineProperty(globalThis, name, { configurable: true, value: undefined });
}

const core = await import("@axonflux/synvista-core");
const browser = await import("@axonflux/synvista-browser");
const mcscan = await import("@axonflux/synvista-mcscan");
const mcscanNode = await import("@axonflux/synvista-mcscan/node");
const shiny = await import("@axonflux/synvista-shiny");
const cli = await import("@axonflux/synvista-cli");
const mcp = await import("@axonflux/synvista-mcp");
const version = JSON.parse(
  await readFile(join(pkgDir("@axonflux/synvista-core"), "package.json")),
).version;
assert.equal(mcscan.MCSCAN_CONVERTER_VERSION, version);
assert.equal(cli.CLI_VERSION, version);
assert.equal(mcp.SERVER_VERSION, version);

assert.deepEqual(Object.keys(core).sort(), [
  "DEFAULT_DENSITY_SVG_COLORS",
  "DEFAULT_DOTPLOT_MAX_VECTOR_POINTS",
  "DEFAULT_MICRO_SVG_COLORS",
  "circularChordWindingNumber",
  "decomposeCircularChord",
  "densityBpToX",
  "densityXToBp",
  "distanceToCircularChordBoundary",
  "escapeXml",
  "formatSvgNumber",
  "hitTestCircularChord",
  "interpolateDensityHexColor",
  "layoutCircular",
  "layoutDensity",
  "layoutDotplot",
  "layoutMicro",
  "layoutParallel",
  "listBlocks",
  "lookupFeature",
  "pickCircularChord",
  "pickDensityBin",
  "pointOnCircle",
  "prepareDataset",
  "reduceOneBestHit",
  "schemaVersion",
  "selectBlock",
  "selectRegions",
  "serializeCircularSvg",
  "serializeDensitySvg",
  "serializeDotplotSvg",
  "serializeMicroSvg",
  "serializeParallelSvg",
  "summarizeDataset",
  "svgDocument",
  "svgElement",
  "svgLayer",
  "svgText",
  "validateDataset",
]);
assert.deepEqual(Object.keys(browser).sort(), [
  "DEFAULT_CHART_COLORS",
  "DEFAULT_DENSITY_COLORS",
  "DEFAULT_DOTPLOT_COLORS",
  "DEFAULT_MICRO_CHART_COLORS",
  "HEX_COLOR_PATTERN",
  "SHINYSYN_CHART_COLORS",
  "SHINYSYN_CHART_STYLE",
  "createCircularChart",
  "createDensityChart",
  "createDotplotChart",
  "createMicroChart",
  "createParallelChart",
  "downloadBlob",
  "linkDensityMicro",
  "linkMacroDensityMicro",
]);
assert.deepEqual(Object.keys(mcscan).sort(), [
  "MCSCAN_CONVERTER_VERSION",
  "convertMcscan",
  "parseAnchors",
  "parseBed",
  "parseChromSizes",
  "sha256Utf8",
]);
assert.deepEqual(Object.keys(mcscanNode).sort(), [
  "loadAnchorsFile",
  "loadBedFile",
  "loadChromSizesFile",
  "loadMcscanFiles",
  "readUtf8File",
]);
assert.deepEqual(Object.keys(shiny).sort(), [
  "DEFAULT_CHART_FACTORIES",
  "SYNVISTA_COLUMNAR_FORMAT",
  "SYNVISTA_PROXY_MESSAGE_TYPE",
  "createLinkRegistry",
  "createSynvistaBridge",
  "createSynvistaWidget",
  "packSynvistaColumnar",
  "prepareSynvistaPayload",
  "unpackSynvistaPayload",
]);
assert.deepEqual(Object.keys(cli).sort(), [
  "CLI_VERSION",
  "EXIT_DOMAIN_ERROR",
  "EXIT_OK",
  "EXIT_USAGE_OR_IO_ERROR",
  "runCli",
]);
assert.deepEqual(Object.keys(mcp).sort(), [
  "DEFAULT_MAX_APP_DATASET_BYTES",
  "DEFAULT_MAX_CACHE_ENTRIES",
  "DEFAULT_MAX_INLINE_SVG_BYTES",
  "DEFAULT_MAX_READ_BYTES",
  "DEFAULT_PAGINATION_LIMIT",
  "MAX_CACHE_ENTRIES_LIMIT",
  "MAX_PAGINATION_LIMIT",
  "MCP_APP_MIME_TYPE",
  "MCP_APP_RESOURCE_URI",
  "SERVER_NAME",
  "SERVER_VERSION",
  "createSynvistaMcpServer",
  "formatCliHelp",
  "parseCliArgs",
]);

// 6. Exercise @axonflux/synvista-core, @axonflux/synvista-browser headless, @axonflux/synvista-mcscan/node, and @axonflux/synvista-shiny columnar unpack.
const workTmp = await mkdtemp(join(tmpdir(), "synvista-packed-node-all-"));
const outDir = join(workTmp, "out");
await mkdir(outDir, { recursive: true });

try {
  const qBedPath = join(workTmp, "query.bed");
  const sBedPath = join(workTmp, "subject.bed");
  const seedPath = join(workTmp, "seed.anchors");
  const qSizesPath = join(workTmp, "query.chrom.sizes");
  const sSizesPath = join(workTmp, "subject.chrom.sizes");

  await writeFile(qBedPath, "Q1\t10\t100\tqf1\t0\t+\nQ1\t150\t240\tqf2\t0\t-\n");
  await writeFile(sBedPath, "S1\t120\t260\tsf1\t0\t-\nS1\t320\t480\tsf2\t0\t+\n");
  await writeFile(seedPath, "###\nqf1\tsf1\t250\nqf2\tsf2\t310\n");
  await writeFile(qSizesPath, "Q1\t295\n");
  await writeFile(sSizesPath, "S1\t585\n");

  const loadedMcscan = await mcscanNode.loadMcscanFiles({
    datasetId: "packed-mcscan-node",
    revision: "r1",
    query: { bedPath: qBedPath, assemblyId: "aq", chromSizesPath: qSizesPath },
    subject: { bedPath: sBedPath, assemblyId: "as", chromSizesPath: sSizesPath },
    seedPath,
    scoreDefinition: { id: "bitscore", name: "Bitscore", direction: "higher" },
    allowRoots: [workTmp],
  });
  assert.equal(loadedMcscan.ok, true);
  assert.equal(loadedMcscan.dataset.blocks.length, 1);

  const prepared = core.prepareDataset(loadedMcscan.dataset);
  assert.equal(prepared.ok, true);
  assert.equal(core.summarizeDataset(prepared.value).counts.blocks, 1);

  // @axonflux/synvista-browser global-free headless diagnostics
  for (const [label, res] of [
    ["parallel", await browser.createParallelChart(null, { dataset: prepared.value, label: "p" })],
    ["circular", await browser.createCircularChart(null, { dataset: prepared.value, label: "c" })],
    ["density", await browser.createDensityChart(null, { dataset: prepared.value, label: "d" })],
    [
      "micro",
      await browser.createMicroChart(null, {
        dataset: prepared.value,
        label: "m",
        queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 295 },
      }),
    ],
    ["dotplot", await browser.createDotplotChart(null, { dataset: prepared.value, label: "dp" })],
  ]) {
    assert.equal(res.ok, false, `${label}: expected invalid-container`);
    assert.equal(res.diagnostics[0].code, "invalid-container");
  }

  // @axonflux/synvista-shiny global-free columnar pack/unpack/prepare + bridge creation in Node
  const packedCol = shiny.packSynvistaColumnar(loadedMcscan.dataset);
  assert.equal(packedCol.format, shiny.SYNVISTA_COLUMNAR_FORMAT);
  const unpacked = shiny.unpackSynvistaPayload(packedCol);
  assert.equal(unpacked.ok, true);
  const prepShiny = shiny.prepareSynvistaPayload(packedCol);
  assert.equal(prepShiny.ok, true);
  assert.equal(prepShiny.value.fingerprint, prepared.value.fingerprint);
  const bridge = shiny.createSynvistaBridge({ shiny: null });
  assert.equal(bridge.attachShiny(), false);
  bridge.dispose();

  // 7. Execute installed `synvista` CLI binary across convert, validate, summarize, and render!
  const synvistaBin = join(consumerDir, "node_modules/.bin/synvista");
  assert.equal(
    execFileSync(synvistaBin, ["--version"], { encoding: "utf8" }).trim(),
    `synvista ${version}`,
  );
  const cliDatasetPath = join(outDir, "cli-dataset.json");
  const convertReceipt = JSON.parse(
    execFileSync(
      synvistaBin,
      [
        "convert",
        "--query-bed",
        qBedPath,
        "--subject-bed",
        sBedPath,
        "--seed",
        seedPath,
        "--query-chrom-sizes",
        qSizesPath,
        "--subject-chrom-sizes",
        sSizesPath,
        "--dataset-id",
        "packed-cli-ds",
        "--score-definition",
        "bitscore",
        "--score-direction",
        "higher",
        "--out",
        cliDatasetPath,
      ],
      { cwd: consumerDir, encoding: "utf8" },
    ),
  );
  assert.equal(convertReceipt.ok, true);
  assert.match(convertReceipt.sha256, /^[\da-f]{64}$/);

  const validateOut = JSON.parse(
    execFileSync(synvistaBin, ["validate", cliDatasetPath, "--summary-only"], {
      cwd: consumerDir,
      encoding: "utf8",
    }),
  );
  assert.equal(validateOut.ok, true);

  const summarizeOut = JSON.parse(
    execFileSync(synvistaBin, ["summarize", cliDatasetPath], {
      cwd: consumerDir,
      encoding: "utf8",
    }),
  );
  assert.equal(summarizeOut.ok, true);
  assert.equal(summarizeOut.summary.counts.blocks, 1);
  assert.equal(summarizeOut.dataset.datasetId, "packed-cli-ds");

  const parallelSvg = execFileSync(
    synvistaBin,
    ["render", "parallel", cliDatasetPath, "--width", "640", "--height", "320"],
    { cwd: consumerDir, encoding: "utf8" },
  );
  assert.equal(parallelSvg.includes("<svg"), true);
  assert.equal(parallelSvg.includes("foreignObject"), false);

  const parallelHtml = execFileSync(
    synvistaBin,
    ["render", "parallel", cliDatasetPath, "--format", "html", "--width", "640", "--height", "320"],
    { cwd: consumerDir, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
  );
  assert.equal(parallelHtml.startsWith("<!DOCTYPE html>\n"), true);
  assert.equal(parallelHtml.includes("SynVistaBrowser"), true);
  assert.equal(parallelHtml.includes('id="synvista-payload"'), true);

  const linkedHtmlPath = join(outDir, "packed-linked.html");
  const linkedReceipt = JSON.parse(
    execFileSync(synvistaBin, ["render", "linked", cliDatasetPath, "--out", linkedHtmlPath], {
      cwd: consumerDir,
      encoding: "utf8",
    }),
  );
  assert.equal(linkedReceipt.ok, true);
  assert.equal(linkedReceipt.format, "html");
  assert.equal(linkedReceipt.view, "linked");
  const linkedHtml = await readFile(linkedHtmlPath, "utf8");
  assert.equal(linkedHtml.includes("synvista-chart-macro"), true);
  assert.equal(linkedHtml.includes("synvista-chart-density"), true);
  assert.equal(linkedHtml.includes("synvista-chart-micro"), true);

  const exampleList = JSON.parse(
    execFileSync(synvistaBin, ["example", "list"], { cwd: consumerDir, encoding: "utf8" }),
  );
  assert.equal(exampleList.ok, true);
  assert.equal(exampleList.examples.length, 6);
  const exampleDir = join(outDir, "bundled-examples");
  const exampleCopy = JSON.parse(
    execFileSync(synvistaBin, ["example", "copy", exampleDir], {
      cwd: consumerDir,
      encoding: "utf8",
    }),
  );
  assert.equal(exampleCopy.ok, true);
  assert.equal(exampleCopy.files.length, 6);

  // 8. Execute installed `synvista-mcp` stdio binary: JSON-RPC handshake + tools/list + tools/call!
  const synvistaMcpBin = join(consumerDir, "node_modules/.bin/synvista-mcp");
  await verifyMcpStdioBinary(synvistaMcpBin, consumerDir, workTmp, outDir, cliDatasetPath);
} finally {
  await rm(workTmp, { recursive: true, force: true });
}

async function verifyMcpStdioBinary(binPath, cwd, allowRoot, outputDir, datasetPath) {
  const child = spawn(binPath, ["--allow-root", allowRoot, "--output-dir", outputDir], {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
  });

  const stderrChunks = [];
  child.stderr.on("data", (chunk) => stderrChunks.push(chunk.toString("utf8")));

  let stdoutBuf = "";
  const pending = new Map();
  child.stdout.on("data", (chunk) => {
    stdoutBuf += chunk.toString("utf8");
    let nlIdx;
    while ((nlIdx = stdoutBuf.indexOf("\n")) !== -1) {
      const line = stdoutBuf.slice(0, nlIdx).trim();
      stdoutBuf = stdoutBuf.slice(nlIdx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        const resolver = pending.get(msg.id);
        pending.delete(msg.id);
        resolver(msg);
      }
    }
  });

  const sendRpc = (id, method, params) =>
    new Promise((resolveRpc, rejectRpc) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        rejectRpc(
          new Error(`MCP stdio timeout on ${method} (id=${id}). stderr: ${stderrChunks.join("")}`),
        );
      }, 15_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolveRpc(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    });

  const sendNotification = (method, params) => {
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
  };

  try {
    const initRes = await sendRpc(1, "initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "packed-consumer", version: "0.0.0" },
    });
    assert.equal(initRes.error, undefined, `initialize error: ${JSON.stringify(initRes.error)}`);
    assert.equal(initRes.result.serverInfo.name, "synvista-mcp");
    assert.equal(initRes.result.serverInfo.version, version);

    sendNotification("notifications/initialized", {});

    const listRes = await sendRpc(2, "tools/list", {});
    assert.equal(listRes.error, undefined);
    assert.equal(listRes.result.tools.length, 13);

    const resourcesListRes = await sendRpc(10, "resources/list", {});
    assert.equal(resourcesListRes.error, undefined);
    const viewerResource = resourcesListRes.result.resources.find(
      (r) => r.uri === "ui://synvista/viewer.html",
    );
    assert.ok(viewerResource, "Expected ui://synvista/viewer.html in resources/list");
    assert.equal(viewerResource.mimeType, "text/html;profile=mcp-app");

    const readViewerRes = await sendRpc(11, "resources/read", {
      uri: "ui://synvista/viewer.html",
    });
    assert.equal(readViewerRes.error, undefined);
    const viewerContent = readViewerRes.result.contents[0];
    assert.equal(viewerContent.mimeType, "text/html;profile=mcp-app");
    assert.equal(viewerContent.text.startsWith("<!DOCTYPE html>\n"), true);
    assert.equal(viewerContent.text.includes("SynVistaBrowser"), true);
    assert.deepEqual(viewerContent._meta, { ui: { csp: {} } });

    const loadRes = await sendRpc(3, "tools/call", {
      name: "load_dataset",
      arguments: { datasetPath },
    });
    assert.equal(loadRes.error, undefined);
    assert.notEqual(loadRes.result.isError, true, JSON.stringify(loadRes.result));
    const refId = loadRes.result.structuredContent.datasetRef.refId;
    assert.equal(typeof refId, "string");

    const sumRes = await sendRpc(4, "tools/call", {
      name: "summarize_dataset",
      arguments: { datasetRef: refId },
    });
    assert.equal(sumRes.error, undefined);
    assert.notEqual(sumRes.result.isError, true);
    assert.equal(sumRes.result.structuredContent.summary.counts.blocks, 1);

    const renderRes = await sendRpc(5, "tools/call", {
      name: "render_svg",
      arguments: {
        datasetRef: refId,
        view: "parallel",
        width: 640,
        height: 320,
        outputPath: "packed-mcp.svg",
      },
    });
    assert.equal(renderRes.error, undefined);
    assert.notEqual(renderRes.result.isError, true);
    const writtenPath = renderRes.result.structuredContent.artifact.path;
    const svg = await readFile(writtenPath, "utf8");
    assert.equal(svg.includes("<svg"), true);
    assert.equal(svg.includes("foreignObject"), false);

    const renderHtmlRes = await sendRpc(6, "tools/call", {
      name: "render_html",
      arguments: {
        datasetRef: refId,
        view: "linked",
        outputPath: "packed-mcp-linked.html",
      },
    });
    assert.equal(renderHtmlRes.error, undefined);
    assert.notEqual(renderHtmlRes.result.isError, true, JSON.stringify(renderHtmlRes.result));
    const htmlPath = renderHtmlRes.result.structuredContent.artifact.path;
    assert.equal(renderHtmlRes.result.structuredContent.viewer.options.showControls, false);
    assert.equal(
      typeof renderHtmlRes.result.structuredContent.interactionInstructions === "string" &&
        renderHtmlRes.result.structuredContent.interactionInstructions.includes(
          "Interactive controls:",
        ),
      true,
    );
    const html = await readFile(htmlPath, "utf8");
    assert.equal(html.startsWith("<!DOCTYPE html>\n"), true);
    assert.equal(html.includes("SynVistaBrowser"), true);
    assert.equal(html.includes("synvista-chart-micro"), true);
    assert.equal(html.includes('id="synvista-instructions"'), true);

    const previewRes = await sendRpc(7, "tools/call", {
      name: "show_plot",
      arguments: {
        datasetRef: refId,
        view: "linked",
        title: "Packed Preview",
      },
    });
    assert.equal(previewRes.error, undefined);
    assert.notEqual(previewRes.result.isError, true, JSON.stringify(previewRes.result));
    assert.equal(previewRes.result.structuredContent.mode, "inline-ui");
    assert.equal(previewRes.result.structuredContent.view, "linked");
    assert.equal(previewRes.result.structuredContent.options.showControls, false);
    assert.equal(
      typeof previewRes.result.structuredContent.interactionInstructions === "string" &&
        previewRes.result.structuredContent.interactionInstructions.includes(
          "Interactive controls:",
        ),
      true,
    );

    const fetchRes = await sendRpc(8, "tools/call", {
      name: "fetch_app_dataset",
      arguments: { datasetRef: refId },
    });
    assert.equal(fetchRes.error, undefined);
    assert.notEqual(fetchRes.result.isError, true, JSON.stringify(fetchRes.result));
    assert.equal(fetchRes.result.structuredContent.dataset.datasetId, "packed-cli-ds");
  } finally {
    child.stdin.end();
    await new Promise((resolveExit) => {
      if (child.exitCode !== null) {
        resolveExit();
        return;
      }
      const killTimer = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // Ignore already exited.
        }
        resolveExit();
      }, 3_000);
      child.once("exit", () => {
        clearTimeout(killTimer);
        resolveExit();
      });
      child.kill("SIGTERM");
    });
  }
}
