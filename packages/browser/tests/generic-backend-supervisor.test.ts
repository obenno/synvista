import { describe, expect, it } from "vitest";
import { createBackendSupervisor } from "../src/backend-supervisor.js";
import type {
  BackendStatePort,
  CandidatePrepareContext,
  CandidateResourceHandle,
  InternalChartAdapters,
  RenderBackendPort,
  RenderSnapshot,
  RendererAdapter,
  RendererCallbacks,
  RendererInitResult,
  SurfaceMetrics,
} from "../src/renderer-types.js";
import type { ActiveBackend, BrowserDiagnostic } from "../src/types.js";
import { FakeDocument, FakeElement } from "./helpers/fake-dom.js";

/**
 * Second, non-parallel geometry and frame-state pair (dotplot-shaped) to prove
 * the renderer adapter and backend supervisor are genuinely view-neutral.
 */
interface MockDotPoint {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

interface MockDotGeometry {
  readonly status: "ready" | "suspended";
  readonly domainSpan: number;
  readonly points: readonly MockDotPoint[];
}

interface MockDotFrameState {
  readonly hoveredPointId: string | null;
  readonly brushKey: string | null;
  readonly generation: number;
}

interface MockDotAdapterControl {
  readonly adapter: RendererAdapter<MockDotGeometry, MockDotFrameState>;
  readonly rendered: Array<{ geometry: MockDotGeometry; state: MockDotFrameState }>;
  readonly resized: Array<{ width: number; height: number; dpr: number }>;
  readonly prepared: Array<CandidatePrepareContext<MockDotGeometry>>;
  initCount: number;
  disposed: boolean;
  failNextRender: string | null;
  onBeforeInit?: (() => Promise<void>) | undefined;
  onBeforeRender?:
    ((geometry: MockDotGeometry, state: MockDotFrameState) => Promise<void>) | undefined;
  onPrepare?:
    | ((ctx: CandidatePrepareContext<MockDotGeometry>) => Promise<CandidateResourceHandle | void>)
    | undefined;
  triggerContextLost: (reason?: string) => void;
}

function createMockDotAdapter(
  doc: FakeDocument,
  backendId: "pixi-webgl" | "canvas2d",
  options: {
    readonly failInitReason?: string;
    readonly emitContextLostDuringInit?: string;
  } = {},
): MockDotAdapterControl {
  let canvas: FakeElement | null = null;
  let callbacks: RendererCallbacks | null = null;
  const rendered: Array<{ geometry: MockDotGeometry; state: MockDotFrameState }> = [];
  const resized: Array<{ width: number; height: number; dpr: number }> = [];
  const prepared: Array<CandidatePrepareContext<MockDotGeometry>> = [];

  const ctrl: MockDotAdapterControl = {
    rendered,
    resized,
    prepared,
    initCount: 0,
    disposed: false,
    failNextRender: null,
    triggerContextLost(reason = "WEBGL_lose_context") {
      callbacks?.onContextLost(reason);
    },
    adapter: {
      backendId,
      async init(host, size, dpr, cbs): Promise<RendererInitResult> {
        ctrl.initCount++;
        callbacks = cbs;
        if (ctrl.onBeforeInit) {
          await ctrl.onBeforeInit();
        }
        if (options.emitContextLostDuringInit) {
          cbs.onContextLost(options.emitContextLostDuringInit);
          return { supported: true, activeBackend: backendId, reason: null };
        }
        if (options.failInitReason !== undefined) {
          return { supported: false, activeBackend: null, reason: options.failInitReason };
        }
        canvas = doc.createElement("canvas");
        canvas.width = Math.max(1, Math.round(size.width * dpr));
        canvas.height = Math.max(1, Math.round(size.height * dpr));
        (host as unknown as FakeElement).replaceChildren(canvas);
        return { supported: true, activeBackend: backendId, reason: null };
      },
      async prepare(ctx): Promise<CandidateResourceHandle | void> {
        prepared.push(ctx);
        if (ctrl.onPrepare) {
          return ctrl.onPrepare(ctx);
        }
        return undefined;
      },
      async render(geometry, state): Promise<void> {
        if (ctrl.onBeforeRender) {
          await ctrl.onBeforeRender(geometry, state);
        }
        if (ctrl.failNextRender !== null) {
          const msg = ctrl.failNextRender;
          ctrl.failNextRender = null;
          throw new Error(msg);
        }
        rendered.push({ geometry, state });
      },
      resize(width, height, dpr): void {
        resized.push({ width, height, dpr });
      },
      getCanvas(): HTMLCanvasElement | null {
        return ctrl.disposed ? null : (canvas as unknown as HTMLCanvasElement);
      },
      dispose(): void {
        ctrl.disposed = true;
        if (canvas) {
          canvas.remove();
          canvas = null;
        }
      },
    },
  };

  return ctrl;
}

interface MockHarnessState {
  disposed: boolean;
  generation: number;
  surface: SurfaceMetrics;
  geometry: MockDotGeometry;
  hoveredPointId: string | null;
  brushKey: string | null;
  activeBackend: ActiveBackend;
  bootDiagnostics: BrowserDiagnostic[];
  recoveryReasons: string[];
  recoveredBackends: ActiveBackend[];
  renderErrors: Array<{
    reason: string;
    diagnostics: readonly BrowserDiagnostic[];
    bumpGeneration: boolean;
  }>;
  unavailableCount: number;
  readonly port: BackendStatePort<MockDotGeometry, MockDotFrameState>;
}

function createMockStatePort(initial?: Partial<MockHarnessState>): MockHarnessState {
  const state: MockHarnessState = {
    disposed: false,
    generation: 1,
    surface: { width: 640, height: 480, dpr: 1 },
    geometry: {
      status: "ready",
      domainSpan: 10_000,
      points: [
        { id: "pt-1", x: 120, y: 240 },
        { id: "pt-2", x: 420, y: 310 },
      ],
    },
    hoveredPointId: null,
    brushKey: null,
    activeBackend: null,
    bootDiagnostics: [],
    recoveryReasons: [],
    recoveredBackends: [],
    renderErrors: [],
    unavailableCount: 0,
    ...initial,
    port: null as unknown as BackendStatePort<MockDotGeometry, MockDotFrameState>,
  };

  const port: BackendStatePort<MockDotGeometry, MockDotFrameState> = {
    readRenderSnapshot(): RenderSnapshot<MockDotGeometry, MockDotFrameState> {
      return {
        disposed: state.disposed,
        generation: state.generation,
        surface: state.surface,
        geometry: state.geometry,
        frameState: {
          hoveredPointId: state.hoveredPointId,
          brushKey: state.brushKey,
          generation: state.generation,
        },
      };
    },
    isCurrentGeneration(gen: number): boolean {
      return !state.disposed && gen === state.generation;
    },
    completeBoot(outcome) {
      state.activeBackend = outcome.activeBackend;
      state.bootDiagnostics.push(...outcome.diagnostics);
      return {
        shouldInitialRender: outcome.activeBackend !== null && state.geometry.status === "ready",
        generation: state.generation,
      };
    },
    beginRecovery(reason: string) {
      state.activeBackend = null;
      state.generation++;
      state.recoveryReasons.push(reason);
      return { disposed: state.disposed, surface: state.surface };
    },
    completeRecovery(activeBackend: ActiveBackend) {
      state.activeBackend = activeBackend;
      state.recoveredBackends.push(activeBackend);
    },
    enterRenderError(reason, priorDiagnostics, opts) {
      state.activeBackend = null;
      if (opts.bumpGeneration) {
        state.generation++;
      }
      state.renderErrors.push({
        reason,
        diagnostics: [...priorDiagnostics],
        bumpGeneration: opts.bumpGeneration,
      });
    },
    markRenderUnavailable() {
      state.unavailableCount++;
    },
  };

  (state as { port: BackendStatePort<MockDotGeometry, MockDotFrameState> }).port = port;
  return state;
}

describe("generic renderer adapter and backend supervisor seam", () => {
  it("initializes WebGL primary, resizes, prepares candidates, respects backendPreference='canvas', and disposes cleanly for non-parallel geometry", async () => {
    const doc = new FakeDocument();
    const slot = doc.createElement("div");
    const gl = createMockDotAdapter(doc, "pixi-webgl");
    const c2d = createMockDotAdapter(doc, "canvas2d");
    const harness = createMockStatePort();

    const supervisor: RenderBackendPort<MockDotGeometry> & {
      getCanvas(): HTMLCanvasElement | null;
    } = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slot as unknown as HTMLElement,
      createDefaultWebglAdapter: () => gl.adapter,
      createDefaultCanvasAdapter: () => c2d.adapter,
      statePort: harness.port,
      sameFrameState: (a, b) => a.brushKey === b.brushKey,
    });

    await supervisor.initialize();
    expect(harness.activeBackend).toBe("pixi-webgl");
    expect(gl.initCount).toBe(1);
    expect(c2d.initCount).toBe(0);
    expect(gl.rendered).toHaveLength(1);
    expect(gl.rendered[0]!.geometry.points).toHaveLength(2);
    expect(supervisor.getCanvas()).not.toBeNull();

    // Resize delegates to active adapter
    harness.surface = { width: 900, height: 600, dpr: 2 };
    supervisor.resize(harness.surface);
    expect(gl.resized).toEqual([{ width: 900, height: 600, dpr: 2 }]);

    // prepareCandidate passes generic geometry and returns release handle
    let released = false;
    gl.onPrepare = async () => ({
      release() {
        released = true;
      },
    });
    const nextGeom: MockDotGeometry = {
      status: "ready",
      domainSpan: 20_000,
      points: [{ id: "pt-3", x: 10, y: 20 }],
    };
    const handle = await supervisor.prepareCandidate({
      updateSeq: 2,
      datasetId: "dot-ds",
      revision: "r2",
      geometry: nextGeom,
    });
    expect(gl.prepared).toHaveLength(1);
    expect(gl.prepared[0]!.geometry).toBe(nextGeom);
    expect(gl.prepared[0]!.backend).toBe("pixi-webgl");
    expect(handle).not.toBeNull();
    handle?.release();
    expect(released).toBe(true);

    // Dispose is idempotent and clears canvas handle
    supervisor.dispose();
    supervisor.dispose();
    expect(gl.disposed).toBe(true);
    expect(supervisor.getCanvas()).toBeNull();

    // Explicit backendPreference: "canvas" skips WebGL entirely
    const slot2 = doc.createElement("div");
    const gl2 = createMockDotAdapter(doc, "pixi-webgl");
    const c2d2 = createMockDotAdapter(doc, "canvas2d");
    const harness2 = createMockStatePort();
    const sup2 = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "canvas",
      canvasSlot: slot2 as unknown as HTMLElement,
      createDefaultWebglAdapter: () => gl2.adapter,
      createDefaultCanvasAdapter: () => c2d2.adapter,
      statePort: harness2.port,
    });
    await sup2.initialize();
    expect(gl2.initCount).toBe(0);
    expect(c2d2.initCount).toBe(1);
    expect(harness2.activeBackend).toBe("canvas2d");
    expect(c2d2.rendered).toHaveLength(1);
    sup2.dispose();
  });

  it("latches permanent Canvas 2D fallback on WebGL init failure (including sync context loss during init) and respects injected factories", async () => {
    const doc = new FakeDocument();
    const slot = doc.createElement("div");
    const defaultGl = createMockDotAdapter(doc, "pixi-webgl");
    const failingGl = createMockDotAdapter(doc, "pixi-webgl", {
      failInitReason: "Mock WebGL2 unavailable",
    });
    const fallbackCanvas = createMockDotAdapter(doc, "canvas2d");
    const harness = createMockStatePort();

    const factories: InternalChartAdapters<MockDotGeometry, MockDotFrameState> = {
      createWebglAdapter: () => failingGl.adapter,
      createCanvasAdapter: () => fallbackCanvas.adapter,
    };

    const supervisor = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slot as unknown as HTMLElement,
      createDefaultWebglAdapter: () => defaultGl.adapter,
      createDefaultCanvasAdapter: () => createMockDotAdapter(doc, "canvas2d").adapter,
      factories,
      statePort: harness.port,
    });

    await supervisor.initialize();
    expect(defaultGl.initCount).toBe(0);
    expect(failingGl.initCount).toBe(1);
    expect(failingGl.disposed).toBe(true);
    expect(fallbackCanvas.initCount).toBe(1);
    expect(harness.activeBackend).toBe("canvas2d");
    expect(harness.bootDiagnostics.some((d) => d.code === "backend-init-failed")).toBe(true);
    expect(fallbackCanvas.rendered).toHaveLength(1);

    // Context lost during WebGL init also falls back cleanly and disposes the primary adapter
    const slot2 = doc.createElement("div");
    const lostDuringInitGl = createMockDotAdapter(doc, "pixi-webgl", {
      emitContextLostDuringInit: "Lost mid-init",
    });
    const fallbackCanvas2 = createMockDotAdapter(doc, "canvas2d");
    const harness2 = createMockStatePort();
    const sup2 = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slot2 as unknown as HTMLElement,
      createDefaultWebglAdapter: () => lostDuringInitGl.adapter,
      createDefaultCanvasAdapter: () => fallbackCanvas2.adapter,
      statePort: harness2.port,
    });
    await sup2.initialize();
    expect(lostDuringInitGl.disposed).toBe(true);
    expect(harness2.activeBackend).toBe("canvas2d");
    expect(harness2.recoveryReasons).toHaveLength(0);

    supervisor.dispose();
    sup2.dispose();
  });

  it("runs 8-step WEBGL_lose_context recovery convergence using custom sameFrameState and surface checks, then stays on Canvas 2D", async () => {
    const doc = new FakeDocument();
    const slot = doc.createElement("div");
    const gl = createMockDotAdapter(doc, "pixi-webgl");
    const c2d = createMockDotAdapter(doc, "canvas2d");
    const harness = createMockStatePort({ brushKey: "brush-0" });

    let recoveryRenderPass = 0;
    c2d.onBeforeRender = async () => {
      recoveryRenderPass++;
      // Pass 1: user drags brush during async recovery render without bumping generation
      if (recoveryRenderPass === 1) {
        harness.brushKey = "brush-1";
      }
      // Pass 2: viewport also resizes during async recovery render
      if (recoveryRenderPass === 2) {
        harness.surface = { width: 720, height: 500, dpr: 2 };
      }
      // Pass 3: stable -> converges
    };

    const supervisor = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slot as unknown as HTMLElement,
      createDefaultWebglAdapter: () => gl.adapter,
      createDefaultCanvasAdapter: () => c2d.adapter,
      statePort: harness.port,
      sameFrameState: (before, after) => before.brushKey === after.brushKey,
    });

    await supervisor.initialize();
    expect(harness.activeBackend).toBe("pixi-webgl");

    gl.triggerContextLost("WEBGL_lose_context simulated");
    await new Promise((r) => setTimeout(r, 15));

    expect(gl.disposed).toBe(true);
    expect(harness.recoveryReasons).toEqual(["WEBGL_lose_context simulated"]);
    expect(harness.recoveredBackends).toEqual(["canvas2d"]);
    expect(harness.activeBackend).toBe("canvas2d");
    // Took 3 passes to converge: initial brush-0, brush-1, and post-resize 720x500@2x
    expect(c2d.rendered).toHaveLength(3);
    expect(c2d.rendered[2]!.state.brushKey).toBe("brush-1");
    expect(c2d.resized).toEqual([{ width: 720, height: 500, dpr: 2 }]);

    // Bounded at 8 steps even if frameState mutates on every render
    const slotCap = doc.createElement("div");
    const glCap = createMockDotAdapter(doc, "pixi-webgl");
    const c2dCap = createMockDotAdapter(doc, "canvas2d");
    const harnessCap = createMockStatePort({ brushKey: "b0" });
    let tick = 0;
    c2dCap.onBeforeRender = async () => {
      tick++;
      harnessCap.brushKey = `b${tick}`;
    };
    const supCap = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slotCap as unknown as HTMLElement,
      createDefaultWebglAdapter: () => glCap.adapter,
      createDefaultCanvasAdapter: () => c2dCap.adapter,
      statePort: harnessCap.port,
      sameFrameState: (before, after) => before.brushKey === after.brushKey,
    });
    await supCap.initialize();
    glCap.triggerContextLost("thrash");
    await new Promise((r) => setTimeout(r, 15));
    expect(c2dCap.rendered).toHaveLength(8);
    expect(harnessCap.recoveredBackends).toEqual(["canvas2d"]);

    supervisor.dispose();
    supCap.dispose();
  });

  it("enforces generation fencing, releases stale candidate handles, handles suspended geometry, and isolates secondary Canvas failures", async () => {
    const doc = new FakeDocument();
    const slot = doc.createElement("div");
    const gl = createMockDotAdapter(doc, "pixi-webgl");
    const c2d = createMockDotAdapter(doc, "canvas2d");
    const harness = createMockStatePort();

    const supervisor = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slot as unknown as HTMLElement,
      createDefaultWebglAdapter: () => gl.adapter,
      createDefaultCanvasAdapter: () => c2d.adapter,
      statePort: harness.port,
    });

    await supervisor.initialize();
    expect(gl.rendered).toHaveLength(1);

    // 1. Stale generation is dropped before calling adapter.render
    harness.generation = 5;
    await supervisor.render(4);
    expect(gl.rendered).toHaveLength(1);

    // 2. Render throwing on a superseded generation is fenced and does NOT trigger context-loss recovery
    let releaseRender!: () => void;
    const renderGate = new Promise<void>((resolve) => {
      releaseRender = resolve;
    });
    gl.onBeforeRender = async () => {
      await renderGate;
    };
    gl.failNextRender = "Late error from stale generation";
    const staleRenderPromise = supervisor.render(5);
    harness.generation = 6; // supersede generation 5 before render rejects
    releaseRender();
    await staleRenderPromise;
    expect(harness.recoveryReasons).toHaveLength(0);
    expect(harness.activeBackend).toBe("pixi-webgl");
    gl.onBeforeRender = undefined;

    // 3. Stale prepareCandidate handle released automatically if supervisor disposes mid-prepare
    let releasePrepare!: () => void;
    const prepareGate = new Promise<void>((resolve) => {
      releasePrepare = resolve;
    });
    let staleHandleReleased = false;
    gl.onPrepare = async () => {
      await prepareGate;
      return {
        release() {
          staleHandleReleased = true;
        },
      };
    };
    const pendingPrepare = supervisor.prepareCandidate({
      updateSeq: 3,
      datasetId: "dot-ds",
      revision: "r3",
      geometry: harness.geometry,
    });
    supervisor.dispose();
    releasePrepare();
    expect(await pendingPrepare).toBeNull();
    expect(staleHandleReleased).toBe(true);

    // 4. Suspended geometry ignores render errors without entering context-loss recovery
    const slotSusp = doc.createElement("div");
    const glSusp = createMockDotAdapter(doc, "pixi-webgl");
    const harnessSusp = createMockStatePort({
      geometry: { status: "suspended", domainSpan: 0, points: [] },
    });
    const supSusp = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slotSusp as unknown as HTMLElement,
      createDefaultWebglAdapter: () => glSusp.adapter,
      createDefaultCanvasAdapter: () => createMockDotAdapter(doc, "canvas2d").adapter,
      statePort: harnessSusp.port,
    });
    await supSusp.initialize();
    glSusp.failNextRender = "Ignored while suspended";
    await supSusp.render(harnessSusp.generation);
    expect(harnessSusp.recoveryReasons).toHaveLength(0);
    expect(harnessSusp.renderErrors).toHaveLength(0);
    supSusp.dispose();

    // 5. Secondary Canvas failure during recovery enters render-error without retry loop
    const slotFail = doc.createElement("div");
    const glFail = createMockDotAdapter(doc, "pixi-webgl");
    let canvasInitAttempts = 0;
    const harnessFail = createMockStatePort();
    const supFail = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slotFail as unknown as HTMLElement,
      createDefaultWebglAdapter: () => glFail.adapter,
      createDefaultCanvasAdapter: () => {
        canvasInitAttempts++;
        return createMockDotAdapter(doc, "canvas2d", {
          failInitReason: "Canvas 2D unavailable on recovery",
        }).adapter;
      },
      statePort: harnessFail.port,
    });
    await supFail.initialize();
    glFail.triggerContextLost("GPU lost");
    await new Promise((r) => setTimeout(r, 15));
    expect(canvasInitAttempts).toBe(1);
    expect(harnessFail.renderErrors).toHaveLength(1);
    expect(harnessFail.renderErrors[0]!.bumpGeneration).toBe(false);
    expect(
      harnessFail.renderErrors[0]!.diagnostics.some((d) => d.code === "fallback-init-failed"),
    ).toBe(true);
    // Subsequent render reports unavailable instead of retrying backend init
    await supFail.render(harnessFail.generation);
    expect(harnessFail.unavailableCount).toBe(1);
    expect(canvasInitAttempts).toBe(1);
    supFail.dispose();

    // 6. Canvas runtime render failure after already latched on Canvas enters render-error with bumpGeneration: true
    const slotCanvasFail = doc.createElement("div");
    const c2dRuntimeFail = createMockDotAdapter(doc, "canvas2d");
    const harnessCanvasFail = createMockStatePort();
    const supCanvasFail = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "canvas",
      canvasSlot: slotCanvasFail as unknown as HTMLElement,
      createDefaultWebglAdapter: () => createMockDotAdapter(doc, "pixi-webgl").adapter,
      createDefaultCanvasAdapter: () => c2dRuntimeFail.adapter,
      statePort: harnessCanvasFail.port,
    });
    await supCanvasFail.initialize();
    c2dRuntimeFail.failNextRender = "Canvas draw threw";
    await supCanvasFail.render(harnessCanvasFail.generation);
    expect(harnessCanvasFail.renderErrors).toHaveLength(1);
    expect(harnessCanvasFail.renderErrors[0]!.bumpGeneration).toBe(true);
    expect(c2dRuntimeFail.disposed).toBe(true);
    supCanvasFail.dispose();

    // 7. Canvas recovery render throwing emits fallback-render-failed and disposes recovery adapter
    const slotRecRenderFail = doc.createElement("div");
    const glRecRenderFail = createMockDotAdapter(doc, "pixi-webgl");
    const c2dRecRenderFail = createMockDotAdapter(doc, "canvas2d");
    c2dRecRenderFail.failNextRender = "Canvas recovery paint failed";
    const harnessRecRenderFail = createMockStatePort();
    const supRecRenderFail = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slotRecRenderFail as unknown as HTMLElement,
      createDefaultWebglAdapter: () => glRecRenderFail.adapter,
      createDefaultCanvasAdapter: () => c2dRecRenderFail.adapter,
      statePort: harnessRecRenderFail.port,
    });
    await supRecRenderFail.initialize();
    glRecRenderFail.triggerContextLost("GPU reset");
    await new Promise((r) => setTimeout(r, 15));
    expect(c2dRecRenderFail.disposed).toBe(true);
    expect(harnessRecRenderFail.renderErrors).toHaveLength(1);
    expect(
      harnessRecRenderFail.renderErrors[0]!.diagnostics.some(
        (d) => d.code === "fallback-render-failed",
      ),
    ).toBe(true);
    supRecRenderFail.dispose();

    // 8. Custom isSuspendedGeometry predicate overrides default status check
    const slotCustomSusp = doc.createElement("div");
    const glCustomSusp = createMockDotAdapter(doc, "pixi-webgl");
    const harnessCustomSusp = createMockStatePort({
      geometry: { status: "ready", domainSpan: 0, points: [] },
    });
    const supCustomSusp = createBackendSupervisor<MockDotGeometry, MockDotFrameState>({
      requestedBackend: "auto",
      canvasSlot: slotCustomSusp as unknown as HTMLElement,
      createDefaultWebglAdapter: () => glCustomSusp.adapter,
      createDefaultCanvasAdapter: () => createMockDotAdapter(doc, "canvas2d").adapter,
      statePort: harnessCustomSusp.port,
      isSuspendedGeometry: (geom) => geom.domainSpan <= 0,
    });
    await supCustomSusp.initialize();
    glCustomSusp.failNextRender = "Ignored via custom isSuspendedGeometry";
    await supCustomSusp.render(harnessCustomSusp.generation);
    expect(harnessCustomSusp.recoveryReasons).toHaveLength(0);
    expect(harnessCustomSusp.renderErrors).toHaveLength(0);
    supCustomSusp.dispose();
  });
});
