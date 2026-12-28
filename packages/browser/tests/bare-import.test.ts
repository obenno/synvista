import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

describe("@axonflux/synvista-browser bare Node ESM import", () => {
  it("imports built dist/index.js without browser globals or PixiJS evaluation", () => {
    const entryUrl = pathToFileURL(resolve(process.cwd(), "packages/browser/dist/index.js")).href;
    const script = [
      `for (const key of ["window", "document", "HTMLCanvasElement", "ResizeObserver", "WebGL2RenderingContext"]) {`,
      `  if (key in globalThis) delete globalThis[key];`,
      `}`,
      `const mod = await import(${JSON.stringify(entryUrl)});`,
      `if (typeof mod.createParallelChart !== "function") throw new Error("Missing createParallelChart");`,
      `if (typeof mod.createCircularChart !== "function") throw new Error("Missing createCircularChart");`,
      `if (typeof mod.createDensityChart !== "function") throw new Error("Missing createDensityChart");`,
      `if (typeof mod.DEFAULT_DENSITY_COLORS !== "object") throw new Error("Missing DEFAULT_DENSITY_COLORS");`,
      `if (typeof mod.createMicroChart !== "function") throw new Error("Missing createMicroChart");`,
      `if (typeof mod.DEFAULT_MICRO_CHART_COLORS !== "object") throw new Error("Missing DEFAULT_MICRO_CHART_COLORS");`,
      `if (typeof mod.createDotplotChart !== "function") throw new Error("Missing createDotplotChart");`,
      `if (typeof mod.DEFAULT_DOTPLOT_COLORS !== "object") throw new Error("Missing DEFAULT_DOTPLOT_COLORS");`,
      `if (typeof mod.linkDensityMicro !== "function") throw new Error("Missing linkDensityMicro");`,
      `if (typeof mod.linkMacroDensityMicro !== "function") throw new Error("Missing linkMacroDensityMicro");`,
      `if (typeof mod.downloadBlob !== "function") throw new Error("Missing downloadBlob");`,
      `if (typeof mod.DEFAULT_CHART_COLORS !== "object") throw new Error("Missing DEFAULT_CHART_COLORS");`,
      `if (typeof mod.SHINYSYN_CHART_COLORS !== "object") throw new Error("Missing SHINYSYN_CHART_COLORS");`,
      `if (typeof mod.SHINYSYN_CHART_STYLE !== "object") throw new Error("Missing SHINYSYN_CHART_STYLE");`,
      `if (!(mod.HEX_COLOR_PATTERN instanceof RegExp)) throw new Error("Missing HEX_COLOR_PATTERN");`,
      `console.log(JSON.stringify(Object.keys(mod).sort()));`,
    ].join("\n");

    const stdout = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      encoding: "utf8",
    }).trim();

    expect(JSON.parse(stdout)).toEqual([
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
  });
});
