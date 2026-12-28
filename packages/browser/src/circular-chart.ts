import type { CircularGeometry } from "@axonflux/synvista-core";
import { createCircularCanvas2DAdapter } from "./backends/circular-canvas2d.js";
import { createCircularPixiWebGLAdapter } from "./backends/circular-pixi-webgl.js";
import { createBackendSupervisor, type BackendRecoverySupervisor } from "./backend-supervisor.js";
import { mountCircularViewport } from "./circular-dom.js";
import { createCircularEngine } from "./circular-engine.js";
import { validateHostContainer } from "./dom.js";
import type { InternalChartAdapters, RenderFrameState } from "./renderer-types.js";
import type { BrowserResult, CircularChart, CircularChartOptions } from "./types.js";

/**
 * Internal circular chart factory accepting optional renderer adapter factories for testing.
 * Public callers use `createCircularChart(container, options)`.
 */
export async function createCircularChartInternal(
  container: HTMLElement,
  options: CircularChartOptions,
  adapters?: InternalChartAdapters<CircularGeometry, RenderFrameState>,
): Promise<BrowserResult<CircularChart>> {
  const engineRes = createCircularEngine(validateHostContainer(container), options);
  if (!engineRes.ok) {
    return engineRes;
  }
  const engine = engineRes.value;

  let supervisor: BackendRecoverySupervisor<CircularGeometry> | null = null;
  const viewport = mountCircularViewport(
    engine.validatedHost,
    engine.instanceId,
    engine.getLabel(),
    {
      getCanvas: () => supervisor?.getCanvas() ?? null,
      isInNotification: () => engine.isInNotification(),
      onPointerHover: (cssX, cssY) => engine.handlePointerHover(cssX, cssY),
      onPointerLeave: () => engine.handlePointerLeave(),
      onCanvasClick: (cssX, cssY) => engine.handleCanvasClick(cssX, cssY),
      onSelectChange: (blockId) => engine.handleDomSelectChange(blockId),
      onClear: (reason) => engine.clearSelectionFromDom(reason),
      onResizeObserved: () => engine.handleViewportResize("resize-observer"),
      onDprChanged: () => engine.handleViewportResize("dpr-change"),
    },
  );

  supervisor = createBackendSupervisor<CircularGeometry, RenderFrameState>({
    requestedBackend: engine.requestedBackend,
    canvasSlot: viewport.canvasSlot,
    createDefaultWebglAdapter: createCircularPixiWebGLAdapter,
    createDefaultCanvasAdapter: createCircularCanvas2DAdapter,
    factories: adapters,
    statePort: engine.asBackendStatePort(),
    sameFrameState: (before, after) => before.selectedBlockId === after.selectedBlockId,
  });

  return engine.boot(viewport, supervisor);
}

/**
 * Create an independent SynVista circular macro-synteny chart instance inside `container`.
 *
 * Defers all browser DOM, Canvas, and PixiJS WebGL access until invoked so importing
 * `@axonflux/synvista-browser` without browser globals is safe.
 */
export async function createCircularChart(
  container: HTMLElement,
  options: CircularChartOptions,
): Promise<BrowserResult<CircularChart>> {
  return createCircularChartInternal(container, options);
}
