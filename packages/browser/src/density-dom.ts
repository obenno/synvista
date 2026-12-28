import {
  densityBpToX,
  densityXToBp,
  type DensityBin,
  type DensityGeometry,
} from "@axonflux/synvista-core";
import type { DensityBrushRange, DensityBrushWindow } from "./density-types.js";
import type { SurfaceMetrics } from "./renderer-types.js";
import { formatGenomicRange, type TooltipAnchor, type TooltipContent } from "./tooltip.js";
import type { ChartLifecycleState } from "./types.js";
import { qualifiedSequenceKey } from "./validation.js";
import { mountViewportHost, type ValidatedHostContainer } from "./viewport-host.js";

const HANDLE_HIT_PX = 6;
const MIN_DRAG_PX = 2;

export interface DensityDomProjection {
  readonly label: string;
  readonly state: ChartLifecycleState;
  readonly geometry: DensityGeometry;
  readonly brushWindow: DensityBrushWindow | null;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly labelColor: string;
  readonly tickLabelColor: string;
  readonly emptyLabelColor: string;
  readonly errorMessage: string | null;
  readonly showControls: boolean;
  readonly showSummary: boolean;
}

export interface DensityViewportCallbacks {
  readonly getCanvas: () => HTMLCanvasElement | null;
  readonly getGeometry: () => DensityGeometry;
  readonly getBrushWindow: () => DensityBrushWindow | null;
  readonly isSnapToBins: () => boolean;
  readonly isInNotification: () => boolean;
  readonly onPointerHover: (cssX: number, cssY: number) => void;
  readonly onPointerLeave: () => void;
  readonly onBrushPreview: (range: DensityBrushRange | null) => void;
  readonly onBrushCommit: (range: DensityBrushRange | null, reason: "pointer" | "keyboard") => void;
  readonly onResizeObserved: () => void;
  readonly onDprChanged: () => void;
}

export interface DensityViewportPort {
  readonly canvasSlot: HTMLElement;
  measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics;
  getSurface(): SurfaceMetrics;
  isSuspended(): boolean;
  setSurface(surface: SurfaceMetrics): void;
  showTooltip(content: TooltipContent, anchor: TooltipAnchor): void;
  hideTooltip(): void;
  sync(projection: DensityDomProjection): void;
  enableObservers(autoSize: boolean, dpr: number): void;
  reconcileObservers(autoSize: boolean, dpr: number): void;
  destroy(): void;
}

function formatInteger(value: number): string {
  return String(Math.trunc(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function formatDensityBinTooltip(
  bin: DensityBin,
  geometry: DensityGeometry,
  sequenceName: string,
  brushWindow: DensityBrushWindow | null,
): TooltipContent {
  const metricLabel = geometry.metric === "feature-count" ? "Features" : "Anchors";
  const fields = [
    { label: "Interval", value: formatGenomicRange(bin.start, bin.end) },
    { label: metricLabel, value: formatInteger(bin.count) },
    { label: "Bin", value: `${bin.index + 1} / ${geometry.bins.length}` },
  ];
  if (brushWindow !== null) {
    fields.push({
      label: "Brush",
      value: formatGenomicRange(brushWindow.start, brushWindow.end),
    });
  }
  return {
    title: `${sequenceName} (${geometry.side})`,
    fields,
  };
}

function resolveSequenceName(
  geometry: DensityGeometry,
  labels: Readonly<Record<string, string>>,
): string {
  if (!geometry.sequence) return geometry.side === "query" ? "Query" : "Subject";
  const { assemblyId, sequenceId } = geometry.sequence;
  const qual = qualifiedSequenceKey(assemblyId, sequenceId);
  if (Object.hasOwn(labels, qual) && labels[qual]!.length > 0) return labels[qual]!;
  if (Object.hasOwn(labels, sequenceId) && labels[sequenceId]!.length > 0)
    return labels[sequenceId]!;
  if (geometry.sequenceLabel !== null && geometry.sequenceLabel.length > 0) {
    return geometry.sequenceLabel;
  }
  return sequenceId;
}

function snapRangeToBins(
  geometry: DensityGeometry,
  rawStart: number,
  rawEnd: number,
): DensityBrushRange {
  const domain = geometry.domain!;
  const bins = geometry.bins;
  if (bins.length === 0) {
    const s = Math.max(domain.start, Math.min(domain.end - 1, Math.round(rawStart)));
    const e = Math.max(s + 1, Math.min(domain.end, Math.round(rawEnd)));
    return { start: s, end: e };
  }
  let startIdx = 0;
  let bestStartDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < bins.length; i++) {
    const dist = Math.abs(bins[i]!.start - rawStart);
    if (dist < bestStartDist) {
      bestStartDist = dist;
      startIdx = i;
    }
  }
  let endIdx = startIdx;
  let bestEndDist = Number.POSITIVE_INFINITY;
  for (let i = startIdx; i < bins.length; i++) {
    const dist = Math.abs(bins[i]!.end - rawEnd);
    if (dist < bestEndDist) {
      bestEndDist = dist;
      endIdx = i;
    }
  }
  return {
    start: bins[startIdx]!.start,
    end: bins[endIdx]!.end,
  };
}

function normalizeContinuousRange(
  geometry: DensityGeometry,
  a: number,
  b: number,
  snapToBins: boolean,
): DensityBrushRange {
  const domain = geometry.domain!;
  const lo = Math.max(domain.start, Math.min(a, b));
  const hi = Math.min(domain.end, Math.max(a, b));
  if (snapToBins) {
    return snapRangeToBins(geometry, lo, hi);
  }
  let start = Math.round(lo);
  let end = Math.round(hi);
  if (start >= domain.end) start = domain.end - 1;
  if (start < domain.start) start = domain.start;
  if (end <= start) end = Math.min(domain.end, start + 1);
  if (end <= start) start = Math.max(domain.start, end - 1);
  return { start, end };
}

type DragState =
  | {
      readonly mode: "create";
      readonly anchorBp: number;
      readonly startCssX: number;
      moved: boolean;
    }
  | {
      readonly mode: "move";
      readonly startCssX: number;
      readonly initialStart: number;
      readonly initialEnd: number;
      moved: boolean;
    }
  | {
      readonly mode: "resize-start";
      readonly fixedEnd: number;
      readonly startCssX: number;
      moved: boolean;
    }
  | {
      readonly mode: "resize-end";
      readonly fixedStart: number;
      readonly startCssX: number;
      moved: boolean;
    };

export function mountDensityViewport(
  validatedHost: ValidatedHostContainer,
  instanceId: string,
  initialLabel: string,
  callbacks: DensityViewportCallbacks,
): DensityViewportPort {
  let controlsEl!: HTMLElement;
  let brushControlEl!: HTMLElement;
  let clearBrushBtn!: HTMLButtonElement;
  let brushSummaryEl!: HTMLElement;
  let hintEl!: HTMLElement;

  const host = mountViewportHost(validatedHost, {
    instanceId,
    initialLabel,
    overlayRole: "density-labels",
    overlayAriaHidden: true,
    overlayPointerEvents: "none",
    mountControls(root, doc) {
      controlsEl = doc.createElement("div");
      controlsEl.setAttribute("data-role", "density-controls");
      controlsEl.style.display = "flex";
      controlsEl.style.alignItems = "center";
      controlsEl.style.gap = "8px";
      controlsEl.style.marginTop = "4px";
      controlsEl.style.fontFamily = "system-ui, -apple-system, sans-serif";
      controlsEl.style.fontSize = "12px";

      brushControlEl = doc.createElement("div");
      brushControlEl.setAttribute("data-role", "brush-control");
      brushControlEl.setAttribute("data-synvista-focusable", "true");
      brushControlEl.setAttribute("tabindex", "0");
      brushControlEl.setAttribute("role", "group");
      brushControlEl.setAttribute(
        "aria-label",
        `${initialLabel} brush controls (ArrowLeft/Right move, Shift+Arrow resize end, Alt+Arrow resize start, Home/End snap, Escape clear)`,
      );
      brushControlEl.style.padding = "2px 6px";
      brushControlEl.style.borderRadius = "4px";
      brushControlEl.style.border = "1px solid #cbd5e1";
      brushControlEl.style.background = "#f8fafc";
      brushControlEl.style.color = "#0f172a";
      brushControlEl.textContent = "Brush";

      brushSummaryEl = doc.createElement("span");
      brushSummaryEl.setAttribute("data-role", "brush-summary");
      brushSummaryEl.textContent = "Brush: none";

      clearBrushBtn = doc.createElement("button") as HTMLButtonElement;
      clearBrushBtn.type = "button";
      clearBrushBtn.setAttribute("type", "button");
      clearBrushBtn.setAttribute("data-role", "clear-brush");
      clearBrushBtn.setAttribute("data-synvista-focusable", "true");
      clearBrushBtn.textContent = "Clear brush";
      clearBrushBtn.disabled = true;
      clearBrushBtn.setAttribute("disabled", "true");

      controlsEl.appendChild(brushControlEl);
      controlsEl.appendChild(clearBrushBtn);
      controlsEl.appendChild(brushSummaryEl);
      hintEl = doc.createElement("span");
      hintEl.setAttribute("data-role", "brush-hint");
      hintEl.textContent =
        "Drag to replace a full brush. For a smaller brush, drag inside to move or drag an edge to resize. Shift + arrow adjusts the end, Alt + arrow the start. Escape clears.";
      controlsEl.style.flexWrap = "wrap";
      controlsEl.appendChild(hintEl);
      root.appendChild(controlsEl);
    },
    callbacks: {
      getCanvas: callbacks.getCanvas,
      isInNotification: callbacks.isInNotification,
      onPointerHover: (cssX, cssY) => {
        if (!dragState) {
          callbacks.onPointerHover(cssX, cssY);
        }
      },
      onPointerLeave: () => {
        if (!dragState) {
          callbacks.onPointerLeave();
        }
      },
      onResizeObserved: callbacks.onResizeObserved,
      onDprChanged: callbacks.onDprChanged,
    },
  });

  const canvasHost = host.canvasHost;
  canvasHost.style.cursor = "crosshair";
  canvasHost.style.touchAction = "none";
  canvasHost.style.userSelect = "none";

  let destroyed = false;
  let dragState: DragState | null = null;
  let lastOverlayKey = "";

  const computeDragRange = (
    drag: DragState,
    cssX: number,
    geometry: DensityGeometry,
  ): DensityBrushRange | null => {
    if (geometry.status !== "ready" || geometry.domain === null || !(geometry.pxPerBp > 0)) {
      return null;
    }
    const domain = geometry.domain;
    const snap = callbacks.isSnapToBins();
    const curBp = densityXToBp(geometry, cssX);
    if (curBp === null) return null;

    if (drag.mode === "create") {
      return normalizeContinuousRange(geometry, drag.anchorBp, curBp, snap);
    }
    if (drag.mode === "resize-start") {
      return normalizeContinuousRange(geometry, curBp, drag.fixedEnd, snap);
    }
    if (drag.mode === "resize-end") {
      return normalizeContinuousRange(geometry, drag.fixedStart, curBp, snap);
    }
    // Move mode: preserve exact bp width clamped inside domain
    const deltaBp = (cssX - drag.startCssX) / geometry.pxPerBp;
    const width = drag.initialEnd - drag.initialStart;
    let newStart = Math.round(drag.initialStart + deltaBp);
    if (newStart < domain.start) newStart = domain.start;
    if (newStart + width > domain.end) newStart = domain.end - width;
    if (snap) {
      return snapRangeToBins(geometry, newStart, newStart + width);
    }
    return { start: newStart, end: newStart + width };
  };

  const doc = canvasHost.ownerDocument;
  const win = doc?.defaultView ?? null;

  const onPointerDown = (ev: Event): void => {
    if (destroyed) return;
    const pe = ev as {
      button?: number;
      clientX?: number;
      clientY?: number;
      pointerId?: number;
      preventDefault?: () => void;
    };
    if (typeof pe.button === "number" && pe.button !== 0) return;
    if (typeof pe.clientX !== "number" || typeof pe.clientY !== "number") return;

    const coords = host.mapClientToCss(pe.clientX, pe.clientY);
    if (!coords) return;

    const geometry = callbacks.getGeometry();
    if (geometry.status !== "ready" || geometry.domain === null || !(geometry.pxPerBp > 0)) return;
    const plot = geometry.plotArea;
    if (
      coords.cssX < plot.x - HANDLE_HIT_PX ||
      coords.cssX > plot.x + plot.width + HANDLE_HIT_PX ||
      coords.cssY < plot.y ||
      coords.cssY > plot.y + plot.height
    ) {
      return;
    }

    if (typeof pe.preventDefault === "function") pe.preventDefault();
    host.tooltip.hide();

    const active = callbacks.getBrushWindow();
    if (active !== null) {
      const bx0 = densityBpToX(geometry, active.start);
      const bx1 = densityBpToX(geometry, active.end);
      if (bx0 !== null && bx1 !== null) {
        if (Math.abs(coords.cssX - bx0) <= HANDLE_HIT_PX) {
          dragState = {
            mode: "resize-start",
            fixedEnd: active.end,
            startCssX: coords.cssX,
            moved: false,
          };
        } else if (Math.abs(coords.cssX - bx1) <= HANDLE_HIT_PX) {
          dragState = {
            mode: "resize-end",
            fixedStart: active.start,
            startCssX: coords.cssX,
            moved: false,
          };
        } else if (
          coords.cssX > bx0 &&
          coords.cssX < bx1 &&
          (active.start !== geometry.domain?.start || active.end !== geometry.domain.end)
        ) {
          dragState = {
            mode: "move",
            startCssX: coords.cssX,
            initialStart: active.start,
            initialEnd: active.end,
            moved: false,
          };
        }
      }
    }

    if (!dragState) {
      const anchorBp = densityXToBp(geometry, coords.cssX);
      if (anchorBp === null) return;
      dragState = {
        mode: "create",
        anchorBp,
        startCssX: coords.cssX,
        moved: false,
      };
    }

    if (
      typeof pe.pointerId === "number" &&
      typeof (canvasHost as { setPointerCapture?: (id: number) => void }).setPointerCapture ===
        "function"
    ) {
      try {
        (canvasHost as { setPointerCapture: (id: number) => void }).setPointerCapture(pe.pointerId);
      } catch {
        // Ignore pointer capture errors on synthetic events
      }
    }
  };

  const onDragPointerMove = (ev: Event): void => {
    if (destroyed || !dragState) return;
    const pe = ev as { clientX?: number; clientY?: number };
    if (typeof pe.clientX !== "number" || typeof pe.clientY !== "number") return;
    const coords = host.mapClientToCss(pe.clientX, pe.clientY);
    if (!coords) return;

    if (!dragState.moved && Math.abs(coords.cssX - dragState.startCssX) >= MIN_DRAG_PX) {
      dragState.moved = true;
    }
    if (!dragState.moved) return;

    const geometry = callbacks.getGeometry();
    const range = computeDragRange(dragState, coords.cssX, geometry);
    if (range !== null) {
      callbacks.onBrushPreview(range);
    }
  };

  const finishDrag = (ev: Event): void => {
    if (destroyed || !dragState) return;
    const activeDrag = dragState;
    dragState = null;

    const pe = ev as { clientX?: number; clientY?: number; pointerId?: number };
    if (
      typeof pe.pointerId === "number" &&
      typeof (canvasHost as { releasePointerCapture?: (id: number) => void })
        .releasePointerCapture === "function"
    ) {
      try {
        (canvasHost as { releasePointerCapture: (id: number) => void }).releasePointerCapture(
          pe.pointerId,
        );
      } catch {
        // Ignore release errors
      }
    }

    const geometry = callbacks.getGeometry();
    if (!activeDrag.moved) {
      if (activeDrag.mode === "create" && callbacks.getBrushWindow() !== null) {
        callbacks.onBrushCommit(null, "pointer");
      }
      return;
    }

    if (typeof pe.clientX === "number" && typeof pe.clientY === "number") {
      const coords = host.mapClientToCss(pe.clientX, pe.clientY);
      if (coords) {
        const range = computeDragRange(activeDrag, coords.cssX, geometry);
        if (range !== null) {
          callbacks.onBrushCommit(range, "pointer");
          return;
        }
      }
    }

    const current = callbacks.getBrushWindow();
    if (current !== null) {
      callbacks.onBrushCommit({ start: current.start, end: current.end }, "pointer");
    }
  };

  const onBrushKeyDown = (ev: Event): void => {
    if (destroyed) return;
    const ke = ev as {
      key?: string;
      shiftKey?: boolean;
      altKey?: boolean;
      preventDefault?: () => void;
    };
    const key = ke.key;
    if (!key) return;

    const geometry = callbacks.getGeometry();
    if (geometry.status !== "ready" || geometry.domain === null) return;
    const domain = geometry.domain;
    const span = domain.end - domain.start;
    if (!(span > 0)) return;

    const active = callbacks.getBrushWindow();
    const snap = callbacks.isSnapToBins();
    const baseStep = snap ? Math.max(1, geometry.binSizeBp) : Math.max(1, Math.round(span / 100));

    if (key === "Escape" || key === "Delete" || key === "Backspace") {
      if (typeof ke.preventDefault === "function") ke.preventDefault();
      if (active !== null) {
        callbacks.onBrushCommit(null, "keyboard");
      }
      return;
    }

    if (key === "Home" || key === "End") {
      if (typeof ke.preventDefault === "function") ke.preventDefault();
      const width = active ? active.end - active.start : Math.max(1, Math.round(span * 0.2));
      const clampedW = Math.min(span, Math.max(1, width));
      const rawStart = key === "Home" ? domain.start : domain.end - clampedW;
      const range = normalizeContinuousRange(geometry, rawStart, rawStart + clampedW, snap);
      callbacks.onBrushCommit(range, "keyboard");
      return;
    }

    if (key !== "ArrowLeft" && key !== "ArrowRight") return;
    if (typeof ke.preventDefault === "function") ke.preventDefault();

    const dir = key === "ArrowRight" ? 1 : -1;
    if (active === null) {
      // Create an initial brush window spanning 20% of the domain (or 1 bin when snapped)
      const initW = snap ? Math.max(1, geometry.binSizeBp) : Math.max(1, Math.round(span * 0.2));
      const start = dir > 0 ? domain.start : Math.max(domain.start, domain.end - initW);
      const range = normalizeContinuousRange(
        geometry,
        start,
        Math.min(domain.end, start + initW),
        snap,
      );
      callbacks.onBrushCommit(range, "keyboard");
      return;
    }

    if (ke.shiftKey) {
      // Resize right edge
      const nextEnd = Math.max(active.start + 1, Math.min(domain.end, active.end + dir * baseStep));
      const range = normalizeContinuousRange(geometry, active.start, nextEnd, snap);
      callbacks.onBrushCommit(range, "keyboard");
      return;
    }

    if (ke.altKey) {
      // Resize left edge
      const nextStart = Math.max(
        domain.start,
        Math.min(active.end - 1, active.start + dir * baseStep),
      );
      const range = normalizeContinuousRange(geometry, nextStart, active.end, snap);
      callbacks.onBrushCommit(range, "keyboard");
      return;
    }

    // Nudge whole brush window preserving width
    const width = active.end - active.start;
    let nextStart = active.start + dir * baseStep;
    if (nextStart < domain.start) nextStart = domain.start;
    if (nextStart + width > domain.end) nextStart = domain.end - width;
    const range = normalizeContinuousRange(geometry, nextStart, nextStart + width, snap);
    callbacks.onBrushCommit(range, "keyboard");
  };

  const onClearClick = (): void => {
    if (destroyed) return;
    if (callbacks.getBrushWindow() !== null) {
      callbacks.onBrushCommit(null, "pointer");
    }
  };

  canvasHost.addEventListener("pointerdown", onPointerDown);
  canvasHost.addEventListener("pointermove", onDragPointerMove);
  canvasHost.addEventListener("pointerup", finishDrag);
  canvasHost.addEventListener("pointercancel", finishDrag);
  if (win && typeof win.addEventListener === "function") {
    win.addEventListener("pointermove", onDragPointerMove);
    win.addEventListener("pointerup", finishDrag);
  }
  brushControlEl.addEventListener("keydown", onBrushKeyDown);
  clearBrushBtn.addEventListener("click", onClearClick);

  const renderOverlayLabels = (projection: DensityDomProjection): void => {
    const { geometry, state, sequenceLabels, labelColor, tickLabelColor, emptyLabelColor } =
      projection;
    if (state === "suspended" || state === "render-error" || geometry.status !== "ready") {
      if (lastOverlayKey !== "") {
        host.clearOverlay();
        lastOverlayKey = "";
      }
      host.setOverlayVisible(false);
      return;
    }
    host.setOverlayVisible(true);

    const seqName = resolveSequenceName(geometry, sequenceLabels);
    const key = [
      geometry.width,
      geometry.height,
      geometry.displayMode,
      geometry.metric,
      geometry.totalCount,
      geometry.maxCount,
      geometry.emptyLabel ?? "",
      geometry.domain ? `${geometry.domain.start}-${geometry.domain.end}` : "none",
      seqName,
      labelColor,
      tickLabelColor,
      emptyLabelColor,
      geometry.ticks.map((t) => `${t.x}:${t.label}`).join(","),
    ].join("|");
    if (key === lastOverlayKey) return;
    lastOverlayKey = key;

    const nodes: HTMLElement[] = [];
    const plot = geometry.plotArea;

    if (geometry.domain !== null) {
      const headerEl = doc.createElement("div");
      headerEl.setAttribute("data-role", "density-header");
      headerEl.style.position = "absolute";
      headerEl.style.left = `${plot.x}px`;
      headerEl.style.top = `${Math.max(2, plot.y - 18)}px`;
      headerEl.style.fontFamily = "system-ui, -apple-system, sans-serif";
      headerEl.style.fontSize = "11px";
      headerEl.style.maxWidth = `${Math.max(0, plot.width - (geometry.displayMode === "bars" ? 64 : 0))}px`;
      headerEl.style.overflow = "hidden";
      headerEl.style.textOverflow = "ellipsis";
      headerEl.style.fontWeight = "600";
      headerEl.style.color = labelColor;
      headerEl.style.whiteSpace = "nowrap";
      const metricLabel = geometry.metric === "feature-count" ? "Features" : "Anchors";
      headerEl.textContent = `${seqName} · ${formatInteger(geometry.domain.start)}–${formatInteger(geometry.domain.end)} · ${metricLabel}: ${formatInteger(geometry.totalCount)}`;
      nodes.push(headerEl);

      if (geometry.displayMode === "bars") {
        const maxEl = doc.createElement("div");
        maxEl.setAttribute("data-role", "density-max");
        maxEl.style.position = "absolute";
        maxEl.style.right = `${Math.max(0, geometry.width - (plot.x + plot.width))}px`;
        maxEl.style.top = `${Math.max(3, plot.y - 16)}px`;
        maxEl.style.fontFamily = "system-ui, -apple-system, sans-serif";
        maxEl.style.fontSize = "9px";
        maxEl.style.color = tickLabelColor;
        maxEl.style.whiteSpace = "nowrap";
        maxEl.textContent = `max ${formatInteger(geometry.maxCount)}`;
        nodes.push(maxEl);
      }

      let lastRight = Number.NEGATIVE_INFINITY;
      for (const tick of geometry.ticks) {
        const approxHalfW = tick.label.length * 3.2;
        if (tick.x - approxHalfW < lastRight + 6) continue;
        const tickEl = doc.createElement("div");
        tickEl.setAttribute("data-role", "density-tick");
        tickEl.style.position = "absolute";
        tickEl.style.top = `${geometry.axisY + 5}px`;
        tickEl.style.fontFamily = "system-ui, -apple-system, sans-serif";
        tickEl.style.fontSize = "9px";
        tickEl.style.color = tickLabelColor;
        tickEl.style.whiteSpace = "nowrap";
        if (tick.x <= plot.x + 8) {
          tickEl.style.left = `${tick.x}px`;
        } else if (tick.x >= plot.x + plot.width - 8) {
          tickEl.style.left = `${tick.x}px`;
          tickEl.style.transform = "translateX(-100%)";
        } else {
          tickEl.style.left = `${tick.x}px`;
          tickEl.style.transform = "translateX(-50%)";
        }
        tickEl.textContent = tick.label;
        nodes.push(tickEl);
        lastRight = tick.x + approxHalfW;
      }
    }

    if (geometry.emptyLabel !== null) {
      const emptyEl = doc.createElement("div");
      emptyEl.setAttribute("data-role", "empty-label");
      emptyEl.style.position = "absolute";
      emptyEl.style.left = "50%";
      emptyEl.style.top = "50%";
      emptyEl.style.transform = "translate(-50%, -50%)";
      emptyEl.style.fontFamily = "system-ui, -apple-system, sans-serif";
      emptyEl.style.fontSize = "13px";
      emptyEl.style.color = emptyLabelColor;
      emptyEl.textContent = geometry.emptyLabel;
      nodes.push(emptyEl);
    }

    host.overlaySlot.replaceChildren(...nodes);
  };

  return {
    canvasSlot: host.canvasSlot,

    measureSurface: host.measureSurface,
    getSurface: host.getSurface,
    isSuspended: host.isSuspended,
    setSurface: host.setSurface,
    showTooltip: (content, anchor) => host.tooltip.show(content, anchor),
    hideTooltip: () => host.tooltip.hide(),

    sync(projection: DensityDomProjection): void {
      if (destroyed) return;
      host.setLabel(projection.label);
      brushControlEl.setAttribute(
        "aria-label",
        `${projection.label} brush controls (ArrowLeft/Right move, Shift+Arrow resize end, Alt+Arrow resize start, Home/End snap, Escape clear)`,
      );

      controlsEl.style.display =
        projection.showControls || projection.showSummary ? "flex" : "none";
      brushControlEl.style.display = projection.showControls ? "" : "none";
      clearBrushBtn.style.display = projection.showControls ? "" : "none";
      brushSummaryEl.style.display = projection.showSummary ? "" : "none";
      hintEl.style.display = projection.showSummary ? "" : "none";
      host.setSummaryVisible(projection.showSummary);

      const bw = projection.brushWindow;
      if (bw !== null) {
        brushSummaryEl.textContent = `Brush: ${formatGenomicRange(bw.start, bw.end)}`;
        clearBrushBtn.disabled = false;
        clearBrushBtn.removeAttribute?.("disabled");
      } else {
        brushSummaryEl.textContent = "Brush: none";
        clearBrushBtn.disabled = true;
        clearBrushBtn.setAttribute("disabled", "true");
      }

      renderOverlayLabels(projection);

      const g = projection.geometry;
      const metricName = g.metric === "feature-count" ? "features" : "anchors";
      host.setStatusText(
        `${projection.label}: ${projection.state}, ${g.bins.length} bins, ${formatInteger(g.totalCount)} ${metricName}` +
          (bw !== null ? `, brush ${bw.start}–${bw.end}` : ""),
      );
      host.setErrorText(projection.errorMessage);
    },

    enableObservers: host.enableObservers,
    reconcileObservers: host.reconcileObservers,

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      dragState = null;
      canvasHost.removeEventListener("pointerdown", onPointerDown);
      canvasHost.removeEventListener("pointermove", onDragPointerMove);
      canvasHost.removeEventListener("pointerup", finishDrag);
      canvasHost.removeEventListener("pointercancel", finishDrag);
      if (win && typeof win.removeEventListener === "function") {
        win.removeEventListener("pointermove", onDragPointerMove);
        win.removeEventListener("pointerup", finishDrag);
      }
      brushControlEl.removeEventListener("keydown", onBrushKeyDown);
      clearBrushBtn.removeEventListener("click", onClearClick);
      host.destroy();
    },
  };
}
