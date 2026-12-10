import { layoutParallel, prepareDataset, selectBlock, type SyntenyDataset } from "@synvista/core";
import { createParallelChart, type ParallelChart } from "../../packages/browser/src/index.ts";
import { createParallelChartInternal } from "../../packages/browser/src/chart.ts";
import type { InternalChartTestHooks } from "../../packages/browser/src/renderer-types.ts";
import type { ParallelChartOptions } from "../../packages/browser/src/types.ts";

interface SynVistaT10Window extends Window {
  __synvistaT10?: {
    createParallelChart: typeof createParallelChart;
    createParallelChartInternal: (
      container: HTMLElement,
      options: ParallelChartOptions,
      hooks?: InternalChartTestHooks,
    ) => ReturnType<typeof createParallelChartInternal>;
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
  prepareDataset,
  layoutParallel,
  selectBlock,
  charts: {},
  ready: true,
};

export type { SyntenyDataset };
