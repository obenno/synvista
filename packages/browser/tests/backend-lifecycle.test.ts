import { describe, expect, it } from "vitest";
import {
  layoutDensity,
  layoutDotplot,
  layoutMicro,
  prepareDataset,
  schemaVersion,
  type DensityGeometry,
  type MicroGeometry,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import { createCircularPixiWebGLAdapter } from "../src/backends/circular-pixi-webgl.js";
import { createDensityPixiWebGLAdapter } from "../src/backends/density-pixi-webgl.js";
import { createDotplotCanvas2DAdapter } from "../src/backends/dotplot-canvas2d.js";
import { createDotplotPixiWebGLAdapter } from "../src/backends/dotplot-pixi-webgl.js";
import { createMicroCanvas2DAdapter } from "../src/backends/micro-canvas2d.js";
import { createMicroPixiWebGLAdapter } from "../src/backends/micro-pixi-webgl.js";
import { createPixiWebGLAdapter } from "../src/backends/pixi-webgl.js";
import type { DensityRenderFrameState } from "../src/density-types.js";
import { DEFAULT_DENSITY_COLORS } from "../src/density-validation.js";
import {
  buildFilteredCacheFromGeometry,
  projectDotplotScene,
  type DotplotRenderFrameState,
} from "../src/dotplot-spatial.js";
import { DEFAULT_DOTPLOT_COLORS } from "../src/dotplot-types.js";
import { DEFAULT_MICRO_CHART_COLORS, type MicroRenderFrameState } from "../src/micro-types.js";
import { FakeDocument } from "./helpers/fake-dom.js";

function makeMinimalDataset(): SyntenyDataset {
  return {
    schemaVersion,
    datasetId: "backend-lifecycle-test",
    revision: "r1",
    coordinateSystem: "zero-based-half-open",
    comparison: {
      query: { assemblyId: "aq", annotationSetId: "annq", sequenceIds: ["Q1"] },
      subject: { assemblyId: "as", annotationSetId: "anns", sequenceIds: ["S1"] },
    },
    assemblies: [
      { id: "aq", accession: null },
      { id: "as", accession: null },
    ],
    sequences: [
      { assemblyId: "aq", id: "Q1", label: "Q1", length: 10000 },
      { assemblyId: "as", id: "S1", label: "S1", length: 10000 },
    ],
    annotationSets: [
      { id: "annq", assemblyId: "aq", version: null },
      { id: "anns", assemblyId: "as", version: null },
    ],
    features: [
      {
        annotationSetId: "annq",
        id: "qf1",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 3000,
        kind: "gene",
        strand: "forward",
      },
      {
        annotationSetId: "anns",
        id: "sf1",
        sequence: { assemblyId: "as", sequenceId: "S1" },
        start: 1000,
        end: 3000,
        kind: "gene",
        strand: "forward",
      },
    ],
    anchorPairs: [
      {
        id: "p1",
        query: { annotationSetId: "annq", featureId: "qf1" },
        subject: { annotationSetId: "anns", featureId: "sf1" },
      },
    ],
    observations: [],
    blocks: [],
    memberships: [],
    sources: [
      {
        id: "src1",
        kind: "synthetic",
        label: "Test",
        uri: null,
        sha256: null,
        producer: { name: null, version: null },
      },
    ],
    sourceGroups: [],
    sourceMappings: [],
    scoreDefinitions: [],
    provenance: { sourceIds: ["src1"], transformations: [] },
  };
}

interface MockPixiRecorder {
  readonly rendererDestroyCalls: unknown[];
  readonly graphicsDestroyCalls: unknown[];
  readonly stageDestroyCalls: unknown[];
  readonly canvases: HTMLCanvasElement[];
  readonly rendererInstances: number;
  readonly mod: Record<string, unknown>;
}

function createMockPixiModule(
  doc: FakeDocument,
  opts?: {
    readonly webGLVersion?: number;
    readonly uint32Indices?: boolean;
    readonly isContextLost?: boolean;
    readonly initPromise?: () => Promise<void>;
  },
): MockPixiRecorder {
  const rendererDestroyCalls: unknown[] = [];
  const graphicsDestroyCalls: unknown[] = [];
  const stageDestroyCalls: unknown[] = [];
  const canvases: HTMLCanvasElement[] = [];
  let rendererInstances = 0;

  class MockGraphics {
    rect() {
      return this;
    }
    circle() {
      return this;
    }
    moveTo() {
      return this;
    }
    lineTo() {
      return this;
    }
    fill() {
      return this;
    }
    stroke() {
      return this;
    }
    destroy(options?: unknown) {
      graphicsDestroyCalls.push(options);
    }
  }

  class MockContainer {
    children: unknown[] = [];
    addChild(...items: unknown[]) {
      this.children.push(...items);
    }
    removeChildren() {
      const copy = [...this.children];
      this.children = [];
      return copy;
    }
    destroy(options?: unknown) {
      stageDestroyCalls.push(options);
    }
  }

  class MockGeometry {
    destroy() {}
  }

  class MockMesh {
    position = { set() {} };
    tint = 0xffffff;
    alpha = 1;
    destroy() {}
  }

  class MockWebGLRenderer {
    canvas = doc.createElement("canvas") as unknown as HTMLCanvasElement;
    background = { color: 0xffffff, alpha: 1 };
    context = {
      webGLVersion: opts?.webGLVersion ?? 2,
      isLost: opts?.isContextLost ?? false,
      supports: { uint32Indices: opts?.uint32Indices ?? true },
    };
    gl = {
      isContextLost: () => opts?.isContextLost ?? false,
    };

    constructor() {
      rendererInstances++;
      canvases.push(this.canvas);
    }

    async init(initOpts?: { width?: number; height?: number; resolution?: number }) {
      const w = initOpts?.width ?? 300;
      const h = initOpts?.height ?? 150;
      const res = initOpts?.resolution ?? 1;
      this.canvas.width = Math.max(1, Math.round(w * res));
      this.canvas.height = Math.max(1, Math.round(h * res));
      if (opts?.initPromise) {
        await opts.initPromise();
      }
    }
    render() {}
    resize() {}
    destroy(options?: unknown) {
      rendererDestroyCalls.push(options);
    }
  }

  return {
    rendererDestroyCalls,
    graphicsDestroyCalls,
    stageDestroyCalls,
    canvases,
    get rendererInstances() {
      return rendererInstances;
    },
    mod: {
      WebGLRenderer: MockWebGLRenderer,
      Container: MockContainer,
      Graphics: MockGraphics,
      Geometry: MockGeometry,
      MeshGeometry: MockGeometry,
      Mesh: MockMesh,
      Texture: { WHITE: {} },
    },
  };
}

function makeGeometries(): {
  readonly density: DensityGeometry;
  readonly micro: MicroGeometry;
  readonly dotplotScene: ReturnType<typeof projectDotplotScene>;
} {
  const prep = prepareDataset(makeMinimalDataset());
  if (!prep.ok) throw new Error("prepare failed");
  const d = layoutDensity(prep.value, { width: 400, height: 120 });
  if (!d.ok) throw new Error("density failed");
  const m = layoutMicro(prep.value, {
    width: 400,
    height: 240,
    queryRegion: { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 10000 },
  });
  if (!m.ok) throw new Error("micro failed");
  const dp = layoutDotplot(prep.value, { width: 400, height: 400 });
  if (!dp.ok) throw new Error("dotplot failed");
  const cache = buildFilteredCacheFromGeometry(dp.value);
  return {
    density: d.value,
    micro: m.value,
    dotplotScene: projectDotplotScene({
      cache,
      sceneKey: 1,
      width: 400,
      height: 400,
      paddingTop: 10,
      paddingRight: 10,
      paddingBottom: 50,
      paddingLeft: 50,
      pointRadius: 3,
      opacity: 0.9,
      xDomain: dp.value.xDomain,
      yDomain: dp.value.yDomain,
    }),
  };
}

const noopCallbacks = { onContextLost: () => {} };

describe("Renderer backend lifecycle & PixiJS resource hygiene (HV-1, HV-2, HV-3)", () => {
  it("HV-1: micro-pixi-webgl always passes { removeView: true } to renderer.destroy, never boolean true", async () => {
    const doc = new FakeDocument();
    const host = doc.createElement("div") as unknown as HTMLElement;

    // 1. Normal init + dispose
    const rec1 = createMockPixiModule(doc);
    const adapter1 = createMicroPixiWebGLAdapter({ loadPixi: async () => rec1.mod as never });
    const res1 = await adapter1.init(host, { width: 400, height: 240 }, 1, noopCallbacks);
    expect(res1.supported).toBe(true);
    adapter1.dispose();
    expect(rec1.rendererDestroyCalls).toEqual([{ removeView: true }]);

    // 2. WebGL1 unsupported init failure
    const rec2 = createMockPixiModule(doc, { webGLVersion: 1 });
    const adapter2 = createMicroPixiWebGLAdapter({ loadPixi: async () => rec2.mod as never });
    const res2 = await adapter2.init(host, { width: 400, height: 240 }, 1, noopCallbacks);
    expect(res2.supported).toBe(false);
    expect(rec2.rendererDestroyCalls).toEqual([{ removeView: true }]);
  });

  it("HV-2: density-pixi-webgl and dotplot-pixi-webgl pass { children: true, context: true } when destroying Graphics and stage", async () => {
    const doc = new FakeDocument();
    const { density, dotplotScene } = makeGeometries();

    // Density adapter
    const dHost = doc.createElement("div") as unknown as HTMLElement;
    const dRec = createMockPixiModule(doc);
    const dAdapter = createDensityPixiWebGLAdapter({ loadPixi: async () => dRec.mod as never });
    const dInit = await dAdapter.init(dHost, { width: 400, height: 120 }, 1, noopCallbacks);
    expect(dInit.supported).toBe(true);
    const dState: DensityRenderFrameState = {
      hoveredBinIndex: 0,
      brushWindow: {
        side: "query",
        sequence: { assemblyId: "aq", sequenceId: "Q1" },
        start: 1000,
        end: 5000,
      },
      style: { colors: DEFAULT_DENSITY_COLORS, brushOpacity: 0.25 },
      generation: 1,
    };
    await dAdapter.render(density, dState);
    await dAdapter.render(density, { ...dState, hoveredBinIndex: 1, generation: 2 });
    dAdapter.dispose();
    expect(dRec.graphicsDestroyCalls.length).toBeGreaterThan(0);
    for (const arg of dRec.graphicsDestroyCalls) {
      expect(arg).toEqual({ children: true, context: true });
    }
    expect(dRec.stageDestroyCalls.length).toBeGreaterThan(0);
    for (const arg of dRec.stageDestroyCalls) {
      expect(arg).toEqual({ children: true, context: true });
    }

    // Dotplot adapter
    const dpHost = doc.createElement("div") as unknown as HTMLElement;
    const dpRec = createMockPixiModule(doc);
    const dpAdapter = createDotplotPixiWebGLAdapter({ loadPixi: async () => dpRec.mod as never });
    const dpInit = await dpAdapter.init(dpHost, { width: 400, height: 400 }, 1, noopCallbacks);
    expect(dpInit.supported).toBe(true);
    const dpState: DotplotRenderFrameState = {
      hoveredVisibleIndex: 0,
      style: { colors: DEFAULT_DOTPLOT_COLORS, opacity: 0.9, pointRadius: 3, hitTolerance: 8 },
      generation: 1,
      viewportKey: "0:10000|0:10000",
    };
    await dpAdapter.render(dotplotScene, dpState);
    await dpAdapter.render(dotplotScene, { ...dpState, hoveredVisibleIndex: -1, generation: 2 });
    dpAdapter.dispose();
    expect(dpRec.graphicsDestroyCalls.length).toBeGreaterThan(0);
    for (const arg of dpRec.graphicsDestroyCalls) {
      expect(arg).toEqual({ children: true, context: true });
    }
    expect(dpRec.stageDestroyCalls.length).toBeGreaterThan(0);
    for (const arg of dpRec.stageDestroyCalls) {
      expect(arg).toEqual({ children: true, context: true });
    }
  });

  it("HV-3: micro-pixi-webgl handles mid-init disposal and failed r.init() without leaking renderer or canvas", async () => {
    const doc = new FakeDocument();

    // 0. Disposed before loadPixi resolves
    const host0 = doc.createElement("div");
    let resolveLoad!: (mod: unknown) => void;
    const rec0 = createMockPixiModule(doc);
    const adapter0 = createMicroPixiWebGLAdapter({
      loadPixi: () =>
        new Promise((res) => {
          resolveLoad = res;
        }) as never,
    });
    const initPromise0 = adapter0.init(
      host0 as unknown as HTMLElement,
      { width: 400, height: 240 },
      1,
      noopCallbacks,
    );
    adapter0.dispose();
    resolveLoad(rec0.mod);
    const res0 = await initPromise0;
    expect(res0.supported).toBe(false);
    expect(rec0.rendererInstances).toBe(0);
    expect(host0.children).toHaveLength(0);

    // 1. Disposed while r.init() is pending
    const host1 = doc.createElement("div");
    let resolveInit!: () => void;
    const rec1 = createMockPixiModule(doc, {
      initPromise: () =>
        new Promise<void>((res) => {
          resolveInit = res;
        }),
    });
    const adapter1 = createMicroPixiWebGLAdapter({ loadPixi: async () => rec1.mod as never });
    const initPromise1 = adapter1.init(
      host1 as unknown as HTMLElement,
      { width: 400, height: 240 },
      1,
      noopCallbacks,
    );
    await Promise.resolve();
    await Promise.resolve();
    adapter1.dispose();
    resolveInit();
    const res1 = await initPromise1;
    expect(res1.supported).toBe(false);
    expect(rec1.rendererDestroyCalls).toEqual([{ removeView: true }]);
    expect(host1.children).toHaveLength(0);

    // 2. r.init() throws -> destroys pending renderer
    const host2 = doc.createElement("div");
    const rec2 = createMockPixiModule(doc, {
      initPromise: async () => {
        throw new Error("WebGL init boom");
      },
    });
    const adapter2 = createMicroPixiWebGLAdapter({ loadPixi: async () => rec2.mod as never });
    const res2 = await adapter2.init(
      host2 as unknown as HTMLElement,
      { width: 400, height: 240 },
      1,
      noopCallbacks,
    );
    expect(res2.supported).toBe(false);
    expect(rec2.rendererDestroyCalls).toEqual([{ removeView: true }]);
    expect(host2.children).toHaveLength(0);
  });

  it("HV-3: dotplot-pixi-webgl cleans up on failed r.init(), rejects immediate context loss, and no-ops render() when disposed", async () => {
    const doc = new FakeDocument();
    const { dotplotScene } = makeGeometries();
    const dpState: DotplotRenderFrameState = {
      hoveredVisibleIndex: -1,
      style: { colors: DEFAULT_DOTPLOT_COLORS, opacity: 0.9, pointRadius: 3, hitTolerance: 8 },
      generation: 1,
      viewportKey: "0:10000|0:10000",
    };

    // 1. r.init() throws
    const host1 = doc.createElement("div");
    const rec1 = createMockPixiModule(doc, {
      initPromise: async () => {
        throw new Error("dotplot init fail");
      },
    });
    const adapter1 = createDotplotPixiWebGLAdapter({ loadPixi: async () => rec1.mod as never });
    const res1 = await adapter1.init(
      host1 as unknown as HTMLElement,
      { width: 400, height: 400 },
      1,
      noopCallbacks,
    );
    expect(res1.supported).toBe(false);
    expect(rec1.rendererDestroyCalls).toEqual([{ removeView: true }]);

    // 2. Immediate isContextLost() after r.init()
    const host2 = doc.createElement("div");
    const rec2 = createMockPixiModule(doc, { isContextLost: true });
    const adapter2 = createDotplotPixiWebGLAdapter({ loadPixi: async () => rec2.mod as never });
    const res2 = await adapter2.init(
      host2 as unknown as HTMLElement,
      { width: 400, height: 400 },
      1,
      noopCallbacks,
    );
    expect(res2.supported).toBe(false);
    expect(rec2.rendererDestroyCalls).toEqual([{ removeView: true }]);
    expect(host2.children).toHaveLength(0);

    // 3. render() after dispose() is a clean no-op
    const host3 = doc.createElement("div");
    const rec3 = createMockPixiModule(doc);
    const adapter3 = createDotplotPixiWebGLAdapter({ loadPixi: async () => rec3.mod as never });
    await adapter3.init(
      host3 as unknown as HTMLElement,
      { width: 400, height: 400 },
      1,
      noopCallbacks,
    );
    adapter3.dispose();
    await expect(adapter3.render(dotplotScene, dpState)).resolves.toBeUndefined();
  });

  it("HV-3: micro/dotplot WebGL & Canvas2D adapters replace stale host children, zero Canvas2D dimensions on dispose, and no-op disposed render", async () => {
    const doc = new FakeDocument();
    const { dotplotScene } = makeGeometries();
    const dpState: DotplotRenderFrameState = {
      hoveredVisibleIndex: -1,
      style: { colors: DEFAULT_DOTPLOT_COLORS, opacity: 0.9, pointRadius: 3, hitTolerance: 8 },
      generation: 1,
      viewportKey: "0:10000|0:10000",
    };

    // micro-pixi-webgl replaces stale child
    const h1 = doc.createElement("div");
    h1.appendChild(doc.createElement("canvas"));
    const mRec = createMockPixiModule(doc);
    const mWebgl = createMicroPixiWebGLAdapter({ loadPixi: async () => mRec.mod as never });
    await mWebgl.init(h1 as unknown as HTMLElement, { width: 300, height: 200 }, 1, noopCallbacks);
    expect(h1.children).toHaveLength(1);
    mWebgl.dispose();

    // dotplot-pixi-webgl replaces stale child
    const h2 = doc.createElement("div");
    h2.appendChild(doc.createElement("canvas"));
    const dpRec = createMockPixiModule(doc);
    const dpWebgl = createDotplotPixiWebGLAdapter({ loadPixi: async () => dpRec.mod as never });
    await dpWebgl.init(h2 as unknown as HTMLElement, { width: 300, height: 300 }, 1, noopCallbacks);
    expect(h2.children).toHaveLength(1);
    dpWebgl.dispose();

    // micro-canvas2d replaces stale child and zeroes canvas width/height on dispose
    const h3 = doc.createElement("div");
    h3.appendChild(doc.createElement("canvas"));
    const mC2d = createMicroCanvas2DAdapter();
    await mC2d.init(h3 as unknown as HTMLElement, { width: 300, height: 200 }, 2, noopCallbacks);
    expect(h3.children).toHaveLength(1);
    const mCanvas = mC2d.getCanvas()!;
    expect(mCanvas.width).toBe(600);
    expect(mCanvas.height).toBe(400);
    mC2d.dispose();
    expect(mCanvas.width).toBe(0);
    expect(mCanvas.height).toBe(0);

    // dotplot-canvas2d replaces stale child, zeroes dimensions on dispose, and no-ops render() when disposed
    const h4 = doc.createElement("div");
    h4.appendChild(doc.createElement("canvas"));
    const dpC2d = createDotplotCanvas2DAdapter();
    await dpC2d.init(h4 as unknown as HTMLElement, { width: 300, height: 300 }, 2, noopCallbacks);
    expect(h4.children).toHaveLength(1);
    const dpCanvas = dpC2d.getCanvas()!;
    expect(dpCanvas.width).toBe(600);
    expect(dpCanvas.height).toBe(600);
    dpC2d.dispose();
    expect(dpCanvas.width).toBe(0);
    expect(dpCanvas.height).toBe(0);
    await expect(dpC2d.render(dotplotScene, dpState)).resolves.toBeUndefined();
  });

  it("S1: empty-overlay paths in density-pixi-webgl and micro-pixi-webgl destroy unused Graphics with { context: true }", async () => {
    const doc = new FakeDocument();
    const { density, micro } = makeGeometries();

    // 1. density-pixi-webgl with no hover and no brush -> unused overlay Graphics destroyed with { context: true }
    const dHost = doc.createElement("div") as unknown as HTMLElement;
    const dRec = createMockPixiModule(doc);
    const dAdapter = createDensityPixiWebGLAdapter({ loadPixi: async () => dRec.mod as never });
    const dInit = await dAdapter.init(dHost, { width: 400, height: 120 }, 1, noopCallbacks);
    expect(dInit.supported).toBe(true);
    await dAdapter.render(density, {
      hoveredBinIndex: null,
      brushWindow: null,
      style: { colors: DEFAULT_DENSITY_COLORS, brushOpacity: 0.25 },
      generation: 1,
    });
    expect(dRec.graphicsDestroyCalls).toContainEqual({ context: true });
    for (const arg of dRec.graphicsDestroyCalls) {
      expect(arg).toMatchObject({ context: true });
    }
    dAdapter.dispose();

    // 2. micro-pixi-webgl with no highlights, no focused/unknown features, no dashed/subpixel ribbons
    const mHost = doc.createElement("div") as unknown as HTMLElement;
    const mRec = createMockPixiModule(doc);
    const mAdapter = createMicroPixiWebGLAdapter({ loadPixi: async () => mRec.mod as never });
    const mInit = await mAdapter.init(mHost, { width: 400, height: 240 }, 1, noopCallbacks);
    expect(mInit.supported).toBe(true);
    const mState: MicroRenderFrameState = {
      hoveredFeature: null,
      selectedFeature: null,
      focusedFeature: null,
      hoveredPairId: null,
      selectedPairId: null,
      zoom: { scale: 1, translateX: 0, minScale: 1, maxScale: 10 },
      style: {
        colors: DEFAULT_MICRO_CHART_COLORS,
        opacity: 0.65,
        hitTolerance: 6,
        subpixelOutlineWidth: 1,
      },
      generation: 1,
    };
    await mAdapter.render(micro, mState);
    // Unused ribbonStrokeGraphics, unknownFeatureOutline, focusedFeatureOutline, and highlight Graphics must all pass { context: true }
    expect(mRec.graphicsDestroyCalls.length).toBeGreaterThanOrEqual(4);
    for (const arg of mRec.graphicsDestroyCalls) {
      expect(arg).toMatchObject({ context: true });
    }
    mAdapter.dispose();
  });

  it("S3: all five pixi-webgl adapters zero canvas dimensions on dispose() and aborted post-init teardowns", async () => {
    const doc = new FakeDocument();
    const factories = [
      {
        name: "pixi-webgl",
        create: (loadPixi: () => Promise<never>) => createPixiWebGLAdapter({ loadPixi }),
      },
      {
        name: "circular-pixi-webgl",
        create: (loadPixi: () => Promise<never>) => createCircularPixiWebGLAdapter({ loadPixi }),
      },
      {
        name: "density-pixi-webgl",
        create: (loadPixi: () => Promise<never>) => createDensityPixiWebGLAdapter({ loadPixi }),
      },
      {
        name: "dotplot-pixi-webgl",
        create: (loadPixi: () => Promise<never>) => createDotplotPixiWebGLAdapter({ loadPixi }),
      },
      {
        name: "micro-pixi-webgl",
        create: (loadPixi: () => Promise<never>) => createMicroPixiWebGLAdapter({ loadPixi }),
      },
    ];

    for (const entry of factories) {
      // 1. Successful init -> dispose() zeros canvas backing store
      const hostOk = doc.createElement("div") as unknown as HTMLElement;
      const recOk = createMockPixiModule(doc);
      const adapterOk = entry.create(async () => recOk.mod as never);
      const initOk = await adapterOk.init(hostOk, { width: 320, height: 200 }, 2, noopCallbacks);
      expect(initOk.supported, `${entry.name} init`).toBe(true);
      const canvasOk = adapterOk.getCanvas()!;
      expect(canvasOk.width, `${entry.name} init width`).toBeGreaterThan(0);
      expect(canvasOk.height, `${entry.name} init height`).toBeGreaterThan(0);
      adapterOk.dispose();
      expect(canvasOk.width, `${entry.name} dispose width`).toBe(0);
      expect(canvasOk.height, `${entry.name} dispose height`).toBe(0);

      // 2. Post-init WebGL1 rejection -> early teardown zeros canvas backing store
      const hostWebgl1 = doc.createElement("div") as unknown as HTMLElement;
      const recWebgl1 = createMockPixiModule(doc, { webGLVersion: 1 });
      const adapterWebgl1 = entry.create(async () => recWebgl1.mod as never);
      const initWebgl1 = await adapterWebgl1.init(
        hostWebgl1,
        { width: 320, height: 200 },
        2,
        noopCallbacks,
      );
      expect(initWebgl1.supported, `${entry.name} webgl1 rejected`).toBe(false);
      expect(recWebgl1.canvases).toHaveLength(1);
      expect(recWebgl1.canvases[0]!.width, `${entry.name} webgl1 teardown width`).toBe(0);
      expect(recWebgl1.canvases[0]!.height, `${entry.name} webgl1 teardown height`).toBe(0);

      // 3. Mid-init disposal while r.init() is pending -> early teardown zeros canvas backing store
      const hostAbort = doc.createElement("div") as unknown as HTMLElement;
      let resolveInit!: () => void;
      const recAbort = createMockPixiModule(doc, {
        initPromise: () =>
          new Promise<void>((resolve) => {
            resolveInit = resolve;
          }),
      });
      const adapterAbort = entry.create(async () => recAbort.mod as never);
      const pendingInit = adapterAbort.init(
        hostAbort,
        { width: 320, height: 200 },
        2,
        noopCallbacks,
      );
      await Promise.resolve();
      await Promise.resolve();
      adapterAbort.dispose();
      resolveInit();
      const initAbort = await pendingInit;
      expect(initAbort.supported, `${entry.name} aborted init`).toBe(false);
      expect(recAbort.canvases).toHaveLength(1);
      expect(recAbort.canvases[0]!.width, `${entry.name} aborted teardown width`).toBe(0);
      expect(recAbort.canvases[0]!.height, `${entry.name} aborted teardown height`).toBe(0);
    }
  });
});
