import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { build as viteBuild } from "vite";
import {
  launchChromeSession,
  launchFirefoxSession,
  resolveNativeChromeBinary,
  resolveNativeFirefoxBinaries,
} from "./browsers.mjs";
import { collectHostHardwareInfo, collectRepoProvenance, sha256Buffer } from "./env-manifest.mjs";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const BENCHMARK_DIR = path.resolve(SCRIPT_DIR, "..");
const REPO_ROOT = path.resolve(BENCHMARK_DIR, "../..");
const TSC_BIN = path.join(REPO_ROOT, "node_modules", "typescript", "bin", "tsc");

const VALID_NATIVE_BROWSERS = new Set(["chrome", "firefox"]);

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
};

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

export function parseNativeFunctionalCliArgs(argv, env = process.env) {
  let browsers = ["chrome", "firefox"];
  let outDir = path.join(REPO_ROOT, ".local", "t13-native-functional", timestampSlug());
  const hasDesktopDisplay = Boolean(env?.DISPLAY || env?.WAYLAND_DISPLAY);
  let headed = hasDesktopDisplay;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--browsers") {
      browsers = requireNextArg(argv, i++, arg)
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (browsers.length === 0) {
        throw new Error("Invalid --browsers: must specify at least one browser");
      }
      for (const b of browsers) {
        if (!VALID_NATIVE_BROWSERS.has(b)) {
          throw new Error(`Invalid browser "${b}" in --browsers. Expected one of: chrome, firefox`);
        }
      }
    } else if (arg === "--out") {
      outDir = path.resolve(requireNextArg(argv, i++, arg));
    } else if (arg === "--headed") {
      headed = true;
    } else if (arg === "--headless") {
      headed = false;
    } else if (arg === "--help" || arg === "-h") {
      return { help: true };
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }

  return {
    help: false,
    browsers,
    outDir,
    headed,
  };
}

export function summarizeNativeFunctionalReport({ browsers, requestedBrowsers }) {
  const passedBrowsers = [];
  const failedBrowsers = [];
  const failures = [];

  for (const browserName of requestedBrowsers) {
    const entry = browsers?.[browserName];
    if (!entry || entry.ok !== true) {
      failedBrowsers.push(browserName);
      failures.push(`${browserName}:session-failed`);
      continue;
    }
    const subChecks = [
      ["demo", entry.demo],
      ["packedConsumer", entry.packedConsumer],
      ["gpuRecoveryAndIsolation", entry.gpuRecoveryAndIsolation],
    ];
    let browserPassed = true;
    for (const [label, check] of subChecks) {
      if (!check || check.pass !== true) {
        browserPassed = false;
        failures.push(`${browserName}:${label}-failed`);
      }
    }
    if (browserPassed) {
      passedBrowsers.push(browserName);
    } else {
      failedBrowsers.push(browserName);
    }
  }

  return {
    overallPass: requestedBrowsers.length > 0 && failedBrowsers.length === 0,
    passedBrowsers,
    failedBrowsers,
    failures,
  };
}

export async function sealNativeFunctionalEvidence(outDir, report) {
  await mkdir(outDir, { recursive: true });
  const reportPath = path.join(outDir, "report.json");
  const completePath = path.join(outDir, "complete.json");
  const reportBytes = Buffer.from(JSON.stringify(report, null, 2) + "\n", "utf8");
  const reportSha256 = sha256Buffer(reportBytes);

  await writeFile(reportPath, reportBytes, { flag: "wx" });
  const completePayload = {
    schema: "synvista-t13-native-functional-complete/1",
    completedAtUtc: new Date().toISOString(),
    overallPass: Boolean(report.overallPass),
    fileSha256: {
      "report.json": reportSha256,
    },
  };
  await writeFile(completePath, JSON.stringify(completePayload, null, 2) + "\n", {
    flag: "wx",
    encoding: "utf8",
  });

  return { reportPath, completePath, reportSha256 };
}

async function startStaticServer(rootDir) {
  const resolvedRoot = path.resolve(rootDir);
  const server = createServer(async (req, res) => {
    try {
      const reqPath = (req.url ?? "/").split("?")[0] ?? "/";
      const rel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
      const safePath = path.normalize(path.join(resolvedRoot, rel));
      if (!safePath.startsWith(resolvedRoot)) {
        res.statusCode = 403;
        res.end("Forbidden");
        return;
      }
      const data = await readFile(safePath);
      res.setHeader(
        "Content-Type",
        MIME_TYPES[path.extname(safePath)] ?? "application/octet-stream",
      );
      res.setHeader("Cache-Control", "no-store");
      res.statusCode = 200;
      res.end(data);
    } catch {
      res.statusCode = 404;
      res.end("Not Found");
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}/`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

function runNpm(args, cwd) {
  return execFileSync("npm", args, { cwd, encoding: "utf8", timeout: 120_000 });
}

async function buildPackedBrowserConsumerInTempDir() {
  const workRoot = await mkdtemp(path.join(os.tmpdir(), "synvista-t13-native-packed-"));
  const tarballsDir = path.join(workRoot, "tarballs");
  const consumerDir = path.join(workRoot, "browser-bundler");

  try {
    await mkdir(tarballsDir, { recursive: true });
    await mkdir(consumerDir, { recursive: true });

    const [corePack] = JSON.parse(
      runNpm(
        ["pack", "--workspace=@synvista/core", "--pack-destination", tarballsDir, "--json"],
        REPO_ROOT,
      ),
    );
    const [browserPack] = JSON.parse(
      runNpm(
        ["pack", "--workspace=@synvista/browser", "--pack-destination", tarballsDir, "--json"],
        REPO_ROOT,
      ),
    );

    const coreTgz = path.join(tarballsDir, corePack.filename);
    const browserTgz = path.join(tarballsDir, browserPack.filename);
    const coreBytes = await readFile(coreTgz);
    const browserBytes = await readFile(browserTgz);

    await cp(path.join(REPO_ROOT, "scripts", "packed-consumers", "browser-bundler"), consumerDir, {
      recursive: true,
    });
    await writeFile(
      path.join(consumerDir, "package.json"),
      JSON.stringify(
        {
          private: true,
          type: "module",
          dependencies: {
            "@synvista/core": `file:${coreTgz}`,
            "@synvista/browser": `file:${browserTgz}`,
          },
          overrides: {
            "@synvista/core": `file:${coreTgz}`,
          },
        },
        null,
        2,
      ) + "\n",
    );

    runNpm(
      [
        "install",
        "--ignore-scripts",
        "--omit=dev",
        "--workspaces=false",
        "--prefer-offline",
        "--no-audit",
        "--no-fund",
      ],
      consumerDir,
    );

    for (const pkg of ["@synvista/core", "@synvista/browser"]) {
      const installedPath = path.join(consumerDir, "node_modules", ...pkg.split("/"));
      const st = await lstat(installedPath);
      if (st.isSymbolicLink() || !st.isDirectory()) {
        throw new Error(`Expected real installed directory (no symlink) for ${pkg}`);
      }
    }

    execFileSync(process.execPath, [TSC_BIN, "-p", "tsconfig.json"], {
      cwd: consumerDir,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 60_000,
    });

    const distDir = path.join(consumerDir, "dist");
    await viteBuild({
      root: consumerDir,
      configFile: false,
      base: "./",
      build: {
        outDir: distDir,
        emptyOutDir: true,
      },
      logLevel: "silent",
    });

    return {
      distDir,
      tarballs: {
        core: {
          filename: corePack.filename,
          bytes: coreBytes.byteLength,
          sha256: sha256Buffer(coreBytes),
        },
        browser: {
          filename: browserPack.filename,
          bytes: browserBytes.byteLength,
          sha256: sha256Buffer(browserBytes),
        },
      },
      cleanup: async () => {
        await rm(workRoot, { recursive: true, force: true }).catch(() => {});
      },
    };
  } catch (err) {
    await rm(workRoot, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

async function waitForCondition(session, fn, arg, timeoutMs = 15_000, pollMs = 50) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await session.evaluate(fn, arg);
    if (val) return val;
    await sleep(pollMs);
  }
  return null;
}

async function verifyBuiltDemoInNativeBrowser(session, demoUrl) {
  const failures = [];
  const observations = {};

  await session.goto(demoUrl);

  const ready = await waitForCondition(
    session,
    () => {
      const stA =
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
      const stB =
        document.querySelector('[data-demo-panel="b"] [data-output="status"]')?.textContent ?? "";
      if (stA.includes("state=ready") && stB.includes("state=ready")) {
        return { statusA: stA, statusB: stB };
      }
      return null;
    },
    null,
    20_000,
  );

  if (!ready) {
    return {
      pass: false,
      failures: ["demo-charts-did-not-reach-ready"],
      observations,
    };
  }
  observations.initialStatusA = ready.statusA;
  observations.initialStatusB = ready.statusB;

  if (!ready.statusA.includes("active=pixi-webgl")) {
    failures.push(`demo-panel-a-not-pixi-webgl(${ready.statusA})`);
  }
  if (!ready.statusB.includes("active=canvas2d")) {
    failures.push(`demo-panel-b-not-canvas2d(${ready.statusB})`);
  }

  // Verify independent DOM identities
  const ids = await session.evaluate(() => {
    const rootA = document.querySelector('[data-demo-panel="a"] [data-synvista-instance]');
    const rootB = document.querySelector('[data-demo-panel="b"] [data-synvista-instance]');
    return {
      instanceA: rootA?.getAttribute("data-synvista-instance") ?? null,
      instanceB: rootB?.getAttribute("data-synvista-instance") ?? null,
    };
  });
  observations.initialInstances = ids;
  if (!ids.instanceA || !ids.instanceB || ids.instanceA === ids.instanceB) {
    failures.push(`demo-instance-ids-not-distinct(${JSON.stringify(ids)})`);
  }

  // Native keyboard navigation: Tab from preceding demo control reaches Chart A block-list <select>
  // (Firefox inserts a tab stop on scrollable wrapper divs like .status-banner), and inside the chart
  // widget itself exactly one tab stop reaches the block list and the next Tab reaches Clear.
  await session.evaluate(() => {
    const btn = document.querySelector('[data-demo-panel="a"] [data-control="dispose-toggle"]');
    btn?.scrollIntoView({ block: "center", inline: "center" });
    btn?.focus();
  });
  let tabLanded = {
    tabStepsToSelectA: 0,
    unexpectedChartStopsBeforeList: 0,
    landedOnSelectA: false,
    nextTabLandedOnClearA: false,
    activeTag: null,
    activeRole: null,
  };
  for (let step = 1; step <= 5; step++) {
    await session.pressKey("Tab");
    const snap = await session.evaluate(() => {
      const rootA = document.querySelector('[data-demo-panel="a"] [data-synvista-instance]');
      const selectA = rootA?.querySelector('[data-role="block-list"]') ?? null;
      const active = document.activeElement;
      return {
        activeTag: active?.tagName ?? null,
        activeRole: active?.getAttribute("data-role") ?? null,
        landedOnSelectA: selectA !== null && active === selectA,
        insideChartRoot: rootA !== null && active !== null && rootA.contains(active),
      };
    });
    tabLanded.tabStepsToSelectA = step;
    tabLanded.activeTag = snap.activeTag;
    tabLanded.activeRole = snap.activeRole;
    if (snap.landedOnSelectA) {
      tabLanded.landedOnSelectA = true;
      break;
    }
    if (snap.insideChartRoot) {
      tabLanded.unexpectedChartStopsBeforeList += 1;
    }
  }
  if (tabLanded.landedOnSelectA) {
    await session.pressKey("Tab");
    tabLanded.nextTabLandedOnClearA = await session.evaluate(() => {
      const clearA = document.querySelector('[data-demo-panel="a"] [data-role="clear-selection"]');
      return clearA !== null && document.activeElement === clearA;
    });
  }
  observations.tabFocus = tabLanded;
  if (
    !tabLanded.landedOnSelectA ||
    tabLanded.unexpectedChartStopsBeforeList > 0 ||
    !tabLanded.nextTabLandedOnClearA
  ) {
    failures.push(`demo-tab-order-mismatch(${JSON.stringify(tabLanded)})`);
  }

  // Switch Panel A to synthetic-mixed (3 blocks) to verify ArrowDown, ArrowUp, Escape, Clear button
  await session.evaluate(() => {
    const sceneSel = document.querySelector('[data-demo-panel="a"] [data-control="scene"]');
    if (sceneSel) {
      sceneSel.value = "synthetic-mixed";
      sceneSel.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  const synthReady = await waitForCondition(
    session,
    () => {
      const st =
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
      return st.includes("dataset=demo-synthetic-mixed") && st.includes("eligible=3") ? st : null;
    },
    null,
    10_000,
  );
  observations.syntheticMixedStatus = synthReady;
  if (!synthReady) {
    failures.push("demo-scene-switch-synthetic-mixed-failed");
  }

  // Focus Panel A block list and press ArrowDown twice, then ArrowUp once
  await session.evaluate(() => {
    const sel = document.querySelector('[data-demo-panel="a"] [data-role="block-list"]');
    sel?.scrollIntoView({ block: "center", inline: "center" });
    sel?.focus();
  });
  await session.pressKey("ArrowDown");
  await sleep(60);
  const afterDown1 = await session.evaluate(() => ({
    valA: document.querySelector('[data-demo-panel="a"] [data-role="block-list"]')?.value ?? "",
    valB: document.querySelector('[data-demo-panel="b"] [data-role="block-list"]')?.value ?? "",
    detailsA:
      document.querySelector('[data-demo-panel="a"] [data-output="core-details"]')?.textContent ??
      "",
  }));
  await session.pressKey("ArrowDown");
  await sleep(60);
  const afterDown2 = await session.evaluate(
    () => document.querySelector('[data-demo-panel="a"] [data-role="block-list"]')?.value ?? "",
  );
  await session.pressKey("ArrowUp");
  await sleep(60);
  const afterUp = await session.evaluate(
    () => document.querySelector('[data-demo-panel="a"] [data-role="block-list"]')?.value ?? "",
  );

  observations.keyboardSteps = {
    afterDown1: afterDown1.valA,
    afterDown2,
    afterUp,
    panelBVal: afterDown1.valB,
  };
  if (!afterDown1.valA || afterDown1.valA === afterDown2 || afterUp !== afterDown1.valA) {
    failures.push(
      `demo-keyboard-arrow-sequence-mismatch(${JSON.stringify(observations.keyboardSteps)})`,
    );
  }
  if (afterDown1.valB !== "") {
    failures.push(`demo-panel-a-selection-leaked-to-panel-b(${afterDown1.valB})`);
  }
  if (
    !afterDown1.detailsA.includes(afterDown1.valA) ||
    !afterDown1.detailsA.includes("zero-based half-open")
  ) {
    failures.push("demo-core-details-missing-block-or-coordinate-convention");
  }

  // Escape clears selection
  await session.pressKey("Escape");
  await sleep(60);
  const afterEsc = await session.evaluate(() => ({
    valA: document.querySelector('[data-demo-panel="a"] [data-role="block-list"]')?.value ?? "",
    detailsA:
      document.querySelector('[data-demo-panel="a"] [data-output="core-details"]')?.textContent ??
      "",
  }));
  if (afterEsc.valA !== "" || !afterEsc.detailsA.includes("No block selected")) {
    failures.push(`demo-escape-did-not-clear(${JSON.stringify(afterEsc)})`);
  }

  // Pointer selection + Clear button click on synthetic-mixed
  const pointerTarget = await session.evaluate(() => {
    const canvas = document.querySelector('[data-demo-panel="a"] [data-role="canvas-host"] canvas');
    if (!canvas) return null;
    canvas.scrollIntoView({ block: "center", inline: "center" });
    const rect = canvas.getBoundingClientRect();
    // Sample grid inside ribbon band (y ~ 50% of canvas)
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  });
  let pointerPicked = "";
  if (pointerTarget) {
    for (const fx of [0.22, 0.35, 0.5, 0.65, 0.78]) {
      await session.clickPoint(
        pointerTarget.left + pointerTarget.width * fx,
        pointerTarget.top + pointerTarget.height * 0.5,
      );
      await sleep(80);
      pointerPicked = await session.evaluate(
        () => document.querySelector('[data-demo-panel="a"] [data-role="block-list"]')?.value ?? "",
      );
      if (pointerPicked) break;
    }
  }
  observations.pointerPicked = pointerPicked;
  if (!pointerPicked) {
    failures.push("demo-pointer-click-did-not-select-block");
  } else {
    // Click Clear button via real pointer
    const clearPt = await session.evaluate(() => {
      const btn = document.querySelector('[data-demo-panel="a"] [data-role="clear-selection"]');
      if (!btn) return null;
      btn.scrollIntoView({ block: "center", inline: "center" });
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (clearPt) {
      await session.clickPoint(clearPt.x, clearPt.y);
      await sleep(60);
    }
    const afterClearBtn = await session.evaluate(
      () => document.querySelector('[data-demo-panel="a"] [data-role="block-list"]')?.value ?? "",
    );
    if (afterClearBtn !== "") {
      failures.push(`demo-clear-button-did-not-clear(${afterClearBtn})`);
    }
  }

  // Test filter (first -> empty -> all), revision update (preserving selection), resize, invalid update, empty & block-only scenes, dispose/recreate
  await session.evaluate(() => {
    const sel = document.querySelector('[data-demo-panel="a"] [data-role="block-list"]');
    if (sel && sel.options.length > 1) {
      sel.value = sel.options[1].value;
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await sleep(60);

  // Revision update preserves selection and advances rev
  await session.evaluate(() => {
    document.querySelector('[data-demo-panel="a"] [data-control="revision"]')?.click();
  });
  const revUpdated = await waitForCondition(
    session,
    () => {
      const st =
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
      const log =
        document.querySelector('[data-demo-panel="a"] [data-output="diagnostics"]')?.textContent ??
        "";
      return st.includes("rev=r1-rev2") && log.includes("revision-refresh") ? st : null;
    },
    null,
    10_000,
  );
  observations.revisionUpdateStatus = revUpdated;
  if (!revUpdated) {
    failures.push("demo-revision-update-failed");
  }

  // Filter: first -> empty -> all
  await session.evaluate(() => {
    const f = document.querySelector('[data-demo-panel="a"] [data-control="filter"]');
    if (f) {
      f.value = "first";
      f.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  const filterFirst = await waitForCondition(
    session,
    () => {
      const st =
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
      return st.includes("eligible=1") ? st : null;
    },
    null,
    10_000,
  );
  if (!filterFirst) failures.push("demo-filter-first-failed");

  await session.evaluate(() => {
    const f = document.querySelector('[data-demo-panel="a"] [data-control="filter"]');
    if (f) {
      f.value = "empty";
      f.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  const filterEmpty = await waitForCondition(
    session,
    () => {
      const st =
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
      return st.includes("eligible=0") ? st : null;
    },
    null,
    10_000,
  );
  if (!filterEmpty) failures.push("demo-filter-empty-failed");

  await session.evaluate(() => {
    const f = document.querySelector('[data-demo-panel="a"] [data-control="filter"]');
    if (f) {
      f.value = "all";
      f.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await waitForCondition(
    session,
    () =>
      (
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? ""
      ).includes("eligible=3"),
    null,
    10_000,
  );

  // Resize toggle (640 -> 460 -> 640)
  await session.evaluate(() => {
    document.querySelector('[data-demo-panel="a"] [data-control="resize"]')?.click();
  });
  const resizedCompact = await waitForCondition(
    session,
    () => {
      const st =
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
      return st.includes("size=460x300") ? st : null;
    },
    null,
    10_000,
  );
  observations.resizedCompactStatus = resizedCompact;
  if (!resizedCompact) failures.push("demo-resize-to-460-failed");

  // Invalid update probe leaves state intact and logs rejection
  await session.evaluate(() => {
    document.querySelector('[data-demo-panel="a"] [data-control="invalid-update"]')?.click();
  });
  const invalidLogged = await waitForCondition(
    session,
    () => {
      const log =
        document.querySelector('[data-demo-panel="a"] [data-output="diagnostics"]')?.textContent ??
        "";
      return log.includes("invalid update rejected") ? true : false;
    },
    null,
    10_000,
  );
  if (!invalidLogged) failures.push("demo-invalid-update-not-logged");

  // Switch to empty-no-blocks and block-only scenes
  for (const [sceneId, expectedSubstr] of [
    ["empty-no-blocks", "empty=No blocks"],
    ["block-only", "eligible="],
  ]) {
    await session.evaluate((sid) => {
      const sceneSel = document.querySelector('[data-demo-panel="a"] [data-control="scene"]');
      if (sceneSel) {
        sceneSel.value = sid;
        sceneSel.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }, sceneId);
    const okScene = await waitForCondition(
      session,
      ({ sid, exp }) => {
        const st =
          document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
        if (sid === "block-only") {
          return st.includes("block-only") && !st.includes("eligible=0") ? st : null;
        }
        return st.includes(exp) ? st : null;
      },
      { sid: sceneId, exp: expectedSubstr },
      10_000,
    );
    observations[`scene_${sceneId}`] = okScene;
    if (!okScene) failures.push(`demo-scene-switch-${sceneId}-failed`);
  }

  // Dispose & Recreate Panel A while Panel B stays ready
  await session.evaluate(() => {
    document.querySelector('[data-demo-panel="a"] [data-control="dispose-toggle"]')?.click();
  });
  const disposedState = await waitForCondition(
    session,
    () => {
      const stA =
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
      const stB =
        document.querySelector('[data-demo-panel="b"] [data-output="status"]')?.textContent ?? "";
      return stA.includes("state=disposed") ? { stA, stB } : null;
    },
    null,
    10_000,
  );
  if (!disposedState || !disposedState.stB.includes("state=ready")) {
    failures.push("demo-dispose-isolation-failed");
  }
  await session.evaluate(() => {
    document.querySelector('[data-demo-panel="a"] [data-control="dispose-toggle"]')?.click();
  });
  const recreatedState = await waitForCondition(
    session,
    () => {
      const stA =
        document.querySelector('[data-demo-panel="a"] [data-output="status"]')?.textContent ?? "";
      return stA.includes("state=ready") && stA.includes("active=pixi-webgl") ? stA : null;
    },
    null,
    10_000,
  );
  observations.recreatedStatusA = recreatedState;
  if (!recreatedState) failures.push("demo-recreate-failed");

  return {
    pass: failures.length === 0,
    failures,
    observations,
  };
}

async function verifyPackedConsumerInNativeBrowser(session, packedUrl) {
  const failures = [];
  await session.goto(packedUrl);
  const result = await waitForCondition(
    session,
    () => globalThis.__packedConsumerResult ?? null,
    null,
    20_000,
  );
  if (!result) {
    return {
      pass: false,
      failures: ["packed-consumer-timed-out"],
      result: null,
    };
  }
  if (result.ok !== true) failures.push(`packed-consumer-error:${String(result.error)}`);
  if (result.webgl2Supported !== true) failures.push("packed-consumer-webgl2-not-supported");
  if (result.autoBackend !== "pixi-webgl") {
    failures.push(`packed-consumer-auto-backend(${String(result.autoBackend)}!=pixi-webgl)`);
  }
  if (result.canvasBackend !== "canvas2d") {
    failures.push(`packed-consumer-canvas-backend(${String(result.canvasBackend)}!=canvas2d)`);
  }
  if (result.autoWidthBeforeResize !== 600 || result.autoWidthAfterResize !== 480) {
    failures.push(
      `packed-consumer-auto-resize(${result.autoWidthBeforeResize}->${result.autoWidthAfterResize})`,
    );
  }
  if (result.canvasWidthBeforeResize !== 600 || result.canvasWidthAfterResize !== 480) {
    failures.push(
      `packed-consumer-canvas-resize(${result.canvasWidthBeforeResize}->${result.canvasWidthAfterResize})`,
    );
  }
  if (result.chartAStateAfterDispose !== "disposed") {
    failures.push(`packed-consumer-chartA-dispose(${String(result.chartAStateAfterDispose)})`);
  }
  if (result.chartBStateDuringADispose !== "ready") {
    failures.push(`packed-consumer-chartB-isolation(${String(result.chartBStateDuringADispose)})`);
  }
  if (result.chartBStateAfterDispose !== "disposed") {
    failures.push(`packed-consumer-chartB-dispose(${String(result.chartBStateAfterDispose)})`);
  }
  if (result.summaryBlockCount !== 2) {
    failures.push(`packed-consumer-summary-count(${String(result.summaryBlockCount)})`);
  }
  const expectedAuto = JSON.stringify([
    { blockId: "blk-1", revision: "r1", reason: "api" },
    { blockId: "blk-1", revision: "r2", reason: "revision-refresh" },
  ]);
  const actualAuto = JSON.stringify(
    (result.autoEvents ?? []).map((e) => ({
      blockId: e.blockId,
      revision: e.revision,
      reason: e.reason,
    })),
  );
  if (actualAuto !== expectedAuto) {
    failures.push(`packed-consumer-auto-events-mismatch(${actualAuto})`);
  }
  const expectedCanvas = JSON.stringify([
    { blockId: "blk-2", revision: "r1", reason: "api" },
    { blockId: "blk-2", revision: "r2", reason: "revision-refresh" },
  ]);
  const actualCanvas = JSON.stringify(
    (result.canvasEvents ?? []).map((e) => ({
      blockId: e.blockId,
      revision: e.revision,
      reason: e.reason,
    })),
  );
  if (actualCanvas !== expectedCanvas) {
    failures.push(`packed-consumer-canvas-events-mismatch(${actualCanvas})`);
  }

  return {
    pass: failures.length === 0,
    failures,
    result,
  };
}

async function verifyProductionGpuRecoveryAndIsolation(session, prodHarnessUrl) {
  const failures = [];
  await session.goto(prodHarnessUrl);

  const mounted = await session.evaluate(async () => {
    const api = globalThis.__synvistaBench;
    const res = await api.mountScene({
      candidateId: "pixi-webgl",
      scenarioId: "edge-cases",
      dpr: 2,
      sharedPreparedDataset: true,
    });
    const geom0 = api.getGeometry(0);
    const geom1 = api.getGeometry(1);
    return {
      capabilities0: res.capabilities0,
      capabilities1: res.capabilities1,
      status0: res.status0,
      status1: res.status1,
      firstBlock0: geom0?.ribbons?.[0]?.blockId ?? null,
      secondBlock0: geom0?.ribbons?.[1]?.blockId ?? null,
      firstBlock1: geom1?.ribbons?.[0]?.blockId ?? null,
    };
  });

  if (mounted.capabilities0?.activeBackend !== "pixi-webgl" || !mounted.capabilities0?.supported) {
    failures.push(`chart0-not-pixi-webgl(${JSON.stringify(mounted.capabilities0)})`);
  }
  if (mounted.capabilities0?.hardwareAccelerated !== true) {
    failures.push(
      `chart0-not-hardware-accelerated(${String(mounted.capabilities0?.webglRenderer)})`,
    );
  }

  // Native keyboard focus retention & two-chart isolation on Chart 0
  await session.evaluate(() => {
    const select0 = document.querySelector("#chart-0 select");
    select0?.scrollIntoView({ block: "center", inline: "center" });
    select0?.focus();
  });
  await session.pressKey("ArrowDown");
  await sleep(60);
  const kbdCheck = await session.evaluate(() => {
    const select0 = document.querySelector("#chart-0 select");
    const extras = globalThis.__synvistaBenchExtras;
    return {
      focusRetained: select0 !== null && document.activeElement === select0,
      sel0: extras.getSelection(0)?.blockId ?? null,
      sel1: extras.getSelection(1)?.blockId ?? null,
    };
  });
  if (!kbdCheck.focusRetained) failures.push("native-keyboard-focus-not-retained");
  if (kbdCheck.sel0 !== mounted.firstBlock0) {
    failures.push(
      `native-keyboard-select-mismatch(${String(kbdCheck.sel0)}!=${String(mounted.firstBlock0)})`,
    );
  }
  if (kbdCheck.sel1 !== null) {
    failures.push(`chart0-keyboard-leaked-to-chart1(${String(kbdCheck.sel1)})`);
  }

  // Select distinct block on Chart 1, then trigger REAL WEBGL_lose_context on Chart 0 only
  const recoveryCheck = await session.evaluate(
    async ({ b0, b1, nextB0 }) => {
      const api = globalThis.__synvistaBench;
      const extras = globalThis.__synvistaBenchExtras;

      await api.runInteractionStep({
        chartIndex: 1,
        kind: "select-api",
        targetBlockId: b1,
        waitForFrame: false,
      });

      const statusAfterLoss = await api.simulateContextLoss(0);
      const sel0AfterLoss = extras.getSelection(0)?.blockId ?? null;
      const sel1AfterLoss = extras.getSelection(1)?.blockId ?? null;
      const status1AfterLoss = api.getStatus(1);

      // Select another block on recovered Canvas 2D Chart 0 and verify selection + non-empty canvas
      await api.runInteractionStep({
        chartIndex: 0,
        kind: "select-api",
        targetBlockId: nextB0,
        waitForFrame: true,
      });
      const sel0AfterNext = extras.getSelection(0)?.blockId ?? null;
      const canvas0 = document.querySelector("#chart-0 canvas");
      const canvas0Dim = canvas0 ? { w: canvas0.width, h: canvas0.height } : null;

      return {
        status0AfterLoss: statusAfterLoss,
        status1AfterLoss,
        sel0BeforeLoss: b0,
        sel0AfterLoss,
        sel1AfterLoss,
        sel0AfterNext,
        canvas0Dim,
      };
    },
    {
      b0: mounted.firstBlock0,
      b1: mounted.firstBlock1,
      nextB0: mounted.secondBlock0,
    },
  );

  if (
    recoveryCheck.status0AfterLoss?.state !== "ready" ||
    recoveryCheck.status0AfterLoss?.activeBackend !== "canvas2d"
  ) {
    failures.push(
      `real-webgl-loss-chart0-not-recovered(${JSON.stringify(recoveryCheck.status0AfterLoss)})`,
    );
  }
  if (recoveryCheck.sel0AfterLoss !== mounted.firstBlock0) {
    failures.push(
      `real-webgl-loss-lost-selection(${String(recoveryCheck.sel0AfterLoss)}!=${String(mounted.firstBlock0)})`,
    );
  }
  if (
    recoveryCheck.status1AfterLoss?.activeBackend !== "pixi-webgl" ||
    recoveryCheck.sel1AfterLoss !== mounted.firstBlock1
  ) {
    failures.push("real-webgl-loss-affected-chart1");
  }
  if (recoveryCheck.sel0AfterNext !== mounted.secondBlock0) {
    failures.push("post-recovery-canvas2d-selection-failed");
  }
  if (
    !recoveryCheck.canvas0Dim ||
    recoveryCheck.canvas0Dim.w <= 0 ||
    recoveryCheck.canvas0Dim.h <= 0
  ) {
    failures.push("post-recovery-canvas2d-empty");
  }

  // Full production lifecycle gate (0->1 / 1->0 disposal, zero fabricated selectionchange on WEBGL_lose_context, superseded updates, dual fail render-error)
  const lifecycle = await session.evaluate(async () => {
    const extras = globalThis.__synvistaBenchExtras;
    const res = await extras.runLifecycleGate("pixi-webgl");
    globalThis.__synvistaBench.disposeAll();
    return res;
  });
  if (!lifecycle?.pass) {
    failures.push(`production-lifecycle-gate-failed:${(lifecycle?.failures ?? []).join("; ")}`);
  }

  return {
    pass: failures.length === 0,
    failures,
    capabilities0: mounted.capabilities0,
    kbdCheck,
    recoveryCheck,
    lifecycle,
  };
}

async function openNativeBrowser(browserName, headed) {
  const viewport = { width: 1680, height: 1050 };
  if (browserName === "chrome") {
    const resolved = resolveNativeChromeBinary();
    if (!resolved.exists) {
      return {
        ok: false,
        browserName: "chrome",
        error: `Chrome binary missing at ${resolved.binaryPath}`,
      };
    }
    return await launchChromeSession({
      executablePath: resolved.binaryPath,
      headless: !headed,
      dpr: 2,
      viewport,
      channel: "native-chrome",
    });
  }
  if (browserName === "firefox") {
    const resolved = resolveNativeFirefoxBinaries();
    if (!resolved.firefoxExists || !resolved.geckodriverExists) {
      return {
        ok: false,
        browserName: "firefox",
        error: `Firefox or geckodriver missing (${resolved.firefoxBin}, ${resolved.geckodriverBin})`,
      };
    }
    return await launchFirefoxSession({
      headless: !headed,
      dpr: 2,
      viewport,
    });
  }
  throw new Error(`Unsupported native browser: ${browserName}`);
}

async function runMain() {
  const opts = parseNativeFunctionalCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      [
        "Usage: node experiments/renderer-benchmark/scripts/t13-native-functional.mjs [options]",
        "  --browsers chrome,firefox   (default: chrome,firefox)",
        "  --out <dir>                 (default: .local/t13-native-functional/<utc>)",
        "  --headed | --headless       (auto-detects DISPLAY/WAYLAND_DISPLAY)",
      ].join("\n"),
    );
    return;
  }

  const demoDistDir = path.join(REPO_ROOT, "demo", "dist");
  const prodHarnessDir = path.join(BENCHMARK_DIR, "dist-app-production");
  if (!existsSync(path.join(demoDistDir, "index.html"))) {
    throw new Error(
      `Missing built demo at ${demoDistDir}/index.html. Run 'npm run demo:build' first.`,
    );
  }
  if (!existsSync(path.join(prodHarnessDir, "index.html"))) {
    throw new Error(
      `Missing built production benchmark harness at ${prodHarnessDir}/index.html. Run 'npm run build:app' in experiments/renderer-benchmark first.`,
    );
  }

  const frozenProvenance = await collectRepoProvenance(REPO_ROOT, BENCHMARK_DIR);
  const hostHardware = await collectHostHardwareInfo();

  const packed = await buildPackedBrowserConsumerInTempDir();
  let demoServer = null;
  let packedServer = null;
  let prodHarnessServer = null;

  try {
    demoServer = await startStaticServer(demoDistDir);
    packedServer = await startStaticServer(packed.distDir);
    prodHarnessServer = await startStaticServer(prodHarnessDir);

    const browserResults = {};
    for (const browserName of opts.browsers) {
      const session = await openNativeBrowser(browserName, opts.headed);
      if (!session.ok) {
        browserResults[browserName] = {
          ok: false,
          error: session.error || session.blockedReason || "launch-failed",
          browserInfo: session.browserInfo ?? null,
          demo: { pass: false, failures: ["browser-launch-failed"] },
          packedConsumer: { pass: false, failures: ["browser-launch-failed"] },
          gpuRecoveryAndIsolation: { pass: false, failures: ["browser-launch-failed"] },
        };
        continue;
      }

      try {
        const demo = await verifyBuiltDemoInNativeBrowser(session, demoServer.url);
        const packedConsumer = await verifyPackedConsumerInNativeBrowser(session, packedServer.url);
        const gpuRecoveryAndIsolation = await verifyProductionGpuRecoveryAndIsolation(
          session,
          prodHarnessServer.url,
        );
        browserResults[browserName] = {
          ok: true,
          browserInfo: session.browserInfo,
          demo,
          packedConsumer,
          gpuRecoveryAndIsolation,
        };
        console.log(
          `[${browserName}] demo=${demo.pass ? "PASS" : "FAIL"} packed=${packedConsumer.pass ? "PASS" : "FAIL"} recovery+isolation=${gpuRecoveryAndIsolation.pass ? "PASS" : "FAIL"}`,
        );
      } finally {
        await session.close().catch(() => {});
      }
    }

    const summary = summarizeNativeFunctionalReport({
      browsers: browserResults,
      requestedBrowsers: opts.browsers,
    });

    const report = {
      schema: "synvista-t13-native-functional/1",
      createdAtUtc: new Date().toISOString(),
      headed: opts.headed,
      requestedBrowsers: opts.browsers,
      overallPass: summary.overallPass,
      summary,
      provenance: {
        gitCommit: frozenProvenance.gitCommit,
        gitDirty: frozenProvenance.gitDirty,
        nodeVersion: process.version,
        lockfileSha256: frozenProvenance.lockfileSha256,
        corePrepareSha256: frozenProvenance.corePrepareSha256,
      },
      hostHardware,
      tarballs: packed.tarballs,
      browsers: browserResults,
    };

    const sealed = await sealNativeFunctionalEvidence(opts.outDir, report);
    console.log(
      `T13 native functional verification complete: overallPass=${summary.overallPass}, report=${sealed.reportPath}, sha256=${sealed.reportSha256}`,
    );
    if (!summary.overallPass) {
      console.error(`Failures: ${summary.failures.join(", ")}`);
      process.exitCode = 1;
    }
  } finally {
    await demoServer?.close().catch(() => {});
    await packedServer?.close().catch(() => {});
    await prodHarnessServer?.close().catch(() => {});
    await packed.cleanup().catch(() => {});
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
) {
  runMain().catch((err) => {
    console.error(
      `T13 native functional verification failed: ${err instanceof Error ? err.stack || err.message : String(err)}`,
    );
    process.exit(1);
  });
}
