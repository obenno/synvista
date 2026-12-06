import {
  layoutParallel,
  prepareDataset,
  selectBlock as coreSelectBlock,
  summarizeDataset,
  type BlockSelection,
  type LayoutOptions,
  type ParallelGeometry,
  type PreparedDataset,
  type SyntenyDataset,
} from "@synvista/core";
import { DEFAULT_RENDER_STYLE } from "./oracle.js";
import type {
  ActiveBackendId,
  BenchmarkChartController,
  CandidateId,
  ChartControllerEventMap,
  ChartControllerOptions,
  ChartControllerUpdate,
  ChartDiagnostic,
  ChartLifecycleState,
  ChartOperationResult,
  ChartStatus,
  FailureInjectionHooks,
  RenderState,
  RenderStyle,
  RendererAdapter,
  ResourceCounts,
  SelectionChangeEvent,
  SelectionReason,
} from "./types.js";

let nextAutoInstanceId = 1;

const HEX_COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function isValidHexColor(value: string): boolean {
  return typeof value === "string" && HEX_COLOR_RE.test(value);
}

function validateRenderStyle(style: RenderStyle): ChartDiagnostic[] {
  const diags: ChartDiagnostic[] = [];
  const colorFields: Array<keyof RenderStyle> = [
    "forwardFill",
    "reverseFill",
    "unknownFill",
    "unknownStroke",
    "trackQueryFill",
    "trackSubjectFill",
    "trackStroke",
    "hoverStroke",
    "selectedStroke",
    "highlightFill",
    "backgroundColor",
  ];
  for (const field of colorFields) {
    const val = style[field];
    if (typeof val !== "string" || !isValidHexColor(val)) {
      diags.push({
        code: "invalid-style",
        severity: "error",
        message: `Invalid color for style.${field}: ${String(val)}`,
      });
    }
  }
  if (!Number.isFinite(style.opacity) || style.opacity < 0 || style.opacity > 1) {
    diags.push({
      code: "invalid-style",
      severity: "error",
      message: `Invalid opacity: ${style.opacity}`,
    });
  }
  if (!Number.isFinite(style.hitTolerance) || style.hitTolerance < 0) {
    diags.push({
      code: "invalid-style",
      severity: "error",
      message: `Invalid hitTolerance: ${style.hitTolerance}`,
    });
  }
  if (!Number.isFinite(style.subpixelOutlineWidth) || style.subpixelOutlineWidth < 0) {
    diags.push({
      code: "invalid-style",
      severity: "error",
      message: `Invalid subpixelOutlineWidth: ${style.subpixelOutlineWidth}`,
    });
  }
  return diags;
}

function validateDimensions(width: number, height: number, dpr: number): ChartDiagnostic[] {
  const diags: ChartDiagnostic[] = [];
  if (!Number.isFinite(width) || width < 0) {
    diags.push({
      code: "invalid-option",
      severity: "error",
      message: `Width must be a finite number >= 0 (got ${width}).`,
    });
  }
  if (!Number.isFinite(height) || height < 0) {
    diags.push({
      code: "invalid-option",
      severity: "error",
      message: `Height must be a finite number >= 0 (got ${height}).`,
    });
  }
  if (!Number.isFinite(dpr) || dpr <= 0) {
    diags.push({
      code: "invalid-option",
      severity: "error",
      message: `DPR must be a finite number > 0 (got ${dpr}).`,
    });
  }
  return diags;
}

function resolvePreparedDataset(
  input: SyntenyDataset | PreparedDataset,
): ChartOperationResult<PreparedDataset> {
  if (
    typeof input === "object" &&
    input !== null &&
    "fingerprint" in input &&
    typeof (input as { fingerprint?: unknown }).fingerprint === "string" &&
    !("schemaVersion" in input)
  ) {
    try {
      summarizeDataset(input as PreparedDataset);
      return { ok: true, value: input as PreparedDataset, diagnostics: [] };
    } catch {
      return {
        ok: false,
        diagnostics: [
          {
            code: "invalid-prepared",
            severity: "error",
            message: "Supplied object is not a valid @synvista/core PreparedDataset handle.",
          },
        ],
      };
    }
  }
  const prep = prepareDataset(input);
  if (!prep.ok) {
    return {
      ok: false,
      diagnostics: prep.diagnostics.map((d) => ({
        code: d.code,
        severity: d.severity,
        message: d.message,
      })),
    };
  }
  return { ok: true, value: prep.value, diagnostics: [] };
}

function extractSequenceLabelsFromInput(
  input: SyntenyDataset | PreparedDataset | undefined,
  override?: Readonly<Record<string, string>>,
): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  if (
    input &&
    typeof input === "object" &&
    "sequences" in input &&
    Array.isArray(input.sequences)
  ) {
    for (const seq of input.sequences) {
      if (seq && typeof seq.label === "string" && seq.label.length > 0) {
        out[`${seq.assemblyId}\0${seq.id}`] = seq.label;
      }
    }
  }
  if (override) {
    for (const [k, v] of Object.entries(override)) {
      if (typeof v === "string" && v.length > 0) out[k] = v;
    }
  }
  return out;
}

function sameSequenceLabels(
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
): boolean {
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

function sameStringArrayOrNull(a: readonly string[] | null, b: readonly string[] | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameRenderStyle(a: RenderStyle, b: RenderStyle): boolean {
  return (
    a.forwardFill === b.forwardFill &&
    a.reverseFill === b.reverseFill &&
    a.unknownFill === b.unknownFill &&
    a.unknownStroke === b.unknownStroke &&
    a.trackQueryFill === b.trackQueryFill &&
    a.trackSubjectFill === b.trackSubjectFill &&
    a.trackStroke === b.trackStroke &&
    a.hoverStroke === b.hoverStroke &&
    a.selectedStroke === b.selectedStroke &&
    a.highlightFill === b.highlightFill &&
    a.backgroundColor === b.backgroundColor &&
    a.opacity === b.opacity &&
    a.hitTolerance === b.hitTolerance &&
    a.subpixelOutlineWidth === b.subpixelOutlineWidth
  );
}

function formatBlockOptionLabel(detail: BlockSelection): string {
  const b = detail.block;
  const orientText = b.orientation === "unknown" ? "orientation unknown" : b.orientation;
  return (
    `${b.id} | ` +
    `Q ${b.query.sequence.sequenceId}:[${b.query.start}, ${b.query.end}) ` +
    `-> S ${b.subject.sequence.sequenceId}:[${b.subject.start}, ${b.subject.end}) ` +
    `0-based half-open | ${orientText} | coverage: ${b.membershipCoverage}`
  );
}

function formatBlockDetailsText(detail: BlockSelection | null): string {
  if (!detail) {
    return "No block selected. Coordinates are zero-based half-open [start, end).";
  }
  const b = detail.block;
  const orientText = b.orientation === "unknown" ? "orientation unknown" : b.orientation;
  return [
    `Dataset: ${detail.datasetId} (revision ${detail.revision})`,
    `Block: ${b.id}`,
    `Query (0-based half-open): ${b.query.sequence.assemblyId}:${b.query.sequence.sequenceId} [${b.query.start}, ${b.query.end})`,
    `Subject (0-based half-open): ${b.subject.sequence.assemblyId}:${b.subject.sequence.sequenceId} [${b.subject.start}, ${b.subject.end})`,
    `Orientation: ${orientText}`,
    `Membership coverage: ${detail.membershipCoverage}`,
    `Memberships: ${detail.memberships.length}, Pairs: ${detail.pairs.length}, Observations: ${detail.observations.length}`,
    `Features: ${detail.queryFeatures.length} query, ${detail.subjectFeatures.length} subject`,
  ].join("\n");
}

interface MountedDom {
  readonly root: HTMLElement;
  readonly canvasHost: HTMLElement;
  readonly selectEl: HTMLSelectElement;
  readonly clearBtn: HTMLButtonElement;
  readonly detailsEl: HTMLElement;
  readonly statusEl: HTMLElement;
  readonly detachListeners: () => void;
}

export interface CreateChartControllerParams extends ChartControllerOptions {
  readonly dataset: SyntenyDataset | PreparedDataset;
}

/**
 * Shared accessible semantic controls and chart lifecycle controller (S3 / S4).
 * Identical across every benchmark candidate so all candidates share the same DOM,
 * keyboard accessibility, selection continuity, generation fencing, and fallback semantics.
 */
export async function createBenchmarkChartController(
  container: HTMLElement | null,
  params: CreateChartControllerParams,
): Promise<ChartOperationResult<BenchmarkChartController>> {
  const instanceId = params.instanceId ?? `synvista-chart-${nextAutoInstanceId++}`;
  const label = params.label;
  const requestedBackend: CandidateId = params.candidateId;
  const width = params.width ?? 800;
  const height = params.height ?? 400;
  const dpr = params.dpr ?? 2;
  const style: RenderStyle = { ...DEFAULT_RENDER_STYLE, ...params.style };

  // 1. Validate dimensions, style, dataset, and initial layout BEFORE touching container DOM
  const preErrors: ChartDiagnostic[] = [
    ...validateDimensions(width, height, dpr),
    ...validateRenderStyle(style),
  ];
  if (preErrors.length > 0) {
    return { ok: false, diagnostics: preErrors };
  }

  const prepRes = resolvePreparedDataset(params.dataset);
  if (!prepRes.ok || !prepRes.value) {
    return { ok: false, diagnostics: prepRes.diagnostics };
  }
  let prepared = prepRes.value;
  let visibleBlockIds: readonly string[] | null = params.visibleBlockIds
    ? [...params.visibleBlockIds]
    : null;
  let curWidth = width;
  let curHeight = height;
  let curDpr = dpr;
  let curStyle = style;
  let curSequenceLabels: Readonly<Record<string, string>> = extractSequenceLabelsFromInput(
    params.dataset,
    params.sequenceLabels,
  );
  let failureHooks: FailureInjectionHooks | undefined = params.failureHooks;

  const computeLayout = (
    p: PreparedDataset,
    w: number,
    h: number,
    vis: readonly string[] | null,
    st: RenderStyle,
  ): ChartOperationResult<ParallelGeometry> => {
    const opts: LayoutOptions = {
      ...(params.layoutOptions ?? {}),
      width: w,
      height: h,
      opacity: st.opacity,
      hitTolerance: st.hitTolerance,
      visibleBlockIds: vis === null ? null : [...vis],
    };
    const res = layoutParallel(p, opts);
    if (!res.ok) {
      return {
        ok: false,
        diagnostics: res.diagnostics.map((d) => ({
          code: d.code,
          severity: d.severity,
          message: d.message,
        })),
      };
    }
    return {
      ok: true,
      value: res.value,
      diagnostics: res.diagnostics.map((d) => ({
        code: d.code,
        severity: d.severity,
        message: d.message,
      })),
    };
  };

  const tLayoutStart = performance.now();
  const initialLayoutRes = computeLayout(prepared, curWidth, curHeight, visibleBlockIds, curStyle);
  const initialLayoutMs = Math.max(0, performance.now() - tLayoutStart);
  if (!initialLayoutRes.ok || !initialLayoutRes.value) {
    return { ok: false, diagnostics: initialLayoutRes.diagnostics };
  }

  let geometry: ParallelGeometry = initialLayoutRes.value;
  let eligibleBlockOrder: string[] = geometry.ribbons.map((r) => r.blockId);
  let eligibleBlockIds = new Set(eligibleBlockOrder);
  let lastBlockListSignature: string | null = null;
  let pendingRenderPromise: Promise<void> = Promise.resolve();

  const trackRender = (promise: Promise<void>): Promise<void> => {
    const tracked = promise.catch(() => {
      // Errors are handled inside renderCurrentOrRecover
    });
    pendingRenderPromise = pendingRenderPromise.then(() => tracked);
    return tracked;
  };

  // Local per-instance revision fingerprint registry (cleared on dispose)
  const revisionRegistry = new Map<string, string>();
  revisionRegistry.set(`${prepared.datasetId}\0${prepared.revision}`, prepared.fingerprint);

  let state: ChartLifecycleState = "initializing";
  let activeBackend: ActiveBackendId = null;
  let adapter: RendererAdapter | null = null;
  let usingFallbackCanvas = requestedBackend === "canvas2d";
  let committedGeneration = 1;
  let pendingGeneration = 1;
  let selectedBlockId: string | null = null;
  let hoveredBlockId: string | null = null;
  let diagnostics: ChartDiagnostic[] = [...initialLayoutRes.diagnostics];
  let disposed = false;
  let inNotification = false;
  let inDiagnosticError = false;

  const listeners: {
    selectionchange: Array<(ev: SelectionChangeEvent) => void>;
    statuschange: Array<(ev: ChartControllerEventMap["statuschange"]) => void>;
    diagnostic: Array<(ev: ChartDiagnostic) => void>;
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
      eligibleBlockCount: disposed ? 0 : geometry.ribbons.length,
      emptyLabel: disposed ? null : geometry.emptyLabel,
      diagnostics: Object.freeze([...diagnostics]),
    });

  const emitDiagnosticInternal = (diag: ChartDiagnostic): void => {
    if (disposed) return;
    diagnostics = [...diagnostics, diag];
    if (dom) syncStatusDom();
    if (inDiagnosticError) return;
    const prevNotif = inNotification;
    inNotification = true;
    try {
      for (const fn of [...listeners.diagnostic]) {
        if (disposed) break;
        try {
          fn(diag);
        } catch {
          // Avoid unbounded recursion when a diagnostic listener throws
        }
      }
    } finally {
      inNotification = prevNotif;
    }
  };

  const deliverBatch = (
    selEvent: SelectionChangeEvent | null,
    statusReason: string | null,
    newDiags: readonly ChartDiagnostic[] = [],
  ): void => {
    if (disposed) return;
    const prevNotif = inNotification;
    inNotification = true;
    try {
      if (selEvent !== null) {
        const frozenSel = Object.freeze({ ...selEvent });
        for (const fn of [...listeners.selectionchange]) {
          if (disposed) return;
          try {
            fn(frozenSel);
          } catch (err) {
            if (!inDiagnosticError) {
              inDiagnosticError = true;
              emitDiagnosticInternal({
                code: "listener-error",
                severity: "warning",
                message: `selectionchange listener threw: ${err instanceof Error ? err.message : String(err)}`,
              });
              inDiagnosticError = false;
            }
          }
        }
      }

      if (statusReason !== null && !disposed) {
        const payload = Object.freeze({ status: makeStatus(), reason: statusReason });
        for (const fn of [...listeners.statuschange]) {
          if (disposed) return;
          try {
            fn(payload);
          } catch (err) {
            if (!inDiagnosticError) {
              inDiagnosticError = true;
              emitDiagnosticInternal({
                code: "listener-error",
                severity: "warning",
                message: `statuschange listener threw: ${err instanceof Error ? err.message : String(err)}`,
              });
              inDiagnosticError = false;
            }
          }
        }
      }

      for (const d of newDiags) {
        if (disposed) return;
        emitDiagnosticInternal(d);
      }
    } finally {
      inNotification = prevNotif;
    }
  };

  // 2. Mount accessible DOM controls if a container with ownerDocument is provided
  let dom: MountedDom | null = null;
  let initialSemanticControlsMs = 0;

  const syncStatusDom = (): void => {
    if (!dom) return;
    const parts = [
      `${label}: state=${state}`,
      `backend=${activeBackend ?? "none"}`,
      `blocks=${geometry.ribbons.length}`,
    ];
    if (geometry.emptyLabel) parts.push(geometry.emptyLabel);
    if (diagnostics.length > 0) {
      const last = diagnostics[diagnostics.length - 1]!;
      parts.push(`[${last.code}] ${last.message}`);
    }
    dom.statusEl.textContent = parts.join(" | ");
  };

  const syncDetailsDom = (): void => {
    if (!dom) return;
    if (selectedBlockId === null) {
      dom.detailsEl.textContent = formatBlockDetailsText(null);
      return;
    }
    const detail = coreSelectBlock(prepared, selectedBlockId);
    dom.detailsEl.textContent = formatBlockDetailsText(detail.ok ? detail.value : null);
  };

  const syncSelectionValueDom = (): void => {
    if (!dom) return;
    // Never steal focus when synchronizing pointer/API selection!
    dom.selectEl.value = selectedBlockId ?? "";
    syncDetailsDom();
  };

  const rebuildBlockListDom = (): void => {
    if (!dom || !container?.ownerDocument) return;
    const signature = [
      prepared.datasetId,
      prepared.revision,
      prepared.fingerprint,
      geometry.emptyLabel ?? "",
      eligibleBlockOrder.join(","),
    ].join("\0");
    if (signature === lastBlockListSignature) {
      syncSelectionValueDom();
      return;
    }
    lastBlockListSignature = signature;

    const doc = container.ownerDocument;
    const options: HTMLElement[] = [];

    const emptyOpt = doc.createElement("option");
    emptyOpt.setAttribute("value", "");
    (emptyOpt as HTMLOptionElement).value = "";
    emptyOpt.textContent =
      eligibleBlockOrder.length === 0
        ? `(${geometry.emptyLabel ?? "No blocks"})`
        : "(No selection)";
    options.push(emptyOpt);

    const ribbonById = new Map(geometry.ribbons.map((r) => [r.blockId, r]));
    for (const blockId of eligibleBlockOrder) {
      const opt = doc.createElement("option");
      opt.setAttribute("value", blockId);
      (opt as HTMLOptionElement).value = blockId;
      const detail = coreSelectBlock(prepared, blockId);
      const ribbon = ribbonById.get(blockId);
      opt.textContent = detail.ok
        ? formatBlockOptionLabel(detail.value)
        : `${blockId} | ${ribbon?.orientationLabel ?? ribbon?.orientation ?? "unknown"}`;
      options.push(opt);
    }

    dom.selectEl.replaceChildren(...options);
    syncSelectionValueDom();
  };

  if (container && container.ownerDocument) {
    const tDomStart = performance.now();
    const doc = container.ownerDocument;
    const root = doc.createElement("div");
    root.setAttribute("data-synvista-instance", instanceId);
    root.setAttribute("role", "region");
    root.setAttribute("aria-label", label);

    const canvasHost = doc.createElement("div");
    canvasHost.setAttribute("data-role", "canvas-host");

    const listLabel = doc.createElement("label");
    listLabel.setAttribute("for", `${instanceId}-block-list`);
    listLabel.textContent = `${label} eligible blocks (zero-based half-open)`;

    const selectEl = doc.createElement("select") as HTMLSelectElement;
    selectEl.id = `${instanceId}-block-list`;
    selectEl.setAttribute("id", `${instanceId}-block-list`);
    selectEl.setAttribute("aria-label", `${label} block list`);
    selectEl.size = 6;

    const clearBtn = doc.createElement("button") as HTMLButtonElement;
    clearBtn.id = `${instanceId}-clear`;
    clearBtn.setAttribute("id", `${instanceId}-clear`);
    clearBtn.type = "button";
    clearBtn.textContent = "Clear selection";

    const detailsEl = doc.createElement("section");
    detailsEl.id = `${instanceId}-details`;
    detailsEl.setAttribute("id", `${instanceId}-details`);
    detailsEl.setAttribute("aria-live", "polite");

    const statusEl = doc.createElement("div");
    statusEl.id = `${instanceId}-status`;
    statusEl.setAttribute("id", `${instanceId}-status`);
    statusEl.setAttribute("role", "status");
    statusEl.setAttribute("aria-live", "polite");

    root.appendChild(canvasHost);
    root.appendChild(listLabel);
    root.appendChild(selectEl);
    root.appendChild(clearBtn);
    root.appendChild(detailsEl);
    root.appendChild(statusEl);
    container.appendChild(root);

    const mapClientToCss = (ev: Event): { cssX: number; cssY: number } | null => {
      if (!dom) return null;
      const pe = ev as { clientX?: number; clientY?: number };
      if (typeof pe.clientX !== "number" || typeof pe.clientY !== "number") return null;
      const targetEl =
        (typeof dom.canvasHost.querySelector === "function"
          ? dom.canvasHost.querySelector("canvas")
          : null) ?? dom.canvasHost;
      if (typeof targetEl.getBoundingClientRect !== "function") return null;
      const rect = targetEl.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0 || curWidth <= 0 || curHeight <= 0) {
        return null;
      }
      return {
        cssX: ((pe.clientX - rect.left) / rect.width) * curWidth,
        cssY: ((pe.clientY - rect.top) / rect.height) * curHeight,
      };
    };

    const onPointerMove = (ev: Event): void => {
      const coords = mapClientToCss(ev);
      if (!coords) return;
      params.onDomInteraction?.({ kind: "hover", phase: "start" });
      void controller.hoverAt(coords.cssX, coords.cssY).then((hovered) => {
        params.onDomInteraction?.({ kind: "hover", phase: "commit", blockId: hovered });
      });
    };

    const onCanvasClick = (ev: Event): void => {
      const coords = mapClientToCss(ev);
      if (!coords) return;
      params.onDomInteraction?.({ kind: "select-pointer", phase: "start" });
      void controller.clickAt(coords.cssX, coords.cssY).then((res) => {
        params.onDomInteraction?.({
          kind: "select-pointer",
          phase: "commit",
          blockId: res.ok && res.value ? res.value.block.id : null,
        });
      });
    };

    const onSelectChange = (): void => {
      params.onDomInteraction?.({ kind: "select-keyboard", phase: "start" });
      const val = selectEl.value;
      if (!val) {
        controller.clearSelection("keyboard");
      } else {
        controller.selectBlock(val, "keyboard");
      }
      void controller.flushPendingRender().then(() => {
        params.onDomInteraction?.({
          kind: "select-keyboard",
          phase: "commit",
          blockId: selectedBlockId,
        });
      });
    };
    const onSelectKeyDown = (ev: Event): void => {
      const key = (ev as KeyboardEvent).key;
      if (key === "Escape") {
        controller.clearSelection("keyboard");
      }
    };
    const onClearClick = (): void => {
      controller.clearSelection("keyboard");
    };

    canvasHost.addEventListener("pointermove", onPointerMove);
    canvasHost.addEventListener("click", onCanvasClick);
    selectEl.addEventListener("change", onSelectChange);
    selectEl.addEventListener("keydown", onSelectKeyDown);
    clearBtn.addEventListener("click", onClearClick);

    dom = {
      root,
      canvasHost,
      selectEl,
      clearBtn,
      detailsEl,
      statusEl,
      detachListeners: () => {
        canvasHost.removeEventListener("pointermove", onPointerMove);
        canvasHost.removeEventListener("click", onCanvasClick);
        selectEl.removeEventListener("change", onSelectChange);
        selectEl.removeEventListener("keydown", onSelectKeyDown);
        clearBtn.removeEventListener("click", onClearClick);
      },
    };
    initialSemanticControlsMs += Math.max(0, performance.now() - tDomStart);
  }

  const buildRenderState = (gen: number): RenderState => ({
    hoveredBlockId,
    selectedBlockId,
    style: curStyle,
    generation: gen,
    sequenceLabels: curSequenceLabels,
  });

  const initBackendWithFallback = async (
    startWithFallback: boolean,
    hooks?: FailureInjectionHooks,
  ): Promise<void> => {
    const targetHost = dom ? dom.canvasHost : null;

    if (!startWithFallback) {
      const primary = params.adapterFactory(requestedBackend);
      try {
        const caps = await primary.init(
          targetHost,
          { width: curWidth, height: curHeight },
          curDpr,
          hooks,
        );
        if (disposed) {
          primary.dispose();
          return;
        }
        if (!caps.supported) {
          throw new Error(caps.unsupportedReason ?? `Backend ${requestedBackend} unsupported`);
        }
        adapter = primary;
        activeBackend = caps.activeBackend ?? requestedBackend;
        usingFallbackCanvas = requestedBackend === "canvas2d";
        return;
      } catch (err) {
        primary.dispose();
        if (disposed) return;
        diagnostics = [
          ...diagnostics,
          {
            code: "backend-init-failed",
            severity: "warning",
            message: `Primary backend ${requestedBackend} failed: ${err instanceof Error ? err.message : String(err)}`,
          },
        ];
      }
    }

    // Attempt Canvas 2D fallback if primary was not already canvas2d and factory exists
    if (!disposed && requestedBackend !== "canvas2d" && params.fallbackAdapterFactory) {
      const fallback = params.fallbackAdapterFactory();
      const fallbackHooks: FailureInjectionHooks | undefined = hooks
        ? {
            ...hooks,
            failInit: Boolean(hooks.failCanvasFallback),
          }
        : undefined;
      try {
        const caps = await fallback.init(
          targetHost,
          { width: curWidth, height: curHeight },
          curDpr,
          fallbackHooks,
        );
        if (disposed) {
          fallback.dispose();
          return;
        }
        if (!caps.supported) {
          throw new Error(caps.unsupportedReason ?? "Canvas fallback unsupported");
        }
        adapter = fallback;
        activeBackend = caps.activeBackend ?? "canvas2d";
        usingFallbackCanvas = true;
        return;
      } catch (err) {
        fallback.dispose();
        if (disposed) return;
        diagnostics = [
          ...diagnostics,
          {
            code: "fallback-init-failed",
            severity: "error",
            message: `Canvas fallback failed: ${err instanceof Error ? err.message : String(err)}`,
          },
        ];
      }
    }

    adapter = null;
    activeBackend = null;
    state = "render-error";
  };

  const renderCurrentOrRecover = async (gen: number): Promise<void> => {
    if (disposed || gen !== committedGeneration) return;
    if (geometry.status === "suspended") {
      state = "suspended";
      if (adapter) {
        try {
          await adapter.render(geometry, buildRenderState(gen));
        } catch {
          // Ignore clear/suspend render errors while suspended
        }
      }
      syncStatusDom();
      return;
    }
    if (!adapter) {
      state = "render-error";
      syncStatusDom();
      return;
    }
    try {
      await adapter.render(geometry, buildRenderState(gen));
    } catch (err) {
      if (disposed || gen !== committedGeneration) return;
      // Post-commit rendering failure: never roll back committed semantic state
      const failedAdapter = adapter;
      adapter = null;
      activeBackend = null;
      failedAdapter.dispose();
      if (!usingFallbackCanvas && params.fallbackAdapterFactory) {
        state = "recovering";
        deliverBatch(null, "render-failure-recovery", [
          {
            code: "render-failed",
            severity: "warning",
            message: `Render failed, attempting Canvas fallback: ${err instanceof Error ? err.message : String(err)}`,
          },
        ]);
        await initBackendWithFallback(true, failureHooks);
        if (!disposed && adapter !== null) {
          try {
            await (adapter as RendererAdapter).render(
              geometry,
              buildRenderState(committedGeneration),
            );
            state = "ready";
            syncStatusDom();
            deliverBatch(null, "recovered-to-canvas");
            return;
          } catch {
            (adapter as RendererAdapter).dispose();
            adapter = null;
            activeBackend = null;
          }
        }
      }
      state = "render-error";
      syncStatusDom();
      deliverBatch(null, "render-error", [
        {
          code: "render-error",
          severity: "error",
          message: `Rendering failed with no active backend: ${err instanceof Error ? err.message : String(err)}`,
        },
      ]);
    }
  };

  const controller: BenchmarkChartController = {
    instanceId,

    async update(patch: ChartControllerUpdate): Promise<ChartOperationResult<ChartStatus>> {
      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance is disposed." },
          ],
        };
      }
      if (inNotification) {
        return {
          ok: false,
          diagnostics: [
            {
              code: "reentrant-mutation",
              severity: "error",
              message: "Cannot call update() reentrantly inside an event listener.",
            },
          ],
        };
      }

      const nextWidth = patch.width ?? curWidth;
      const nextHeight = patch.height ?? curHeight;
      const nextDpr = patch.dpr ?? curDpr;
      const nextStyle: RenderStyle = patch.style ? { ...curStyle, ...patch.style } : curStyle;
      const nextSequenceLabels: Readonly<Record<string, string>> =
        patch.dataset !== undefined || patch.sequenceLabels !== undefined
          ? extractSequenceLabelsFromInput(patch.dataset, patch.sequenceLabels)
          : curSequenceLabels;
      const nextVisible: readonly string[] | null =
        patch.visibleBlockIds === undefined
          ? visibleBlockIds
          : patch.visibleBlockIds === null
            ? null
            : [...patch.visibleBlockIds];
      const nextHooks = patch.failureHooks ?? failureHooks;

      const optErrors = [
        ...validateDimensions(nextWidth, nextHeight, nextDpr),
        ...validateRenderStyle(nextStyle),
      ];
      if (optErrors.length > 0) {
        return { ok: false, diagnostics: optErrors };
      }

      let nextPrepared = prepared;
      if (patch.dataset !== undefined) {
        const res = resolvePreparedDataset(patch.dataset);
        if (!res.ok || !res.value) {
          return { ok: false, diagnostics: res.diagnostics };
        }
        nextPrepared = res.value;
        const regKey = `${nextPrepared.datasetId}\0${nextPrepared.revision}`;
        const existingFp = revisionRegistry.get(regKey);
        if (existingFp !== undefined && existingFp !== nextPrepared.fingerprint) {
          return {
            ok: false,
            diagnostics: [
              {
                code: "revision-fingerprint-mismatch",
                severity: "error",
                message: `Revision (${nextPrepared.datasetId}, ${nextPrepared.revision}) fingerprint mismatch.`,
              },
            ],
          };
        }
      }

      const nextLayoutRes = computeLayout(
        nextPrepared,
        nextWidth,
        nextHeight,
        nextVisible,
        nextStyle,
      );
      if (!nextLayoutRes.ok || !nextLayoutRes.value) {
        return { ok: false, diagnostics: nextLayoutRes.diagnostics };
      }

      // No-op suppression when nothing changed and no concurrent update is pending
      if (
        pendingGeneration === committedGeneration &&
        nextPrepared.datasetId === prepared.datasetId &&
        nextPrepared.revision === prepared.revision &&
        nextPrepared.fingerprint === prepared.fingerprint &&
        sameStringArrayOrNull(nextVisible, visibleBlockIds) &&
        nextWidth === curWidth &&
        nextHeight === curHeight &&
        nextDpr === curDpr &&
        sameRenderStyle(nextStyle, curStyle) &&
        sameSequenceLabels(nextSequenceLabels, curSequenceLabels)
      ) {
        return { ok: true, value: makeStatus(), diagnostics: [] };
      }

      const myGen = ++pendingGeneration;

      // Async private preparation boundary: allows newer valid updates to supersede cleanly
      await Promise.resolve();

      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance was disposed." },
          ],
        };
      }
      if (myGen !== pendingGeneration) {
        return {
          ok: false,
          diagnostics: [
            {
              code: "superseded-update",
              severity: "info",
              message: "Update was superseded by a newer valid update.",
            },
          ],
        };
      }

      // Synchronous semantic commit using the MOST RECENT committed selection
      const prevDatasetId = prepared.datasetId;
      const prevRevision = prepared.revision;
      const prevVisible = visibleBlockIds;
      const prevSelected = selectedBlockId;
      const prevSizeChanged =
        nextWidth !== curWidth || nextHeight !== curHeight || nextDpr !== curDpr;

      committedGeneration = myGen;
      prepared = nextPrepared;
      geometry = nextLayoutRes.value;
      visibleBlockIds = nextVisible;
      curWidth = nextWidth;
      curHeight = nextHeight;
      curDpr = nextDpr;
      curStyle = nextStyle;
      curSequenceLabels = nextSequenceLabels;
      failureHooks = nextHooks;

      // S3: zero-size / insufficient-size suspension MUST preserve dataset, eligible blocks, and selection
      const preserveOnSizeSuspend =
        geometry.status === "suspended" &&
        prepared.datasetId === prevDatasetId &&
        prepared.revision === prevRevision &&
        sameStringArrayOrNull(nextVisible, prevVisible);

      if (!preserveOnSizeSuspend) {
        eligibleBlockOrder = geometry.ribbons.map((r) => r.blockId);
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
          // Check whether block still exists in prepared dataset (filtered-out) or was removed (block-removed)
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

      rebuildBlockListDom();
      syncStatusDom();
      deliverBatch(selEvent, "update", nextLayoutRes.diagnostics);

      if (!disposed && adapter !== null && (state === "ready" || state === "suspended")) {
        if (prevSizeChanged) {
          await adapter.resize(curWidth, curHeight, curDpr);
        }
        await trackRender(renderCurrentOrRecover(myGen));
      }

      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance was disposed." },
          ],
        };
      }
      return { ok: true, value: makeStatus(), diagnostics: nextLayoutRes.diagnostics };
    },

    selectBlock(
      blockId: string,
      reason: "pointer" | "keyboard" | "api" = "api",
    ): ChartOperationResult<BlockSelection> {
      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance is disposed." },
          ],
        };
      }
      if (inNotification) {
        return {
          ok: false,
          diagnostics: [
            {
              code: "reentrant-mutation",
              severity: "error",
              message: "Cannot call selectBlock() reentrantly inside an event listener.",
            },
          ],
        };
      }

      if (!eligibleBlockIds.has(blockId)) {
        return {
          ok: false,
          diagnostics: [
            {
              code: "ineligible-block",
              severity: "error",
              message: `Block ${blockId} is not currently eligible/visible in this chart.`,
            },
          ],
        };
      }

      const detailRes = coreSelectBlock(prepared, blockId);
      if (!detailRes.ok) {
        return {
          ok: false,
          diagnostics: detailRes.diagnostics.map((d) => ({
            code: d.code,
            severity: d.severity,
            message: d.message,
          })),
        };
      }

      // Selecting already-selected block is a no-op (emits nothing)
      if (selectedBlockId === blockId) {
        return { ok: true, value: detailRes.value, diagnostics: [] };
      }

      selectedBlockId = blockId;
      syncSelectionValueDom();
      deliverBatch(
        {
          datasetId: prepared.datasetId,
          revision: prepared.revision,
          blockId,
          reason,
        },
        null,
      );

      if (!disposed && adapter !== null && state === "ready") {
        void trackRender(renderCurrentOrRecover(committedGeneration));
      }

      return { ok: true, value: detailRes.value, diagnostics: [] };
    },

    clearSelection(reason: "pointer" | "keyboard" | "api" = "api"): ChartOperationResult<null> {
      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance is disposed." },
          ],
        };
      }
      if (inNotification) {
        return {
          ok: false,
          diagnostics: [
            {
              code: "reentrant-mutation",
              severity: "error",
              message: "Cannot call clearSelection() reentrantly inside an event listener.",
            },
          ],
        };
      }

      if (selectedBlockId === null) {
        return { ok: true, value: null, diagnostics: [] };
      }

      selectedBlockId = null;
      syncSelectionValueDom();
      deliverBatch(
        {
          datasetId: prepared.datasetId,
          revision: prepared.revision,
          blockId: null,
          reason,
        },
        null,
      );

      if (!disposed && adapter !== null && state === "ready") {
        void trackRender(renderCurrentOrRecover(committedGeneration));
      }

      return { ok: true, value: null, diagnostics: [] };
    },

    async hoverAt(cssX: number, cssY: number): Promise<string | null> {
      if (disposed || state !== "ready" || !adapter) {
        return null;
      }
      const gen = committedGeneration;
      const picked = await adapter.pick(cssX, cssY);
      if (disposed || state !== "ready" || gen !== committedGeneration) {
        return null;
      }
      const nextHover = picked !== null && eligibleBlockIds.has(picked) ? picked : null;
      if (nextHover !== hoveredBlockId) {
        hoveredBlockId = nextHover;
        await trackRender(renderCurrentOrRecover(gen));
      }
      return hoveredBlockId;
    },

    async clickAt(
      cssX: number,
      cssY: number,
    ): Promise<ChartOperationResult<BlockSelection | null>> {
      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance is disposed." },
          ],
        };
      }
      if (state !== "ready" || !adapter) {
        return { ok: true, value: null, diagnostics: [] };
      }
      const gen = committedGeneration;
      const picked = await adapter.pick(cssX, cssY);
      if (disposed || state !== "ready" || gen !== committedGeneration) {
        return { ok: true, value: null, diagnostics: [] };
      }
      const res =
        picked === null
          ? controller.clearSelection("pointer")
          : controller.selectBlock(picked, "pointer");
      await pendingRenderPromise;
      return res;
    },

    async flushPendingRender(): Promise<void> {
      await pendingRenderPromise;
    },

    getSelection() {
      if (disposed || selectedBlockId === null) return null;
      return Object.freeze({
        datasetId: prepared.datasetId,
        revision: prepared.revision,
        blockId: selectedBlockId,
      });
    },

    getSelectedBlockDetail(): BlockSelection | null {
      if (disposed || selectedBlockId === null) return null;
      const res = coreSelectBlock(prepared, selectedBlockId);
      return res.ok ? res.value : null;
    },

    getHoveredBlockId(): string | null {
      return disposed ? null : hoveredBlockId;
    },

    getGeometry(): ParallelGeometry | null {
      return disposed ? null : geometry;
    },

    getStatus(): ChartStatus {
      return makeStatus();
    },

    getResourceCounts(): ResourceCounts | null {
      return adapter ? adapter.getResourceCounts() : null;
    },

    async resize(
      nextW: number,
      nextH: number,
      nextDprVal?: number,
    ): Promise<ChartOperationResult<ChartStatus>> {
      return controller.update({
        width: nextW,
        height: nextH,
        ...(nextDprVal !== undefined ? { dpr: nextDprVal } : {}),
      });
    },

    async simulateContextLoss(): Promise<ChartOperationResult<ChartStatus>> {
      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance is disposed." },
          ],
        };
      }

      const prevAdapter = adapter;
      if (prevAdapter) {
        try {
          await prevAdapter.simulateContextLoss();
        } catch {
          // Ignore injected loss error
        }
        prevAdapter.dispose();
        adapter = null;
      }

      // Fence any in-flight picks from the lost adapter
      committedGeneration = ++pendingGeneration;
      hoveredBlockId = null;
      activeBackend = null;
      state = "recovering";
      syncStatusDom();
      deliverBatch(null, "context-loss", [
        {
          code: "context-lost",
          severity: "warning",
          message: `Graphics context lost on ${requestedBackend}; transitioning to Canvas fallback.`,
        },
      ]);

      await initBackendWithFallback(true, failureHooks);
      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance was disposed." },
          ],
        };
      }

      if (adapter !== null) {
        const renderedSelection = selectedBlockId;
        const recoveryGen = committedGeneration;
        try {
          await (adapter as RendererAdapter).render(geometry, buildRenderState(recoveryGen));
          // If semantic selection changed during recovery render, re-render with updated selection!
          if (!disposed && selectedBlockId !== renderedSelection && adapter !== null) {
            await (adapter as RendererAdapter).render(
              geometry,
              buildRenderState(committedGeneration),
            );
          }
          state = geometry.status === "suspended" ? "suspended" : "ready";
          syncStatusDom();
          deliverBatch(null, "recovered-to-canvas");
          return { ok: true, value: makeStatus(), diagnostics: [] };
        } catch (err) {
          (adapter as RendererAdapter).dispose();
          adapter = null;
          activeBackend = null;
          diagnostics = [
            ...diagnostics,
            {
              code: "fallback-render-failed",
              severity: "error",
              message: `Fallback render failed: ${err instanceof Error ? err.message : String(err)}`,
            },
          ];
        }
      }

      state = "render-error";
      activeBackend = null;
      syncStatusDom();
      deliverBatch(null, "render-error");
      return { ok: true, value: makeStatus(), diagnostics: [...diagnostics] };
    },

    on<K extends keyof ChartControllerEventMap>(
      event: K,
      listener: (payload: ChartControllerEventMap[K]) => void,
    ): ChartOperationResult<() => void> {
      if (disposed) {
        return {
          ok: false,
          diagnostics: [
            { code: "disposed-instance", severity: "error", message: "Instance is disposed." },
          ],
        };
      }
      const list = listeners[event] as Array<(payload: ChartControllerEventMap[K]) => void>;
      list.push(listener);
      let unsubscribed = false;
      const unsubscribe = (): void => {
        if (unsubscribed) return;
        unsubscribed = true;
        const idx = list.indexOf(listener);
        if (idx >= 0) list.splice(idx, 1);
      };
      return { ok: true, value: unsubscribe, diagnostics: [] };
    },

    dispose(): ChartOperationResult<null> {
      if (disposed) {
        return { ok: true, value: null, diagnostics: [] };
      }
      disposed = true;
      state = "disposed";
      activeBackend = null;
      selectedBlockId = null;
      hoveredBlockId = null;
      committedGeneration = ++pendingGeneration;
      revisionRegistry.clear();
      listeners.selectionchange.length = 0;
      listeners.statuschange.length = 0;
      listeners.diagnostic.length = 0;

      if (adapter) {
        adapter.dispose();
        adapter = null;
      }
      if (dom) {
        dom.detachListeners();
        dom.root.remove();
        dom = null;
      }
      return { ok: true, value: null, diagnostics: [] };
    },
  };

  // 3. Populate semantic list & initialize graphics backend (with automatic Canvas fallback on failure)
  if (dom) {
    const tRebuildStart = performance.now();
    rebuildBlockListDom();
    initialSemanticControlsMs += Math.max(0, performance.now() - tRebuildStart);
  }
  await initBackendWithFallback(false, failureHooks);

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
    if (dom) {
      const tStatusStart = performance.now();
      syncStatusDom();
      initialSemanticControlsMs += Math.max(0, performance.now() - tStatusStart);
    }
  }

  params.onInitTimings?.({
    layoutMs: initialLayoutMs,
    semanticControlsMs: initialSemanticControlsMs,
  });

  return { ok: true, value: controller, diagnostics: [...diagnostics] };
}
