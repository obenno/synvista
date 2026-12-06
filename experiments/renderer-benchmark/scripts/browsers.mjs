import { execFileSync, spawn } from "node:child_process";
import crypto from "node:crypto";
import { once } from "node:events";
import { accessSync, constants as fsConstants } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const PRESENTATION_EVENT_PATTERNS = [
  /^PipelineReporter$/i,
  /^SwapBuffers$/i,
  /SwapBuffers$/i,
  /^Presentation$/i,
  /DisplayCompositor/i,
  /DrawAndSwap$/i,
  /^DrawFrame$/i,
  /DirectRenderer::DrawFrame$/i,
];

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".map": "application/json; charset=utf-8",
};

export const CDP_TRACE_CATEGORIES = [
  "devtools.timeline",
  "blink.user_timing",
  "cc",
  "viz",
  "gpu",
  "latencyInfo",
  "benchmark",
];

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function isCompositorPresentationEvent(ev) {
  if (!ev || typeof ev !== "object" || typeof ev.name !== "string" || typeof ev.ts !== "number") {
    return false;
  }
  const name = ev.name;
  const matched = PRESENTATION_EVENT_PATTERNS.some((re) => re.test(name));
  if (!matched) {
    return false;
  }
  if (/^PipelineReporter$/i.test(name)) {
    const state = ev.args?.chrome_frame_reporter?.state;
    if (
      typeof state === "string" &&
      (state.includes("DROPPED") || state.includes("NO_UPDATE_DESIRED"))
    ) {
      return false;
    }
  }
  return true;
}

function eventEndTsUs(ev) {
  const dur = typeof ev.dur === "number" && Number.isFinite(ev.dur) && ev.dur > 0 ? ev.dur : 0;
  return ev.ts + dur;
}

export function parseChromePresentationTrace(
  traceEvents,
  startMarkName,
  commitMarkName,
  options = {},
) {
  const events = Array.isArray(traceEvents) ? traceEvents : [];
  const starts = [];
  const commits = [];
  const presentations = [];

  for (const ev of events) {
    if (!ev || typeof ev !== "object" || typeof ev.ts !== "number" || !Number.isFinite(ev.ts)) {
      continue;
    }
    if (ev.name === startMarkName) {
      starts.push(ev);
    } else if (ev.name === commitMarkName) {
      commits.push(ev);
    } else if (isCompositorPresentationEvent(ev)) {
      presentations.push(ev);
    }
  }

  starts.sort((a, b) => a.ts - b.ts);
  commits.sort((a, b) => a.ts - b.ts);
  presentations.sort((a, b) => eventEndTsUs(a) - eventEndTsUs(b));

  const pairs = [];
  let commitCursor = 0;
  for (let i = 0; i < starts.length; i++) {
    const startEv = starts[i];
    const nextStartTs = i + 1 < starts.length ? starts[i + 1].ts : Number.POSITIVE_INFINITY;
    while (commitCursor < commits.length && commits[commitCursor].ts < startEv.ts) {
      commitCursor++;
    }
    if (commitCursor >= commits.length || commits[commitCursor].ts > nextStartTs) {
      continue;
    }
    const commitEv = commits[commitCursor];
    commitCursor++;

    const presentEv = presentations.find((ev) => eventEndTsUs(ev) >= commitEv.ts) ?? null;
    const presentTsUs = presentEv ? eventEndTsUs(presentEv) : null;
    const semanticCommitMs = (commitEv.ts - startEv.ts) / 1000;
    const presentationMs = presentTsUs !== null ? (presentTsUs - startEv.ts) / 1000 : null;
    const commitToPresentMs = presentTsUs !== null ? (presentTsUs - commitEv.ts) / 1000 : null;

    pairs.push({
      startTsUs: startEv.ts,
      commitTsUs: commitEv.ts,
      presentTsUs,
      semanticCommitMs,
      presentationMs,
      commitToPresentMs,
      presentationEventName: presentEv ? presentEv.name : null,
    });
  }

  let frameIntervalMs =
    typeof options.displayRefreshHz === "number" &&
    Number.isFinite(options.displayRefreshHz) &&
    options.displayRefreshHz > 0
      ? 1000 / options.displayRefreshHz
      : null;

  if (frameIntervalMs === null && presentations.length >= 2) {
    const deltas = [];
    for (let i = 1; i < presentations.length; i++) {
      const dMs = (eventEndTsUs(presentations[i]) - eventEndTsUs(presentations[i - 1])) / 1000;
      if (dMs >= 4 && dMs <= 40) {
        deltas.push(dMs);
      }
    }
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      frameIntervalMs = deltas[Math.floor(deltas.length / 2)];
    }
  }
  if (frameIntervalMs === null) {
    frameIntervalMs = 1000 / 60;
  }

  const quantizationUncertaintyMs = 0.5 * frameIntervalMs;
  const latest = pairs.length > 0 ? pairs[pairs.length - 1] : null;
  const hasPresentationEvidence = pairs.some((p) => p.presentTsUs !== null);

  return {
    hasPresentationEvidence,
    semanticCommitMs: latest ? latest.semanticCommitMs : null,
    presentationMs: latest ? latest.presentationMs : null,
    commitToPresentMs: latest ? latest.commitToPresentMs : null,
    presentationEventName: latest ? latest.presentationEventName : null,
    frameIntervalMs,
    quantizationUncertaintyMs,
    pairs,
  };
}

function estimateFrameIntervalMs(presentations, displayRefreshHz) {
  if (
    typeof displayRefreshHz === "number" &&
    Number.isFinite(displayRefreshHz) &&
    displayRefreshHz > 0
  ) {
    return 1000 / displayRefreshHz;
  }
  if (presentations.length >= 2) {
    const deltas = [];
    for (let i = 1; i < presentations.length; i++) {
      const dMs = (eventEndTsUs(presentations[i]) - eventEndTsUs(presentations[i - 1])) / 1000;
      if (dMs >= 4 && dMs <= 40) {
        deltas.push(dMs);
      }
    }
    if (deltas.length > 0) {
      deltas.sort((a, b) => a - b);
      return deltas[Math.floor(deltas.length / 2)];
    }
  }
  return 1000 / 60;
}

export function parseChromeStepPresentationTrace(traceEvents, stepIds, options = {}) {
  const events = Array.isArray(traceEvents) ? traceEvents : [];
  const ids = Array.isArray(stepIds) ? stepIds : [];
  const markPrefix = options.markPrefix ?? "synvista:action";

  const startByName = new Map();
  const commitByName = new Map();
  const presentations = [];

  for (const ev of events) {
    if (!ev || typeof ev !== "object" || typeof ev.ts !== "number" || !Number.isFinite(ev.ts)) {
      continue;
    }
    if (typeof ev.name === "string" && ev.name.startsWith(`${markPrefix}-start-`)) {
      const existing = startByName.get(ev.name);
      if (!existing || ev.ts > existing.ts) startByName.set(ev.name, ev);
    } else if (typeof ev.name === "string" && ev.name.startsWith(`${markPrefix}-commit-`)) {
      const existing = commitByName.get(ev.name);
      if (!existing || ev.ts > existing.ts) commitByName.set(ev.name, ev);
    } else if (isCompositorPresentationEvent(ev)) {
      presentations.push(ev);
    }
  }

  presentations.sort((a, b) => eventEndTsUs(a) - eventEndTsUs(b));

  const resolved = ids.map((stepId) => {
    const startEv = startByName.get(`${markPrefix}-start-${stepId}`) ?? null;
    const commitEv = commitByName.get(`${markPrefix}-commit-${stepId}`) ?? null;
    return { stepId, startEv, commitEv };
  });

  const steps = resolved.map((entry, idx) => {
    const { stepId, startEv, commitEv } = entry;
    if (!startEv || !commitEv || commitEv.ts < startEv.ts) {
      return {
        stepId,
        startTsUs: startEv ? startEv.ts : null,
        commitTsUs: commitEv ? commitEv.ts : null,
        presentTsUs: null,
        semanticCommitMs: null,
        presentationMs: null,
        commitToPresentMs: null,
        presentationEventName: null,
      };
    }

    // Bound search window by the next step's commit timestamp so a no-op step
    // without a compositor swap never borrows a subsequent step's presentation event.
    let nextCommitTsUs = Number.POSITIVE_INFINITY;
    for (let j = idx + 1; j < resolved.length; j++) {
      const nc = resolved[j].commitEv;
      if (nc && nc.ts > commitEv.ts) {
        nextCommitTsUs = nc.ts;
        break;
      }
    }

    const presentEv =
      presentations.find((ev) => eventEndTsUs(ev) >= commitEv.ts && ev.ts < nextCommitTsUs) ?? null;
    const presentTsUs = presentEv ? eventEndTsUs(presentEv) : null;
    const semanticCommitMs = (commitEv.ts - startEv.ts) / 1000;
    const presentationMs = presentTsUs !== null ? (presentTsUs - startEv.ts) / 1000 : null;
    const commitToPresentMs = presentTsUs !== null ? (presentTsUs - commitEv.ts) / 1000 : null;

    return {
      stepId,
      startTsUs: startEv.ts,
      commitTsUs: commitEv.ts,
      presentTsUs,
      semanticCommitMs,
      presentationMs,
      commitToPresentMs,
      presentationEventName: presentEv ? presentEv.name : null,
    };
  });

  const frameIntervalMs = estimateFrameIntervalMs(presentations, options.displayRefreshHz);
  return {
    hasPresentationEvidence: steps.some((s) => s.presentTsUs !== null),
    frameIntervalMs,
    quantizationUncertaintyMs: 0.5 * frameIntervalMs,
    steps,
  };
}

export function applyChromeMountPresentationTrace(stageTimings, traceEvents, options = {}) {
  const base = {
    ...stageTimings,
    presentationMs: stageTimings?.presentationMs ?? null,
    firstUsableDisplayFromValidatedMs: stageTimings?.firstUsableDisplayFromValidatedMs ?? null,
    firstUsableDisplayRawMs: stageTimings?.firstUsableDisplayRawMs ?? null,
  };

  const parsed = parseChromePresentationTrace(
    traceEvents,
    "synvista:mount-start",
    "synvista:mount-commit",
    options,
  );
  const latest = parsed.pairs.length > 0 ? parsed.pairs[parsed.pairs.length - 1] : null;
  if (!parsed.hasPresentationEvidence || !latest || latest.presentTsUs === null) {
    return {
      ...base,
      hasPresentationEvidence: false,
    };
  }

  const presentTsUs = latest.presentTsUs;
  const presentationMs = Math.max(0, (presentTsUs - latest.commitTsUs) / 1000);
  const firstUsableDisplayRawMs = Math.max(0, (presentTsUs - latest.startTsUs) / 1000);

  // Use the EARLIEST synvista:validated-snapshot within [mount-start, mount-commit]
  // so shared and independent mounts both anchor to chart 0's validated snapshot and
  // firstUsableDisplayRawMs >= firstUsableDisplayFromValidatedMs >= presentationMs always holds.
  const events = Array.isArray(traceEvents) ? traceEvents : [];
  let earliestValidatedTsUs = null;
  for (const ev of events) {
    if (
      ev &&
      ev.name === "synvista:validated-snapshot" &&
      typeof ev.ts === "number" &&
      Number.isFinite(ev.ts) &&
      ev.ts >= latest.startTsUs &&
      ev.ts <= latest.commitTsUs
    ) {
      if (earliestValidatedTsUs === null || ev.ts < earliestValidatedTsUs) {
        earliestValidatedTsUs = ev.ts;
      }
    }
  }

  const firstUsableDisplayFromValidatedMs =
    earliestValidatedTsUs !== null
      ? Math.max(0, (presentTsUs - earliestValidatedTsUs) / 1000)
      : firstUsableDisplayRawMs;

  return {
    ...base,
    presentationMs,
    firstUsableDisplayRawMs,
    firstUsableDisplayFromValidatedMs,
    hasPresentationEvidence: true,
  };
}

async function loadStaticAssets(distAppDir) {
  const assets = new Map();
  const inventory = {};

  async function walk(dir, relPrefix) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      const urlPath = `${relPrefix}/${entry.name}`;
      if (entry.isDirectory()) {
        await walk(abs, urlPath);
      } else if (entry.isFile()) {
        const body = await readFile(abs);
        const ext = path.extname(entry.name).toLowerCase();
        const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
        assets.set(urlPath, { body, contentType });
        inventory[urlPath] = { sha256: sha256Buffer(body), bytes: body.byteLength };
      }
    }
  }

  await walk(distAppDir, "");
  return { assets, inventory };
}

async function resolveFullReferenceVariantBuffer(fullRefDir, variant) {
  if (!fullRefDir) return null;
  if (variant !== "referenceFiltered" && variant !== "unfiltered") {
    return null;
  }

  const directCandidates = [
    path.join(fullRefDir, `${variant}.json`),
    path.join(fullRefDir, "datasets.json"),
    path.join(fullRefDir, "full.json"),
  ];

  for (const candidatePath of directCandidates) {
    let raw;
    try {
      raw = await readFile(candidatePath, "utf8");
    } catch {
      continue;
    }
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      if ("schemaVersion" in parsed) {
        return Buffer.from(JSON.stringify(parsed), "utf8");
      }
      if (variant in parsed && parsed[variant] && typeof parsed[variant] === "object") {
        return Buffer.from(JSON.stringify(parsed[variant]), "utf8");
      }
      // tools/fixtures/convert.mjs --full writes { [datasetId]: { unfiltered, referenceFiltered } }
      for (const value of Object.values(parsed)) {
        if (value && typeof value === "object" && variant in value) {
          return Buffer.from(JSON.stringify(value[variant]), "utf8");
        }
      }
    }
  }
  return null;
}

export async function startBenchmarkServer({
  distAppDir,
  fullRefDir = null,
  compactDatasetsPath = null,
  host = "127.0.0.1",
}) {
  const { assets, inventory } = await loadStaticAssets(distAppDir);
  const fullRefCache = new Map();
  let compactDatasetsCache = undefined;
  const compactVariantBufCache = new Map();

  const loadCompactDatasets = async () => {
    if (compactDatasetsCache !== undefined) return compactDatasetsCache;
    if (!compactDatasetsPath) {
      compactDatasetsCache = null;
      return null;
    }
    try {
      const raw = await readFile(compactDatasetsPath, "utf8");
      const parsed = JSON.parse(raw);
      compactDatasetsCache = parsed && typeof parsed === "object" ? parsed : null;
    } catch {
      compactDatasetsCache = null;
    }
    return compactDatasetsCache;
  };

  const server = createServer(async (req, res) => {
    try {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Cache-Control": "no-store" }).end();
        return;
      }
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = reqUrl.pathname;

      if (pathname.startsWith("/api/compact-reference/")) {
        const rest = pathname.slice("/api/compact-reference/".length);
        const parts = rest.split("/");
        if (parts.length !== 2) {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Invalid compact reference path");
          return;
        }
        const caseId = decodeURIComponent(parts[0]);
        const variant = decodeURIComponent(parts[1]);
        if (variant !== "referenceFiltered" && variant !== "unfiltered") {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Unknown compact variant");
          return;
        }
        const cacheKey = `${caseId}\0${variant}`;
        let buf = compactVariantBufCache.get(cacheKey);
        if (buf === undefined) {
          const allCompact = await loadCompactDatasets();
          if (
            allCompact &&
            Object.hasOwn(allCompact, caseId) &&
            allCompact[caseId] &&
            typeof allCompact[caseId] === "object" &&
            Object.hasOwn(allCompact[caseId], variant)
          ) {
            buf = Buffer.from(JSON.stringify(allCompact[caseId][variant]), "utf8");
          } else {
            buf = null;
          }
          compactVariantBufCache.set(cacheKey, buf);
        }
        if (!buf) {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Compact reference not found");
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
        res.end(req.method === "HEAD" ? undefined : buf);
        return;
      }

      if (pathname.startsWith("/api/full-reference/")) {
        const variant = decodeURIComponent(pathname.slice("/api/full-reference/".length));
        if (variant !== "referenceFiltered" && variant !== "unfiltered") {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Unknown variant");
          return;
        }
        let buf = fullRefCache.get(variant);
        if (buf === undefined) {
          buf = await resolveFullReferenceVariantBuffer(fullRefDir, variant);
          fullRefCache.set(variant, buf);
        }
        if (!buf) {
          res.writeHead(404, { "Cache-Control": "no-store" }).end("Full reference not available");
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "Cross-Origin-Opener-Policy": "same-origin",
          "Cross-Origin-Embedder-Policy": "require-corp",
          "Cross-Origin-Resource-Policy": "same-origin",
        });
        res.end(req.method === "HEAD" ? undefined : buf);
        return;
      }

      const lookupPath = pathname === "/" ? "/index.html" : pathname;
      const asset = assets.get(lookupPath);
      if (!asset) {
        res.writeHead(404, { "Cache-Control": "no-store" }).end("Not Found");
        return;
      }
      res.writeHead(200, {
        "Content-Type": asset.contentType,
        "Cache-Control": "no-store",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
        "Cross-Origin-Resource-Policy": "same-origin",
      });
      res.end(req.method === "HEAD" ? undefined : asset.body);
    } catch (error) {
      res.writeHead(500, { "Cache-Control": "no-store" }).end(String(error));
    }
  });

  server.listen(0, host);
  await once(server, "listening");
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const url = `http://${host}:${port}/`;

  return {
    url,
    port,
    assetInventory: inventory,
    async close() {
      await new Promise((resolve, reject) => {
        server.close((err) => {
          if (err && err.code !== "ERR_SERVER_NOT_RUNNING") reject(err);
          else resolve();
        });
        server.closeAllConnections();
      });
    },
  };
}

export function buildChromeLaunchArgs({ headless }) {
  // ZERO experimental GPU-enabling flags (S4 strict rule).
  // When headed (!headless), strip Playwright's software/SwiftShader overrides so native vendor GPU defaults apply.
  const ignoreDefaultArgs = headless
    ? []
    : [
        "--use-gl=angle",
        "--use-angle=swiftshader-webgl",
        "--enable-unsafe-swiftshader",
        "--disable-gpu",
        "--ozone-platform=headless",
      ];
  return {
    ignoreDefaultArgs,
    args: ["--no-first-run", "--no-default-browser-check"],
  };
}

function isExecutable(filePath) {
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function queryVersionCommand(binary, args = ["--version"]) {
  try {
    const out = execFileSync(binary, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 10_000,
    });
    return out.trim().split("\n")[0]?.trim() ?? "unknown";
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout).trim() : "";
    if (stdout) return stdout.split("\n")[0]?.trim() ?? "unknown";
    return "unknown";
  }
}

export function resolveNativeChromeBinary() {
  const candidate = process.env.SYNVISTA_CHROME_BIN || "/opt/google/chrome/google-chrome";
  const exists = isExecutable(candidate);
  const versionRaw = exists ? queryVersionCommand(candidate, ["--version"]) : "missing";
  const versionMatch = /(\d+\.\d+\.\d+\.\d+)/.exec(versionRaw);
  return {
    binaryPath: candidate,
    exists,
    version: versionMatch ? versionMatch[1] : versionRaw,
    versionRaw,
    channel: "native-chrome",
  };
}

export function resolveNativeFirefoxBinaries() {
  const firefoxBin =
    process.env.SYNVISTA_FIREFOX_BIN || "/snap/firefox/current/usr/lib/firefox/firefox";
  const geckodriverBin = process.env.SYNVISTA_GECKODRIVER_BIN || "/snap/bin/geckodriver";
  const firefoxExists = isExecutable(firefoxBin);
  const geckodriverExists = isExecutable(geckodriverBin);
  const versionRaw = firefoxExists ? queryVersionCommand(firefoxBin, ["--version"]) : "missing";
  const versionMatch = /(\d+\.\d+(?:\.\d+)?)/.exec(versionRaw);
  const geckodriverVersion = geckodriverExists
    ? queryVersionCommand(geckodriverBin, ["--version"])
    : "missing";
  return {
    firefoxBin,
    geckodriverBin,
    firefoxExists,
    geckodriverExists,
    version: versionMatch ? versionMatch[1] : versionRaw,
    versionRaw,
    geckodriverVersion,
    channel: "native-firefox",
  };
}

export async function launchChromeSession({
  executablePath,
  headless,
  dpr = 2,
  viewport = { width: 1680, height: 1050 },
  channel = "native-chrome",
}) {
  const { chromium } = await import("playwright");
  const profileDir = await mkdtemp(path.join(os.tmpdir(), "synvista-chrome-profile-"));
  const { ignoreDefaultArgs, args } = buildChromeLaunchArgs({ headless });

  const context = await chromium.launchPersistentContext(profileDir, {
    executablePath: executablePath || undefined,
    headless,
    ignoreDefaultArgs,
    args,
    viewport,
    deviceScaleFactor: dpr,
    timeout: 30_000,
  });

  const page = context.pages()[0] ?? (await context.newPage());
  const cdp = await context.newCDPSession(page);
  let browserVersion = "unknown";
  try {
    const ver = await cdp.send("Browser.getVersion");
    browserVersion = ver.product || ver.jsVersion || "unknown";
  } catch {
    browserVersion = "unknown";
  }

  let tracingActive = false;
  let collectedChunks = [];
  let traceCompleteResolve = null;

  cdp.on("Tracing.dataCollected", (payload) => {
    if (Array.isArray(payload?.value)) {
      collectedChunks.push(...payload.value);
    }
  });
  cdp.on("Tracing.tracingComplete", () => {
    if (traceCompleteResolve) {
      traceCompleteResolve();
      traceCompleteResolve = null;
    }
  });

  return {
    ok: true,
    browserName: "chrome",
    browserInfo: {
      browserName: "chrome",
      browserVersion,
      browserChannel: channel,
      browserBinaryPath: executablePath || "playwright-bundled-chromium",
      launchArgs: [...args, ...(headless ? ["--headless"] : [])],
      ignoredDefaultArgs: ignoreDefaultArgs,
      profileDir,
    },
    page,
    cdp,
    async goto(url) {
      await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    },
    async evaluate(fn, arg) {
      return await page.evaluate(fn, arg);
    },
    async startTracing() {
      if (tracingActive) return;
      collectedChunks = [];
      tracingActive = true;
      await cdp.send("Tracing.start", {
        transferMode: "ReportEvents",
        traceConfig: {
          recordMode: "recordUntilFull",
          includedCategories: CDP_TRACE_CATEGORIES,
        },
      });
    },
    async stopTracing() {
      if (!tracingActive) return [];
      const done = new Promise((resolve) => {
        traceCompleteResolve = resolve;
      });
      await cdp.send("Tracing.end");
      await Promise.race([done, sleep(5000)]);
      tracingActive = false;
      const events = collectedChunks;
      collectedChunks = [];
      return events;
    },
    async pressKey(key) {
      await page.keyboard.press(key);
    },
    async clickPoint(x, y) {
      await page.mouse.click(x, y);
    },
    async mouseMove(x, y) {
      await page.mouse.move(x, y);
    },
    async close() {
      try {
        if (tracingActive) {
          await cdp.send("Tracing.end").catch(() => {});
          tracingActive = false;
        }
      } finally {
        await context.close().catch(() => {});
        await rm(profileDir, { recursive: true, force: true }).catch(() => {});
      }
    },
  };
}

async function getFreePort() {
  return await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function wdRequest(baseUrl, method, endpoint, body = undefined) {
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`WebDriver non-JSON response (${res.status}): ${text.slice(0, 200)}`);
  }
  if (!res.ok) {
    const msg = json?.value?.message || json?.value?.error || text.slice(0, 200);
    throw new Error(`WebDriver ${method} ${endpoint} failed (${res.status}): ${msg}`);
  }
  return json.value;
}

const WEBDRIVER_KEY_MAP = {
  ArrowDown: "\uE015",
  ArrowUp: "\uE013",
  ArrowLeft: "\uE012",
  ArrowRight: "\uE014",
  Enter: "\uE007",
  Escape: "\uE00C",
  Tab: "\uE004",
  Space: "\uE00D",
  Home: "\uE011",
  End: "\uE010",
};

export async function launchFirefoxSession({
  firefoxBin,
  geckodriverBin,
  headless,
  dpr = 2,
  viewport = { width: 1680, height: 1050 },
}) {
  const resolved = resolveNativeFirefoxBinaries();
  const ffBin = firefoxBin || resolved.firefoxBin;
  const gdBin = geckodriverBin || resolved.geckodriverBin;

  if (!isExecutable(ffBin) || !isExecutable(gdBin)) {
    return {
      ok: false,
      browserName: "firefox",
      blockedReason: !isExecutable(ffBin)
        ? `native-firefox-binary-missing:${ffBin}`
        : `geckodriver-binary-missing:${gdBin}`,
      error: "Native Firefox or geckodriver binary not found",
      browserInfo: {
        browserName: "firefox",
        browserVersion: resolved.version,
        browserChannel: "native-firefox",
        browserBinaryPath: ffBin,
        launchArgs: headless ? ["-headless"] : [],
      },
    };
  }

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const ffArgs = headless ? ["-headless"] : [];
  const stderrChunks = [];

  const child = spawn(gdBin, ["--host", "127.0.0.1", "--port", String(port)], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stderr.on("data", (chunk) => stderrChunks.push(chunk.toString("utf8")));

  // Wait for geckodriver /status readiness
  let ready = false;
  for (let i = 0; i < 40; i++) {
    if (child.exitCode !== null) break;
    try {
      const status = await wdRequest(baseUrl, "GET", "/status");
      if (status?.ready) {
        ready = true;
        break;
      }
    } catch {
      // retry
    }
    await sleep(150);
  }

  if (!ready) {
    child.kill("SIGKILL");
    return {
      ok: false,
      browserName: "firefox",
      blockedReason: "geckodriver-failed-to-start",
      error: stderrChunks.join("").trim() || "geckodriver did not become ready",
      browserInfo: {
        browserName: "firefox",
        browserVersion: resolved.version,
        browserChannel: "native-firefox",
        browserBinaryPath: ffBin,
        launchArgs: ffArgs,
      },
    };
  }

  let sessionId = null;
  let capabilities = {};
  try {
    // ZERO experimental GPU-enabling flags/prefs
    const sessionResp = await wdRequest(baseUrl, "POST", "/session", {
      capabilities: {
        alwaysMatch: {
          browserName: "firefox",
          "moz:firefoxOptions": {
            binary: ffBin,
            args: ffArgs,
            prefs: {
              "layout.css.devPixelsPerPx": String(dpr),
            },
          },
        },
      },
    });
    sessionId = sessionResp.sessionId;
    capabilities = sessionResp.capabilities ?? {};
    await wdRequest(baseUrl, "POST", `/session/${sessionId}/window/rect`, {
      width: viewport.width,
      height: viewport.height + 80,
    }).catch(() => {});
  } catch (error) {
    child.kill("SIGKILL");
    const msg = error instanceof Error ? error.message : String(error);
    const blockedReason = /DISPLAY|x11|Xauthority|headless|connect|session not created/i.test(
      `${msg} ${stderrChunks.join(" ")}`,
    )
      ? "native-firefox-display-or-snap-confinement-blocked"
      : "native-firefox-session-creation-failed";
    return {
      ok: false,
      browserName: "firefox",
      blockedReason,
      error: `${msg}${stderrChunks.length > 0 ? ` | stderr: ${stderrChunks.join("").trim().slice(0, 400)}` : ""}`,
      browserInfo: {
        browserName: "firefox",
        browserVersion: resolved.version,
        browserChannel: "native-firefox",
        browserBinaryPath: ffBin,
        launchArgs: ffArgs,
      },
    };
  }

  const browserVersion = capabilities.browserVersion || resolved.version;

  return {
    ok: true,
    browserName: "firefox",
    browserInfo: {
      browserName: "firefox",
      browserVersion,
      browserChannel: "native-firefox",
      browserBinaryPath: ffBin,
      launchArgs: ffArgs,
      geckodriverBinaryPath: gdBin,
      geckodriverVersion: resolved.geckodriverVersion,
      presentationLimitation:
        "Unprivileged WebDriver Firefox lacks CDP compositor presentation traces; EventTiming is quantized to 8ms and rAF is proxy-only.",
    },
    async goto(url) {
      await wdRequest(baseUrl, "POST", `/session/${sessionId}/url`, { url });
    },
    async evaluate(fn, arg) {
      const script = `
        const done = arguments[arguments.length - 1];
        const arg = arguments[0];
        Promise.resolve((${fn.toString()})(arg))
          .then((val) => done({ ok: true, value: val }))
          .catch((err) => done({ ok: false, error: err && err.stack ? err.stack : String(err) }));
      `;
      const result = await wdRequest(baseUrl, "POST", `/session/${sessionId}/execute/async`, {
        script,
        args: [arg ?? null],
      });
      if (!result?.ok) {
        throw new Error(`Firefox evaluate error: ${result?.error ?? "unknown"}`);
      }
      return result.value;
    },
    async pressKey(key) {
      const code = WEBDRIVER_KEY_MAP[key] ?? key;
      await wdRequest(baseUrl, "POST", `/session/${sessionId}/actions`, {
        actions: [
          {
            type: "key",
            id: "keyboard",
            actions: [
              { type: "keyDown", value: code },
              { type: "keyUp", value: code },
            ],
          },
        ],
      });
    },
    async clickPoint(x, y) {
      await wdRequest(baseUrl, "POST", `/session/${sessionId}/actions`, {
        actions: [
          {
            type: "pointer",
            id: "mouse",
            parameters: { pointerType: "mouse" },
            actions: [
              {
                type: "pointerMove",
                duration: 0,
                x: Math.round(x),
                y: Math.round(y),
                origin: "viewport",
              },
              { type: "pointerDown", button: 0 },
              { type: "pointerUp", button: 0 },
            ],
          },
        ],
      });
    },
    async mouseMove(x, y) {
      await wdRequest(baseUrl, "POST", `/session/${sessionId}/actions`, {
        actions: [
          {
            type: "pointer",
            id: "mouse",
            parameters: { pointerType: "mouse" },
            actions: [
              {
                type: "pointerMove",
                duration: 0,
                x: Math.round(x),
                y: Math.round(y),
                origin: "viewport",
              },
            ],
          },
        ],
      });
    },
    async close() {
      try {
        if (sessionId) {
          await wdRequest(baseUrl, "DELETE", `/session/${sessionId}`).catch(() => {});
        }
      } finally {
        child.kill("SIGTERM");
        await sleep(100);
        if (child.exitCode === null) child.kill("SIGKILL");
      }
    },
  };
}

export async function launchPlaywrightFunctionalSession({
  engine = "chromium",
  dpr = 2,
  viewport = { width: 1680, height: 1050 },
  headless = true,
}) {
  if (engine === "chromium") {
    return await launchChromeSession({
      executablePath: undefined,
      headless,
      dpr,
      viewport,
      channel: "playwright-functional",
    });
  }
  const { firefox } = await import("playwright");
  const browser = await firefox.launch({ headless, timeout: 30_000 });
  const context = await browser.newContext({ viewport, deviceScaleFactor: dpr });
  const page = await context.newPage();
  return {
    ok: true,
    browserName: "firefox",
    browserInfo: {
      browserName: "firefox",
      browserVersion: browser.version(),
      browserChannel: "playwright-functional",
      browserBinaryPath: "playwright-bundled-firefox",
      launchArgs: headless ? ["-headless"] : [],
      presentationLimitation:
        "Playwright patched Firefox is functional-only, never scored baseline.",
    },
    page,
    async goto(url) {
      await page.goto(url, { waitUntil: "load", timeout: 30_000 });
    },
    async evaluate(fn, arg) {
      return await page.evaluate(fn, arg);
    },
    async pressKey(key) {
      await page.keyboard.press(key);
    },
    async clickPoint(x, y) {
      await page.mouse.click(x, y);
    },
    async mouseMove(x, y) {
      await page.mouse.move(x, y);
    },
    async close() {
      await context.close().catch(() => {});
      await browser.close().catch(() => {});
    },
  };
}
