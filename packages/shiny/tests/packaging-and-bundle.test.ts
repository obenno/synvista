import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { makeTestDataset } from "./helpers/test-env.js";

function collectDtsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectDtsFiles(full));
    } else if (entry.endsWith(".d.ts")) {
      out.push(full);
    }
  }
  return out;
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

describe("@axonflux/synvista-shiny packaging, bare ESM import, zero-Pixi .d.ts, and IIFE bundle", () => {
  it("imports built dist/index.js in bare Node ESM without browser or Shiny globals", () => {
    const entryUrl = pathToFileURL(resolve(process.cwd(), "packages/shiny/dist/index.js")).href;
    const script = [
      `for (const key of ["window", "document", "HTMLCanvasElement", "ResizeObserver", "WebGL2RenderingContext", "Shiny", "HTMLWidgets"]) {`,
      `  if (key in globalThis) delete globalThis[key];`,
      `}`,
      `const mod = await import(${JSON.stringify(entryUrl)});`,
      `if (typeof mod.createSynvistaBridge !== "function") throw new Error("Missing createSynvistaBridge");`,
      `if (typeof mod.createSynvistaWidget !== "function") throw new Error("Missing createSynvistaWidget");`,
      `if (typeof mod.createLinkRegistry !== "function") throw new Error("Missing createLinkRegistry");`,
      `if (typeof mod.unpackSynvistaPayload !== "function") throw new Error("Missing unpackSynvistaPayload");`,
      `if (typeof mod.prepareSynvistaPayload !== "function") throw new Error("Missing prepareSynvistaPayload");`,
      `if (typeof mod.packSynvistaColumnar !== "function") throw new Error("Missing packSynvistaColumnar");`,
      `if (mod.SYNVISTA_COLUMNAR_FORMAT !== "synvista-columnar/1") throw new Error("Bad format constant");`,
      `if (mod.SYNVISTA_PROXY_MESSAGE_TYPE !== "synvista:proxy") throw new Error("Bad proxy constant");`,
      `console.log(JSON.stringify(Object.keys(mod).sort()));`,
    ].join("\n");

    const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      encoding: "utf8",
    }).trim();

    expect(JSON.parse(stdout)).toEqual([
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
  });

  it("emits zero pixi.js or @pixi/ references across all dist/**/*.d.ts declarations", () => {
    const distDir = resolve(process.cwd(), "packages/shiny/dist");
    const dtsFiles = collectDtsFiles(distDir);
    expect(dtsFiles.length).toBeGreaterThan(0);

    for (const file of dtsFiles) {
      const cleaned = stripComments(readFileSync(file, "utf8"));
      expect(cleaned, `PixiJS leak detected in ${file}`).not.toMatch(/pixi\.js|@pixi\//i);
    }
  });

  it("executes self-contained IIFE bundle cleanly both with window.Shiny and in standalone non-Shiny mode", async () => {
    const bundlePath = resolve(process.cwd(), "packages/shiny/dist/bundle/synvista-shiny.js");
    const bundleCode = readFileSync(bundlePath, "utf8");
    expect(bundleCode.length).toBeGreaterThan(1000);

    const ds = makeTestDataset();

    // Case A: Inside Shiny (window.Shiny present -> auto-registers "synvista:proxy")
    const registeredHandlers = new Map<string, (msg: unknown) => void>();
    const shinyContext: Record<string, unknown> = {
      console,
      setTimeout,
      clearTimeout,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      Float64Array,
      Uint32Array,
      Int32Array,
      ArrayBuffer,
      Map,
      Set,
      WeakMap,
      WeakSet,
      Promise,
      URL,
      Blob,
      crypto: globalThis.crypto,
    };
    shinyContext.window = shinyContext;
    shinyContext.self = shinyContext;
    shinyContext.globalThis = shinyContext;
    shinyContext.Shiny = {
      setInputValue: () => {},
      addCustomMessageHandler(type: string, handler: (msg: unknown) => void) {
        registeredHandlers.set(type, handler);
      },
    };

    vm.runInNewContext(bundleCode, shinyContext, { filename: "synvista-shiny.js" });

    expect(registeredHandlers.has("synvista:proxy")).toBe(true);
    const api = shinyContext.SynVistaShiny as {
      SYNVISTA_COLUMNAR_FORMAT: string;
      SYNVISTA_PROXY_MESSAGE_TYPE: string;
      createHtmlWidgetFactory: () => { name: string; type: string; factory: unknown };
      packSynvistaColumnar: (d: unknown) => unknown;
      unpackSynvistaPayload: (p: unknown) => { ok: boolean };
      handleProxyMessage: (
        m: unknown,
      ) => Promise<{ ok: boolean; diagnostics?: Array<{ code: string }> }>;
    };
    expect(api).toBeDefined();
    expect(api.SYNVISTA_COLUMNAR_FORMAT).toBe("synvista-columnar/1");
    expect(api.SYNVISTA_PROXY_MESSAGE_TYPE).toBe("synvista:proxy");
    expect(api.createHtmlWidgetFactory().name).toBe("synvista");

    const packed = api.packSynvistaColumnar(ds);
    const unpacked = api.unpackSynvistaPayload(packed);
    expect(unpacked.ok).toBe(true);

    const proxyErr = await api.handleProxyMessage({ id: "missing", action: "resetZoom" });
    expect(proxyErr.ok).toBe(false);
    expect(proxyErr.diagnostics?.[0]?.code).toBe("unknown-widget");

    // Case B: Standalone HTML/Quarto/R Markdown (no window.Shiny)
    const standaloneContext: Record<string, unknown> = {
      console,
      setTimeout,
      clearTimeout,
      TextEncoder,
      TextDecoder,
      Uint8Array,
      Float64Array,
      Uint32Array,
      Int32Array,
      ArrayBuffer,
      Map,
      Set,
      WeakMap,
      WeakSet,
      Promise,
      URL,
      Blob,
      crypto: globalThis.crypto,
    };
    standaloneContext.window = standaloneContext;
    standaloneContext.self = standaloneContext;
    standaloneContext.globalThis = standaloneContext;

    vm.runInNewContext(bundleCode, standaloneContext, { filename: "synvista-shiny.js" });
    const soloApi = standaloneContext.SynVistaShiny as typeof api & {
      attachShiny: () => boolean;
    };
    expect(soloApi).toBeDefined();
    expect(soloApi.attachShiny()).toBe(false);
    expect(soloApi.unpackSynvistaPayload(soloApi.packSynvistaColumnar(ds)).ok).toBe(true);
  });
});
