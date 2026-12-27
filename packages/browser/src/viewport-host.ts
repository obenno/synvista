import type { SurfaceMetrics } from "./renderer-types.js";
import { mountHoverTooltip, type HoverTooltipController } from "./tooltip.js";
import type { BrowserDiagnostic } from "./types.js";
import { makeDiagnostic } from "./validation.js";

const FOCUS_STYLE_ATTR = "data-synvista-focus-styles";

declare const VALIDATED_HOST_BRAND: unique symbol;

export interface ValidatedHostContainer {
  readonly [VALIDATED_HOST_BRAND]: true;
  measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics;
  getOwnerDocument(): Document | null;
}

export type HostContainerValidation =
  | { readonly ok: true; readonly host: ValidatedHostContainer }
  | { readonly ok: false; readonly diagnostics: readonly BrowserDiagnostic[] };

interface InternalValidatedHost extends ValidatedHostContainer {
  readonly element: HTMLElement;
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

function readSurfaceMetrics(
  container: HTMLElement,
  explicitWidth: number | null,
  explicitHeight: number,
): SurfaceMetrics {
  const dpr = readDpr(container);
  if (!isContainerConnected(container)) {
    return { width: 0, height: 0, dpr };
  }
  const width = explicitWidth !== null ? explicitWidth : measureHostWidth(container);
  return { width: Math.max(0, width), height: Math.max(0, explicitHeight), dpr };
}

export function isZeroSizeSurface(surface: SurfaceMetrics): boolean {
  return surface.width <= 0 || surface.height <= 0;
}

/**
 * Validates that `container` is a mountable DOM element without writing to the DOM.
 * Returns a capability token required by `mountViewportHost` and `mountHostViewport`.
 */
export function validateHostContainer(container: unknown): HostContainerValidation {
  if (
    typeof container !== "object" ||
    container === null ||
    typeof (container as { appendChild?: unknown }).appendChild !== "function" ||
    typeof (container as { ownerDocument?: unknown }).ownerDocument !== "object" ||
    (container as { ownerDocument?: unknown }).ownerDocument === null ||
    typeof (container as { ownerDocument: { createElement?: unknown } }).ownerDocument
      .createElement !== "function"
  ) {
    return {
      ok: false,
      diagnostics: [
        makeDiagnostic(
          "invalid-container",
          "error",
          ["container"],
          "Container must be a valid DOM element with an ownerDocument.",
        ),
      ],
    };
  }
  const element = container as HTMLElement;
  const host = {
    element,
    measureSurface: (explicitWidth: number | null, explicitHeight: number): SurfaceMetrics =>
      readSurfaceMetrics(element, explicitWidth, explicitHeight),
    getOwnerDocument: (): Document | null => element.ownerDocument ?? null,
  } as InternalValidatedHost;
  return { ok: true, host };
}

function ensureScopedFocusStyles(doc: Document): void {
  const head = doc.head;
  if (!head || typeof head.querySelector !== "function") return;
  if (head.querySelector(`[${FOCUS_STYLE_ATTR}]`)) return;
  const styleEl = doc.createElement("style");
  styleEl.setAttribute(FOCUS_STYLE_ATTR, "1");
  styleEl.textContent = [
    "[data-synvista-instance] [data-role='block-list']:focus-visible,",
    "[data-synvista-instance] [data-role='clear-selection']:focus-visible,",
    "[data-synvista-instance] [data-synvista-focusable]:focus-visible {",
    "  outline: 2px solid #2563eb;",
    "  outline-offset: 2px;",
    "}",
  ].join("\n");
  head.appendChild(styleEl);
}

export interface ViewportHostCallbacks {
  readonly getCanvas: () => HTMLCanvasElement | null;
  readonly isInNotification?: (() => boolean) | undefined;
  readonly onPointerHover?: ((cssX: number, cssY: number) => void) | undefined;
  readonly onPointerLeave?: (() => void) | undefined;
  readonly onCanvasClick?: ((cssX: number, cssY: number) => void) | undefined;
  readonly onResizeObserved?: (() => void) | undefined;
  readonly onDprChanged?: (() => void) | undefined;
}

export interface ViewportHostOptions {
  readonly instanceId: string;
  readonly initialLabel: string;
  readonly overlayRole?: string | undefined;
  readonly overlayAriaHidden?: boolean | undefined;
  readonly overlayPointerEvents?: "none" | "auto" | undefined;
  readonly mountControls?: ((root: HTMLElement, doc: Document) => void) | undefined;
  readonly callbacks: ViewportHostCallbacks;
}

export interface ViewportHost {
  readonly root: HTMLElement;
  readonly canvasHost: HTMLElement;
  readonly canvasSlot: HTMLElement;
  readonly overlaySlot: HTMLElement;
  readonly statusEl: HTMLElement;
  readonly errorEl: HTMLElement;
  readonly tooltip: HoverTooltipController;
  measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics;
  getSurface(): SurfaceMetrics;
  isSuspended(): boolean;
  setSurface(surface: SurfaceMetrics): void;
  setLabel(label: string): void;
  setStatusText(text: string): void;
  setSummaryVisible(visible: boolean): void;
  setErrorText(text: string | null): void;
  setOverlayVisible(visible: boolean): void;
  clearOverlay(): void;
  mapClientToCss(
    clientX: number,
    clientY: number,
  ): { readonly cssX: number; readonly cssY: number } | null;
  enableObservers(autoSize: boolean, dpr: number): void;
  reconcileObservers(autoSize: boolean, dpr: number): void;
  destroy(): void;
}

/**
 * Mounts the reusable, view-neutral DOM viewport shell shared across all SynVista chart views:
 * root landmark, canvas/overlay layering, XSS-safe hover tooltip, ResizeObserver + deferred
 * DPR matchMedia tracking, CSS-scaled pointer mapping, zero-size suspend/resume, accessible
 * status & error regions, and idempotent disposal.
 */
export function mountViewportHost(
  validatedHost: ValidatedHostContainer,
  options: ViewportHostOptions,
): ViewportHost {
  const container = (validatedHost as InternalValidatedHost).element;
  const doc = container.ownerDocument;
  const { instanceId, initialLabel, callbacks } = options;
  const overlayRole = options.overlayRole ?? "overlay-layer";
  const overlayAriaHidden = options.overlayAriaHidden ?? true;
  const overlayPointerEvents = options.overlayPointerEvents ?? "none";

  ensureScopedFocusStyles(doc);

  const root = doc.createElement("div");
  root.setAttribute("data-synvista-instance", instanceId);
  root.setAttribute("role", "region");
  root.setAttribute("aria-label", initialLabel);

  const canvasHost = doc.createElement("div");
  canvasHost.id = `${instanceId}-canvas-host`;
  canvasHost.setAttribute("id", `${instanceId}-canvas-host`);
  canvasHost.setAttribute("data-role", "canvas-host");
  canvasHost.style.position = "relative";

  const canvasSlot = doc.createElement("div");
  canvasSlot.setAttribute("data-role", "canvas-slot");

  const overlaySlot = doc.createElement("div");
  overlaySlot.setAttribute("data-role", overlayRole);
  if (overlayAriaHidden) {
    overlaySlot.setAttribute("aria-hidden", "true");
  }
  overlaySlot.style.position = "absolute";
  overlaySlot.style.left = "0";
  overlaySlot.style.top = "0";
  overlaySlot.style.pointerEvents = overlayPointerEvents;
  overlaySlot.style.overflow = "hidden";

  canvasHost.appendChild(canvasSlot);
  canvasHost.appendChild(overlaySlot);
  const tooltip = mountHoverTooltip(canvasHost);

  const statusEl = doc.createElement("div");
  statusEl.id = `${instanceId}-status`;
  statusEl.setAttribute("id", `${instanceId}-status`);
  statusEl.setAttribute("data-role", "status");
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("aria-label", `${initialLabel} status`);
  statusEl.setAttribute("aria-live", "polite");

  const errorEl = doc.createElement("div");
  errorEl.id = `${instanceId}-error`;
  errorEl.setAttribute("id", `${instanceId}-error`);
  errorEl.setAttribute("data-role", "error");
  errorEl.setAttribute("role", "alert");
  errorEl.setAttribute("aria-label", `${initialLabel} error`);
  errorEl.setAttribute("aria-live", "assertive");
  errorEl.style.display = "none";

  root.appendChild(canvasHost);
  options.mountControls?.(root, doc);
  root.appendChild(statusEl);
  root.appendChild(errorEl);
  container.appendChild(root);

  let destroyed = false;
  let currentSurface: SurfaceMetrics = { width: 0, height: 0, dpr: 1 };
  let overlayVisible = true;
  let lastLabel = initialLabel;
  let lastStatusText: string | null = null;
  let lastErrorText: string | null = null;

  const isInNotification = (): boolean => callbacks.isInNotification?.() ?? false;

  const applyOverlayVisibility = (): void => {
    const suspended = isZeroSizeSurface(currentSurface);
    overlaySlot.style.display = suspended || !overlayVisible ? "none" : "";
  };

  const mapClientToCss = (
    clientX: number,
    clientY: number,
  ): { readonly cssX: number; readonly cssY: number } | null => {
    if (destroyed || isZeroSizeSurface(currentSurface)) return null;
    const targetEl = callbacks.getCanvas() ?? canvasHost;
    if (typeof targetEl.getBoundingClientRect !== "function") return null;
    const rect = targetEl.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    return {
      cssX: ((clientX - rect.left) / rect.width) * currentSurface.width,
      cssY: ((clientY - rect.top) / rect.height) * currentSurface.height,
    };
  };

  const onPointerMoveDom = (ev: Event): void => {
    if (!callbacks.onPointerHover) return;
    const pe = ev as { clientX?: number; clientY?: number };
    if (typeof pe.clientX !== "number" || typeof pe.clientY !== "number") return;
    const coords = mapClientToCss(pe.clientX, pe.clientY);
    if (coords) {
      callbacks.onPointerHover(coords.cssX, coords.cssY);
    }
  };
  const onPointerLeaveDom = (): void => {
    callbacks.onPointerLeave?.();
  };
  const onCanvasClickDom = (ev: Event): void => {
    if (!callbacks.onCanvasClick) return;
    const pe = ev as { clientX?: number; clientY?: number };
    if (typeof pe.clientX !== "number" || typeof pe.clientY !== "number") return;
    const coords = mapClientToCss(pe.clientX, pe.clientY);
    if (coords) {
      callbacks.onCanvasClick(coords.cssX, coords.cssY);
    }
  };

  canvasHost.addEventListener("pointermove", onPointerMoveDom);
  canvasHost.addEventListener("pointerleave", onPointerLeaveDom);
  canvasHost.addEventListener("click", onCanvasClickDom);

  // Viewport observers (ResizeObserver + DPR matchMedia with in-notification microtask deferral)
  let observersEnabled = false;
  let observedAutoSize = false;
  let observedDpr = 1;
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

  const attachDprObserver = (dpr: number): void => {
    detachDprObserver();
    observedDpr = dpr;
    if (destroyed) return;
    const win = getWindow(container);
    if (!win || typeof win.matchMedia !== "function") return;
    const mql = win.matchMedia(`(resolution: ${dpr}dppx)`);
    const handler = (): void => {
      if (destroyed) return;
      if (isInNotification()) {
        detachDprObserver();
        queueMicrotask(handler);
        return;
      }
      const prevDpr = observedDpr;
      if (readDpr(container) !== prevDpr) {
        callbacks.onDprChanged?.();
      }
      if (!destroyed && observedDpr === prevDpr) {
        attachDprObserver(observedDpr);
      }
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

  const attachResizeObserver = (autoSize: boolean): void => {
    detachResizeObserver();
    observedAutoSize = autoSize;
    if (destroyed || !autoSize) return;
    const win = getWindow(container) as
      (Window & { ResizeObserver?: typeof ResizeObserver }) | null;
    const ResizeObserverCtor =
      (win && typeof win.ResizeObserver === "function" ? win.ResizeObserver : null) ??
      (typeof globalThis.ResizeObserver === "function" ? globalThis.ResizeObserver : null);
    if (!ResizeObserverCtor) return;
    const obs = new ResizeObserverCtor(() => {
      if (destroyed || isInNotification()) return;
      callbacks.onResizeObserved?.();
    });
    obs.observe(container);
    resizeObserver = obs;
  };

  return {
    root,
    canvasHost,
    canvasSlot,
    overlaySlot,
    statusEl,
    errorEl,
    tooltip,

    measureSurface(explicitWidth: number | null, explicitHeight: number): SurfaceMetrics {
      return readSurfaceMetrics(container, explicitWidth, explicitHeight);
    },

    getSurface(): SurfaceMetrics {
      return currentSurface;
    },

    isSuspended(): boolean {
      return isZeroSizeSurface(currentSurface);
    },

    setSurface(surface: SurfaceMetrics): void {
      if (destroyed) return;
      currentSurface = surface;
      overlaySlot.style.width = `${Math.max(0, surface.width)}px`;
      overlaySlot.style.height = `${Math.max(0, surface.height)}px`;
      applyOverlayVisibility();
      if (isZeroSizeSurface(surface)) {
        tooltip.hide();
      }
    },

    setLabel(label: string): void {
      if (destroyed || label === lastLabel) return;
      lastLabel = label;
      root.setAttribute("aria-label", label);
      statusEl.setAttribute("aria-label", `${label} status`);
      errorEl.setAttribute("aria-label", `${label} error`);
    },

    setStatusText(text: string): void {
      if (destroyed || text === lastStatusText) return;
      lastStatusText = text;
      statusEl.textContent = text;
    },

    setSummaryVisible(visible: boolean): void {
      if (destroyed) return;
      statusEl.style.display = visible ? "" : "none";
    },

    setErrorText(text: string | null): void {
      if (destroyed) return;
      const normalized = text !== null && text.length > 0 ? text : null;
      if (normalized === lastErrorText) return;
      lastErrorText = normalized;
      if (normalized === null) {
        errorEl.textContent = "";
        errorEl.style.display = "none";
      } else {
        errorEl.textContent = normalized;
        errorEl.style.display = "block";
      }
    },

    setOverlayVisible(visible: boolean): void {
      if (destroyed) return;
      overlayVisible = visible;
      applyOverlayVisibility();
      if (!visible) {
        tooltip.hide();
      }
    },

    clearOverlay(): void {
      if (destroyed) return;
      overlaySlot.replaceChildren();
    },

    mapClientToCss,

    enableObservers(autoSize: boolean, dpr: number): void {
      if (destroyed) return;
      observersEnabled = true;
      attachResizeObserver(autoSize);
      attachDprObserver(dpr);
    },

    reconcileObservers(autoSize: boolean, dpr: number): void {
      if (destroyed || !observersEnabled) return;
      if (autoSize !== observedAutoSize) {
        attachResizeObserver(autoSize);
      }
      if (dpr !== observedDpr) {
        attachDprObserver(dpr);
      }
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      observersEnabled = false;
      detachResizeObserver();
      detachDprObserver();
      canvasHost.removeEventListener("pointermove", onPointerMoveDom);
      canvasHost.removeEventListener("pointerleave", onPointerLeaveDom);
      canvasHost.removeEventListener("click", onCanvasClickDom);
      tooltip.destroy();
      root.remove();
    },
  };
}
