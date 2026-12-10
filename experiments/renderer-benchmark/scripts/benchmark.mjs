import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { auditEvidenceDirectory, rotateCandidates, summarizeSamples } from "./audit.mjs";
import {
  applyChromeMountPresentationTrace,
  applyFirefoxMountPresentationTrace,
  launchChromeSession,
  launchFirefoxSession,
  launchPlaywrightFunctionalSession,
  makeSafeGeckoProfilePath,
  parseChromeStepPresentationTrace,
  parseFirefoxGeckoProfile,
  resolveNativeChromeBinary,
  resolveNativeFirefoxBinaries,
  startBenchmarkServer,
} from "./browsers.mjs";
import { runCalibrationProtocol } from "./calibration.mjs";
import { buildEnvironmentManifest, collectRepoProvenance, sha256Buffer } from "./env-manifest.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const BENCHMARK_DIR = path.resolve(SCRIPT_DIR, "..");
const REPO_ROOT = path.resolve(BENCHMARK_DIR, "../..");

export const DEFAULT_CANDIDATES = Object.freeze([
  "canvas2d",
  "zrender-canvas",
  "pixi-webgl",
  "pixi-webgl-corrective",
  "pixi-webgpu",
]);

export const PRODUCTION_CANDIDATES = Object.freeze(["pixi-webgl", "canvas2d"]);

export const DEFAULT_BROWSERS = Object.freeze(["chrome", "firefox"]);

const VALID_MODES = new Set(["correctness", "calibrate", "quick", "full"]);
const VALID_BROWSERS = new Set(["chrome", "firefox", "playwright-chromium", "playwright-firefox"]);
const VALID_CANDIDATES = new Set(DEFAULT_CANDIDATES);
const VALID_PRODUCTION_CANDIDATES = new Set(PRODUCTION_CANDIDATES);

function timestampSlug() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function requireNextArg(argv, i, flag) {
  const next = argv[i + 1];
  if (!next || next.startsWith("--")) {
    throw new Error(`Missing value for CLI flag ${flag}`);
  }
  return next;
}

export function parseBenchmarkCliArgs(argv, env = process.env) {
  let mode = "full";
  let outDir = path.join(REPO_ROOT, ".local", "renderer-benchmark", timestampSlug());
  let browsers = [...DEFAULT_BROWSERS];
  let candidates = [...DEFAULT_CANDIDATES];
  let candidatesSpecified = false;
  let production = false;
  const hasDesktopDisplay = Boolean(env?.DISPLAY || env?.WAYLAND_DISPLAY);
  let headed = hasDesktopDisplay;
  let allowSoftwareDiagnostic = false;
  let fullRefDir = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--mode") {
      mode = requireNextArg(argv, i++, arg);
      if (!VALID_MODES.has(mode)) {
        throw new Error(`Invalid --mode "${mode}". Expected correctness|calibrate|quick|full`);
      }
    } else if (arg === "--out") {
      outDir = path.resolve(requireNextArg(argv, i++, arg));
    } else if (arg === "--browsers") {
      browsers = requireNextArg(argv, i++, arg)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (browsers.length === 0) {
        throw new Error("Invalid --browsers: must specify at least one browser");
      }
      for (const b of browsers) {
        if (!VALID_BROWSERS.has(b)) {
          throw new Error(
            `Invalid browser "${b}" in --browsers. Expected one of: ${[...VALID_BROWSERS].join(", ")}`,
          );
        }
      }
    } else if (arg === "--candidates") {
      candidatesSpecified = true;
      candidates = requireNextArg(argv, i++, arg)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (candidates.length === 0) {
        throw new Error("Invalid --candidates: must specify at least one candidate");
      }
      for (const c of candidates) {
        if (!VALID_CANDIDATES.has(c)) {
          throw new Error(
            `Invalid candidate "${c}" in --candidates. Expected one of: ${DEFAULT_CANDIDATES.join(", ")}`,
          );
        }
      }
    } else if (arg === "--production") {
      production = true;
    } else if (arg === "--headed") {
      headed = true;
    } else if (arg === "--headless") {
      headed = false;
    } else if (arg === "--allow-software-diagnostic") {
      allowSoftwareDiagnostic = true;
    } else if (arg === "--full-ref-dir") {
      fullRefDir = path.resolve(requireNextArg(argv, i++, arg));
    } else if (arg === "--help" || arg === "-h") {
      return { help: true };
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  if (production) {
    if (!candidatesSpecified) {
      candidates = ["pixi-webgl"];
    } else {
      for (const c of candidates) {
        if (!VALID_PRODUCTION_CANDIDATES.has(c)) {
          throw new Error(
            `Invalid production candidate "${c}" in --candidates. Expected one of: ${PRODUCTION_CANDIDATES.join(", ")}`,
          );
        }
      }
    }
  }

  return {
    help: false,
    mode,
    outDir,
    browsers,
    candidates,
    production,
    headed,
    allowSoftwareDiagnostic,
    fullRefDir,
  };
}

export function resolveRunLane({
  mode,
  hardwareAccelerationVerified,
  calibrationPass,
  requestedLane,
}) {
  if (
    requestedLane === "warmup" ||
    requestedLane === "exploratory" ||
    requestedLane === "fallback"
  ) {
    return requestedLane;
  }
  if (mode === "full" && hardwareAccelerationVerified === true && calibrationPass === true) {
    return "scored";
  }
  return "diagnostic";
}

export async function writeImmutablePlan(outDir, plan) {
  await mkdir(outDir, { recursive: true });
  const bytes = JSON.stringify(plan, null, 2) + "\n";
  const hash = sha256Buffer(bytes);
  await writeFile(path.join(outDir, "plan.json"), bytes, { flag: "wx", encoding: "utf8" });
  return hash;
}

export function buildCorrectnessScenarios(fullReferenceAvailable) {
  return [
    "edge-cases",
    "empty-dataset",
    "block-only-dataset",
    "ref-compact-eligible-reverse-unequal",
    "ref-compact-scores-overlap",
    "ref-compact-block-only",
    "main-1000",
    ...(fullReferenceAvailable ? ["ref-full-filtered", "ref-full-unfiltered"] : []),
  ];
}

export function buildExploratoryPlan({
  mode,
  browserName,
  candidates,
  activeBackendByCandidate = {},
  production = false,
}) {
  if (production) {
    return {
      run: false,
      dotCounts: [],
      panZoomFrameCount: 0,
      candidates: [],
    };
  }
  const list = Array.isArray(candidates) ? [...candidates] : [];
  const supported = list.filter((cid) => {
    const cap = activeBackendByCandidate?.[cid];
    if (!cap) return true;
    return cap.supported === true && cap.activeBackend === cid;
  });
  if (mode === "full") {
    return {
      run: supported.length > 0,
      dotCounts: [100_000, 1_000_000],
      panZoomFrameCount: 60,
      candidates: supported,
    };
  }
  if (mode === "quick" && browserName === "chrome") {
    return {
      run: supported.length > 0,
      dotCounts: [100_000],
      panZoomFrameCount: 20,
      candidates: supported,
    };
  }
  return {
    run: false,
    dotCounts: [],
    panZoomFrameCount: 0,
    candidates: [],
  };
}

function resolveFullReferenceSourceDir(requestedDir) {
  if (requestedDir) {
    return existsSync(path.join(requestedDir, ".external"))
      ? { mode: "raw", dir: requestedDir }
      : { mode: "converted", dir: requestedDir };
  }
  const localRefDir = path.join(REPO_ROOT, "fixtures", "reference", "full");
  if (existsSync(path.join(localRefDir, ".external"))) {
    return { mode: "raw", dir: localRefDir };
  }
  // In a git worktree, untracked .external/ may reside in the primary repo checkout
  try {
    const commonGitDir = execFileSync("git", ["rev-parse", "--git-common-dir"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    }).trim();
    if (commonGitDir) {
      const commonRoot = path.resolve(REPO_ROOT, commonGitDir, "..");
      const commonRefDir = path.join(commonRoot, "fixtures", "reference", "full");
      if (existsSync(path.join(commonRefDir, ".external"))) {
        return { mode: "raw", dir: commonRefDir };
      }
    }
  } catch {
    // ignore if not in a git checkout
  }
  return { mode: "none", dir: null };
}

async function prepareFullReferenceDir(requestedDir) {
  const resolved = resolveFullReferenceSourceDir(requestedDir);
  if (resolved.mode === "converted" && resolved.dir) {
    return { dir: resolved.dir, cleanup: async () => {} };
  }
  if (resolved.mode !== "raw" || !resolved.dir) {
    return { dir: null, cleanup: async () => {} };
  }
  // tools/fixtures/convert.mjs --full requires output strictly outside source worktree
  const tmpParent = await mkdtemp(path.join(os.tmpdir(), "synvista-t08-full-ref-"));
  const targetDir = path.join(tmpParent, "converted");
  try {
    execFileSync(
      process.execPath,
      [
        "--experimental-strip-types",
        path.join(REPO_ROOT, "tools", "fixtures", "convert.mjs"),
        "--full",
        "--reference",
        resolved.dir,
        "--output",
        targetDir,
      ],
      { cwd: REPO_ROOT, stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 },
    );
    return {
      dir: targetDir,
      cleanup: async () => {
        await rm(tmpParent, { recursive: true, force: true }).catch(() => {});
      },
    };
  } catch (error) {
    await rm(tmpParent, { recursive: true, force: true }).catch(() => {});
    return {
      dir: null,
      error: error instanceof Error ? error.message : String(error),
      cleanup: async () => {},
    };
  }
}

async function collectBundleAndBareImportReport(distAppDir, { production = false } = {}) {
  const assets = {};
  let totalRawBytes = 0;
  let totalGzipBytes = 0;

  async function walk(dir, prefix) {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        await walk(abs, rel);
      } else if (entry.isFile()) {
        const buf = await readFile(abs);
        const gz = gzipSync(buf, { level: 9 });
        assets[rel] = { rawBytes: buf.byteLength, gzipBytes: gz.byteLength };
        totalRawBytes += buf.byteLength;
        totalGzipBytes += gz.byteLength;
      }
    }
  }
  await walk(distAppDir, "");

  const bareImportScript = path.join(BENCHMARK_DIR, "scripts", "check-bare-import.mjs");
  let bareNodeImportPass = false;
  let bareNodeImportDetail = "";
  try {
    if (production) {
      const coreEntry = path.join(REPO_ROOT, "packages", "core", "dist", "index.js");
      const browserEntry = path.join(REPO_ROOT, "packages", "browser", "dist", "index.js");
      const preparePath = path.join(REPO_ROOT, "packages", "core", "dist", "prepare.js");
      const prepareHash = sha256Buffer(await readFile(preparePath));
      const assetFiles = await readdir(path.join(distAppDir, "assets"));
      let hashEmbedded = false;
      for (const f of assetFiles) {
        if (!f.endsWith(".js")) continue;
        const text = await readFile(path.join(distAppDir, "assets", f), "utf8");
        if (text.includes(prepareHash)) {
          hashEmbedded = true;
          break;
        }
      }
      if (!hashEmbedded) {
        throw new Error(`Missing core prepare.js SHA-256 (${prepareHash}) in ${distAppDir}/assets`);
      }
      bareNodeImportDetail = execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          [
            `if (typeof window !== "undefined" || typeof document !== "undefined") process.exit(1);`,
            `const core = await import(${JSON.stringify(coreEntry)});`,
            `const browser = await import(${JSON.stringify(browserEntry)});`,
            `if (typeof core.prepareDataset !== "function" || typeof core.layoutParallel !== "function") process.exit(1);`,
            `if (typeof browser.createParallelChart !== "function") process.exit(1);`,
            `if (typeof window !== "undefined" || typeof document !== "undefined") process.exit(1);`,
            `console.log(JSON.stringify({ productionBareImportPass: true, coreSchemaVersion: core.schemaVersion, corePrepareSha256: ${JSON.stringify(prepareHash)} }));`,
          ].join(" "),
        ],
        { cwd: REPO_ROOT, encoding: "utf8", timeout: 30_000 },
      ).trim();
      bareNodeImportPass = true;
    } else if (existsSync(bareImportScript)) {
      bareNodeImportDetail = execFileSync(process.execPath, [bareImportScript], {
        cwd: BENCHMARK_DIR,
        encoding: "utf8",
        timeout: 30_000,
      }).trim();
      bareNodeImportPass = true;
    } else {
      const coreEntry = path.join(REPO_ROOT, "packages", "core", "dist", "index.js");
      bareNodeImportDetail = execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          `import * as core from ${JSON.stringify(coreEntry)}; if (typeof core.prepareDataset !== "function" || typeof core.layoutParallel !== "function") process.exit(1); console.log("core-esm-ok:" + core.schemaVersion);`,
        ],
        { cwd: REPO_ROOT, encoding: "utf8", timeout: 30_000 },
      ).trim();
      bareNodeImportPass = true;
    }
  } catch (err) {
    bareNodeImportPass = false;
    bareNodeImportDetail = err instanceof Error ? err.message : String(err);
  }

  return {
    checkedAtUtc: new Date().toISOString(),
    distAppDir: path.relative(REPO_ROOT, distAppDir),
    totalRawBytes,
    totalGzipBytes,
    assets,
    bareNodeImportPass,
    bareNodeImportDetail,
  };
}

async function openBrowserSession(browserName, { headless, dpr }) {
  const viewport = { width: 1680, height: 1050 };
  if (browserName === "chrome") {
    const resolved = resolveNativeChromeBinary();
    if (!resolved.exists) {
      return {
        ok: false,
        browserName: "chrome",
        blockedReason: `native-chrome-binary-missing:${resolved.binaryPath}`,
        error: `Chrome binary not found at ${resolved.binaryPath}`,
        browserInfo: {
          browserName: "chrome",
          browserVersion: "missing",
          browserChannel: "native-chrome",
          browserBinaryPath: resolved.binaryPath,
          launchArgs: [],
        },
      };
    }
    try {
      return await launchChromeSession({
        executablePath: resolved.binaryPath,
        headless,
        dpr,
        viewport,
        channel: "native-chrome",
      });
    } catch (err) {
      return {
        ok: false,
        browserName: "chrome",
        blockedReason: "native-chrome-launch-failed",
        error: err instanceof Error ? err.message : String(err),
        browserInfo: {
          browserName: "chrome",
          browserVersion: resolved.version,
          browserChannel: "native-chrome",
          browserBinaryPath: resolved.binaryPath,
          launchArgs: headless ? ["--headless"] : [],
        },
      };
    }
  }

  if (browserName === "firefox") {
    return await launchFirefoxSession({ headless, dpr, viewport });
  }

  if (browserName === "playwright-chromium") {
    return await launchPlaywrightFunctionalSession({ engine: "chromium", headless, dpr, viewport });
  }

  if (browserName === "playwright-firefox") {
    return await launchPlaywrightFunctionalSession({ engine: "firefox", headless, dpr, viewport });
  }

  throw new Error(`Unsupported browser target: ${browserName}`);
}

async function probeCandidateCapabilities(session, appUrl, candidates) {
  await session.goto(appUrl);
  const activeBackendByCandidate = {};
  for (const candidateId of candidates) {
    try {
      const res = await session.evaluate(async (cid) => {
        const api = globalThis.__synvistaBench;
        if (!api) throw new Error("window.__synvistaBench missing");
        const mounted = await api.mountScene({
          candidateId: cid,
          scenarioId: "edge-cases",
          dpr: 2,
          sharedPreparedDataset: true,
        });
        api.disposeAll();
        return mounted.capabilities0;
      }, candidateId);
      activeBackendByCandidate[candidateId] = res;
    } catch (err) {
      activeBackendByCandidate[candidateId] = {
        candidateId,
        requestedBackend: candidateId,
        activeBackend: null,
        hardwareAccelerated: false,
        webglRenderer: null,
        webglVendor: null,
        webgpuAdapterInfo: null,
        supported: false,
        unsupportedReason: err instanceof Error ? err.message : String(err),
      };
    }
  }
  return activeBackendByCandidate;
}

export async function verifyChartAccessibility(session, { production = false } = {}) {
  const failures = [];

  const readDomSnapshot = async (action = "inspect") =>
    await session.evaluate((act) => {
      const api = globalThis.__synvistaBench;
      const extras = globalThis.__synvistaBenchExtras;

      const inspectSlot = (index) => {
        const container = document.getElementById(`chart-${index}`);
        const root = container?.querySelector('[data-synvista-instance][role="region"]') ?? null;
        const selectEl = root?.querySelector("select") ?? null;
        const selectId = selectEl?.id || "";
        const labelEl = selectId ? root?.querySelector(`label[for="${selectId}"]`) : null;
        const clearBtn = root?.querySelector('button[type="button"]') ?? null;
        const detailsEl = root?.querySelector("section[aria-live]") ?? null;
        const statusEl = root?.querySelector('[role="status"][aria-live]') ?? null;

        if (
          act === "focus-chart-0" &&
          index === 0 &&
          selectEl &&
          typeof selectEl.focus === "function"
        ) {
          selectEl.focus();
        }

        const status = api?.getStatus?.(index) ?? null;
        const geom = api?.getGeometry?.(index) ?? null;
        const sel = extras?.getSelection ? extras.getSelection(index) : null;
        const nonEmptyOptions = selectEl
          ? Array.from(selectEl.options).filter((o) => o.value !== "").length
          : 0;

        return {
          hasRoot: root !== null,
          instanceId: root?.getAttribute("data-synvista-instance") ?? "",
          regionAriaLabel: root?.getAttribute("aria-label") ?? "",
          selectId,
          selectAriaLabel: selectEl?.getAttribute("aria-label") ?? "",
          hasMatchingLabel: labelEl !== null,
          clearBtnId: clearBtn?.id || "",
          detailsId: detailsEl?.id || "",
          statusId: statusEl?.id || "",
          optionCount: nonEmptyOptions,
          eligibleBlockCount: status?.eligibleBlockCount ?? geom?.ribbons?.length ?? 0,
          firstRibbonBlockId: geom?.ribbons?.[0]?.blockId ?? null,
          datasetId: status?.datasetId ?? null,
          selectedValue: selectEl?.value ?? "",
          controllerSelectionBlockId: sel?.blockId ?? null,
          detailsText: detailsEl?.textContent ?? "",
          state: status?.state ?? null,
          selectFocused: selectEl !== null && document.activeElement === selectEl,
        };
      };

      return {
        chart0: inspectSlot(0),
        chart1: inspectSlot(1),
      };
    }, action);

  const initial = await readDomSnapshot("inspect");
  const { chart0: c0, chart1: c1 } = initial ?? {};

  if (!c0 || !c1) {
    return { pass: false, failures: ["missing-chart-accessibility-snapshot"] };
  }

  for (const [tag, c] of [
    ["chart-0", c0],
    ["chart-1", c1],
  ]) {
    if (!c.hasRoot) failures.push(`${tag}:missing-region-root`);
    if (!c.selectId) failures.push(`${tag}:missing-select-control`);
    if (!c.selectAriaLabel) failures.push(`${tag}:missing-select-aria-label`);
    if (!c.hasMatchingLabel) failures.push(`${tag}:missing-matching-label`);
    if (!c.clearBtnId) failures.push(`${tag}:missing-clear-button`);
    if (!c.detailsId) failures.push(`${tag}:missing-details-region`);
    if (!c.statusId) failures.push(`${tag}:missing-status-region`);
    if (c.optionCount !== c.eligibleBlockCount) {
      failures.push(`${tag}:option-count-mismatch(${c.optionCount}!=${c.eligibleBlockCount})`);
    }
  }

  if (c0.selectId && c1.selectId && c0.selectId === c1.selectId) {
    failures.push("duplicate-select-id-across-charts");
  }
  if (c0.clearBtnId && c1.clearBtnId && c0.clearBtnId === c1.clearBtnId) {
    failures.push("duplicate-clear-button-id-across-charts");
  }
  if (c0.detailsId && c1.detailsId && c0.detailsId === c1.detailsId) {
    failures.push("duplicate-details-id-across-charts");
  }
  if (c0.statusId && c1.statusId && c0.statusId === c1.statusId) {
    failures.push("duplicate-status-id-across-charts");
  }
  if (c0.selectAriaLabel && c1.selectAriaLabel && c0.selectAriaLabel === c1.selectAriaLabel) {
    failures.push("duplicate-select-aria-label-across-charts");
  }

  if (c0.eligibleBlockCount > 0 && c0.selectId && failures.length === 0) {
    const focusedSnap = await readDomSnapshot("focus-chart-0");
    if (!focusedSnap?.chart0?.selectFocused) {
      failures.push("chart-0:select-failed-to-receive-focus");
    } else {
      await session.pressKey("ArrowDown");
      const afterArrow = await readDomSnapshot("inspect");
      const expectedBlockId = c0.firstRibbonBlockId;

      if (afterArrow.chart0.selectedValue !== expectedBlockId) {
        failures.push(
          `chart-0:keyboard-arrowdown-select-mismatch(expected=${expectedBlockId},actual=${afterArrow.chart0.selectedValue})`,
        );
      }
      if (afterArrow.chart0.controllerSelectionBlockId !== expectedBlockId) {
        failures.push(
          `chart-0:controller-selection-mismatch(expected=${expectedBlockId},actual=${afterArrow.chart0.controllerSelectionBlockId})`,
        );
      }
      if (
        afterArrow.chart1.selectedValue !== "" ||
        afterArrow.chart1.controllerSelectionBlockId !== null
      ) {
        failures.push(
          `chart-1:selection-leaked-from-chart-0(value=${afterArrow.chart1.selectedValue},ctrl=${afterArrow.chart1.controllerSelectionBlockId})`,
        );
      }
      const details0 = afterArrow.chart0.detailsText ?? "";
      const queryCoordLabel = production
        ? "Query (zero-based half-open):"
        : "Query (0-based half-open):";
      const subjectCoordLabel = production
        ? "Subject (zero-based half-open):"
        : "Subject (0-based half-open):";
      if (
        !details0.includes(`Block: ${expectedBlockId}`) ||
        !details0.includes(queryCoordLabel) ||
        !details0.includes(subjectCoordLabel) ||
        !details0.includes("Orientation:") ||
        !details0.includes("Membership coverage:")
      ) {
        failures.push("chart-0:details-missing-selectBlock-fields");
      }
      if (c0.datasetId && !details0.includes(`Dataset: ${c0.datasetId}`)) {
        failures.push(`chart-0:details-missing-dataset-id(${c0.datasetId})`);
      }
      if (!(afterArrow.chart1.detailsText ?? "").includes("No block selected")) {
        failures.push("chart-1:details-mutated-unexpectedly");
      }

      await session.pressKey("Escape");
      const afterEscape = await readDomSnapshot("inspect");
      if (
        afterEscape.chart0.selectedValue !== "" ||
        afterEscape.chart0.controllerSelectionBlockId !== null
      ) {
        failures.push(
          `chart-0:escape-did-not-clear-selection(value=${afterEscape.chart0.selectedValue},ctrl=${afterEscape.chart0.controllerSelectionBlockId})`,
        );
      }
      if (!(afterEscape.chart0.detailsText ?? "").includes("No block selected")) {
        failures.push("chart-0:details-not-cleared-after-escape");
      }
      if (afterEscape.chart0.state !== "ready" || afterEscape.chart1.state !== "ready") {
        failures.push(
          `unexpected-state-after-keyboard:${afterEscape.chart0.state}/${afterEscape.chart1.state}`,
        );
      }
    }
  }

  return {
    pass: failures.length === 0,
    failures,
  };
}

export async function runCorrectnessSuiteForCandidate(
  session,
  appUrl,
  browserName,
  candidateId,
  scenarios,
  { production = false } = {},
) {
  const reports = [];
  for (const scenarioId of scenarios) {
    await session.goto(appUrl);
    try {
      const mountRes = await session.evaluate(
        async ({ cid, sid }) => {
          const api = globalThis.__synvistaBench;
          const extras = globalThis.__synvistaBenchExtras;
          const mounted = await api.mountScene({
            candidateId: cid,
            scenarioId: sid,
            dpr: 2,
            sharedPreparedDataset: true,
          });
          const probes0 = extras?.getProbes ? extras.getProbes(0) : [];
          const probes1 = extras?.getProbes ? extras.getProbes(1) : [];
          const pick0 = await api.runCorrectnessProbe(0, probes0);
          const pick1 = await api.runCorrectnessProbe(1, probes1);
          const pickingDiagnostics0 = extras?.getPickingDiagnostics
            ? extras.getPickingDiagnostics(0)
            : null;
          const raster0 = extras?.evaluateRaster ? await extras.evaluateRaster(0) : null;
          const raster1 =
            extras?.evaluateRaster && (sid === "edge-cases" || sid === "main-1000")
              ? await extras.evaluateRaster(1)
              : null;
          const geom0 = api.getGeometry(0);
          const geom1 = api.getGeometry(1);
          const datasetCounts0 = extras?.getDatasetCounts ? extras.getDatasetCounts(0) : null;

          const exactCheck0 = extras?.verifyExactAssertions
            ? extras.verifyExactAssertions(0)
            : {
                pass:
                  geom0 !== null &&
                  geom0.status === "ready" &&
                  mounted.status0.eligibleBlockCount === geom0.ribbons.length,
                failures: [],
              };
          const exactCheck1 = extras?.verifyExactAssertions
            ? extras.verifyExactAssertions(1)
            : {
                pass:
                  geom1 !== null &&
                  geom1.status === "ready" &&
                  mounted.status1.eligibleBlockCount === geom1.ribbons.length,
                failures: [],
              };

          const extendedChecks =
            extras?.runExtendedCorrectnessChecks && (sid === "edge-cases" || sid === "main-1000")
              ? await extras.runExtendedCorrectnessChecks(0)
              : null;

          return {
            mounted,
            probeCount: probes0.length + probes1.length,
            pickingFailures: [...pick0.failures, ...pick1.failures],
            pickingDiagnostics: pickingDiagnostics0,
            raster0,
            raster1,
            exactOk: Boolean(exactCheck0.pass && exactCheck1.pass),
            exactFailures: [...(exactCheck0.failures ?? []), ...(exactCheck1.failures ?? [])],
            extendedChecks,
            datasetId: datasetCounts0?.datasetId ?? mounted.status0.datasetId ?? null,
            blockCount: datasetCounts0?.blockCount ?? geom0?.ribbons?.length ?? 0,
            observationCount: datasetCounts0?.observationCount ?? 0,
            eligibleBlockCount: geom0?.ribbons?.length ?? 0,
          };
        },
        { cid: candidateId, sid: scenarioId },
      );

      // Verify dual-chart native <select> accessibility, chart isolation, details, and Escape clear
      const a11y = await verifyChartAccessibility(session, { production });
      const accessibilityPass = a11y.pass;
      const accessibilityFailures = [...a11y.failures];

      // Lifecycle gate on main-1000 / edge-cases
      let lifecyclePass = true;
      let lifecycleFailures = [];
      let lifecycleNotes = [];
      if (scenarioId === "edge-cases" || scenarioId === "main-1000") {
        const lc = await session.evaluate(async (cid) => {
          const extras = globalThis.__synvistaBenchExtras;
          if (!extras || typeof extras.runLifecycleGate !== "function") {
            return { pass: true, failures: [], notes: ["runLifecycleGate not exposed"] };
          }
          return await extras.runLifecycleGate(cid);
        }, candidateId);
        lifecyclePass = Boolean(lc?.pass);
        lifecycleFailures = Array.isArray(lc?.failures) ? lc.failures : [];
        lifecycleNotes = Array.isArray(lc?.notes) ? lc.notes : [];
      }

      // Resize/update/zero-size/DPR probe on edge-cases
      let resizeNote = null;
      if (scenarioId === "edge-cases") {
        const ru = await session.evaluate(async (cid) => {
          const extras = globalThis.__synvistaBenchExtras;
          if (!extras || typeof extras.runResizeAndUpdateProbe !== "function") return null;
          return await extras.runResizeAndUpdateProbe(cid, "edge-cases");
        }, candidateId);
        if (ru) {
          if (!ru.zeroSizeResumePass) {
            lifecyclePass = false;
            lifecycleFailures.push("zero-size-resume-failed");
          }
          if (!ru.dprSwitchPass) {
            lifecyclePass = false;
            lifecycleFailures.push("dpr-switch-failed");
          }
          resizeNote = `resizeSamples=${ru.resizeSamplesMs?.length ?? 0},longTasks=${ru.longTaskCount ?? 0}`;
        }
      }

      await session.evaluate(() => globalThis.__synvistaBench?.disposeAll()).catch(() => {});

      const extChecks = mountRes.extendedChecks ?? null;
      const extPickingFail =
        extChecks && (!extChecks.highlightPriorityPass || !extChecks.cssScalePass);
      const extLifecycleFail = extChecks && (!extChecks.clippingPass || !extChecks.labelChangePass);
      const extA11yFail = extChecks && !extChecks.occludedListPass;
      if (extChecks && Array.isArray(extChecks.failures) && extChecks.failures.length > 0) {
        for (const f of extChecks.failures) {
          lifecycleFailures.push(`extended:${f}`);
        }
      }

      const pickingPass = mountRes.pickingFailures.length === 0 && !extPickingFail;
      const raster0Pass = mountRes.raster0 ? Boolean(mountRes.raster0.pass) : true;
      const raster1Pass = mountRes.raster1 ? Boolean(mountRes.raster1.pass) : true;
      const rasterPass = raster0Pass && raster1Pass;
      if (extLifecycleFail) lifecyclePass = false;
      const finalAccessibilityPass = accessibilityPass && !extA11yFail;
      const overallPass =
        Boolean(mountRes.exactOk) &&
        pickingPass &&
        rasterPass &&
        lifecyclePass &&
        finalAccessibilityPass;

      const caps0 = mountRes.mounted.capabilities0 ?? null;
      const resolvedActiveBackend =
        caps0 && caps0.activeBackend !== undefined
          ? caps0.activeBackend
          : (mountRes.mounted.status0?.activeBackend ?? null);
      const resolvedSupported = Boolean(caps0?.supported);

      const extraNotes = [...lifecycleNotes, ...(resizeNote ? [resizeNote] : [])];
      if (Array.isArray(mountRes.exactFailures) && mountRes.exactFailures.length > 0) {
        extraNotes.push(...mountRes.exactFailures.slice(0, 5));
      }
      if (mountRes.pickingDiagnostics) {
        extraNotes.push(
          `nativePicking:hits=${mountRes.pickingDiagnostics.nativeContainHits},discrepancies=${mountRes.pickingDiagnostics.nativeDiscrepancies},tolFallbacks=${mountRes.pickingDiagnostics.analyticalToleranceFallbackHits}`,
        );
      }

      reports.push({
        browserName,
        candidateId,
        scenarioId,
        datasetId: mountRes.datasetId,
        blockCount: mountRes.blockCount,
        observationCount: mountRes.observationCount,
        eligibleBlockCount: mountRes.eligibleBlockCount,
        requestedBackend: caps0?.requestedBackend ?? candidateId,
        activeBackend: resolvedActiveBackend,
        supported: resolvedSupported,
        primarySupported: resolvedSupported,
        unsupportedReason: caps0?.unsupportedReason ?? null,
        hardwareAccelerated: caps0?.hardwareAccelerated ?? null,
        pass: overallPass,
        exactAssertionsPass: Boolean(mountRes.exactOk),
        pickingPass,
        pickingProbeCount: mountRes.probeCount,
        pickingFailures: mountRes.pickingFailures.slice(0, 20),
        pickingDiagnostics: mountRes.pickingDiagnostics ?? null,
        raster: mountRes.raster0,
        rasterChart1: mountRes.raster1 ?? null,
        extendedChecks: extChecks,
        lifecyclePass,
        lifecycleFailures,
        accessibilityPass: finalAccessibilityPass,
        accessibilityFailures,
        notes: extraNotes,
      });
    } catch (err) {
      const errMessage = err instanceof Error ? err.message : String(err);
      reports.push({
        browserName,
        candidateId,
        scenarioId,
        datasetId: null,
        blockCount: 0,
        observationCount: 0,
        eligibleBlockCount: 0,
        requestedBackend: candidateId,
        activeBackend: null,
        supported: false,
        primarySupported: false,
        unsupportedReason: errMessage,
        hardwareAccelerated: false,
        pass: false,
        exactAssertionsPass: false,
        pickingPass: false,
        pickingProbeCount: 0,
        pickingFailures: [],
        raster: null,
        lifecyclePass: false,
        lifecycleFailures: [errMessage],
        accessibilityPass: false,
        accessibilityFailures: [],
        notes: ["exception-during-correctness-gate"],
      });
    }
  }
  return reports;
}

async function runFirstDisplaySample({
  session,
  appUrl,
  candidateId,
  scenarioId,
  dpr,
  sharedPreparedDataset,
  displayRefreshHz,
  failureHooks0 = null,
  failureHooks1 = null,
  markSuffix = null,
}) {
  await session.goto(appUrl);
  const canTrace =
    typeof session.startTracing === "function" && typeof session.stopTracing === "function";
  if (canTrace) {
    await session.startTracing();
  }
  const mounted = await session.evaluate(
    async ({ cid, sid, devicePixelRatio, shared, fh0, fh1, mSuffix }) => {
      const api = globalThis.__synvistaBench;
      const res = await api.mountScene({
        candidateId: cid,
        scenarioId: sid,
        dpr: devicePixelRatio,
        sharedPreparedDataset: shared,
        ...(fh0 ? { failureHooks0: fh0 } : {}),
        ...(fh1 ? { failureHooks1: fh1 } : {}),
        ...(mSuffix !== null && mSuffix !== undefined ? { markSuffix: mSuffix } : {}),
      });
      await new Promise((r) => setTimeout(r, 32));
      const counts = api.getResourceCounts(0);
      const heap =
        typeof performance !== "undefined" && performance.memory
          ? performance.memory.usedJSHeapSize
          : null;
      return { res, counts, heap };
    },
    {
      cid: candidateId,
      sid: scenarioId,
      devicePixelRatio: dpr,
      shared: sharedPreparedDataset,
      fh0: failureHooks0,
      fh1: failureHooks1,
      mSuffix: markSuffix,
    },
  );

  let stageTimings = { ...mounted.res.stageTimings };

  if (canTrace) {
    const traceEvents = await session.stopTracing();
    const updated = applyChromeMountPresentationTrace(stageTimings, traceEvents, {
      displayRefreshHz,
    });
    stageTimings = {
      ...stageTimings,
      presentationMs: updated.presentationMs,
      firstUsableDisplayRawMs: updated.firstUsableDisplayRawMs,
      firstUsableDisplayFromValidatedMs: updated.firstUsableDisplayFromValidatedMs,
    };
  }

  await session.evaluate(() => globalThis.__synvistaBench?.disposeAll()).catch(() => {});

  return {
    capabilities: mounted.res.capabilities0,
    stageTimings,
    resourceCountsAfter: mounted.counts,
    heapUsedBytes: mounted.heap,
  };
}

async function runProfiledFirefoxFirstDisplayBatch({
  items,
  appUrl,
  outDir,
  batchTag,
  dpr = 2,
  displayRefreshHz = null,
}) {
  const geckoProfilePath = await makeSafeGeckoProfilePath(outDir, batchTag);
  const profiledSession = await launchFirefoxSession({
    headless: false,
    dpr,
    viewport: { width: 1680, height: 1050 },
    geckoProfilePath,
  });
  if (!profiledSession.ok) {
    throw new Error(
      `Profiled Firefox batch launch failed (${batchTag}): ${profiledSession.error || profiledSession.blockedReason}`,
    );
  }

  const pending = [];
  let profileJson = null;
  try {
    for (const item of items) {
      const sample = await runFirstDisplaySample({
        session: profiledSession,
        appUrl,
        candidateId: item.candidateId,
        scenarioId: item.scenarioId,
        dpr: item.dpr ?? dpr,
        sharedPreparedDataset: item.sharedPreparedDataset,
        displayRefreshHz,
        failureHooks0: item.failureHooks0 ?? null,
        failureHooks1: item.failureHooks1 ?? null,
        markSuffix: item.markSuffix,
      });
      pending.push({
        item,
        sample,
        markSpec: {
          key: item.markSuffix,
          startMark: `synvista:mount-start-${item.markSuffix}`,
          commitMark: `synvista:mount-commit-${item.markSuffix}`,
          validatedMark: `synvista:validated-snapshot-${item.markSuffix}`,
        },
      });
    }
    profileJson = await profiledSession.closeAndReadGeckoProfile();
  } catch (err) {
    await profiledSession.close().catch(() => {});
    throw err;
  }

  const parsed = parseFirefoxGeckoProfile(
    profileJson,
    pending.map((p) => p.markSpec),
    { displayRefreshHz, sequential: true },
  );

  return pending.map(({ item, sample }) => {
    const parsedSample = parsed.results[item.markSuffix] ?? null;
    const updated = applyFirefoxMountPresentationTrace(sample.stageTimings, parsedSample);
    const errors = [];
    if (!updated.hasPresentationEvidence) {
      errors.push(`missing-compositor-presentation:first-display@${item.markSuffix}`);
    }
    return {
      item,
      capabilities: sample.capabilities,
      stageTimings: {
        ...sample.stageTimings,
        presentationMs: updated.presentationMs,
        firstUsableDisplayRawMs: updated.firstUsableDisplayRawMs,
        firstUsableDisplayFromValidatedMs: updated.firstUsableDisplayFromValidatedMs,
      },
      resourceCountsAfter: sample.resourceCountsAfter,
      heapUsedBytes: sample.heapUsedBytes,
      errors,
    };
  });
}

async function runProfiledFirefoxInteractionRun({
  appUrl,
  outDir,
  runTag,
  candidateId,
  scenarioId,
  dpr,
  seed,
  counts,
  uncertaintyMs,
  displayRefreshHz,
  buildInteractionTrace,
}) {
  const geckoProfilePath = await makeSafeGeckoProfilePath(outDir, runTag);
  const session = await launchFirefoxSession({
    headless: false,
    dpr,
    viewport: { width: 1680, height: 1050 },
    geckoProfilePath,
  });
  if (!session.ok) {
    throw new Error(
      `Profiled Firefox interaction launch failed (${runTag}): ${session.error || session.blockedReason}`,
    );
  }

  let setup = null;
  let after = null;
  const allResults = [];
  const stepMarkSpecs = [];
  let profileJson = null;

  try {
    await session.goto(appUrl);
    setup = await session.evaluate(
      async ({ cid, sid, devicePixelRatio }) => {
        const api = globalThis.__synvistaBench;
        const extras = globalThis.__synvistaBenchExtras;
        const mounted = await api.mountScene({
          candidateId: cid,
          scenarioId: sid,
          dpr: devicePixelRatio,
          sharedPreparedDataset: true,
        });
        return {
          capabilities: mounted.capabilities0,
          geom0: api.getGeometry(0),
          geom1: api.getGeometry(1),
          probes0: extras?.getProbes ? extras.getProbes(0) : [],
          probes1: extras?.getProbes ? extras.getProbes(1) : [],
        };
      },
      { cid: candidateId, sid: scenarioId, devicePixelRatio: dpr },
    );

    const steps = buildInteractionTrace(
      setup.geom0,
      setup.geom1,
      setup.probes0,
      setup.probes1,
      seed,
      counts,
    );

    const hasTrustedPointer =
      typeof session.mouseMove === "function" && typeof session.clickPoint === "function";
    const hasTrustedKeyboard = typeof session.pressKey === "function";
    const lastHoverState = [null, null];
    const lastSelectState = [null, null];

    for (let idx = 0; idx < steps.length; idx++) {
      const step = { ...steps[idx], stepId: idx, waitForFrame: true };
      const prevHover = lastHoverState[step.chartIndex];
      const prevSel = lastSelectState[step.chartIndex];
      let r;

      if (step.kind === "hover" && hasTrustedPointer) {
        const pt = await session.evaluate(
          ({ id, ci, x, y }) => {
            const extras = globalThis.__synvistaBenchExtras;
            extras.armTrustedStep(id, ci, "hover");
            return extras.getCanvasViewportPoint(ci, x, y);
          },
          { id: step.stepId, ci: step.chartIndex, x: step.x ?? 4, y: step.y ?? 4 },
        );
        await session.mouseMove(pt.clientX, pt.clientY);
        r = await session.evaluate(
          async ({ id }) => await globalThis.__synvistaBenchExtras.awaitTrustedStep(id, true),
          { id: step.stepId },
        );
      } else if (step.kind === "select-pointer" && hasTrustedPointer) {
        const pt = await session.evaluate(
          ({ id, ci, x, y }) => {
            const extras = globalThis.__synvistaBenchExtras;
            extras.armTrustedStep(id, ci, "select-pointer");
            return extras.getCanvasViewportPoint(ci, x, y);
          },
          { id: step.stepId, ci: step.chartIndex, x: step.x ?? 4, y: step.y ?? 4 },
        );
        await session.clickPoint(pt.clientX, pt.clientY);
        r = await session.evaluate(
          async ({ id }) => await globalThis.__synvistaBenchExtras.awaitTrustedStep(id, true),
          { id: step.stepId },
        );
      } else if (step.kind === "select-keyboard" && hasTrustedKeyboard) {
        const nav = await session.evaluate(
          ({ id, ci, targetId }) => {
            const extras = globalThis.__synvistaBenchExtras;
            const prep = extras.prepareKeyboardSelect(ci, targetId);
            extras.armTrustedStep(id, ci, "select-keyboard");
            return prep;
          },
          { id: step.stepId, ci: step.chartIndex, targetId: step.targetBlockId },
        );
        await session.pressKey(nav.key);
        r = await session.evaluate(
          async ({ id }) => await globalThis.__synvistaBenchExtras.awaitTrustedStep(id, true),
          { id: step.stepId },
        );
      } else {
        r = await session.evaluate(
          async (st) => await globalThis.__synvistaBench.runInteractionStep(st),
          step,
        );
        if (step.kind === "clear") {
          await session.evaluate(() => new Promise((res) => setTimeout(res, 24)));
        }
      }

      const visualChanged =
        step.kind === "hover"
          ? r.hoveredBlockId !== prevHover
          : step.kind === "select-pointer" ||
              step.kind === "select-keyboard" ||
              step.kind === "select-api" ||
              step.kind === "clear"
            ? r.selectedBlockId !== prevSel
            : false;

      lastHoverState[step.chartIndex] = r.hoveredBlockId;
      lastSelectState[step.chartIndex] = r.selectedBlockId;

      allResults.push({
        stepId: step.stepId,
        kind: step.kind,
        visualChanged,
        semanticCommitMs: r.semanticCommitMs,
        framePresentedMs: r.framePresentedMs ?? null,
        selectedBlockId: r.selectedBlockId,
        hoveredBlockId: r.hoveredBlockId,
      });
      stepMarkSpecs.push({
        key: String(step.stepId),
        startMark: `synvista:action-start-${step.stepId}`,
        commitMark: `synvista:action-commit-${step.stepId}`,
      });
    }

    // Allow final compositor presentation frame to settle before shutdown profile flush
    await session.evaluate(() => new Promise((r) => setTimeout(r, 40)));

    after = await session.evaluate(() => {
      const api = globalThis.__synvistaBench;
      const counts0 = api.getResourceCounts(0);
      const heap =
        typeof performance !== "undefined" && performance.memory
          ? performance.memory.usedJSHeapSize
          : null;
      api.disposeAll();
      return { counts0, heap };
    });

    profileJson = await session.closeAndReadGeckoProfile();
  } catch (err) {
    await session.close().catch(() => {});
    throw err;
  }

  const parsed = parseFirefoxGeckoProfile(profileJson, stepMarkSpecs, {
    displayRefreshHz,
    sequential: true,
  });

  const hoverSamples = [];
  const pointerSamples = [];
  const keyboardSamples = [];
  const apiSamples = [];
  const clearSamples = [];
  const noopSamples = [];
  const semanticCommitByModality = {
    hover: [],
    pointerSelect: [],
    keyboardSelect: [],
    apiSelect: [],
    clear: [],
    noop: [],
  };
  const errors = [];

  for (const item of allResults) {
    const traceStep = parsed.results[String(item.stepId)] ?? null;
    const isNoop =
      item.kind === "noop-select" || item.kind === "noop-clear" || item.kind === "noop-update";

    const semMs =
      traceStep && typeof traceStep.commitMs === "number" && Number.isFinite(traceStep.commitMs)
        ? traceStep.commitMs
        : item.semanticCommitMs;
    if (Number.isFinite(semMs)) {
      if (item.kind === "hover") semanticCommitByModality.hover.push(semMs);
      else if (item.kind === "select-pointer") semanticCommitByModality.pointerSelect.push(semMs);
      else if (item.kind === "select-keyboard") semanticCommitByModality.keyboardSelect.push(semMs);
      else if (item.kind === "select-api") semanticCommitByModality.apiSelect.push(semMs);
      else if (item.kind === "clear") semanticCommitByModality.clear.push(semMs);
      else semanticCommitByModality.noop.push(semMs);
    }

    // S4 STRICT RULE: NEVER substitute JS duration on a non-noop visual step with missing compositor presentation!
    let measuredMs = null;
    if (isNoop) {
      measuredMs = Number.isFinite(semMs) ? semMs : null;
    } else if (
      traceStep?.hasPresentationEvidence &&
      typeof traceStep.presentationMs === "number" &&
      Number.isFinite(traceStep.presentationMs)
    ) {
      measuredMs = traceStep.presentationMs;
    } else if (!item.visualChanged) {
      continue;
    } else {
      errors.push(`missing-compositor-presentation:${item.kind}@${item.stepId}`);
      continue;
    }

    if (measuredMs === null || !Number.isFinite(measuredMs)) {
      errors.push(`non-finite-latency:${item.kind}@${item.stepId}`);
      continue;
    }
    if (item.kind === "hover") hoverSamples.push(measuredMs);
    else if (item.kind === "select-pointer") pointerSamples.push(measuredMs);
    else if (item.kind === "select-keyboard") keyboardSamples.push(measuredMs);
    else if (item.kind === "select-api") apiSamples.push(measuredMs);
    else if (item.kind === "clear") clearSamples.push(measuredMs);
    else noopSamples.push(measuredMs);
  }

  const makeDist = (samples, unc = uncertaintyMs) =>
    samples.length > 0 ? { ...summarizeSamples(samples, unc), samplesMs: samples } : null;

  return {
    capabilities: setup.capabilities,
    hoverLatency: makeDist(hoverSamples),
    pointerSelectLatency: makeDist(pointerSamples),
    keyboardSelectLatency: makeDist(keyboardSamples),
    apiSelectLatency: makeDist(apiSamples),
    clearLatency: makeDist(clearSamples),
    noopLatency: makeDist(noopSamples, null),
    semanticCommitLatency: {
      hover: makeDist(semanticCommitByModality.hover, null),
      pointerSelect: makeDist(semanticCommitByModality.pointerSelect, null),
      keyboardSelect: makeDist(semanticCommitByModality.keyboardSelect, null),
      apiSelect: makeDist(semanticCommitByModality.apiSelect, null),
      clear: makeDist(semanticCommitByModality.clear, null),
      noop: makeDist(semanticCommitByModality.noop, null),
    },
    resourceCountsAfter: after.counts0,
    heapUsedBytes: after.heap,
    errors,
  };
}

async function runInteractionRun({
  session,
  appUrl,
  candidateId,
  scenarioId,
  dpr,
  seed,
  counts,
  uncertaintyMs,
  displayRefreshHz,
  buildInteractionTrace,
}) {
  await session.goto(appUrl);
  const setup = await session.evaluate(
    async ({ cid, sid, devicePixelRatio }) => {
      const api = globalThis.__synvistaBench;
      const extras = globalThis.__synvistaBenchExtras;
      const mounted = await api.mountScene({
        candidateId: cid,
        scenarioId: sid,
        dpr: devicePixelRatio,
        sharedPreparedDataset: true,
      });
      return {
        capabilities: mounted.capabilities0,
        geom0: api.getGeometry(0),
        geom1: api.getGeometry(1),
        probes0: extras?.getProbes ? extras.getProbes(0) : [],
        probes1: extras?.getProbes ? extras.getProbes(1) : [],
      };
    },
    { cid: candidateId, sid: scenarioId, devicePixelRatio: dpr },
  );

  const steps = buildInteractionTrace(
    setup.geom0,
    setup.geom1,
    setup.probes0,
    setup.probes1,
    seed,
    counts,
  );

  const hoverSamples = [];
  const pointerSamples = [];
  const keyboardSamples = [];
  const apiSamples = [];
  const clearSamples = [];
  const noopSamples = [];
  const semanticCommitByModality = {
    hover: [],
    pointerSelect: [],
    keyboardSelect: [],
    apiSelect: [],
    clear: [],
    noop: [],
  };
  const errors = [];

  const canTrace =
    typeof session.startTracing === "function" && typeof session.stopTracing === "function";
  const hasTrustedPointer =
    typeof session.mouseMove === "function" && typeof session.clickPoint === "function";
  const hasTrustedKeyboard = typeof session.pressKey === "function";
  const chunkSize = 25;

  const lastHoverState = [null, null];
  const lastSelectState = [null, null];

  for (let offset = 0; offset < steps.length; offset += chunkSize) {
    const chunk = steps.slice(offset, offset + chunkSize).map((step, i) => ({
      ...step,
      stepId: offset + i,
      waitForFrame: true,
    }));
    const chunkStepIds = chunk.map((s) => s.stepId);
    if (canTrace) {
      await session.startTracing();
    }

    const chunkResults = [];
    for (const step of chunk) {
      const prevHover = lastHoverState[step.chartIndex];
      const prevSel = lastSelectState[step.chartIndex];
      let r;

      if (step.kind === "hover" && hasTrustedPointer) {
        const pt = await session.evaluate(
          ({ id, ci, x, y }) => {
            const extras = globalThis.__synvistaBenchExtras;
            extras.armTrustedStep(id, ci, "hover");
            return extras.getCanvasViewportPoint(ci, x, y);
          },
          { id: step.stepId, ci: step.chartIndex, x: step.x ?? 4, y: step.y ?? 4 },
        );
        await session.mouseMove(pt.clientX, pt.clientY);
        r = await session.evaluate(
          async ({ id }) => await globalThis.__synvistaBenchExtras.awaitTrustedStep(id, true),
          { id: step.stepId },
        );
      } else if (step.kind === "select-pointer" && hasTrustedPointer) {
        const pt = await session.evaluate(
          ({ id, ci, x, y }) => {
            const extras = globalThis.__synvistaBenchExtras;
            extras.armTrustedStep(id, ci, "select-pointer");
            return extras.getCanvasViewportPoint(ci, x, y);
          },
          { id: step.stepId, ci: step.chartIndex, x: step.x ?? 4, y: step.y ?? 4 },
        );
        await session.clickPoint(pt.clientX, pt.clientY);
        r = await session.evaluate(
          async ({ id }) => await globalThis.__synvistaBenchExtras.awaitTrustedStep(id, true),
          { id: step.stepId },
        );
      } else if (step.kind === "select-keyboard" && hasTrustedKeyboard) {
        const nav = await session.evaluate(
          ({ id, ci, targetId }) => {
            const extras = globalThis.__synvistaBenchExtras;
            const prep = extras.prepareKeyboardSelect(ci, targetId);
            extras.armTrustedStep(id, ci, "select-keyboard");
            return prep;
          },
          { id: step.stepId, ci: step.chartIndex, targetId: step.targetBlockId },
        );
        await session.pressKey(nav.key);
        r = await session.evaluate(
          async ({ id }) => await globalThis.__synvistaBenchExtras.awaitTrustedStep(id, true),
          { id: step.stepId },
        );
      } else {
        r = await session.evaluate(
          async (st) => await globalThis.__synvistaBench.runInteractionStep(st),
          step,
        );
        if (step.kind === "clear") {
          // Allow clear redraw to reach compositor swap before immediately-following noop-clear commits
          await session.evaluate(() => new Promise((res) => setTimeout(res, 24)));
        }
      }

      const visualChanged =
        step.kind === "hover"
          ? r.hoveredBlockId !== prevHover
          : step.kind === "select-pointer" ||
              step.kind === "select-keyboard" ||
              step.kind === "select-api" ||
              step.kind === "clear"
            ? r.selectedBlockId !== prevSel
            : false;

      lastHoverState[step.chartIndex] = r.hoveredBlockId;
      lastSelectState[step.chartIndex] = r.selectedBlockId;

      chunkResults.push({
        stepId: step.stepId,
        kind: step.kind,
        visualChanged,
        semanticCommitMs: r.semanticCommitMs,
        framePresentedMs: r.framePresentedMs ?? null,
        selectedBlockId: r.selectedBlockId,
        hoveredBlockId: r.hoveredBlockId,
      });
    }

    // Allow final compositor frame in chunk to complete before stopping trace
    await session.evaluate(() => new Promise((r) => setTimeout(r, 32)));

    let parsedSteps = [];
    if (canTrace) {
      const traceEvents = await session.stopTracing();
      const parsed = parseChromeStepPresentationTrace(traceEvents, chunkStepIds, {
        displayRefreshHz,
      });
      parsedSteps = parsed.steps;
    }

    for (let i = 0; i < chunkResults.length; i++) {
      const item = chunkResults[i];
      const traceStep = parsedSteps[i];
      const isNoop =
        item.kind === "noop-select" || item.kind === "noop-clear" || item.kind === "noop-update";

      // Record semantic commit latency separately for every step (S4)
      const semMs =
        canTrace && traceStep && typeof traceStep.semanticCommitMs === "number"
          ? traceStep.semanticCommitMs
          : item.semanticCommitMs;
      if (Number.isFinite(semMs)) {
        if (item.kind === "hover") semanticCommitByModality.hover.push(semMs);
        else if (item.kind === "select-pointer") semanticCommitByModality.pointerSelect.push(semMs);
        else if (item.kind === "select-keyboard")
          semanticCommitByModality.keyboardSelect.push(semMs);
        else if (item.kind === "select-api") semanticCommitByModality.apiSelect.push(semMs);
        else if (item.kind === "clear") semanticCommitByModality.clear.push(semMs);
        else semanticCommitByModality.noop.push(semMs);
      }

      // S4 STRICT RULE: When canTrace is true, NEVER silently substitute semanticCommitMs on a non-noop step with missing presentationMs!
      let measuredMs = null;
      if (canTrace) {
        if (isNoop) {
          measuredMs = Number.isFinite(semMs) ? semMs : null;
        } else if (traceStep && typeof traceStep.presentationMs === "number") {
          measuredMs = traceStep.presentationMs;
        } else if (!item.visualChanged) {
          // Pointer/click landed on same state -> no redraw scheduled; skip without substituting JS duration
          continue;
        } else {
          errors.push(`missing-compositor-presentation:${item.kind}@${item.stepId}`);
          continue;
        }
      } else {
        measuredMs = isNoop
          ? item.semanticCommitMs
          : (item.framePresentedMs ?? item.semanticCommitMs);
      }

      if (measuredMs === null || !Number.isFinite(measuredMs)) {
        errors.push(`non-finite-latency:${item.kind}@${offset + i}`);
        continue;
      }
      if (item.kind === "hover") hoverSamples.push(measuredMs);
      else if (item.kind === "select-pointer") pointerSamples.push(measuredMs);
      else if (item.kind === "select-keyboard") keyboardSamples.push(measuredMs);
      else if (item.kind === "select-api") apiSamples.push(measuredMs);
      else if (item.kind === "clear") clearSamples.push(measuredMs);
      else noopSamples.push(measuredMs);
    }
  }

  const after = await session.evaluate(() => {
    const api = globalThis.__synvistaBench;
    const counts0 = api.getResourceCounts(0);
    const heap =
      typeof performance !== "undefined" && performance.memory
        ? performance.memory.usedJSHeapSize
        : null;
    api.disposeAll();
    return { counts0, heap };
  });

  const makeDist = (samples, unc = uncertaintyMs) =>
    samples.length > 0 ? { ...summarizeSamples(samples, unc), samplesMs: samples } : null;

  return {
    capabilities: setup.capabilities,
    hoverLatency: makeDist(hoverSamples),
    pointerSelectLatency: makeDist(pointerSamples),
    keyboardSelectLatency: makeDist(keyboardSamples),
    apiSelectLatency: makeDist(apiSamples),
    clearLatency: makeDist(clearSamples),
    noopLatency: makeDist(noopSamples, null),
    semanticCommitLatency: {
      hover: makeDist(semanticCommitByModality.hover, null),
      pointerSelect: makeDist(semanticCommitByModality.pointerSelect, null),
      keyboardSelect: makeDist(semanticCommitByModality.keyboardSelect, null),
      apiSelect: makeDist(semanticCommitByModality.apiSelect, null),
      clear: makeDist(semanticCommitByModality.clear, null),
      noop: makeDist(semanticCommitByModality.noop, null),
    },
    resourceCountsAfter: after.counts0,
    heapUsedBytes: after.heap,
    errors,
  };
}

async function runBenchmarkMain() {
  const opts = parseBenchmarkCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      [
        "Usage: npm run benchmark -- [options]",
        "  --mode correctness|calibrate|quick|full  (default: full)",
        "  --out <dir>                              (default: .local/renderer-benchmark/<utc>)",
        "  --browsers chrome,firefox                (default: chrome,firefox)",
        "  --candidates canvas2d,zrender-canvas,pixi-webgl,pixi-webgl-corrective,pixi-webgpu",
        "  --production                             (verify built @synvista/browser production package; defaults candidates to pixi-webgl)",
        "  --headed | --headless                    (auto-detects DISPLAY/WAYLAND_DISPLAY)",
        "  --allow-software-diagnostic              (allow diagnostic timing without hardware GPU; never scored)",
        "  --full-ref-dir <dir>                     (optional pre-converted full reference dir)",
      ].join("\n"),
    );
    return;
  }

  const distAppDir = path.join(BENCHMARK_DIR, opts.production ? "dist-app-production" : "dist-app");
  if (!existsSync(path.join(distAppDir, "index.html"))) {
    throw new Error(
      `Built benchmark app not found at ${distAppDir}/index.html. Build the benchmark app first (npm run build:app in experiments/renderer-benchmark).`,
    );
  }

  // Load compiled workloads helpers for seeded traces & pan/zoom trajectories
  const workloadsMod = await import(
    pathToFileURL(path.join(BENCHMARK_DIR, "dist", "src", "workloads.js")).href
  );
  const { buildInteractionTrace, buildPanZoomTrajectory } = workloadsMod;

  // Freeze git/repo provenance ONCE BEFORE creating opts.outDir or writing any files (prevents self-poisoning gitDirty!)
  const frozenProvenance = await collectRepoProvenance(REPO_ROOT, BENCHMARK_DIR);

  const manifests = {};
  const calibrationByBrowser = {};
  const correctnessReports = [];
  const cleanupResults = [];
  const exploratory = { dots: [], panZoom: [], resizeUpdate: [] };
  const activeSessions = new Map();
  let fullRef = { dir: null, cleanup: async () => {} };
  let server = null;

  try {
    await mkdir(opts.outDir, { recursive: true });
    const runsPath = path.join(opts.outDir, "runs.jsonl");
    await writeFile(runsPath, "", { flag: "wx", encoding: "utf8" });

    fullRef = await prepareFullReferenceDir(opts.fullRefDir);
    const compactDatasetsPath = path.join(
      REPO_ROOT,
      "fixtures",
      "canonical",
      "compact",
      "datasets.json",
    );
    server = await startBenchmarkServer({
      distAppDir,
      fullRefDir: fullRef.dir,
      compactDatasetsPath,
    });

    // 1. Collect bundle & bare Node ESM import report
    const bundleImport = await collectBundleAndBareImportReport(distAppDir, {
      production: opts.production,
    });

    // 2. Launch each requested browser, probe candidate capabilities, and build frozen EnvironmentManifest
    for (const browserName of opts.browsers) {
      const session = await openBrowserSession(browserName, {
        headless: !opts.headed,
        dpr: 2,
      });

      let activeBackendByCandidate = {};
      const extraBlocked = [];

      if (session.ok) {
        activeSessions.set(browserName, session);
        activeBackendByCandidate = await probeCandidateCapabilities(
          session,
          server.url,
          opts.candidates,
        );
      } else {
        extraBlocked.push(session.blockedReason || "browser-launch-failed");
        for (const cid of opts.candidates) {
          activeBackendByCandidate[cid] = {
            candidateId: cid,
            requestedBackend: cid,
            activeBackend: null,
            hardwareAccelerated: false,
            webglRenderer: null,
            webglVendor: null,
            webgpuAdapterInfo: null,
            supported: false,
            unsupportedReason: session.error || session.blockedReason,
          };
        }
      }

      manifests[browserName] = await buildEnvironmentManifest({
        repoRoot: REPO_ROOT,
        benchmarkDir: BENCHMARK_DIR,
        dpr: 2,
        browserInfo: session.browserInfo,
        activeBackendByCandidate,
        frozenProvenance,
        extraBlockedReasons: extraBlocked,
      });
    }

    // 3. Write immutable plan.json with flag: "wx" BEFORE any timing runs
    const plan = {
      schema: "synvista-s4-benchmark-plan/1",
      createdAtUtc: new Date().toISOString(),
      mode: opts.mode,
      production: opts.production,
      ...(opts.production ? { productionBrowserPackage: "@synvista/browser" } : {}),
      headed: opts.headed,
      allowSoftwareDiagnostic: opts.allowSoftwareDiagnostic,
      browsers: opts.browsers,
      candidates: opts.candidates,
      serverAssetInventory: server.assetInventory,
      fullReferenceAvailable: Boolean(fullRef.dir),
      manifests,
    };
    const planSha256 = await writeImmutablePlan(opts.outDir, plan);
    console.log(`Frozen plan.json (${planSha256.slice(0, 12)}) in ${opts.outDir}`);

    const appendRun = async (record) => {
      await appendFile(runsPath, JSON.stringify({ planSha256, ...record }) + "\n", "utf8");
    };

    // 4. Execute per-browser calibration, correctness admission, cleanup, timing, and exploratory runs
    for (const browserName of opts.browsers) {
      const session = activeSessions.get(browserName);
      const manifest = manifests[browserName];
      if (!session) {
        calibrationByBrowser[browserName] = {
          browserName,
          method: "browser-unavailable",
          hasCompositorEvidence: false,
          pass: false,
          slope: null,
          maxUncertaintyMs: null,
          blockedReasons: manifest.blockedReasons,
          results: [],
        };
        continue;
      }

      // 4a. Presentation Calibration BEFORE scoring
      const launchProfiledFirefoxForCal =
        browserName === "firefox" && opts.headed
          ? async ({ geckoProfilePath }) => {
              const s = await launchFirefoxSession({
                headless: false,
                dpr: 2,
                viewport: { width: 1680, height: 1050 },
                geckoProfilePath,
              });
              if (!s.ok) {
                throw new Error(
                  `Profiled Firefox calibration launch failed: ${s.error || s.blockedReason}`,
                );
              }
              return s;
            }
          : null;
      let activeSession = session;
      const pauseFirefoxMainSession = async () => {
        if (browserName === "firefox" && activeSession) {
          await activeSession.close().catch(() => {});
          activeSessions.delete(browserName);
          activeSession = null;
        }
      };
      const ensureBrowserSession = async () => {
        if (activeSession) return activeSession;
        const reopened = await openBrowserSession(browserName, {
          headless: !opts.headed,
          dpr: 2,
        });
        if (!reopened.ok) {
          throw new Error(
            `Failed to reopen ${browserName} session: ${reopened.error || reopened.blockedReason}`,
          );
        }
        activeSessions.set(browserName, reopened);
        activeSession = reopened;
        return reopened;
      };

      if (launchProfiledFirefoxForCal) {
        // Never overlap two Snap Firefox processes on the same Wayland compositor
        await pauseFirefoxMainSession();
      } else {
        await activeSession.goto(server.url);
      }
      const cal = await runCalibrationProtocol({
        session: activeSession,
        browserName,
        outDir: opts.outDir,
        delaysMs: [0, 50, 100],
        samplesPerDelay: opts.mode === "quick" ? 3 : 5,
        displayRefreshHz: manifest.displayRefreshHz,
        appUrl: server.url,
        launchProfiledFirefoxSession: launchProfiledFirefoxForCal,
      });
      calibrationByBrowser[browserName] = cal;
      console.log(
        `[${browserName}] calibration pass=${cal.pass} method=${cal.method} uncertainty=${cal.maxUncertaintyMs}ms`,
      );

      if (opts.mode === "calibrate") {
        continue;
      }

      const workSession = await ensureBrowserSession();

      // 4b. Correctness admission before timing
      const correctnessScenarios = buildCorrectnessScenarios(Boolean(fullRef.dir));
      const candidateCorrectnessPassed = new Map();
      for (const candidateId of opts.candidates) {
        const reports = await runCorrectnessSuiteForCandidate(
          workSession,
          server.url,
          browserName,
          candidateId,
          correctnessScenarios,
          { production: opts.production },
        );
        correctnessReports.push(...reports);
        const passedAll = reports.length > 0 && reports.every((r) => r.pass);
        candidateCorrectnessPassed.set(candidateId, passedAll);
        console.log(
          `[${browserName}] correctness ${candidateId}: ${passedAll ? "PASS" : "FAIL"} (${reports.filter((r) => r.pass).length}/${reports.length})`,
        );
      }

      // 4c. 100-cycle create/update/dispose cleanup leak check (representative workload)
      const cleanupScenarioId = opts.mode === "full" ? "main-1000" : "synth-100-cross50";
      for (const candidateId of opts.candidates) {
        await workSession.goto(server.url);
        try {
          const res = await workSession.evaluate(
            async ({ cid, sid }) => {
              const extras = globalThis.__synvistaBenchExtras;
              if (!extras || typeof extras.runCleanupCycles !== "function") {
                return { cycles: 0, leaked: true, error: "runCleanupCycles missing" };
              }
              return await extras.runCleanupCycles(cid, 100, sid);
            },
            { cid: candidateId, sid: cleanupScenarioId },
          );
          cleanupResults.push({ browserName, candidateId, ...res });
        } catch (err) {
          cleanupResults.push({
            browserName,
            candidateId,
            scenarioId: cleanupScenarioId,
            requestedBackend: candidateId,
            activeBackend: null,
            supported: false,
            cycles: 0,
            leaked: true,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      if (opts.mode === "correctness") {
        continue;
      }

      // Guard: in full mode without --allow-software-diagnostic, do NOT run software timing
      if (
        opts.mode === "full" &&
        !manifest.hardwareAccelerationVerified &&
        !opts.allowSoftwareDiagnostic
      ) {
        console.log(
          `[${browserName}] hardwareAccelerationVerified=false (${manifest.blockedReasons.join(", ")}); skipping full scored timing (pass --allow-software-diagnostic for diagnostic runs).`,
        );
        continue;
      }

      const mainLane = resolveRunLane({
        mode: opts.mode,
        hardwareAccelerationVerified: manifest.hardwareAccelerationVerified,
        calibrationPass: cal.pass,
        requestedLane: "scored",
      });

      const resolveEffectiveLane = (baseLane, candidateId, capabilities) => {
        if (baseLane === "warmup" || baseLane === "exploratory" || baseLane === "fallback") {
          return baseLane;
        }
        if (
          !capabilities ||
          capabilities.supported !== true ||
          capabilities.activeBackend !== candidateId
        ) {
          return "fallback";
        }
        return baseLane;
      };

      const warmupCount = opts.mode === "full" ? 5 : 1;
      const firstDisplayCount = opts.mode === "full" ? 30 : 3;
      const interactionRunCount = opts.mode === "full" ? 5 : 1;
      const interactionCounts =
        opts.mode === "full"
          ? {
              hoverCount: 200,
              pointerSelectCount: 100,
              keyboardSelectCount: 100,
              apiSelectCount: 100,
            }
          : {
              hoverCount: 20,
              pointerSelectCount: 10,
              keyboardSelectCount: 10,
              apiSelectCount: 10,
              allowDiagnosticSubMinimum: true,
            };

      // 4d. Warmups + First-display fresh-instance runs (rotated candidate order)
      for (let w = 0; w < warmupCount; w++) {
        for (const candidateId of rotateCandidates(opts.candidates, w)) {
          const sample = await runFirstDisplaySample({
            session: workSession,
            appUrl: server.url,
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            sharedPreparedDataset: true,
            displayRefreshHz: manifest.displayRefreshHz,
          });
          await appendRun({
            browserName,
            runId: `${browserName}-${candidateId}-warmup-${w}`,
            timestampUtc: new Date().toISOString(),
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            lane: "warmup",
            sharedPreparedDataset: true,
            capabilities: sample.capabilities,
            stageTimings: sample.stageTimings,
            hoverLatency: null,
            pointerSelectLatency: null,
            keyboardSelectLatency: null,
            apiSelectLatency: null,
            clearLatency: null,
            noopLatency: null,
            semanticCommitLatency: null,
            resourceCountsAfter: sample.resourceCountsAfter,
            longTaskCount: null,
            heapUsedBytes: sample.heapUsedBytes,
            correctnessPass: Boolean(candidateCorrectnessPassed.get(candidateId)),
            errors: [],
          });
        }
      }

      const useProfiledFirefox =
        browserName === "firefox" &&
        opts.headed &&
        cal.pass === true &&
        cal.method === "firefox-gecko-profiler-compositor";

      if (useProfiledFirefox) {
        await pauseFirefoxMainSession();
        const sharedItems = [];
        for (let i = 0; i < firstDisplayCount; i++) {
          for (const candidateId of rotateCandidates(opts.candidates, i)) {
            sharedItems.push({
              runId: `${browserName}-${candidateId}-fd-shared-${i}`,
              candidateId,
              scenarioId: "main-1000",
              dpr: 2,
              sharedPreparedDataset: true,
              markSuffix: `fd-shared-${i}-${candidateId}`,
            });
          }
        }
        const batchSize = 15;
        for (let bStart = 0; bStart < sharedItems.length; bStart += batchSize) {
          const batchSlice = sharedItems.slice(bStart, bStart + batchSize);
          const batchResults = await runProfiledFirefoxFirstDisplayBatch({
            items: batchSlice,
            appUrl: server.url,
            outDir: opts.outDir,
            batchTag: `ff-fd-shared-${bStart}`,
            dpr: 2,
            displayRefreshHz: manifest.displayRefreshHz,
          });
          for (const res of batchResults) {
            const { item } = res;
            await appendRun({
              browserName,
              runId: item.runId,
              timestampUtc: new Date().toISOString(),
              candidateId: item.candidateId,
              scenarioId: item.scenarioId,
              dpr: item.dpr,
              lane: resolveEffectiveLane(mainLane, item.candidateId, res.capabilities),
              sharedPreparedDataset: true,
              capabilities: res.capabilities,
              stageTimings: res.stageTimings,
              hoverLatency: null,
              pointerSelectLatency: null,
              keyboardSelectLatency: null,
              apiSelectLatency: null,
              clearLatency: null,
              noopLatency: null,
              semanticCommitLatency: null,
              resourceCountsAfter: res.resourceCountsAfter,
              longTaskCount: null,
              heapUsedBytes: res.heapUsedBytes,
              correctnessPass:
                Boolean(candidateCorrectnessPassed.get(item.candidateId)) &&
                res.errors.length === 0,
              errors: res.errors,
            });
          }
        }

        // Independent-dataset first-display batch via Gecko Profiler
        const indepItems = opts.candidates.map((candidateId) => ({
          runId: `${browserName}-${candidateId}-fd-indep-0`,
          candidateId,
          scenarioId: "main-1000",
          dpr: 2,
          sharedPreparedDataset: false,
          markSuffix: `fd-indep-${candidateId}`,
        }));
        const indepResults = await runProfiledFirefoxFirstDisplayBatch({
          items: indepItems,
          appUrl: server.url,
          outDir: opts.outDir,
          batchTag: "ff-fd-indep",
          dpr: 2,
          displayRefreshHz: manifest.displayRefreshHz,
        });
        for (const res of indepResults) {
          const { item } = res;
          await appendRun({
            browserName,
            runId: item.runId,
            timestampUtc: new Date().toISOString(),
            candidateId: item.candidateId,
            scenarioId: item.scenarioId,
            dpr: item.dpr,
            lane: resolveEffectiveLane("diagnostic", item.candidateId, res.capabilities),
            sharedPreparedDataset: false,
            capabilities: res.capabilities,
            stageTimings: res.stageTimings,
            hoverLatency: null,
            pointerSelectLatency: null,
            keyboardSelectLatency: null,
            apiSelectLatency: null,
            clearLatency: null,
            noopLatency: null,
            semanticCommitLatency: null,
            resourceCountsAfter: res.resourceCountsAfter,
            longTaskCount: null,
            heapUsedBytes: res.heapUsedBytes,
            correctnessPass:
              Boolean(candidateCorrectnessPassed.get(item.candidateId)) && res.errors.length === 0,
            errors: res.errors,
          });
        }
      } else {
        for (let i = 0; i < firstDisplayCount; i++) {
          for (const candidateId of rotateCandidates(opts.candidates, i)) {
            const sample = await runFirstDisplaySample({
              session: workSession,
              appUrl: server.url,
              candidateId,
              scenarioId: "main-1000",
              dpr: 2,
              sharedPreparedDataset: true,
              displayRefreshHz: manifest.displayRefreshHz,
            });
            await appendRun({
              browserName,
              runId: `${browserName}-${candidateId}-fd-shared-${i}`,
              timestampUtc: new Date().toISOString(),
              candidateId,
              scenarioId: "main-1000",
              dpr: 2,
              lane: resolveEffectiveLane(mainLane, candidateId, sample.capabilities),
              sharedPreparedDataset: true,
              capabilities: sample.capabilities,
              stageTimings: sample.stageTimings,
              hoverLatency: null,
              pointerSelectLatency: null,
              keyboardSelectLatency: null,
              apiSelectLatency: null,
              clearLatency: null,
              noopLatency: null,
              semanticCommitLatency: null,
              resourceCountsAfter: sample.resourceCountsAfter,
              longTaskCount: null,
              heapUsedBytes: sample.heapUsedBytes,
              correctnessPass: Boolean(candidateCorrectnessPassed.get(candidateId)),
              errors: [],
            });
          }
        }

        // Independent-dataset first-display run to expose duplicated preparation cost (S4 requirement)
        for (const candidateId of opts.candidates) {
          const sample = await runFirstDisplaySample({
            session: workSession,
            appUrl: server.url,
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            sharedPreparedDataset: false,
            displayRefreshHz: manifest.displayRefreshHz,
          });
          await appendRun({
            browserName,
            runId: `${browserName}-${candidateId}-fd-indep-0`,
            timestampUtc: new Date().toISOString(),
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            lane: resolveEffectiveLane("diagnostic", candidateId, sample.capabilities),
            sharedPreparedDataset: false,
            capabilities: sample.capabilities,
            stageTimings: sample.stageTimings,
            hoverLatency: null,
            pointerSelectLatency: null,
            keyboardSelectLatency: null,
            apiSelectLatency: null,
            clearLatency: null,
            noopLatency: null,
            semanticCommitLatency: null,
            resourceCountsAfter: sample.resourceCountsAfter,
            longTaskCount: null,
            heapUsedBytes: sample.heapUsedBytes,
            correctnessPass: Boolean(candidateCorrectnessPassed.get(candidateId)),
            errors: [],
          });
        }
      }

      // 4e. Interaction runs (rotated candidate order)
      for (let r = 0; r < interactionRunCount; r++) {
        for (const candidateId of rotateCandidates(opts.candidates, r)) {
          const res = useProfiledFirefox
            ? await runProfiledFirefoxInteractionRun({
                appUrl: server.url,
                outDir: opts.outDir,
                runTag: `ff-int-${r}-${candidateId}`,
                candidateId,
                scenarioId: "main-1000",
                dpr: 2,
                seed: 9000 + r,
                counts: interactionCounts,
                uncertaintyMs: cal.maxUncertaintyMs,
                displayRefreshHz: manifest.displayRefreshHz,
                buildInteractionTrace,
              })
            : await runInteractionRun({
                session: workSession,
                appUrl: server.url,
                candidateId,
                scenarioId: "main-1000",
                dpr: 2,
                seed: 9000 + r,
                counts: interactionCounts,
                uncertaintyMs: cal.maxUncertaintyMs,
                displayRefreshHz: manifest.displayRefreshHz,
                buildInteractionTrace,
              });
          await appendRun({
            browserName,
            runId: `${browserName}-${candidateId}-int-${r}`,
            timestampUtc: new Date().toISOString(),
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            lane: resolveEffectiveLane(mainLane, candidateId, res.capabilities),
            sharedPreparedDataset: true,
            capabilities: res.capabilities,
            stageTimings: null,
            hoverLatency: res.hoverLatency,
            pointerSelectLatency: res.pointerSelectLatency,
            keyboardSelectLatency: res.keyboardSelectLatency,
            apiSelectLatency: res.apiSelectLatency,
            clearLatency: res.clearLatency,
            noopLatency: res.noopLatency,
            semanticCommitLatency: res.semanticCommitLatency,
            resourceCountsAfter: res.resourceCountsAfter,
            longTaskCount: null,
            heapUsedBytes: res.heapUsedBytes,
            correctnessPass:
              Boolean(candidateCorrectnessPassed.get(candidateId)) && res.errors.length === 0,
            errors: res.errors,
          });
        }
      }

      // 4e-2. Resize and update latency distributions (quick & full)
      const postSession = await ensureBrowserSession();
      for (const candidateId of opts.candidates) {
        await postSession.goto(server.url);
        try {
          const ru = await postSession.evaluate(async (cid) => {
            const extras = globalThis.__synvistaBenchExtras;
            if (!extras || typeof extras.runResizeAndUpdateProbe !== "function") return null;
            return await extras.runResizeAndUpdateProbe(cid, "main-1000");
          }, candidateId);
          if (ru) {
            const cap = manifest.activeBackendByCandidate?.[candidateId];
            exploratory.resizeUpdate.push({
              browserName,
              candidateId,
              activeBackend: cap?.activeBackend ?? null,
              supported: cap?.supported ?? null,
              scenarioId: "main-1000",
              resizeSummary:
                ru.resizeSamplesMs?.length > 0 ? summarizeSamples(ru.resizeSamplesMs) : null,
              styleUpdateSummary:
                ru.styleUpdateSamplesMs?.length > 0
                  ? summarizeSamples(ru.styleUpdateSamplesMs)
                  : null,
              selectionUpdateSummary:
                ru.selectionUpdateSamplesMs?.length > 0
                  ? summarizeSamples(ru.selectionUpdateSamplesMs)
                  : null,
              dataUpdateSummary:
                ru.dataUpdateSamplesMs?.length > 0
                  ? summarizeSamples(ru.dataUpdateSamplesMs)
                  : null,
              zeroSizeResumePass: ru.zeroSizeResumePass,
              dprSwitchPass: ru.dprSwitchPass,
              longTaskCount: ru.longTaskCount,
              raw: ru,
            });
          }
        } catch (err) {
          exploratory.resizeUpdate.push({
            browserName,
            candidateId,
            scenarioId: "main-1000",
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      // 4f. Scaling, payload, S2 reference matrix & degraded Canvas fallback lane (full mode)
      if (opts.mode === "full") {
        // Full 18-cell (100|1000|10000) x (0%|50%|100%) x (DPR 1|2) matrix + adversarial + payload 1x/10x + S2 reference
        const syntheticGridScenarios = [
          "synth-100-cross0",
          "synth-100-cross50",
          "synth-100-cross100",
          "synth-1000-cross0",
          "synth-1000-cross50",
          "synth-1000-cross100",
          "synth-10000-cross0",
          "synth-10000-cross50",
          "synth-10000-cross100",
        ];
        const dpr2MatrixScenarios = [
          ...syntheticGridScenarios.map((scenarioId) => ({ scenarioId, dpr: 2 })),
          { scenarioId: "main-1000-adversarial", dpr: 2 },
          { scenarioId: "payload-1x", dpr: 2 },
          { scenarioId: "payload-10x", dpr: 2 },
          { scenarioId: "ref-compact-scope-mapping", dpr: 2 },
          ...(fullRef.dir
            ? [
                { scenarioId: "ref-full-filtered", dpr: 2 },
                { scenarioId: "ref-full-unfiltered", dpr: 2 },
              ]
            : []),
        ];
        const dpr1MatrixScenarios = syntheticGridScenarios.map((scenarioId) => ({
          scenarioId,
          dpr: 1,
        }));

        const runMatrixBatch = async (targetSession, items) => {
          for (let idx = 0; idx < items.length; idx++) {
            const item = items[idx];
            for (const candidateId of rotateCandidates(opts.candidates, idx)) {
              const sample = await runFirstDisplaySample({
                session: targetSession,
                appUrl: server.url,
                candidateId,
                scenarioId: item.scenarioId,
                dpr: item.dpr,
                sharedPreparedDataset: true,
                displayRefreshHz: manifest.displayRefreshHz,
              });
              await appendRun({
                browserName,
                runId: `${browserName}-${candidateId}-matrix-${item.scenarioId}-dpr${item.dpr}`,
                timestampUtc: new Date().toISOString(),
                candidateId,
                scenarioId: item.scenarioId,
                dpr: item.dpr,
                lane: resolveEffectiveLane("diagnostic", candidateId, sample.capabilities),
                sharedPreparedDataset: true,
                capabilities: sample.capabilities,
                stageTimings: sample.stageTimings,
                hoverLatency: null,
                pointerSelectLatency: null,
                keyboardSelectLatency: null,
                apiSelectLatency: null,
                clearLatency: null,
                noopLatency: null,
                semanticCommitLatency: null,
                resourceCountsAfter: sample.resourceCountsAfter,
                longTaskCount: null,
                heapUsedBytes: sample.heapUsedBytes,
                correctnessPass: Boolean(candidateCorrectnessPassed.get(candidateId)),
                errors: [],
              });
            }
          }
        };

        await runMatrixBatch(postSession, dpr2MatrixScenarios);

        // Open a genuine DPR 1 browser context/session so DPR 1 matrix runs execute at true deviceScaleFactor=1
        if (browserName === "firefox") {
          await pauseFirefoxMainSession();
        }
        const dpr1Session = await openBrowserSession(browserName, {
          headless: !opts.headed,
          dpr: 1,
        });
        if (dpr1Session.ok) {
          try {
            await runMatrixBatch(dpr1Session, dpr1MatrixScenarios);
          } finally {
            await dpr1Session.close().catch(() => {});
          }
        }

        // Degraded Canvas fallback timing lane for GPU candidates (S4: reported separately)
        const fallbackSession = await ensureBrowserSession();
        const gpuCandidates = opts.candidates.filter((c) => c.startsWith("pixi-"));
        for (const candidateId of gpuCandidates) {
          const sample = await runFirstDisplaySample({
            session: fallbackSession,
            appUrl: server.url,
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            sharedPreparedDataset: true,
            displayRefreshHz: manifest.displayRefreshHz,
            failureHooks0: { failInit: true },
            failureHooks1: { failInit: true },
          });
          await appendRun({
            browserName,
            runId: `${browserName}-${candidateId}-degraded-fallback-fd-0`,
            timestampUtc: new Date().toISOString(),
            candidateId,
            scenarioId: "main-1000",
            dpr: 2,
            lane: "fallback",
            sharedPreparedDataset: true,
            capabilities: sample.capabilities,
            stageTimings: sample.stageTimings,
            hoverLatency: null,
            pointerSelectLatency: null,
            keyboardSelectLatency: null,
            apiSelectLatency: null,
            clearLatency: null,
            noopLatency: null,
            semanticCommitLatency: null,
            resourceCountsAfter: sample.resourceCountsAfter,
            longTaskCount: null,
            heapUsedBytes: sample.heapUsedBytes,
            correctnessPass: Boolean(candidateCorrectnessPassed.get(candidateId)),
            errors: [],
          });
        }
      }

      // 4g. Exploratory dot cloud + pan/zoom (quick: 100k dots + 20 frames on Chrome supported candidates; full: 100k/1M + 60 frames)
      const exploratoryPlan = buildExploratoryPlan({
        mode: opts.mode,
        browserName,
        candidates: opts.candidates,
        activeBackendByCandidate: manifest.activeBackendByCandidate,
        production: opts.production,
      });
      if (exploratoryPlan.run) {
        const expSession = await ensureBrowserSession();
        const panZoomFrames = buildPanZoomTrajectory(exploratoryPlan.panZoomFrameCount, 3030);
        for (const candidateId of exploratoryPlan.candidates) {
          for (const dotCount of exploratoryPlan.dotCounts) {
            await expSession.goto(server.url);
            try {
              const dotRes = await expSession.evaluate(
                async ({ cid, cnt }) => {
                  const api = globalThis.__synvistaBench;
                  const out = await api.runExploratoryDots(cid, cnt, 2026);
                  api.disposeAll();
                  return out;
                },
                { cid: candidateId, cnt: dotCount },
              );
              exploratory.dots.push({
                browserName,
                candidateId,
                count: dotCount,
                mode: opts.mode,
                ...dotRes,
              });
            } catch (err) {
              exploratory.dots.push({
                browserName,
                candidateId,
                count: dotCount,
                mode: opts.mode,
                error: err instanceof Error ? err.message : String(err),
              });
            }
          }

          await expSession.goto(server.url);
          try {
            const pzRes = await expSession.evaluate(
              async ({ cid, frames }) => {
                const api = globalThis.__synvistaBench;
                await api.mountScene({
                  candidateId: cid,
                  scenarioId: "main-1000",
                  dpr: 2,
                  sharedPreparedDataset: true,
                });
                const out = await api.runExploratoryPanZoom(frames);
                api.disposeAll();
                return out;
              },
              { cid: candidateId, frames: panZoomFrames },
            );
            exploratory.panZoom.push({
              browserName,
              candidateId,
              mode: opts.mode,
              frameCount: panZoomFrames.length,
              summary:
                pzRes.frameIntervalsMs?.length > 0
                  ? summarizeSamples(pzRes.frameIntervalsMs)
                  : null,
              frameIntervalsMs: pzRes.frameIntervalsMs,
            });
          } catch (err) {
            exploratory.panZoom.push({
              browserName,
              candidateId,
              mode: opts.mode,
              frameCount: panZoomFrames.length,
              error: err instanceof Error ? err.message : String(err),
            });
          }
        }
      }
    }

    // 5. Write remaining evidence files and seal complete.json with SHA-256 digests
    const artifactsToWrite = {
      "correctness.json": JSON.stringify({ reports: correctnessReports }, null, 2) + "\n",
      "calibration.json": JSON.stringify({ byBrowser: calibrationByBrowser }, null, 2) + "\n",
      "bundle-import.json": JSON.stringify(bundleImport, null, 2) + "\n",
      "cleanup.json": JSON.stringify({ results: cleanupResults }, null, 2) + "\n",
      "exploratory.json": JSON.stringify(exploratory, null, 2) + "\n",
    };

    for (const [filename, content] of Object.entries(artifactsToWrite)) {
      await writeFile(path.join(opts.outDir, filename), content, { flag: "wx", encoding: "utf8" });
    }

    const sealedFiles = [
      "plan.json",
      "runs.jsonl",
      "correctness.json",
      "calibration.json",
      "bundle-import.json",
      "cleanup.json",
      "exploratory.json",
    ];

    // Also seal ALL calibration/*.json trace files into complete.json's fileSha256!
    const calDir = path.join(opts.outDir, "calibration");
    try {
      const calEntries = (await readdir(calDir, { withFileTypes: true }))
        .filter((e) => e.isFile() && e.name.endsWith(".json"))
        .map((e) => path.posix.join("calibration", e.name))
        .sort();
      sealedFiles.push(...calEntries);
    } catch {
      // calibration/ directory absent when no browsers launched
    }

    const fileSha256 = {};
    for (const filename of sealedFiles) {
      const buf = await readFile(path.join(opts.outDir, filename));
      fileSha256[filename] = sha256Buffer(buf);
    }

    await writeFile(
      path.join(opts.outDir, "complete.json"),
      JSON.stringify(
        {
          schema: "synvista-s4-benchmark-complete/1",
          completedAtUtc: new Date().toISOString(),
          planSha256,
          fileSha256,
        },
        null,
        2,
      ) + "\n",
      { flag: "wx", encoding: "utf8" },
    );

    // 6. Run independent readback auditor automatically to verify integrity (without duplicating REPORT.md inside evidenceDir)
    const audit = await auditEvidenceDirectory(opts.outDir);
    console.log(
      `Benchmark complete. Status=${audit.decisionStatus}, Recommended=${audit.recommendedCandidate ?? "none"}, Evidence=${opts.outDir}`,
    );
  } finally {
    for (const session of activeSessions.values()) {
      await session.close().catch(() => {});
    }
    if (server) {
      await server.close().catch(() => {});
    }
    await fullRef.cleanup().catch(() => {});
    await sleep(20);
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  runBenchmarkMain().catch((err) => {
    console.error(
      `Benchmark failed: ${err instanceof Error ? err.stack || err.message : String(err)}`,
    );
    process.exit(1);
  });
}
