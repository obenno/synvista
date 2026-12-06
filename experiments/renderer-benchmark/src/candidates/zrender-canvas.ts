import type { GeometryPathCommand, GeometryRibbon, ParallelGeometry } from "@synvista/core";
import { DEFAULT_RENDER_STYLE, distanceToRibbonBoundary, windingNumber } from "../oracle.js";
import type {
  DotCloudData,
  FailureInjectionHooks,
  RenderState,
  RenderStyle,
  RendererAdapter,
  RendererCapabilities,
  ResourceCounts,
} from "../types.js";
import { syncTrackLabelOverlay } from "./track-labels.js";

interface ZRenderPathCtx {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  closePath(): void;
}

interface ZRenderElement {
  attr(props: Record<string, unknown>): void;
}

interface ZRenderPathInstance extends ZRenderElement {
  contain(x: number, y: number): boolean;
}

interface ZRenderGroupInstance extends ZRenderElement {
  add(el: ZRenderElement): void;
  removeAll(): void;
}

interface ZRenderInstance {
  add(el: ZRenderElement): void;
  setBackgroundColor(color: string): void;
  refreshImmediately(noAnimationUpdate?: boolean): void;
  resize(opts?: { width?: number; height?: number }): void;
  dispose(): void;
}

type ZRenderExtendedPathCtor<S> = new (opts: {
  shape: S;
  autoBatch?: boolean;
  silent?: boolean;
  style?: Record<string, unknown>;
  z2?: number;
}) => ZRenderPathInstance;

interface ZRenderModule {
  init(
    dom: HTMLElement,
    opts?: {
      renderer?: string;
      devicePixelRatio?: number;
      width?: number;
      height?: number;
      useDirtyRect?: boolean;
    },
  ): ZRenderInstance;
  Group: new () => ZRenderGroupInstance;
  Rect: new (opts: {
    shape: { x: number; y: number; width: number; height: number };
    style: Record<string, unknown>;
    silent?: boolean;
    z2?: number;
  }) => ZRenderElement;
  Path: {
    extend<S>(cfg: {
      type: string;
      shape: S;
      buildPath(ctx: ZRenderPathCtx, shape: S): void;
    }): ZRenderExtendedPathCtor<S>;
  };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRibbonFillHex(ribbon: GeometryRibbon, style: RenderStyle): string {
  switch (ribbon.orientation) {
    case "forward":
      return style.forwardFill;
    case "reverse":
      return style.reverseFill;
    default:
      return style.unknownFill;
  }
}

function replayCommands(
  ctx: {
    moveTo(x: number, y: number): void;
    lineTo(x: number, y: number): void;
    bezierCurveTo(
      cp1x: number,
      cp1y: number,
      cp2x: number,
      cp2y: number,
      x: number,
      y: number,
    ): void;
    closePath(): void;
  },
  commands: readonly GeometryPathCommand[],
): void {
  for (const cmd of commands) {
    switch (cmd.type) {
      case "M":
        ctx.moveTo(cmd.x, cmd.y);
        break;
      case "L":
        ctx.lineTo(cmd.x, cmd.y);
        break;
      case "C":
        ctx.bezierCurveTo(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.x, cmd.y);
        break;
      case "Z":
        ctx.closePath();
        break;
    }
  }
}

function styleKey(style: RenderStyle): string {
  return [
    style.forwardFill,
    style.reverseFill,
    style.unknownFill,
    style.unknownStroke,
    style.trackQueryFill,
    style.trackSubjectFill,
    style.trackStroke,
    style.backgroundColor,
    style.opacity,
    style.subpixelOutlineWidth,
  ].join("|");
}

interface RibbonPathEntry {
  readonly ribbon: GeometryRibbon;
  readonly path: ZRenderPathInstance;
}

export interface ZRenderCanvasAdapter extends RendererAdapter {
  getLastGeometryPrepMs(): number;
  getPickingDiagnostics(): {
    readonly nativeContainHits: number;
    readonly analyticalToleranceFallbackHits: number;
    readonly nativeDiscrepancies: number;
  };
}

export function createZRenderCanvasAdapter(): ZRenderCanvasAdapter {
  let zrMod: ZRenderModule | null = null;
  let RibbonPathCtor: ZRenderExtendedPathCtor<{
    commands: readonly GeometryPathCommand[];
  }> | null = null;
  let DotBatchPathCtor: ZRenderExtendedPathCtor<{
    points: DotCloudData;
    cat: number;
    width: number;
    height: number;
  }> | null = null;

  let hostContainer: HTMLElement | null = null;
  let zrMountEl: HTMLElement | null = null;
  let labelOverlay: HTMLElement | null = null;
  let zr: ZRenderInstance | null = null;
  let sceneGroup: ZRenderGroupInstance | null = null;
  let baseGroup: ZRenderGroupInstance | null = null;
  let highlightGroup: ZRenderGroupInstance | null = null;
  let dotGroup: ZRenderGroupInstance | null = null;

  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;
  let contextLost = false;
  let hooks: FailureInjectionHooks | undefined;

  let lastGeometry: ParallelGeometry | null = null;
  let lastRenderState: RenderState | null = null;
  let lastStyleKey: string | null = null;
  let lastStyle: RenderStyle = DEFAULT_RENDER_STYLE;
  let lastGeometryPrepMs = 0;

  let ribbonEntries: RibbonPathEntry[] = [];
  let ribbonByBlockId = new Map<string, GeometryRibbon>();
  let graphicsCount = 0;

  // Picking discrepancy counters (ZRender Path.contain does not apply S3's 2 CSS px hit tolerance on unstroked fills)
  let nativeContainHits = 0;
  let analyticalToleranceFallbackHits = 0;
  let nativeDiscrepancies = 0;

  let capabilities: RendererCapabilities = {
    candidateId: "zrender-canvas",
    requestedBackend: "zrender-canvas",
    activeBackend: null,
    hardwareAccelerated: null,
    webglRenderer: null,
    webglVendor: null,
    webgpuAdapterInfo: null,
    supported: false,
    unsupportedReason: "Not initialized",
  };

  const applyMountStyle = (width: number, height: number): void => {
    if (!zrMountEl) return;
    const cssW = Math.max(0, width);
    const cssH = Math.max(0, height);
    zrMountEl.style.width = `${cssW}px`;
    zrMountEl.style.height = `${cssH}px`;
    zrMountEl.style.display = cssW <= 0 || cssH <= 0 ? "none" : "block";
    zrMountEl.style.position = "relative";
  };

  const initZRenderInstance = (width: number, height: number, dpr: number): void => {
    if (!zrMod || !zrMountEl) return;
    if (zr) {
      zr.dispose();
      zr = null;
    }
    zrMountEl.replaceChildren();
    applyMountStyle(width, height);

    zr = zrMod.init(zrMountEl, {
      renderer: "canvas",
      devicePixelRatio: dpr,
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
      useDirtyRect: false,
    });

    sceneGroup = new zrMod.Group();
    baseGroup = new zrMod.Group();
    highlightGroup = new zrMod.Group();
    dotGroup = new zrMod.Group();
    sceneGroup.add(baseGroup);
    sceneGroup.add(highlightGroup);
    sceneGroup.add(dotGroup);
    zr.add(sceneGroup);
    zr.setBackgroundColor(lastStyle.backgroundColor);
    lastStyleKey = null;
  };

  const rebuildBaseGroup = (geometry: ParallelGeometry, style: RenderStyle): void => {
    if (!zrMod || !baseGroup || !RibbonPathCtor) return;
    baseGroup.removeAll();
    ribbonEntries = [];
    ribbonByBlockId.clear();
    graphicsCount = 0;

    const prepStart = performance.now();

    // 1. Sequence tracks
    for (const track of geometry.tracks) {
      const w = Math.max(track.width, track.subpixel ? style.subpixelOutlineWidth : 0);
      if (w <= 0 || track.height <= 0) continue;
      const rect = new zrMod.Rect({
        shape: { x: track.x, y: track.y, width: w, height: track.height },
        style: {
          fill: track.side === "query" ? style.trackQueryFill : style.trackSubjectFill,
          stroke: style.trackStroke,
          lineWidth: 1,
        },
        silent: true,
        z2: -10,
      });
      baseGroup.add(rect);
      graphicsCount++;
    }

    // 2. Ribbons with explicit autoBatch: false to preserve exact painter-order 0.6 overlap semantics
    const ribbons = geometry.ribbons;
    for (let i = 0; i < ribbons.length; i++) {
      const ribbon = ribbons[i]!;
      const fillHex = getRibbonFillHex(ribbon, style);
      const isDashed = ribbon.dashed;
      const isSubpixelOutline = !isDashed && ribbon.displayTreatment === "subpixel-outline";

      const path = new RibbonPathCtor({
        shape: { commands: ribbon.commands },
        autoBatch: false,
        style: {
          fill: fillHex,
          fillOpacity: ribbon.opacity,
          opacity: 1,
          ...(isDashed
            ? {
                stroke: style.unknownStroke,
                strokeOpacity: 1,
                lineWidth: 1,
                lineDash: [4, 3],
              }
            : isSubpixelOutline
              ? {
                  stroke: fillHex,
                  strokeOpacity: Math.min(1, ribbon.opacity + 0.35),
                  lineWidth: Math.max(1, style.subpixelOutlineWidth),
                }
              : {
                  stroke: "none",
                }),
        },
        z2: i,
      });

      baseGroup.add(path);
      ribbonEntries.push({ ribbon, path });
      ribbonByBlockId.set(ribbon.blockId, ribbon);
      graphicsCount++;
    }

    lastGeometryPrepMs = performance.now() - prepStart;
  };

  const rebuildHighlightGroup = (geometry: ParallelGeometry, state: RenderState): void => {
    const PathCtor = RibbonPathCtor;
    const hGroup = highlightGroup;
    if (!hGroup || !PathCtor) return;
    hGroup.removeAll();
    if (geometry.status !== "ready") return;

    const addOverlay = (
      blockId: string,
      strokeHex: string,
      lineWidth: number,
      z2: number,
    ): void => {
      const ribbon = ribbonByBlockId.get(blockId);
      if (!ribbon) return;
      const overlayPath = new PathCtor({
        shape: { commands: ribbon.commands },
        autoBatch: false,
        silent: true,
        style: {
          fill: "none",
          stroke: strokeHex,
          lineWidth,
          strokeOpacity: 1,
        },
        z2,
      });
      hGroup.add(overlayPath);
    };

    const baseZ = geometry.ribbons.length + 10;
    if (state.hoveredBlockId && state.hoveredBlockId !== state.selectedBlockId) {
      addOverlay(state.hoveredBlockId, state.style.hoverStroke, 2, baseZ);
    }
    if (state.selectedBlockId) {
      addOverlay(state.selectedBlockId, state.style.selectedStroke, 2.5, baseZ + 1);
    }
  };

  return {
    candidateId: "zrender-canvas",

    getLastGeometryPrepMs(): number {
      return lastGeometryPrepMs;
    },

    getPickingDiagnostics() {
      return {
        nativeContainHits,
        analyticalToleranceFallbackHits,
        nativeDiscrepancies,
      };
    },

    async init(
      container: HTMLElement | null,
      size: { width: number; height: number },
      dpr: number,
      initHooks?: FailureInjectionHooks,
    ): Promise<RendererCapabilities> {
      hooks = initHooks;
      curWidth = size.width;
      curHeight = size.height;
      curDpr = dpr;
      hostContainer = container;
      disposed = false;
      contextLost = false;

      if (hooks?.failInit) {
        capabilities = {
          candidateId: "zrender-canvas",
          requestedBackend: "zrender-canvas",
          activeBackend: null,
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: "Injected init failure on zrender-canvas",
        };
        throw new Error(capabilities.unsupportedReason!);
      }

      const doc =
        container?.ownerDocument ??
        (typeof globalThis.document !== "undefined" ? globalThis.document : null);
      if (!doc || typeof doc.createElement !== "function") {
        capabilities = {
          candidateId: "zrender-canvas",
          requestedBackend: "zrender-canvas",
          activeBackend: null,
          hardwareAccelerated: null,
          webglRenderer: null,
          webglVendor: null,
          webgpuAdapterInfo: null,
          supported: false,
          unsupportedReason: "DOM document unavailable for ZRender Canvas initialization",
        };
        return capabilities;
      }

      // Lazy dynamic import keeps bare Node ESM imports completely free of browser globals
      zrMod = (await import("zrender")) as unknown as ZRenderModule;
      if (!RibbonPathCtor) {
        RibbonPathCtor = zrMod.Path.extend<{ commands: readonly GeometryPathCommand[] }>({
          type: "synvista-ribbon",
          shape: { commands: [] },
          buildPath(ctx, shape) {
            replayCommands(ctx, shape.commands);
          },
        });
      }
      if (!DotBatchPathCtor) {
        DotBatchPathCtor = zrMod.Path.extend<{
          points: DotCloudData;
          cat: number;
          width: number;
          height: number;
        }>({
          type: "synvista-dot-batch",
          shape: {
            points: {
              count: 0,
              seed: 0,
              x: new Float32Array(0),
              y: new Float32Array(0),
              category: new Uint8Array(0),
            },
            cat: 0,
            width: 0,
            height: 0,
          },
          buildPath(ctx, shape) {
            const { points, cat, width, height } = shape;
            for (let i = 0; i < points.count; i++) {
              if (points.category[i]! % 3 !== cat) continue;
              const x = points.x[i]! * width;
              const y = points.y[i]! * height;
              ctx.rect(x - 0.75, y - 0.75, 1.5, 1.5);
            }
          },
        });
      }

      zrMountEl = doc.createElement("div");
      zrMountEl.setAttribute("data-role", "zrender-mount");
      if (container) {
        container.replaceChildren(zrMountEl);
      }

      initZRenderInstance(curWidth, curHeight, curDpr);
      zr?.refreshImmediately(true);

      capabilities = {
        candidateId: "zrender-canvas",
        requestedBackend: "zrender-canvas",
        activeBackend: "zrender-canvas",
        hardwareAccelerated: null,
        webglRenderer: null,
        webglVendor: null,
        webgpuAdapterInfo: null,
        supported: true,
        unsupportedReason: null,
      };
      return capabilities;
    },

    async render(geometry: ParallelGeometry, state: RenderState): Promise<void> {
      if (disposed || !zr) return;
      if (hooks?.delayRenderMs && hooks.delayRenderMs > 0) {
        await delay(hooks.delayRenderMs);
        if (disposed || !zr) return;
      }
      if (contextLost) {
        throw new Error("ZRender Canvas context lost");
      }

      lastStyle = state.style;
      lastRenderState = state;
      zr.setBackgroundColor(state.style.backgroundColor);

      if (geometry.status === "suspended" || curWidth <= 0 || curHeight <= 0) {
        lastGeometry = geometry;
        baseGroup?.removeAll();
        highlightGroup?.removeAll();
        dotGroup?.removeAll();
        ribbonEntries = [];
        ribbonByBlockId.clear();
        graphicsCount = 0;
        lastStyleKey = null;
        labelOverlay = syncTrackLabelOverlay(
          hostContainer,
          labelOverlay,
          geometry,
          curWidth,
          curHeight,
          state.sequenceLabels,
        );
        return;
      }

      const nextStyleKey = styleKey(state.style);
      const needsBaseRebuild = geometry !== lastGeometry || nextStyleKey !== lastStyleKey;
      lastGeometry = geometry;

      if (needsBaseRebuild) {
        dotGroup?.removeAll();
        rebuildBaseGroup(geometry, state.style);
        lastStyleKey = nextStyleKey;
      }

      rebuildHighlightGroup(geometry, state);
      zr.refreshImmediately(true);
      labelOverlay = syncTrackLabelOverlay(
        hostContainer,
        labelOverlay,
        geometry,
        curWidth,
        curHeight,
        state.sequenceLabels,
      );
    },

    async pick(cssX: number, cssY: number): Promise<string | null> {
      if (hooks?.delayPickMs && hooks.delayPickMs > 0) {
        await delay(hooks.delayPickMs);
      }
      if (disposed || !lastGeometry || lastGeometry.status !== "ready") {
        return null;
      }
      const tol = lastStyle.hitTolerance;

      // Reverse drawing order (last-drawn ribbon wins). Highlight overlay is silent and never alters priority.
      // ZRender's Path.contain(x, y) checks exact PathProxy winding fill (and stroke only if stroked),
      // so we test native Path.contain first and supplement with analytical boundary distance <= hitTolerance
      // to guarantee exact S3 2 CSS px hit tolerance semantics.
      for (let i = ribbonEntries.length - 1; i >= 0; i--) {
        const entry = ribbonEntries[i]!;
        const r = entry.ribbon;
        const b = r.bounds;
        if (
          cssX < b.x - tol ||
          cssX > b.x + b.width + tol ||
          cssY < b.y - tol ||
          cssY > b.y + b.height + tol
        ) {
          continue;
        }

        const zrHit = entry.path.contain(cssX, cssY);
        const exactInterior = windingNumber(cssX, cssY, r) !== 0;

        if (zrHit !== exactInterior && !r.dashed && r.displayTreatment !== "subpixel-outline") {
          nativeDiscrepancies++;
        }

        if (exactInterior) {
          if (zrHit) nativeContainHits++;
          return r.blockId;
        }
        if (distanceToRibbonBoundary(cssX, cssY, r) <= tol) {
          analyticalToleranceFallbackHits++;
          return r.blockId;
        }
      }
      return null;
    },

    resize(width: number, height: number, dpr: number): void {
      const dprChanged = dpr !== curDpr;
      curWidth = width;
      curHeight = height;
      curDpr = dpr;
      if (disposed || !zr || !zrMountEl) return;

      if (dprChanged) {
        initZRenderInstance(width, height, dpr);
        if (lastGeometry && lastRenderState && width > 0 && height > 0) {
          rebuildBaseGroup(lastGeometry, lastRenderState.style);
          lastStyleKey = styleKey(lastRenderState.style);
          rebuildHighlightGroup(lastGeometry, lastRenderState);
          zr.refreshImmediately(true);
        }
      } else {
        applyMountStyle(width, height);
        if (width > 0 && height > 0) {
          zr.resize({
            width: Math.max(1, Math.round(width)),
            height: Math.max(1, Math.round(height)),
          });
          zr.refreshImmediately(true);
        }
      }
      labelOverlay = syncTrackLabelOverlay(
        hostContainer,
        labelOverlay,
        lastGeometry,
        curWidth,
        curHeight,
        lastRenderState?.sequenceLabels,
      );
    },

    simulateContextLoss(): void {
      contextLost = true;
    },

    renderDots(points: DotCloudData, width: number, height: number, dpr: number): void {
      if (disposed || !zr || !dotGroup || !DotBatchPathCtor) return;
      if (width !== curWidth || height !== curHeight || dpr !== curDpr) {
        this.resize(width, height, dpr);
      }
      baseGroup?.removeAll();
      highlightGroup?.removeAll();
      dotGroup.removeAll();
      ribbonEntries = [];
      ribbonByBlockId.clear();
      graphicsCount = 0;
      lastStyleKey = null;

      const colors = [
        DEFAULT_RENDER_STYLE.forwardFill,
        DEFAULT_RENDER_STYLE.reverseFill,
        DEFAULT_RENDER_STYLE.unknownFill,
      ];

      for (let cat = 0; cat < 3; cat++) {
        const batchPath = new DotBatchPathCtor({
          shape: { points, cat, width, height },
          autoBatch: false,
          silent: true,
          style: {
            fill: colors[cat]!,
            fillOpacity: 0.7,
            stroke: "none",
          },
          z2: cat,
        });
        dotGroup.add(batchPath);
        graphicsCount++;
      }

      zr.setBackgroundColor(DEFAULT_RENDER_STYLE.backgroundColor);
      zr.refreshImmediately(true);
    },

    setTransform(tx: number, ty: number, scale: number): void {
      if (disposed || !zr || !sceneGroup) return;
      sceneGroup.attr({ x: tx, y: ty, scaleX: scale, scaleY: scale });
      zr.refreshImmediately(true);
    },

    getCapabilities(): RendererCapabilities {
      return capabilities;
    },

    getResourceCounts(): ResourceCounts {
      if (disposed) {
        return {
          canvases: 0,
          listeners: 0,
          observers: 0,
          gpuBuffers: 0,
          textures: 0,
          graphicsObjects: 0,
          estimatedGpuBytes: 0,
          disposed: true,
        };
      }
      const canvases = zrMountEl ? zrMountEl.querySelectorAll("canvas").length : 0;
      return {
        canvases,
        listeners: zr ? 1 : 0,
        observers: 0,
        gpuBuffers: 0,
        textures: 0,
        graphicsObjects: graphicsCount,
        estimatedGpuBytes: 0,
        disposed: false,
      };
    },

    getCanvas(): HTMLCanvasElement | null {
      if (disposed || !zrMountEl) return null;
      return zrMountEl.querySelector("canvas");
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;
      ribbonEntries = [];
      ribbonByBlockId.clear();
      graphicsCount = 0;
      lastGeometry = null;
      lastRenderState = null;
      lastStyleKey = null;
      if (zr) {
        zr.dispose();
        zr = null;
      }
      sceneGroup = null;
      baseGroup = null;
      highlightGroup = null;
      dotGroup = null;
      if (labelOverlay && labelOverlay.parentNode) {
        labelOverlay.parentNode.removeChild(labelOverlay);
      }
      labelOverlay = null;
      if (zrMountEl && zrMountEl.parentNode) {
        zrMountEl.parentNode.removeChild(zrMountEl);
      }
      zrMountEl = null;
      hostContainer = null;
    },
  };
}
