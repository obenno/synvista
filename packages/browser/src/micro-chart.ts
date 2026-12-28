import type { MicroGeometry } from "@axonflux/synvista-core";
import { createMicroCanvas2DAdapter } from "./backends/micro-canvas2d.js";
import { createMicroPixiWebGLAdapter } from "./backends/micro-pixi-webgl.js";
import { createBackendSupervisor, type BackendRecoverySupervisor } from "./backend-supervisor.js";
import { validateHostContainer } from "./dom.js";
import { mountMicroViewport } from "./micro-dom.js";
import { createMicroEngine } from "./micro-engine.js";
import { sameFeatureRef } from "./micro-math.js";
import type { MicroChart, MicroChartOptions, MicroRenderFrameState } from "./micro-types.js";
import type { InternalChartAdapters } from "./renderer-types.js";
import type { BrowserResult } from "./types.js";

/**
 * Internal microsynteny chart factory accepting optional renderer adapter factories for testing.
 * Public callers use `createMicroChart(container, options)`.
 */
export async function createMicroChartInternal(
  container: HTMLElement,
  options: MicroChartOptions,
  adapters?: InternalChartAdapters<MicroGeometry, MicroRenderFrameState>,
): Promise<BrowserResult<MicroChart>> {
  const engineRes = createMicroEngine(validateHostContainer(container), options);
  if (!engineRes.ok) {
    return engineRes;
  }
  const engine = engineRes.value;

  let supervisor: BackendRecoverySupervisor<MicroGeometry> | null = null;
  const viewport = mountMicroViewport(engine.validatedHost, engine.instanceId, engine.getLabel(), {
    getCanvas: () => supervisor?.getCanvas() ?? null,
    isInNotification: () => engine.isInNotification(),
    onPointerHover: (cssX, cssY) => engine.handlePointerHover(cssX, cssY),
    onPointerLeave: () => engine.handlePointerLeave(),
    onCanvasClick: (cssX, cssY) => engine.handleCanvasClick(cssX, cssY),
    onWheelZoom: (deltaY, cssX) => engine.handleWheelZoom(deltaY, cssX),
    onDragPan: (deltaCssX) => engine.handleDragPan(deltaCssX),
    onSelectItemValue: (encoded) => engine.handleDomSelectValue(encoded),
    onClearSelection: (reason) => engine.clearSelectionFromDom(reason),
    onZoomStep: (factor) => engine.handleZoomStep(factor),
    onZoomReset: () => engine.handleZoomReset(),
    onResizeObserved: () => engine.handleViewportResize("resize-observer"),
    onDprChanged: () => engine.handleViewportResize("dpr-change"),
  });

  supervisor = createBackendSupervisor<MicroGeometry, MicroRenderFrameState>({
    requestedBackend: engine.requestedBackend,
    canvasSlot: viewport.canvasSlot,
    createDefaultWebglAdapter: createMicroPixiWebGLAdapter,
    createDefaultCanvasAdapter: createMicroCanvas2DAdapter,
    factories: adapters,
    statePort: engine.asBackendStatePort(),
    sameFrameState: (before, after) =>
      before.selectedPairId === after.selectedPairId &&
      sameFeatureRef(before.selectedFeature, after.selectedFeature) &&
      sameFeatureRef(before.focusedFeature, after.focusedFeature) &&
      before.zoom.scale === after.zoom.scale &&
      before.zoom.translateX === after.zoom.translateX,
  });

  return engine.boot(viewport, supervisor);
}

/**
 * Create an independent SynVista microsynteny chart instance inside `container`.
 *
 * Defers all browser DOM, Canvas, and PixiJS WebGL access until invoked so importing
 * `@axonflux/synvista-browser` without browser globals is safe.
 */
export async function createMicroChart(
  container: HTMLElement,
  options: MicroChartOptions,
): Promise<BrowserResult<MicroChart>> {
  return createMicroChartInternal(container, options);
}
