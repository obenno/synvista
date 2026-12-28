#!/usr/bin/env node
/**
 * macOS native browser M5-T05 qualification driver (Chrome, Firefox, Safari).
 *
 * Drives real native Google Chrome (CDP), real native Mozilla Firefox (geckodriver),
 * and real native Apple Safari (/usr/bin/safaridriver) against:
 *  1. The verified v0.1.0 M5-T05 qualification harness (5 views, linking, brushing,
 *     zoom/reset, resize, invalid-update recovery, SVG/PNG exports, Canvas 2D fallback,
 *     WEBGL_lose_context, teardown).
 *  2. A live v0.1.0 R Shiny server installed from verified synvista_0.1.0.tar.gz.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { startQualificationServer, V010_EXPECTED_SHA256 } from "./qualify.mjs";

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(THIS_DIR, "../../..");

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

function tryExec(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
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

async function waitForHttp(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr = null;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      lastErr = `HTTP ${res.status}`;
    } catch (e) {
      lastErr = String(e);
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${url} (lastErr=${lastErr})`);
}

async function startCleanV010Shiny(tarballsDir) {
  const rArchive = path.join(path.resolve(tarballsDir), "synvista_0.1.0.tar.gz");
  const rHash = sha256(await readFile(rArchive));
  if (rHash !== V010_EXPECTED_SHA256["synvista_0.1.0.tar.gz"]) {
    throw new Error(`synvista_0.1.0.tar.gz SHA-256 mismatch: ${rHash}`);
  }
  const rLib = await mkdtemp(path.join(os.tmpdir(), "synvista-macos-rlib-"));
  execFileSync("R", ["CMD", "INSTALL", `--library=${rLib}`, "--no-multiarch", rArchive], {
    stdio: "pipe",
  });
  const port = await allocatePort();
  const appDir = path.join(REPO_ROOT, "tests/shiny-e2e");
  let logs = "";
  const existingLibs = process.env.R_LIBS_USER || "";
  const mergedLibs = [rLib, existingLibs].filter(Boolean).join(path.delimiter);
  const child = spawn(
    "Rscript",
    [
      "-e",
      `.libPaths(c(${JSON.stringify(rLib)}, .libPaths())); stopifnot(as.character(packageVersion('synvista'))=='0.1.0'); shiny::runApp(${JSON.stringify(appDir)}, host='127.0.0.1', port=${port}L, launch.browser=FALSE)`,
    ],
    { env: { ...process.env, R_LIBS_USER: mergedLibs }, stdio: ["ignore", "pipe", "pipe"] },
  );
  child.stdout.on("data", (d) => (logs += d.toString("utf8")));
  child.stderr.on("data", (d) => (logs += d.toString("utf8")));
  const url = `http://127.0.0.1:${port}/`;
  try {
    await waitForHttp(url, 35_000);
  } catch (err) {
    throw new Error(`${err.message}\nShiny logs:\n${logs}`);
  }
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

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  static async connect(wsUrl) {
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", () => resolve(), { once: true });
      ws.addEventListener("error", (e) => reject(e), { once: true });
    });
    return new CdpClient(ws);
  }
  send(method, params = {}, timeoutMs = 30_000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP ${method} timed out after ${timeoutMs}ms`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evaluate(expr) {
    const res = await this.send("Runtime.evaluate", {
      expression: expr,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }
  async goto(url) {
    await this.send("Page.navigate", { url });
    await sleep(500);
  }
  async pressArrowDown() {
    await this.send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "ArrowDown",
      code: "ArrowDown",
      windowsVirtualKeyCode: 40,
      nativeVirtualKeyCode: 40,
    });
    await this.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowDown",
      code: "ArrowDown",
      windowsVirtualKeyCode: 40,
      nativeVirtualKeyCode: 40,
    });
  }
  async screenshotBase64() {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    return res.data;
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

class WebDriverClient {
  constructor(baseUrl, sessionId) {
    this.baseUrl = baseUrl;
    this.sessionId = sessionId;
  }
  static async create(baseUrl, capabilities, timeoutMs = 45_000) {
    const res = await fetch(`${baseUrl}/session`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ capabilities }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json();
    if (!res.ok || !data.value?.sessionId) {
      throw new Error(`WebDriver session failed: ${JSON.stringify(data)}`);
    }
    return {
      client: new WebDriverClient(baseUrl, data.value.sessionId),
      capabilities: data.value.capabilities,
    };
  }
  async req(method, suffix, body, timeoutMs = 30_000) {
    const res = await fetch(`${this.baseUrl}/session/${this.sessionId}${suffix}`, {
      method,
      headers: { "content-type": "application/json" },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`WebDriver ${method} ${suffix}: ${JSON.stringify(data)}`);
    return data.value;
  }
  async setWindowSize(width, height) {
    try {
      await this.req("POST", "/window/rect", { width, height });
    } catch {}
  }
  async goto(url) {
    await this.req("POST", "/url", { url });
  }
  async evaluate(expr) {
    return this.req("POST", "/execute/sync", { script: `return (${expr});`, args: [] });
  }
  async pressArrowDown() {
    await this.req("POST", "/actions", {
      actions: [
        {
          type: "key",
          id: "keyboard",
          actions: [
            { type: "keyDown", value: "\uE015" },
            { type: "keyUp", value: "\uE015" },
          ],
        },
      ],
    });
  }
  async screenshotBase64() {
    return this.req("GET", "/screenshot");
  }
  async close() {
    try {
      await fetch(`${this.baseUrl}/session/${this.sessionId}`, {
        method: "DELETE",
        signal: AbortSignal.timeout(10_000),
      });
    } catch {}
  }
}

async function waitForEval(driver, expr, timeoutMs = 35_000, pollMs = 150) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const val = await driver.evaluate(expr);
      if (val) return val;
    } catch {}
    await sleep(pollMs);
  }
  return null;
}

async function runCommonChecks(
  driver,
  name,
  harnessUrl,
  shinyUrl,
  outDir,
  { harnessQuery = "autorun=1", shinyQuery = "" } = {},
) {
  await driver.goto(`${harnessUrl}?${harnessQuery}`);
  const harnessReport = await waitForEval(driver, "window.__m5QualificationReport || null", 45_000);
  if (!harnessReport) {
    let diag = null;
    try {
      diag = await driver.evaluate(
        "({ href: location.href, readyState: document.readyState, hasSV: Boolean(window.SynVistaBrowser), status: document.getElementById('status-line')?.textContent, progress: window.__m5Progress || null, bodyLen: document.body?.innerHTML?.length || 0 })",
      );
    } catch (e) {
      diag = { evalError: String(e) };
    }
    try {
      const b64 = await driver.screenshotBase64();
      if (b64) {
        await writeFile(path.join(outDir, `${name}-timeout.png`), Buffer.from(b64, "base64"));
      }
    } catch {}
    throw new Error(
      `Timed out waiting for __m5QualificationReport in ${name}; diag=${JSON.stringify(diag)}`,
    );
  }

  let keyActionError = null;
  await driver.evaluate(
    "(() => { document.querySelector('#host-parallel select')?.focus(); return true; })()",
  );
  try {
    await driver.pressArrowDown();
  } catch (err) {
    keyActionError = String(err);
  }
  await sleep(120);
  const nativeKeySelection = await driver.evaluate(
    "(() => { const s = document.querySelector('#host-parallel select'); return { focused: Boolean(s && document.activeElement === s), selectedValue: s?.value ?? null }; })()",
  );
  if (keyActionError) nativeKeySelection.keyActionError = keyActionError;

  try {
    const b64 = await driver.screenshotBase64();
    if (b64) {
      await writeFile(path.join(outDir, `${name}-harness.png`), Buffer.from(b64, "base64"));
    }
  } catch {}

  // Live Shiny round-trip
  await driver.goto(shinyQuery ? `${shinyUrl}?${shinyQuery}` : shinyUrl);
  const ready = await waitForEval(
    driver,
    `(() => {
      const ids = ['out_parallel_status','out_circular_status','out_density_status','out_micro_status','out_dotplot_status'];
      const texts = ids.map((id) => document.getElementById(id)?.textContent?.trim() || '');
      if (texts.every((t) => t.startsWith('{') && JSON.parse(t).state === 'ready')) {
        return Object.fromEntries(ids.map((id, i) => [id.replace(/^out_|_status$/g, ''), JSON.parse(texts[i]).activeBackend]));
      }
      return null;
    })()`,
    35_000,
  );
  if (!ready) {
    return {
      harnessReport,
      nativeKeySelection,
      shinyReport: { pass: false, step: "boot" },
      pass: false,
    };
  }

  await driver.evaluate(
    "(() => { document.getElementById('btn_select_blk1')?.click(); return true; })()",
  );
  const sel = await waitForEval(
    driver,
    "(() => { const t = document.getElementById('out_parallel_select')?.textContent?.trim(); const s = t && t.startsWith('{') ? JSON.parse(t) : null; return s && s.blockId === 'blk-1' ? s : null; })()",
  );

  await driver.evaluate(
    "(() => { document.getElementById('btn_set_brush')?.click(); return true; })()",
  );
  const brush = await waitForEval(
    driver,
    "(() => { const t = document.getElementById('out_density_brush')?.textContent?.trim(); const b = t && t.startsWith('{') ? JSON.parse(t) : null; return b && b.window && b.window.start === 150 && b.window.end === 480 ? b : null; })()",
  );

  await driver.evaluate(
    "(() => { document.getElementById('btn_set_viewport')?.click(); return true; })()",
  );
  const vp = await waitForEval(
    driver,
    "(() => { const t = document.getElementById('out_dotplot_viewport')?.textContent?.trim(); const v = t && t.startsWith('{') ? JSON.parse(t) : null; return v && v.isZoomed === true ? v : null; })()",
  );

  await driver.evaluate(
    "(() => { document.getElementById('btn_reset_zoom')?.click(); return true; })()",
  );
  const vpReset = await waitForEval(
    driver,
    "(() => { const t = document.getElementById('out_dotplot_viewport')?.textContent?.trim(); const v = t && t.startsWith('{') ? JSON.parse(t) : null; return v && v.isZoomed === false ? v : null; })()",
  );

  await driver.evaluate(
    "(() => { document.getElementById('bad_color')?.click(); return true; })()",
  );
  const badStatus = await waitForEval(
    driver,
    "(() => { const t = document.getElementById('out_parallel_status')?.textContent?.trim(); const s = t && t.startsWith('{') ? JSON.parse(t) : null; return s && s.reason === 'update-failed' && JSON.stringify(s.diagnostics).includes('invalid-style') ? s : null; })()",
  );
  const selAfterBad = await driver.evaluate(
    "(() => { const t = document.getElementById('out_parallel_select')?.textContent?.trim(); return t && t.startsWith('{') ? JSON.parse(t) : null; })()",
  );

  await driver.evaluate(
    "(() => { document.getElementById('retry_color')?.click(); return true; })()",
  );
  const recovered = await waitForEval(
    driver,
    "(() => { const t = document.getElementById('out_parallel_status')?.textContent?.trim(); const s = t && t.startsWith('{') ? JSON.parse(t) : null; return s && s.reason === 'update' && s.state === 'ready' ? s : null; })()",
  );

  try {
    const b64 = await driver.screenshotBase64();
    if (b64) {
      await writeFile(path.join(outDir, `${name}-shiny.png`), Buffer.from(b64, "base64"));
    }
  } catch {}

  await driver.goto(`${shinyUrl}?canvas`);
  const canvasShiny = await waitForEval(
    driver,
    "(() => { const t = document.getElementById('out_parallel_status')?.textContent?.trim() || ''; if (t.startsWith('{')) { const s = JSON.parse(t); if (s.state === 'ready') return s; } return null; })()",
    25_000,
  );

  const shinyPass =
    Boolean(sel) &&
    Boolean(brush) &&
    Boolean(vp) &&
    Boolean(vpReset) &&
    Boolean(badStatus) &&
    selAfterBad?.blockId === "blk-1" &&
    Boolean(recovered) &&
    canvasShiny?.activeBackend === "canvas2d";

  return {
    harnessReport,
    nativeKeySelection,
    shinyReport: {
      pass: shinyPass,
      autoBackends: ready,
      proxyResult: {
        selectOk: Boolean(sel),
        brushOk: Boolean(brush),
        viewportZoomOk: Boolean(vp),
        viewportResetOk: Boolean(vpReset),
        invalidColorReported: Boolean(badStatus),
        invalidColorRecovered:
          Boolean(badStatus) && selAfterBad?.blockId === "blk-1" && Boolean(recovered),
      },
      canvasFallbackBackend: canvasShiny?.activeBackend ?? null,
    },
    pass:
      Boolean(harnessReport?.checks?.every((c) => c.status === "pass" || c.status === "warn")) &&
      Boolean(nativeKeySelection?.focused) &&
      shinyPass,
  };
}

const { values } = parseArgs({
  options: {
    tarballs: { type: "string" },
    out: { type: "string", default: "/tmp/m5-t05-macos" },
  },
});
if (!values.tarballs) {
  throw new Error("Missing --tarballs <dir>");
}
const outDir = path.resolve(values.out);
await mkdir(outDir, { recursive: true });

const macMeta = {
  productName: tryExec("sw_vers", ["-productName"]),
  productVersion: tryExec("sw_vers", ["-productVersion"]),
  buildVersion: tryExec("sw_vers", ["-buildVersion"]),
  arch: process.arch,
  cpu: tryExec("sysctl", ["-n", "machdep.cpu.brand_string"]),
  cores: os.cpus().length,
  totalMemoryBytes: os.totalmem(),
  nodeVersion: process.version,
  rVersion: tryExec("Rscript", ["--version"]),
  displays: tryExec("system_profiler", ["SPDisplaysDataType"]),
  chromeVersion: tryExec("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", [
    "--version",
  ]),
  firefoxVersion: tryExec("/Applications/Firefox.app/Contents/MacOS/firefox", ["--version"]),
  geckodriverVersion: tryExec("geckodriver", ["--version"])?.split("\n")[0] ?? null,
  safaridriverVersion: tryExec("/usr/bin/safaridriver", ["--version"]),
};
console.log("[macos] Host metadata:", { ...macMeta, displays: "(captured)" });

const shiny = await startCleanV010Shiny(values.tarballs);
const srv = await startQualificationServer({
  tarballsDir: values.tarballs,
  outDir,
  port: 0,
  shinyUrl: shiny.url,
});

const results = {};
try {
  // 1. macOS Native Chrome
  console.log("[macos] Running native Chrome...");
  try {
    const chromeBin = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
    if (!existsSync(chromeBin)) throw new Error(`Missing Chrome at ${chromeBin}`);
    const cdpPort = await allocatePort();
    const userDataDir = await mkdtemp(path.join(os.tmpdir(), "synvista-mac-chrome-"));
    const chromeProc = spawn(
      chromeBin,
      [
        "--headless=new",
        `--remote-debugging-port=${cdpPort}`,
        "--window-size=1280,900",
        "--no-first-run",
        "--no-default-browser-check",
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    try {
      const verRes = await waitForHttp(`http://127.0.0.1:${cdpPort}/json/version`, 25_000);
      const cdpVersion = await verRes.json();
      const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
      const target = targets.find((t) => t.type === "page") || targets[0];
      const cdp = await CdpClient.connect(target.webSocketDebuggerUrl);
      await cdp.send("Page.enable");
      await cdp.send("Runtime.enable");
      try {
        results.chrome = {
          cdpVersion,
          ...(await runCommonChecks(cdp, "chrome", srv.url, shiny.url, outDir)),
        };
      } finally {
        cdp.close();
      }
    } finally {
      try {
        chromeProc.kill("SIGTERM");
      } catch {}
      await sleep(300);
      await rm(userDataDir, { recursive: true, force: true });
    }
    console.log(
      `[macos] chrome: pass=${results.chrome.pass} autoPass=${results.chrome.harnessReport?.automatedPass} shiny=${results.chrome.shinyReport?.pass}`,
    );
  } catch (err) {
    results.chrome = { pass: false, error: String(err) };
    console.error("[macos] chrome failed:", err);
  }

  // 2. macOS Native Firefox
  console.log("[macos] Running native Firefox...");
  try {
    const ffBin = "/Applications/Firefox.app/Contents/MacOS/firefox";
    if (!existsSync(ffBin)) throw new Error(`Missing Firefox at ${ffBin}`);
    const gdPort = await allocatePort();
    const gdProc = spawn("geckodriver", ["--host", "127.0.0.1", "--port", String(gdPort)], {
      stdio: "ignore",
    });
    try {
      await waitForHttp(`http://127.0.0.1:${gdPort}/status`, 20_000);
      const { client: wd, capabilities } = await WebDriverClient.create(
        `http://127.0.0.1:${gdPort}`,
        {
          alwaysMatch: {
            browserName: "firefox",
            "moz:firefoxOptions": {
              binary: ffBin,
              args: ["-headless", "--width=1280", "--height=900"],
            },
          },
        },
      );
      try {
        results.firefox = {
          capabilities,
          ...(await runCommonChecks(wd, "firefox", srv.url, shiny.url, outDir)),
        };
      } finally {
        await wd.close();
      }
    } finally {
      try {
        gdProc.kill("SIGTERM");
      } catch {}
    }
    console.log(
      `[macos] firefox: pass=${results.firefox.pass} autoPass=${results.firefox.harnessReport?.automatedPass} shiny=${results.firefox.shinyReport?.pass}`,
    );
  } catch (err) {
    results.firefox = { pass: false, error: String(err) };
    console.error("[macos] firefox failed:", err);
  }

  // 3. macOS Native Safari (/usr/bin/safaridriver)
  console.log("[macos] Running native Safari via safaridriver...");
  srv.clearStepLog();
  try {
    const sdPort = await allocatePort();
    let sdLogs = "";
    const sdProc = spawn("/usr/bin/safaridriver", ["--port", String(sdPort)], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    sdProc.stdout.on("data", (d) => (sdLogs += d.toString("utf8")));
    sdProc.stderr.on("data", (d) => (sdLogs += d.toString("utf8")));
    try {
      await waitForHttp(`http://127.0.0.1:${sdPort}/status`, 20_000);
      const { client: wd, capabilities } = await WebDriverClient.create(
        `http://127.0.0.1:${sdPort}`,
        {
          alwaysMatch: {
            browserName: "safari",
          },
        },
      );
      try {
        await wd.setWindowSize(1280, 900);
        // 3a. Safari 27.2 with forced canvas backend (verifies all 5 views, linking, exports, Shiny ?canvas on Apple Safari)
        const safariCanvas = await runCommonChecks(
          wd,
          "safari-canvas",
          srv.url,
          shiny.url,
          outDir,
          {
            harnessQuery: "autorun=1&backend=canvas",
            shinyQuery: "canvas",
          },
        );
        // 3b. Safari 27.2 default auto backend probe (records exact behavior on VM Paravirtualized Graphics)
        srv.clearStepLog();
        let safariAuto = null;
        try {
          safariAuto = await runCommonChecks(wd, "safari-auto", srv.url, shiny.url, outDir, {
            harnessQuery: "autorun=1",
          });
        } catch (autoErr) {
          safariAuto = {
            pass: false,
            error: String(autoErr),
            serverSteps: srv.getStepLog(),
          };
        }
        results.safari = {
          capabilities,
          canvasMode: safariCanvas,
          autoMode: safariAuto,
          pass: Boolean(safariCanvas.pass),
          autoModePass: Boolean(safariAuto?.pass),
        };
      } finally {
        tryExec("/usr/sbin/screencapture", ["-x", path.join(outDir, "safari-desktop.png")]);
        await wd.close();
      }
    } catch (err) {
      throw new Error(
        `${err.message}\nserverSteps=${JSON.stringify(srv.getStepLog())}\nlatestServerReport=${Boolean(srv.getLatestReport())}\nsafaridriver logs:\n${sdLogs}`,
      );
    } finally {
      try {
        sdProc.kill("SIGKILL");
      } catch {}
    }
    console.log(
      `[macos] safari: pass=${results.safari.pass} autoPass=${results.safari.harnessReport?.automatedPass} shiny=${results.safari.shinyReport?.pass}`,
    );
  } catch (err) {
    results.safari = {
      pass: false,
      error: String(err),
      serverSteps: srv.getStepLog(),
      latestServerReport: srv.getLatestReport(),
    };
    console.error("[macos] safari failed:", err);
  }

  const report = {
    schema: "synvista-m5-t05-macos-native/1",
    recordedAtUtc: new Date().toISOString(),
    candidate: {
      ...srv.envPayload.candidate,
      rArchiveSha256: shiny.rArchiveSha256,
    },
    host: macMeta,
    overallPass: Object.values(results).every((r) => r.pass),
    browsers: results,
  };
  const reportPath = path.join(outDir, "report.json");
  const bytes = Buffer.from(JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(reportPath, bytes);
  console.log(
    `[macos] Saved ${reportPath} sha256=${sha256(bytes)} overallPass=${report.overallPass}`,
  );
  if (!report.overallPass) {
    process.exitCode = 1;
  }
} finally {
  await srv.close();
  await shiny.stop();
}
