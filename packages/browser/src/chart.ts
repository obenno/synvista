import {
  layoutParallel,
  selectBlock as coreSelectBlock,
  type BlockSelection,
  type LayoutOptions,
  type ParallelGeometry,
  type PreparedDataset,
} from "@synvista/core";
import { createCanvas2DAdapter } from "./backends/canvas2d.js";
import { createPixiWebGLAdapter } from "./backends/pixi-webgl.js";
import { mountChartDom, type MountedChartDom } from "./dom.js";
import type {
  CandidateResourceHandle,
  InternalChartTestHooks,
  RenderFrameState,
  RendererAdapter,
} from "./renderer-types.js";
import type {
  ActiveBackend,
  BackendPreference,
  BrowserDiagnostic,
  BrowserResult,
  ChartEventMap,
  ChartLifecycleState,
  ChartStatus,
  ParallelChart,
  ParallelChartColors,
  ParallelChartOptions,
  ParallelChartUpdateInput,
  SelectionChangeEvent,
  SelectionReference,
} from "./types.js";
import {
  DEFAULT_CHART_COLORS,
  DEFAULT_CHART_HEIGHT,
  DEFAULT_CHART_OPACITY,
  DEFAULT_GAP,
  DEFAULT_HIT_TOLERANCE,
  DEFAULT_HORIZONTAL_PADDING,
  DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  DEFAULT_TRACK_HEIGHT,
  DEFAULT_VERTICAL_PADDING,
  extractSequenceLabels,
  failResult,
  fromCoreDiagnostic,
  makeDiagnostic,
  okResult,
  resolvePreparedDataset,
  sameLayoutConfig,
  sameRecord,
  sameStringArrayOrNull,
  sameStyle,
  validateBackendPreference,
  validateContainer,
  validateLabel,
  validateLayoutConfig,
  validateNonNegativeFinite,
  validateStyle,
  type ResolvedChartStyle,
  type ResolvedLayoutConfig,
} from "./validation.js";

let nextInstanceNumber = 1;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getWindow(container: HTMLElement): Window | null {
  return container.ownerDocument?.defaultView ?? null;
}

function readDpr(container: HTMLElement): number {
  const win = getWindow(container);
  const raw =
    win && typeof win.devicePixelRatio === "number"
      ? win.devicePixelRatio
      : typeof globalThis.devicePixelRatio === "number"
        ? globalThis.devicePixelRatio
        : 1;
  return Number.isFinite(raw) && raw > 0 ? raw : 1;
}

function isContainerConnected(container: HTMLElement): boolean {
  if (typeof container.isConnected === "boolean") {
    return container.isConnected;
  }
  return true;
}

function measureHostWidth(container: HTMLElement): number {
  if (!isContainerConnected(container)) {
    return 0;
  }
  if (typeof container.getBoundingClientRect === "function") {
    const rect = container.getBoundingClientRect();
    if (rect && Number.isFinite(rect.width) && rect.width >= 0) {
      return rect.width;
    }
  }
  if (typeof container.clientWidth === "number" && Number.isFinite(container.clientWidth)) {
    return Math.max(0, container.clientWidth);
  }
  return 0;
}

function resolveEffectiveSize(
  container: HTMLElement,
  explicitWidth: number | null,
  explicitHeight: number,
): { readonly width: number; readonly height: number } {
  if (!isContainerConnected(container)) {
    return { width: 0, height: 0 };
  }
  const width = explicitWidth !== null ? explicitWidth : measureHostWidth(container);
  return { width: Math.max(0, width), height: Math.max(0, explicitHeight) };
}

function buildCoreLayoutOptions(
  width: number,
  height: number,
  layoutConfig: ResolvedLayoutConfig,
  style: ResolvedChartStyle,
  visibleBlockIds: readonly string[] | null,
): LayoutOptions {
  const opts: LayoutOptions = {
    width,
    height,
    horizontalPadding: layoutConfig.horizontalPadding,
    verticalPadding: layoutConfig.verticalPadding,
    gap: layoutConfig.gap,
    trackHeight: layoutConfig.trackHeight,
    opacity: style.opacity,
    hitTolerance: style.hitTolerance,
    visibleBlockIds: visibleBlockIds === null ? null : [...visibleBlockIds],
    ...(layoutConfig.topPadding !== null ? { topPadding: layoutConfig.topPadding } : {}),
    ...(layoutConfig.bottomPadding !== null ? { bottomPadding: layoutConfig.bottomPadding } : {}),
  };
  return opts;
}

function resolveEligibleBlocksWhenSuspended(
  prepared: PreparedDataset,
  layoutConfig: ResolvedLayoutConfig,
  style: ResolvedChartStyle,
  visibleBlockIds: readonly string[] | null,
): string[] {
  const top = layoutConfig.topPadding ?? layoutConfig.verticalPadding;
  const bottom = layoutConfig.bottomPadding ?? layoutConfig.verticalPadding;
  const probeW = Math.max(1000, 2 * layoutConfig.horizontalPadding + 200);
  const probeH = Math.max(400, top + bottom + 2 * layoutConfig.trackHeight + 100);
  const probe = layoutParallel(
    prepared,
    buildCoreLayoutOptions(probeW, probeH, layoutConfig, style, visibleBlockIds),
  );
  if (probe.ok && probe.value.status === "ready") {
    return probe.value.ribbons.map((r) => r.blockId);
  }
  return [];
}

/**
 * Internal chart factory accepting optional test hooks for failure injection and timing control.
 * Public callers use `createParallelChart(container, options)`.
 */
export async function createParallelChartInternal(
  container: HTMLElement,
  options: ParallelChartOptions,
  testHooks?: InternalChartTestHooks,
): Promise<BrowserResult<ParallelChart>> {
  // 1. Validate container, options, colors, dataset, and initial layout BEFORE attaching DOM or backend
  const preErrors: BrowserDiagnostic[] = [...validateContainer(container)];

  if (typeof options !== "object" || options === null) {
    preErrors.push(
      makeDiagnostic("invalid-option", "error", ["options"], "Chart options must be an object."),
    );
    return failResult(preErrors);
  }

  preErrors.push(...validateLabel(options.label));

  const requestedBackend: BackendPreference = options.backend ?? "auto";
  if (!validateBackendPreference(requestedBackend)) {
    preErrors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["backend"],
        `Invalid backend policy: expected "auto" or "canvas" (got ${String(options.backend)}).`,
      ),
    );
  }

  const explicitHeight = options.height ?? DEFAULT_CHART_HEIGHT;
  preErrors.push(...validateNonNegativeFinite(explicitHeight, "height"));

  const explicitWidth: number | null = options.width !== undefined ? options.width : null;
  if (explicitWidth !== null) {
    preErrors.push(...validateNonNegativeFinite(explicitWidth, "width"));
  }

  if (options.autoSize !== undefined && typeof options.autoSize !== "boolean") {
    preErrors.push(
      makeDiagnostic("invalid-option", "error", ["autoSize"], "autoSize must be a boolean."),
    );
  }

  if (
    options.colors !== undefined &&
    (typeof options.colors !== "object" || options.colors === null || Array.isArray(options.colors))
  ) {
    preErrors.push(
      makeDiagnostic(
        "invalid-style",
        "error",
        ["colors"],
        "colors must be an object mapping color tokens to #RGB or #RRGGBB hex strings.",
      ),
    );
  }

  const colors: ParallelChartColors = Object.freeze({
    ...DEFAULT_CHART_COLORS,
    ...(typeof options.colors === "object" &&
    options.colors !== null &&
    !Array.isArray(options.colors)
      ? options.colors
      : {}),
  });
  const initialStyle: ResolvedChartStyle = Object.freeze({
    colors,
    opacity: options.opacity ?? DEFAULT_CHART_OPACITY,
    hitTolerance: options.hitTolerance ?? DEFAULT_HIT_TOLERANCE,
    subpixelOutlineWidth: options.subpixelOutlineWidth ?? DEFAULT_SUBPIXEL_OUTLINE_WIDTH,
  });
  preErrors.push(...validateStyle(initialStyle));

  const initialLayoutConfig: ResolvedLayoutConfig = Object.freeze({
    horizontalPadding: options.horizontalPadding ?? DEFAULT_HORIZONTAL_PADDING,
    verticalPadding: options.verticalPadding ?? DEFAULT_VERTICAL_PADDING,
    topPadding: options.topPadding ?? null,
    bottomPadding: options.bottomPadding ?? null,
    gap: options.gap ?? DEFAULT_GAP,
    trackHeight: options.trackHeight ?? DEFAULT_TRACK_HEIGHT,
  });
  preErrors.push(...validateLayoutConfig(initialLayoutConfig));

  if (
    options.visibleBlockIds !== undefined &&
    options.visibleBlockIds !== null &&
    !Array.isArray(options.visibleBlockIds)
  ) {
    preErrors.push(
      makeDiagnostic(
        "invalid-option",
        "error",
        ["visibleBlockIds"],
        "visibleBlockIds must be an array of strings or null.",
      ),
    );
  }

  if (preErrors.length > 0) {
    return failResult(preErrors);
  }

  const prepRes = resolvePreparedDataset(options.dataset);
  if (!prepRes.ok) {
    return failResult(prepRes.diagnostics);
  }

  const instanceId = `synvista-chart-${nextInstanceNumber++}`;
  let label = options.label.trim();
  let prepared = prepRes.value;
  let visibleBlockIds: readonly string[] | null =
    options.visibleBlockIds !== undefined && options.visibleBlockIds !== null
      ? [...options.visibleBlockIds]
      : null;
  let curExplicitWidth: number | null = explicitWidth;
  let curExplicitHeight = explicitHeight;
  let autoSize = options.autoSize ?? true;
  let curStyle = initialStyle;
  let curLayoutConfig = initialLayoutConfig;
  let curSequenceLabels = extractSequenceLabels(options.dataset, options.sequenceLabels);

  const initialSize = resolveEffectiveSize(container, curExplicitWidth, curExplicitHeight);
  let curWidth = initialSize.width;
  let curHeight = initialSize.height;
  let curDpr = readDpr(container);

  const runLayout = (
    p: PreparedDataset,
    w: number,
    h: number,
    layoutCfg: ResolvedLayoutConfig,
    st: ResolvedChartStyle,
    vis: readonly string[] | null,
  ): BrowserResult<ParallelGeometry> => {
    const res = layoutParallel(p, buildCoreLayoutOptions(w, h, layoutCfg, st, vis));
    if (!res.ok) {
      return failResult(res.diagnostics.map(fromCoreDiagnostic));
    }
    return okResult(res.value, res.diagnostics.map(fromCoreDiagnostic));
  };

  const initialLayoutRes = runLayout(
    prepared,
    curWidth,
    curHeight,
    curLayoutConfig,
    curStyle,
    visibleBlockIds,
  );
  if (!initialLayoutRes.ok) {
    return failResult(initialLayoutRes.diagnostics);
  }

  let geometry: ParallelGeometry = initialLayoutRes.value;
  let eligibleBlockOrder: string[] =
    geometry.status === "ready"
      ? geometry.ribbons.map((r) => r.blockId)
      : resolveEligibleBlocksWhenSuspended(prepared, curLayoutConfig, curStyle, visibleBlockIds);
  let eligibleBlockIds = new Set(eligibleBlockOrder);

  // Per-instance revision fingerprint registry (cleared on dispose)
  const revisionRegistry = new Map<string, string>();
  revisionRegistry.set(`${prepared.datasetId}\0${prepared.revision}`, prepared.fingerprint);

  let state: ChartLifecycleState = "initializing";
  let activeBackend: ActiveBackend = null;
  let adapter: RendererAdapter | null = null;
  let usingFallbackCanvas = requestedBackend === "canvas";
  let recoveringInProgress = false;
  let committedGeneration = 1;
  let latestUpdateSeq = 0;
  let pendingUpdateCount = 0;
  let selectedBlockId: string | null = null;
  let hoveredBlockId: string | null = null;
  let diagnostics: BrowserDiagnostic[] = [...initialLayoutRes.diagnostics];
  let lastAnnouncement: string | null = null;
  let disposed = false;
  let inNotification = false;
  let inDiagnosticError = false;

  interface ListenerEntry<T> {
    readonly fn: (payload: T) => void;
    active: boolean;
  }

  const listeners: {
    selectionchange: Array<ListenerEntry<SelectionChangeEvent>>;
    statuschange: Array<ListenerEntry<ChartEventMap["statuschange"]>>;
    diagnostic: Array<ListenerEntry<BrowserDiagnostic>>;
  } = {
    selectionchange: [],
    statuschange: [],
    diagnostic: [],
  };

  const makeStatus = (): ChartStatus =>
    Object.freeze({
      instanceId,
      label,
      state,
      requestedBackend,
      activeBackend,
      datasetId: disposed ? null : prepared.datasetId,
      revision: disposed ? null : prepared.revision,
      generation: committedGeneration,
      width: curWidth,
      height: curHeight,
      dpr: curDpr,
      eligibleBlockCount: disposed ? 0 : eligibleBlockOrder.length,
      emptyLabel: disposed ? null : geometry.emptyLabel,
      diagnostics: Object.freeze([...diagnostics]),
    });

  let dom: MountedChartDom | null = null;

  const syncStatusDom = (): void => {
    dom?.syncStatus({
      label,
      state,
      activeBackend,
      eligibleBlockCount: eligibleBlockOrder.length,
      emptyLabel: geometry.emptyLabel,
      diagnostics,
      announcement: lastAnnouncement,
    });
  };

  const dispatchDiagnosticListeners = (diag: BrowserDiagnostic): void => {
    if (disposed) return;
    if (inDiagnosticError) return;
    const prevNotif = inNotification;
    inNotification = true;
    inDiagnosticError = true;
    try {
      for (const entry of [...listeners.diagnostic]) {
        if (disposed) break;
        if (!entry.active) continue;
        try {
          entry.fn(diag);
        } catch (err) {
          // Record once without recursing into diagnostic listeners again
          diagnostics = [
            ...diagnostics,
            makeDiagnostic(
              "listener-error",
              "warning",
              ["listeners", "diagnostic"],
              `diagnostic listener threw: ${err instanceof Error ? err.message : String(err)}`,
            ),
          ];
          syncStatusDom();
        }
      }
    } finally {
      inDiagnosticError = false;
      inNotification = prevNotif;
    }
  };

  const deliverBatch = (
    selEvent: SelectionChangeEvent | null,
    statusReason: string | null,
    newDiags: readonly BrowserDiagnostic[] = [],
  ): void => {
    if (disposed) return;
    const batchDiags: BrowserDiagnostic[] = [...newDiags];
    if (newDiags.length > 0) {
      diagnostics = [...diagnostics, ...newDiags];
      syncStatusDom();
    }

    const prevNotif = inNotification;
    inNotification = true;
    try {
      if (selEvent !== null) {
        const frozenSel = Object.freeze({ ...selEvent });
        for (const entry of [...listeners.selectionchange]) {
          if (disposed) return;
          if (!entry.active) continue;
          try {
            entry.fn(frozenSel);
          } catch (err) {
            const errDiag = makeDiagnostic(
              "listener-error",
              "warning",
              ["listeners", "selectionchange"],
              `selectionchange listener threw: ${err instanceof Error ? err.message : String(err)}`,
            );
            diagnostics = [...diagnostics, errDiag];
            syncStatusDom();
            batchDiags.push(errDiag);
          }
        }
      }

      if (statusReason !== null && !disposed) {
        const payload = Object.freeze({ status: makeStatus(), reason: statusReason });
        for (const entry of [...listeners.statuschange]) {
          if (disposed) return;
          if (!entry.active) continue;
          try {
            entry.fn(payload);
          } catch (err) {
            const errDiag = makeDiagnostic(
              "listener-error",
              "warning",
              ["listeners", "statuschange"],
              `statuschange listener threw: ${err instanceof Error ? err.message : String(err)}`,
            );
            diagnostics = [...diagnostics, errDiag];
            syncStatusDom();
            batchDiags.push(errDiag);
          }
        }
      }

      for (const d of batchDiags) {
        if (disposed) return;
        dispatchDiagnosticListeners(d);
      }
    } finally {
      inNotification = prevNotif;
    }
  };

  const buildFrameState = (gen: number): RenderFrameState => ({
    hoveredBlockId,
    selectedBlockId,
    style: curStyle,
    generation: gen,
    sequenceLabels: curSequenceLabels,
  });

  const makeWebglAdapter = (): RendererAdapter =>
    testHooks?.webglAdapterFactory ? testHooks.webglAdapterFactory() : createPixiWebGLAdapter();

  const makeCanvasAdapter = (): RendererAdapter =>
    testHooks?.canvasAdapterFactory ? testHooks.canvasAdapterFactory() : createCanvas2DAdapter();

  const initBackendWithFallback = async (startWithCanvas: boolean): Promise<void> => {
    if (disposed || !dom) return;

    if (!startWithCanvas && requestedBackend === "auto") {
      if (testHooks?.failWebglInit) {
        const msg =
          typeof testHooks.failWebglInit === "string"
            ? testHooks.failWebglInit
            : "Injected WebGL initialization failure.";
        diagnostics = [...diagnostics, makeDiagnostic("backend-init-failed", "warning", [], msg)];
      } else {
        const primary = makeWebglAdapter();
        try {
          const res = await primary.init(
            dom.canvasHost,
            { width: curWidth, height: curHeight },
            curDpr,
            {
              onContextLost: (reason) => {
                void handleRuntimeContextLoss(reason);
              },
            },
          );
          if (disposed) {
            primary.dispose();
            return;
          }
          if (!res.supported) {
            throw new Error(res.reason ?? "PixiJS WebGL backend unsupported.");
          }
          adapter = primary;
          activeBackend = res.activeBackend ?? "pixi-webgl";
          usingFallbackCanvas = false;
          return;
        } catch (err) {
          primary.dispose();
          if (disposed) return;
          diagnostics = [
            ...diagnostics,
            makeDiagnostic(
              "backend-init-failed",
              "warning",
              ["backend"],
              `PixiJS WebGL initialization failed; falling back to Canvas 2D: ${err instanceof Error ? err.message : String(err)}`,
            ),
          ];
        }
      }
    }

    // Attempt Canvas 2D (either directly requested or fallback after WebGL failure)
    if (testHooks?.failCanvasInit) {
      const msg =
        typeof testHooks.failCanvasInit === "string"
          ? testHooks.failCanvasInit
          : "Injected Canvas 2D initialization failure.";
      diagnostics = [
        ...diagnostics,
        makeDiagnostic(
          requestedBackend === "canvas" ? "backend-init-failed" : "fallback-init-failed",
          "error",
          ["backend"],
          msg,
        ),
      ];
      adapter = null;
      activeBackend = null;
      usingFallbackCanvas = true;
      state = "render-error";
      return;
    }

    const canvasAdapter = makeCanvasAdapter();
    try {
      const res = await canvasAdapter.init(
        dom.canvasHost,
        { width: curWidth, height: curHeight },
        curDpr,
        {
          onContextLost: (reason) => {
            void handleRuntimeContextLoss(reason);
          },
        },
      );
      if (disposed) {
        canvasAdapter.dispose();
        return;
      }
      if (!res.supported) {
        throw new Error(res.reason ?? "Canvas 2D backend unavailable.");
      }
      adapter = canvasAdapter;
      activeBackend = res.activeBackend ?? "canvas2d";
      usingFallbackCanvas = true;
      return;
    } catch (err) {
      canvasAdapter.dispose();
      if (disposed) return;
      diagnostics = [
        ...diagnostics,
        makeDiagnostic(
          requestedBackend === "canvas" ? "backend-init-failed" : "fallback-init-failed",
          "error",
          ["backend"],
          `Canvas 2D initialization failed: ${err instanceof Error ? err.message : String(err)}`,
        ),
      ];
      adapter = null;
      activeBackend = null;
      usingFallbackCanvas = true;
      state = "render-error";
    }
  };

  const renderAdapterFrame = async (target: RendererAdapter, gen: number): Promise<void> => {
    if (testHooks?.beforeRenderFrame) {
      await testHooks.beforeRenderFrame({
        generation: gen,
        backend: target.backendId,
        selectedBlockId,
      });
      if (disposed || gen !== committedGeneration || adapter !== target) return;
    }
    if (testHooks?.delayRenderMs && testHooks.delayRenderMs > 0) {
      await delay(testHooks.delayRenderMs);
      if (disposed || gen !== committedGeneration || adapter !== target) return;
    }
    if (target.backendId === "pixi-webgl" && testHooks?.failRenderOnWebgl) {
      const msg =
        typeof testHooks.failRenderOnWebgl === "string"
          ? testHooks.failRenderOnWebgl
          : "Injected WebGL render failure.";
      throw new Error(msg);
    }
    if (target.backendId === "canvas2d" && testHooks?.failRenderOnCanvas) {
      const msg =
        typeof testHooks.failRenderOnCanvas === "string"
          ? testHooks.failRenderOnCanvas
          : "Injected Canvas 2D render failure.";
      throw new Error(msg);
    }
    await target.render(geometry, buildFrameState(gen));
  };

  const handleRuntimeContextLoss = async (reason: string): Promise<void> => {
    if (disposed || recoveringInProgress) return;
    recoveringInProgress = true;
    try {
      const failedAdapter = adapter;
      adapter = null;
      activeBackend = null;
      hoveredBlockId = null;
      if (failedAdapter) {
        failedAdapter.dispose();
      }

      // Fence any stale async picks or renders tied to the lost backend
      committedGeneration++;

      if (!usingFallbackCanvas) {
        state = "recovering";
        syncStatusDom();
        deliverBatch(null, "context-loss", [
          makeDiagnostic(
            "context-lost",
            "warning",
            ["backend"],
            `${reason} Transitioning permanently to Canvas 2D fallback.`,
          ),
        ]);

        if (disposed) return;
        const initWidth = curWidth;
        const initHeight = curHeight;
        const initDpr = curDpr;
        await initBackendWithFallback(true);
        if (disposed) return;

        if (adapter !== null) {
          const recoveredAdapter: RendererAdapter = adapter;
          try {
            let renderedW = initWidth;
            let renderedH = initHeight;
            let renderedDpr = initDpr;
            let attempts = 0;
            while (!disposed && adapter === recoveredAdapter && attempts < 8) {
              attempts++;
              if (curWidth !== renderedW || curHeight !== renderedH || curDpr !== renderedDpr) {
                recoveredAdapter.resize(curWidth, curHeight, curDpr);
                renderedW = curWidth;
                renderedH = curHeight;
                renderedDpr = curDpr;
              }
              const renderSelection = selectedBlockId;
              const recoveryGen = committedGeneration;
              if (geometry.status === "ready") {
                await renderAdapterFrame(recoveredAdapter, recoveryGen);
              } else {
                await recoveredAdapter.render(geometry, buildFrameState(recoveryGen));
              }
              if (
                disposed ||
                adapter !== recoveredAdapter ||
                (selectedBlockId === renderSelection &&
                  committedGeneration === recoveryGen &&
                  curWidth === renderedW &&
                  curHeight === renderedH &&
                  curDpr === renderedDpr)
              ) {
                break;
              }
            }
            if (disposed || adapter !== recoveredAdapter) return;
            state = geometry.status === "suspended" ? "suspended" : "ready";
            syncStatusDom();
            deliverBatch(null, "recovered-to-canvas");
            testHooks?.onRenderSettled?.({
              generation: committedGeneration,
              backend: activeBackend,
              state,
            });
            return;
          } catch (err) {
            recoveredAdapter.dispose();
            if (adapter === recoveredAdapter) {
              adapter = null;
              activeBackend = null;
            }
            diagnostics = [
              ...diagnostics,
              makeDiagnostic(
                "fallback-render-failed",
                "error",
                ["backend"],
                `Canvas 2D recovery render failed: ${err instanceof Error ? err.message : String(err)}`,
              ),
            ];
          }
        }
      }

      if (disposed) return;
      state = "render-error";
      activeBackend = null;
      syncStatusDom();
      deliverBatch(null, "render-error", [
        makeDiagnostic(
          "render-error",
          "error",
          ["backend"],
          `Graphics rendering unavailable (${reason}); semantic controls remain usable.`,
        ),
      ]);
      testHooks?.onRenderSettled?.({
        generation: committedGeneration,
        backend: activeBackend,
        state,
      });
    } finally {
      recoveringInProgress = false;
    }
  };

  const renderCurrentOrRecover = async (gen: number): Promise<void> => {
    if (disposed || gen !== committedGeneration || recoveringInProgress) return;
    if (geometry.status === "suspended") {
      if (state !== "render-error") {
        state = "suspended";
      }
      if (adapter) {
        try {
          await adapter.render(geometry, buildFrameState(gen));
        } catch {
          // Ignore clear/suspend render failure while suspended
        }
      }
      syncStatusDom();
      testHooks?.onRenderSettled?.({ generation: gen, backend: activeBackend, state });
      return;
    }

    if (!adapter) {
      state = "render-error";
      syncStatusDom();
      testHooks?.onRenderSettled?.({ generation: gen, backend: activeBackend, state });
      return;
    }

    const currentAdapter = adapter;
    try {
      await renderAdapterFrame(currentAdapter, gen);
      if (disposed || gen !== committedGeneration || adapter !== currentAdapter) return;
      testHooks?.onRenderSettled?.({ generation: gen, backend: activeBackend, state });
    } catch (err) {
      if (disposed || gen !== committedGeneration || adapter !== currentAdapter) return;
      const errMsg = err instanceof Error ? err.message : String(err);
      await handleRuntimeContextLoss(`Render failed: ${errMsg}`);
    }
  };

  // 2. Mount per-instance accessible DOM controls
  const mapClientToCss = (
    clientX: number,
    clientY: number,
  ): { cssX: number; cssY: number } | null => {
    if (!dom || curWidth <= 0 || curHeight <= 0) return null;
    const canvas = adapter?.getCanvas() ?? null;
    const targetEl = canvas ?? dom.canvasHost;
    if (typeof targetEl.getBoundingClientRect !== "function") return null;
    const rect = targetEl.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return {
      cssX: ((clientX - rect.left) / rect.width) * curWidth,
      cssY: ((clientY - rect.top) / rect.height) * curHeight,
    };
  };

  const performPick = async (cssX: number, cssY: number): Promise<string | null> => {
    if (disposed || state !== "ready" || !adapter || recoveringInProgress) return null;
    const currentAdapter = adapter;
    const gen = committedGeneration;
    if (testHooks?.beforePick) {
      await testHooks.beforePick({ generation: gen, cssX, cssY });
      if (
        disposed ||
        state !== "ready" ||
        gen !== committedGeneration ||
        adapter !== currentAdapter
      ) {
        return null;
      }
    }
    if (testHooks?.delayPickMs && testHooks.delayPickMs > 0) {
      await delay(testHooks.delayPickMs);
      if (
        disposed ||
        state !== "ready" ||
        gen !== committedGeneration ||
        adapter !== currentAdapter
      ) {
        return null;
      }
    }
    const picked = await currentAdapter.pick(cssX, cssY);
    if (
      disposed ||
      state !== "ready" ||
      gen !== committedGeneration ||
      adapter !== currentAdapter
    ) {
      return null;
    }
    return picked !== null && eligibleBlockIds.has(picked) ? picked : null;
  };

  const selectBlockInternal = (
    blockId: string,
    reason: "pointer" | "keyboard" | "api",
  ): BrowserResult<BlockSelection> => {
    if (disposed) {
      return failResult([
        makeDiagnostic("disposed-instance", "error", [], "Chart instance has been disposed."),
      ]);
    }
    if (inNotification) {
      return failResult([
        makeDiagnostic(
          "reentrant-mutation",
          "error",
          [],
          "Cannot call selectBlock() reentrantly inside an event listener.",
        ),
      ]);
    }
    if (typeof blockId !== "string" || !eligibleBlockIds.has(blockId)) {
      return failResult([
        makeDiagnostic(
          "ineligible-block",
          "error",
          ["blockId"],
          `Block "${String(blockId)}" is not currently eligible in this chart.`,
        ),
      ]);
    }

    const detailRes = coreSelectBlock(prepared, blockId);
    if (!detailRes.ok) {
      return failResult(detailRes.diagnostics.map(fromCoreDiagnostic));
    }

    // Re-selecting the already-selected block is a no-op emitting nothing
    if (selectedBlockId === blockId) {
      return okResult(detailRes.value);
    }

    selectedBlockId = blockId;
    lastAnnouncement = `Selected block ${blockId}.`;
    dom?.syncSelection(prepared, geometry, selectedBlockId);
    syncStatusDom();
    deliverBatch(
      {
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        blockId,
        reason,
      },
      null,
    );

    if (!disposed && adapter !== null && state === "ready" && !recoveringInProgress) {
      void renderCurrentOrRecover(committedGeneration);
    }
    return okResult(detailRes.value);
  };

  const clearSelectionInternal = (reason: "pointer" | "keyboard" | "api"): BrowserResult<null> => {
    if (disposed) {
      return failResult([
        makeDiagnostic("disposed-instance", "error", [], "Chart instance has been disposed."),
      ]);
    }
    if (inNotification) {
      return failResult([
        makeDiagnostic(
          "reentrant-mutation",
          "error",
          [],
          "Cannot call clearSelection() reentrantly inside an event listener.",
        ),
      ]);
    }
    if (selectedBlockId === null) {
      return okResult(null);
    }

    selectedBlockId = null;
    lastAnnouncement = "Selection cleared.";
    dom?.syncSelection(prepared, geometry, selectedBlockId);
    syncStatusDom();
    deliverBatch(
      {
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        blockId: null,
        reason,
      },
      null,
    );

    if (!disposed && adapter !== null && state === "ready" && !recoveringInProgress) {
      void renderCurrentOrRecover(committedGeneration);
    }
    return okResult(null);
  };

  dom = mountChartDom(container, instanceId, label, {
    onPointerMove: (clientX, clientY) => {
      if (disposed || state !== "ready" || !adapter || recoveringInProgress) return;
      const coords = mapClientToCss(clientX, clientY);
      if (!coords) return;
      const gen = committedGeneration;
      void performPick(coords.cssX, coords.cssY).then((picked) => {
        if (disposed || state !== "ready" || gen !== committedGeneration) return;
        if (picked !== hoveredBlockId) {
          hoveredBlockId = picked;
          void renderCurrentOrRecover(gen);
        }
      });
    },
    onPointerLeave: () => {
      if (disposed || hoveredBlockId === null) return;
      hoveredBlockId = null;
      if (state === "ready" && adapter && !recoveringInProgress) {
        void renderCurrentOrRecover(committedGeneration);
      }
    },
    onCanvasClick: (clientX, clientY) => {
      if (disposed || state !== "ready" || !adapter || recoveringInProgress) return;
      const coords = mapClientToCss(clientX, clientY);
      if (!coords) return;
      const gen = committedGeneration;
      void performPick(coords.cssX, coords.cssY).then((picked) => {
        if (disposed || state !== "ready" || gen !== committedGeneration) return;
        if (picked === null) {
          clearSelectionInternal("pointer");
        } else {
          selectBlockInternal(picked, "pointer");
        }
      });
    },
    onSelectChange: (blockId) => {
      if (!blockId) {
        clearSelectionInternal("keyboard");
      } else {
        selectBlockInternal(blockId, "keyboard");
      }
    },
    onClearKeyboard: () => {
      clearSelectionInternal("keyboard");
    },
  });

  // 3. ResizeObserver + DPR observation (per-instance, cleaned up on dispose)
  let resizeObserver: ResizeObserver | null = null;
  let dprMediaQuery: MediaQueryList | null = null;
  let dprChangeHandler: (() => void) | null = null;

  const detachDprObserver = (): void => {
    if (dprMediaQuery && dprChangeHandler) {
      dprMediaQuery.removeEventListener("change", dprChangeHandler);
    }
    dprMediaQuery = null;
    dprChangeHandler = null;
  };

  const attachDprObserver = (): void => {
    detachDprObserver();
    if (disposed) return;
    const win = getWindow(container);
    if (!win || typeof win.matchMedia !== "function") return;
    const mql = win.matchMedia(`(resolution: ${curDpr}dppx)`);
    const handler = (): void => {
      if (disposed) return;
      const nextDpr = readDpr(container);
      if (nextDpr !== curDpr) {
        applyResizeMeasurement("dpr-change");
      }
      attachDprObserver();
    };
    mql.addEventListener("change", handler);
    dprMediaQuery = mql;
    dprChangeHandler = handler;
  };

  const detachResizeObserver = (): void => {
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
  };

  const attachResizeObserver = (): void => {
    detachResizeObserver();
    if (disposed || !autoSize) return;
    const win = getWindow(container) as
      (Window & { ResizeObserver?: typeof ResizeObserver }) | null;
    const ResizeObserverCtor =
      (win && typeof win.ResizeObserver === "function" ? win.ResizeObserver : null) ??
      (typeof globalThis.ResizeObserver === "function" ? globalThis.ResizeObserver : null);
    if (!ResizeObserverCtor) return;
    const obs = new ResizeObserverCtor(() => {
      if (disposed || inNotification) return;
      applyResizeMeasurement("resize-observer");
    });
    obs.observe(container);
    resizeObserver = obs;
  };

  const applyResizeMeasurement = (reason: string): BrowserResult<ChartStatus> => {
    if (disposed) {
      return failResult([
        makeDiagnostic("disposed-instance", "error", [], "Chart instance has been disposed."),
      ]);
    }
    if (inNotification) {
      return failResult([
        makeDiagnostic(
          "reentrant-mutation",
          "error",
          [],
          "Cannot call resize() reentrantly inside an event listener.",
        ),
      ]);
    }

    const nextSize = resolveEffectiveSize(container, curExplicitWidth, curExplicitHeight);
    const nextDpr = readDpr(container);
    const sizeChanged =
      nextSize.width !== curWidth || nextSize.height !== curHeight || nextDpr !== curDpr;

    if (!sizeChanged) {
      return okResult(makeStatus());
    }

    const nextLayoutRes = runLayout(
      prepared,
      nextSize.width,
      nextSize.height,
      curLayoutConfig,
      curStyle,
      visibleBlockIds,
    );
    if (!nextLayoutRes.ok) {
      return failResult(nextLayoutRes.diagnostics);
    }

    const gen = ++committedGeneration;
    curWidth = nextSize.width;
    curHeight = nextSize.height;
    curDpr = nextDpr;
    geometry = nextLayoutRes.value;
    hoveredBlockId = null;

    // Preserves dataset, eligibleBlockOrder, eligibleBlockIds, and selectedBlockId across suspend/resume
    if (geometry.status === "ready") {
      eligibleBlockOrder = geometry.ribbons.map((r) => r.blockId);
      eligibleBlockIds = new Set(eligibleBlockOrder);
    }

    if (state !== "render-error" && state !== "recovering") {
      state = geometry.status === "suspended" ? "suspended" : "ready";
    }

    dom?.syncSummary(prepared, geometry, curSequenceLabels);
    dom?.syncBlockList(prepared, geometry, eligibleBlockOrder, selectedBlockId);
    syncStatusDom();

    if (adapter && !recoveringInProgress) {
      adapter.resize(curWidth, curHeight, curDpr);
    }

    deliverBatch(null, reason, nextLayoutRes.diagnostics);

    if (!disposed && adapter !== null && (state === "ready" || state === "suspended")) {
      void renderCurrentOrRecover(gen);
    }

    return okResult(makeStatus(), nextLayoutRes.diagnostics);
  };

  // Expose internal context-loss trigger hook for deterministic Vitest/Playwright testing
  testHooks?.onContextLossControllerReady?.((reason) => {
    void handleRuntimeContextLoss(reason ?? "Injected context loss.");
  });

  // 4. Populate semantic controls & initialize backend
  dom.syncSummary(prepared, geometry, curSequenceLabels);
  dom.syncBlockList(prepared, geometry, eligibleBlockOrder, selectedBlockId, true);
  syncStatusDom();

  await initBackendWithFallback(requestedBackend === "canvas");

  if (!disposed) {
    if (adapter !== null) {
      if (geometry.status === "suspended") {
        state = "suspended";
      } else {
        state = "ready";
        await renderCurrentOrRecover(committedGeneration);
      }
    } else {
      state = "render-error";
    }
    syncStatusDom();
    attachResizeObserver();
    attachDprObserver();
  }

  const chart: ParallelChart = {
    instanceId,

    async update(input: ParallelChartUpdateInput): Promise<BrowserResult<ChartStatus>> {
      if (disposed) {
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Chart instance has been disposed."),
        ]);
      }
      if (inNotification) {
        return failResult([
          makeDiagnostic(
            "reentrant-mutation",
            "error",
            [],
            "Cannot call update() reentrantly inside an event listener.",
          ),
        ]);
      }
      if (typeof input !== "object" || input === null || Array.isArray(input)) {
        return failResult([
          makeDiagnostic("invalid-option", "error", ["input"], "Update input must be an object."),
        ]);
      }

      if (
        input.options !== undefined &&
        (typeof input.options !== "object" ||
          input.options === null ||
          Array.isArray(input.options))
      ) {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["options"],
            "Update options must be an object when provided.",
          ),
        ]);
      }

      const opts = input.options;
      const optErrors: BrowserDiagnostic[] = [];

      const nextLabel = opts?.label !== undefined ? opts.label.trim() : label;
      if (opts?.label !== undefined) {
        optErrors.push(...validateLabel(opts.label));
      }

      const nextExplicitHeight = opts?.height !== undefined ? opts.height : curExplicitHeight;
      if (opts?.height !== undefined) {
        optErrors.push(...validateNonNegativeFinite(opts.height, "height"));
      }

      const nextExplicitWidth = opts?.width !== undefined ? opts.width : curExplicitWidth;
      if (opts?.width !== undefined && opts.width !== null) {
        optErrors.push(...validateNonNegativeFinite(opts.width, "width"));
      }

      const nextAutoSize = opts?.autoSize !== undefined ? opts.autoSize : autoSize;
      if (opts?.autoSize !== undefined && typeof opts.autoSize !== "boolean") {
        optErrors.push(
          makeDiagnostic("invalid-option", "error", ["autoSize"], "autoSize must be a boolean."),
        );
      }

      if (
        opts?.colors !== undefined &&
        (typeof opts.colors !== "object" || opts.colors === null || Array.isArray(opts.colors))
      ) {
        optErrors.push(
          makeDiagnostic(
            "invalid-style",
            "error",
            ["colors"],
            "colors must be an object mapping color tokens to #RGB or #RRGGBB hex strings.",
          ),
        );
      }

      const nextColors: ParallelChartColors =
        opts?.colors && typeof opts.colors === "object" && !Array.isArray(opts.colors)
          ? Object.freeze({ ...curStyle.colors, ...opts.colors })
          : curStyle.colors;
      const nextStyle: ResolvedChartStyle = Object.freeze({
        colors: nextColors,
        opacity: opts?.opacity !== undefined ? opts.opacity : curStyle.opacity,
        hitTolerance: opts?.hitTolerance !== undefined ? opts.hitTolerance : curStyle.hitTolerance,
        subpixelOutlineWidth:
          opts?.subpixelOutlineWidth !== undefined
            ? opts.subpixelOutlineWidth
            : curStyle.subpixelOutlineWidth,
      });
      optErrors.push(...validateStyle(nextStyle));

      const nextLayoutConfig: ResolvedLayoutConfig = Object.freeze({
        horizontalPadding:
          opts?.horizontalPadding !== undefined
            ? opts.horizontalPadding
            : curLayoutConfig.horizontalPadding,
        verticalPadding:
          opts?.verticalPadding !== undefined
            ? opts.verticalPadding
            : curLayoutConfig.verticalPadding,
        topPadding: opts?.topPadding !== undefined ? opts.topPadding : curLayoutConfig.topPadding,
        bottomPadding:
          opts?.bottomPadding !== undefined ? opts.bottomPadding : curLayoutConfig.bottomPadding,
        gap: opts?.gap !== undefined ? opts.gap : curLayoutConfig.gap,
        trackHeight:
          opts?.trackHeight !== undefined ? opts.trackHeight : curLayoutConfig.trackHeight,
      });
      optErrors.push(...validateLayoutConfig(nextLayoutConfig));

      if (
        opts?.visibleBlockIds !== undefined &&
        opts.visibleBlockIds !== null &&
        !Array.isArray(opts.visibleBlockIds)
      ) {
        optErrors.push(
          makeDiagnostic(
            "invalid-option",
            "error",
            ["visibleBlockIds"],
            "visibleBlockIds must be an array of strings or null.",
          ),
        );
      }

      if (optErrors.length > 0) {
        return failResult(optErrors);
      }

      let nextPrepared = prepared;
      if (input.dataset !== undefined) {
        const res = resolvePreparedDataset(input.dataset);
        if (!res.ok) {
          return failResult(res.diagnostics);
        }
        nextPrepared = res.value;
        const regKey = `${nextPrepared.datasetId}\0${nextPrepared.revision}`;
        const existingFp = revisionRegistry.get(regKey);
        if (existingFp !== undefined && existingFp !== nextPrepared.fingerprint) {
          return failResult([
            makeDiagnostic(
              "revision-fingerprint-mismatch",
              "error",
              ["dataset", "revision"],
              `Revision (${nextPrepared.datasetId}, ${nextPrepared.revision}) fingerprint mismatch.`,
            ),
          ]);
        }
      }

      const nextVisible: readonly string[] | null =
        opts?.visibleBlockIds === undefined
          ? visibleBlockIds
          : opts.visibleBlockIds === null
            ? null
            : [...opts.visibleBlockIds];

      const nextSequenceLabels =
        input.dataset !== undefined || opts?.sequenceLabels !== undefined
          ? extractSequenceLabels(input.dataset, opts?.sequenceLabels)
          : curSequenceLabels;

      const nextSize = resolveEffectiveSize(container, nextExplicitWidth, nextExplicitHeight);
      const nextDpr = readDpr(container);

      const nextLayoutRes = runLayout(
        nextPrepared,
        nextSize.width,
        nextSize.height,
        nextLayoutConfig,
        nextStyle,
        nextVisible,
      );
      if (!nextLayoutRes.ok) {
        return failResult(nextLayoutRes.diagnostics);
      }

      // Suppress no-op updates when nothing changed and no concurrent update is pending
      if (
        pendingUpdateCount === 0 &&
        nextPrepared.datasetId === prepared.datasetId &&
        nextPrepared.revision === prepared.revision &&
        nextPrepared.fingerprint === prepared.fingerprint &&
        sameStringArrayOrNull(nextVisible, visibleBlockIds) &&
        nextSize.width === curWidth &&
        nextSize.height === curHeight &&
        nextDpr === curDpr &&
        nextLabel === label &&
        nextAutoSize === autoSize &&
        sameStyle(nextStyle, curStyle) &&
        sameLayoutConfig(nextLayoutConfig, curLayoutConfig) &&
        sameRecord(nextSequenceLabels, curSequenceLabels)
      ) {
        return okResult(makeStatus());
      }

      const myUpdateSeq = ++latestUpdateSeq;
      pendingUpdateCount++;

      // Private async candidate preparation boundary (allows superseding & precommit failure abort)
      let candidateHandle: CandidateResourceHandle | null = null;
      try {
        if (testHooks?.prepareCandidate) {
          const handle = await testHooks.prepareCandidate({
            updateSeq: myUpdateSeq,
            datasetId: nextPrepared.datasetId,
            revision: nextPrepared.revision,
            geometry: nextLayoutRes.value,
            backend: activeBackend,
          });
          candidateHandle = handle ?? null;
        } else {
          await Promise.resolve();
        }
      } catch (err) {
        if (disposed) {
          return failResult([
            makeDiagnostic("disposed-instance", "error", [], "Chart instance was disposed."),
          ]);
        }
        if (myUpdateSeq !== latestUpdateSeq) {
          return failResult([
            makeDiagnostic(
              "superseded-update",
              "warning",
              [],
              "Update was superseded by a newer valid update.",
            ),
          ]);
        }
        return failResult([
          makeDiagnostic(
            "candidate-prepare-failed",
            "error",
            ["update"],
            `Candidate preparation failed before commit; previous committed state preserved: ${err instanceof Error ? err.message : String(err)}`,
          ),
        ]);
      } finally {
        pendingUpdateCount = Math.max(0, pendingUpdateCount - 1);
      }

      if (disposed) {
        candidateHandle?.release();
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Chart instance was disposed."),
        ]);
      }
      if (myUpdateSeq !== latestUpdateSeq) {
        candidateHandle?.release();
        return failResult([
          makeDiagnostic(
            "superseded-update",
            "warning",
            [],
            "Update was superseded by a newer valid update.",
          ),
        ]);
      }

      // Re-check effective host size/DPR in case container resized while candidate was preparing
      const commitSize = resolveEffectiveSize(container, nextExplicitWidth, nextExplicitHeight);
      const commitDpr = readDpr(container);
      let commitLayoutRes = nextLayoutRes;
      if (commitSize.width !== nextSize.width || commitSize.height !== nextSize.height) {
        const reLayout = runLayout(
          nextPrepared,
          commitSize.width,
          commitSize.height,
          nextLayoutConfig,
          nextStyle,
          nextVisible,
        );
        if (!reLayout.ok) {
          candidateHandle?.release();
          return failResult(reLayout.diagnostics);
        }
        commitLayoutRes = reLayout;
      }

      // Synchronous semantic commit using the most recent committed selection
      const prevDatasetId = prepared.datasetId;
      const prevRevision = prepared.revision;
      const prevVisible = visibleBlockIds;
      const prevSelected = selectedBlockId;
      const sizeChanged =
        commitSize.width !== curWidth || commitSize.height !== curHeight || commitDpr !== curDpr;

      const myGen = ++committedGeneration;
      label = nextLabel;
      prepared = nextPrepared;
      geometry = commitLayoutRes.value;
      visibleBlockIds = nextVisible;
      curExplicitWidth = nextExplicitWidth;
      curExplicitHeight = nextExplicitHeight;
      curWidth = commitSize.width;
      curHeight = commitSize.height;
      curDpr = commitDpr;
      curStyle = nextStyle;
      curLayoutConfig = nextLayoutConfig;
      curSequenceLabels = nextSequenceLabels;
      if (nextAutoSize !== autoSize) {
        autoSize = nextAutoSize;
        if (autoSize) attachResizeObserver();
        else detachResizeObserver();
      }

      const preserveOnSizeSuspend =
        geometry.status === "suspended" &&
        prepared.datasetId === prevDatasetId &&
        prepared.revision === prevRevision &&
        sameStringArrayOrNull(nextVisible, prevVisible);

      if (!preserveOnSizeSuspend) {
        eligibleBlockOrder =
          geometry.status === "ready"
            ? geometry.ribbons.map((r) => r.blockId)
            : resolveEligibleBlocksWhenSuspended(
                prepared,
                curLayoutConfig,
                curStyle,
                visibleBlockIds,
              );
        eligibleBlockIds = new Set(eligibleBlockOrder);
      }

      revisionRegistry.set(`${prepared.datasetId}\0${prepared.revision}`, prepared.fingerprint);
      hoveredBlockId = null;

      if (state !== "render-error" && state !== "recovering") {
        state = geometry.status === "suspended" ? "suspended" : "ready";
      }

      // Selection continuity rules (S3)
      let selEvent: SelectionChangeEvent | null = null;
      if (prevSelected !== null && !preserveOnSizeSuspend) {
        if (prepared.datasetId !== prevDatasetId) {
          selectedBlockId = null;
          selEvent = {
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            blockId: null,
            reason: "dataset-replaced",
          };
        } else if (eligibleBlockIds.has(prevSelected)) {
          if (prepared.revision !== prevRevision) {
            selEvent = {
              datasetId: prepared.datasetId,
              revision: prepared.revision,
              blockId: prevSelected,
              reason: "revision-refresh",
            };
          }
        } else {
          const existsInDataset = coreSelectBlock(prepared, prevSelected).ok;
          selectedBlockId = null;
          selEvent = {
            datasetId: prepared.datasetId,
            revision: prepared.revision,
            blockId: null,
            reason: existsInDataset ? "filtered-out" : "block-removed",
          };
        }
      }

      if (selEvent !== null) {
        if (selEvent.reason === "revision-refresh") {
          lastAnnouncement = `Selection ${String(selEvent.blockId)} refreshed for revision ${prepared.revision}.`;
        } else if (selEvent.reason === "block-removed") {
          lastAnnouncement = `Selection cleared: block ${String(prevSelected)} was removed.`;
        } else if (selEvent.reason === "filtered-out") {
          lastAnnouncement = `Selection cleared: block ${String(prevSelected)} was filtered out.`;
        } else if (selEvent.reason === "dataset-replaced") {
          lastAnnouncement = `Selection cleared: dataset replaced with ${prepared.datasetId} (revision ${prepared.revision}).`;
        }
      } else if (prepared.datasetId !== prevDatasetId || prepared.revision !== prevRevision) {
        lastAnnouncement = `Updated to ${prepared.datasetId} revision ${prepared.revision}.`;
      }

      dom?.updateLabels(label);
      dom?.syncSummary(prepared, geometry, curSequenceLabels);
      dom?.syncBlockList(
        prepared,
        geometry,
        eligibleBlockOrder,
        selectedBlockId,
        false,
        selEvent?.reason ?? null,
      );
      syncStatusDom();

      // Deliver selectionchange -> statuschange -> diagnostic before resolving update()
      deliverBatch(selEvent, "update", commitLayoutRes.diagnostics);

      if (disposed) {
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Chart instance was disposed."),
        ]);
      }

      if (
        adapter !== null &&
        !recoveringInProgress &&
        (state === "ready" || state === "suspended")
      ) {
        if (sizeChanged) {
          adapter.resize(curWidth, curHeight, curDpr);
        }
        await renderCurrentOrRecover(myGen);
      }

      if (disposed) {
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Chart instance was disposed."),
        ]);
      }
      return okResult(makeStatus(), commitLayoutRes.diagnostics);
    },

    selectBlock(blockId: string): BrowserResult<BlockSelection> {
      return selectBlockInternal(blockId, "api");
    },

    clearSelection(): BrowserResult<null> {
      return clearSelectionInternal("api");
    },

    getSelection(): SelectionReference | null {
      if (disposed || selectedBlockId === null) return null;
      return Object.freeze({
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        blockId: selectedBlockId,
      });
    },

    getStatus(): ChartStatus {
      return makeStatus();
    },

    resize(): BrowserResult<ChartStatus> {
      return applyResizeMeasurement("resize");
    },

    on<K extends keyof ChartEventMap>(
      event: K,
      listener: (payload: ChartEventMap[K]) => void,
    ): BrowserResult<() => void> {
      if (disposed) {
        return failResult([
          makeDiagnostic("disposed-instance", "error", [], "Chart instance has been disposed."),
        ]);
      }
      if (event !== "selectionchange" && event !== "statuschange" && event !== "diagnostic") {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["event"],
            `Unsupported event type: ${String(event)}.`,
          ),
        ]);
      }
      if (typeof listener !== "function") {
        return failResult([
          makeDiagnostic(
            "invalid-option",
            "error",
            ["listener"],
            "Event listener must be a function.",
          ),
        ]);
      }
      const list = listeners[event] as Array<ListenerEntry<ChartEventMap[K]>>;
      const entry: ListenerEntry<ChartEventMap[K]> = { fn: listener, active: true };
      list.push(entry);
      const unsubscribe = (): void => {
        if (!entry.active) return;
        entry.active = false;
        const idx = list.indexOf(entry);
        if (idx >= 0) list.splice(idx, 1);
      };
      return okResult(unsubscribe);
    },

    dispose(): BrowserResult<null> {
      if (disposed) {
        return okResult(null);
      }
      disposed = true;
      state = "disposed";
      activeBackend = null;
      selectedBlockId = null;
      hoveredBlockId = null;
      committedGeneration++;
      latestUpdateSeq++;
      revisionRegistry.clear();
      for (const e of listeners.selectionchange) e.active = false;
      for (const e of listeners.statuschange) e.active = false;
      for (const e of listeners.diagnostic) e.active = false;
      listeners.selectionchange.length = 0;
      listeners.statuschange.length = 0;
      listeners.diagnostic.length = 0;

      detachResizeObserver();
      detachDprObserver();

      if (adapter) {
        adapter.dispose();
        adapter = null;
      }
      if (dom) {
        dom.destroy();
        dom = null;
      }
      return okResult(null);
    },
  };

  return okResult(chart, diagnostics);
}

/**
 * Create an independent SynVista parallel macro-synteny chart instance inside `container`.
 *
 * Defers all browser DOM, Canvas, and PixiJS WebGL access until invoked so importing
 * `@synvista/browser` without browser globals is safe.
 */
export async function createParallelChart(
  container: HTMLElement,
  options: ParallelChartOptions,
): Promise<BrowserResult<ParallelChart>> {
  return createParallelChartInternal(container, options);
}
