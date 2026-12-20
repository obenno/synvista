import {
  circularChordWindingNumber,
  decomposeCircularChord,
  distanceToCircularChordBoundary,
  layoutCircular,
  layoutParallel,
  prepareDataset,
  selectBlock,
  serializeCircularSvg,
  serializeParallelSvg,
  type CircularGeometry,
  type SyntenyDataset,
} from "@synvista/core";
import {
  SHINYSYN_CHART_STYLE,
  createCircularChart,
  createParallelChart,
  downloadBlob,
  type CircularChart,
  type ParallelChart,
} from "../../packages/browser/src/index.ts";
import { createParallelChartInternal } from "../../packages/browser/src/chart.ts";
import { createCircularChartInternal } from "../../packages/browser/src/circular-chart.ts";
import type {
  InternalChartAdapters,
  RenderFrameState,
  RendererAdapter,
} from "../../packages/browser/src/renderer-types.ts";
import type {
  CircularChartOptions,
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
    downloadBlob: typeof downloadBlob;
    createFailingAdapter: typeof createFailingAdapter;
    prepareDataset: typeof prepareDataset;
    layoutParallel: typeof layoutParallel;
    layoutCircular: typeof layoutCircular;
    serializeParallelSvg: typeof serializeParallelSvg;
    serializeCircularSvg: typeof serializeCircularSvg;
    circularChordWindingNumber: typeof circularChordWindingNumber;
    distanceToCircularChordBoundary: typeof distanceToCircularChordBoundary;
    decomposeCircularChord: typeof decomposeCircularChord;
    SHINYSYN_CHART_STYLE: typeof SHINYSYN_CHART_STYLE;
    selectBlock: typeof selectBlock;
    charts: Record<string, ParallelChart | CircularChart>;
    ready: boolean;
  };
}

const win = window as SynVistaT10Window;
win.__synvistaT10 = {
  createParallelChart,
  createParallelChartInternal,
  createCircularChart,
  createCircularChartInternal,
  downloadBlob,
  createFailingAdapter,
  prepareDataset,
  layoutParallel,
  layoutCircular,
  serializeParallelSvg,
  serializeCircularSvg,
  circularChordWindingNumber,
  distanceToCircularChordBoundary,
  decomposeCircularChord,
  SHINYSYN_CHART_STYLE,
  selectBlock,
  charts: {},
  ready: true,
};

export type { SyntenyDataset };
