import {
  buildColorPaletteHex,
  type DotplotRenderFrameState,
  type DotplotRenderScene,
  type ResolvedDotplotStyle,
} from "../dotplot-spatial.js";
import { DEFAULT_DOTPLOT_COLORS, DOTPLOT_COLOR_KEYS } from "../dotplot-types.js";
import type { RendererAdapter, RendererCallbacks, RendererInitResult } from "../renderer-types.js";
import { hexToNumber } from "../validation.js";
import { probeWebGL2Health } from "./webgl-health.js";
import type { PixiModuleLike, PixiWebGLAdapterOptions } from "./pixi-webgl.js";

interface PixiContainerLike {
  addChild(...children: unknown[]): void;
  removeChildren(): Array<{ destroy(options?: Record<string, unknown>): void }>;
  destroy(options?: Record<string, unknown>): void;
}

interface PixiGraphicsLike {
  rect(x: number, y: number, w: number, h: number): PixiGraphicsLike;
  moveTo(x: number, y: number): PixiGraphicsLike;
  lineTo(x: number, y: number): PixiGraphicsLike;
  circle?(x: number, y: number, r: number): PixiGraphicsLike;
  fill(style: { color: number; alpha: number }): PixiGraphicsLike;
  stroke(style: { color: number; width: number; alpha: number }): PixiGraphicsLike;
  destroy(options?: Record<string, unknown>): void;
}

interface PixiMeshGeometryLike {
  destroy(destroyBuffers?: boolean): void;
}

interface PixiWebGLRendererLike {
  canvas: HTMLCanvasElement;
  background: { color: number };
  context?: {
    webGLVersion?: number;
    supports?: { uint32Indices?: boolean };
    isLost?: boolean;
  };
  gl?: {
    isContextLost?: () => boolean;
  };
  init(options: Record<string, unknown>): Promise<void>;
  render(stage: PixiContainerLike): void;
  resize(width: number, height: number, resolution?: number): void;
  destroy(options?: Record<string, unknown>): void;
}

function styleSignature(style: ResolvedDotplotStyle): string {
  const c = style.colors;
  return [...DOTPLOT_COLOR_KEYS.map((key) => c[key]), style.pointRadius, style.opacity].join("|");
}

function drawDashedLine(
  g: PixiGraphicsLike,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  dashLen: number,
  gapLen: number,
): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (!(len > 0)) return;
  const ux = dx / len;
  const uy = dy / len;
  const step = dashLen + gapLen;
  for (let d = 0; d < len; d += step) {
    const end = Math.min(len, d + dashLen);
    g.moveTo(x0 + ux * d, y0 + uy * d);
    g.lineTo(x0 + ux * end, y0 + uy * end);
  }
}

function destroyPendingRenderer(r: {
  canvas?: HTMLCanvasElement | null;
  destroy(options?: Record<string, unknown>): void;
}): void {
  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = r.canvas ?? null;
  } catch {
    canvas = null;
  }
  try {
    r.destroy({ removeView: true });
  } catch {
    // Ignore cleanup failure
  }
  if (canvas) {
    try {
      canvas.width = 0;
      canvas.height = 0;
    } catch {
      // Ignore canvas teardown errors
    }
    if (canvas.parentNode) {
      canvas.parentNode.removeChild(canvas);
    }
  }
}

/**
 * ADR 0007 batched PixiJS 8.23.0 WebGL2 dotplot renderer.
 *
 * Packs all visible points per color bucket into a single `MeshGeometry` + `Mesh`
 * (1 draw call for uniform color, <=3 for orientation, <=33 for score ramp) so
 * 100,000+ anchor pairs render smoothly without creating per-point scene nodes.
 */
export function createDotplotPixiWebGLAdapter(
  options?: PixiWebGLAdapterOptions,
): RendererAdapter<DotplotRenderScene, DotplotRenderFrameState> {
  const customLoadPixi = options?.loadPixi;
  const customProbe = options?.probeWebGL2;
  const loadPixi: () => Promise<PixiModuleLike> =
    customLoadPixi ?? (async () => (await import("pixi.js")) as unknown as PixiModuleLike);

  let pixi: PixiModuleLike | null = null;
  let renderer: PixiWebGLRendererLike | null = null;
  let stage: PixiContainerLike | null = null;
  let gridLayer: PixiContainerLike | null = null;
  let pointLayer: PixiContainerLike | null = null;
  let frameLayer: PixiContainerLike | null = null;
  let hoverLayer: PixiContainerLike | null = null;

  let canvasEl: HTMLCanvasElement | null = null;
  let contextLostHandler: ((ev: Event) => void) | null = null;
  let curWidth = 0;
  let curHeight = 0;
  let curDpr = 1;
  let disposed = false;
  let contextLost = false;

  let lastSceneKey = -1;
  let lastStyleKey = "";
  let lastHoverKey = "";
  let ownedGeometries: PixiMeshGeometryLike[] = [];

  const releasePointGeometries = (): void => {
    for (const geo of ownedGeometries) {
      try {
        geo.destroy(true);
      } catch {
        // Ignore cleanup errors on lost WebGL context
      }
    }
    ownedGeometries = [];
  };

  const clearContainer = (container: PixiContainerLike | null): void => {
    if (!container) return;
    const removed = container.removeChildren();
    for (const child of removed) {
      try {
        child.destroy({ children: true, context: true });
      } catch {
        // Ignore cleanup errors
      }
    }
  };

  const applyCanvasCss = (width: number, height: number): void => {
    if (!canvasEl) return;
    const cssW = Math.max(0, width);
    const cssH = Math.max(0, height);
    canvasEl.style.width = `${cssW}px`;
    canvasEl.style.height = `${cssH}px`;
    canvasEl.style.display = cssW <= 0 || cssH <= 0 ? "none" : "block";
  };

  const isContextLost = (): boolean => {
    if (contextLost || !renderer) return true;
    if (renderer.context?.isLost === true) return true;
    try {
      if (renderer.gl?.isContextLost?.() === true) return true;
    } catch {
      return true;
    }
    return false;
  };

  const rebuildStaticLayers = (scene: DotplotRenderScene, style: ResolvedDotplotStyle): void => {
    if (!pixi || !gridLayer || !pointLayer || !frameLayer) return;

    clearContainer(gridLayer);
    clearContainer(pointLayer);
    releasePointGeometries();
    clearContainer(frameLayer);

    const pb = scene.plotBounds;
    const colors = style.colors;

    // 1. Dashed sequence boundary gridlines
    if (scene.gridlines.length > 0) {
      const gGrid = new pixi.Graphics();
      const gridColor = hexToNumber(colors.gridlineStroke);
      for (const line of scene.gridlines) {
        if (line.axis === "x") {
          drawDashedLine(
            gGrid,
            line.pixelPosition,
            pb.y,
            line.pixelPosition,
            pb.y + pb.height,
            4,
            4,
          );
        } else {
          drawDashedLine(
            gGrid,
            pb.x,
            line.pixelPosition,
            pb.x + pb.width,
            line.pixelPosition,
            4,
            4,
          );
        }
      }
      gGrid.stroke({ color: gridColor, width: 1, alpha: 1 });
      gridLayer.addChild(gGrid);
    }

    // 2. Batched point quad meshes grouped by color bucket (1..33 draw calls total)
    const n = scene.visibleCount;
    if (n > 0) {
      const palette = buildColorPaletteHex(scene.colorBy, colors);
      const bucketCount = palette.length;
      const sx = scene.screenX;
      const sy = scene.screenY;
      const buckets = scene.visibleColorBuckets;
      const r = Math.max(0.75, style.pointRadius);
      const minX = pb.x;
      const maxX = pb.x + pb.width;
      const minY = pb.y;
      const maxY = pb.y + pb.height;

      const counts = new Uint32Array(bucketCount);
      if (bucketCount === 1) {
        counts[0] = n;
      } else {
        for (let i = 0; i < n; i++) {
          const b = buckets[i]!;
          counts[b] = counts[b]! + 1;
        }
      }

      const positionsByBucket = new Array<Float32Array | null>(bucketCount);
      const uvsByBucket = new Array<Float32Array | null>(bucketCount);
      const indicesByBucket = new Array<Uint32Array | null>(bucketCount);
      const cursorByBucket = new Uint32Array(bucketCount);

      for (let b = 0; b < bucketCount; b++) {
        const cnt = counts[b]!;
        if (cnt === 0) {
          positionsByBucket[b] = null;
          uvsByBucket[b] = null;
          indicesByBucket[b] = null;
        } else {
          positionsByBucket[b] = new Float32Array(cnt * 8);
          uvsByBucket[b] = new Float32Array(cnt * 8);
          indicesByBucket[b] = new Uint32Array(cnt * 6);
        }
      }

      for (let i = 0; i < n; i++) {
        const b = bucketCount === 1 ? 0 : buckets[i]!;
        const k = cursorByBucket[b]!;
        cursorByBucket[b] = k + 1;

        const cx = sx[i]!;
        const cy = sy[i]!;
        const x0 = Math.max(minX, cx - r);
        const y0 = Math.max(minY, cy - r);
        const x1 = Math.min(maxX, cx + r);
        const y1 = Math.min(maxY, cy + r);

        const pos = positionsByBucket[b]!;
        const pOff = k * 8;
        pos[pOff] = x0;
        pos[pOff + 1] = y0;
        pos[pOff + 2] = x1;
        pos[pOff + 3] = y0;
        pos[pOff + 4] = x1;
        pos[pOff + 5] = y1;
        pos[pOff + 6] = x0;
        pos[pOff + 7] = y1;

        const uv = uvsByBucket[b]!;
        uv[pOff] = 0;
        uv[pOff + 1] = 0;
        uv[pOff + 2] = 1;
        uv[pOff + 3] = 0;
        uv[pOff + 4] = 1;
        uv[pOff + 5] = 1;
        uv[pOff + 6] = 0;
        uv[pOff + 7] = 1;

        const idx = indicesByBucket[b]!;
        const iOff = k * 6;
        const vBase = k * 4;
        idx[iOff] = vBase;
        idx[iOff + 1] = vBase + 1;
        idx[iOff + 2] = vBase + 2;
        idx[iOff + 3] = vBase;
        idx[iOff + 4] = vBase + 2;
        idx[iOff + 5] = vBase + 3;
      }

      for (let b = 0; b < bucketCount; b++) {
        const positions = positionsByBucket[b];
        if (!positions) continue;
        const geo = new pixi.MeshGeometry({
          positions,
          uvs: uvsByBucket[b]!,
          indices: indicesByBucket[b]!,
        });
        ownedGeometries.push(geo);
        const mesh = new pixi.Mesh({ geometry: geo, texture: pixi.Texture.WHITE });
        mesh.tint = hexToNumber(palette[b]!);
        mesh.alpha = style.opacity;
        pointLayer.addChild(mesh);
      }
    }

    // 3. Plot frame border
    const gFrame = new pixi.Graphics();
    gFrame.rect(pb.x, pb.y, pb.width, pb.height);
    gFrame.stroke({ color: hexToNumber(colors.frameStroke), width: 1, alpha: 1 });
    frameLayer.addChild(gFrame);
  };

  const rebuildHoverLayer = (
    scene: DotplotRenderScene,
    hoveredVisibleIndex: number,
    style: ResolvedDotplotStyle,
  ): void => {
    if (!pixi || !hoverLayer) return;
    clearContainer(hoverLayer);
    if (hoveredVisibleIndex < 0 || hoveredVisibleIndex >= scene.visibleCount) return;

    const hx = scene.screenX[hoveredVisibleIndex]!;
    const hy = scene.screenY[hoveredVisibleIndex]!;
    const hr = Math.max(4, style.pointRadius + 2.5);
    const g = new pixi.Graphics() as PixiGraphicsLike;
    if (typeof g.circle === "function") {
      g.circle(hx, hy, hr);
    } else {
      g.rect(hx - hr, hy - hr, hr * 2, hr * 2);
    }
    g.fill({ color: hexToNumber(style.colors.hoverFill), alpha: 1 });
    g.stroke({ color: hexToNumber(style.colors.hoverStroke), width: 1.5, alpha: 1 });
    hoverLayer.addChild(g);
  };

  return {
    backendId: "pixi-webgl",

    async init(
      host: HTMLElement,
      size: { readonly width: number; readonly height: number },
      dpr: number,
      callbacks: RendererCallbacks,
    ): Promise<RendererInitResult> {
      if (disposed) {
        return {
          supported: false,
          activeBackend: null,
          reason: "PixiJS WebGL dotplot adapter has already been disposed.",
        };
      }
      if (!customLoadPixi || customProbe) {
        const health = (customProbe ?? probeWebGL2Health)(host.ownerDocument ?? undefined);
        if (!health.healthy) {
          return {
            supported: false,
            activeBackend: null,
            reason: health.reason ?? "WebGL2 unavailable",
          };
        }
      }
      let pendingRenderer: PixiWebGLRendererLike | null = null;
      try {
        const mod = await loadPixi();
        if (disposed) {
          return {
            supported: false,
            activeBackend: null,
            reason: "PixiJS WebGL dotplot adapter was disposed during initialization.",
          };
        }
        pixi = mod;
        curWidth = size.width;
        curHeight = size.height;
        curDpr = dpr;

        const r = new mod.WebGLRenderer();
        pendingRenderer = r;
        await r.init({
          width: Math.max(1, curWidth),
          height: Math.max(1, curHeight),
          resolution: curDpr,
          antialias: true,
          autoDensity: true,
          backgroundColor: hexToNumber(DEFAULT_DOTPLOT_COLORS.backgroundColor),
          backgroundAlpha: 1,
          preferWebGLVersion: 2,
          powerPreference: "high-performance",
        });

        if (disposed) {
          destroyPendingRenderer(r);
          pendingRenderer = null;
          return {
            supported: false,
            activeBackend: null,
            reason: "PixiJS WebGL dotplot adapter was disposed during initialization.",
          };
        }

        const webglVersion = r.context?.webGLVersion ?? 0;
        const supportsUint32 = r.context?.supports?.uint32Indices ?? false;
        const alreadyLost = Boolean(r.context?.isLost) || Boolean(r.gl?.isContextLost?.());
        if (webglVersion < 2 || !supportsUint32 || alreadyLost) {
          destroyPendingRenderer(r);
          pendingRenderer = null;
          return {
            supported: false,
            activeBackend: null,
            reason: alreadyLost
              ? "WebGL2 context lost immediately on init."
              : "PixiJS dotplot requires WebGL2 with uint32 index support.",
          };
        }

        renderer = r;
        pendingRenderer = null;
        canvasEl = r.canvas;
        canvasEl.setAttribute("data-backend", "pixi-webgl");
        applyCanvasCss(curWidth, curHeight);

        stage = new mod.Container();
        gridLayer = new mod.Container();
        pointLayer = new mod.Container();
        frameLayer = new mod.Container();
        hoverLayer = new mod.Container();
        stage.addChild(gridLayer, pointLayer, frameLayer, hoverLayer);

        contextLostHandler = (ev: Event) => {
          if (typeof ev.preventDefault === "function") {
            ev.preventDefault();
          }
          if (contextLost || disposed) return;
          contextLost = true;
          callbacks.onContextLost("WebGL context lost (webglcontextlost).");
        };
        canvasEl.addEventListener("webglcontextlost", contextLostHandler);
        host.replaceChildren(canvasEl);

        return { supported: true, activeBackend: "pixi-webgl", reason: null };
      } catch (err) {
        if (pendingRenderer) {
          destroyPendingRenderer(pendingRenderer);
          pendingRenderer = null;
        }
        return {
          supported: false,
          activeBackend: null,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    },

    resize(width: number, height: number, dpr: number): void {
      curWidth = width;
      curHeight = height;
      curDpr = dpr;
      if (disposed || !renderer) return;
      applyCanvasCss(curWidth, curHeight);
      if (curWidth > 0 && curHeight > 0) {
        renderer.resize(curWidth, curHeight, curDpr);
      }
    },

    async render(scene: DotplotRenderScene, state: DotplotRenderFrameState): Promise<void> {
      if (disposed || !renderer || !stage) {
        return;
      }
      if (isContextLost()) {
        throw new Error("WebGL context is lost.");
      }
      if (curWidth <= 0 || curHeight <= 0) {
        return;
      }
      if (scene.status === "suspended") {
        renderer.background.color = hexToNumber(state.style.colors.backgroundColor);
        clearContainer(gridLayer);
        clearContainer(pointLayer);
        clearContainer(frameLayer);
        clearContainer(hoverLayer);
        releasePointGeometries();
        lastSceneKey = -1;
        lastStyleKey = "";
        lastHoverKey = "";
        renderer.render(stage);
        return;
      }

      const styleKey = styleSignature(state.style);
      const needsStatic = scene.sceneKey !== lastSceneKey || styleKey !== lastStyleKey;
      if (needsStatic) {
        renderer.background.color = hexToNumber(state.style.colors.backgroundColor);
        rebuildStaticLayers(scene, state.style);
        lastSceneKey = scene.sceneKey;
        lastStyleKey = styleKey;
        lastHoverKey = "";
      }

      const hoverKey = `${scene.sceneKey}|${state.hoveredVisibleIndex}|${state.style.colors.hoverFill}|${state.style.colors.hoverStroke}`;
      if (hoverKey !== lastHoverKey) {
        rebuildHoverLayer(scene, state.hoveredVisibleIndex, state.style);
        lastHoverKey = hoverKey;
      }

      renderer.render(stage);
    },

    getCanvas(): HTMLCanvasElement | null {
      return canvasEl;
    },

    dispose(): void {
      if (disposed) return;
      disposed = true;

      if (canvasEl && contextLostHandler) {
        canvasEl.removeEventListener("webglcontextlost", contextLostHandler);
      }
      contextLostHandler = null;

      clearContainer(gridLayer);
      clearContainer(pointLayer);
      clearContainer(frameLayer);
      clearContainer(hoverLayer);
      releasePointGeometries();

      try {
        stage?.destroy({ children: true, context: true });
      } catch {
        // Ignore cleanup errors
      }
      try {
        renderer?.destroy({ removeView: true });
      } catch {
        // Ignore cleanup errors
      }
      if (canvasEl) {
        try {
          canvasEl.width = 0;
          canvasEl.height = 0;
        } catch {
          // Ignore canvas teardown errors
        }
        if (canvasEl.parentNode) {
          canvasEl.parentNode.removeChild(canvasEl);
        }
      }

      stage = null;
      gridLayer = null;
      pointLayer = null;
      frameLayer = null;
      hoverLayer = null;
      renderer = null;
      canvasEl = null;
      pixi = null;
      lastSceneKey = -1;
      lastStyleKey = "";
      lastHoverKey = "";
    },
  };
}
