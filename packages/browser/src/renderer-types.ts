import type { ParallelGeometry } from "@axonflux/synvista-core";
import type { ActiveBackend, BrowserDiagnostic } from "./types.js";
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

export interface CandidatePrepareContext<TGeometry = ParallelGeometry> {
  readonly updateSeq: number;
  readonly datasetId: string;
  readonly revision: string;
  readonly geometry: TGeometry;
  readonly backend: ActiveBackend;
}

export interface CandidateResourceHandle {
  release(): void;
}

export interface RendererAdapter<TGeometry = ParallelGeometry, TFrameState = RenderFrameState> {
  readonly backendId: "pixi-webgl" | "canvas2d";
  init(
    host: HTMLElement,
    size: { readonly width: number; readonly height: number },
    dpr: number,
    callbacks: RendererCallbacks,
  ): Promise<RendererInitResult>;
  prepare?(ctx: CandidatePrepareContext<TGeometry>): Promise<CandidateResourceHandle | void>;
  render(geometry: TGeometry, state: TFrameState): Promise<void>;
  resize(width: number, height: number, dpr: number): void;
  getCanvas(): HTMLCanvasElement | null;
  dispose(): void;
}

export interface RenderSnapshot<TGeometry = ParallelGeometry, TFrameState = RenderFrameState> {
  readonly disposed: boolean;
  readonly generation: number;
  readonly surface: SurfaceMetrics;
  readonly geometry: TGeometry;
  readonly frameState: TFrameState;
}

export interface RenderBackendPort<TGeometry = ParallelGeometry> {
  initialize(): Promise<void>;
  prepareCandidate(req: {
    readonly updateSeq: number;
    readonly datasetId: string;
    readonly revision: string;
    readonly geometry: TGeometry;
  }): Promise<CandidateResourceHandle | null>;
  resize(surface: SurfaceMetrics): void;
  render(generation: number): Promise<void>;
  dispose(): void;
}

export interface BackendStatePort<TGeometry = ParallelGeometry, TFrameState = RenderFrameState> {
  readRenderSnapshot(): RenderSnapshot<TGeometry, TFrameState>;
  isCurrentGeneration(generation: number): boolean;
  completeBoot(outcome: {
    readonly activeBackend: ActiveBackend;
    readonly diagnostics: readonly BrowserDiagnostic[];
  }): { readonly shouldInitialRender: boolean; readonly generation: number };
  beginRecovery(reason: string): { readonly disposed: boolean; readonly surface: SurfaceMetrics };
  completeRecovery(activeBackend: ActiveBackend): void;
  enterRenderError(
    reason: string,
    priorDiagnostics: readonly BrowserDiagnostic[],
    opts: { readonly bumpGeneration: boolean },
  ): void;
  markRenderUnavailable(): void;
}

/**
 * Internal adapter injection seam for testing fallback, context-loss, and pre-commit staging.
 * Never exported from `@axonflux/synvista-browser` public `index.ts`.
 */
export interface InternalChartAdapters<
  TGeometry = ParallelGeometry,
  TFrameState = RenderFrameState,
> {
  readonly createWebglAdapter?: () => RendererAdapter<TGeometry, TFrameState>;
  readonly createCanvasAdapter?: () => RendererAdapter<TGeometry, TFrameState>;
}
