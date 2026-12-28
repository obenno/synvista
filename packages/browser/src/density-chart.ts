import type { DensityGeometry } from "@axonflux/synvista-core";
import { createBackendSupervisor, type BackendRecoverySupervisor } from "./backend-supervisor.js";
import { createDensityCanvas2DAdapter } from "./backends/density-canvas2d.js";
import { createDensityPixiWebGLAdapter } from "./backends/density-pixi-webgl.js";
import { mountDensityViewport } from "./density-dom.js";
import { createDensityEngine } from "./density-engine.js";
import type {
  DensityChart,
  DensityChartOptions,
  DensityRenderFrameState,
} from "./density-types.js";
import { sameBrushWindow } from "./density-validation.js";
import { validateHostContainer } from "./dom.js";
import type { InternalChartAdapters } from "./renderer-types.js";
import type { BrowserResult } from "./types.js";

/**
 * Internal density chart factory accepting optional renderer adapter factories for testing.
 * Public callers use `createDensityChart(container, options)`.
 */
export async function createDensityChartInternal(
  container: HTMLElement,
  options: DensityChartOptions,
  adapters?: InternalChartAdapters<DensityGeometry, DensityRenderFrameState>,
): Promise<BrowserResult<DensityChart>> {
  const engineRes = createDensityEngine(validateHostContainer(container), options);
  if (!engineRes.ok) {
    return engineRes;
  }
  const engine = engineRes.value;

  let supervisor: BackendRecoverySupervisor<DensityGeometry> | null = null;
  const viewport = mountDensityViewport(
    engine.validatedHost,
    engine.instanceId,
    engine.getLabel(),
    {
      getCanvas: () => supervisor?.getCanvas() ?? null,
      getGeometry: () => engine.getGeometry(),
      getBrushWindow: () => engine.getBrushWindow(),
      isSnapToBins: () => engine.isSnapToBins(),
      isInNotification: () => engine.isInNotification(),
      onPointerHover: (cssX, cssY) => engine.handlePointerHover(cssX, cssY),
      onPointerLeave: () => engine.handlePointerLeave(),
      onBrushPreview: (range) => engine.handleBrushPreview(range),
      onBrushCommit: (range, reason) => engine.handleBrushCommit(range, reason),
      onResizeObserved: () => engine.handleViewportResize("resize-observer"),
      onDprChanged: () => engine.handleViewportResize("dpr-change"),
    },
  );

  supervisor = createBackendSupervisor<DensityGeometry, DensityRenderFrameState>({
    requestedBackend: engine.requestedBackend,
    canvasSlot: viewport.canvasSlot,
    createDefaultWebglAdapter: createDensityPixiWebGLAdapter,
    createDefaultCanvasAdapter: createDensityCanvas2DAdapter,
    factories: adapters,
    statePort: engine.asBackendStatePort(),
    sameFrameState: (before, after) => sameBrushWindow(before.brushWindow, after.brushWindow),
  });

  return engine.boot(viewport, supervisor);
}

/**
 * Create an independent SynVista 1D genomic density + interactive brush chart instance inside `container`.
 *
 * Defers all browser DOM, Canvas, and PixiJS WebGL access until invoked so importing
 * `@axonflux/synvista-browser` without browser globals is safe.
 */
export async function createDensityChart(
  container: HTMLElement,
  options: DensityChartOptions,
): Promise<BrowserResult<DensityChart>> {
  return createDensityChartInternal(container, options);
}
