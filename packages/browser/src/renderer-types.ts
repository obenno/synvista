import type { ParallelGeometry } from "@synvista/core";
import type { ActiveBackend, ChartLifecycleState } from "./types.js";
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
  readonly sequenceLabels: Readonly<Record<string, string>>;
}

export interface RendererCallbacks {
  readonly onContextLost: (reason: string) => void;
}

export interface RendererInitResult {
  readonly supported: boolean;
  readonly activeBackend: ActiveBackend;
  readonly reason: string | null;
}

export interface InternalResourceCounts {
  readonly canvases: number;
  readonly listeners: number;
  readonly gpuBuffers: number;
  readonly disposed: boolean;
}

export interface RendererAdapter {
  readonly backendId: "pixi-webgl" | "canvas2d";
  init(
    host: HTMLElement,
    size: { readonly width: number; readonly height: number },
    dpr: number,
    callbacks: RendererCallbacks,
  ): Promise<RendererInitResult>;
  render(geometry: ParallelGeometry, state: RenderFrameState): Promise<void>;
  resize(width: number, height: number, dpr: number): void;
  pick(cssX: number, cssY: number): Promise<string | null>;
  getCanvas(): HTMLCanvasElement | null;
  getResourceCounts(): InternalResourceCounts;
  dispose(): void;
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

/**
 * Internal/test-only seam for deterministic failure injection, delayed rendering/picking,
 * and context-loss simulation. Never exposed as a public biological API (S4).
 */
export interface InternalChartTestHooks {
  readonly failWebglInit?: boolean | string;
  readonly failCanvasInit?: boolean | string;
  readonly failRenderOnWebgl?: boolean | string;
  readonly failRenderOnCanvas?: boolean | string;
  readonly delayRenderMs?: number;
  readonly delayPickMs?: number;
  readonly prepareCandidate?: (
    ctx: CandidatePrepareContext,
  ) => Promise<CandidateResourceHandle | void>;
  readonly beforeRenderFrame?: (info: {
    readonly generation: number;
    readonly backend: ActiveBackend;
    readonly selectedBlockId: string | null;
  }) => Promise<void>;
  readonly beforePick?: (info: {
    readonly generation: number;
    readonly cssX: number;
    readonly cssY: number;
  }) => Promise<void>;
  readonly webglAdapterFactory?: () => RendererAdapter;
  readonly canvasAdapterFactory?: () => RendererAdapter;
  readonly onContextLossControllerReady?: (triggerLoss: (reason?: string) => void) => void;
  readonly onRenderSettled?: (info: {
    readonly generation: number;
    readonly backend: ActiveBackend;
    readonly state: ChartLifecycleState;
  }) => void;
}
