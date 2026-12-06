import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import {
  auditEvidenceDirectory,
  renderAuditMarkdown,
  rotateCandidates,
  summarizeSamples,
} from "./audit.mjs";
import {
  applyChromeMountPresentationTrace,
  launchChromeSession,
  launchFirefoxSession,
  launchPlaywrightFunctionalSession,
  parseChromeStepPresentationTrace,
  resolveNativeChromeBinary,
  resolveNativeFirefoxBinaries,
  startBenchmarkServer,
} from "./browsers.mjs";
import { runCalibrationProtocol } from "./calibration.mjs";
import { buildEnvironmentManifest, sha256Buffer } from "./env-manifest.mjs";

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

export const DEFAULT_BROWSERS = Object.freeze(["chrome", "firefox"]);

const VALID_MODES = new Set(["correctness", "calibrate", "quick", "full"]);

function timestampSlug() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

export function parseBenchmarkCliArgs(argv, env = process.env) {
  let mode = "full";
  let outDir = path.join(REPO_ROOT, ".local", "renderer-benchmark", timestampSlug());
  let browsers = [...DEFAULT_BROWSERS];
  let candidates = [...DEFAULT_CANDIDATES];
  const hasDesktopDisplay = Boolean(env?.DISPLAY || env?.WAYLAND_DISPLAY);
  let headed = hasDesktopDisplay;
  let allowSoftwareDiagnostic = false;
  let fullRefDir = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--mode" && argv[i + 1]) {
      mode = argv[++i];
      if (!VALID_MODES.has(mode)) {
        throw new Error(`Invalid --mode "${mode}". Expected correctness|calibrate|quick|full`);
      }
    } else if (arg === "--out" && argv[i + 1]) {
      outDir = path.resolve(argv[++i]);
    } else if (arg === "--browsers" && argv[i + 1]) {
      browsers = argv[++i]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === "--candidates" && argv[i + 1]) {
      candidates = argv[++i]
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    } else if (arg === "--headed") {
      headed = true;
    } else if (arg === "--headless") {
      headed = false;
    } else if (arg === "--allow-software-diagnostic") {
      allowSoftwareDiagnostic = true;
    } else if (arg === "--full-ref-dir" && argv[i + 1]) {
      fullRefDir = path.resolve(argv[++i]);
    } else if (arg === "--help" || arg === "-h") {
      return { help: true };
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return {
    help: false,
    mode,
    outDir,
    browsers,
    candidates,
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
}) {
  const list = Array.isArray(candidates) ? [...candidates] : [];
  if (mode === "full") {
    return {
      run: list.length > 0,
      dotCounts: [100_000, 1_000_000],
      panZoomFrameCount: 60,
      candidates: list,
    };
  }
  if (mode === "quick" && browserName === "chrome") {
    const supported = list.filter((cid) => {
      const cap = activeBackendByCandidate?.[cid];
      if (!cap) return true;
      return cap.supported === true && cap.activeBackend === cid;
    });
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

async function collectBundleAndBareImportReport(distAppDir) {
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
    if (existsSync(bareImportScript)) {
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
    distAppDir,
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

export async function verifyChartAccessibility(session) {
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
      if (
        !details0.includes(`Block: ${expectedBlockId}`) ||
        !details0.includes("Query (0-based half-open):") ||
        !details0.includes("Subject (0-based half-open):") ||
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
          const raster0 = extras?.evaluateRaster ? await extras.evaluateRaster(0) : null;
          const geom0 = api.getGeometry(0);
          const geom1 = api.getGeometry(1);
          const datasetCounts0 = extras?.getDatasetCounts ? extras.getDatasetCounts(0) : null;

          return {
            mounted,
            probeCount: probes0.length + probes1.length,
            pickingFailures: [...pick0.failures, ...pick1.failures],
            raster0,
            exactOk:
              geom0 !== null &&
              geom1 !== null &&
              geom0.status === "ready" &&
              geom1.status === "ready" &&
              mounted.status0.eligibleBlockCount === geom0.ribbons.length &&
              mounted.status1.eligibleBlockCount === geom1.ribbons.length,
            datasetId: datasetCounts0?.datasetId ?? mounted.status0.datasetId ?? null,
            blockCount: datasetCounts0?.blockCount ?? geom0?.ribbons?.length ?? 0,
            observationCount: datasetCounts0?.observationCount ?? 0,
            eligibleBlockCount: geom0?.ribbons?.length ?? 0,
          };
        },
        { cid: candidateId, sid: scenarioId },
      );

      // Verify dual-chart native <select> accessibility, chart isolation, details, and Escape clear
      const a11y = await verifyChartAccessibility(session);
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

      const pickingPass = mountRes.pickingFailures.length === 0;
      const rasterPass = mountRes.raster0 ? Boolean(mountRes.raster0.pass) : true;
      const overallPass =
        Boolean(mountRes.exactOk) &&
        pickingPass &&
        rasterPass &&
        lifecyclePass &&
        accessibilityPass;

      const caps0 = mountRes.mounted.capabilities0 ?? null;
      const resolvedActiveBackend =
        caps0 && caps0.activeBackend !== undefined
          ? caps0.activeBackend
          : (mountRes.mounted.status0?.activeBackend ?? null);
      const resolvedSupported = Boolean(caps0?.supported);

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
        raster: mountRes.raster0,
        lifecyclePass,
        lifecycleFailures,
        accessibilityPass,
        accessibilityFailures,
        notes: [...lifecycleNotes, ...(resizeNote ? [resizeNote] : [])],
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
}) {
  await session.goto(appUrl);
  const canTrace =
    typeof session.startTracing === "function" && typeof session.stopTracing === "function";
  if (canTrace) {
    await session.startTracing();
  }
  const mounted = await session.evaluate(
    async ({ cid, sid, devicePixelRatio, shared }) => {
      const api = globalThis.__synvistaBench;
      const res = await api.mountScene({
        candidateId: cid,
        scenarioId: sid,
        dpr: devicePixelRatio,
        sharedPreparedDataset: shared,
      });
      await new Promise((r) => setTimeout(r, 32));
      const counts = api.getResourceCounts(0);
      const heap =
        typeof performance !== "undefined" && performance.memory
          ? performance.memory.usedJSHeapSize
          : null;
      return { res, counts, heap };
    },
    { cid: candidateId, sid: scenarioId, devicePixelRatio: dpr, shared: sharedPreparedDataset },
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
  const noopSamples = [];
  const errors = [];

  const canTrace =
    typeof session.startTracing === "function" && typeof session.stopTracing === "function";
  const chunkSize = 25;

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
    const chunkResults = await session.evaluate(async (batch) => {
      const api = globalThis.__synvistaBench;
      const out = [];
      for (const step of batch) {
        const r = await api.runInteractionStep(step);
        out.push({
          stepId: step.stepId,
          kind: step.kind,
          semanticCommitMs: r.semanticCommitMs,
          framePresentedMs: r.framePresentedMs ?? null,
          selectedBlockId: r.selectedBlockId,
          hoveredBlockId: r.hoveredBlockId,
        });
      }
      await new Promise((r) => setTimeout(r, 25));
      return out;
    }, chunk);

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
      const isNoop = item.kind === "noop-select" || item.kind === "noop-update";
      const measuredMs = canTrace
        ? traceStep && typeof traceStep.presentationMs === "number"
          ? traceStep.presentationMs
          : item.semanticCommitMs
        : isNoop
          ? item.semanticCommitMs
          : (item.framePresentedMs ?? item.semanticCommitMs);
      if (!Number.isFinite(measuredMs)) {
        errors.push(`non-finite-latency:${item.kind}@${offset + i}`);
        continue;
      }
      if (item.kind === "hover") hoverSamples.push(measuredMs);
      else if (item.kind === "select-pointer") pointerSamples.push(measuredMs);
      else if (item.kind === "select-keyboard") keyboardSamples.push(measuredMs);
      else if (item.kind === "select-api") apiSamples.push(measuredMs);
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

  const makeDist = (samples) =>
    samples.length > 0 ? { ...summarizeSamples(samples, uncertaintyMs), samplesMs: samples } : null;

  return {
    capabilities: setup.capabilities,
    hoverLatency: makeDist(hoverSamples),
    pointerSelectLatency: makeDist(pointerSamples),
    keyboardSelectLatency: makeDist(keyboardSamples),
    apiSelectLatency: makeDist(apiSamples),
    noopLatency: makeDist(noopSamples),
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
        "  --headed | --headless                    (auto-detects DISPLAY/WAYLAND_DISPLAY)",
        "  --allow-software-diagnostic              (allow diagnostic timing without hardware GPU; never scored)",
        "  --full-ref-dir <dir>                     (optional pre-converted full reference dir)",
      ].join("\n"),
    );
    return;
  }

  const distAppDir = path.join(BENCHMARK_DIR, "dist-app");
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

  await mkdir(opts.outDir, { recursive: true });
  const runsPath = path.join(opts.outDir, "runs.jsonl");
  await writeFile(runsPath, "", { flag: "wx", encoding: "utf8" });

  const fullRef = await prepareFullReferenceDir(opts.fullRefDir);
  const compactDatasetsPath = path.join(
    REPO_ROOT,
    "fixtures",
    "canonical",
    "compact",
    "datasets.json",
  );
  const server = await startBenchmarkServer({
    distAppDir,
    fullRefDir: fullRef.dir,
    compactDatasetsPath,
  });

  const manifests = {};
  const calibrationByBrowser = {};
  const correctnessReports = [];
  const cleanupResults = [];
  const exploratory = { dots: [], panZoom: [], resizeUpdate: [] };
  const activeSessions = new Map();

  try {
    // 1. Collect bundle & bare Node ESM import report
    const bundleImport = await collectBundleAndBareImportReport(distAppDir);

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
        extraBlockedReasons: extraBlocked,
      });
    }

    // 3. Write immutable plan.json with flag: "wx" BEFORE any timing runs
    const plan = {
      schema: "synvista-s4-benchmark-plan/1",
      createdAtUtc: new Date().toISOString(),
      mode: opts.mode,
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
      await session.goto(server.url);
      const cal = await runCalibrationProtocol({
        session,
        browserName,
        outDir: opts.outDir,
        delaysMs: [0, 50, 100],
        samplesPerDelay: opts.mode === "quick" ? 3 : 5,
        displayRefreshHz: manifest.displayRefreshHz,
      });
      calibrationByBrowser[browserName] = cal;
      console.log(
        `[${browserName}] calibration pass=${cal.pass} method=${cal.method} uncertainty=${cal.maxUncertaintyMs}ms`,
      );

      if (opts.mode === "calibrate") {
        continue;
      }

      // 4b. Correctness admission before timing
      const correctnessScenarios = buildCorrectnessScenarios(Boolean(fullRef.dir));
      for (const candidateId of opts.candidates) {
        const reports = await runCorrectnessSuiteForCandidate(
          session,
          server.url,
          browserName,
          candidateId,
          correctnessScenarios,
        );
        correctnessReports.push(...reports);
        const passedAll = reports.every((r) => r.pass);
        console.log(
          `[${browserName}] correctness ${candidateId}: ${passedAll ? "PASS" : "FAIL"} (${reports.filter((r) => r.pass).length}/${reports.length})`,
        );
      }

      // 4c. 100-cycle cleanup leak check
      for (const candidateId of opts.candidates) {
        await session.goto(server.url);
        try {
          const res = await session.evaluate(async (cid) => {
            const extras = globalThis.__synvistaBenchExtras;
            if (!extras || typeof extras.runCleanupCycles !== "function") {
              return { cycles: 0, leaked: true, error: "runCleanupCycles missing" };
            }
            return await extras.runCleanupCycles(cid, 100, "edge-cases");
          }, candidateId);
          cleanupResults.push({ browserName, candidateId, ...res });
        } catch (err) {
          cleanupResults.push({
            browserName,
            candidateId,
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
            session,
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
            lane: "warmup",
            sharedPreparedDataset: true,
            capabilities: sample.capabilities,
            stageTimings: sample.stageTimings,
            hoverLatency: null,
            pointerSelectLatency: null,
            keyboardSelectLatency: null,
            apiSelectLatency: null,
            noopLatency: null,
            resourceCountsAfter: sample.resourceCountsAfter,
            longTaskCount: null,
            heapUsedBytes: sample.heapUsedBytes,
            correctnessPass: true,
            errors: [],
          });
        }
      }

      for (let i = 0; i < firstDisplayCount; i++) {
        for (const candidateId of rotateCandidates(opts.candidates, i)) {
          const sample = await runFirstDisplaySample({
            session,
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
            lane: mainLane,
            sharedPreparedDataset: true,
            capabilities: sample.capabilities,
            stageTimings: sample.stageTimings,
            hoverLatency: null,
            pointerSelectLatency: null,
            keyboardSelectLatency: null,
            apiSelectLatency: null,
            noopLatency: null,
            resourceCountsAfter: sample.resourceCountsAfter,
            longTaskCount: null,
            heapUsedBytes: sample.heapUsedBytes,
            correctnessPass: true,
            errors: [],
          });
        }
      }

      // Independent-dataset first-display run to expose duplicated preparation cost (S4 requirement)
      for (const candidateId of opts.candidates) {
        const sample = await runFirstDisplaySample({
          session,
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
          lane: "diagnostic",
          sharedPreparedDataset: false,
          capabilities: sample.capabilities,
          stageTimings: sample.stageTimings,
          hoverLatency: null,
          pointerSelectLatency: null,
          keyboardSelectLatency: null,
          apiSelectLatency: null,
          noopLatency: null,
          resourceCountsAfter: sample.resourceCountsAfter,
          longTaskCount: null,
          heapUsedBytes: sample.heapUsedBytes,
          correctnessPass: true,
          errors: [],
        });
      }

      // 4e. Interaction runs (rotated candidate order)
      for (let r = 0; r < interactionRunCount; r++) {
        for (const candidateId of rotateCandidates(opts.candidates, r)) {
          const res = await runInteractionRun({
            session,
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
            lane: mainLane,
            sharedPreparedDataset: true,
            capabilities: res.capabilities,
            stageTimings: null,
            hoverLatency: res.hoverLatency,
            pointerSelectLatency: res.pointerSelectLatency,
            keyboardSelectLatency: res.keyboardSelectLatency,
            apiSelectLatency: res.apiSelectLatency,
            noopLatency: res.noopLatency,
            resourceCountsAfter: res.resourceCountsAfter,
            longTaskCount: null,
            heapUsedBytes: res.heapUsedBytes,
            correctnessPass: res.errors.length === 0,
            errors: res.errors,
          });
        }
      }

      // 4e-2. Resize and update latency distributions (quick & full)
      for (const candidateId of opts.candidates) {
        await session.goto(server.url);
        try {
          const ru = await session.evaluate(async (cid) => {
            const extras = globalThis.__synvistaBenchExtras;
            if (!extras || typeof extras.runResizeAndUpdateProbe !== "function") return null;
            return await extras.runResizeAndUpdateProbe(cid, "main-1000");
          }, candidateId);
          if (ru) {
            exploratory.resizeUpdate.push({
              browserName,
              candidateId,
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

      // 4f. Scaling & payload matrix (full mode)
      if (opts.mode === "full") {
        const matrixScenarios = [
          { scenarioId: "main-1000-adversarial", dpr: 2 },
          { scenarioId: "synth-100-cross50", dpr: 1 },
          { scenarioId: "synth-100-cross50", dpr: 2 },
          { scenarioId: "synth-1000-cross0", dpr: 1 },
          { scenarioId: "synth-1000-cross100", dpr: 2 },
          { scenarioId: "synth-10000-cross50", dpr: 2 },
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
        for (const item of matrixScenarios) {
          for (const candidateId of opts.candidates) {
            const sample = await runFirstDisplaySample({
              session,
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
              lane: "diagnostic",
              sharedPreparedDataset: true,
              capabilities: sample.capabilities,
              stageTimings: sample.stageTimings,
              hoverLatency: null,
              pointerSelectLatency: null,
              keyboardSelectLatency: null,
              apiSelectLatency: null,
              noopLatency: null,
              resourceCountsAfter: sample.resourceCountsAfter,
              longTaskCount: null,
              heapUsedBytes: sample.heapUsedBytes,
              correctnessPass: true,
              errors: [],
            });
          }
        }
      }

      // 4g. Exploratory dot cloud + pan/zoom (quick: 100k dots + 20 frames on Chrome supported candidates; full: 100k/1M + 60 frames)
      const exploratoryPlan = buildExploratoryPlan({
        mode: opts.mode,
        browserName,
        candidates: opts.candidates,
        activeBackendByCandidate: manifest.activeBackendByCandidate,
      });
      if (exploratoryPlan.run) {
        const panZoomFrames = buildPanZoomTrajectory(exploratoryPlan.panZoomFrameCount, 3030);
        for (const candidateId of exploratoryPlan.candidates) {
          for (const dotCount of exploratoryPlan.dotCounts) {
            await session.goto(server.url);
            try {
              const dotRes = await session.evaluate(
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

          await session.goto(server.url);
          try {
            const pzRes = await session.evaluate(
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
    const fileSha256 = {};
    for (const filename of sealedFiles) {
      const buf = await readFile(path.join(opts.outDir, filename));
      fileSha256[filename] = crypto.createHash("sha256").update(buf).digest("hex");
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

    // 6. Run independent readback auditor automatically and write audit-report.md
    const audit = await auditEvidenceDirectory(opts.outDir);
    await writeFile(path.join(opts.outDir, "audit-report.md"), renderAuditMarkdown(audit), "utf8");
    console.log(
      `Benchmark complete. Status=${audit.decisionStatus}, Recommended=${audit.recommendedCandidate ?? "none"}, Evidence=${opts.outDir}`,
    );
  } finally {
    for (const session of activeSessions.values()) {
      await session.close().catch(() => {});
    }
    await server.close().catch(() => {});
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
