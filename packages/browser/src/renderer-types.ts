import type { ParallelGeometry } from "@synvista/core";
import type { ActiveBackend } from "./types.js";
import type { ResolvedChartStyle } from "./validation.js";

export interface SurfaceMetrics {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export interface RenderFrameState {
  readonly hoveredBlockId: string | null;
  readonly selectedBlockId: string | null;
  readonly style: ResolvedChartStyle;
  readonly generation: number;
}

export interface RendererCallbacks {
  readonly onContextLost: (reason: string) => void;
}

export interface RendererInitResult {
  readonly supported: boolean;
  readonly activeBackend: ActiveBackend;
  readonly reason: string | null;
}

export interface CandidatePrepareContext {
  readonly updateSeq: number;
  readonly datasetId: string;
  readonly revision: string;
  readonly geometry: ParallelGeometry;
  readonly backend: ActiveBackend;
}

export interface CandidateResourceHandle {
  release(): void;
}

export interface RendererAdapter {
  readonly backendId: "pixi-webgl" | "canvas2d";
  init(
    host: HTMLElement,
    size: { readonly width: number; readonly height: number },
    dpr: number,
    callbacks: RendererCallbacks,
  ): Promise<RendererInitResult>;
  prepare?(ctx: CandidatePrepareContext): Promise<CandidateResourceHandle | void>;
  render(geometry: ParallelGeometry, state: RenderFrameState): Promise<void>;
  resize(width: number, height: number, dpr: number): void;
  getCanvas(): HTMLCanvasElement | null;
  dispose(): void;
}

/**
 * Internal adapter injection seam for testing fallback, context-loss, and pre-commit staging.
 * Never exported from `@synvista/browser` public `index.ts`.
 */
export interface InternalChartAdapters {
  readonly createWebglAdapter?: () => RendererAdapter;
  readonly createCanvasAdapter?: () => RendererAdapter;
}
