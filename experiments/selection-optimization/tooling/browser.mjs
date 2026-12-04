import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { root, sha, write } from "../scripts/qualification/io.mjs";

export const playwrightModule =
  process.env.PLAYWRIGHT_MODULE ?? resolve(root, "../../node_modules/playwright/index.mjs");

export async function serve(directory) {
  const server = createServer((request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      const path = resolve(directory, `.${pathname === "/" ? "/index.html" : pathname}`);
      if (!path.startsWith(resolve(directory) + sep)) throw new Error("Outside serving root");
      const body = readFileSync(path);
      response.writeHead(200, {
        "Content-Type":
          {
            ".mjs": "text/javascript",
            ".js": "text/javascript",
            ".wasm": "application/wasm",
            ".html": "text/html",
            ".ts": "text/plain",
            ".json": "application/json",
          }[extname(path)] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      });
      response.end(body);
    } catch {
      response.writeHead(404);
      response.end("Not found");
    }
  });
  await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolveClose) => server.close(resolveClose)),
  };
}

export async function browserRuntime(engine, served, action, deps = {}) {
  const loadPlaywright = deps.loadPlaywright ?? (() => import(pathToFileURL(playwrightModule)));
  const serveDirectory = deps.serveDirectory ?? serve;
  const hashExecutable = deps.hashExecutable ?? ((path) => sha(readFileSync(path)));
  const now = deps.now ?? (() => performance.now());

  const playwright = await loadPlaywright();
  const options = { headless: true };
  const started = now();
  const server = await playwright[engine].launchServer(options);
  const child = server.process();
  let browser;
  let web;
  let identity;
  let caughtError;
  const responses = [];
  const pending = [];
  const errors = [];
  const failures = [];
  const consoleMessages = [];
  try {
    browser = await playwright[engine].connect(server.wsEndpoint());
    web = await serveDirectory(served);
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on("console", (message) => {
      consoleMessages.push({ type: message.type(), text: message.text() });
      if (message.text().startsWith('{"partialCompletedCell":')) console.log(message.text());
    });
    page.on("pageerror", (error) => errors.push(String(error.stack ?? error)));
    page.on("requestfailed", (request) =>
      failures.push({ url: request.url(), failure: request.failure() }),
    );
    page.on("response", (response) =>
      pending.push(
        (async () => {
          try {
            const bytes = await response.body();
            responses.push({
              path: new URL(response.url()).pathname,
              status: response.status(),
              type: response.request().resourceType(),
              bytes: bytes.length,
              sha256: sha(bytes),
            });
          } catch (error) {
            failures.push({
              url: response.url(),
              failure: { errorText: String(error?.message ?? error) },
            });
          }
        })(),
      ),
    );
    await page.goto(web.url);
    const launchAndPageMs = now() - started;
    const executableSha256 = hashExecutable(child.spawnfile);
    identity = {
      engine,
      browserVersion: browser.version(),
      executable: child.spawnfile,
      executableSha256,
      argv: child.spawnargs,
      browserPid: child.pid,
      pageId: `${engine}-${child.pid}-${Date.now()}`,
      launchOptions: options,
      launchAndPageMs,
      ...(await page.evaluate(() => ({
        ua: navigator.userAgent,
        crossOriginIsolated,
        timeOrigin: performance.timeOrigin,
      }))),
    };
    const result = await action(page, identity);
    await Promise.all(pending);
    assert.deepEqual(errors, []);
    assert.deepEqual(failures, []);
    return { identity, responses, errors, failures, consoleMessages, result };
  } catch (error) {
    caughtError = error;
    await Promise.allSettled(pending);
    error.runtimeReceipt = {
      identity: identity ?? null,
      responses,
      errors,
      failures,
      consoleMessages,
    };
    throw error;
  } finally {
    const cleanupErrors = [];
    for (const [resource, close] of [
      ["browser", browser ? () => browser.close() : null],
      ["server", server ? () => server.close() : null],
      ["web", web ? () => web.close() : null],
    ]) {
      if (!close) continue;
      try {
        await close();
      } catch (cleanupError) {
        cleanupErrors.push({ resource, error: cleanupError });
      }
    }
    if (cleanupErrors.length > 0) {
      if (caughtError) {
        caughtError.cleanupErrors = cleanupErrors;
      } else {
        throw cleanupErrors[0].error;
      }
    }
  }
}

export async function qualifyBrowsers(out, artifact, deps = {}) {
  const qualified = {};
  for (const engine of ["chromium", "firefox"]) {
    let receipt;
    try {
      receipt = await browserRuntime(
        engine,
        artifact.served,
        async (page) => {
          const tests = await page.evaluate(async (names) => {
            for (const name of names) await import(`/test/${name}.test.mjs`);
            return (await import("/bench/browser-test-host.mjs")).runTests();
          }, artifact.tests);
          const harnessQualification = await page.evaluate(async () => {
            const { summarize } = await import("/bench/qualified-workload.mjs");
            await import("/bench/qualified-gather.mjs");
            const statistics = summarize([1, 2, 3, 4, 5, 6, 7, 100]);
            if (statistics.median !== 4.5 || statistics.p95 !== 100 || statistics.n !== 8)
              throw new Error("Served measurement estimator mismatch");
            return { statistics, measurementModulesImported: true };
          });
          await page.evaluate(
            async (members) => {
              for (const m of members) {
                const r = await fetch(`/pkg/${m.path}`);
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                await r.arrayBuffer();
              }
            },
            artifact.members.filter((m) => m.path.startsWith("dist/")),
          );
          await page.evaluate(async (harness) => {
            for (const file of harness) {
              const response = await fetch(`/${file.path}`);
              if (!response.ok) throw new Error(`Harness HTTP ${response.status}`);
              await response.arrayBuffer();
            }
          }, artifact.harness);
          return { ...tests, harnessQualification };
        },
        deps,
      );
      for (const response of receipt.responses) {
        const expected = response.path.startsWith("/pkg/")
          ? artifact.members.find((m) => `/pkg/${m.path}` === response.path)
          : artifact.harness.find(
              (m) => `/${m.path}` === (response.path === "/" ? "/index.html" : response.path),
            );
        assert(expected, `Uninventoried HTTP path ${response.path}`);
        assert.equal(response.status, 200);
        assert.equal(response.sha256, expected.sha256);
        assert.equal(response.bytes, expected.bytes);
      }
      for (const m of artifact.members.filter((m) => m.path.startsWith("dist/")))
        assert(receipt.responses.some((r) => r.path === `/pkg/${m.path}`));
      for (const file of artifact.harness)
        assert(receipt.responses.some((r) => r.path === `/${file.path}`));
      assert(receipt.responses.some((r) => r.path === "/pkg/dist/index.js" && r.type === "script"));
      write(join(out, `${engine}-qualification.json`), receipt);
      assert.equal(
        receipt.result.failed,
        0,
        JSON.stringify(receipt.result.results.filter((r) => !r.ok)),
      );
      qualified[engine] = {
        passed: receipt.result.passed,
        receiptSha256: sha(readFileSync(join(out, `${engine}-qualification.json`))),
      };
    } catch (error) {
      write(join(out, `${engine}-failure.json`), {
        error: String(error.stack ?? error),
        partial: receipt ?? error.runtimeReceipt ?? null,
      });
      throw error;
    }
  }
  return qualified;
}
