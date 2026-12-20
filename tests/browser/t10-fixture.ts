import { layoutParallel, prepareDataset, selectBlock, type SyntenyDataset } from "@synvista/core";
import { createParallelChart, type ParallelChart } from "../../packages/browser/src/index.ts";
import { createParallelChartInternal } from "../../packages/browser/src/chart.ts";
import type {
  InternalChartAdapters,
  RendererAdapter,
} from "../../packages/browser/src/renderer-types.ts";
import type { ParallelChartOptions } from "../../packages/browser/src/types.ts";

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
    createFailingAdapter: typeof createFailingAdapter;
    prepareDataset: typeof prepareDataset;
    layoutParallel: typeof layoutParallel;
    selectBlock: typeof selectBlock;
    charts: Record<string, ParallelChart>;
    ready: boolean;
  };
}

const win = window as SynVistaT10Window;
win.__synvistaT10 = {
  createParallelChart,
  createParallelChartInternal,
  createFailingAdapter,
  prepareDataset,
  layoutParallel,
  selectBlock,
  charts: {},
  ready: true,
};

export type { SyntenyDataset };
