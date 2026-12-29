import type { DotplotDomain, DotplotLabelRotation } from "@axonflux/synvista-core";
import {
  computeDotplotLabelLayout,
  DOTPLOT_DEFAULT_LABEL_FONT_SIZE,
  resolveDotplotSequenceLabel,
} from "./dotplot-labels.js";
import type { DotplotRenderScene } from "./dotplot-spatial.js";
import type { TooltipContent } from "./tooltip.js";
import type { ActiveBackend, BrowserDiagnostic, ChartLifecycleState } from "./types.js";
import type { SurfaceMetrics } from "./renderer-types.js";
import { hexToNumber } from "./validation.js";
import { mountViewportHost, type ValidatedHostContainer } from "./viewport-host.js";

const MIN_BRUSH_DRAG_PX = 4;

export interface DotplotDomCallbacks {
  readonly getCanvas: () => HTMLCanvasElement | null;
  readonly isInNotification: () => boolean;
  readonly getPlotBounds: () => {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly onPointerHover: (cssX: number, cssY: number) => void;
  readonly onPointerLeave: () => void;
  readonly onBrushCommit: (x0Px: number, y0Px: number, x1Px: number, y1Px: number) => void;
  readonly onDoubleClick: () => void;
  readonly onResetZoomClick: () => void;
  readonly onBounds: (x: DotplotDomain, y: DotplotDomain) => string;
  readonly onResizeObserved: () => void;
  readonly onDprChanged: () => void;
}

export interface DotplotDomProjection {
  readonly label: string;
  readonly scene: DotplotRenderScene;
  readonly sequenceLabels: Readonly<Record<string, string>>;
  readonly labelColor: string;
  readonly brushFill: string;
  readonly brushStroke: string;
  readonly state: ChartLifecycleState;
  readonly activeBackend: ActiveBackend;
  readonly diagnostics: readonly BrowserDiagnostic[];
  readonly announcement: string | null;
  readonly surface: SurfaceMetrics;
  readonly labelsVisible: boolean;
  readonly autoSize: boolean;
  readonly showControls: boolean;
  readonly showSummary: boolean;
  readonly labelRotation: DotplotLabelRotation;
}

export interface DotplotViewportPort {
  measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics;
  sync(projection: DotplotDomProjection): void;
  showTooltip(content: TooltipContent, cssX: number, cssY: number): void;
  hideTooltip(): void;
  enableObservers(autoSize: boolean, dpr: number): void;
  destroy(): void;
}

export interface DotplotDomViewport extends DotplotViewportPort {
  readonly canvasSlot: HTMLElement;
}

function formatDomainRange(domain: DotplotDomain): string {
  return `[${Math.round(domain.start).toLocaleString("en-US")}, ${Math.round(domain.end).toLocaleString("en-US")}]`;
}

export function mountDotplotViewport(
  validatedHost: ValidatedHostContainer,
  instanceId: string,
  initialLabel: string,
  callbacks: DotplotDomCallbacks,
): DotplotDomViewport {
  let controlsEl: HTMLElement | null = null;
  let editorEl: HTMLElement | null = null;
  let resetBtnEl: HTMLButtonElement | null = null;
  let summaryEl: HTMLElement | null = null;
  let brushBoxEl: HTMLElement | null = null;
  let labelLayerEl: HTMLElement | null = null;

  let destroyed = false;
  let brushing = false;
  let brushStartX = 0;
  let brushStartY = 0;
  let brushCurX = 0;
  let brushCurY = 0;
  let brushFillColor = "#3b82f6";
  let brushStrokeColor = "#1d4ed8";
  let lastLabelsKey = "";
  let lastSummaryText = "";
  let syncBounds: (scene: DotplotRenderScene) => void;

  const host = mountViewportHost(validatedHost, {
    instanceId,
    initialLabel,
    overlayRole: "dotplot-overlay",
    overlayAriaHidden: true,
    overlayPointerEvents: "none",
    mountControls: (root, doc) => {
      const controls = doc.createElement("div");
      controlsEl = controls;
      controls.setAttribute("data-role", "dotplot-controls");
      controls.style.display = "flex";
      controls.style.flexWrap = "wrap";
      controls.style.alignItems = "center";
      controls.style.gap = "8px";
      controls.style.marginTop = "6px";
      controls.style.fontFamily = "system-ui, -apple-system, sans-serif";
      controls.style.fontSize = "12px";

      const btn = doc.createElement("button");
      btn.type = "button";
      btn.setAttribute("data-role", "reset-zoom");
      btn.setAttribute("data-synvista-focusable", "1");
      btn.textContent = "Reset zoom";
      btn.disabled = true;
      btn.addEventListener("click", () => {
        if (!destroyed && !callbacks.isInNotification()) {
          callbacks.onResetZoomClick();
        }
      });
      resetBtnEl = btn;

      const summary = doc.createElement("span");
      summary.setAttribute("data-role", "viewport-summary");
      summary.setAttribute("aria-live", "polite");
      summary.style.color = "#475569";
      summaryEl = summary;

      controls.appendChild(summary);
      const editor = doc.createElement("div");
      editorEl = editor;
      editor.setAttribute("role", "group");
      editor.setAttribute("aria-label", "Zoom by accumulated bp · inclusive viewport edges");
      editor.style.display = "flex";
      editor.style.flexWrap = "wrap";
      editor.style.alignItems = "end";
      editor.style.gap = "6px";
      const fields = ["X start", "X end", "Y start", "Y end"].map((name) => {
        const label = doc.createElement("label");
        label.textContent = name;
        const input = doc.createElement("input");
        input.type = "text";
        input.inputMode = "decimal";
        input.setAttribute("aria-label", name);
        input.setAttribute("data-synvista-focusable", "1");
        input.style.display = "block";
        input.style.boxSizing = "border-box";
        input.style.width = "100%";
        label.style.flex = "1 1 140px";
        input.style.minWidth = "0";
        input.style.fontVariantNumeric = "tabular-nums";
        input.style.padding = "5px";
        label.appendChild(input);
        editor.appendChild(label);
        return input;
      });
      const apply = doc.createElement("button");
      apply.type = "button";
      apply.textContent = "Apply bounds";
      apply.setAttribute("data-synvista-focusable", "1");
      const feedback = doc.createElement("span");
      feedback.setAttribute("aria-live", "polite");
      const commit = () => {
        if (destroyed || callbacks.isInNotification() || apply.disabled) return;
        const [x0, x1, y0, y1] = fields.map((input) =>
          /^\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(input.value.trim()) ? Number(input.value) : NaN,
        ) as [number, number, number, number];
        feedback.textContent = callbacks.onBounds({ start: x0, end: x1 }, { start: y0, end: y1 });
      };
      apply.addEventListener("click", commit);
      for (const input of fields)
        input.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        });
      let committed: number[] = [];
      syncBounds = (scene) => {
        const { xDomain: x, yDomain: y } = scene;
        const bounds = [x.start, x.end, y.start, y.end];
        if (bounds.every((n, i) => committed[i] === n)) return;
        committed = bounds;
        bounds.forEach((n, i) => {
          fields[i]!.value = String(n);
        });
        feedback.textContent = "";
      };
      editor.appendChild(apply);
      editor.appendChild(btn);
      editor.appendChild(feedback);
      controls.appendChild(editor);
      root.appendChild(controls);
    },
    callbacks: {
      getCanvas: callbacks.getCanvas,
      isInNotification: callbacks.isInNotification,
      onResizeObserved: callbacks.onResizeObserved,
      onDprChanged: callbacks.onDprChanged,
    },
  });

  const doc = host.root.ownerDocument;
  labelLayerEl = doc.createElement("div");
  labelLayerEl.setAttribute("data-role", "dotplot-labels");
  labelLayerEl.style.position = "absolute";
  labelLayerEl.style.left = "0";
  labelLayerEl.style.top = "0";
  labelLayerEl.style.width = "100%";
  labelLayerEl.style.height = "100%";
  labelLayerEl.style.pointerEvents = "none";
  host.overlaySlot.appendChild(labelLayerEl);

  brushBoxEl = doc.createElement("div");
  brushBoxEl.setAttribute("data-role", "dotplot-brush");
  brushBoxEl.style.position = "absolute";
  brushBoxEl.style.display = "none";
  brushBoxEl.style.pointerEvents = "none";
  brushBoxEl.style.boxSizing = "border-box";
  host.overlaySlot.appendChild(brushBoxEl);

  const clampToPlot = (
    cssX: number,
    cssY: number,
    pb: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  ): { readonly x: number; readonly y: number } => ({
    x: Math.max(pb.x, Math.min(pb.x + pb.width, cssX)),
    y: Math.max(pb.y, Math.min(pb.y + pb.height, cssY)),
  });

  const updateBrushVisual = (): void => {
    if (!brushBoxEl) return;
    if (!brushing) {
      brushBoxEl.style.display = "none";
      return;
    }
    const left = Math.min(brushStartX, brushCurX);
    const top = Math.min(brushStartY, brushCurY);
    const width = Math.abs(brushCurX - brushStartX);
    const height = Math.abs(brushCurY - brushStartY);
    brushBoxEl.style.display = "block";
    brushBoxEl.style.left = `${left}px`;
    brushBoxEl.style.top = `${top}px`;
    brushBoxEl.style.width = `${width}px`;
    brushBoxEl.style.height = `${height}px`;
    brushBoxEl.style.border = `1px solid ${brushStrokeColor}`;
    const n = hexToNumber(brushFillColor);
    brushBoxEl.style.backgroundColor = `rgba(${(n >> 16) & 0xff}, ${(n >> 8) & 0xff}, ${n & 0xff}, 0.15)`;
  };

  const cancelBrush = (): void => {
    if (!brushing) return;
    brushing = false;
    updateBrushVisual();
  };

  const onPointerDown = (ev: Event): void => {
    if (destroyed || callbacks.isInNotification()) return;
    const pe = ev as { clientX?: number; clientY?: number; button?: number };
    if (typeof pe.button === "number" && pe.button !== 0) return;
    if (typeof pe.clientX !== "number" || typeof pe.clientY !== "number") return;
    const pb = callbacks.getPlotBounds();
    if (!pb || !(pb.width > 0 && pb.height > 0)) return;
    const coords = host.mapClientToCss(pe.clientX, pe.clientY);
    if (!coords) return;
    if (
      coords.cssX < pb.x ||
      coords.cssX > pb.x + pb.width ||
      coords.cssY < pb.y ||
      coords.cssY > pb.y + pb.height
    ) {
      return;
    }
    brushing = true;
    brushStartX = coords.cssX;
    brushStartY = coords.cssY;
    brushCurX = coords.cssX;
    brushCurY = coords.cssY;
    host.tooltip.hide();
    updateBrushVisual();
  };

  const onPointerMove = (ev: Event): void => {
    if (destroyed || callbacks.isInNotification()) return;
    const pe = ev as { clientX?: number; clientY?: number };
    if (typeof pe.clientX !== "number" || typeof pe.clientY !== "number") return;
    const coords = host.mapClientToCss(pe.clientX, pe.clientY);
    if (!coords) return;

    if (brushing) {
      const pb = callbacks.getPlotBounds();
      if (!pb) {
        cancelBrush();
        return;
      }
      const clamped = clampToPlot(coords.cssX, coords.cssY, pb);
      brushCurX = clamped.x;
      brushCurY = clamped.y;
      updateBrushVisual();
      return;
    }

    callbacks.onPointerHover(coords.cssX, coords.cssY);
  };

  const finishBrush = (ev: Event): void => {
    if (!brushing) return;
    const pe = ev as { clientX?: number; clientY?: number };
    const pb = callbacks.getPlotBounds();
    if (pb && typeof pe.clientX === "number" && typeof pe.clientY === "number") {
      const coords = host.mapClientToCss(pe.clientX, pe.clientY);
      if (coords) {
        const clamped = clampToPlot(coords.cssX, coords.cssY, pb);
        brushCurX = clamped.x;
        brushCurY = clamped.y;
      }
    }
    const x0 = Math.min(brushStartX, brushCurX);
    const x1 = Math.max(brushStartX, brushCurX);
    const y0 = Math.min(brushStartY, brushCurY);
    const y1 = Math.max(brushStartY, brushCurY);
    brushing = false;
    updateBrushVisual();

    if (x1 - x0 >= MIN_BRUSH_DRAG_PX && y1 - y0 >= MIN_BRUSH_DRAG_PX) {
      callbacks.onBrushCommit(x0, y0, x1, y1);
    }
  };

  const onPointerLeave = (): void => {
    if (brushing) {
      cancelBrush();
    }
    callbacks.onPointerLeave();
  };

  const onDoubleClickDom = (): void => {
    if (destroyed || callbacks.isInNotification()) return;
    cancelBrush();
    callbacks.onDoubleClick();
  };

  const onKeyDown = (ev: Event): void => {
    const ke = ev as { key?: string };
    if (ke.key === "Escape" && brushing) {
      cancelBrush();
    }
  };

  host.canvasHost.style.cursor = "crosshair";
  host.canvasHost.style.userSelect = "none";
  host.canvasHost.addEventListener("pointerdown", onPointerDown);
  host.canvasHost.addEventListener("pointermove", onPointerMove);
  host.canvasHost.addEventListener("pointerup", finishBrush);
  host.canvasHost.addEventListener("pointercancel", cancelBrush);
  host.canvasHost.addEventListener("pointerleave", onPointerLeave);
  host.canvasHost.addEventListener("dblclick", onDoubleClickDom);
  host.root.addEventListener("keydown", onKeyDown);

  const renderLabels = (
    scene: DotplotRenderScene,
    sequenceLabels: Readonly<Record<string, string>>,
    labelColor: string,
    visible: boolean,
    labelRotation: DotplotLabelRotation,
  ): void => {
    if (!labelLayerEl) return;
    if (!visible || scene.status !== "ready") {
      if (lastLabelsKey !== "") {
        labelLayerEl.replaceChildren();
        lastLabelsKey = "";
      }
      return;
    }

    const pb = scene.plotBounds;
    const keyParts: string[] = [
      String(scene.width),
      String(scene.height),
      labelColor,
      labelRotation,
      `${pb.x}:${pb.y}:${pb.width}:${pb.height}`,
    ];
    for (const seq of scene.querySequences) {
      if (!seq.labelVisible) continue;
      keyParts.push(
        `q:${seq.sequence.sequenceId}:${resolveDotplotSequenceLabel(seq, sequenceLabels)}:${seq.labelPositionPx.toFixed(1)}`,
      );
    }
    for (const seq of scene.subjectSequences) {
      if (!seq.labelVisible) continue;
      keyParts.push(
        `s:${seq.sequence.sequenceId}:${resolveDotplotSequenceLabel(seq, sequenceLabels)}:${seq.labelPositionPx.toFixed(1)}`,
      );
    }
    const key = keyParts.join("|");
    if (key === lastLabelsKey) return;
    lastLabelsKey = key;

    const layout = computeDotplotLabelLayout({
      width: scene.width,
      height: scene.height,
      plotBounds: pb,
      querySequences: scene.querySequences,
      subjectSequences: scene.subjectSequences,
      sequenceLabels,
      fontSize: DOTPLOT_DEFAULT_LABEL_FONT_SIZE,
      labelRotation,
    });

    const nodes: HTMLElement[] = [];
    for (const lbl of layout.xLabels) {
      const span = doc.createElement("span");
      span.setAttribute("data-role", "dotplot-x-label");
      span.setAttribute("data-sequence-id", lbl.sequenceId);
      span.setAttribute("data-rotation", String(lbl.rotationDeg));
      span.setAttribute("aria-label", lbl.fullText);
      span.setAttribute("title", lbl.fullText);
      span.style.position = "absolute";
      span.style.left = `${lbl.x}px`;
      span.style.top = `${lbl.domTop}px`;
      if (lbl.rotationDeg === 0) {
        span.style.transform = "translate(-50%, 0)";
      } else {
        span.style.transform = `translate(-100%, -50%) rotate(${lbl.rotationDeg}deg)`;
        span.style.transformOrigin = "100% 50%";
      }
      if (lbl.truncated) {
        span.style.pointerEvents = "auto";
      }
      span.style.fontFamily = "system-ui, -apple-system, sans-serif";
      span.style.fontSize = `${DOTPLOT_DEFAULT_LABEL_FONT_SIZE}px`;
      span.style.fontWeight = "600";
      span.style.color = labelColor;
      span.style.whiteSpace = "nowrap";
      span.textContent = lbl.text;
      nodes.push(span);
    }

    for (const lbl of layout.yLabels) {
      const span = doc.createElement("span");
      span.setAttribute("data-role", "dotplot-y-label");
      span.setAttribute("data-sequence-id", lbl.sequenceId);
      span.setAttribute("data-rotation", String(lbl.rotationDeg));
      span.setAttribute("aria-label", lbl.fullText);
      span.setAttribute("title", lbl.fullText);
      span.style.position = "absolute";
      span.style.left = `${lbl.x}px`;
      span.style.top = `${lbl.domTop}px`;
      if (lbl.rotationDeg === -90) {
        span.style.transform = "translate(-50%, -50%) rotate(-90deg)";
      } else {
        span.style.transform = "translate(-100%, -50%)";
        span.style.textAlign = "right";
      }
      if (lbl.truncated) {
        span.style.pointerEvents = "auto";
      }
      span.style.fontFamily = "system-ui, -apple-system, sans-serif";
      span.style.fontSize = `${DOTPLOT_DEFAULT_LABEL_FONT_SIZE}px`;
      span.style.fontWeight = "600";
      span.style.color = labelColor;
      span.style.whiteSpace = "nowrap";
      span.textContent = lbl.text;
      nodes.push(span);
    }

    labelLayerEl.replaceChildren(...nodes);
  };

  return {
    canvasSlot: host.canvasSlot,

    measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics {
      return host.measureSurface(explicitWidth, explicitHeight);
    },

    sync(projection: DotplotDomProjection): void {
      if (destroyed) return;
      brushFillColor = projection.brushFill;
      brushStrokeColor = projection.brushStroke;
      host.setLabel(projection.label);
      host.setSurface(projection.surface);
      host.setOverlayVisible(projection.labelsVisible);
      host.reconcileObservers(projection.autoSize, projection.surface.dpr);

      renderLabels(
        projection.scene,
        projection.sequenceLabels,
        projection.labelColor,
        projection.labelsVisible,
        projection.labelRotation,
      );

      if (controlsEl) {
        controlsEl.style.display =
          projection.showControls || projection.showSummary ? "flex" : "none";
      }
      if (editorEl) {
        editorEl.style.display = projection.showControls ? "flex" : "none";
      }
      if (summaryEl) {
        summaryEl.style.display = projection.showSummary ? "" : "none";
      }
      host.setSummaryVisible(projection.showSummary);

      if (resetBtnEl) {
        resetBtnEl.disabled = !projection.scene.isZoomed || projection.state === "disposed";
      }

      if (summaryEl) {
        const s = projection.scene;
        syncBounds(s);
        const summaryText =
          s.status === "ready"
            ? `${s.visibleCount.toLocaleString("en-US")} / ${s.totalFilteredPoints.toLocaleString("en-US")} pairs visible · X ${formatDomainRange(s.xDomain)} · Y ${formatDomainRange(s.yDomain)} · accumulated bp (rounded). X query, Y subject. Edges included. Enter exact bounds below.`
            : "Dotplot suspended (insufficient size).";
        if (summaryText !== lastSummaryText) {
          summaryEl.textContent = summaryText;
          lastSummaryText = summaryText;
        }
      }

      if (projection.announcement !== null) {
        host.setStatusText(projection.announcement);
      } else {
        host.setStatusText(
          `${projection.label}: ${projection.state} (${projection.activeBackend ?? "none"}), ${projection.scene.visibleCount} visible pairs.`,
        );
      }

      if (projection.state === "render-error") {
        const errDiag = projection.diagnostics.find((d) => d.severity === "error");
        host.setErrorText(errDiag ? errDiag.message : "Dotplot rendering failed.");
      } else {
        host.setErrorText(null);
      }
    },

    showTooltip(content: TooltipContent, cssX: number, cssY: number): void {
      if (destroyed || brushing) return;
      const surface = host.getSurface();
      host.tooltip.show(content, {
        x: cssX,
        y: cssY,
        boundsWidth: surface.width,
        boundsHeight: surface.height,
      });
    },

    hideTooltip(): void {
      host.tooltip.hide();
    },

    enableObservers(autoSize: boolean, dpr: number): void {
      host.enableObservers(autoSize, dpr);
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      brushing = false;
      host.canvasHost.removeEventListener("pointerdown", onPointerDown);
      host.canvasHost.removeEventListener("pointermove", onPointerMove);
      host.canvasHost.removeEventListener("pointerup", finishBrush);
      host.canvasHost.removeEventListener("pointercancel", cancelBrush);
      host.canvasHost.removeEventListener("pointerleave", onPointerLeave);
      host.canvasHost.removeEventListener("dblclick", onDoubleClickDom);
      host.root.removeEventListener("keydown", onKeyDown);
      host.destroy();
    },
  };
}
