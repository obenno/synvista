import {
  circularChordWindingNumber,
  decomposeCircularChord,
  distanceToCircularChordBoundary,
  layoutCircular,
  layoutDensity,
  layoutDotplot,
  layoutMicro,
  layoutParallel,
  prepareDataset,
  selectBlock,
  serializeCircularSvg,
  serializeDensitySvg,
  serializeDotplotSvg,
  serializeMicroSvg,
  serializeParallelSvg,
  type CircularGeometry,
  type DensityGeometry,
  type MicroGeometry,
  type SyntenyDataset,
} from "@axonflux/synvista-core";
import {
  SHINYSYN_CHART_STYLE,
  createCircularChart,
  createDensityChart,
  createDotplotChart,
  createMicroChart,
  createParallelChart,
  downloadBlob,
  linkDensityMicro,
  linkMacroDensityMicro,
  type CircularChart,
  type DensityChart,
  type DensityChartOptions,
  type DotplotChart,
  type MicroChart,
  type MicroChartOptions,
  type ParallelChart,
} from "../../packages/browser/src/index.ts";
import { createParallelChartInternal } from "../../packages/browser/src/chart.ts";
import { createCircularChartInternal } from "../../packages/browser/src/circular-chart.ts";
import { createDensityChartInternal } from "../../packages/browser/src/density-chart.ts";
import type { DensityRenderFrameState } from "../../packages/browser/src/density-types.ts";
import { createMicroChartInternal } from "../../packages/browser/src/micro-chart.ts";
import {
  distanceToRibbonBoundary,
  windingNumber,
} from "../../packages/browser/src/geometry-math.ts";
import type { MicroRenderFrameState } from "../../packages/browser/src/micro-types.ts";
import { createDotplotChartInternal } from "../../packages/browser/src/dotplot-chart.ts";
import type {
  DotplotRenderFrameState,
  DotplotRenderScene,
} from "../../packages/browser/src/dotplot-spatial.ts";
import type {
  InternalChartAdapters,
  RenderFrameState,
  RendererAdapter,
} from "../../packages/browser/src/renderer-types.ts";
import type {
  CircularChartOptions,
  DotplotChartOptions,
  ParallelChartOptions,
} from "../../packages/browser/src/types.ts";

function createFailingAdapter(
  backendId: "pixi-webgl" | "canvas2d",
  reason = `Injected ${backendId} initialization failure.`,
): RendererAdapter {
  return {
    backendId,
    async init() {
      return { supported: false, activeBackend: null, reason };
    },
    async render() {},
    resize() {},
    getCanvas() {
      return null;
    },
    dispose() {},
  };
}

interface SynVistaT10Window extends Window {
  __synvistaT10?: {
    createParallelChart: typeof createParallelChart;
    createParallelChartInternal: (
      container: HTMLElement,
      options: ParallelChartOptions,
      adapters?: InternalChartAdapters,
    ) => ReturnType<typeof createParallelChartInternal>;
    createCircularChart: typeof createCircularChart;
    createCircularChartInternal: (
      container: HTMLElement,
      options: CircularChartOptions,
      adapters?: InternalChartAdapters<CircularGeometry, RenderFrameState>,
    ) => ReturnType<typeof createCircularChartInternal>;
    createDensityChart: typeof createDensityChart;
    createDensityChartInternal: (
      container: HTMLElement,
      options: DensityChartOptions,
      adapters?: InternalChartAdapters<DensityGeometry, DensityRenderFrameState>,
    ) => ReturnType<typeof createDensityChartInternal>;
    createMicroChart: typeof createMicroChart;
    createMicroChartInternal: (
      container: HTMLElement,
      options: MicroChartOptions,
      adapters?: InternalChartAdapters<MicroGeometry, MicroRenderFrameState>,
    ) => ReturnType<typeof createMicroChartInternal>;
    createDotplotChart: typeof createDotplotChart;
    createDotplotChartInternal: (
      container: HTMLElement,
      options: DotplotChartOptions,
      adapters?: InternalChartAdapters<DotplotRenderScene, DotplotRenderFrameState>,
    ) => ReturnType<typeof createDotplotChartInternal>;
    downloadBlob: typeof downloadBlob;
    linkDensityMicro: typeof linkDensityMicro;
    linkMacroDensityMicro: typeof linkMacroDensityMicro;
    createFailingAdapter: typeof createFailingAdapter;
    prepareDataset: typeof prepareDataset;
    layoutParallel: typeof layoutParallel;
    layoutCircular: typeof layoutCircular;
    layoutDensity: typeof layoutDensity;
    layoutMicro: typeof layoutMicro;
    layoutDotplot: typeof layoutDotplot;
    serializeParallelSvg: typeof serializeParallelSvg;
    serializeCircularSvg: typeof serializeCircularSvg;
    serializeDensitySvg: typeof serializeDensitySvg;
    serializeMicroSvg: typeof serializeMicroSvg;
    serializeDotplotSvg: typeof serializeDotplotSvg;
    circularChordWindingNumber: typeof circularChordWindingNumber;
    distanceToCircularChordBoundary: typeof distanceToCircularChordBoundary;
    decomposeCircularChord: typeof decomposeCircularChord;
    windingNumber: typeof windingNumber;
    distanceToRibbonBoundary: typeof distanceToRibbonBoundary;
    SHINYSYN_CHART_STYLE: typeof SHINYSYN_CHART_STYLE;
    selectBlock: typeof selectBlock;
    charts: Record<
      string,
      ParallelChart | CircularChart | DensityChart | MicroChart | DotplotChart
    >;
    ready: boolean;
  };
}

const win = window as SynVistaT10Window;
win.__synvistaT10 = {
  createParallelChart,
  createParallelChartInternal,
  createCircularChart,
  createCircularChartInternal,
  createDensityChart,
  createDensityChartInternal,
  createMicroChart,
  createMicroChartInternal,
  createDotplotChart,
  createDotplotChartInternal,
  downloadBlob,
  linkDensityMicro,
  linkMacroDensityMicro,
  createFailingAdapter,
  prepareDataset,
  layoutParallel,
  layoutCircular,
  layoutDensity,
  layoutMicro,
  layoutDotplot,
  serializeParallelSvg,
  serializeCircularSvg,
  serializeDensitySvg,
  serializeMicroSvg,
  serializeDotplotSvg,
  circularChordWindingNumber,
  distanceToCircularChordBoundary,
  decomposeCircularChord,
  windingNumber,
  distanceToRibbonBoundary,
  SHINYSYN_CHART_STYLE,
  selectBlock,
  charts: {},
  ready: true,
};

export type { SyntenyDataset };
