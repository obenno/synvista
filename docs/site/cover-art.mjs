import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { datasets } from "./datasets.mjs";
import { plates } from "./plates.mjs";

function checked(result) {
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics));
  return result.value;
}

// Use the same installed package and public teaching data as the live examples.
// Only the layout and print palette differ. No chart runtime ships on the cover.
export function renderCoverArt(root, out) {
  const core = createRequire(join(root, "package.json"))("@synvista/core");
  const prepared = (data) => checked(core.prepareDataset(data));
  const save = (file, result) => writeFileSync(join(out, `${file}.svg`), checked(result).svg);
  const circular = checked(
    core.layoutCircular(prepared(datasets.circular()), {
      width: 600,
      height: 600,
      padding: 46,
      gapAngle: 0.035,
      roleGapAngle: 0.16,
      ringThickness: 22,
      tickTargetCount: 64,
    }),
  );
  for (const dark of [false, true]) {
    const ink = dark ? "#b9e3d3" : "#174d45";
    save(
      dark ? "circle-dark" : "circle",
      core.serializeCircularSvg(circular, {
        background: null,
        includeTickLabels: false,
        opacity: 0.67,
        trackStrokeWidth: 0,
        font: { size: 18, weight: 500, family: "Georgia, serif", color: ink },
        colors: {
          forwardFill: dark ? "#64c3a9" : "#419689",
          reverseFill: dark ? "#ff9b6b" : "#cd5428",
          trackQueryFill: dark ? "#96e3c6" : "#135047",
          trackSubjectFill: dark ? "#ffa47f" : "#ac4c2a",
          trackStroke: ink,
          tickLabelColor: ink,
        },
      }),
    );
  }

  const width = 360;
  const height = 164;
  const green = "#308b7d";
  const rust = "#cc6237";
  const print = { background: null, includeLabels: false, includeTicks: false };
  const data = datasets.parallel();
  const parallel = prepared(data);
  const macro = checked(
    core.layoutParallel(parallel, {
      width,
      height,
      horizontalPadding: 4,
      verticalPadding: 14,
      gap: 12,
      trackHeight: 14,
    }),
  );
  save(
    "macro-preview",
    core.serializeParallelSvg(macro, {
      ...print,
      opacity: 0.75,
      colors: {
        forwardFill: green,
        reverseFill: rust,
        trackQueryFill: green,
        trackSubjectFill: rust,
      },
      trackStrokeWidth: 0,
    }),
  );

  const microData = datasets.micro();
  const [queryRegion, subjectRegion] = microData.sequences.map(({ assemblyId, id, length }) => ({
    sequence: { assemblyId, sequenceId: id },
    start: 0,
    end: length,
  }));
  const micro = checked(
    core.layoutMicro(prepared(microData), {
      width,
      height,
      queryRegion,
      subjectRegion,
      horizontalPadding: 4,
      topPadding: 14,
      bottomPadding: 14,
      trackHeight: 22,
    }),
  );
  save(
    "micro-preview",
    core.serializeMicroSvg(micro, {
      ...print,
      opacity: 0.68,
      colors: {
        forwardFeatureFill: green,
        reverseFeatureFill: rust,
        forwardRibbonFill: green,
        reverseRibbonFill: rust,
        axisStroke: green,
        featureStroke: green,
      },
    }),
  );

  // Show the same counts and middle half as Brush middle in the linked example.
  const { region, metric, displayMode, binning } = plates.linked.layouts.density;
  const quarter = (region.end - region.start) / 4;
  const density = checked(
    core.layoutDensity(prepared(datasets.linked()), {
      width,
      height,
      region,
      metric,
      displayMode,
      binning,
      horizontalPadding: 4,
      topPadding: 35,
      bottomPadding: 35,
      axisHeight: 0,
    }),
  );
  save(
    "brush-preview",
    core.serializeDensitySvg(density, {
      ...print,
      brushWindow: { start: region.start + quarter, end: region.end - quarter },
      colors: {
        heatmapLow: "#d5ebe3",
        heatmapHigh: green,
        brushFill: rust,
        brushStroke: rust,
        emptyBinFill: "#eff4e9",
      },
    }),
  );
  const dots = checked(
    core.layoutDotplot(prepared(datasets.dotplot()), {
      width,
      height,
      paddingLeft: 4,
      paddingRight: 4,
      paddingTop: 6,
      paddingBottom: 6,
      colorBy: "orientation",
    }),
  );
  save(
    "dotplot-preview",
    core.serializeDotplotSvg(dots, {
      ...print,
      pointRadius: 1.4,
      colors: {
        forwardFill: green,
        reverseFill: rust,
        gridlineStroke: "#96aca3",
        frameStroke: "#96aca3",
      },
    }),
  );
}
