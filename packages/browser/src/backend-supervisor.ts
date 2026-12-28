import type { ParallelGeometry } from "@axonflux/synvista-core";
import type {
  BackendStatePort,
  CandidateResourceHandle,
  InternalChartAdapters,
  RenderBackendPort,
  RenderFrameState,
  RendererAdapter,
  SurfaceMetrics,
} from "./renderer-types.js";
import type { ActiveBackend, BackendPreference, BrowserDiagnostic } from "./types.js";
import { makeDiagnostic, sameSurfaceMetrics } from "./validation.js";

export interface BackendSupervisorConfig<
  TGeometry = ParallelGeometry,
  TFrameState = RenderFrameState,
> {
  readonly requestedBackend: BackendPreference;
  readonly canvasSlot: HTMLElement;
  readonly createDefaultWebglAdapter: () => RendererAdapter<TGeometry, TFrameState>;
  readonly createDefaultCanvasAdapter: () => RendererAdapter<TGeometry, TFrameState>;
  readonly factories?: InternalChartAdapters<TGeometry, TFrameState> | undefined;
  readonly statePort: BackendStatePort<TGeometry, TFrameState>;
  readonly isSuspendedGeometry?: ((geometry: TGeometry) => boolean) | undefined;
  readonly sameFrameState?: ((before: TFrameState, after: TFrameState) => boolean) | undefined;
}

export interface BackendRecoverySupervisor<
  TGeometry = ParallelGeometry,
> extends RenderBackendPort<TGeometry> {
  getCanvas(): HTMLCanvasElement | null;
}

function defaultIsSuspendedGeometry(geometry: unknown): boolean {
  return (
    typeof geometry === "object" &&
    geometry !== null &&
    (geometry as { readonly status?: unknown }).status === "suspended"
  );
}

/**
 * Owns the active `RendererAdapter` lifecycle, WebGL-to-Canvas-2D permanent fallback latch,
 * proactive `webglcontextlost` recovery with 8-step convergence, and generation-fenced rendering.
 */
export function createBackendSupervisor<
  TGeometry = ParallelGeometry,
  TFrameState = RenderFrameState,
>(config: BackendSupervisorConfig<TGeometry, TFrameState>): BackendRecoverySupervisor<TGeometry> {
  const {
    requestedBackend,
    canvasSlot,
    createDefaultWebglAdapter,
    createDefaultCanvasAdapter,
    factories,
    statePort,
  } = config;
  const isSuspendedGeometry = config.isSuspendedGeometry ?? defaultIsSuspendedGeometry;
  const sameFrameState = config.sameFrameState ?? (() => true);

  let adapter: RendererAdapter<TGeometry, TFrameState> | null = null;
  let usingFallbackCanvas = requestedBackend === "canvas";
  let recoveringInProgress = false;
  let disposed = false;

  const makeWebglAdapter = (): RendererAdapter<TGeometry, TFrameState> =>
    factories?.createWebglAdapter ? factories.createWebglAdapter() : createDefaultWebglAdapter();

  const makeCanvasAdapter = (): RendererAdapter<TGeometry, TFrameState> =>
    factories?.createCanvasAdapter ? factories.createCanvasAdapter() : createDefaultCanvasAdapter();

  const tryInitAdapter = async (
    candidate: RendererAdapter<TGeometry, TFrameState>,
    defaultBackend: "pixi-webgl" | "canvas2d",
    isFallbackCanvas: boolean,
    unsupportedFallbackMsg: string,
  ): Promise<
    | { readonly ok: true; readonly activeBackend: ActiveBackend }
    | { readonly ok: false; readonly error: string }
  > => {
    const snap = statePort.readRenderSnapshot();
    if (disposed || snap.disposed) {
      return { ok: false, error: "Chart disposed." };
    }
    let initActive = true;
    let lostDuringInitReason: string | null = null;
    try {
      const res = await candidate.init(
        canvasSlot,
        { width: snap.surface.width, height: snap.surface.height },
        snap.surface.dpr,
        {
          onContextLost: (reason) => {
            if (initActive) {
              lostDuringInitReason = reason;
              return;
            }
            void handleRuntimeContextLoss(reason);
          },
        },
      );
      initActive = false;
      if (disposed || statePort.readRenderSnapshot().disposed) {
        candidate.dispose();
        return { ok: true, activeBackend: null };
      }
      if (lostDuringInitReason !== null) {
        throw new Error(lostDuringInitReason);
      }
      if (!res.supported) {
        throw new Error(res.reason ?? unsupportedFallbackMsg);
      }
      adapter = candidate;
      usingFallbackCanvas = isFallbackCanvas;
      return { ok: true, activeBackend: res.activeBackend ?? defaultBackend };
    } catch (err) {
      initActive = false;
      candidate.dispose();
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  };

  const initBackendWithFallback = async (
    startWithCanvas: boolean,
  ): Promise<{
    readonly activeBackend: ActiveBackend;
    readonly diagnostics: readonly BrowserDiagnostic[];
  }> => {
    const initDiags: BrowserDiagnostic[] = [];
    if (disposed || statePort.readRenderSnapshot().disposed) {
      return { activeBackend: null, diagnostics: initDiags };
    }

    if (!startWithCanvas && requestedBackend === "auto") {
      const primaryRes = await tryInitAdapter(
        makeWebglAdapter(),
        "pixi-webgl",
        false,
        "PixiJS WebGL backend unsupported.",
      );
      if (disposed || statePort.readRenderSnapshot().disposed) {
        return { activeBackend: null, diagnostics: initDiags };
      }
      if (primaryRes.ok) {
        return { activeBackend: primaryRes.activeBackend, diagnostics: initDiags };
      }
      initDiags.push(
        makeDiagnostic(
          "backend-init-failed",
          "warning",
          ["backend"],
          `PixiJS WebGL initialization failed; falling back to Canvas 2D: ${primaryRes.error}`,
        ),
      );
    }

    // Attempt Canvas 2D (either directly requested or fallback after WebGL failure)
    const canvasDiagCode =
      requestedBackend === "canvas" ? "backend-init-failed" : "fallback-init-failed";
    const canvasRes = await tryInitAdapter(
      makeCanvasAdapter(),
      "canvas2d",
      true,
      "Canvas 2D backend unavailable.",
    );
    if (disposed || statePort.readRenderSnapshot().disposed) {
      return { activeBackend: null, diagnostics: initDiags };
    }
    if (canvasRes.ok) {
      return { activeBackend: canvasRes.activeBackend, diagnostics: initDiags };
    }

    adapter = null;
    usingFallbackCanvas = true;
    initDiags.push(
      makeDiagnostic(
        canvasDiagCode,
        "error",
        ["backend"],
        `Canvas 2D initialization failed: ${canvasRes.error}`,
      ),
    );
    return { activeBackend: null, diagnostics: initDiags };
  };

  const handleRuntimeContextLoss = async (reason: string): Promise<void> => {
    if (disposed || recoveringInProgress || statePort.readRenderSnapshot().disposed) return;
    recoveringInProgress = true;
    try {
      const failedAdapter = adapter;
      adapter = null;
      if (failedAdapter) {
        failedAdapter.dispose();
      }

      if (!usingFallbackCanvas) {
        const begun = statePort.beginRecovery(reason);
        if (disposed || begun.disposed) return;

        const fallbackRes = await initBackendWithFallback(true);
        if (disposed || statePort.readRenderSnapshot().disposed) return;

        const failureDiagnostics: BrowserDiagnostic[] = [...fallbackRes.diagnostics];

        if (adapter !== null && fallbackRes.activeBackend !== null) {
          const recoveredAdapter: RendererAdapter<TGeometry, TFrameState> = adapter;
          try {
            let renderedSurface = begun.surface;
            let attempts = 0;
            while (!disposed && adapter === recoveredAdapter && attempts < 8) {
              attempts++;
              const beforeSnap = statePort.readRenderSnapshot();
              if (beforeSnap.disposed) return;
              if (!sameSurfaceMetrics(beforeSnap.surface, renderedSurface)) {
                recoveredAdapter.resize(
                  beforeSnap.surface.width,
                  beforeSnap.surface.height,
                  beforeSnap.surface.dpr,
                );
                renderedSurface = beforeSnap.surface;
              }
              const beforeFrameState = beforeSnap.frameState;
              const recoveryGen = beforeSnap.generation;
              await recoveredAdapter.render(beforeSnap.geometry, beforeFrameState);

              const afterSnap = statePort.readRenderSnapshot();
              if (
                disposed ||
                afterSnap.disposed ||
                adapter !== recoveredAdapter ||
                (sameFrameState(beforeFrameState, afterSnap.frameState) &&
                  afterSnap.generation === recoveryGen &&
                  sameSurfaceMetrics(afterSnap.surface, renderedSurface))
              ) {
                break;
              }
            }
            if (
              disposed ||
              statePort.readRenderSnapshot().disposed ||
              adapter !== recoveredAdapter
            ) {
              return;
            }
            recoveringInProgress = false;
            statePort.completeRecovery(fallbackRes.activeBackend);
            return;
          } catch (err) {
            recoveredAdapter.dispose();
            if (adapter === recoveredAdapter) {
              adapter = null;
            }
            failureDiagnostics.push(
              makeDiagnostic(
                "fallback-render-failed",
                "error",
                ["backend"],
                `Canvas 2D recovery render failed: ${err instanceof Error ? err.message : String(err)}`,
              ),
            );
          }
        }

        if (disposed || statePort.readRenderSnapshot().disposed) return;
        statePort.enterRenderError(reason, failureDiagnostics, { bumpGeneration: false });
        return;
      }

      if (disposed || statePort.readRenderSnapshot().disposed) return;
      statePort.enterRenderError(reason, [], { bumpGeneration: true });
    } finally {
      recoveringInProgress = false;
    }
  };

  const renderGeneration = async (gen: number): Promise<void> => {
    if (disposed || recoveringInProgress || !statePort.isCurrentGeneration(gen)) return;
    const snap = statePort.readRenderSnapshot();
    if (snap.disposed) return;

    if (isSuspendedGeometry(snap.geometry)) {
      if (adapter) {
        try {
          await adapter.render(snap.geometry, snap.frameState);
        } catch {
          // Ignore clear/suspend render failure while suspended
        }
      }
      return;
    }

    if (!adapter) {
      statePort.markRenderUnavailable();
      return;
    }

    const currentAdapter = adapter;
    try {
      await currentAdapter.render(snap.geometry, snap.frameState);
      if (disposed || !statePort.isCurrentGeneration(gen) || adapter !== currentAdapter) return;
    } catch (err) {
      if (disposed || !statePort.isCurrentGeneration(gen) || adapter !== currentAdapter) return;
      const errMsg = err instanceof Error ? err.message : String(err);
      await handleRuntimeContextLoss(`Render failed: ${errMsg}`);
    }
  };

  return {
    async initialize(): Promise<void> {
      const initOutcome = await initBackendWithFallback(requestedBackend === "canvas");
      if (disposed || statePort.readRenderSnapshot().disposed) return;
      const bootPlan = statePort.completeBoot(initOutcome);
      if (bootPlan.shouldInitialRender) {
        await renderGeneration(bootPlan.generation);
      }
    },

    async prepareCandidate(req): Promise<CandidateResourceHandle | null> {
      const currentAdapter = adapter;
      if (currentAdapter?.prepare) {
        const handle = await currentAdapter.prepare({
          updateSeq: req.updateSeq,
          datasetId: req.datasetId,
          revision: req.revision,
          geometry: req.geometry,
          backend: currentAdapter.backendId,
        });
        if (disposed || adapter !== currentAdapter) {
          handle?.release();
          return null;
        }
        return handle ?? null;
      }
      await Promise.resolve();
      return null;
    },

    resize(surface: SurfaceMetrics): void {
      if (disposed || recoveringInProgress || !adapter) return;
      adapter.resize(surface.width, surface.height, surface.dpr);
    },

    render: renderGeneration,

    getCanvas(): HTMLCanvasElement | null {
      return disposed ? null : (adapter?.getCanvas() ?? null);
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      if (adapter) {
        adapter.dispose();
        adapter = null;
      }
    },
  };
}
