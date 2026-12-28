import type {
  MicroFeatureGlyph,
  MicroGeometry,
  MicroRibbon,
  MicroTrack,
} from "@axonflux/synvista-core";
import { microLayoutToScreenX, microPlotFrame } from "./micro-math.js";
import type {
  MicroSelectionReference,
  MicroZoomState,
  ResolvedMicroChartStyle,
} from "./micro-types.js";
import type { SurfaceMetrics } from "./renderer-types.js";
import { formatGenomicRange, type TooltipAnchor, type TooltipContent } from "./tooltip.js";
import { qualifiedSequenceKey } from "./validation.js";
import {
  mountViewportHost,
  type ValidatedHostContainer,
  type ViewportHost,
} from "./viewport-host.js";

export interface MicroViewportCallbacks {
  readonly getCanvas: () => HTMLCanvasElement | null;
  readonly isInNotification: () => boolean;
  readonly onPointerHover: (cssX: number, cssY: number) => void;
  readonly onPointerLeave: () => void;
  readonly onCanvasClick: (cssX: number, cssY: number) => void;
  readonly onWheelZoom: (deltaY: number, cssX: number) => void;
  readonly onDragPan: (deltaCssX: number) => void;
  readonly onSelectItemValue: (encodedValue: string) => void;
  readonly onClearSelection: (reason: "keyboard" | "pointer") => void;
  readonly onZoomStep: (factor: number) => void;
  readonly onZoomReset: () => void;
  readonly onResizeObserved: () => void;
  readonly onDprChanged: () => void;
}

export interface MicroViewport {
  readonly root: HTMLElement;
  readonly canvasSlot: HTMLElement;
  readonly overlaySlot: HTMLElement;
  measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics;
  getSurface(): SurfaceMetrics;
  isSuspended(): boolean;
  setSurface(surface: SurfaceMetrics): void;
  setLabel(label: string): void;
  setStatusText(text: string): void;
  setErrorText(text: string | null): void;
  setOverlayVisible(visible: boolean): void;
  showTooltip(content: TooltipContent, anchor: TooltipAnchor): void;
  hideTooltip(): void;
  syncOverlays(
    geometry: MicroGeometry,
    zoom: MicroZoomState,
    style: ResolvedMicroChartStyle,
    sequenceLabels: Readonly<Record<string, string>>,
  ): void;
  syncControls(
    geometry: MicroGeometry,
    selection: MicroSelectionReference | null,
    zoom: MicroZoomState,
    showControls: boolean,
    showSummary: boolean,
  ): void;
  enableObservers(autoSize: boolean, dpr: number): void;
  reconcileObservers(autoSize: boolean, dpr: number): void;
  destroy(): void;
}

function formatStrandLabel(strand: "forward" | "reverse" | "unknown"): string {
  if (strand === "forward") return "Forward (+)";
  if (strand === "reverse") return "Reverse (-)";
  return "Unknown (.)";
}

function formatPairOrientationLabel(orientation: "forward" | "reverse" | "unknown"): string {
  if (orientation === "forward") return "Forward (same strand)";
  if (orientation === "reverse") return "Reverse (opposite strand)";
  return "Unknown strand";
}

export function formatMicroFeatureTooltip(
  feature: MicroFeatureGlyph,
  sequenceLabel: string,
): TooltipContent {
  const title =
    feature.label && feature.label !== feature.featureId
      ? `${feature.label} (${feature.featureId})`
      : feature.featureId;
  return {
    title,
    fields: [
      { label: "Track", value: feature.side === "query" ? "Query" : "Subject" },
      { label: "Sequence", value: sequenceLabel },
      { label: "Interval", value: formatGenomicRange(feature.start, feature.end) },
      { label: "Strand", value: formatStrandLabel(feature.strand) },
      { label: "Kind", value: feature.kind },
    ],
  };
}

export function formatMicroPairTooltip(ribbon: MicroRibbon): TooltipContent {
  return {
    title: `${ribbon.queryFeature.featureId} ↔ ${ribbon.subjectFeature.featureId}`,
    fields: [
      { label: "Pair", value: ribbon.pairId },
      { label: "Orientation", value: formatPairOrientationLabel(ribbon.orientation) },
      { label: "Query strand", value: formatStrandLabel(ribbon.queryStrand) },
      { label: "Subject strand", value: formatStrandLabel(ribbon.subjectStrand) },
    ],
  };
}

function resolveTrackLabel(
  track: MicroTrack,
  sequenceLabels: Readonly<Record<string, string>>,
): string {
  const qualified = qualifiedSequenceKey(track.sequence.assemblyId, track.sequence.sequenceId);
  if (Object.hasOwn(sequenceLabels, qualified)) return sequenceLabels[qualified]!;
  if (Object.hasOwn(sequenceLabels, track.sequence.sequenceId)) {
    return sequenceLabels[track.sequence.sequenceId]!;
  }
  return track.label ?? track.sequence.sequenceId;
}

export function encodeMicroSelectionValue(selection: MicroSelectionReference | null): string {
  if (!selection) return "";
  if (selection.kind === "pair") return `pair:${selection.pairId}`;
  return `feature:${selection.feature.annotationSetId}\0${selection.feature.featureId}`;
}

export function decodeMicroSelectionValue(
  encoded: string,
):
  | { readonly kind: "clear" }
  | { readonly kind: "pair"; readonly pairId: string }
  | { readonly kind: "feature"; readonly annotationSetId: string; readonly featureId: string } {
  if (encoded === "") return { kind: "clear" };
  if (encoded.startsWith("pair:")) {
    return { kind: "pair", pairId: encoded.slice("pair:".length) };
  }
  if (encoded.startsWith("feature:")) {
    const rest = encoded.slice("feature:".length);
    const sep = rest.indexOf("\0");
    if (sep > 0) {
      return {
        kind: "feature",
        annotationSetId: rest.slice(0, sep),
        featureId: rest.slice(sep + 1),
      };
    }
  }
  return { kind: "clear" };
}

export function mountMicroViewport(
  validatedHost: ValidatedHostContainer,
  instanceId: string,
  initialLabel: string,
  callbacks: MicroViewportCallbacks,
): MicroViewport {
  let selectEl!: HTMLSelectElement;
  let clearBtn!: HTMLButtonElement;
  let zoomInBtn!: HTMLButtonElement;
  let zoomOutBtn!: HTMLButtonElement;
  let zoomResetBtn!: HTMLButtonElement;
  let controlsEl!: HTMLElement;
  let detailsEl!: HTMLElement;

  let suppressedClick = false;
  let suppressedClickTimer: ReturnType<typeof setTimeout> | null = null;
  const clearSuppressedClick = (): void => {
    suppressedClick = false;
    if (suppressedClickTimer !== null) {
      clearTimeout(suppressedClickTimer);
      suppressedClickTimer = null;
    }
  };
  let dragging = false;
  let dragStartClientX = 0;
  let lastClientX = 0;
  let dragMovedPx = 0;

  const host: ViewportHost = mountViewportHost(validatedHost, {
    instanceId,
    initialLabel,
    overlayRole: "micro-labels",
    overlayAriaHidden: true,
    overlayPointerEvents: "none",
    mountControls(root, doc) {
      controlsEl = doc.createElement("div");
      controlsEl.setAttribute("data-role", "micro-controls");
      controlsEl.style.display = "flex";
      controlsEl.style.flexWrap = "wrap";
      controlsEl.style.alignItems = "center";
      controlsEl.style.gap = "8px";
      controlsEl.style.marginTop = "6px";

      selectEl = doc.createElement("select") as HTMLSelectElement;
      selectEl.id = `${instanceId}-micro-item-list`;
      selectEl.setAttribute("id", `${instanceId}-micro-item-list`);
      selectEl.setAttribute("data-role", "micro-item-list");
      selectEl.setAttribute("data-synvista-focusable", "1");
      selectEl.setAttribute("aria-label", `${initialLabel} features and anchor pairs`);

      clearBtn = doc.createElement("button") as HTMLButtonElement;
      clearBtn.type = "button";
      clearBtn.setAttribute("type", "button");
      clearBtn.setAttribute("data-role", "clear-selection");
      clearBtn.setAttribute("data-synvista-focusable", "1");
      clearBtn.textContent = "Clear selection";
      clearBtn.disabled = true;

      zoomOutBtn = doc.createElement("button") as HTMLButtonElement;
      zoomOutBtn.type = "button";
      zoomOutBtn.setAttribute("type", "button");
      zoomOutBtn.setAttribute("data-role", "zoom-out");
      zoomOutBtn.setAttribute("data-synvista-focusable", "1");
      zoomOutBtn.textContent = "Zoom out";

      zoomInBtn = doc.createElement("button") as HTMLButtonElement;
      zoomInBtn.type = "button";
      zoomInBtn.setAttribute("type", "button");
      zoomInBtn.setAttribute("data-role", "zoom-in");
      zoomInBtn.setAttribute("data-synvista-focusable", "1");
      zoomInBtn.textContent = "Zoom in";

      zoomResetBtn = doc.createElement("button") as HTMLButtonElement;
      zoomResetBtn.type = "button";
      zoomResetBtn.setAttribute("type", "button");
      zoomResetBtn.setAttribute("data-role", "zoom-reset");
      zoomResetBtn.setAttribute("data-synvista-focusable", "1");
      zoomResetBtn.textContent = "Reset zoom";

      detailsEl = doc.createElement("div");
      detailsEl.setAttribute("data-role", "selection-details");
      detailsEl.setAttribute("aria-live", "polite");
      detailsEl.textContent = "No selection";

      selectEl.style.maxWidth = "100%";
      controlsEl.appendChild(selectEl);
      controlsEl.appendChild(clearBtn);
      controlsEl.appendChild(zoomOutBtn);
      controlsEl.appendChild(zoomInBtn);
      controlsEl.appendChild(zoomResetBtn);
      controlsEl.appendChild(detailsEl);
      root.appendChild(controlsEl);
    },
    callbacks: {
      getCanvas: callbacks.getCanvas,
      isInNotification: callbacks.isInNotification,
      onPointerHover: (cssX, cssY) => {
        if (!dragging) callbacks.onPointerHover(cssX, cssY);
      },
      onPointerLeave: () => {
        dragging = false;
        callbacks.onPointerLeave();
      },
      onCanvasClick: (cssX, cssY) => {
        if (suppressedClick) {
          clearSuppressedClick();
          return;
        }
        callbacks.onCanvasClick(cssX, cssY);
      },
      onResizeObserved: callbacks.onResizeObserved,
      onDprChanged: callbacks.onDprChanged,
    },
  });

  const onWheel = (ev: Event): void => {
    const we = ev as {
      deltaY?: number;
      clientX?: number;
      clientY?: number;
      preventDefault?: () => void;
    };
    if (typeof we.deltaY !== "number" || we.deltaY === 0) return;
    if (typeof we.clientX !== "number" || typeof we.clientY !== "number") return;
    const coords = host.mapClientToCss(we.clientX, we.clientY);
    if (!coords) return;
    we.preventDefault?.();
    callbacks.onWheelZoom(we.deltaY, coords.cssX);
  };

  const onPointerDown = (ev: Event): void => {
    const pe = ev as { button?: number; clientX?: number };
    if (typeof pe.button === "number" && pe.button !== 0) return;
    if (typeof pe.clientX !== "number") return;
    clearSuppressedClick();
    dragging = true;
    dragStartClientX = pe.clientX;
    lastClientX = pe.clientX;
    dragMovedPx = 0;
  };

  const onPointerMoveDrag = (ev: Event): void => {
    if (!dragging) return;
    const pe = ev as { clientX?: number };
    if (typeof pe.clientX !== "number") return;
    const dx = pe.clientX - lastClientX;
    lastClientX = pe.clientX;
    dragMovedPx = Math.max(dragMovedPx, Math.abs(pe.clientX - dragStartClientX));
    if (Math.abs(dx) > 0) {
      callbacks.onDragPan(dx);
    }
  };

  const onPointerUp = (): void => {
    if (!dragging) return;
    dragging = false;
    if (dragMovedPx > 4) {
      clearSuppressedClick();
      suppressedClick = true;
      if (typeof setTimeout === "function") {
        suppressedClickTimer = setTimeout(() => {
          suppressedClick = false;
          suppressedClickTimer = null;
        }, 0);
      }
    }
  };

  const onPointerCancel = (ev: Event): void => {
    if (!dragging) return;
    dragging = false;
    dragMovedPx = 0;
    clearSuppressedClick();
    const pe = ev as { pointerId?: number };
    if (typeof pe.pointerId === "number") {
      const capHost = host.canvasHost as unknown as {
        hasPointerCapture?: (id: number) => boolean;
        releasePointerCapture?: (id: number) => void;
      };
      try {
        if (capHost.hasPointerCapture?.(pe.pointerId)) {
          capHost.releasePointerCapture?.(pe.pointerId);
        }
      } catch {
        // Ignore releasePointerCapture errors if pointer is not captured
      }
    }
  };

  const onSelectChange = (): void => {
    callbacks.onSelectItemValue(selectEl.value);
  };

  const onClearClick = (ev: Event): void => {
    const me = ev as { detail?: number };
    callbacks.onClearSelection(me.detail === 0 ? "keyboard" : "pointer");
  };

  const onZoomInClick = (): void => callbacks.onZoomStep(1.5);
  const onZoomOutClick = (): void => callbacks.onZoomStep(1 / 1.5);
  const onZoomResetClick = (): void => callbacks.onZoomReset();

  host.canvasHost.addEventListener("wheel", onWheel);
  host.canvasHost.addEventListener("pointerdown", onPointerDown);
  host.canvasHost.addEventListener("pointermove", onPointerMoveDrag);
  host.canvasHost.addEventListener("pointerup", onPointerUp);
  host.canvasHost.addEventListener("pointercancel", onPointerCancel);
  selectEl.addEventListener("change", onSelectChange);
  clearBtn.addEventListener("click", onClearClick);
  zoomInBtn.addEventListener("click", onZoomInClick);
  zoomOutBtn.addEventListener("click", onZoomOutClick);
  zoomResetBtn.addEventListener("click", onZoomResetClick);

  let lastOptionsSig = "";

  return {
    root: host.root,
    canvasSlot: host.canvasSlot,
    overlaySlot: host.overlaySlot,
    measureSurface: host.measureSurface,
    getSurface: host.getSurface,
    isSuspended: host.isSuspended,
    setSurface: host.setSurface,
    setLabel(label: string): void {
      host.setLabel(label);
      selectEl.setAttribute("aria-label", `${label} features and anchor pairs`);
    },
    setStatusText: host.setStatusText,
    setErrorText: host.setErrorText,
    setOverlayVisible: host.setOverlayVisible,
    showTooltip(content, anchor): void {
      host.tooltip.show(content, anchor);
    },
    hideTooltip(): void {
      host.tooltip.hide();
    },

    syncOverlays(geometry, zoom, style, sequenceLabels): void {
      const doc = host.overlaySlot.ownerDocument;
      if (geometry.status !== "ready" || host.isSuspended()) {
        host.clearOverlay();
        return;
      }

      const nodes: HTMLElement[] = [];
      const { plotLeft } = microPlotFrame(geometry);
      const tracks = [geometry.queryTrack, geometry.subjectTrack].filter(
        (t): t is MicroTrack => t !== null,
      );

      for (const track of tracks) {
        const seqLabel = resolveTrackLabel(track, sequenceLabels);
        const titleEl = doc.createElement("div");
        titleEl.setAttribute("data-track-label", track.side);
        titleEl.style.position = "absolute";
        titleEl.style.left = `${Math.round(track.x)}px`;
        titleEl.style.top =
          track.side === "query"
            ? `${Math.max(4, Math.round(track.axisY - 46))}px`
            : `${Math.min(geometry.height - 18, Math.round(track.axisY + 28))}px`;
        titleEl.style.fontFamily = "system-ui, -apple-system, sans-serif";
        titleEl.style.fontSize = "12px";
        titleEl.style.lineHeight = "14px";
        titleEl.style.fontWeight = "600";
        titleEl.style.color = style.colors.labelColor;
        titleEl.style.whiteSpace = "nowrap";
        titleEl.style.maxWidth = `${Math.max(0, geometry.width - track.x - 8)}px`;
        titleEl.style.overflow = "hidden";
        titleEl.style.textOverflow = "ellipsis";
        titleEl.textContent = `${seqLabel}: ${track.region.start}–${track.region.end}`;
        nodes.push(titleEl);

        let lastRight = -Infinity;
        for (const tick of track.ticks) {
          const tx = microLayoutToScreenX(tick.x, plotLeft, zoom);
          const half = tick.label.length * 4;
          if (tx - half < Math.max(lastRight + 6, 0) || tx + half > geometry.width) continue;
          lastRight = tx + half;
          const tickEl = doc.createElement("div");
          tickEl.setAttribute("data-tick-side", track.side);
          tickEl.setAttribute("data-tick-position", String(tick.position));
          tickEl.style.position = "absolute";
          tickEl.style.left = `${Math.round(tx)}px`;
          tickEl.style.top =
            track.side === "query"
              ? `${Math.round(tick.labelY - 12)}px`
              : `${Math.round(tick.labelY)}px`;
          tickEl.style.transform = "translateX(-50%)";
          tickEl.style.fontFamily = "system-ui, -apple-system, sans-serif";
          tickEl.style.fontSize = "10px";
          tickEl.style.lineHeight = "12px";
          tickEl.style.color = style.colors.tickLabelColor;
          tickEl.style.whiteSpace = "nowrap";
          tickEl.textContent = tick.label;
          nodes.push(tickEl);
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
        emptyEl.style.color = "#475569";
        emptyEl.textContent = geometry.emptyLabel;
        nodes.push(emptyEl);
      }

      host.overlaySlot.replaceChildren(...nodes);
    },

    syncControls(geometry, selection, zoom, showControls, showSummary): void {
      const controlDisplay = showControls ? "" : "none";
      controlsEl.style.display = showControls || showSummary ? "flex" : "none";
      selectEl.style.display = controlDisplay;
      clearBtn.style.display = controlDisplay;
      zoomOutBtn.style.display = controlDisplay;
      zoomInBtn.style.display = controlDisplay;
      zoomResetBtn.style.display = controlDisplay;
      detailsEl.style.display = showSummary ? "" : "none";
      host.setSummaryVisible(showSummary);

      const doc = selectEl.ownerDocument;
      const optionParts: string[] = [];
      for (const f of geometry.queryFeatures)
        optionParts.push(`q:${f.annotationSetId}:${f.featureId}`);
      for (const f of geometry.subjectFeatures)
        optionParts.push(`s:${f.annotationSetId}:${f.featureId}`);
      for (const r of geometry.ribbons) optionParts.push(`p:${r.pairId}`);
      const sig = optionParts.join("|");

      if (sig !== lastOptionsSig) {
        lastOptionsSig = sig;
        const nodes: HTMLElement[] = [];
        const noneOpt = doc.createElement("option") as HTMLOptionElement;
        noneOpt.value = "";
        noneOpt.textContent = "None selected";
        nodes.push(noneOpt);

        for (const f of geometry.queryFeatures) {
          const opt = doc.createElement("option") as HTMLOptionElement;
          opt.value = `feature:${f.annotationSetId}\0${f.featureId}`;
          opt.textContent = `Query feature: ${f.label ?? f.featureId} (${f.start}–${f.end})`;
          nodes.push(opt);
        }
        for (const f of geometry.subjectFeatures) {
          const opt = doc.createElement("option") as HTMLOptionElement;
          opt.value = `feature:${f.annotationSetId}\0${f.featureId}`;
          opt.textContent = `Subject feature: ${f.label ?? f.featureId} (${f.start}–${f.end})`;
          nodes.push(opt);
        }
        for (const r of geometry.ribbons) {
          const opt = doc.createElement("option") as HTMLOptionElement;
          opt.value = `pair:${r.pairId}`;
          opt.textContent = `Anchor pair: ${r.queryFeature.featureId} ↔ ${r.subjectFeature.featureId} (${r.orientation})`;
          nodes.push(opt);
        }
        selectEl.replaceChildren(...nodes);
      }

      selectEl.value = encodeMicroSelectionValue(selection);
      clearBtn.disabled = selection === null;
      zoomOutBtn.disabled = zoom.scale <= zoom.minScale + 1e-9;
      zoomInBtn.disabled = zoom.scale >= zoom.maxScale - 1e-9;
      zoomResetBtn.disabled =
        Math.abs(zoom.scale - zoom.minScale) < 1e-9 && Math.abs(zoom.translateX) < 1e-9;

      if (!selection) {
        detailsEl.textContent = "No selection";
      } else if (selection.kind === "pair") {
        detailsEl.textContent = `Selected anchor pair ${selection.pairId}`;
      } else {
        detailsEl.textContent = `Selected ${selection.side} feature ${selection.feature.featureId}`;
      }
    },

    enableObservers: host.enableObservers,
    reconcileObservers: host.reconcileObservers,

    destroy(): void {
      clearSuppressedClick();
      host.canvasHost.removeEventListener("wheel", onWheel);
      host.canvasHost.removeEventListener("pointerdown", onPointerDown);
      host.canvasHost.removeEventListener("pointermove", onPointerMoveDrag);
      host.canvasHost.removeEventListener("pointerup", onPointerUp);
      host.canvasHost.removeEventListener("pointercancel", onPointerCancel);
      selectEl.removeEventListener("change", onSelectChange);
      clearBtn.removeEventListener("click", onClearClick);
      zoomInBtn.removeEventListener("click", onZoomInClick);
      zoomOutBtn.removeEventListener("click", onZoomOutClick);
      zoomResetBtn.removeEventListener("click", onZoomResetClick);
      host.destroy();
    },
  };
}
