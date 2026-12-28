import { createCanvas2DAdapter } from "./backends/canvas2d.js";
import { createPixiWebGLAdapter } from "./backends/pixi-webgl.js";
import { createBackendSupervisor, type BackendRecoverySupervisor } from "./backend-supervisor.js";
import { mountHostViewport, validateHostContainer } from "./dom.js";
import type { InternalChartAdapters } from "./renderer-types.js";
import { createSemanticEngine } from "./semantic-engine.js";
import type { BrowserResult, ParallelChart, ParallelChartOptions } from "./types.js";

/**
 * Internal chart factory accepting optional renderer adapter factories for testing.
 * Public callers use `createParallelChart(container, options)`.
 */
export async function createParallelChartInternal(
  container: HTMLElement,
  options: ParallelChartOptions,
  adapters?: InternalChartAdapters,
): Promise<BrowserResult<ParallelChart>> {
  const engineRes = createSemanticEngine(validateHostContainer(container), options);
  if (!engineRes.ok) {
    return engineRes;
  }
  const engine = engineRes.value;

  let supervisor: BackendRecoverySupervisor | null = null;
  const viewport = mountHostViewport(engine.validatedHost, engine.instanceId, engine.getLabel(), {
    getCanvas: () => supervisor?.getCanvas() ?? null,
    isInNotification: () => engine.isInNotification(),
    onPointerHover: (cssX, cssY) => engine.handlePointerHover(cssX, cssY),
    onPointerLeave: () => engine.handlePointerLeave(),
    onCanvasClick: (cssX, cssY) => engine.handleCanvasClick(cssX, cssY),
    onSelectChange: (blockId) => engine.handleDomSelectChange(blockId),
    onClear: (reason) => engine.clearSelectionFromDom(reason),
    onResizeObserved: () => engine.handleViewportResize("resize-observer"),
    onDprChanged: () => engine.handleViewportResize("dpr-change"),
  });

  supervisor = createBackendSupervisor({
    requestedBackend: engine.requestedBackend,
    canvasSlot: viewport.canvasSlot,
    createDefaultWebglAdapter: createPixiWebGLAdapter,
    createDefaultCanvasAdapter: createCanvas2DAdapter,
    factories: adapters,
    statePort: engine.asBackendStatePort(),
    sameFrameState: (before, after) => before.selectedBlockId === after.selectedBlockId,
  });

  return engine.boot(viewport, supervisor);
}

/**
 * Create an independent SynVista parallel macro-synteny chart instance inside `container`.
 *
 * Defers all browser DOM, Canvas, and PixiJS WebGL access until invoked so importing
 * `@axonflux/synvista-browser` without browser globals is safe.
 */
export async function createParallelChart(
  container: HTMLElement,
  options: ParallelChartOptions,
): Promise<BrowserResult<ParallelChart>> {
  return createParallelChartInternal(container, options);
}
