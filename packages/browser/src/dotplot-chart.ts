import { createDotplotCanvas2DAdapter } from "./backends/dotplot-canvas2d.js";
import { createDotplotPixiWebGLAdapter } from "./backends/dotplot-pixi-webgl.js";
import { createBackendSupervisor, type BackendRecoverySupervisor } from "./backend-supervisor.js";
import { mountDotplotViewport } from "./dotplot-dom.js";
import { createDotplotEngine } from "./dotplot-engine.js";
import type { DotplotRenderFrameState, DotplotRenderScene } from "./dotplot-spatial.js";
import type { DotplotChart, DotplotChartOptions } from "./dotplot-types.js";
import type { InternalChartAdapters } from "./renderer-types.js";
import type { BrowserResult } from "./types.js";
import { validateHostContainer } from "./viewport-host.js";

/**
 * Internal dotplot chart factory accepting optional renderer adapter factories for deterministic tests.
 * Public callers use `createDotplotChart(container, options)`.
 */
export async function createDotplotChartInternal(
  container: HTMLElement,
  options: DotplotChartOptions,
  adapters?: InternalChartAdapters<DotplotRenderScene, DotplotRenderFrameState>,
): Promise<BrowserResult<DotplotChart>> {
  const engineRes = createDotplotEngine(validateHostContainer(container), options);
  if (!engineRes.ok) {
    return engineRes;
  }
  const engine = engineRes.value;

  let supervisor: BackendRecoverySupervisor<DotplotRenderScene> | null = null;
  const viewport = mountDotplotViewport(
    engine.validatedHost,
    engine.instanceId,
    engine.getLabel(),
    {
      getCanvas: () => supervisor?.getCanvas() ?? null,
      isInNotification: () => engine.isInNotification(),
      getPlotBounds: () => engine.getPlotBounds(),
      onPointerHover: (cssX, cssY) => engine.handlePointerHover(cssX, cssY),
      onPointerLeave: () => engine.handlePointerLeave(),
      onBrushCommit: (x0, y0, x1, y1) => engine.handleBrushCommit(x0, y0, x1, y1),
      onDoubleClick: () => engine.handleDoubleClick(),
      onResetZoomClick: () => engine.handleResetZoomClick(),
      onBounds: (x, y) => engine.applyBounds(x, y),
      onResizeObserved: () => engine.handleViewportResize("resize-observer"),
      onDprChanged: () => engine.handleViewportResize("dpr-change"),
    },
  );

  supervisor = createBackendSupervisor<DotplotRenderScene, DotplotRenderFrameState>({
    requestedBackend: engine.requestedBackend,
    canvasSlot: viewport.canvasSlot,
    createDefaultWebglAdapter: createDotplotPixiWebGLAdapter,
    createDefaultCanvasAdapter: createDotplotCanvas2DAdapter,
    factories: adapters,
    statePort: engine.asBackendStatePort(),
    sameFrameState: (before, after) =>
      before.viewportKey === after.viewportKey &&
      before.hoveredVisibleIndex === after.hoveredVisibleIndex,
  });

  return engine.boot(viewport, supervisor);
}

/**
 * Create an independent SynVista interactive 2D genome dotplot chart inside `container`.
 *
 * Defers all browser DOM, Canvas, and PixiJS WebGL access until invoked so importing
 * `@axonflux/synvista-browser` without browser globals is safe.
 */
export async function createDotplotChart(
  container: HTMLElement,
  options: DotplotChartOptions,
): Promise<BrowserResult<DotplotChart>> {
  return createDotplotChartInternal(container, options);
}
