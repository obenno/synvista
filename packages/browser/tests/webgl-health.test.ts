import { describe, expect, it, vi } from "vitest";
import { createCircularPixiWebGLAdapter } from "../src/backends/circular-pixi-webgl.js";
import { createDensityPixiWebGLAdapter } from "../src/backends/density-pixi-webgl.js";
import { createDotplotPixiWebGLAdapter } from "../src/backends/dotplot-pixi-webgl.js";
import { createMicroPixiWebGLAdapter } from "../src/backends/micro-pixi-webgl.js";
import { createPixiWebGLAdapter } from "../src/backends/pixi-webgl.js";
import { probeWebGL2Health } from "../src/backends/webgl-health.js";

function makeFakeDoc(gl: Record<string, unknown> | null, throwOnGetContext = false) {
  let lastCanvas: { width: number; height: number } | null = null;
  const doc = {
    createElement(tag: string) {
      expect(tag).toBe("canvas");
      const canvas = {
        width: 0,
        height: 0,
        getContext(kind: string) {
          expect(kind).toBe("webgl2");
          if (throwOnGetContext) throw new Error("context blocked");
          return gl;
        },
      };
      lastCanvas = canvas;
      return canvas;
    },
  } as unknown as Document;
  return { doc, getLastCanvas: () => lastCanvas };
}

describe("probeWebGL2Health", () => {
  it("reports unhealthy when getContext('webgl2') returns null", () => {
    const { doc, getLastCanvas } = makeFakeDoc(null);
    const res = probeWebGL2Health(doc);
    expect(res.healthy).toBe(false);
    expect(res.reason).toContain("unavailable");
    expect(getLastCanvas()).toEqual(expect.objectContaining({ width: 0, height: 0 }));
  });

  it("reports unhealthy when getContext('webgl2') throws", () => {
    const { doc } = makeFakeDoc(null, true);
    const res = probeWebGL2Health(doc);
    expect(res.healthy).toBe(false);
    expect(res.reason).toContain("threw");
  });

  it("rejects pre-lost WebGL2 contexts (macOS Safari VM regression) and releases probe canvas", () => {
    const loseContext = vi.fn();
    const { doc, getLastCanvas } = makeFakeDoc({
      RENDERER: 0x1f01,
      VERSION: 0x1f02,
      isContextLost: () => true,
      getParameter: () => null,
      getExtension: () => ({ loseContext }),
    });
    const res = probeWebGL2Health(doc);
    expect(res.healthy).toBe(false);
    expect(res.reason).toContain("already lost");
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(getLastCanvas()).toEqual(expect.objectContaining({ width: 0, height: 0 }));
  });

  it("rejects WebGL2 contexts returning null RENDERER and VERSION metadata", () => {
    const { doc } = makeFakeDoc({
      RENDERER: 0x1f01,
      VERSION: 0x1f02,
      isContextLost: () => false,
      getParameter: () => null,
      getExtension: () => null,
    });
    const res = probeWebGL2Health(doc);
    expect(res.healthy).toBe(false);
    expect(res.reason).toContain("no renderer or version metadata");
  });

  it("accepts healthy WebGL2 contexts and releases the probe context immediately", () => {
    const loseContext = vi.fn();
    const { doc, getLastCanvas } = makeFakeDoc({
      RENDERER: 0x1f01,
      VERSION: 0x1f02,
      isContextLost: () => false,
      getParameter: (param: number) => (param === 0x1f01 ? "ANGLE Metal" : "WebGL 2.0"),
      getExtension: (name: string) => (name === "WEBGL_lose_context" ? { loseContext } : null),
    });
    const res = probeWebGL2Health(doc);
    expect(res).toEqual({ healthy: true, reason: null });
    expect(loseContext).toHaveBeenCalledTimes(1);
    expect(getLastCanvas()).toEqual(expect.objectContaining({ width: 0, height: 0 }));
  });
});

describe("all five Pixi WebGL adapters respect pre-flight WebGL2 health probe", () => {
  const factories = [
    ["parallel", createPixiWebGLAdapter],
    ["circular", createCircularPixiWebGLAdapter],
    ["density", createDensityPixiWebGLAdapter],
    ["micro", createMicroPixiWebGLAdapter],
    ["dotplot", createDotplotPixiWebGLAdapter],
  ] as const;

  for (const [name, createAdapter] of factories) {
    it(`${name}: returns supported=false without invoking loadPixi when WebGL2 is pre-lost`, async () => {
      const loadPixi = vi.fn(async () => {
        throw new Error("loadPixi must not be called when pre-flight probe fails");
      });
      const adapter = createAdapter({
        loadPixi,
        probeWebGL2: () => ({
          healthy: false,
          reason: "WebGL2 context is already lost before initialization.",
        }),
      });
      const fakeHost = {
        ownerDocument: {},
      } as unknown as HTMLElement;
      const result = await adapter.init(fakeHost, { width: 400, height: 300 }, 1, {
        onContextLost: vi.fn(),
      });
      expect(result.supported).toBe(false);
      expect(result.activeBackend).toBeNull();
      expect(result.reason).toContain("already lost");
      expect(loadPixi).not.toHaveBeenCalled();
    });
  }
});
