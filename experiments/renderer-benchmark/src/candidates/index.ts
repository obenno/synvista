import type { CandidateId, RendererAdapter } from "../types.js";
import { createCanvas2DAdapter, type Canvas2DAdapter } from "./canvas2d.js";
import {
  classifyHardwareAcceleration,
  createPixiGpuAdapter,
  decomposeRibbonToPolygons,
  type PixiGpuAdapter,
  type Point2D,
  type RibbonLobe,
  type RibbonLobeDecomposition,
} from "./pixi-gpu.js";
import { createZRenderCanvasAdapter, type ZRenderCanvasAdapter } from "./zrender-canvas.js";

export const ALL_CANDIDATES: readonly CandidateId[] = Object.freeze([
  "canvas2d",
  "zrender-canvas",
  "pixi-webgl",
  "pixi-webgl-corrective",
  "pixi-webgpu",
]);

export function createCanvasFallbackAdapter(): Canvas2DAdapter {
  return createCanvas2DAdapter();
}

export function createRendererAdapter(candidateId: CandidateId): RendererAdapter {
  switch (candidateId) {
    case "canvas2d":
      return createCanvas2DAdapter();
    case "zrender-canvas":
      return createZRenderCanvasAdapter();
    case "pixi-webgl":
    case "pixi-webgl-corrective":
    case "pixi-webgpu":
      return createPixiGpuAdapter(candidateId);
  }
}

export {
  classifyHardwareAcceleration,
  createCanvas2DAdapter,
  createPixiGpuAdapter,
  createZRenderCanvasAdapter,
  decomposeRibbonToPolygons,
  type Canvas2DAdapter,
  type PixiGpuAdapter,
  type Point2D,
  type RibbonLobe,
  type RibbonLobeDecomposition,
  type ZRenderCanvasAdapter,
};
