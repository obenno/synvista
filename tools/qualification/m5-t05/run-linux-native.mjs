#!/usr/bin/env node
/**
 * Linux native browser M5-T05 qualification driver.
 *
 * Drives real native Chrome and native Firefox against:
 *  1. The M5-T05 5-view + linked + fallback + WEBGL_lose_context + teardown harness
 *     backed by verified v0.1.0 release tarballs.
 *  2. A live R Shiny round-trip server running tests/shiny-e2e/app.R against the
 *     verified v0.1.0 synvista_0.1.0.tar.gz installed in a clean temporary R library.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import {
  launchChromeSession,
  launchFirefoxSession,
  resolveNativeChromeBinary,
  resolveNativeFirefoxBinaries,
} from "../../../experiments/renderer-benchmark/scripts/browsers.mjs";
import { startQualificationServer, V010_EXPECTED_SHA256 } from "./qualify.mjs";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../../..");

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function allocatePort() {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.unref();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, child, getLogs, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Shiny exited early (${child.exitCode}):\n${getLogs()}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {}
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}:\n${getLogs()}`);
}

async function startCleanV010Shiny(tarballsDir) {
  const rArchive = path.join(path.resolve(tarballsDir), "synvista_0.1.0.tar.gz");
  const rHash = sha256(await readFile(rArchive));
  if (rHash !== V010_EXPECTED_SHA256["synvista_0.1.0.tar.gz"]) {
    throw new Error(`synvista_0.1.0.tar.gz SHA-256 mismatch: ${rHash}`);
  }
  const rBin =
    process.env.SYNVISTA_RSCRIPT?.trim() ||
    path.join(REPO_ROOT, "r/.pixi/envs/default/bin/Rscript");
  const rCmd = path.join(path.dirname(rBin), "R");
  const rLib = await mkdtemp(path.join(os.tmpdir(), "synvista-m5-t05-rlib-"));
  execFileSync(rCmd, ["CMD", "INSTALL", `--library=${rLib}`, "--no-multiarch", rArchive], {
    stdio: "pipe",
  });
  const port = await allocatePort();
  const appDir = path.join(REPO_ROOT, "tests/shiny-e2e");
  let logs = "";
  const child = spawn(
    rBin,
    [
      "--vanilla",
      "-e",
      `.libPaths(c(${JSON.stringify(rLib)}, .libPaths())); stopifnot(as.character(packageVersion('synvista'))=='0.1.0'); shiny::runApp(${JSON.stringify(appDir)}, host='127.0.0.1', port=${port}L, launch.browser=FALSE)`,
    ],
    {
      env: { ...process.env, R_LIBS_USER: rLib },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  child.stdout.on("data", (d) => (logs += d.toString("utf8")));
  child.stderr.on("data", (d) => (logs += d.toString("utf8")));
  const url = `http://127.0.0.1:${port}/`;
  await waitForHttp(url, child, () => logs);
  return {
    url,
    rArchiveSha256: rHash,
    stop: async () => {
      try {
        child.kill("SIGTERM");
      } catch {}
      await sleep(300);
      await rm(rLib, { recursive: true, force: true });
    },
  };
}

async function waitForCondition(session, fn, timeoutMs = 25_000, pollMs = 100) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const val = await session.evaluate(fn);
    if (val) return val;
    await sleep(pollMs);
  }
  return null;
}

async function runShinyRoundTripInSession(session, shinyUrl) {
  await session.goto(shinyUrl);
  const ready = await waitForCondition(
    session,
    () => {
      const ids = [
        "out_parallel_status",
        "out_circular_status",
        "out_density_status",
        "out_micro_status",
        "out_dotplot_status",
      ];
      const texts = ids.map((id) => document.getElementById(id)?.textContent?.trim() || "");
      if (texts.every((t) => t.startsWith("{") && JSON.parse(t).state === "ready")) {
        return {
          ready: true,
          statuses: Object.fromEntries(ids.map((id, i) => [id, JSON.parse(texts[i])])),
        };
      }
      return null;
    },
    25_000,
    150,
  );
  if (!ready) {
    return { pass: false, step: "boot", detail: "widgets did not reach ready" };
  }

  await session.evaluate(() => document.getElementById("btn_select_blk1")?.click());
  const sel = await waitForCondition(session, () => {
    const t = document.getElementById("out_parallel_select")?.textContent?.trim();
    const s = t && t.startsWith("{") ? JSON.parse(t) : null;
    return s && s.blockId === "blk-1" ? s : null;
  });

  await session.evaluate(() => document.getElementById("btn_set_brush")?.click());
  const brush = await waitForCondition(session, () => {
    const t = document.getElementById("out_density_brush")?.textContent?.trim();
    const b = t && t.startsWith("{") ? JSON.parse(t) : null;
    return b && b.window && b.window.start === 150 && b.window.end === 480 ? b : null;
  });

  await session.evaluate(() => document.getElementById("btn_set_viewport")?.click());
  const vp = await waitForCondition(session, () => {
    const t = document.getElementById("out_dotplot_viewport")?.textContent?.trim();
    const v = t && t.startsWith("{") ? JSON.parse(t) : null;
    return v && v.isZoomed === true ? v : null;
  });

  await session.evaluate(() => document.getElementById("btn_reset_zoom")?.click());
  const vpReset = await waitForCondition(session, () => {
    const t = document.getElementById("out_dotplot_viewport")?.textContent?.trim();
    const v = t && t.startsWith("{") ? JSON.parse(t) : null;
    return v && v.isZoomed === false ? v : null;
  });

  const initialBackends = Object.fromEntries(
    Object.entries(ready.statuses).map(([k, v]) => [
      k.replace(/^out_|_status$/g, ""),
      v.activeBackend,
    ]),
  );

  await session.evaluate(() => document.getElementById("bad_color")?.click());
  const badStatus = await waitForCondition(session, () => {
    const t = document.getElementById("out_parallel_status")?.textContent?.trim();
    const s = t && t.startsWith("{") ? JSON.parse(t) : null;
    return s &&
      s.reason === "update-failed" &&
      JSON.stringify(s.diagnostics).includes("invalid-style")
      ? s
      : null;
  });
  const selAfterBad = await session.evaluate(() => {
    const t = document.getElementById("out_parallel_select")?.textContent?.trim();
    return t && t.startsWith("{") ? JSON.parse(t) : null;
  });
  await session.evaluate(() => document.getElementById("retry_color")?.click());
  const recoveredStatus = await waitForCondition(session, () => {
    const t = document.getElementById("out_parallel_status")?.textContent?.trim();
    const s = t && t.startsWith("{") ? JSON.parse(t) : null;
    return s && s.reason === "update" && s.state === "ready" ? s : null;
  });

  // Check ?canvas fallback mode in Shiny
  await session.goto(`${shinyUrl}?canvas`);
  const canvasShiny = await waitForCondition(
    session,
    () => {
      const t = document.getElementById("out_parallel_status")?.textContent?.trim() || "";
      if (t.startsWith("{")) {
        const s = JSON.parse(t);
        if (s.state === "ready") return s;
      }
      return null;
    },
    20_000,
    150,
  );

  const invalidColorRecovered =
    Boolean(badStatus) && selAfterBad?.blockId === "blk-1" && Boolean(recoveredStatus);

  const pass =
    Boolean(sel) &&
    Boolean(brush) &&
    Boolean(vp) &&
    Boolean(vpReset) &&
    invalidColorRecovered &&
    canvasShiny?.activeBackend === "canvas2d";

  return {
    pass,
    autoBackends: initialBackends,
    proxyResult: {
      selectOk: Boolean(sel),
      brushOk: Boolean(brush),
      viewportZoomOk: Boolean(vp),
      viewportResetOk: Boolean(vpReset),
      invalidColorReported: Boolean(badStatus),
      invalidColorRecovered,
    },
    canvasFallbackBackend: canvasShiny?.activeBackend ?? null,
  };
}

async function runBrowser(browserName, harnessUrl, shinyUrl, headed) {
  let session;
  let binaryInfo;
  if (browserName === "chrome") {
    binaryInfo = resolveNativeChromeBinary();
    session = await launchChromeSession({
      executablePath: binaryInfo.binaryPath,
      headless: !headed,
      dpr: 2,
      viewport: { width: 1280, height: 900 },
      channel: "native-chrome",
    });
  } else {
    binaryInfo = resolveNativeFirefoxBinaries();
    session = await launchFirefoxSession({
      headless: !headed,
      dpr: 2,
      viewport: { width: 1280, height: 900 },
    });
  }
  if (!session || !session.ok) {
    throw new Error(`Failed to launch native ${browserName}: ${session?.error || "unknown"}`);
  }

  try {
    await session.goto(`${harnessUrl}?autorun=1`);
    const harnessReport = await waitForCondition(
      session,
      () => window.__m5QualificationReport || null,
      30_000,
      150,
    );
    if (!harnessReport) {
      throw new Error(`Timed out waiting for __m5QualificationReport in ${browserName}`);
    }

    // Native keyboard Tab focus check directly via OS/driver key press
    await session.evaluate(() => {
      const sel = document.querySelector("#host-parallel select");
      sel?.focus();
    });
    await session.pressKey("ArrowDown");
    const nativeKeySelection = await session.evaluate(() => {
      const sel = document.querySelector("#host-parallel select");
      return {
        focused: Boolean(sel && document.activeElement === sel),
        selectedValue: sel?.value ?? null,
      };
    });

    const shinyReport = await runShinyRoundTripInSession(session, shinyUrl);
    return {
      browserName,
      binaryInfo,
      browserInfo: session.browserInfo ?? null,
      nativeKeySelection,
      harnessReport,
      shinyReport,
      pass:
        Boolean(harnessReport?.automatedPass) &&
        Boolean(nativeKeySelection?.focused) &&
        Boolean(shinyReport?.pass),
    };
  } finally {
    await session.close();
  }
}

const { values } = parseArgs({
  options: {
    tarballs: { type: "string" },
    out: { type: "string" },
    browsers: { type: "string", default: "chrome,firefox" },
    headed: { type: "boolean", default: true },
  },
});

if (!values.tarballs) {
  throw new Error("Missing --tarballs <dir> containing verified v0.1.0 release artifacts");
}
const outDir = path.resolve(
  values.out || path.join(REPO_ROOT, ".local/m5-t05-v0.1.0/linux-native-functional"),
);
await mkdir(outDir, { recursive: true });

const shiny = await startCleanV010Shiny(values.tarballs);
const srv = await startQualificationServer({
  tarballsDir: values.tarballs,
  outDir,
  port: 0,
  shinyUrl: shiny.url,
});

try {
  const browsers = values.browsers
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const results = {};
  for (const b of browsers) {
    console.log(`[m5-t05] Running native ${b}...`);
    results[b] = await runBrowser(b, srv.url, shiny.url, values.headed);
    console.log(
      `[m5-t05] ${b}: pass=${results[b].pass} harness=${results[b].harnessReport?.automatedPass} shiny=${results[b].shinyReport?.pass}`,
    );
  }
  const summary = {
    schema: "synvista-m5-t05-linux-native/1",
    recordedAtUtc: new Date().toISOString(),
    candidate: {
      ...srv.envPayload.candidate,
      rArchiveSha256: shiny.rArchiveSha256,
    },
    host: {
      ...srv.envPayload.host,
      waylandDisplay: process.env.WAYLAND_DISPLAY || null,
      display: process.env.DISPLAY || null,
      xdgSessionType: process.env.XDG_SESSION_TYPE || null,
    },
    overallPass: Object.values(results).every((r) => r.pass),
    browsers: results,
  };
  const reportPath = path.join(outDir, "report.json");
  await writeFile(reportPath, JSON.stringify(summary, null, 2) + "\n", "utf8");
  console.log(`[m5-t05] Saved ${reportPath} (overallPass=${summary.overallPass})`);
  if (!summary.overallPass) {
    process.exitCode = 1;
  }
} finally {
  await srv.close();
  await shiny.stop();
}
