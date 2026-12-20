import {
  circularChordWindingNumber,
  decomposeCircularChord,
  distanceToCircularChordBoundary,
  layoutCircular,
  layoutMicro,
  layoutParallel,
  prepareDataset,
  selectBlock,
  serializeCircularSvg,
  serializeMicroSvg,
  serializeParallelSvg,
  type CircularGeometry,
  type MicroGeometry,
  type SyntenyDataset,
} from "@synvista/core";
import {
  SHINYSYN_CHART_STYLE,
  createCircularChart,
  createMicroChart,
  createParallelChart,
  downloadBlob,
  type CircularChart,
  type MicroChart,
  type MicroChartOptions,
  type ParallelChart,
} from "../../packages/browser/src/index.ts";
import { createParallelChartInternal } from "../../packages/browser/src/chart.ts";
import { createCircularChartInternal } from "../../packages/browser/src/circular-chart.ts";
import { createMicroChartInternal } from "../../packages/browser/src/micro-chart.ts";
import {
  distanceToRibbonBoundary,
  windingNumber,
} from "../../packages/browser/src/geometry-math.ts";
import type { MicroRenderFrameState } from "../../packages/browser/src/micro-types.ts";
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
    createMicroChart: typeof createMicroChart;
    createMicroChartInternal: (
      container: HTMLElement,
      options: MicroChartOptions,
      adapters?: InternalChartAdapters<MicroGeometry, MicroRenderFrameState>,
    ) => ReturnType<typeof createMicroChartInternal>;
    downloadBlob: typeof downloadBlob;
    createFailingAdapter: typeof createFailingAdapter;
    prepareDataset: typeof prepareDataset;
    layoutParallel: typeof layoutParallel;
    layoutCircular: typeof layoutCircular;
    layoutMicro: typeof layoutMicro;
    serializeParallelSvg: typeof serializeParallelSvg;
    serializeCircularSvg: typeof serializeCircularSvg;
    serializeMicroSvg: typeof serializeMicroSvg;
    circularChordWindingNumber: typeof circularChordWindingNumber;
    distanceToCircularChordBoundary: typeof distanceToCircularChordBoundary;
    decomposeCircularChord: typeof decomposeCircularChord;
    windingNumber: typeof windingNumber;
    distanceToRibbonBoundary: typeof distanceToRibbonBoundary;
    SHINYSYN_CHART_STYLE: typeof SHINYSYN_CHART_STYLE;
    selectBlock: typeof selectBlock;
    charts: Record<string, ParallelChart | CircularChart | MicroChart>;
    ready: boolean;
  };
}

const win = window as SynVistaT10Window;
win.__synvistaT10 = {
  createParallelChart,
  createParallelChartInternal,
  createCircularChart,
  createCircularChartInternal,
  createMicroChart,
  createMicroChartInternal,
  downloadBlob,
  createFailingAdapter,
  prepareDataset,
  layoutParallel,
  layoutCircular,
  layoutMicro,
  serializeParallelSvg,
  serializeCircularSvg,
  serializeMicroSvg,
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
