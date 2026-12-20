import {
  prepareDataset,
  schemaVersion,
  selectBlock,
  summarizeDataset,
  type BlockSelection,
  type DatasetSummary,
  type PreparedDataset,
  type SyntenyDataset,
} from "@synvista/core";
import {
  createParallelChart,
  DEFAULT_CHART_COLORS,
  HEX_COLOR_PATTERN,
  SHINYSYN_CHART_COLORS,
  SHINYSYN_CHART_STYLE,
  type ActiveBackend,
  type BackendPreference,
  type BrowserDiagnostic,
  type BrowserResult,
  type ChartStatus,
  type ParallelChart,
  type ParallelChartOptions,
  type SelectionChangeEvent,
} from "@synvista/browser";
// @ts-expect-error internal browser modules are not exported
import { createParallelChartInternal } from "@synvista/browser/dist/chart.js";
// @ts-expect-error internal core modules are not exported
import { buildPreparedIndex } from "@synvista/core/dist/prepared-index.js";

export async function verifyPublicBrowserTypes(
  container: HTMLElement,
  dataset: SyntenyDataset,
): Promise<{
  status: ChartStatus;
  summary: DatasetSummary;
  detail: BlockSelection | null;
  events: SelectionChangeEvent[];
}> {
  const pref: BackendPreference = "auto";
  const colorValid: boolean =
    HEX_COLOR_PATTERN.test(DEFAULT_CHART_COLORS.forwardFill) &&
    HEX_COLOR_PATTERN.test(SHINYSYN_CHART_COLORS.trackQueryFill) &&
    SHINYSYN_CHART_STYLE.trackCornerRadius === 5;
  if (!colorValid) {
    throw new Error("Default forward color failed pattern");
  }

  const prep = prepareDataset(dataset);
  if (!prep.ok) {
    const firstDiag: BrowserDiagnostic | undefined = prep.diagnostics[0];
    throw new Error(firstDiag?.message ?? `Failed for schema ${schemaVersion}`);
  }
  const handle: PreparedDataset = prep.value;
  const summary: DatasetSummary = summarizeDataset(handle);

  const opts: ParallelChartOptions = {
    dataset: handle,
    label: "Bundler Typecheck Chart",
    height: 360,
    backend: pref,
  };
  const created: BrowserResult<ParallelChart> = await createParallelChart(container, opts);
  if (!created.ok) {
    // @ts-expect-error returned diagnostics are readonly
    created.diagnostics.push(created.diagnostics[0]!);
    throw new Error("Chart creation failed");
  }

  const chart: ParallelChart = created.value;
  const status: ChartStatus = chart.getStatus();
  const backend: ActiveBackend = status.activeBackend;
  // @ts-expect-error status properties are readonly
  status.state = "disposed";

  const events: SelectionChangeEvent[] = [];
  chart.on("selectionchange", (ev) => {
    events.push(ev);
    // @ts-expect-error selection event payload is readonly
    ev.blockId = null;
  });

  const sel = selectBlock(handle, "b1");
  const detail = sel.ok ? sel.value : null;
  if (backend === "canvas2d" || backend === "pixi-webgl" || backend === null) {
    chart.dispose();
  }
  void createParallelChartInternal;
  void buildPreparedIndex;
  return { status, summary, detail, events };
}
