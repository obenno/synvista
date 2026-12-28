import { prepareDataset } from "@axonflux/synvista-core";
import {
  createParallelChart,
  createCircularChart,
  createDensityChart,
  createMicroChart,
  createDotplotChart,
  SHINYSYN_CHART_STYLE,
  type ParallelChart,
} from "@axonflux/synvista-browser";

// Pass the parsed tests/shiny-e2e/canonical-fixture.json. Mount one view per host.
export function examples(host: HTMLElement, input: unknown, custom = false) {
  const result = prepareDataset(input);
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  const dataset = result.value;
  const queryRegion = { sequence: { assemblyId: "aq", sequenceId: "Q1" }, start: 0, end: 1000 };
  const base = { dataset, label: "Query versus subject" };
  if (!custom) {
    return {
      parallel: () => createParallelChart(host, base),
      circular: () => createCircularChart(host, base),
      density: () => createDensityChart(host, base),
      micro: () => createMicroChart(host, { ...base, queryRegion }),
      dotplot: () => createDotplotChart(host, base),
    };
  }
  return {
    parallel: () =>
      createParallelChart(host, {
        ...base,
        ...SHINYSYN_CHART_STYLE,
        colors: { ...SHINYSYN_CHART_STYLE.colors, forwardFill: "#2962aa" },
      }),
    circular: () => createCircularChart(host, { ...base, arcAllocation: "half-circle" }),
    density: () =>
      createDensityChart(host, { ...base, displayMode: "bars", metric: "anchor-count" }),
    micro: () =>
      createMicroChart(host, { ...base, queryRegion, scaleMode: "shared", glyph: "rect" }),
    dotplot: () => createDotplotChart(host, { ...base, colorBy: "orientation" }),
  };
}

// Supply a visible <p role="alert">. Try "red", then "#2962aa" on the same chart.
export async function recolor(chart: ParallelChart, forwardFill: string, notice: HTMLElement) {
  const result = await chart.update({ options: { colors: { forwardFill } } });
  notice.textContent = result.ok
    ? ""
    : result.diagnostics.map((d) => `${d.path.join(".")}: ${d.message}`).join("\n");
  return result;
}
