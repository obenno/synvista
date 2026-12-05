import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, readlink, realpath } from "node:fs/promises";
import { createServer } from "node:http";
import { performance } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { treeSample } from "../../core-ownership/scripts/resource-observer.mjs";

export const chromeOptions = {
  host: "127.0.0.1",
  headless: true,
  chromiumSandbox: true,
  timeout: 30_000,
};
export const checkpoints = ["module-ready", "input-ready", "prepared-settled", "released-settled"];
export const intervalMs = 100;

export async function runBrowser({ chrome, scenario, lane, assets, qualifiedPaths, scratch }) {
  const requested = new Set();
  const server = createServer((request, response) => {
    const path = request.url;
    if (request.method !== "GET" || !assets.has(path)) return response.writeHead(404).end();
    requested.add(path);
    response.writeHead(200, {
      "Content-Type":
        path === "/"
          ? "text/html"
          : path.endsWith(".wasm")
            ? "application/wasm"
            : "text/javascript",
      "Cache-Control": "no-store",
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
      "Cross-Origin-Resource-Policy": "same-origin",
    });
    response.end(assets.get(path));
  });
  const controller = new AbortController();
  const { signal } = controller;
  let chromeServer, stopSampling, forcedClose, completed;
  const cleanup = async (action) => {
    try {
      await action();
    } catch (error) {
      controller.abort(error);
    }
  };
  const killChrome = () => (forcedClose ??= cleanup(() => chromeServer.kill()));
  const timeout = setTimeout(() => {
    controller.abort(new Error("Browser lane timed out after 120 seconds"));
    // Disconnect in-flight Playwright calls so the lane can await them and unwind.
    if (chromeServer) void killChrome();
  }, 120_000);
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening", { signal });
    const url = `http://127.0.0.1:${server.address().port}/`;
    // Launch has its own 30 s timeout. Keep ownership if it completes after abort.
    chromeServer = await chromium.launchServer({
      ...chromeOptions,
      executablePath: chrome.executable,
      env: { ...process.env, TMPDIR: scratch }, // The runner removes Chrome's temporary files too.
    });
    signal.throwIfAborted();
    const child = chromeServer.process();
    const pid = child.pid;
    const executable = await readlink(`/proc/${pid}/exe`);
    assert.equal(await realpath(executable), chrome.executable);
    const command = (await readFile(`/proc/${pid}/cmdline`, { encoding: "utf8", signal }))
      .split("\0")
      .filter(Boolean);
    const profile = command.find((part) => part.startsWith("--user-data-dir="))?.split("=")[1];
    assert(profile, "Browser missing fresh-profile argument");
    const browser = await chromium.connect(chromeServer.wsEndpoint(), {
      timeout: chromeOptions.timeout,
    });
    const version = browser.version();
    assert.equal(version, chrome.version);
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const samples = [];
    const started = performance.now();
    let timerChain = Promise.resolve();
    if (scenario === "rss") {
      // Serialize scans, and hold the page at each explicit boundary until the scan finishes.
      const enqueue = (label, required = false) => {
        const pending = timerChain.then(async () => {
          const start = performance.now() - started;
          const processes = await treeSample(pid);
          const end = performance.now() - started;
          const rootSeen = processes.some((process) => process.pid === pid);
          if (required) assert(rootSeen, `Chrome root missing at ${label}`);
          samples.push({
            label,
            startMs: start,
            endMs: end,
            rssBytes: rootSeen
              ? processes.reduce((sum, process) => sum + process.rssBytes, 0)
              : null,
            processes: processes.length,
          });
        });
        timerChain = pending.catch(() => {});
        return pending;
      };
      let finished = false;
      let periodic, periodicError;
      const samplePeriodically = async () => {
        while (!finished && !signal.aborted) {
          await delay(intervalMs);
          if (!finished && !signal.aborted) await enqueue("periodic");
        }
      };
      // Checkpoint calls come only from the benchmark page in this fresh browser.
      let next = 0;
      stopSampling = async () => {
        finished = true;
        await periodic;
        await timerChain;
        if (periodicError) throw periodicError;
      };
      await page.exposeFunction("sampleBrowser", async (label) => {
        signal.throwIfAborted();
        assert.equal(label, checkpoints[next++], "Unexpected memory boundary");
        if (label === "prepared-settled") finished = true;
        await enqueue(label, true);
        if (label === "input-ready" && !finished && !signal.aborted)
          periodic = samplePeriodically().catch((error) => {
            periodicError = error;
          });
      });
    }
    await page.goto(url, { timeout: 20_000 });
    assert(
      await page.evaluate(() => typeof globalThis.runBrief === "function"),
      "Harness page failed to load",
    );
    const userAgent = await page.evaluate(() => navigator.userAgent);
    assert.match(userAgent, /Linux .*HeadlessChrome\//);
    const result = await page.evaluate((args) => globalThis.runBrief(args), { ...lane, scenario });
    if (stopSampling) {
      await stopSampling();
      assert.deepEqual(
        samples.filter(({ label }) => label !== "periodic").map(({ label }) => label),
        checkpoints,
      );
    }
    for (const path of qualifiedPaths)
      assert(requested.has(path), `Qualified asset was not requested: ${path}`);
    completed = {
      browser: { pid, version, executable, profile, userAgent, command },
      requested: [...requested].sort(),
      ...result,
      ...(stopSampling && { samples }),
    };
  } catch (error) {
    // Abort keeps the first failure (including the deadline if it fired first).
    controller.abort(error);
  } finally {
    if (stopSampling) await cleanup(stopSampling);
    if (chromeServer) {
      if (!signal.aborted) await cleanup(() => chromeServer.close());
      if (signal.aborted) await killChrome();
    }
    await cleanup(
      () =>
        new Promise((resolve, reject) => {
          server.close((error) => {
            if (error && error.code !== "ERR_SERVER_NOT_RUNNING") reject(error);
            else resolve();
          });
          server.closeAllConnections();
        }),
    );
    clearTimeout(timeout);
    await forcedClose;
  }
  signal.throwIfAborted();
  return completed;
}
